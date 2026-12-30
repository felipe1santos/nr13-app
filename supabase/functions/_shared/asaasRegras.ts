// Regras puras da assinatura Asaas (sem Deno, sem rede): usadas por asaas_webhook e asaas_sync
// e testadas pelo Vitest em src/features/assinatura/__tests__/asaasRegras.test.ts.

export type Plano = 'mensal' | 'anual';
export const DIAS_CARENCIA = 5;

export interface CobrancaAsaas {
  id: string;
  status: string;
  value: number;
  dueDate: string;
  billingType?: string;
  paymentDate?: string | null;
  confirmedDate?: string | null;
  clientPaymentDate?: string | null;
  invoiceUrl?: string;
  subscription?: string | null;
  customer?: string;
  deleted?: boolean;
}

export const STATUS_PAGO = ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'];
const STATUS_ESTORNO = ['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL'];

export function planoDoCiclo(ciclo: string | undefined): Plano | null {
  return ciclo === 'MONTHLY' ? 'mensal' : ciclo === 'YEARLY' ? 'anual' : null;
}

/** AAAA-MM-DD + 1 ciclo. 31/01 + 1 mês = 28/02 (nunca pula para março). */
export function somarCiclo(dia: string, plano: Plano): string {
  const [a, m, d] = dia.slice(0, 10).split('-').map(Number);
  const mes = plano === 'anual' ? m - 1 + 12 : m;
  const ultimo = new Date(Date.UTC(a, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, mes, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** Fim do dia (23:59 de São Paulo) + dias de carência, em ISO. */
export function fimDoDia(dia: string, carencia: number): string {
  const [a, m, d] = dia.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + carencia + 1, 2, 59)).toISOString();
}

export const novaValidade = (vencimento: string, plano: Plano) => fimDoDia(somarCiclo(vencimento, plano), DIAS_CARENCIA);

/** A maior das duas datas; `atual` nula perde (quem decide "sem vencimento" é o chamador). */
export const maior = (atual: string | null, nova: string) =>
  atual && new Date(atual).getTime() > new Date(nova).getTime() ? atual : nova;

export function statusPagamento(c: CobrancaAsaas): 'pago' | 'pendente' | 'atrasado' | 'estornado' | 'cancelado' {
  if (STATUS_PAGO.includes(c.status)) return 'pago';
  if (STATUS_ESTORNO.includes(c.status)) return 'estornado';
  if (c.deleted) return 'cancelado';
  return c.status === 'OVERDUE' ? 'atrasado' : 'pendente';
}

/** Linha de pagamentos_assinatura: o valor é o que o Asaas cobrou, nunca o preço de tabela. */
export function linhaPagamento(c: CobrancaAsaas, profileId: string, assinaturaRef: string | null, plano: Plano) {
  const status = statusPagamento(c);
  const dia = c.clientPaymentDate ?? c.paymentDate ?? c.confirmedDate ?? null;
  return {
    origem: 'asaas', cobranca_id: c.id, profile_id: profileId, assinatura_ref: assinaturaRef, plano,
    valor: c.value, forma: c.billingType ?? null, vencimento: c.dueDate,
    pago_em: status === 'pago' || status === 'estornado' ? (dia ? `${dia.slice(0, 10)}T12:00:00-03:00` : null) : null,
    status, atualizado_em: new Date().toISOString(),
  };
}

/** Tag de dono: cortesia e conta da casa nunca perdem nem ganham acesso por causa de cobrança. */
export const acessoFixo = (classificacao: string | null | undefined) =>
  classificacao === 'vitalicio' || classificacao === 'interna';

/**
 * Atraso, cancelamento e estorno só mexem na conta quando vêm da assinatura EM VIGOR: que já foi
 * paga alguma vez e não foi substituída por outra. Sem isto, cancelar a fatura antiga na troca de
 * plano marcava como cancelada a conta que tinha acabado de pagar a nova.
 */
export function afetaConta(a: { pagoAlgumaVez: boolean; outraEmVigor: boolean; classificacao?: string | null }): boolean {
  return a.pagoAlgumaVez && !a.outraEmVigor && !acessoFixo(a.classificacao);
}

export interface EstadoAsaas {
  status: 'aguardando' | 'ativa' | 'atrasada' | 'cancelada';
  proximo: string | null;
  /** Até quando a conta vale pelo que foi pago. `null` = nunca pagou. */
  ate: string | null;
  ultimaPaga: CobrancaAsaas | null;
}

/** Estado completo da assinatura a partir do que o Asaas tem agora (vínculo e conferência diária). */
export function estadoDaAssinatura(
  sub: { status?: string; deleted?: boolean; nextDueDate?: string | null },
  cobrancas: CobrancaAsaas[],
  plano: Plano,
): EstadoAsaas {
  const vivas = cobrancas.filter((c) => !c.deleted);
  const porData = (x: CobrancaAsaas, y: CobrancaAsaas) => x.dueDate.localeCompare(y.dueDate);
  const pagas = vivas.filter((c) => STATUS_PAGO.includes(c.status)).sort(porData);
  const abertas = vivas.filter((c) => c.status === 'PENDING' || c.status === 'OVERDUE').sort(porData);
  const ultimaPaga = pagas[pagas.length - 1] ?? null;
  const encerrada = !!sub.deleted || sub.status === 'INACTIVE' || sub.status === 'EXPIRED';
  const fimPago = ultimaPaga ? somarCiclo(ultimaPaga.dueDate, plano) : null;
  // Estorno anula SÓ a cobrança estornada (ela sai de `pagas`): devolver uma cobrança duplicada não
  // cancela a assinatura que outra cobrança paga ainda cobre. Sem nenhuma paga, acabou.
  if (!ultimaPaga && vivas.some((c) => STATUS_ESTORNO.includes(c.status))) {
    return { status: 'cancelada', proximo: null, ate: null, ultimaPaga };
  }
  if (encerrada) return { status: 'cancelada', proximo: null, ate: fimPago ? fimDoDia(fimPago, 0) : null, ultimaPaga };
  const proximo = abertas[0]?.dueDate ?? sub.nextDueDate ?? fimPago;
  if (!ultimaPaga) return { status: 'aguardando', proximo, ate: null, ultimaPaga };
  const atrasada = abertas.some((c) => c.status === 'OVERDUE');
  // O dono pode empurrar o próximo vencimento no Asaas; o acesso acompanha a próxima cobrança.
  const base = !atrasada && proximo && proximo > fimPago! ? proximo : fimPago!;
  return { status: atrasada ? 'atrasada' : 'ativa', proximo, ate: fimDoDia(base, DIAS_CARENCIA), ultimaPaga };
}
