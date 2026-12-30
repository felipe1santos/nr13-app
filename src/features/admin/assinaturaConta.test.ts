import { describe, expect, it } from 'vitest';
import { dataBr, receitaMensal, situacaoDaConta, tagEfetiva, textoPlano, type AssinaturaAdmin } from './assinaturaConta';

const AGORA = new Date('2026-12-30T15:00:00Z');
const conta = (x = {}) => ({
  email: 'c@x.com', ativo: true, role: 'user', plano: 'completo', acesso_expira_em: '2027-12-22T02:59:00Z',
  assinatura_ate: '2027-12-22T02:59:00Z', assinatura_status: 'ativa', classificacao: null as string | null, valor_mensal: null as number | null, ...x,
});
const ass = (x: Partial<AssinaturaAdmin> = {}): AssinaturaAdmin => ({
  profile_id: '1', origem: 'asaas', plano: 'anual', valor: 997, forma: 'PIX', status: 'ativa', avulsa: false,
  proximo_vencimento: '2027-12-16', pago_em: '2026-12-16T17:23:35Z', pagamentos: [],
  comprador: { nome: null, empresa: null, email: null, celular: null, documento: null }, ...x,
});
const sit = (c: ReturnType<typeof conta>, a: AssinaturaAdmin | null) => situacaoDaConta(c, a, AGORA).id;

describe('situação da conta pela cobrança real', () => {
  it('anual em dia mostra o valor cobrado e soma 1/12', () => {
    expect(sit(conta(), ass())).toBe('em_dia');
    expect(textoPlano(ass())).toBe('Anual · R$ 997,00');
    expect(receitaMensal(conta(), ass(), AGORA)).toBeCloseTo(83.08, 2);
    expect(receitaMensal(conta(), ass({ plano: 'mensal', valor: 197 }), AGORA)).toBe(197);
  });
  it('vencida nunca aparece em dia, mesmo com a coluna dizendo "ativa" e a tag manual "pagante"', () => {
    const c = conta({ assinatura_ate: '2026-12-14T02:59:59Z', acesso_expira_em: '2026-12-14T02:59:59Z', classificacao: 'pagante', valor_mensal: 197 });
    for (const a of [null, ass()]) {
      expect(sit(c, a)).toBe('vencido');
      expect(tagEfetiva(c, a, AGORA)).toBe('suspenso');
      expect(receitaMensal(c, a, AGORA)).toBe(0);
    }
  });
  it('cancelada sem data de fim é denunciada e não soma', () => {
    const c = conta({ assinatura_ate: null, acesso_expira_em: null, classificacao: 'pagante', valor_mensal: 197, assinatura_status: 'cancelada_no_prazo' });
    const a = ass({ origem: 'kiwify', plano: 'mensal', valor: 197, status: 'cancelada' });
    expect(sit(c, a)).toBe('cancelado_aberto');
    expect(receitaMensal(c, a, AGORA)).toBe(0);
  });
  it('cancelada dentro do período pago continua cliente, mas não é receita recorrente', () => {
    expect(sit(conta(), ass({ status: 'cancelada' }))).toBe('cancelado');
    expect(tagEfetiva(conta(), ass({ status: 'cancelada' }), AGORA)).toBe('pagante');
    expect(receitaMensal(conta(), ass({ status: 'cancelada' }), AGORA)).toBe(0);
  });
  it('quem nunca pagou não é pagante', () => {
    const c = conta({ ativo: false, plano: 'aguardando_pagamento', acesso_expira_em: null, assinatura_ate: null, assinatura_status: 'trial' });
    expect(sit(c, ass({ pago_em: null, status: 'aguardando' }))).toBe('aguardando');
    expect(sit(c, ass({ pago_em: null, status: 'cancelada' }))).toBe('nao_pagou');
    expect(tagEfetiva(c, ass({ pago_em: null, status: 'aguardando' }), AGORA)).toBe('suspenso');
  });
  it('vitalício e interna são decisão do dono', () => {
    expect(tagEfetiva(conta({ classificacao: 'vitalicio' }), ass(), AGORA)).toBe('vitalicio');
    expect(receitaMensal(conta({ classificacao: 'vitalicio' }), ass(), AGORA)).toBe(0);
  });
  it('sem cobrança só soma o que o dono digitou — nunca um preço padrão', () => {
    expect(receitaMensal(conta({ classificacao: 'pagante' }), null, AGORA)).toBe(0);
    expect(receitaMensal(conta({ classificacao: 'pagante', valor_mensal: 150 }), null, AGORA)).toBe(150);
  });
  it('data pura não muda de dia pelo fuso', () => expect(dataBr('2027-01-11')).toBe('11/01/2027'));
});
