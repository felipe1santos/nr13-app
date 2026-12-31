/**
 * 31/12/2026 · os números que o certificado CALCULA das leituras digitadas. Puro: não lê storage.
 *
 * Nada é presumido: leitura que não é número fica de fora, e sem dado suficiente a função devolve
 * `null` — o certificado não desenha o quadro. Incerteza e fator k continuam sendo só os digitados.
 *
 * Convenções
 *  - erro: o da tabela, `valor convencional − valor nominal` (`calcularErro`); o gravado vence;
 *  - erro fiducial: maior |erro| ÷ amplitude da FAIXA do instrumento ("0 a 40"); sem faixa legível,
 *    ÷ amplitude ensaiada — e o documento diz qual das duas foi usada;
 *  - histerese: maior diferença entre a leitura subindo e descendo no mesmo ponto;
 *  - curva: mínimos quadrados, Y (padrão) = m·X (indicação) + b.
 */
import type { LinhaResultado } from './tipos';

export interface PontoMedido { vc: number; vi: number; erro: number; sentido: 'crescente' | 'decrescente' }

export interface MetrologiaPontos {
  pontos: PontoMedido[];
  maiorErro: PontoMedido;
  base: { min: number; max: number; amplitude: number; origem: 'faixa' | 'ensaio' };
  /** % da base. */
  erroFiducial: number;
  histerese: { valor: number; em: number; pct: number } | null;
  curva: { m: number; b: number };
}

/** "1.234,56" · "1234,56" · "1234.56" → número; vazio, marcador ou texto → null. */
export function numeroLido(t: unknown): number | null {
  let s = String(t ?? '').trim();
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const semSimbolos = (u: string) => u.toLowerCase().replace(/²/g, '2').replace(/[\s.]/g, '');

/** "0 a 40", "-0,76 à 5,0", "0 a 17 bar" → limites. Qualquer outra forma → null (não se adivinha). */
export function faixaDoInstrumento(referencia: string | null | undefined, unidade?: string | null): { min: number; max: number } | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(?:a|à|até)\s*(-?\d+(?:[.,]\d+)?)\s*(\S.*)?$/i.exec(referencia ?? '');
  if (!m) return null;
  const u = m[3]?.trim();
  if (u && semSimbolos(u) !== semSimbolos(unidade ?? '')) return null;
  const min = Number(m[1].replace(',', '.'));
  const max = Number(m[2].replace(',', '.'));
  return max > min ? { min, max } : null;
}

export function retaMinimosQuadrados(pts: { x: number; y: number }[]): { m: number; b: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  const den = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  if (den < 1e-12) return null;
  const m = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / den;
  return { m, b: my - m * mx };
}

function medidos(linhas: readonly LinhaResultado[] | undefined, sentido: PontoMedido['sentido']): PontoMedido[] {
  return (Array.isArray(linhas) ? linhas : []).flatMap((l) => {
    const vc = numeroLido(l?.vc);
    const vi = numeroLido(l?.vi);
    return vc === null || vi === null ? [] : [{ vc, vi, erro: numeroLido(l.erro) ?? vc - vi, sentido }];
  });
}

export function metrologiaPontos(
  crescente: readonly LinhaResultado[] | undefined,
  decrescente: readonly LinhaResultado[] | undefined,
  referencia?: string | null,
  unidade?: string | null,
): MetrologiaPontos | null {
  const c = medidos(crescente, 'crescente');
  const d = medidos(decrescente, 'decrescente');
  const pontos = [...c, ...d];
  const vcs = pontos.map((p) => p.vc);
  const min = Math.min(...vcs);
  const max = Math.max(...vcs);
  if (pontos.length < 2 || !(max > min)) return null;
  const curva = retaMinimosQuadrados(pontos.map((p) => ({ x: p.vi, y: p.vc })));
  if (!curva) return null;

  // Faixa que não contém os pontos ensaiados está errada no cadastro: não serve de base.
  const faixa = faixaDoInstrumento(referencia, unidade);
  const base = faixa && faixa.min <= min + 1e-9 && faixa.max >= max - 1e-9
    ? { ...faixa, amplitude: faixa.max - faixa.min, origem: 'faixa' as const }
    : { min, max, amplitude: max - min, origem: 'ensaio' as const };

  const maiorErro = pontos.reduce((a, b) => (Math.abs(b.erro) > Math.abs(a.erro) + 1e-12 ? b : a));
  let histerese: MetrologiaPontos['histerese'] = null;
  for (const s of c) {
    const par = d.find((x) => Math.abs(x.vc - s.vc) < 1e-9);
    const valor = par ? Math.abs(par.vi - s.vi) : -1;
    if (par && (!histerese || valor > histerese.valor + 1e-12)) histerese = { valor, em: s.vc, pct: (valor / base.amplitude) * 100 };
  }
  return { pontos, maiorErro, base, erroFiducial: (Math.abs(maiorErro.erro) / base.amplitude) * 100, histerese, curva };
}

export interface LinhaPareada { vc: string; crescente: { vi: string; erro: string } | null; decrescente: { vi: string; erro: string } | null }

/**
 * As duas tabelas numa só, por ponto. `null` quando não há como casar sem dúvida (pontos diferentes
 * ou repetidos nos dois sentidos): aí o documento imprime as duas separadas, como foram gravadas.
 */
export function parearSentidos(crescente: readonly LinhaResultado[], decrescente: readonly LinhaResultado[]): LinhaPareada[] | null {
  const util = (l: LinhaResultado) => numeroLido(l.vc) !== null;
  const temAlgo = (l: LinhaResultado) => [l.vc, l.vi, l.erro].some((t) => (t ?? '').replace(/-/g, '').trim() !== '');
  const c = crescente.filter(temAlgo);
  const d = decrescente.filter(temAlgo);
  if (![...c, ...d].every(util)) return null;
  const chave = (l: LinhaResultado) => numeroLido(l.vc)!;
  const unicos = (ls: readonly LinhaResultado[]) => new Set(ls.map(chave)).size === ls.length;
  if (!unicos(c) || !unicos(d)) return null;
  if (c.length && d.length && (c.length !== d.length || !c.every((l) => d.some((x) => chave(x) === chave(l))))) return null;
  return (c.length ? c : d).map((l) => {
    const lado = (ls: readonly LinhaResultado[]) => {
      const x = ls.find((y) => chave(y) === chave(l));
      return x ? { vi: x.vi, erro: x.erro } : null;
    };
    return { vc: l.vc, crescente: lado(c), decrescente: lado(d) };
  });
}

/** PSV: quanto a abertura fugiu do ajuste e quanto a pressão caiu até fechar, em % do ajuste. */
export function metrologiaPsv(abertura: unknown, ajuste: unknown, fechamento: unknown) {
  const ab = numeroLido(abertura);
  const aj = numeroLido(ajuste);
  const fe = numeroLido(fechamento);
  if (ab === null || aj === null || aj <= 0) return null;
  return {
    abertura: ab,
    ajuste: aj,
    fechamento: fe,
    desvioAbertura: ((ab - aj) / aj) * 100,
    diferencialFechamento: fe === null ? null : ((aj - fe) / aj) * 100,
  };
}

export const fmtBr = (n: number, casas = 2) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: false }).replace(/^-(?=[0,]+$)/, '');
/** Sem zeros à toa: 10 · 2,5 · 0,125. */
export const fmtCurto = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3, useGrouping: false });

export function textoCurva({ m, b }: { m: number; b: number }): string {
  return `Y = ${fmtBr(m, 4)}·X ${b < 0 ? '−' : '+'} ${fmtBr(Math.abs(b), 4)}`;
}
