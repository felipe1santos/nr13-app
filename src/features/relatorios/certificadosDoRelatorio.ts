/**
 * QUAIS CERTIFICADOS DE CALIBRAÇÃO ENTRAM NO RELATÓRIO — uma regra, três telas (30/12/2026):
 * criar relatório, duplicar e trocar os certificados de um rascunho.
 *
 * Caso real que motivou: o cliente finalizou um relatório com os certificados de 17/12, duplicou
 * oito vezes, recalibrou as válvulas em 28/12 — e as cópias continuaram com os de 17/12, sem aviso
 * e sem lugar para trocar. E a criação só oferecia os 3 mais recentes: com 7 emitidos, o do
 * manômetro ficou de fora em silêncio.
 *
 * "Atual" = a calibração oficial mais nova DAQUELE instrumento (componente). Relatório finalizado
 * nunca passa por aqui: o documento dele é o PDF arquivado (§7-quater).
 */
import { contagemParaRelatorio, folhaDoRelatorio, listarCalibracoes } from '../calibracoes/calibracaoService';
import { definicaoDe } from '../calibracoes/instrumentos';
import { ehOficial, type DadosCalibracao } from '../calibracoes/tipos';
import { listarLotes, salvarLote, type LoteCal } from '../calibracoes/componentesService';
import { ler, semearEquipamentoDetalhado } from '../../services/storage';

/** Um LOTE inteiro ou uma calibração avulsa. */
export interface ItemCalibracao {
  id: string;
  rotulo: string;
  certs: DadosCalibracao[];
  lote?: LoteCal;
  /** Tem ao menos uma calibração atual. Falso = tudo nele já foi recalibrado. */
  atual: boolean;
}

const tsDoId = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);

function tsDaCalibracao(c: DadosCalibracao): number {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(c.dataCalibracao ?? '');
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
}

/** Mais nova primeiro: pela data da calibração; no mesmo dia, pela ordem de cadastro. */
const maisNova = (a: DadosCalibracao, b: DadosCalibracao) =>
  tsDaCalibracao(b) - tsDaCalibracao(a) || tsDoId(b.id) - tsDoId(a.id);

/** Registro antigo sem componente: o mesmo tipo com o mesmo nome é o mesmo instrumento. */
const instrumento = (c: DadosCalibracao) =>
  c.componenteId || `${c.tipo}:${(c.nome ?? '').trim().toLowerCase()}`;

/** Ids das calibrações atuais (uma por instrumento). Revisada nunca é atual. */
export function idsAtuais(cals: readonly DadosCalibracao[]): Set<string> {
  const revisadas = new Set(cals.filter(ehOficial).map((c) => ('substitui' in c ? c.substitui : undefined)).filter(Boolean));
  const porInstrumento = new Map<string, string>();
  for (const c of cals.filter((x) => ehOficial(x) && !revisadas.has(x.id)).sort(maisNova)) {
    if (!porInstrumento.has(instrumento(c))) porInstrumento.set(instrumento(c), c.id);
  }
  return new Set(porInstrumento.values());
}

export function rotuloCertificado(c: DadosCalibracao): string {
  return `${definicaoDe(c.tipo).curto} — ${c.nome} · ${c.numeroCertificado || 's/ nº'} (${c.dataCalibracao || c.criadoEm})`;
}

/** As calibrações que podem virar folha, atuais primeiro. */
export function certificadosComFolha(cals: readonly DadosCalibracao[]): { cal: DadosCalibracao; atual: boolean }[] {
  const atuais = idsAtuais(cals);
  return cals
    .filter((c) => folhaDoRelatorio(c) !== null)
    .map((cal) => ({ cal, atual: atuais.has(cal.id) }))
    .sort((a, b) => Number(b.atual) - Number(a.atual) || maisNova(a.cal, b.cal));
}

