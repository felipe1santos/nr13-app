// Webhook do Asaas para o Sistema NR13: libera, renova, avisa atraso e retira o acesso.
// Deploy pela CLI (usa ../_shared): npx supabase functions deploy asaas_webhook --no-verify-jwt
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
// - Atraso, cancelamento e estorno só mexem na conta se a assinatura já foi paga e não há outra em
//   vigor (afetaConta): cancelar a fatura antiga na troca de plano não derruba quem pagou a nova.
// - Toda cobrança vira linha em pagamentos_assinatura com o valor que o Asaas cobrou.
// - O id do evento é gravado antes do efeito; se o efeito falhar, o id é apagado e responde 500
//   (o Asaas reenvia). Repetido → 200 sem efeito.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { AsaasHttp, lerAsaas } from '../_shared/asaasApi.ts';
import { STATUS_PAGO, acessoFixo, afetaConta, estadoDaAssinatura, linhaPagamento, maior, novaValidade, somarCiclo, statusPagamento, type CobrancaAsaas } from '../_shared/asaasRegras.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function iguais(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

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
    const { data: org } = await admin.from('profiles').select('id, assinatura_status, assinatura_ate, acesso_expira_em, ativo, classificacao').eq('id', ass.profile_id).maybeSingle();
    if (!org) { await marcar('conta apagada'); return resp({ ok: true }); }

    const { data: outras, error: eOutras } = await admin.from('asaas_assinaturas').select('id')
      .eq('profile_id', ass.profile_id).neq('id', ass.id).in('status', ['ativa', 'atrasada']).limit(1);
    if (eOutras) throw new Error(`ler assinaturas: ${eOutras.message}`);
    const mexeNaConta = afetaConta({ pagoAlgumaVez: !!ass.pago_em, outraEmVigor: !!outras?.length, classificacao: org.classificacao });
    const registrar = async (c: CobrancaAsaas) => {
      const { error } = await admin.from('pagamentos_assinatura').upsert(linhaPagamento(c, ass.profile_id, assinaturaId, ass.plano));
      if (error) throw new Error(`gravar pagamento: ${error.message}`);
    };

    if (evento === 'PAYMENT_CONFIRMED' || evento === 'PAYMENT_RECEIVED') {
      const cob = await lerAsaas<CobrancaAsaas>(`/payments/${encodeURIComponent(String(pagamento.id))}`);
      if (cob.subscription !== assinaturaId || !STATUS_PAGO.includes(cob.status)) {
        await marcar(`ignorado: cobrança ${cob.status}`);
        return resp({ ok: true });
      }
      // Cartão: CONFIRMED na compra e RECEIVED ~30 dias depois, da MESMA cobrança. O segundo não pode
      // tirar o "atrasada" de um mês que venceu nesse meio-tempo.
      const { data: jaPago } = await admin.from('pagamentos_assinatura').select('status').eq('origem', 'asaas').eq('cobranca_id', cob.id).maybeSingle();
      if (jaPago?.status === 'pago' && org.ativo) {
        await registrar(cob);
        await marcar('recebido: já liberado na confirmação');
        return resp({ ok: true });
      }
      // conta "sem validade" (vitalícia, liberada na mão) continua sem validade
      const vitalicia = acessoFixo(org.classificacao) || org.ativo && !org.assinatura_ate && !org.acesso_expira_em && org.assinatura_status === 'ativa';
      const ate = vitalicia ? null : maior(org.assinatura_ate ?? org.acesso_expira_em ?? null, novaValidade(cob.dueDate, ass.plano));
      const { error } = await admin.from('profiles').update({
        ativo: true, plano: 'completo', assinatura_status: 'ativa', assinatura_ate: ate, acesso_expira_em: ate,
      }).eq('id', ass.profile_id);
      if (error) throw new Error(`atualizar conta: ${error.message}`);
      const { error: eAss } = await admin.from('asaas_assinaturas').update({
        status: 'ativa', pago_em: agoraIso, ultima_cobranca_id: cob.id, fatura_url: cob.invoiceUrl ?? ass.fatura_url,
        valor: cob.value, forma_pagamento: cob.billingType ?? null,
        proximo_vencimento: somarCiclo(cob.dueDate, ass.plano), atualizado_em: agoraIso,
      }).eq('id', ass.id);
      if (eAss) throw new Error(`atualizar assinatura: ${eAss.message}`);
      await registrar(cob); // por último: é ele que marca a cobrança como já aplicada
      await marcar(ass.status === 'aguardando' ? 'liberado' : 'renovado');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_OVERDUE') {
      const cob = await lerAsaas<CobrancaAsaas>(`/payments/${encodeURIComponent(String(pagamento.id))}`);
      await registrar(cob);
      if (cob.status !== 'OVERDUE') { await marcar(`ignorado: cobrança ${cob.status}`); return resp({ ok: true }); }
      await admin.from('asaas_assinaturas').update({
        status: 'atrasada', ultima_cobranca_id: pagamento.id ?? null,
        fatura_url: typeof pagamento.invoiceUrl === 'string' ? pagamento.invoiceUrl : ass.fatura_url, atualizado_em: agoraIso,
      }).eq('id', ass.id);
      // só quem estava em dia vira "em carência"; a data paga + carência não muda
      if (mexeNaConta && org.assinatura_status === 'ativa' && org.ativo && futuro(org.assinatura_ate)) {
        const { error } = await admin.from('profiles').update({ assinatura_status: 'graca' }).eq('id', ass.profile_id);
        if (error) throw new Error(`atualizar conta: ${error.message}`);
      }
      await marcar('atrasada');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_REFUNDED' || evento === 'PAYMENT_CHARGEBACK_REQUESTED' || evento === 'PAYMENT_CHARGEBACK_DISPUTE') {
      const cob = await lerAsaas<CobrancaAsaas>(`/payments/${encodeURIComponent(String(pagamento.id))}`);
      await registrar(cob);
      if (statusPagamento(cob) !== 'estornado') { await marcar(`ignorado: cobrança ${cob.status}`); return resp({ ok: true }); }
      if (!mexeNaConta) {
        await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: agoraIso }).eq('id', ass.id);
        await marcar('estornado: assinatura fora de vigor, conta mantida');
        return resp({ ok: true });
      }
      // Cobrança duplicada devolvida: se outra paga ainda cobre o período, o acesso segue por ela.
      const [sub, lista] = await Promise.all([
        lerAsaas<{ status?: string; deleted?: boolean; nextDueDate?: string }>(`/subscriptions/${encodeURIComponent(assinaturaId)}`),
        lerAsaas<{ data?: CobrancaAsaas[] }>(`/subscriptions/${encodeURIComponent(assinaturaId)}/payments?limit=100`),
      ]);
      const resta = estadoDaAssinatura(sub, lista.data ?? [], ass.plano);
      if (resta.ate && futuro(resta.ate) && org.assinatura_ate) {
        const { error } = await admin.from('profiles').update({
          assinatura_status: resta.status === 'cancelada' ? 'cancelada_no_prazo' : resta.status === 'atrasada' ? 'graca' : 'ativa',
          assinatura_ate: resta.ate, acesso_expira_em: resta.ate,
        }).eq('id', ass.profile_id);
        if (error) throw new Error(`atualizar conta: ${error.message}`);
        await admin.from('asaas_assinaturas').update({ status: resta.status, proximo_vencimento: resta.proximo, atualizado_em: agoraIso }).eq('id', ass.id);
        await marcar('estornado: outra cobrança paga cobre o período');
        return resp({ ok: true });
      }
      const { error } = await admin.from('profiles').update({
        assinatura_status: 'somente_leitura', assinatura_ate: agoraIso, acesso_expira_em: agoraIso, plano: 'expirado',
      }).eq('id', ass.profile_id);
      if (error) throw new Error(`atualizar conta: ${error.message}`);
      await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: agoraIso }).eq('id', ass.id);
      await marcar('estornado: só leitura');
      return resp({ ok: true });
    }

    if (evento === 'PAYMENT_DELETED') {
      await admin.from('pagamentos_assinatura').update({ status: 'cancelado', atualizado_em: agoraIso })
        .eq('origem', 'asaas').eq('cobranca_id', String(pagamento.id)).in('status', ['pendente', 'atrasado']);
      // 404 = assinatura apagada lá. Queda do Asaas NÃO é cancelamento: lança e o evento é reenviado.
      const sub = await lerAsaas<{ status?: string; deleted?: boolean }>(`/subscriptions/${encodeURIComponent(assinaturaId)}`)
        .catch((e) => { if (e instanceof AsaasHttp && e.status === 404) return { deleted: true, status: undefined }; throw e; });
      if (sub.deleted || sub.status === 'INACTIVE' || sub.status === 'EXPIRED') {
        await admin.from('asaas_assinaturas').update({ status: 'cancelada', atualizado_em: agoraIso }).eq('id', ass.id);
        // sem data de fim não há período pago por esta assinatura para encerrar
        if (mexeNaConta && org.assinatura_ate && org.assinatura_status !== 'somente_leitura') {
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
