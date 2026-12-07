// Assinatura pelo Asaas (supabase/assinatura_asaas.sql + Edge asaas_assinar / asaas_webhook).
// O Asaas não cobra por chamada; mesmo assim a Edge tem limites (5 cadastros/IP/hora, 60/dia) e
// só é chamada por clique explícito no botão de gerar a fatura — nunca em efeito ou loop.
import { supabase } from './supabase';
import { mensagemDeErroEdge } from './edgeErro';

export type PlanoAsaas = 'mensal' | 'anual';

export const PLANOS_ASAAS: Record<PlanoAsaas, { titulo: string; preco: string; detalhe: string }> = {
  mensal: { titulo: 'Mensal', preco: 'R$ 197', detalhe: 'por mês' },
  anual: { titulo: 'Anual', preco: 'R$ 997', detalhe: 'por ano · economize mais de 50%' },
};

export interface DadosAssinatura {
  plano: PlanoAsaas;
  nome: string;
  celular: string;
  documento: string;
  empresa?: string;
  email?: string; // só sem login
  senha?: string; // só sem login
}

/** Gera (ou reaproveita) a fatura. Logado: assina a própria conta; sem login: cria/usa a conta do e-mail. */
export async function assinarAsaas(d: DadosAssinatura): Promise<{ faturaUrl?: string; erro?: string }> {
  const { data, error } = await supabase.functions.invoke('asaas_assinar', { body: d });
  const falha = await mensagemDeErroEdge(error, data, 'assinatura');
  if (falha) return { erro: falha };
  const url = (data as { faturaUrl?: string } | null)?.faturaUrl;
  return url ? { faturaUrl: url } : { erro: 'Não foi possível gerar a fatura. Tente novamente.' };
}

/** Situação da assinatura Asaas da conta logada (para mostrar "Pagar agora" com a fatura em aberto). */
export async function minhaAssinaturaAsaas(): Promise<{ status: string; faturaUrl: string | null } | null> {
  const { data, error } = await supabase.rpc('minha_assinatura_asaas');
  if (error || !Array.isArray(data) || !data[0]) return null;
  const r = data[0] as { status: string; fatura_url: string | null };
  return { status: r.status, faturaUrl: r.fatura_url };
}

export const formatarDocumento = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};

export const formatarCelular = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};
