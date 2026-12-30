// Leitura das cobranças (RPC admin_assinaturas) e ações da Edge asaas_sync. Tudo aqui exige admin
// no servidor; a tela só chama por clique, nunca em efeito além da carga do painel.
import { supabase } from '../../services/supabase';
import { mensagemDeErroEdge } from '../../services/edgeErro';
import type { AssinaturaAdmin } from './assinaturaConta';

/** `null` = o banco ainda não tem assinatura_pagamentos.sql; o painel segue com a tag manual. */
export async function lerAssinaturasAdmin(): Promise<Map<string, AssinaturaAdmin> | null> {
  const { data, error } = await supabase.rpc('admin_assinaturas');
  if (error || !Array.isArray(data)) return null;
  return new Map((data as AssinaturaAdmin[]).map((a) => [a.profile_id, { ...a, valor: Number(a.valor) }]));
}

async function chamar<T>(body: Record<string, unknown>, oque: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('asaas_sync', { body });
  const falha = await mensagemDeErroEdge(error, data, oque);
  if (falha) throw new Error(falha);
  return data as T;
}

export const sincronizarAsaas = () =>
  chamar<{ conferidas: number; falhas: number }>({ acao: 'sincronizar' }, 'conferência com o Asaas');

export interface CandidataAsaas {
  id: string;
  tipo: 'assinatura' | 'avulsa';
  cliente: string;
  email: string | null;
  valor: number;
  plano: 'mensal' | 'anual' | null;
  descricao: string | null;
  data: string | null;
  encerrada: boolean;
}

export const buscarNoAsaas = async (termo: string) =>
  (await chamar<{ itens: CandidataAsaas[] }>({ acao: 'buscar', termo }, 'busca no Asaas')).itens;

export const vincularAsaas = (profileId: string, asaasId: string, plano?: 'mensal' | 'anual') =>
  chamar<{ acesso: { ate: string; status: string } | null }>(
    { acao: 'vincular', profile_id: profileId, asaas_id: asaasId, plano },
    'vínculo do pagamento',
  );
