import { describe, expect, it } from 'vitest';
import { afetaConta, estadoDaAssinatura, linhaPagamento, novaValidade, somarCiclo, type CobrancaAsaas } from '../../../../supabase/functions/_shared/asaasRegras';
import { ajustarValidade, extrairDados, extrairDetalhes } from '../../../../supabase/functions/kiwify_webhook/parser';

const cob = (dueDate: string, status = 'RECEIVED', x: Partial<CobrancaAsaas> = {}): CobrancaAsaas => ({ id: `pay_${dueDate}`, status, value: 197, dueDate, billingType: 'CREDIT_CARD', ...x });

describe('ciclo e validade', () => {
  it('fim de mês não pula para o mês seguinte', () => {
    expect(somarCiclo('2027-01-31', 'mensal')).toBe('2027-02-28');
    expect(somarCiclo('2028-02-29', 'anual')).toBe('2029-02-28');
    expect(somarCiclo('2026-12-16', 'mensal')).toBe('2027-01-16');
  });
  it('5 dias de carência, até 23:59 de São Paulo (mesmo valor já gravado em produção)', () => {
    expect(novaValidade('2026-12-16', 'anual')).toBe('2027-12-22T02:59:00.000Z');
    expect(novaValidade('2026-12-24', 'anual')).toBe('2027-12-30T02:59:00.000Z');
  });
});

describe('estado da assinatura no Asaas', () => {
  it('mensal em dia: a próxima cobrança em aberto manda', () => {
    const e = estadoDaAssinatura({ status: 'ACTIVE', nextDueDate: '2027-02-11' }, [cob('2027-01-11', 'PENDING'), cob('2026-12-11', 'CONFIRMED'), cob('2026-11-11')], 'mensal');
    expect(e).toMatchObject({ status: 'ativa', proximo: '2027-01-11', ate: '2027-01-17T02:59:00.000Z' });
  });
  it('vencimento empurrado pelo dono estende o acesso até a próxima cobrança', () => {
    const e = estadoDaAssinatura({ status: 'ACTIVE', nextDueDate: '2027-12-25' }, [cob('2026-10-25'), cob('2026-12-25', 'PENDING', { deleted: true })], 'anual');
    expect(e.ate).toBe('2027-12-31T02:59:00.000Z');
  });
  it('atrasada: o acesso para no que foi pago + carência', () => {
    const e = estadoDaAssinatura({ status: 'ACTIVE', nextDueDate: '2027-01-21' }, [cob('2026-10-21'), cob('2026-11-21', 'OVERDUE')], 'mensal');
    expect(e).toMatchObject({ status: 'atrasada', ate: '2026-11-27T02:59:00.000Z' });
  });
  it('cancelada: vale até o fim do período pago, sem carência', () => {
    expect(estadoDaAssinatura({ deleted: true }, [cob('2026-10-21')], 'mensal')).toMatchObject({ status: 'cancelada', ate: '2026-11-22T02:59:00.000Z' });
  });
  it('estorno de cobrança duplicada não cancela a assinatura paga (caso JVM)', () => {
    const e = estadoDaAssinatura({ status: 'ACTIVE', nextDueDate: '2027-12-25' }, [cob('2026-10-25'), cob('2026-12-25', 'REFUNDED')], 'anual');
    expect(e).toMatchObject({ status: 'ativa', proximo: '2027-12-25', ate: '2027-12-31T02:59:00.000Z' });
    expect(estadoDaAssinatura({ status: 'ACTIVE' }, [cob('2026-12-25', 'REFUNDED')], 'anual')).toMatchObject({ status: 'cancelada', ate: null });
  });
  it('nunca paga não dá data nenhuma', () => {
    expect(estadoDaAssinatura({ status: 'ACTIVE' }, [cob('2026-12-24', 'PENDING')], 'mensal')).toMatchObject({ status: 'aguardando', ate: null });
  });
  it('grava o valor cobrado, não o de tabela', () => {
    expect(linhaPagamento(cob('2026-10-25', 'RECEIVED', { value: 897 }), 'p', 'sub', 'anual')).toMatchObject({ valor: 897, status: 'pago', plano: 'anual' });
  });
});

describe('quem pode mexer no acesso', () => {
  it('cancelar a fatura antiga na troca de plano não derruba quem pagou a nova', () => {
    expect(afetaConta({ pagoAlgumaVez: false, outraEmVigor: true })).toBe(false);
    expect(afetaConta({ pagoAlgumaVez: true, outraEmVigor: true })).toBe(false);
    expect(afetaConta({ pagoAlgumaVez: false, outraEmVigor: false })).toBe(false);
    expect(afetaConta({ pagoAlgumaVez: true, outraEmVigor: false })).toBe(true);
    expect(afetaConta({ pagoAlgumaVez: true, outraEmVigor: false, classificacao: 'vitalicio' })).toBe(false);
  });
});

describe('Kiwify: payload real', () => {
  const payload = {
    webhook_event_type: 'order_approved', order_status: 'paid', order_id: 'o1', payment_method: 'credit_card',
    Product: { product_name: 'NR13-Solutions' }, Commissions: { charge_amount: 19700 }, Customer: { email: 'a@b.com' },
    Subscription: { plan: { frequency: 'monthly' }, customer_access: { access_until: '2027-01-04T03:00:00.000Z' } },
  };
  const agora = new Date('2026-12-04T10:00:00Z');
  it('a primeira compra (order_approved) é reconhecida, com plano e valor', () => {
    expect(extrairDados(payload).evento).toBe('compra_aprovada');
    expect(extrairDetalhes(payload)).toEqual({ pedidoId: 'o1', produto: 'NR13-Solutions', plano: 'mensal', valor: 197, forma: 'credit_card', acessoAte: '2027-01-04T03:00:00.000Z', pago: true });
  });
  it('renovação passa da data da próxima cobrança (30 dias corridos venciam antes)', () => {
    const r = ajustarValidade({ status: 'ativa', ate: '2027-01-03T10:00:00.000Z' }, null, 'subscription_renewed', '2027-01-04T03:00:00.000Z', agora);
    expect(r).toEqual({ status: 'ativa', ate: '2027-01-09T03:00:00.000Z' });
  });
  it('cancelar conta sem data de fim ganha data; nunca mais acesso eterno', () => {
    expect(ajustarValidade({ status: 'cancelada_no_prazo', ate: null }, null, 'subscription_canceled', '2026-11-30T03:00:00.000Z', agora))
      .toEqual({ status: 'somente_leitura', ate: '2026-11-30T03:00:00.000Z' });
    expect(ajustarValidade({ status: 'cancelada_no_prazo', ate: null }, null, 'subscription_canceled', null, agora).status).toBe('somente_leitura');
  });
  it('atraso em conta sem data também ganha data', () => {
    expect(ajustarValidade({ status: 'graca', ate: null }, null, 'subscription_late', null, agora).ate).toBe('2026-12-09T10:00:00.000Z');
  });
});
