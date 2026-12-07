// Autenticação via Supabase Auth (multi-usuário, e-mail/senha) + perfil em public.profiles.
// Mantém as chaves localStorage usadas pela UI (nr13_usuario_logado, nr13_plano, nr13_ultimo_acesso,
// nr13_role) para leitura síncrona no render.
import { supabase } from './supabase';
import { limparCacheDados } from './storage';
import { sincronizarFlagDoServidor, zerarFlagEmMemoria, CHAVE_FLAG_V2 } from './flag';
import { modoHidratacaoDaSessao, executarHidratacao, type ModoHidratacao } from './modoHidratacao';
import { gravarEstadoLocal, limparEstadoLocal } from './assinatura';
import { minhaAssinaturaAsaas } from './asaas';
import { bloqueioEntrada, type ContaParaEntrada, type StatusAssinatura } from '../features/assinatura/maquinaEstados';
import { classificarFalhaPerfil, ehFalhaDeTransporte, type FalhaPerfil } from './falhaPerfil';

export const VIP_USERS = [
  'perone.fs@gmail.com',
  'gabriel.borges@tempcall.com.br',
  'gabriel.dadona@gmail.com',
];

export interface LoginResultado {
  sucesso: boolean;
  plano?: string;
  papel?: PapelOrg | '';
  erro?: string;
  // signup com confirmação de e-mail ativada: conta criada, falta confirmar
  precisaConfirmarEmail?: boolean;
  // cadastro criado mas aguardando liberação do admin (aviso, não erro)
  aguardandoLiberacao?: boolean;
  // conta de teste (plano 'trial') com prazo vencido — a tela de login mostra o botão "Assinar agora"
  trialExpirado?: boolean;
  // assinou pelo botão do login e o pagamento (Asaas) ainda não caiu: link da fatura em aberto
  faturaPendente?: string;
}

export interface VerificaAcessoResultado {
  ativo: boolean;
  plano?: string;
  /** Entrou, mas sem confirmação do servidor — trabalhando com o que está no aparelho. */
  servidorIndisponivel?: boolean;
}

export type PapelOrg = 'mestre' | 'gerente' | 'funcionario' | 'cliente';

interface Perfil {
  plano: string;
  ativo: boolean;
  role: string;
  acessoExpiraEm: string | null;
  /**
   * O servidor NÃO respondeu sobre esta conta (cota estourada, 5xx, rede caída).
   * Diferente de `ativo: false`, que é o servidor dizendo que a conta está
   * bloqueada. Quem decide deslogar precisa olhar este campo primeiro — sem ele,
   * uma instabilidade do banco expulsava todo mundo. Ver `falhaPerfil.ts`.
   */
  indisponivel: boolean;
  // Status da assinatura DA ORGANIZAÇÃO (linha do mestre), resolvido pelo servidor.
  // '' = servidor sem a migração assinatura_setup.sql (RPC inexistente) — gate legado.
  assinaturaStatus: StatusAssinatura | '';
  // Controle de acesso multi-papel (null/'' antes da migração acesso_setup.sql)
  papel: PapelOrg | '';
  orgId: string | null;
  clienteId: string | null;
  sessaoToken: string | null;
  sessaoVistoEm: string | null;
}

