/**
 * 07/12/2026 · CROQUI 3D POR IA — o lado do navegador.
 * Plano: docs/PLANO-CROQUI-3D-E-CERTIFICADO.md §2.
 *
 * Fluxo: render de CONTROLE (nosso, exato, sem custo) → Edge `croqui3d_gerar`
 * (OpenAI; limite e cache no BANCO) → conferência automática da silhueta contra
 * o controle → o engenheiro APROVA → `nr13_perspectiva_ia_<TAG>`.
 *
 * Os documentos só usam a imagem aprovada enquanto a GEOMETRIA for a mesma da
 * aprovação (`hashGeometria`): mudou o croqui 2D, o documento volta sozinho
 * para o render de controle — nunca uma imagem de outro equipamento.
 *
 * Regra nº 1 de custo: a chamada passa por `chamarPago` (dedup, intervalo e
 * teto local); o teto que vale é o do banco (3/dia por usuário).
 */
import { excluirChave, ler, salvar } from '../../services/storage';
import { supabase } from '../../services/supabase';
import { chamarPago, LimiteDeCustoError } from '../../services/guardaCusto';
import { mensagemDeErroEdge } from '../../services/edgeErro';
import { resolverFoto, type RefFoto } from '../../services/fotos';
import { perspectivaDoModelo } from '../modelador/pranchaCroqui';

export const VERSAO_PROMPT = 'croqui3d-v1';
/** Abaixo disto a conferência recomenda NÃO aprovar. */
export const LIMIAR_CONFERENCIA = 0.8;

export interface PerspectivaIaAprovada {
  ref: RefFoto;
  /** sha256 do SVG de controle: a geometria que a IA recebeu. */
  hashGeometria: string;
  hashEntrada: string;
  /** 0–1: semelhança da silhueta com o controle. */
  conferencia: number | null;
  provedor: 'openai';
  versaoPrompt: string;
  geradoEm: string;
  aprovadoEm: string;
}

export const chavePerspectivaIa = (tag: string) => `nr13_perspectiva_ia_${tag}`;

export async function sha256Hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** O SVG de controle do equipamento (do modelo do croqui 2D), ou null. */
export function svgDeControle(tag: string): string | null {
  return perspectivaDoModelo(ler<unknown>(`nr13_modelo3d_${tag}`));
}

/** SVG → PNG (dataURL) no tamanho pedido, fundo branco. */
export async function rasterizarSvg(svg: string, larguraPx: number): Promise<{ dataUrl: string; largura: number; altura: number } | null> {
  try {
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const img = await carregarImagem(url);
    const razao = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 1;
    const c = document.createElement('canvas');
    c.width = larguraPx;
    c.height = Math.max(1, Math.round(larguraPx * razao));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/png'), largura: c.width, altura: c.height };
  } catch {
    return null;
  }
}

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('imagem ilegível'));
    i.src = src;
  });
}

/** Foto de capa do equipamento, reduzida (≤ 1024 px, JPEG), ou null. */
async function fotoDeReferencia(tag: string): Promise<string | null> {
  const f = ler<{ capa?: unknown }>(`nr13_fotos_${tag}`);
  const capa = f?.capa as Parameters<typeof resolverFoto>[0] | undefined;
  if (!capa) return null;
  const dataUrl = await resolverFoto(capa).catch(() => null);
  if (!dataUrl) return null;
  try {
    const img = await carregarImagem(dataUrl);
    const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

// ── Conferência automática da geometria ─────────────────────────────────────

/** Máscara binária (fundo branco = 0) recortada à caixa do objeto e reamostrada em N×N. */
export function mascaraNormalizada(
  px: Uint8ClampedArray,
  largura: number,
  altura: number,
  n = 96,
): { mascara: Uint8Array; proporcao: number } | null {
  const objeto = (i: number) => {
    const r = px[i * 4];
    const g = px[i * 4 + 1];
    const b = px[i * 4 + 2];
    const a = px[i * 4 + 3];
    // Fundo: branco ou quase (as duas imagens têm fundo branco; a sombra é clara).
    return a > 20 && (r < 225 || g < 225 || b < 225);
  };
  let x0 = largura;
  let y0 = altura;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      if (objeto(y * largura + x)) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0 || y1 < y0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const mascara = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = x0 + Math.min(w - 1, Math.floor(((i + 0.5) / n) * w));
      const y = y0 + Math.min(h - 1, Math.floor(((j + 0.5) / n) * h));
      mascara[j * n + i] = objeto(y * largura + x) ? 1 : 0;
    }
  }
  return { mascara, proporcao: w / h };
}