/** O que a criação oferece: TODOS os lotes e avulsas com folha, os atuais primeiro. */
export function itensCalibracaoDaTag(tag: string): ItemCalibracao[] {
  if (!tag) return [];
  const cals = listarCalibracoes(tag);
  const atuais = idsAtuais(cals);
  const doLote: ItemCalibracao[] = listarLotes(tag)
    .map((lote) => ({ lote, certs: cals.filter((c) => c.loteId === lote.id) }))
    .filter((x) => x.certs.length > 0)
    .map(({ lote, certs }) => ({
      id: lote.id,
      rotulo: `${lote.descricao || `Lote de calibração — ${lote.criadoEm}`} (${contagemParaRelatorio(certs)})`,
      certs,
      lote,
      atual: certs.some((c) => atuais.has(c.id)),
    }));
  // Avulsa sem folha (terceiro, rascunho) não entra: a de laboratório é citada no quadro 7.1.1.
  const avulsas: ItemCalibracao[] = cals
    .filter((c) => !c.loteId && folhaDoRelatorio(c) !== null)
    .map((c) => ({ id: c.id, rotulo: rotuloCertificado(c), certs: [c], atual: atuais.has(c.id) }));
  return [...doLote, ...avulsas].sort((a, b) => Number(b.atual) - Number(a.atual) || tsDoId(b.id) - tsDoId(a.id));
}

const idDaFolha = (doc: string) => /[?&]calibId=([^&]+)/.exec(doc)?.[1] ?? null;

export const idsNoDocumento = (documentos: readonly string[]): string[] =>
  documentos.map(idDaFolha).filter((id): id is string => id !== null);

/** Para cada certificado do documento, o atual do mesmo instrumento (ou ele mesmo). */
export function sugestaoAtualizada(ids: readonly string[], cals: readonly DadosCalibracao[]): string[] {
  const atuaisComFolha = certificadosComFolha(cals).filter((x) => x.atual).map((x) => x.cal);
  const porId = new Map(cals.map((c) => [c.id, c]));
  const out = ids.map((id) => {
    const c = porId.get(id);
    return (c && atuaisComFolha.find((n) => instrumento(n) === instrumento(c))?.id) ?? id;
  });
  return [...new Set(out)];
}

/** Certificados do documento que já têm um mais novo do mesmo instrumento. */
export function certificadosDesatualizados(documentos: readonly string[], cals: readonly DadosCalibracao[]): string[] {
  return idsNoDocumento(documentos).filter((id) => sugestaoAtualizada([id], cals)[0] !== id);
}

/**
 * Troca SÓ as folhas de calibração, no lugar onde elas estavam. Id que a TAG não conhece mais
 * (registro legado excluído) só permanece se já estava no documento.
 */
export function trocarCertificados(documentos: readonly string[], ids: readonly string[], cals: readonly DadosCalibracao[]): string[] {
  const porId = new Map(cals.map((c) => [c.id, c]));
  const antigas = new Map(documentos.filter(idDaFolha).map((d) => [idDaFolha(d)!, d]));
  const novas = ids
    .map((id) => antigas.get(id) ?? (porId.has(id) ? folhaDoRelatorio(porId.get(id)!) : null))
    .filter((d): d is string => d !== null);
  const primeira = documentos.findIndex((d) => idDaFolha(d) !== null);
  const resto = documentos.filter((d) => idDaFolha(d) === null);
  const pos = primeira < 0 ? resto.length : primeira;
  return [...resto.slice(0, pos), ...novas, ...resto.slice(pos)];
}

/** Lista do aparelho; se ele nunca abriu este equipamento, busca só esta chave no servidor. */
export async function carregarCalibracoes(tag: string): Promise<DadosCalibracao[]> {
  const chave = `nr13_calibracoes_${tag}`;
  if (ler(chave) == null) {
    try {
      await semearEquipamentoDetalhado([chave]);
    } catch {
      /* sem rede: segue com o que houver */
    }
  }
  return listarCalibracoes(tag);
}

/** Lote usado entra na fila de vínculo: é o que leva a validade ao histórico quando finaliza. */
export async function marcarLotesUsados(tag: string, ids: readonly string[], cals: readonly DadosCalibracao[]): Promise<void> {
  const lotes = new Set(cals.filter((c) => ids.includes(c.id)).map((c) => c.loteId).filter(Boolean));
  for (const l of listarLotes(tag)) {
    if (lotes.has(l.id) && !l.relatorioId && !l.vincularProximoRelatorio) await salvarLote(tag, { ...l, vincularProximoRelatorio: true });
  }
}