function normalizar(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Sair SÓ deste dispositivo.
 *
 * O padrão do supabase-js é `scope: 'global'`, que revoga os refresh tokens da
 * conta em TODOS os aparelhos. Como os gates de entrada (perfil inativo, acesso
 * expirado, senha trocada, cadastro pendente) chamam signOut para desfazer a
 * sessão recém-criada, o padrão global transformava uma tentativa de login
 * recusada no computador em logout do celular que estava em campo — sem nenhum
 * aviso e sem relação com o que o usuário fez. Nenhum caminho deste arquivo quer
 * derrubar os outros dispositivos: quem faz isso, de propósito e com aviso, é o
 * heartbeat de sessão única.
 */
const SO_LOCAL = { scope: 'local' } as const;

// Busca perfil; grava plano/role no cache local p/ isDemo()/isAdmin().
// Filtra pelo próprio id: a RLS de admin retorna TODOS os perfis, então sem o filtro
// o maybeSingle() quebraria (várias linhas) para o usuário admin.
const PERFIL_VAZIO: Perfil = {
  plano: '', ativo: false, role: 'user', acessoExpiraEm: null, assinaturaStatus: '',
  papel: '', orgId: null, clienteId: null, sessaoToken: null, sessaoVistoEm: null,
  indisponivel: false,
};

/**
 * Espelha no localStorage o status da assinatura DA ORGANIZAÇÃO e devolve o status lido
 * ('' quando o servidor ainda não tem a migração).
 *
 * Por que RPC e não uma coluna do próprio perfil (achado C3): a RLS de `profiles`
 * (`profiles_select_own`) só deixa cada usuário ler a PRÓPRIA linha, e o webhook grava a
 * assinatura na linha do MESTRE da org. Um sub-login lendo `assinatura_status` da própria
 * linha via sempre o default 'trial' — org suspensa, funcionário em campo não via a barra,
 * gerava PDF (paywall furado) e "salvava" inspeção que a RLS recusava. `assinatura_org()` é
 * SECURITY DEFINER e resolve pela linha de `org_atual()`, exatamente a mesma fonte que a RLS
 * de escrita usa — espelho e servidor não podem divergir.
 *
 * Por que fora do select das colunas de acesso (achado C6): com as colunas de assinatura no
 * MESMO select de `papel/org_id/cliente_id/sessao_token`, um banco sem a migração faz o
 * PostgREST recusar o select inteiro e cair no fallback legado — que não traz org_id (app
 * abre vazio), nem papel='cliente' (portal quebra), nem sessão única. Isolando aqui, a
 * ausência da migração só desliga o espelho da assinatura.
 */
async function espelharAssinaturaDaOrg(): Promise<StatusAssinatura | ''> {
  try {
    const { data, error } = await supabase.rpc('assinatura_org');
    const status = (data as { status?: string } | null)?.status as StatusAssinatura | undefined;
    if (error || !status) {
      limparEstadoLocal();
      return '';
    }
    gravarEstadoLocal({ status, ate: (data as { ate?: string | null }).ate ?? null });
    return status;
  } catch {
    // RPC inexistente (pré-migração) ou offline: sem espelho, UI permissiva — o servidor
    // nesse cenário também não tem o enforcement por assinatura, então não há divergência.
    limparEstadoLocal();
    return '';
  }
}

// Exportada (só) para o teste em auth.test.ts exercitar o caminho real do login com o
// supabase mockado — sem isso, um teste que só chama limparEstadoLocal() diretamente não
// prova que o LOGIN aciona a limpeza (ver fix round 2, task-5-report.md).
export async function carregarPerfil(): Promise<Perfil> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user?.id;
  if (!uid) return { ...PERFIL_VAZIO };
  // Tenta com as colunas do controle de acesso; se a migração acesso_setup.sql
  // ainda não rodou (coluna inexistente), cai no select legado — deploy seguro.
  let data: Record<string, unknown> | null = null;
  let falha: FalhaPerfil = 'nenhuma';
  const res = await supabase
    .from('profiles')
    .select('plano, ativo, role, acesso_expira_em, papel, org_id, cliente_id, sessao_token, sessao_visto_em')
    .eq('id', uid)
    .maybeSingle();
  if (!res.error) {
    data = res.data as Record<string, unknown> | null;
  } else {
    falha = classificarFalhaPerfil(res.status, res.error.code);
    // Só tenta o select legado quando a falha é do ESQUEMA (coluna inexistente,
    // migração acesso_setup.sql ainda não rodada). Se o servidor está fora, a
    // segunda tentativa falharia igual e só atrasaria a tela.
    if (falha === 'nenhuma') {
      const legado = await supabase
        .from('profiles')
        .select('plano, ativo, role, acesso_expira_em')
        .eq('id', uid)
        .maybeSingle();
      if (legado.error) falha = classificarFalhaPerfil(legado.status, legado.error.code);
      else data = legado.data as Record<string, unknown> | null;
    }
  }
  // O servidor não disse nada sobre esta conta. Sai daqui SEM tocar no
  // localStorage: apagar `nr13_org_id`, `nr13_papel` ou o espelho da assinatura
  // aqui deixaria o app sem escopo de armazenamento e sem saber o que pode
  // fazer — pior do que o problema que causou a falha.
  if (falha === 'indisponivel') return { ...PERFIL_VAZIO, indisponivel: true };
  const plano = (data?.plano as string) ?? '';
  const ativo = (data?.ativo as boolean) ?? false;
  const role = (data?.role as string) ?? 'user';
  const acessoExpiraEm = (data?.acesso_expira_em as string) ?? null;
  const papel = ((data?.papel as string) ?? '') as Perfil['papel'];
  const orgId = (data?.org_id as string) ?? null;
  const clienteId = (data?.cliente_id as string) ?? null;
  if (plano) localStorage.setItem('nr13_plano', plano);
  localStorage.setItem('nr13_role', role);
  // Persistido para o aviso de expiração no Layout (banner "faltam X dias").
  if (acessoExpiraEm) localStorage.setItem('nr13_acesso_expira_em', acessoExpiraEm);
  else localStorage.removeItem('nr13_acesso_expira_em');
  localStorage.setItem('nr13_uid', uid); // usado pelas permissões por sub-login
  if (papel) localStorage.setItem('nr13_papel', papel);
  if (orgId) localStorage.setItem('nr13_org_id', orgId);
  if (clienteId) localStorage.setItem('nr13_cliente_id', clienteId);
  else localStorage.removeItem('nr13_cliente_id');
  // Espelho local da assinatura (Task 5): vem da ORG, por RPC — ver espelharAssinaturaDaOrg.
  // Sem status (servidor pré-migração), a função limpa o espelho: além de manter o fallback
  // seguro 'ativa' de statusAssinaturaLocal(), isso impede que uma conta anterior que fechou a
  // aba sem "Sair" (encerrarSessaoLocal nunca rodou) deixe 'somente_leitura' preso no
  // localStorage e a PRÓXIMA conta a logar no mesmo navegador herde o bloqueio.
  const assinaturaStatus = await espelharAssinaturaDaOrg();
  // Qual armazenamento esta organização usa (v1 ou v2) é decisão do SERVIDOR, e
  // precisa estar resolvida ANTES do primeiro lerTudo/ler — daí ficar aqui, logo
  // depois de `nr13_org_id` ser gravada (é dela que sai o escopo consultado).
  await sincronizarFlagDoServidor();
  return {
    plano, ativo, role, acessoExpiraEm, assinaturaStatus, papel, orgId, clienteId,
    sessaoToken: (data?.sessao_token as string) ?? null,
    sessaoVistoEm: (data?.sessao_visto_em as string) ?? null,
    indisponivel: false,
  };
}

