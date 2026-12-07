/**
 * 07/12/2026 · características metrológicas do MANÔMETRO calculadas a partir
 * dos pontos que o técnico já digita (crescente/decrescente). Pura: não lê
 * storage. Nada aqui é inventado — sem pontos numéricos suficientes, devolve
 * `null` e o certificado simplesmente não desenha o bloco.
 *
 * Convenções (iguais às do certificado de mercado usado como referência de
 * ORGANIZAÇÃO pelo dono):
 *  - X = indicação do instrumento (valor nominal), Y = valor do padrão
 *    (valor convencional);
 *  - amplitude da faixa = maior − menor valor convencional ensaiado;
 *  - erro fiducial = maior |erro| ÷ amplitude × 100;
 *  - histerese = maior |indicação decrescente − indicação crescente| no mesmo
 *    ponto do padrão ÷ amplitude × 100;
 *  - curva de calibração = reta dos mínimos quadrados Y = m·X + b sobre todos
 *    os pontos (crescente e decrescente).
 */

export interface PontoLido {
  vc: string;
  vi: string;
  erro?: string;
}

export interface PontoNumerico {
  /** Valor convencional (padrão). */
  vc: number;
  /** Valor nominal (indicação do instrumento). */
  vi: number;
  /** Erro = vi − vc (o digitado, se houver; senão calculado). */
  erro: number;
}

export interface MetrologiaManometro {
  crescente: PontoNumerico[];
  decrescente: PontoNumerico[];
  amplitude: number;
  /** % da amplitude. `null` sem pares crescente/decrescente no mesmo ponto. */
  histerese: number | null;
  /** % da amplitude. */
  erroFiducial: number;
  curva: { m: number; b: number };
}

/** "1.234,56" / "1234,56" / "1234.56" → número; texto vazio ou marcador → null. */
export function numeroBr(t: unknown): number | null {
  if (t === null || t === undefined) return null;
  let s = String(t).trim();
  if (!s || /^-+$/.test(s)) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numericos(lista: PontoLido[] | undefined): PontoNumerico[] {
  const out: PontoNumerico[] = [];
  for (const p of Array.isArray(lista) ? lista : []) {
    const vc = numeroBr(p?.vc);
    const vi = numeroBr(p?.vi);
    if (vc === null || vi === null) continue;
    const e = numeroBr(p?.erro);
    out.push({ vc, vi, erro: e ?? vi - vc });
  }
  return out;
}

/** Mínimos quadrados Y = m·X + b. Todos os X iguais → null (reta indefinida). */
export function retaMinimosQuadrados(pts: { x: number; y: number }[]): { m: number; b: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  const sx = pts.reduce((s, p) => s + p.x, 0);
  const sy = pts.reduce((s, p) => s + p.y, 0);
  const sxx = pts.reduce((s, p) => s + p.x * p.x, 0);
  const sxy = pts.reduce((s, p) => s + p.x * p.y, 0);
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-12) return null;
  const m = (n * sxy - sx * sy) / den;
  return { m, b: (sy - m * sx) / n };
}

export function metrologiaManometro(
  crescente: PontoLido[] | undefined,
  decrescente: PontoLido[] | undefined,
): MetrologiaManometro | null {
  const c = numericos(crescente);
  const d = numericos(decrescente);
  const todos = [...c, ...d];
  if (todos.length < 2) return null;
  const vcs = todos.map((p) => p.vc);
  const amplitude = Math.max(...vcs) - Math.min(...vcs);
  if (!(amplitude > 0)) return null;
  const curva = retaMinimosQuadrados(todos.map((p) => ({ x: p.vi, y: p.vc })));
  if (!curva) return null;
  const erroFiducial = (Math.max(...todos.map((p) => Math.abs(p.erro))) / amplitude) * 100;
  let maxHist: number | null = null;
  for (const pc of c) {
    const pd = d.find((x) => Math.abs(x.vc - pc.vc) < 1e-9);
    if (!pd) continue;
    const h = Math.abs(pd.vi - pc.vi);
    maxHist = maxHist === null ? h : Math.max(maxHist, h);
  }
  return {
    crescente: c,
    decrescente: d,
    amplitude,
    histerese: maxHist === null ? null : (maxHist / amplitude) * 100,
    erroFiducial,
    curva,
  };
}

/** Número em pt-BR com `casas` decimais. */
export function fmtBr(n: number, casas = 2): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

/** "Y = 1,00412·X − 0,02341" */
export function textoCurva(c: { m: number; b: number }): string {
  const sinal = c.b < 0 ? '−' : '+';
  return `Y = ${fmtBr(c.m, 5)}·X ${sinal} ${fmtBr(Math.abs(c.b), 5)}`;
}
