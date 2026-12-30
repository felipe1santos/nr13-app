// Liga pagamentos do Asaas às contas do NR13 e confere a situação com o Asaas (só GET lá).
// Deploy: npx supabase functions deploy asaas_sync --no-verify-jwt
// Usa o segredo ASAAS_API_KEY já existente. A conta Asaas também atende outros sistemas (Menuzia):
// por isso NADA é ligado por e-mail sozinho — o dono escolhe a cobrança no painel.
//
// Ações (POST { acao }):
//   buscar      { termo }                         admin · assinaturas e cobranças avulsas do cliente
//   vincular    { profile_id, asaas_id, plano? }  admin · sub_... ou pay_... (avulsa exige o plano)
//   sincronizar                                   admin · confere todas as ligadas
//   diario                                        pg_cron · o mesmo, uma vez por dia (reserva a data)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { AsaasHttp, lerAsaas } from '../_shared/asaasApi.ts';
import { DIAS_CARENCIA, STATUS_PAGO, acessoFixo, estadoDaAssinatura, fimDoDia, linhaPagamento, maior, planoDoCiclo, somarCiclo, statusPagamento, type CobrancaAsaas, type EstadoAsaas, type Plano } from '../_shared/asaasRegras.ts';

const TETO = 50;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const enc = encodeURIComponent;

interface Cliente { id: string; name?: string; email?: string; mobilePhone?: string; phone?: string; cpfCnpj?: string; company?: string }
interface Sub { id: string; customer: string; value: number; cycle?: string; status?: string; deleted?: boolean; nextDueDate?: string; description?: string; billingType?: string }
interface Lista<T> { data?: T[] }

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } });
const falhou = (oque: string, e: { message: string } | null) => { if (e) throw new Error(`${oque}: ${e.message}`); };

const comprador = (c: Cliente) => ({
  comprador_nome: c.name ?? null, comprador_empresa: c.company ?? null, comprador_email: c.email ?? null,
  comprador_celular: c.mobilePhone ?? c.phone ?? null, comprador_documento: c.cpfCnpj ?? null,
});

/** Grava a situação na conta. `exato` = vínculo feito pelo dono; sem ele a data nunca encurta. */
async function aplicarNaConta(profileId: string, e: EstadoAsaas, exato: boolean) {
  const { data: p, error } = await admin.from('profiles').select('assinatura_ate, plano, classificacao').eq('id', profileId).maybeSingle();
  falhou('ler conta', error);
  if (!p || acessoFixo(p.classificacao) || !e.ate) return null;
  const ate = exato || e.status === 'cancelada' ? e.ate : maior(p.assinatura_ate, e.ate);
  const vale = new Date(ate).getTime() > Date.now();
  const status = !vale ? 'somente_leitura' : e.status === 'atrasada' ? 'graca' : e.status === 'cancelada' ? 'cancelada_no_prazo' : 'ativa';
  // A conferência diária não desfaz bloqueio manual do dono; só libera quem estava esperando pagar
  const { error: eUp } = await admin.from('profiles').update({
    assinatura_status: status, assinatura_ate: ate, acesso_expira_em: ate, plano: vale ? 'completo' : 'expirado',
    ...(vale && (exato || p.plano === 'aguardando_pagamento') ? { ativo: true } : {}),
  }).eq('id', profileId);
  falhou('atualizar conta', eUp);
  return { ate, status };
}