// (O antigo `expirado(acessoExpiraEm)` foi REMOVIDO no fix do achado C2: julgar acesso só
// pela data era exatamente o bug — quem tem assinatura conhecida entra e degrada. Quem
// precisa dessa decisão usa `bloqueioEntrada`, que conhece as duas dimensões.)

// Adapta o Perfil para a função pura do gate de entrada. Exportada porque o polling do
// ModalAssinatura precisa da MESMA regra (não pode julgar "conta revogada" por uma data que,
// para assinante, é só o webhook de renovação atrasado).
export function perfilParaEntrada(perfil: {
  ativo: boolean;
  acessoExpiraEm: string | null;
  assinaturaStatus: StatusAssinatura | '';
}): ContaParaEntrada {
  return {
    ativo: perfil.ativo,
    acessoExpiraEm: perfil.acessoExpiraEm,
    assinaturaStatus: perfil.assinaturaStatus,
  };
}

/**
 * Fase 9 · 9G.1 — a hidratação do LOGIN também obedece ao boot leve.
 *
 * Esta linha era `await lerTudo()`, sem condição nenhuma: **o único caminho de
 * hidratação integral que a Fase 9 inteira não tinha coberto.** Com `boot_v9`
 * ligada, o boot pedia só o essencial e o login, segundos antes, já havia
 * baixado a organização inteira — o boot leve não estava desligado, estava
 * sendo desfeito.
 *
 * As três respostas são as mesmas de `hidratarNoBoot` (`app/bootArmazenamento`),
 * e precisam continuar sendo — `bootHidratacao.paridade.test.ts` compara as
 * duas decisões caso a caso:
 *
 *   · **cliente do Portal:** não hidrata. Quem entrega o dado dele é a Edge
 *     `portal_cliente`, que filtra pelos ativos vinculados. A policy do
 *     Postgres já recusaria a leitura direta, então aqui não havia vazamento —
 *     havia uma ida à rede que sempre voltava vazia;
 *   · **`boot_v9` ligada:** só o essencial;
 *   · **sem a flag:** `lerTudo()`, exatamente como hoje.
 *
 * **Por que ainda existe uma hidratação aqui.** Logo depois do login o
 * `RotaProtegida` chama `hidratarNoBoot()` e espera por ela, então esta chamada
 * é, hoje, trabalho repetido nos dois modos. Removê-la é limpeza da 9G.3 —
 * junto com os caminhos legados —, não desta etapa: enquanto as duas existirem,
 * o que não se pode é elas DISCORDAREM.
 */
async function aposEntrar(email: string): Promise<string> {
  localStorage.setItem('nr13_usuario_logado', normalizar(email));
  localStorage.setItem('nr13_ultimo_acesso', new Date().toLocaleString('pt-BR'));
  // `carregarPerfil` grava `nr13_org_id` e `nr13_papel` e sincroniza as flags do
  // servidor. As três decisões abaixo dependem disso — e por isso vêm DEPOIS.
  const { plano } = await carregarPerfil();
  await hidratarAposLogin();
  return plano;
}

/** A decisão isolada, para o teste alcançar (a suíte não faz login de verdade). */
export async function hidratarAposLogin(): Promise<ModoHidratacao> {
  const modo = modoHidratacaoDaSessao();
  await executarHidratacao(modo);
  return modo;
}

// ---- Eventos de uso (login/logout) p/ métricas do painel admin ----
function obterSessaoId(): string {
  let id = localStorage.getItem('nr13_sessao_id');
  if (!id) {
    id = (crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2));
    localStorage.setItem('nr13_sessao_id', id);
  }
  return id;
}

async function registrarEvento(tipo: 'login' | 'logout'): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    await supabase.from('login_events').insert({
      user_id: user.id,
      email: user.email ?? null,
      tipo,
      sessao_id: obterSessaoId(),
    });
  } catch {
    // métricas são best-effort; nunca bloqueiam o fluxo
  }
}

export async function login(email: string, senha: string): Promise<LoginResultado> {
  const { error } = await supabase.auth.signInWithPassword({
    email: normalizar(email),
    password: senha,
  });
  if (error) {
    return { sucesso: false, erro: traduzErro(error.message) };
  }
  return concluirEntrada(email);
}

// ── Entrar com Google (22/11/2026) ─────────────────────────────────────────
//
// O Google só AUTENTICA. Quem decide se a pessoa entra é o MESMO funil do
// login por senha (`concluirEntrada`): perfil, liberação, expiração, sessão
// única. Conta Google cujo e-mail não tem acesso ao NR-13 é deslogada na hora,
// com a explicação — o Supabase liga a identidade Google à conta existente
// quando o e-mail é o mesmo (e verificado), então quem já usa o sistema entra
// direto com o Google do mesmo e-mail.

/** Rota de volta do Google: a tela de login conclui a entrada ao reconhecer o parâmetro. */
export const RETORNO_OAUTH = '/login?oauth=google';

/**
 * O provedor Google está LIGADO no Supabase? (`/auth/v1/settings`, público.)
 * Sem isto, o botão apareceria e o clique devolveria "provider is not enabled".
 * Lembrado por sessão de aba: a resposta não muda enquanto a tela está aberta.
 */
