// Cria a assinatura do Sistema NR13 no Asaas e devolve o link da fatura (Pix, boleto ou cartão).
// Deploy: Supabase Dashboard → Edge Functions → "asaas_assinar", Verify JWT DESLIGADO (o botão do
// login é público). Segredos (Edge Functions → Secrets): ASAAS_API_KEY (mesma chave da Menuzia),
// ASAAS_API_URL opcional (sandbox: https://api-sandbox.asaas.com/v3).
//
// Três caminhos (supabase/assinatura_asaas.sql):
//  1. Logado (Authorization do usuário): assina/regulariza a PRÓPRIA org (barra de assinatura).
//  2. Sem login, e-mail novo: cria a conta com a senha escolhida, INATIVA até pagar
//     (handle_new_user cria o perfil com ativo=false) — o webhook libera no pagamento.
//  3. Sem login, e-mail que já tem conta: só segue se a senha bater (conta vencida pagando na
//     tela de login). Nunca cria cobrança para conta de outra pessoa.
// Clique repetido devolve a mesma fatura em aberto; trocar de plano antes de pagar cancela a antiga.
// Limites: 5 cadastros por IP por hora e 60 por dia no total (o botão é público).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const ASAAS_URL = (Deno.env.get('ASAAS_API_URL') || 'https://api.asaas.com/v3').replace(/\/$/, '');

const PLANOS = {
  mensal: { valor: 197, ciclo: 'MONTHLY', descricao: 'Sistema NR13 · plano mensal' },
  anual: { valor: 997, ciclo: 'YEARLY', descricao: 'Sistema NR13 · plano anual' },
} as const;
type Plano = keyof typeof PLANOS;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const erro = (mensagem: string, status = 400) => json({ erro: mensagem }, status);

class AsaasErro extends Error {}