async function sincronizarSub(subId: string, profileId: string, exato: boolean) {
  const sub = await lerAsaas<Sub>(`/subscriptions/${enc(subId)}`);
  const plano = planoDoCiclo(sub.cycle);
  if (!plano) throw new Error(`Ciclo ${sub.cycle} não é mensal nem anual.`);
  const [cliente, lista] = await Promise.all([
    lerAsaas<Cliente>(`/customers/${enc(sub.customer)}`),
    lerAsaas<Lista<CobrancaAsaas>>(`/subscriptions/${enc(subId)}/payments?limit=100`),
  ]);
  const cobrancas = lista.data ?? [];
  const e = estadoDaAssinatura(sub, cobrancas, plano);
  const { data: atual, error: eLer } = await admin.from('asaas_assinaturas').select('comprador_empresa').eq('asaas_assinatura_id', subId).maybeSingle();
  falhou('ler assinatura', eLer);
  const dados = comprador(cliente);
  const { error } = await admin.from('asaas_assinaturas').upsert({
    profile_id: profileId, plano, valor: sub.value, asaas_cliente_id: sub.customer, asaas_assinatura_id: subId,
    status: e.status, ultima_cobranca_id: e.ultimaPaga?.id ?? cobrancas[0]?.id ?? null, proximo_vencimento: e.proximo,
    pago_em: e.ultimaPaga ? linhaPagamento(e.ultimaPaga, profileId, subId, plano).pago_em ?? new Date().toISOString() : null,
    forma_pagamento: e.ultimaPaga?.billingType ?? sub.billingType ?? null, ...dados,
    comprador_empresa: dados.comprador_empresa ?? atual?.comprador_empresa ?? null, atualizado_em: new Date().toISOString(),
  }, { onConflict: 'asaas_assinatura_id' });
  falhou('gravar assinatura', error);
  if (cobrancas.length) {
    const { error: ePag } = await admin.from('pagamentos_assinatura').upsert(cobrancas.map((c) => linhaPagamento(c, profileId, subId, plano)));
    falhou('gravar pagamentos', ePag);
  }
  return e;
}