let googleLigado: Promise<boolean> | null = null;
export function googleHabilitado(): Promise<boolean> {
  if (googleLigado) return googleLigado;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !chave) return Promise.resolve(false);
  googleLigado = fetch(`${url}/auth/v1/settings`, { headers: { apikey: chave } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { external?: { google?: boolean } } | null) => !!j?.external?.google)
    .catch(() => false);
  return googleLigado;
}

export async function loginComGoogle(): Promise<{ erro?: string }> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}${RETORNO_OAUTH}`,
      // Sempre deixa escolher a conta: quem tem duas contas Google não fica
      // preso na que o navegador lembrou.
      queryParams: { prompt: 'select_account' },
    },
  });
  return error ? { erro: traduzErro(error.message) } : {};
}

/**
 * Volta do Google: a sessão já foi criada pelo `detectSessionInUrl`. Daqui em
 * diante é o funil de sempre. Conta sem acesso sai deslogada, com a causa.
 */
export async function concluirEntradaGoogle(): Promise<LoginResultado> {
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user?.email;
  if (!email) {
    return { sucesso: false, erro: 'Não foi possível entrar com o Google. Tente de novo.' };
  }
  const r = await concluirEntrada(email);
  if (!r.sucesso && r.erro === 'Acesso ainda não liberado pelo administrador.') {
    return {
      ...r,
      erro: `A conta Google ${email} ainda não tem acesso ao NR-13. Se você já usa o sistema com outro e-mail, entre com ele; ou peça acesso ao administrador da sua empresa.`,
    };
  }
  return r;
}

/**
 * Nome e foto da conta para o topo do sistema — da identidade (Google traz
 * `avatar_url`/`picture` e `full_name`/`name`). Conta só com senha não tem
 * foto: o topo mostra as iniciais, como sempre.
 */
function guardarIdentidadeVisivel(meta: Record<string, unknown> | undefined): void {
  const foto = String(meta?.avatar_url ?? meta?.picture ?? '').trim();
  const nome = String(meta?.full_name ?? meta?.name ?? '').trim();
  if (foto.startsWith('https://')) localStorage.setItem('nr13_conta_foto', foto);
  else localStorage.removeItem('nr13_conta_foto');
  if (nome) localStorage.setItem('nr13_conta_nome', nome);
  else localStorage.removeItem('nr13_conta_nome');
}

/**
 * Atualiza nome/foto do topo a partir da sessão atual — para quem já estava
 * logado antes desta versão (a entrada só grava no login). Devolve o par.
 */
export async function atualizarIdentidadeVisivel(): Promise<{ foto: string | null; nome: string | null }> {
  const { data } = await supabase.auth.getSession();
  if (data.session) guardarIdentidadeVisivel(data.session.user.user_metadata as Record<string, unknown> | undefined);
  return { foto: localStorage.getItem('nr13_conta_foto'), nome: localStorage.getItem('nr13_conta_nome') };
}

/** O funil comum a toda entrada: senha ou Google. */
async function concluirEntrada(email: string): Promise<LoginResultado> {
  {
    const { data } = await supabase.auth.getSession();
    guardarIdentidadeVisivel(data.session?.user?.user_metadata as Record<string, unknown> | undefined);
  }
  // Gate de liberação/expiração: lê o perfil antes de liberar a entrada. Conta COM assinatura
  // conhecida entra mesmo suspensa e degrada para somente leitura (ver bloqueioEntrada).
  const perfil = await carregarPerfil();
  // Autenticou, mas não foi possível LER o perfil. Dizer "acesso não liberado
  // pelo administrador" seria mentir sobre a causa e mandar o usuário procurar
  // quem não pode ajudar.
  if (perfil.indisponivel) {
    await supabase.auth.signOut(SO_LOCAL);
    return {
      sucesso: false,
      erro: 'Não foi possível confirmar seu acesso: o servidor não respondeu. Tente de novo em alguns minutos.',
    };
  }
  const motivo = bloqueioEntrada(perfilParaEntrada(perfil), new Date());
  if (motivo === 'inativo') {
    // conta criada pelo botão "Assinar" esperando o pagamento: mostra a fatura em aberto
    const asaas = await minhaAssinaturaAsaas().catch(() => null);
    await supabase.auth.signOut(SO_LOCAL);
    if (asaas && (asaas.status === 'aguardando' || asaas.status === 'atrasada')) {
      return {
        sucesso: false,
        faturaPendente: asaas.faturaUrl ?? undefined,
        erro: 'Seu pagamento ainda não foi confirmado. Assim que ele cair, o acesso é liberado sozinho.',
      };
    }
    return { sucesso: false, erro: 'Acesso ainda não liberado pelo administrador.' };
  }
  if (motivo === 'expirado') {
    await supabase.auth.signOut(SO_LOCAL);
    if (perfil.plano === 'trial') {
      return { sucesso: false, trialExpirado: true, erro: 'Seu período de teste terminou.' };
    }
    return { sucesso: false, erro: 'Seu acesso expirou. Contate o administrador.' };
  }
  // Sessão única: este login passa a ser o dono da conta (ver assumirSessaoUnica).
  await assumirSessaoUnica(perfil);
  // Nova sessão de uso → novo sessao_id.
  localStorage.removeItem('nr13_sessao_id');
  // Registro local do último login (exibido na topbar) — não sincroniza.
  localStorage.setItem('nr13_ultimo_login', new Date().toISOString());
  const plano = await aposEntrar(email);
  await registrarEvento('login');
  return { sucesso: true, plano, papel: perfil.papel };
}

// ── Sessão única: lock por heartbeat em profiles (ver PLANO-CONTROLE-DE-ACESSO §7) ──
export const SESSAO_LIMITE_MS = 90_000; // heartbeat mais velho que isso = sessão abandonada
export const SESSAO_HEARTBEAT_MS = 30_000;

/**
 * Torna ESTE dispositivo o dono da sessão da conta.
 *
 * Antes isto RECUSAVA o login enquanto houvesse heartbeat vivo (< 90 s),
 * respondendo "Esta conta já está em uso em outro dispositivo". Recusar era o
 * erro: quem fecha a aba sem clicar em "Sair" deixa o lock aceso, e o dono
 * legítimo ficava travado fora da própria conta — sem nenhuma ação capaz de
 * destravar, porque a única saída (o "Sair") exige estar dentro. Bastava também
 * um celular esquecido com o app aberto para o computador nunca mais entrar: o
 * heartbeat renova o lock a cada 30 s, então a espera de "~2 minutos" prometida
 * na mensagem nunca terminava.
 *
 * O modelo correto já existia do outro lado: `iniciarHeartbeatSessao` derruba a
 * sessão que perdeu o token (App.tsx avisa e manda para o /login). Então o
 * último login vence e o dispositivo anterior sai — a conta continua valendo por
 * um dispositivo de cada vez, que é o objetivo da regra, sem trancar ninguém.
 *
 * Reentrada no MESMO aparelho preserva o token: sem isso, logar numa segunda aba
 * geraria um token novo e a primeira aba se derrubaria sozinha no heartbeat
 * seguinte.
 */
async function assumirSessaoUnica(perfil: Perfil): Promise<void> {
  try {
    const { data: sess } = await supabase.auth.getSession();
    const uid = sess.session?.user?.id;
    if (!uid) return;
    const tokenLocal = localStorage.getItem('nr13_sessao_token');
    const mesmoAparelho = !!tokenLocal && tokenLocal === perfil.sessaoToken;
    const meuToken = mesmoAparelho
      ? tokenLocal
      : (crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2));
    const { error } = await supabase
      .from('profiles')
      .update({ sessao_token: meuToken, sessao_visto_em: new Date().toISOString() })
      .eq('id', uid);
    if (error) return; // migração ainda não rodou: nada a marcar, login segue
    localStorage.setItem('nr13_sessao_token', meuToken);
  } catch {
    // best-effort: falha de rede não pode trancar o login
  }
}

// Heartbeat periódico + detecção de tomada de sessão. Chamar 1x no boot do app logado.
// onKick é chamado quando OUTRO dispositivo assumiu a conta.
export function iniciarHeartbeatSessao(onKick: () => void): () => void {
  let parado = false;
  async function bater() {
    if (parado) return;
    const meuToken = localStorage.getItem('nr13_sessao_token');
    if (!meuToken) return;
    try {
      const { data: sess } = await supabase.auth.getSession();
      const uid = sess.session?.user?.id;
      if (!uid) return;
      // update condicionado ao MEU token: se outro assumiu, atualiza 0 linhas.
      await supabase
        .from('profiles')
        .update({ sessao_visto_em: new Date().toISOString() })
        .eq('id', uid)
        .eq('sessao_token', meuToken);
      const { data } = await supabase.from('profiles').select('sessao_token').eq('id', uid).maybeSingle();
      const tokenServidor = (data as { sessao_token?: string } | null)?.sessao_token ?? null;
      if (tokenServidor && tokenServidor !== meuToken) {
        parado = true;
        onKick();
      }
    } catch {
      // offline: tenta no próximo tick
    }
  }
  const timer = window.setInterval(bater, SESSAO_HEARTBEAT_MS);
  void bater();
  return () => {
    parado = true;
    window.clearInterval(timer);
  };
}

async function liberarSessaoUnica(): Promise<void> {
  try {
    const meuToken = localStorage.getItem('nr13_sessao_token');
    if (!meuToken) return;
    const { data: sess } = await supabase.auth.getSession();
    const uid = sess.session?.user?.id;
    if (!uid) return;
    await supabase
      .from('profiles')
      .update({ sessao_token: null, sessao_visto_em: null })
      .eq('id', uid)
      .eq('sessao_token', meuToken);
  } catch {
    // best-effort
  }
}

export async function cadastrar(email: string, senha: string): Promise<LoginResultado> {
  const { data, error } = await supabase.auth.signUp({
    email: normalizar(email),
    password: senha,
    // SEM papel/org na metadata (25/10/2026). O que vai em `options.data` é
    // escrito por quem se cadastra, e o trigger `handle_new_user` não lê
    // metadata: auto-cadastro nasce SEMPRE mestre da própria organização.
    // Papel e org de sub-login só entram pelo upsert do service_role (org_admin).
  });
  if (error) {
    return { sucesso: false, erro: traduzErro(error.message) };
  }
  // Sem sessão = confirmação de e-mail ativada no painel Supabase.
  if (!data.session) {
    return { sucesso: false, precisaConfirmarEmail: true };
  }
  // Conta criada com sessão, mas o acesso depende de liberação do admin (perfil nasce ativo=false).
  // Encerra a sessão: usuário só entra após o admin liberar.
  await supabase.auth.signOut(SO_LOCAL);
  localStorage.removeItem('nr13_usuario_logado');
  localStorage.removeItem('nr13_plano');
  localStorage.removeItem('nr13_role');
  return { sucesso: false, aguardandoLiberacao: true };
}

// ── Cadastro automático de trial (48h) — fluxo da tela de login ─────────────
// 1. cadastroAutomaticoPermitido() → mostra/esconde o botão "Testar gratuitamente".
// 2. cadastrarTrial() → signUp com metadados; Supabase envia o código (template
//    "Confirm sign up" com {{ .Token }}, exige toggle "Confirm email" ligado).
// 3. confirmarCodigoTrial() → verifyOtp valida o código; a Edge Function `trial`
//    ativa a conta server-side (ativo + plano 'trial' + validade 48h); na volta,
//    entra pelo MESMO caminho do login (sessão única + carregarPerfil + lerTudo).

export interface DadosLeadTrial {
  nome: string;
  telefone: string;
  empresaNome: string;
}

// Extrai o corpo {erro} de um FunctionsHttpError (padrão de orgAdmin.ts).
async function erroDaFuncao(error: unknown, fallback: string): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.json();
      if (body?.erro) return String(body.erro);
    } catch {
      // corpo não-JSON: usa fallback
    }
  }
  const msg = (error as { message?: string } | null)?.message;
  return msg ? traduzErro(msg) : fallback;
}

export async function cadastroAutomaticoPermitido(): Promise<boolean> {
  try {
    const { data, error } = await supabase.functions.invoke('trial', { body: { action: 'status' } });
    if (error) return false;
    return data?.permitido === true;
  } catch {
    return false; // offline/função ausente: botão não aparece
  }
}

export async function cadastrarTrial(
  email: string,
  senha: string,
  lead: DadosLeadTrial,
): Promise<LoginResultado> {
  const { data, error } = await supabase.auth.signUp({
    email: normalizar(email),
    password: senha,
    options: {
      data: {
        nome: lead.nome,
        telefone: lead.telefone,
        empresa_nome: lead.empresaNome,
        origem: 'trial',
        // Sem `nr13_*`: o trigger ignoraria (ver `cadastrar`). Conta de trial
        // nasce mestre da própria organização pelo default do trigger.
      },
    },
  });
  if (error) return { sucesso: false, erro: traduzErro(error.message) };
  // signUp de e-mail já registrado NÃO retorna erro (proteção anti-enumeração do
  // Supabase): devolve um usuário "fake" sem identities. Detecta e avisa.
  const identities = (data.user as { identities?: unknown[] } | null)?.identities;
  if (Array.isArray(identities) && identities.length === 0) {
    return { sucesso: false, erro: 'Este e-mail já está cadastrado.' };
  }
  // Com "Confirm email" ligado não há sessão aqui — o código foi enviado.
  if (data.session) {
    // Toggle desligado no painel: sem código para digitar; encerra e avisa.
    await supabase.auth.signOut(SO_LOCAL);
    return { sucesso: false, erro: 'Confirmação de e-mail desativada no servidor. Contate o suporte.' };
  }
  return { sucesso: true, precisaConfirmarEmail: true };
}

export async function reenviarCodigoTrial(email: string): Promise<TrocaSenhaResultado> {
  const { error } = await supabase.auth.resend({ type: 'signup', email: normalizar(email) });
  if (error) return { sucesso: false, erro: traduzErro(error.message) };
  return { sucesso: true };
}

export async function confirmarCodigoTrial(
  email: string,
  codigo: string,
  lead: DadosLeadTrial,
): Promise<LoginResultado> {
  const { error: otpErr } = await supabase.auth.verifyOtp({
    email: normalizar(email),
    token: codigo.trim(),
    type: 'signup',
  });
  if (otpErr) return { sucesso: false, erro: traduzErro(otpErr.message) };

  // E-mail confirmado; ativação é 100% server-side (Edge Function `trial`).
  const { data, error } = await supabase.functions.invoke('trial', {
    body: {
      action: 'ativar_trial',
      nome: lead.nome,
      telefone: lead.telefone,
      empresa_nome: lead.empresaNome,
    },
  });
  if (error || !data?.ok) {
    const msg = await erroDaFuncao(error, 'Não foi possível concluir seu cadastro. Tente novamente.');
    await supabase.auth.signOut(SO_LOCAL);
    return { sucesso: false, erro: msg };
  }

  // Entra pelo mesmo caminho do login normal (sessão única + cache + métricas).
  const perfil = await carregarPerfil();
  await assumirSessaoUnica(perfil);
  localStorage.removeItem('nr13_sessao_id');
  localStorage.setItem('nr13_ultimo_login', new Date().toISOString());
  const plano = await aposEntrar(email);
  await registrarEvento('login');
  return { sucesso: true, plano, papel: perfil.papel };
}

// Faxina LOCAL da sessão (chaves de sessão + cache de dados), SEM ida à rede. Compartilhada
// entre o logout() normal e o listener de onAuthStateChange (BUG #8a): quando a sessão é
// perdida no meio do uso, a sessão do Supabase já caiu — não há signOut a fazer, só limpeza.
export function encerrarSessaoLocal(): void {
  localStorage.removeItem('nr13_usuario_logado');
  localStorage.removeItem('nr13_conta_foto');
  localStorage.removeItem('nr13_conta_nome');
  localStorage.removeItem('nr13_plano');
  localStorage.removeItem('nr13_role');
  localStorage.removeItem('nr13_sessao_id');
  localStorage.removeItem('nr13_cache_owner');
  localStorage.removeItem('nr13_papel');
  localStorage.removeItem('nr13_org_id');
  localStorage.removeItem('nr13_cliente_id');
  localStorage.removeItem('nr13_sessao_token');
  localStorage.removeItem('nr13_acesso_expira_em');
  // Espelho da assinatura (preservado da faxina do limparCacheDados p/ sobreviver à
  // hidratação periódica — ver CHAVES_PRESERVADAS em storage.ts): sem limpar aqui, um banco
  // ainda sem a migração (assinatura_setup.sql) jamais re-gravaria essas chaves no próximo
  // login, e o status de uma conta anterior vazaria para a próxima nesse mesmo navegador.
  // (Reforçado também na ENTRADA — ver o `else` em carregarPerfil — para o caso da aba
  // fechada sem passar por aqui.)
  limparEstadoLocal();
  // Zera os dados em cache para não vazarem ao próximo login (mesmo navegador).
  // Precisa vir ANTES de esquecer a flag: é ela que decide qual implementação
  // limpa (a da v2 zera o Map; a da v1 varre o localStorage).
  limparCacheDados();
  // A próxima conta pode usar a outra implementação: a decisão é por organização
  // e volta a ser tomada no login dela.
  localStorage.removeItem(CHAVE_FLAG_V2);
  zerarFlagEmMemoria();
}

/**
 * Encerra a sessão SÓ deste aparelho, sem liberar o lock de sessão única.
 *
 * É o que o dispositivo derrubado precisa fazer quando outro assume a conta:
 * `encerrarSessaoLocal()` sozinho limpa as chaves `nr13_*`, mas deixa o token do
 * Supabase válido — bastava recarregar a página para o `RotaProtegida` revalidar,
 * o `carregarPerfil` reescrever tudo e o aparelho voltar para dentro. A tomada de
 * posse virava enfeite.
 *
 * Diferente do `logout()`: NÃO chama `liberarSessaoUnica()`, porque o
 * `sessao_token` no servidor agora pertence ao outro aparelho — limpá-lo
 * derrubaria o lock de quem acabou de assumir.
 */
export async function encerrarSessaoDesteDispositivo(): Promise<void> {
  try {
    await supabase.auth.signOut(SO_LOCAL);
  } catch {
    // best-effort: mesmo sem rede, a faxina local abaixo precisa acontecer
  }
  encerrarSessaoLocal();
}

export async function logout(): Promise<void> {
  await registrarEvento('logout');
  await liberarSessaoUnica();
  await supabase.auth.signOut(SO_LOCAL);
  encerrarSessaoLocal();
}

// ── Troca de senha pelo próprio usuário ──────────────────────────────────────
// Fluxo com código por e-mail (Supabase recovery OTP):
//   1. enviarCodigoTrocaSenha(email)  → Supabase envia e-mail do template "Reset Password"
//      (o template PRECISA conter {{ .Token }} — ver CLAUDE.md §9, pendência de deploy).
//   2. trocarSenhaComCodigo(email, codigo, novaSenha) → verifyOtp(type 'recovery') valida o
//      código e cria sessão; updateUser grava a nova senha.
// Fluxo alternativo (logado, sem depender de e-mail): trocarSenhaComSenhaAtual().

export interface TrocaSenhaResultado {
  sucesso: boolean;
  erro?: string;
}

export async function enviarCodigoTrocaSenha(email: string): Promise<TrocaSenhaResultado> {
  const { error } = await supabase.auth.resetPasswordForEmail(normalizar(email));
  if (error) return { sucesso: false, erro: traduzErro(error.message) };
  return { sucesso: true };
}

// encerrarSessao=true: usado no fluxo "esqueci minha senha" da tela de login — o verifyOtp
// cria sessão SEM passar pelos gates de login (ativo/expiração/sessão única), então
// derrubamos a sessão e obrigamos o login normal com a senha nova.
export async function trocarSenhaComCodigo(
  email: string,
  codigo: string,
  novaSenha: string,
  encerrarSessao = false,
): Promise<TrocaSenhaResultado> {
  const { error: otpErr } = await supabase.auth.verifyOtp({
    email: normalizar(email),
    token: codigo.trim(),
    type: 'recovery',
  });
  if (otpErr) return { sucesso: false, erro: traduzErro(otpErr.message) };
  const { error } = await supabase.auth.updateUser({ password: novaSenha });
  if (error) {
    if (encerrarSessao) await supabase.auth.signOut(SO_LOCAL);
    return { sucesso: false, erro: traduzErro(error.message) };
  }
  if (encerrarSessao) await supabase.auth.signOut(SO_LOCAL);
  return { sucesso: true };
}

export async function trocarSenhaComSenhaAtual(
  senhaAtual: string,
  novaSenha: string,
): Promise<TrocaSenhaResultado> {
  const email = usuarioLogado();
  if (!email) return { sucesso: false, erro: 'Sessão expirada. Entre novamente.' };
  // Reautentica para confirmar a senha atual (mesmo usuário: não afeta a sessão única).
  const { error: confErr } = await supabase.auth.signInWithPassword({
    email: normalizar(email),
    password: senhaAtual,
  });
  if (confErr) return { sucesso: false, erro: 'Senha atual incorreta.' };
  const { error } = await supabase.auth.updateUser({ password: novaSenha });
  if (error) return { sucesso: false, erro: traduzErro(error.message) };
  return { sucesso: true };
}

// Troca de senha DIRETO NA TELA DE LOGIN (deslogado), sem e-mail: a prova de identidade
// é a senha atual. A sessão criada pelo signInWithPassword não passa pelos gates de
// liberação/expiração/sessão única, então é derrubada — o usuário entra pelo login normal.
export async function trocarSenhaNaTelaDeLogin(
  email: string,
  senhaAtual: string,
  novaSenha: string,
): Promise<TrocaSenhaResultado> {
  const { error: confErr } = await supabase.auth.signInWithPassword({
    email: normalizar(email),
    password: senhaAtual,
  });
  if (confErr) return { sucesso: false, erro: 'E-mail ou senha atual incorretos.' };
  const { error } = await supabase.auth.updateUser({ password: novaSenha });
  await supabase.auth.signOut(SO_LOCAL);
  if (error) return { sucesso: false, erro: traduzErro(error.message) };
  return { sucesso: true };
}

// ── Papéis da organização (≠ role admin da plataforma) ──
export function papelAtual(): PapelOrg | '' {
  return (localStorage.getItem('nr13_papel') || '') as PapelOrg | '';
}
export function isMestre(): boolean {
  // Contas antigas (pré-migração) não têm papel gravado: tratadas como mestre (dona da org).
  const p = papelAtual();
  return p === 'mestre' || p === '';
}
export function isGerente(): boolean { return papelAtual() === 'gerente'; }
export function isFuncionario(): boolean { return papelAtual() === 'funcionario'; }
export function isCliente(): boolean { return papelAtual() === 'cliente'; }
export function clienteIdAtual(): string | null { return localStorage.getItem('nr13_cliente_id'); }

// Matriz de escrita por papel e prefixo de chave (PLANO §8). RLS dá o piso
// (org + não-cliente); aqui refinamos gerente/funcionário na aplicação.
export function podeEscrever(chave: string): boolean {
  const p = papelAtual();
  if (p === '' || p === 'mestre') return true;
  if (p === 'cliente') return false;
  if (p === 'gerente') return !chave.startsWith('nr13_minha_empresa');
  // funcionário: só dados de campo (inspeções e formulários dos containers)
  return chave.startsWith('nr13_docs_') || chave.startsWith('nr13_inspecao') || chave.startsWith('nr13_injecao');
}

export function usuarioLogado(): string | null {
  return localStorage.getItem('nr13_usuario_logado');
}

export function isVip(email: string | null): boolean {
  return !!email && VIP_USERS.includes(email.toLowerCase());
}

export function isAdmin(): boolean {
  return (localStorage.getItem('nr13_role') || '').toLowerCase() === 'admin';
}

export function isDemo(): boolean {
  return (localStorage.getItem('nr13_plano') || '').toLowerCase().includes('demonstra');
}

// Conta em período de teste (cadastro automático de 48h). O prazo em si vive em
// nr13_acesso_expira_em (mesma mecânica de expiração das contas normais).
export function isTrial(): boolean {
  return (localStorage.getItem('nr13_plano') || '').toLowerCase() === 'trial';
}

// Confirma no Supabase se a sessão segue válida e o perfil ativo/não expirado. Limpa sessão se revogado.
export async function verificarAcesso(): Promise<VerificaAcessoResultado> {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      await logout();
      return { ativo: false };
    }
    const perfil = await carregarPerfil();
    // O servidor não respondeu sobre a conta (cota estourada, 5xx, rede). Mantém
    // a sessão: com o armazenamento v2 os dados estão no IndexedDB e o trabalho
    // de campo continua, subindo quando o serviço voltar. Deslogar aqui jogaria
    // fora essa capacidade sem que ninguém tenha revogado nada.
    if (perfil.indisponivel) return { ativo: true, servidorIndisponivel: true };
    // Mesma regra do login: assinatura conhecida NÃO desloga — degrada para somente leitura
    // (sem isto, toda conta que entra em 'somente_leitura' era expulsa no próximo carregamento
    // e a barra/modal de regularização viravam código morto — achado C2).
    if (bloqueioEntrada(perfilParaEntrada(perfil), new Date())) {
      await logout();
      return { ativo: false };
    }
    return { ativo: true, plano: perfil.plano };
  } catch (e) {
    // Exceção só acontece em falha de transporte — o supabase-js devolve `{ error }`
    // para tudo o que teve resposta HTTP. Mantém a sessão local, não força logout.
    return { ativo: true, servidorIndisponivel: ehFalhaDeTransporte(e) };
  }
}

function traduzErro(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'Este e-mail já possui cadastro.';
  if (m.includes('password should be')) return 'A senha é muito curta (mínimo 6 caracteres).';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (m.includes('token has expired') || m.includes('otp_expired') || (m.includes('invalid') && m.includes('token')))
    return 'Código inválido ou expirado. Solicite um novo código.';
  if (m.includes('security purposes') || m.includes('rate limit') || m.includes('too many requests'))
    return 'Muitas tentativas. Aguarde um minuto e tente novamente.';
  if (m.includes('should be different') || m.includes('same_password') || m.includes('different from the old'))
    return 'A nova senha precisa ser diferente da senha atual.';
  return msg;
}