async function asaas<T>(metodo: 'GET' | 'POST' | 'DELETE', caminho: string, corpo?: unknown): Promise<T> {
  const chave = Deno.env.get('ASAAS_API_KEY');
  if (!chave) throw new AsaasErro('Pagamento indisponível no momento (configuração). Fale com o suporte.');
  const res = await fetch(`${ASAAS_URL}${caminho}`, {
    method: metodo,
    headers: { access_token: chave, Accept: 'application/json', 'User-Agent': 'SistemaNR13', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const texto = await res.text();
  let j: Record<string, unknown> = {};
  try { j = texto ? JSON.parse(texto) : {}; } catch { j = {}; }
  if (!res.ok) {
    console.error(`asaas ${metodo} ${caminho.split('?')[0]} → ${res.status} ${texto.slice(0, 200)}`);
    const desc = (Array.isArray(j.errors) ? j.errors as { description?: string }[] : []).map((e) => e.description ?? '').join('; ');
    if (/cpf|cnpj/i.test(desc)) throw new AsaasErro('CPF ou CNPJ inválido. Confira os números.');
    if (/telefone|phone|celular/i.test(desc)) throw new AsaasErro('Celular inválido. Use DDD + número.');
    throw new AsaasErro('Não foi possível gerar a cobrança agora. Tente de novo em instantes.');
  }
  return j as T;
}

const soDigitos = (s: unknown) => String(s ?? '').replace(/\D/g, '');
const hojeSP = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function cpfValido(c: string): boolean {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}
function cnpjValido(c: string): boolean {
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => { const p = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * p[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erro('Método não permitido', 405);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return erro('Dados inválidos'); }

  const plano = String(b.plano ?? '') as Plano;
  if (!(plano in PLANOS)) return erro('Escolha o plano mensal ou anual.');
  const nome = String(b.nome ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
  const empresa = String(b.empresa ?? '').trim().slice(0, 120);
  const celular = soDigitos(b.celular).replace(/^55(?=\d{10,11}$)/, '');
  const documento = soDigitos(b.documento);
  if (nome.length < 3) return erro('Informe seu nome completo.');
  if (celular.length < 10 || celular.length > 11) return erro('Celular inválido. Use DDD + número.');
  if (!cpfValido(documento) && !cnpjValido(documento)) return erro('CPF ou CNPJ inválido. Confira os números.');
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 60) || null;

  // ── quem está assinando ────────────────────────────────────────────────────
  let orgId: string | null = null;
  let email = '';
  let contaNova = false;
  let criadoAgora: string | null = null; // usuário criado nesta chamada (desfaz se o Asaas falhar)

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: logado } = token && token !== ANON_KEY ? await admin.auth.getUser(token) : { data: { user: null } };

  if (logado?.user) {
    const { data: p } = await admin.from('profiles').select('id, org_id, email, role, papel').eq('id', logado.user.id).maybeSingle();
    if (!p) return erro('Conta não encontrada.', 404);
    if (p.papel === 'cliente') return erro('Acesso de cliente não assina o sistema.', 403);
    orgId = (p.org_id as string) ?? (p.id as string);
    const { data: mestre } = await admin.from('profiles').select('email').eq('id', orgId).maybeSingle();
    email = String(mestre?.email ?? p.email ?? '').toLowerCase();
  } else {
    email = String(b.email ?? '').trim().toLowerCase();
    const senha = String(b.senha ?? '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return erro('E-mail inválido.');
    if (senha.length < 6) return erro('A senha precisa ter no mínimo 6 caracteres.');

    const { data: existente } = await admin.from('profiles').select('id, org_id, papel').eq('email', email).maybeSingle();
    if (existente) {
      // conta já existe: só com a senha certa (ninguém gera cobrança na conta dos outros)
      const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
      const { error: e } = await anon.auth.signInWithPassword({ email, password: senha });
      if (e) return erro('Este e-mail já tem conta. Use a senha dela para assinar, ou "Esqueci / trocar senha".', 401);
      if (existente.papel === 'cliente') return erro('Acesso de cliente não assina o sistema.', 403);
      orgId = (existente.org_id as string) ?? (existente.id as string);
    } else {
      // limites do botão público
      const umaHora = new Date(Date.now() - 3600_000).toISOString();
      const umDia = new Date(Date.now() - 86400_000).toISOString();
      if (ip) {
        const { count } = await admin.from('asaas_assinaturas').select('id', { count: 'exact', head: true }).eq('ip', ip).eq('conta_nova', true).gte('criado_em', umaHora);
        if ((count ?? 0) >= 5) return erro('Muitos cadastros seguidos deste endereço. Tente de novo em 1 hora.', 429);
      }
      const { count: dia } = await admin.from('asaas_assinaturas').select('id', { count: 'exact', head: true }).eq('conta_nova', true).gte('criado_em', umDia);
      if ((dia ?? 0) >= 60) return erro('Cadastro temporariamente indisponível. Fale com a equipe pelo WhatsApp.', 429);

      const { data: novo, error: e } = await admin.auth.admin.createUser({
        email, password: senha, email_confirm: true,
        user_metadata: { full_name: nome, name: nome, empresa },
      });
      if (e || !novo?.user) {
        console.error('asaas_assinar: criar usuário', e?.message);
        return erro('Não foi possível criar sua conta agora. Tente de novo em instantes.', 500);
      }
      orgId = novo.user.id;
      criadoAgora = novo.user.id;
      contaNova = true;
      // perfil nasce INATIVO (handle_new_user); fica assim até o pagamento confirmar
      await admin.from('profiles').update({ ativo: false, plano: 'aguardando_pagamento' }).eq('id', orgId);
    }
  }

  const desfazer = async () => {
    if (criadoAgora) await admin.auth.admin.deleteUser(criadoAgora).catch(() => undefined);
  };

  try {
    // ── fatura em aberto: devolve a mesma (mesmo plano) ou troca de plano ───────
    const { data: aberta } = await admin.from('asaas_assinaturas').select('*')
      .eq('profile_id', orgId).in('status', ['aguardando', 'atrasada']).order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (aberta && aberta.plano === plano && aberta.fatura_url) return json({ faturaUrl: aberta.fatura_url, reaproveitada: true });
    if (aberta?.status === 'atrasada') {
      // atrasada no mesmo plano sem link guardado cai aqui só se não tiver fatura; outra troca de plano espera o pagamento
      if (aberta.fatura_url) return json({ faturaUrl: aberta.fatura_url, reaproveitada: true });
    }
    if (aberta?.status === 'aguardando' && aberta.asaas_assinatura_id) {
      await asaas('DELETE', `/subscriptions/${encodeURIComponent(aberta.asaas_assinatura_id)}`).catch(() => undefined);
      await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: new Date().toISOString() }).eq('id', aberta.id);
    }

    // 1ª cobrança vence hoje, ou no dia em que o acesso atual acaba (quem ainda tem período pago)
    const { data: org } = await admin.from('profiles').select('assinatura_ate, acesso_expira_em').eq('id', orgId).maybeSingle();
    const fim = String(org?.assinatura_ate ?? org?.acesso_expira_em ?? '').slice(0, 10);
    const vencimento = fim && fim > hojeSP() ? fim : hojeSP();

    const p = PLANOS[plano];
    const cliente = await asaas<{ id: string }>('POST', '/customers', {
      name: empresa ? `${nome} · ${empresa}`.slice(0, 120) : nome, email, mobilePhone: celular, cpfCnpj: documento,
      externalReference: `nr13:${orgId}`, notificationDisabled: false,
    });
    const assinatura = await asaas<{ id: string; value?: number }>('POST', '/subscriptions', {
      customer: cliente.id, billingType: 'UNDEFINED', value: p.valor, nextDueDate: vencimento, cycle: p.ciclo,
      description: p.descricao, externalReference: `nr13:${orgId}`,
    });
    const cobrancas = await asaas<{ data?: { id: string; invoiceUrl?: string; dueDate?: string }[] }>('GET', `/subscriptions/${encodeURIComponent(assinatura.id)}/payments?limit=1`);
    const primeira = cobrancas.data?.[0];
    const faturaUrl = primeira?.invoiceUrl ?? null;

    const { error: eIns } = await admin.from('asaas_assinaturas').insert({
      profile_id: orgId, plano, valor: assinatura.value ?? p.valor, asaas_cliente_id: cliente.id, asaas_assinatura_id: assinatura.id,
      status: 'aguardando', fatura_url: faturaUrl, ultima_cobranca_id: primeira?.id ?? null,
      proximo_vencimento: primeira?.dueDate ?? vencimento, ip, conta_nova: contaNova,
      comprador_nome: nome, comprador_empresa: empresa || null, comprador_email: email,
      comprador_celular: celular, comprador_documento: documento,
    });
    if (eIns) {
      console.error('asaas_assinar: gravar assinatura', eIns.message);
      await asaas('DELETE', `/subscriptions/${encodeURIComponent(assinatura.id)}`).catch(() => undefined);
      await desfazer();
      return erro('Não foi possível registrar a assinatura. Tente de novo.', 500);
    }
    if (!faturaUrl) return erro('Assinatura criada, mas a fatura ainda não ficou pronta. Tente de novo em 1 minuto.', 502);
    return json({ faturaUrl, contaNova });
  } catch (e) {
    await desfazer();
    if (e instanceof AsaasErro) return erro(e.message, 502);
    console.error('asaas_assinar:', (e as Error).message);
    return erro('Não foi possível gerar a cobrança agora. Tente de novo em instantes.', 500);
  }
});
