// TS puro (sem APIs do Deno nem imports) para rodar igual na Edge Function e no Vitest.
// A Kiwify NÃO publica o schema do webhook de vendas: por isso lemos por tentativa e,
// quando não achamos, devolvemos null — o evento vira órfão e ninguém é liberado/bloqueado
// por engano.

export type EventoKiwify =
  | 'compra_aprovada'
  | 'subscription_renewed'
  | 'subscription_late'
  | 'subscription_canceled'
  | 'compra_reembolsada'
  | 'chargeback';

const EVENTOS: EventoKiwify[] = [
  'compra_aprovada',
  'subscription_renewed',
  'subscription_late',
  'subscription_canceled',
  'compra_reembolsada',
  'chargeback',
];

export interface DadosEvento {
  evento: EventoKiwify | null;
  email: string | null;
  subscriptionId: string | null;
  sck: string | null;
}

// Nomes que a Kiwify manda de verdade (medido em kiwify_eventos): a PRIMEIRA compra chega como
// `order_approved`. Sem isto ela era gravada como "desconhecido" e a conta nunca ganhava validade.
const APELIDOS: Record<string, EventoKiwify> = {
  order_approved: 'compra_aprovada',
  order_refunded: 'compra_reembolsada',
};

const VAZIO: DadosEvento = { evento: null, email: null, subscriptionId: null, sck: null };

// Valida se um valor é um objeto (não null, não array).
function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

// Busca o primeiro valor string não vazio entre vários caminhos "a.b.c".
// Por exemplo: primeiraString(raiz, ['Customer.email', 'customer.email', 'email'])
// vai tentar raiz.Customer.email, depois raiz.customer.email, depois raiz.email.
function primeiraString(raiz: Record<string, unknown>, caminhos: string[]): string | null {
  for (const caminho of caminhos) {
    let atual: unknown = raiz;
    // Percorre cada parte do caminho (ex: "Customer.email" → ["Customer", "email"])
    for (const parte of caminho.split('.')) {
      const o = obj(atual);
      atual = o ? o[parte] : undefined;
    }
    // Se achou uma string não vazia, retorna após trim
    if (typeof atual === 'string' && atual.trim() !== '') return atual.trim();
  }
  return null;
}

export function extrairDados(payload: unknown): DadosEvento {
  const raiz = obj(payload);
  if (!raiz) return { ...VAZIO };

  // Tenta vários nomes de campo para o tipo de evento (a Kiwify usa formatos diferentes).
  const eventoBruto = primeiraString(raiz, [
    'webhook_event_type',
    'event',
    'event_type',
    'order_status',
    'status',
    'data.event',
    'data.webhook_event_type',
  ]);
  // Só valida o evento se for um dos 6 conhecidos; senão null.
  const evento = EVENTOS.includes(eventoBruto as EventoKiwify)
    ? (eventoBruto as EventoKiwify)
    : (APELIDOS[eventoBruto ?? ''] ?? null);

  // Busca o e-mail em diversos caminhos possíveis.
  const email = primeiraString(raiz, [
    'Customer.email',
    'customer.email',
    'data.customer.email',
    'data.Customer.email',
    'buyer.email',
    'email',
  ]);

  // Busca o subscription ID (identificador da assinatura/compra).
  const subscriptionId = primeiraString(raiz, [
    'subscription_id',
    'subscription.id',
    'data.subscription.id',
    'Subscription.id',
    'order_id',
  ]);

  // Busca o SCK dos parametros de rastreamento (user tracking ID).
  const sck = primeiraString(raiz, [
    'TrackingParameters.sck',
    'tracking_parameters.sck',
    'data.tracking_parameters.sck',
    'sck',
  ]);

  // Retorna com email normalizado (lowercase) para comparação consistente.
  return { evento, email: email ? email.toLowerCase() : null, subscriptionId, sck };
}

export interface DetalhesKiwify {
  pedidoId: string | null;
  produto: string | null;
  plano: 'mensal' | 'anual' | null;
  /** Valor COBRADO do cliente em reais (não o líquido do vendedor). */
  valor: number | null;
  forma: string | null;
  /** Fim do período pago, segundo a Kiwify (ISO). */
  acessoAte: string | null;
  pago: boolean;
}

export function extrairDetalhes(payload: unknown): DetalhesKiwify {
  const raiz = obj(payload) ?? {};
  const freq = primeiraString(raiz, ['Subscription.plan.frequency']);
  const centavos = Number(obj(raiz.Commissions)?.charge_amount);
  const ate = primeiraString(raiz, ['Subscription.customer_access.access_until', 'Subscription.next_payment']);
  return {
    pedidoId: primeiraString(raiz, ['order_id']),
    produto: primeiraString(raiz, ['Product.product_name']),
    plano: freq === 'monthly' ? 'mensal' : freq && /^(yearly|annual|annually)$/.test(freq) ? 'anual' : null,
    valor: Number.isFinite(centavos) && centavos > 0 ? centavos / 100 : null,
    forma: primeiraString(raiz, ['payment_method']),
    acessoAte: ate && Number.isFinite(new Date(ate).getTime()) ? new Date(ate).toISOString() : null,
    pago: raiz.order_status === 'paid',
  };
}

/**
 * Validade depois do evento, pela data que a própria Kiwify informa.
 *
 * "Agora + 30 dias" vencia ANTES da cobrança seguinte em mês de 31 dias (cliente em dia ficava
 * só leitura até a renovação cair), e cancelamento de conta sem data virava acesso sem fim.
 * Renovação: fim do período + 5 dias, nunca encurta. Cancelamento: fim do período pago.
 */
export function ajustarValidade(
  novo: { status: string; ate: string | null },
  atualAte: string | null,
  evento: EventoKiwify,
  acessoAte: string | null,
  agora: Date,
): { status: string; ate: string } {
  const t = (iso: string) => new Date(iso).getTime();
  if (evento === 'compra_aprovada' || evento === 'subscription_renewed') {
    const base = acessoAte ? new Date(t(acessoAte) + 5 * 86_400_000).toISOString() : (novo.ate ?? agora.toISOString());
    return { status: 'ativa', ate: atualAte && t(atualAte) > t(base) ? atualAte : base };
  }
  if (evento === 'subscription_canceled') {
    const fim = acessoAte ?? atualAte ?? agora.toISOString();
    return { status: t(fim) > agora.getTime() ? 'cancelada_no_prazo' : 'somente_leitura', ate: fim };
  }
  if (evento === 'subscription_late') {
    const piso = new Date(agora.getTime() + 5 * 86_400_000).toISOString();
    return { status: 'graca', ate: novo.ate ?? piso };
  }
  return { status: novo.status, ate: novo.ate ?? agora.toISOString() };
}
