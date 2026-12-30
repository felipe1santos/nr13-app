/**
 * A situação REAL de cada conta no painel: cobrança (Asaas/Kiwify) + data de acesso.
 *
 * O painel deduzia tudo de `profiles` e de uma tag manual. Resultado medido em 30/12/2026: plano
 * anual de R$ 997 aparecia como R$ 197, conta vencida como "Ativa" e assinatura cancelada como
 * "Pagante". Aqui o pagamento vence a tag manual; Vitalício e Interna continuam do dono.
 */
import { fmtBRL } from './painelAdmin';
import { tagDaConta, type ContaClassificavel, type TagConta } from './classificarConta';

export type OrigemAssinatura = 'asaas' | 'kiwify';

export interface PagamentoAdmin {
  origem: OrigemAssinatura;
  valor: number;
  plano: 'mensal' | 'anual' | null;
  forma: string | null;
  vencimento: string | null;
  pago_em: string | null;
  status: 'pago' | 'pendente' | 'atrasado' | 'estornado' | 'cancelado';
}

export interface AssinaturaAdmin {
  profile_id: string;
  origem: OrigemAssinatura;
  plano: 'mensal' | 'anual';
  valor: number;
  forma: string | null;
  status: 'aguardando' | 'ativa' | 'atrasada' | 'cancelada';
  avulsa: boolean;
  proximo_vencimento: string | null;
  pago_em: string | null;
  comprador: {
    nome: string | null;
    empresa: string | null;
    email: string | null;
    celular: string | null;
    documento: string | null;
  };
  pagamentos: PagamentoAdmin[];
}

export type Situacao =
  | 'em_dia'
  | 'atrasado'
  | 'cancelado'
  | 'cancelado_aberto'
  | 'vencido'
  | 'aguardando'
  | 'nao_pagou'
  | 'sem_cobranca'
  | 'bloqueado';

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  em_dia: 'Em dia',
  atrasado: 'Atrasado',
  cancelado: 'Cancelado',
  cancelado_aberto: 'Cancelado, acesso aberto',
  vencido: 'Vencido, só leitura',
  aguardando: 'Aguardando pagamento',
  nao_pagou: 'Não pagou',
  sem_cobranca: 'Sem cobrança ligada',
  bloqueado: 'Bloqueado',
};

type Conta = ContaClassificavel & {
  assinatura_status?: string | null;
  classificacao?: string | null;
  valor_mensal?: number | string | null;
};

/** O que basta para dizer a situação (a tag precisa de mais campos). */
type ContaAcesso = Pick<Conta, 'ativo' | 'assinatura_status' | 'assinatura_ate'> & { acesso_expira_em?: string | null };

export interface SituacaoConta {
  id: Situacao;
  /** Classe de cor já existente em admin.css (`admin-badge-assinatura <cor>`). */
  cor: 'ativa' | 'trial' | 'graca' | 'cancelada_no_prazo' | 'somente_leitura';
  detalhe: string | null;
}

/** AAAA-MM-DD ou ISO → DD/MM/AAAA, sem deixar o fuso trocar o dia de uma data pura. */
export function dataBr(v: string | null | undefined): string {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split('-').reverse().join('/');
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Até quando a conta ESCREVE: a menor das duas datas, como na RLS. `null` = sem data de fim. */
function fimDoAcesso(c: ContaAcesso): string | null {
  const datas = [c.assinatura_ate, c.acesso_expira_em].filter((d): d is string => !!d);
  return datas.length ? datas.reduce((a, b) => (new Date(a) < new Date(b) ? a : b)) : null;
}

export function situacaoDaConta(c: ContaAcesso, a: AssinaturaAdmin | null, agora: Date = new Date()): SituacaoConta {
  const fim = fimDoAcesso(c);
  const venceu = c.assinatura_status === 'somente_leitura' || (!!fim && new Date(fim).getTime() <= agora.getTime());

  if (a && !a.pago_em) {
    return a.status === 'cancelada'
      ? { id: 'nao_pagou', cor: 'somente_leitura', detalhe: 'fatura cancelada' }
      : { id: 'aguardando', cor: 'trial', detalhe: a.proximo_vencimento ? `vence ${dataBr(a.proximo_vencimento)}` : null };
  }
  if (!c.ativo) return { id: 'bloqueado', cor: 'somente_leitura', detalhe: null };
  if (venceu) return { id: 'vencido', cor: 'somente_leitura', detalhe: fim ? `desde ${dataBr(fim)}` : null };
  if (!a) return { id: 'sem_cobranca', cor: 'trial', detalhe: fim ? `acesso até ${dataBr(fim)}` : null };
  if (a.status === 'cancelada') {
    return fim
      ? { id: 'cancelado', cor: 'cancelada_no_prazo', detalhe: `acesso até ${dataBr(fim)}` }
      : { id: 'cancelado_aberto', cor: 'somente_leitura', detalhe: 'defina a validade' };
  }
  if (a.status === 'atrasada') return { id: 'atrasado', cor: 'graca', detalhe: fim ? `bloqueia ${dataBr(fim)}` : null };
  const quando = a.proximo_vencimento ? dataBr(a.proximo_vencimento) : null;
  return { id: 'em_dia', cor: 'ativa', detalhe: quando && `${a.avulsa ? 'pago até' : 'próxima'} ${quando}` };
}

/** A tag da lista. Só Vitalício e Interna, escolhidos pelo dono, vencem a cobrança. */
export function tagEfetiva(c: Conta, a: AssinaturaAdmin | null, agora: Date = new Date()): TagConta {
  const base = tagDaConta(c);
  if (base === 'interna' || c.classificacao === 'vitalicio') return base;
  const s = situacaoDaConta(c, a, agora).id;
  if (['bloqueado', 'vencido', 'aguardando', 'nao_pagou'].includes(s)) return 'suspenso';
  // liberada e com cobrança ligada: é cliente pagante mesmo que a tag manual tenha ficado velha
  return a ? 'pagante' : base;
}

/**
 * Quanto a conta soma por mês. Só receita comprovada: cobrança em dia (ou atrasada, ainda na
 * carência) ou valor que o dono digitou para quem paga por fora. Nunca um preço padrão.
 */
export function receitaMensal(c: Conta, a: AssinaturaAdmin | null, agora: Date = new Date()): number {
  if (tagEfetiva(c, a, agora) !== 'pagante') return 0;
  const s = situacaoDaConta(c, a, agora).id;
  if (!a) return s === 'sem_cobranca' ? Number(c.valor_mensal) || 0 : 0;
  if (s !== 'em_dia' && s !== 'atrasado') return 0;
  return a.plano === 'anual' ? a.valor / 12 : a.valor;
}

export function textoPlano(a: Pick<AssinaturaAdmin, 'plano' | 'valor'>): string {
  return `${a.plano === 'anual' ? 'Anual' : 'Mensal'} · ${fmtBRL(a.valor)}`;
}

const FORMAS: Record<string, string> = {
  PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: 'Cartão', DEBIT_CARD: 'Débito', UNDEFINED: 'A escolher',
  credit_card: 'Cartão', automatic_pix: 'Pix automático', pix: 'Pix', boleto: 'Boleto',
};
export const rotuloForma = (f: string | null) => (f ? (FORMAS[f] ?? f) : '—');
