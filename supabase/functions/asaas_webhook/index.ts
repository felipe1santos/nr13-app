// Webhook do Asaas para o Sistema NR13: libera, renova, avisa atraso e retira o acesso.
// Deploy: Supabase Dashboard → Edge Functions → "asaas_webhook", Verify JWT DESLIGADO.
// Segredos: ASAAS_API_KEY (mesma da Menuzia) e ASAAS_WEBHOOK_TOKEN (o mesmo texto cadastrado no
// campo "Token de autenticação" do webhook no painel do Asaas). Sem o token configurado: 401.
// URL no Asaas: https://qqsesrntfvmdxqxrfvmw.supabase.co/functions/v1/asaas_webhook
// Eventos: PAYMENT_CONFIRMED, PAYMENT_RECEIVED, PAYMENT_OVERDUE, PAYMENT_DELETED, PAYMENT_REFUNDED,
// PAYMENT_CHARGEBACK_REQUESTED. A conta Asaas é a mesma da Menuzia: cobrança de assinatura que
// não está em asaas_assinaturas é dela e é ignorada (200).
//
// Regras (mesmas da Menuzia e do kiwify_webhook):
// - Pagou: acesso até o vencimento + 1 ciclo (1 mês ou 1 ano) + 5 dias de carência; nunca encurta.
//   Primeira vez libera a conta (ativo=true) — conta nova do botão do login nasce inativa.
// - Atrasou: status 'graca' (aviso na barra); o acesso segue até a data já paga + carência e,
//   passando dela, o sistema fica só leitura (statusEfetivo / RLS assinatura_permite_escrita).
// - Estorno/chargeback: só leitura na hora. Cobrança apagada: reconsulta a assinatura no Asaas;
//   só cancela se ela estiver inativa lá, e mesmo assim o acesso vai até a data paga.
// - O corpo do webhook não é confiável: a cobrança é RECONSULTADA na API antes de qualquer efeito.
// - O id do evento é gravado antes do efeito; se o efeito falhar, o id é apagado e responde 500
//   (o Asaas reenvia). Repetido → 200 sem efeito.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ASAAS_URL = (Deno.env.get('ASAAS_API_URL') || 'https://api.asaas.com/v3').replace(/\/$/, '');
const DIAS_CARENCIA = 5;