/**
 * Semelhança 0–1 entre duas silhuetas: IoU das máscaras normalizadas pela
 * caixa do objeto × semelhança da proporção da caixa (um vaso "esticado" pela
 * IA perde nota mesmo com a máscara parecida).
 */
export function semelhancaSilhuetas(
  a: { mascara: Uint8Array; proporcao: number },
  b: { mascara: Uint8Array; proporcao: number },
): number {
  let inter = 0;
  let uniao = 0;
  for (let i = 0; i < a.mascara.length; i++) {
    const p = a.mascara[i];
    const q = b.mascara[i];
    if (p && q) inter++;
    if (p || q) uniao++;
  }
  const iou = uniao ? inter / uniao : 0;
  const prop = Math.min(a.proporcao, b.proporcao) / Math.max(a.proporcao, b.proporcao);
  return iou * prop;
}

async function pixels(dataUrl: string, larguraMax = 384): Promise<{ px: Uint8ClampedArray; w: number; h: number } | null> {
  try {
    const img = await carregarImagem(dataUrl);
    const k = Math.min(1, larguraMax / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { px: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  } catch {
    return null;
  }
}

/** Conferência do resultado contra o controle. `null` = não foi possível medir. */
export async function conferirGeometria(controleDataUrl: string, resultadoDataUrl: string): Promise<number | null> {
  const [a, b] = await Promise.all([pixels(controleDataUrl), pixels(resultadoDataUrl)]);
  if (!a || !b) return null;
  const ma = mascaraNormalizada(a.px, a.w, a.h);
  const mb = mascaraNormalizada(b.px, b.w, b.h);
  if (!ma || !mb) return null;
  return semelhancaSilhuetas(ma, mb);
}

// ── Uso do dia e geração ────────────────────────────────────────────────────

export interface UsoCroqui3d {
  usadas: number;
  limite: number;
  /** false = trial, somente leitura ou login de cliente. */
  pode: boolean;
}

/** Quantas gerações o usuário já usou hoje. Leitura gratuita (RPC). */
export async function usoDeHoje(): Promise<UsoCroqui3d | null> {
  const { data, error } = await supabase.rpc('croqui3d_uso_hoje');
  if (error || !data) return null;
  const d = data as Partial<UsoCroqui3d>;
  return { usadas: Number(d.usadas ?? 0), limite: Number(d.limite ?? 3), pode: !!d.pode };
}

export interface ResultadoGeracao {
  ref: RefFoto;
  /** Imagem gerada, para a tela comparar e o usuário decidir. */
  dataUrl: string;
  controleDataUrl: string;
  hashGeometria: string;
  hashEntrada: string;
  conferencia: number | null;
  /** Veio do cache da organização (não gastou nada). */
  cache: boolean;
  uso: UsoCroqui3d | null;
}

export class ErroCroqui3d extends Error {}

/**
 * Gera (ou reaproveita do cache) o croqui 3D por IA. Só por CLIQUE — nenhum
 * efeito chama esta função.
 */
export async function gerarCroqui3dIa(tag: string): Promise<ResultadoGeracao> {
  const svg = svgDeControle(tag);
  if (!svg) throw new ErroCroqui3d('Salve o croqui 2D do equipamento antes: é dele que sai a geometria.');
  const ehHorizontal = ler<{ orientacao?: string }>(`nr13_modelo3d_${tag}`)?.orientacao === 'horizontal';
  const controle = await rasterizarSvg(svg, ehHorizontal ? 1536 : 1024);
  if (!controle) throw new ErroCroqui3d('Não foi possível preparar o desenho de controle neste aparelho.');
  const foto = await fotoDeReferencia(tag);
  const hashGeometria = await sha256Hex(svg);
  const hashEntrada = await sha256Hex(`${VERSAO_PROMPT}|${hashGeometria}|${foto ? await sha256Hex(foto) : '-'}`);

  let resposta: { ref: RefFoto; cache: boolean; uso?: UsoCroqui3d };
  try {
    resposta = await chamarPago('croqui3d_ia', hashEntrada, async () => {
      const { data, error } = await supabase.functions.invoke('croqui3d_gerar', {
        body: { tag, hashEntrada, controle: controle.dataUrl, foto, orientacao: ehHorizontal ? 'horizontal' : 'vertical' },
      });
      const falha = await mensagemDeErroEdge(error, data, 'geração do croqui 3D');
      if (falha) throw new ErroCroqui3d(falha);
      return data as { ref: RefFoto; cache: boolean; uso?: UsoCroqui3d };
    });
  } catch (e) {
    if (e instanceof LimiteDeCustoError) throw new ErroCroqui3d('Aguarde um instante — ou o limite de hoje deste aparelho já foi usado.');
    throw e;
  }

  const dataUrl = await resolverFoto({ ref: resposta.ref });
  if (!dataUrl) throw new ErroCroqui3d('O croqui foi gerado, mas não pôde ser baixado. Tente abrir de novo.');
  const conferencia = await conferirGeometria(controle.dataUrl, dataUrl);
  return {
    ref: resposta.ref,
    dataUrl,
    controleDataUrl: controle.dataUrl,
    hashGeometria,
    hashEntrada,
    conferencia,
    cache: !!resposta.cache,
    uso: resposta.uso ?? null,
  };
}

/** O engenheiro aprovou: a imagem passa a valer nos documentos desta geometria. */
export async function aprovarCroqui3dIa(tag: string, r: ResultadoGeracao): Promise<void> {
  const agora = new Date().toISOString();
  const registro: PerspectivaIaAprovada = {
    ref: r.ref,
    hashGeometria: r.hashGeometria,
    hashEntrada: r.hashEntrada,
    conferencia: r.conferencia,
    provedor: 'openai',
    versaoPrompt: VERSAO_PROMPT,
    geradoEm: agora,
    aprovadoEm: agora,
  };
  await salvar(chavePerspectivaIa(tag), registro);
}

/** Tirar a aprovação: o documento volta ao render de controle. O arquivo fica no bucket. */
export async function removerAprovacaoCroqui3dIa(tag: string): Promise<void> {
  await excluirChave(chavePerspectivaIa(tag));
}

export function aprovacaoAtual(tag: string): PerspectivaIaAprovada | null {
  const r = ler<PerspectivaIaAprovada | null>(chavePerspectivaIa(tag));
  return r && r.ref?.path && r.hashGeometria ? r : null;
}

/**
 * Para os GERADORES de PDF: a imagem aprovada, se ela ainda é desta geometria.
 * `svg` é o SVG de controle que o documento ia desenhar. Qualquer falha devolve
 * `null` e o documento usa o render de controle.
 */
export async function perspectivaAprovadaParaDocumento(tag: string, svg: string): Promise<string | null> {
  try {
    const ap = aprovacaoAtual(tag);
    if (!ap) return null;
    if (ap.hashGeometria !== (await sha256Hex(svg))) return null;
    return await resolverFoto({ ref: ap.ref });
  } catch {
    return null;
  }
}