async function sincronizarTodas() {
  const { data, error } = await admin.from('asaas_assinaturas').select('asaas_assinatura_id, profile_id, status, criado_em')
    .not('asaas_assinatura_id', 'is', null).order('atualizado_em', { ascending: true }).limit(TETO);
  falhou('listar assinaturas', error);
  const falhas: string[] = [];
  const porConta = new Map<string, { e: EstadoAsaas; quando: string }>();
  for (const a of data ?? []) {
    try {
      const e = await sincronizarSub(a.asaas_assinatura_id, a.profile_id, false);
      // a conta segue a assinatura em vigor; entre iguais, a mais nova
      const antes = porConta.get(a.profile_id);
      const peso = (x: EstadoAsaas) => (x.ate ? (x.status === 'cancelada' ? 1 : 2) : 0);
      if (!antes || peso(e) > peso(antes.e) || (peso(e) === peso(antes.e) && a.criado_em > antes.quando)) porConta.set(a.profile_id, { e, quando: a.criado_em });
    } catch (x) {
      falhas.push(`${a.asaas_assinatura_id}: ${(x as Error).message}`);
    }
  }
  for (const [id, { e }] of porConta) {
    try { await aplicarNaConta(id, e, false); } catch (x) { falhas.push(`${id}: ${(x as Error).message}`); }
  }
  if (falhas.length) console.error('asaas_sync:', falhas.join(' | '));
  return { conferidas: data?.length ?? 0, falhas: falhas.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ erro: 'Dados inválidos' }, 400); }
  const acao = String(b.acao ?? '');

  try {
    if (acao === 'diario') {
      const id = `sync-${new Date().toISOString().slice(0, 10)}`;
      const { error } = await admin.from('asaas_eventos').insert({ id, evento: 'SYNC_DIARIO' });
      if (error) return json({ ok: true, repetido: true });
      const r = await sincronizarTodas();
      await admin.from('asaas_eventos').update({ resultado: `${r.conferidas} conferida(s), ${r.falhas} falha(s)` }).eq('id', id);
      return json({ ok: true });
    }

    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(token);
    const { data: eu } = u?.user ? await admin.from('profiles').select('role').eq('id', u.user.id).maybeSingle() : { data: null };
    if (eu?.role !== 'admin') return json({ erro: 'Acesso restrito ao administrador.' }, 403);

    if (acao === 'sincronizar') return json({ ok: true, ...(await sincronizarTodas()) });

    if (acao === 'buscar') {
      const termo = String(b.termo ?? '').trim();
      if (termo.length < 3) return json({ erro: 'Digite ao menos 3 letras do nome ou o e-mail.' }, 400);
      const campo = termo.includes('@') ? 'email' : 'name';
      const clientes = (await lerAsaas<Lista<Cliente>>(`/customers?${campo}=${enc(termo)}&limit=5`)).data ?? [];
      const itens = (await Promise.all(clientes.map(async (c) => {
        const [subs, pags] = await Promise.all([
          lerAsaas<Lista<Sub>>(`/subscriptions?customer=${enc(c.id)}&includeDeleted=true&limit=10`),
          lerAsaas<Lista<CobrancaAsaas & { description?: string }>>(`/payments?customer=${enc(c.id)}&limit=20`),
        ]);
        const base = { cliente: c.name ?? '', email: c.email ?? null };
        return [
          ...(subs.data ?? []).map((s) => ({ ...base, id: s.id, tipo: 'assinatura', valor: s.value, plano: planoDoCiclo(s.cycle), descricao: s.description ?? null, data: s.nextDueDate ?? null, encerrada: !!s.deleted || s.status !== 'ACTIVE' })),
          ...(pags.data ?? []).filter((p) => !p.subscription && STATUS_PAGO.includes(p.status))
            .map((p) => ({ ...base, id: p.id, tipo: 'avulsa', valor: p.value, plano: null, descricao: p.description ?? null, data: p.dueDate, encerrada: false })),
        ];
      }))).flat();
      return json({ itens });
    }

    if (acao === 'vincular') {
      const profileId = String(b.profile_id ?? '');
      const id = String(b.asaas_id ?? '');
      const { data: p } = await admin.from('profiles').select('id, org_id, papel').eq('id', profileId).maybeSingle();
      if (!p || (p.papel && p.papel !== 'mestre')) return json({ erro: 'Conta não encontrada.' }, 404);
      const avulsa = id.startsWith('pay_');
      if (!avulsa && !id.startsWith('sub_')) return json({ erro: 'Cobrança inválida.' }, 400);
      const { data: dono } = await admin.from('asaas_assinaturas').select('profile_id').eq(avulsa ? 'ultima_cobranca_id' : 'asaas_assinatura_id', id).limit(1).maybeSingle();
      if (dono && dono.profile_id !== profileId) return json({ erro: 'Este pagamento já está ligado a outra conta.' }, 409);

      if (!avulsa) {
        const e = await sincronizarSub(id, profileId, true);
        return json({ ok: true, acesso: await aplicarNaConta(profileId, e, true) });
      }
      if (dono) return json({ erro: 'Esta cobrança já está ligada a esta conta.' }, 409);
      const plano = String(b.plano ?? '') as Plano;
      if (plano !== 'mensal' && plano !== 'anual') return json({ erro: 'Diga se a cobrança avulsa vale 1 mês ou 1 ano.' }, 400);
      const c = await lerAsaas<CobrancaAsaas>(`/payments/${enc(id)}`);
      if (c.subscription || statusPagamento(c) !== 'pago') return json({ erro: 'Esta cobrança não é um pagamento avulso recebido.' }, 400);
      const cliente = await lerAsaas<Cliente>(`/customers/${enc(String(c.customer))}`);
      const linha = linhaPagamento(c, profileId, null, plano);
      const proximo = somarCiclo(c.dueDate, plano);
      const { error } = await admin.from('asaas_assinaturas').insert({
        profile_id: profileId, plano, valor: c.value, asaas_cliente_id: c.customer, avulsa: true, status: 'ativa',
        ultima_cobranca_id: c.id, proximo_vencimento: proximo, pago_em: linha.pago_em ?? new Date().toISOString(),
        forma_pagamento: c.billingType ?? null, ...comprador(cliente),
      });
      falhou('gravar cobrança', error);
      const { error: ePag } = await admin.from('pagamentos_assinatura').upsert(linha);
      falhou('gravar pagamento', ePag);
      const e: EstadoAsaas = { status: 'ativa', proximo, ate: fimDoDia(proximo, DIAS_CARENCIA), ultimaPaga: c };
      return json({ ok: true, acesso: await aplicarNaConta(profileId, e, true) });
    }
    return json({ erro: 'Ação desconhecida' }, 400);
  } catch (e) {
    console.error('asaas_sync:', (e as Error).message);
    if (e instanceof AsaasHttp) return json({ erro: e.status === 404 ? 'Não encontrei essa cobrança no Asaas.' : 'O Asaas não respondeu. Tente de novo em instantes.' }, 502);
    return json({ erro: 'Não foi possível concluir. Tente de novo em instantes.' }, 500);
  }
});