const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function iguais(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function asaas<T>(caminho: string): Promise<T> {
  const res = await fetch(`${ASAAS_URL}${caminho}`, {
    headers: { access_token: Deno.env.get('ASAAS_API_KEY') ?? '', Accept: 'application/json', 'User-Agent': 'SistemaNR13' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Asaas ${caminho.split('?')[0]} → ${res.status}`);
  return (await res.json()) as T;
}

/** vencimento (AAAA-MM-DD) + 1 mês ou 1 ano + carência, às 23:59 de São Paulo (02:59 UTC do dia seguinte). */
function novaValidade(vencimento: string, plano: string): string {
  const [a, m, d] = vencimento.split('-').map(Number);
  const base = new Date(Date.UTC(a, m - 1, d));
  if (plano === 'anual') base.setUTCFullYear(base.getUTCFullYear() + 1);
  else base.setUTCMonth(base.getUTCMonth() + 1);
  base.setUTCDate(base.getUTCDate() + DIAS_CARENCIA + 1);
  base.setUTCHours(2, 59, 0, 0);
  return base.toISOString();
}

const maior = (a: string | null, b: string) => (a && new Date(a).getTime() > new Date(b).getTime() ? a : b);
const futuro = (ate: string | null) => !ate || new Date(ate).getTime() > Date.now();

Deno.serve(async (req) => {
  if (req.method !== 'POST') return resp({ erro: 'Método não permitido' }, 405);
  const esperado = Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? '';
  const recebido = req.headers.get('asaas-access-token') ?? '';
  if (esperado.length < 16 || !iguais(recebido, esperado)) return resp({ erro: 'Não autorizado' }, 401);

  let corpo: Record<string, any>;
  try { corpo = await req.json(); } catch { return resp({ ok: true, ignorado: 'corpo inválido' }); }
  const idEvento = String(corpo?.id ?? '');
  const evento = String(corpo?.event ?? '');
  const pagamento = corpo?.payment ?? {};
  const assinaturaId = typeof pagamento.subscription === 'string' ? pagamento.subscription : null;
  if (!idEvento || !evento.startsWith('PAYMENT_')) return resp({ ok: true, ignorado: 'evento fora do escopo' });

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  // assinatura que não é do NR13 (ex.: Menuzia, mesma conta Asaas): ignora sem registrar
  if (!assinaturaId) return resp({ ok: true, ignorado: 'cobrança avulsa' });
  const { data: ass } = await admin.from('asaas_assinaturas').select('*').eq('asaas_assinatura_id', assinaturaId).maybeSingle();
  if (!ass) return resp({ ok: true, ignorado: 'assinatura de outro sistema' });

  const { error: dup } = await admin.from('asaas_eventos').insert({ id: idEvento, evento, cobranca_id: pagamento.id ?? null, assinatura_id: assinaturaId });
  if (dup) return resp({ ok: true, repetido: true });

  const marcar = (resultado: string) => admin.from('asaas_eventos').update({ resultado }).eq('id', idEvento);

  try {
    const agoraIso = new Date().toISOString();
    const { data: org } = await admin.from('profiles').select('id, assinatura_status, assinatura_ate, acesso_expira_em, ativo').eq('id', ass.profile_id).maybeSingle();
    if (!org) { await marcar('conta apagada'); return resp({ ok: true }); }

    if (evento === 'PAYMENT_CONFIRMED' || evento === 'PAYMENT_RECEIVED') {
      const cob = await asaas<{ id: string; status: string; dueDate: string; invoiceUrl?: string; subscription?: string }>(`/payments/${encodeURIComponent(String(pagamento.id))}`);
      if (cob.subscription !== assinaturaId || !['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'].includes(cob.status)) {
        await marcar(`ignorado: cobrança ${cob.status}`);
        return resp({ ok: true });
      }
      // conta "sem validade" (vitalícia, liberada na mão) continua sem validade
      const vitalicia = org.ativo && !org.assinatura_ate && !org.acesso_expira_em && org.assinatura_status === 'ativa';
      const ate = vitalicia ? null : maior(org.assinatura_ate ?? org.acesso_expira_em ?? null, novaValidade(cob.dueDate, ass.plano));
      const { error } = await admin.from('profiles').update({
        ativo: true, plano: 'completo', assinatura_status: 'ativa', assinatura_ate: ate, acesso_expira_em: ate,
      }).eq('id', ass.profile_id);
      if (error) throw new Error(`atualizar conta: ${error.message}`);
      await admin.from('asaas_assinaturas').update({
        status: 'ativa', pago_em: agoraIso, ultima_cobranca_id: cob.id, fatura_url: cob.invoiceUrl ?? ass.fatura_url,
        proximo_vencimento: cob.dueDate, atualizado_em: agoraIso,
      }).eq('id', ass.id);
      await marcar(ass.status === 'aguardando' ? 'liberado' : 'renovado');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_OVERDUE') {
      await admin.from('asaas_assinaturas').update({
        status: 'atrasada', ultima_cobranca_id: pagamento.id ?? null,
        fatura_url: typeof pagamento.invoiceUrl === 'string' ? pagamento.invoiceUrl : ass.fatura_url, atualizado_em: agoraIso,
      }).eq('id', ass.id);
      // só quem estava em dia vira "em carência"; a data paga + carência não muda
      if (org.assinatura_status === 'ativa' && org.ativo && futuro(org.assinatura_ate)) {
        const { error } = await admin.from('profiles').update({ assinatura_status: 'graca' }).eq('id', ass.profile_id);
        if (error) throw new Error(`atualizar conta: ${error.message}`);
      }
      await marcar('atrasada');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_REFUNDED' || evento === 'PAYMENT_CHARGEBACK_REQUESTED' || evento === 'PAYMENT_CHARGEBACK_DISPUTE') {
      const { error } = await admin.from('profiles').update({
        assinatura_status: 'somente_leitura', assinatura_ate: agoraIso, acesso_expira_em: agoraIso, plano: 'expirado',
      }).eq('id', ass.profile_id);
      if (error) throw new Error(`atualizar conta: ${error.message}`);
      await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: agoraIso }).eq('id', ass.id);
      await marcar('estornado: só leitura');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_DELETED') {
      const sub = await asaas<{ status?: string; deleted?: boolean }>(`/subscriptions/${encodeURIComponent(assinaturaId)}`).catch(() => ({ deleted: true }));
      if (sub.deleted || sub.status === 'INACTIVE' || sub.status === 'EXPIRED') {
        await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: agoraIso }).eq('id', ass.id);
        if (org.ativo && org.assinatura_status !== 'somente_leitura') {
          await admin.from('profiles').update(futuro(org.assinatura_ate)
            ? { assinatura_status: 'cancelada_no_prazo' }
            : { assinatura_status: 'somente_leitura', plano: 'expirado' }).eq('id', ass.profile_id);
        }
        await marcar('assinatura cancelada');
      } else {
        await marcar('cobrança apagada, assinatura segue ativa');
      }
      return resp({ ok: true });
    }

    await marcar('ignorado');
    return resp({ ok: true });
  } catch (e) {
    // solta o id para o reenvio do Asaas reprocessar
    await admin.from('asaas_eventos').delete().eq('id', idEvento);
    console.error('asaas_webhook:', (e as Error).message);
    return resp({ ok: false }, 500);
  }
});
