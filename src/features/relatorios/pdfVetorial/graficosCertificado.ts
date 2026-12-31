import type { jsPDF } from 'jspdf';
import { FAMILIA } from './carlito';
import { fmtCurto, type MetrologiaPontos } from '../../calibracoes/metrologiaCertificado';

/** 31/12/2026 · gráficos do certificado de calibração, em vetor. Só desenham o que recebem. */

export const COR_GRAFICO = {
  tinta: '#14213D', apoio: '#5B6678', grade: '#E3E8F0', eixo: '#9AA6B8',
  crescente: '#0C4F9B', decrescente: '#D97706', ideal: '#9AA6B8', area: '#FFFFFF', borda: '#D9E0EA',
} as const;

export interface Quadro { x: number; y: number; largura: number; altura: number }

/** Marcas redondas (1, 2, 2,5, 5 × 10ⁿ) cobrindo [min, max]. */
export function marcasDoEixo(min: number, max: number, alvo = 4): number[] {
  const bruto = (max - min || 1) / alvo;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((k) => k * pot).find((k) => k >= bruto - 1e-12)!;
  const ini = Math.floor(min / passo + 1e-9);
  const fim = Math.ceil(max / passo - 1e-9);
  return Array.from({ length: fim - ini + 1 }, (_, i) => Number(((ini + i) * passo).toPrecision(12)));
}

function texto(pdf: jsPDF, t: string, x: number, y: number, tam: number, cor: string, o: { negrito?: boolean; align?: 'left' | 'center' | 'right' } = {}) {
  pdf.setFont(FAMILIA, o.negrito ? 'bold' : 'normal');
  pdf.setFontSize(tam);
  pdf.setTextColor(cor);
  pdf.text(t, x, y, { align: o.align ?? 'left' });
}

/** Crescente = círculo cheio; decrescente = losango vazado (não cobre o outro): distinguem-se também em preto e branco. */
function marcador(pdf: jsPDF, sentido: 'crescente' | 'decrescente', x: number, y: number, r = 0.85) {
  pdf.setLineWidth(0.3);
  if (sentido === 'crescente') {
    pdf.setFillColor(COR_GRAFICO.crescente);
    pdf.circle(x, y, r, 'F');
    return;
  }
  pdf.setDrawColor(COR_GRAFICO.decrescente);
  const k = r * 1.25;
  pdf.lines([[k, k], [-k, k], [-k, -k], [k, -k]], x, y - k, [1, 1], 'S', true);
}

interface Area { x0: number; y0: number; x1: number; y1: number; px: (v: number) => number; py: (v: number) => number }

function moldura(pdf: jsPDF, q: Quadro, titulo: string, legenda: ('crescente' | 'decrescente')[], ex: number[], ey: number[], rotuloX: string, rotuloY: string, folgaX = 0): Area {
  pdf.setFillColor(COR_GRAFICO.area);
  pdf.setDrawColor(COR_GRAFICO.borda);
  pdf.setLineWidth(0.2);
  pdf.roundedRect(q.x, q.y, q.largura, q.altura, 1.2, 1.2, 'FD');
  texto(pdf, titulo, q.x + 2.5, q.y + 4.4, 8, COR_GRAFICO.tinta, { negrito: true });
  let xl = q.x + q.largura - 2.5;
  for (const s of [...legenda].reverse()) {
    const t = s === 'crescente' ? 'Crescente' : 'Decrescente';
    texto(pdf, t, xl, q.y + 4.3, 6.3, COR_GRAFICO.apoio, { align: 'right' });
    xl -= pdf.getTextWidth(t) + 1.7;
    marcador(pdf, s, xl, q.y + 3.6, 0.7);
    xl -= 3;
  }
  pdf.setFont(FAMILIA, 'normal');
  pdf.setFontSize(6.3);
  const larguraY = Math.max(...ey.map((v) => pdf.getTextWidth(fmtCurto(v))));
  const a = { x0: q.x + 3.5 + larguraY, y0: q.y + 9.2, x1: q.x + q.largura - 4, y1: q.y + q.altura - 6.8 };
  const px = (v: number) => a.x0 + folgaX + ((v - ex[0]) / (ex[ex.length - 1] - ex[0])) * (a.x1 - a.x0 - 2 * folgaX);
  const py = (v: number) => a.y1 - ((v - ey[0]) / (ey[ey.length - 1] - ey[0])) * (a.y1 - a.y0);
  texto(pdf, rotuloY, q.x + 2.5, q.y + 7.6, 6, COR_GRAFICO.apoio);
  pdf.setDrawColor(COR_GRAFICO.grade);
  pdf.setLineWidth(0.15);
  for (const v of ey) {
    pdf.line(a.x0, py(v), a.x1, py(v));
    texto(pdf, fmtCurto(v), a.x0 - 1, py(v) + 0.75, 6.3, COR_GRAFICO.apoio, { align: 'right' });
  }
  for (const v of ex) texto(pdf, fmtCurto(v), px(v), a.y1 + 2.7, 6.3, COR_GRAFICO.apoio, { align: 'center' });
  texto(pdf, rotuloX, (a.x0 + a.x1) / 2, q.y + q.altura - 1.5, 6, COR_GRAFICO.apoio, { align: 'center' });
  return { ...a, px, py };
}

const sentidos = (m: MetrologiaPontos) => (['crescente', 'decrescente'] as const).filter((s) => m.pontos.some((p) => p.sentido === s));

/** Padrão × indicação: a reta ajustada (cheia) contra a leitura perfeita (tracejada). */
export function graficoCurva(pdf: jsPDF, q: Quadro, m: MetrologiaPontos, u: string): void {
  const vis = m.pontos.map((p) => p.vi);
  const vcs = m.pontos.map((p) => p.vc);
  const ex = marcasDoEixo(Math.min(...vis), Math.max(...vis));
  const ey = marcasDoEixo(Math.min(...vcs), Math.max(...vcs), 3);
  const a = moldura(pdf, q, 'Curva de calibração', sentidos(m), ex, ey, `Indicação do instrumento (${u})`, `Padrão (${u})`);
  /** Trecho da reta y = m·x + b que cabe nos eixos. */
  const reta = (k: number, b: number) => {
    let x0 = ex[0];
    let x1 = ex[ex.length - 1];
    if (Math.abs(k) > 1e-9) {
      const xs = [(ey[0] - b) / k, (ey[ey.length - 1] - b) / k].sort((p, r) => p - r);
      x0 = Math.max(x0, xs[0]);
      x1 = Math.min(x1, xs[1]);
    }
    if (x1 > x0) pdf.line(a.px(x0), a.py(k * x0 + b), a.px(x1), a.py(k * x1 + b));
  };
  pdf.setLineWidth(0.3);
  pdf.setDrawColor(COR_GRAFICO.ideal);
  pdf.setLineDashPattern([1, 0.8], 0);
  reta(1, 0);
  pdf.setLineDashPattern([], 0);
  pdf.setLineWidth(0.4);
  pdf.setDrawColor(COR_GRAFICO.crescente);
  reta(m.curva.m, m.curva.b);
  for (const p of m.pontos) marcador(pdf, p.sentido, a.px(p.vi), a.py(p.vc));
  // Legenda das retas no canto livre (a curva sobe da esquerda para a direita).
  const xl = a.x1 - 21;
  for (const [i, [t, cor, dash]] of ([['Ajuste linear', COR_GRAFICO.crescente, []], ['Leitura ideal', COR_GRAFICO.ideal, [1, 0.8]]] as [string, string, number[]][]).entries()) {
    const y = a.y1 - 4.2 + i * 2.7;
    pdf.setDrawColor(cor);
    pdf.setLineWidth(0.4);
    pdf.setLineDashPattern(dash, 0);
    pdf.line(xl, y, xl + 4.5, y);
    pdf.setLineDashPattern([], 0);
    texto(pdf, t, xl + 5.5, y + 0.7, 6, COR_GRAFICO.apoio);
  }
}

/** O erro de cada ponto, como haste a partir do zero; o maior vem identificado. */
export function graficoErros(pdf: jsPDF, q: Quadro, m: MetrologiaPontos, u: string): void {
  const vcs = m.pontos.map((p) => p.vc);
  const es = m.pontos.map((p) => p.erro);
  const ex = marcasDoEixo(Math.min(...vcs), Math.max(...vcs));
  const min = Math.min(0, ...es);
  const max = Math.max(0, ...es);
  const ey = max - min < 1e-9 ? [-0.1, 0, 0.1] : marcasDoEixo(min, max, 3);
  const a = moldura(pdf, q, 'Erro em cada ponto', sentidos(m), ex, ey, `Valor convencional (${u})`, `Erro (${u})`, 3);
  pdf.setDrawColor(COR_GRAFICO.tinta);
  pdf.setLineWidth(0.3);
  pdf.line(a.x0, a.py(0), a.x1, a.py(0));
  const dois = sentidos(m).length > 1;
  for (const p of m.pontos) {
    // Lado a lado: com o mesmo ponto nos dois sentidos, uma haste não cobre a outra.
    const x = a.px(p.vc) + (dois ? (p.sentido === 'crescente' ? -1 : 1) : 0);
    pdf.setDrawColor(COR_GRAFICO[p.sentido]);
    pdf.setLineWidth(0.5);
    pdf.line(x, a.py(0), x, a.py(p.erro));
    marcador(pdf, p.sentido, x, a.py(p.erro));
  }
}

/** Régua de pressões: marcas nomeadas numa linha só (válvula). */
export function graficoRegua(pdf: jsPDF, q: Quadro, titulo: string, marcas: { rotulo: string; valor: number; cor: string }[], u: string): void {
  const vs = marcas.map((m) => m.valor);
  const folga = Math.max((Math.max(...vs) - Math.min(...vs)) * 0.25, Math.max(...vs.map(Math.abs)) * 0.02, 0.1);
  const ex = marcasDoEixo(Math.min(...vs) - folga, Math.max(...vs) + folga, 6);
  pdf.setFillColor(COR_GRAFICO.area);
  pdf.setDrawColor(COR_GRAFICO.borda);
  pdf.setLineWidth(0.2);
  pdf.roundedRect(q.x, q.y, q.largura, q.altura, 1.2, 1.2, 'FD');
  texto(pdf, titulo, q.x + 2.5, q.y + 4.4, 8, COR_GRAFICO.tinta, { negrito: true });
  const rot = 27;
  const x0 = q.x + rot;
  const x1 = q.x + q.largura - 14;
  const px = (v: number) => x0 + ((v - ex[0]) / (ex[ex.length - 1] - ex[0])) * (x1 - x0);
  const topo = q.y + 7;
  const base = q.y + q.altura - 6.5;
  pdf.setDrawColor(COR_GRAFICO.grade);
  pdf.setLineWidth(0.15);
  for (const v of ex) {
    pdf.line(px(v), topo, px(v), base);
    texto(pdf, fmtCurto(v), px(v), base + 2.7, 6.3, COR_GRAFICO.apoio, { align: 'center' });
  }
  const passo = (base - topo) / marcas.length;
  marcas.forEach((m, i) => {
    const y = topo + passo * (i + 0.5);
    texto(pdf, m.rotulo, x0 - 2, y + 0.9, 7, COR_GRAFICO.tinta, { align: 'right' });
    // Ponto na régua, não barra: a escala não começa no zero, e barra cortada exagera a diferença.
    pdf.setDrawColor(COR_GRAFICO.borda);
    pdf.setLineWidth(0.6);
    pdf.line(x0, y, x1, y);
    pdf.setFillColor(m.cor);
    pdf.circle(px(m.valor), y, 1.4, 'F');
    texto(pdf, fmtCurto(m.valor), px(m.valor) + 2.4, y - 0.6, 7.5, COR_GRAFICO.tinta, { negrito: true });
  });
  texto(pdf, `Pressão (${u})`, (x0 + x1) / 2, q.y + q.altura - 1.3, 6, COR_GRAFICO.apoio, { align: 'center' });
}

/** Desarme e rearme de cada ensaio contra o set point (pressostato/termostato). */
export function graficoAtuacao(pdf: jsPDF, q: Quadro, setPoint: number | null, ensaios: { desarme: number; rearme: number }[]): void {
  const vs = [...ensaios.flatMap((e) => [e.desarme, e.rearme]), ...(setPoint === null ? [] : [setPoint])];
  const folga = Math.max((Math.max(...vs) - Math.min(...vs)) * 0.15, 0.1);
  const ex = marcasDoEixo(Math.min(...vs) - folga, Math.max(...vs) + folga, 5);
  pdf.setFillColor(COR_GRAFICO.area);
  pdf.setDrawColor(COR_GRAFICO.borda);
  pdf.setLineWidth(0.2);
  pdf.roundedRect(q.x, q.y, q.largura, q.altura, 1.2, 1.2, 'FD');
  texto(pdf, 'Atuação', q.x + 2.5, q.y + 4, 7.5, COR_GRAFICO.tinta, { negrito: true });
  let xl = q.x + q.largura - 2.5;
  for (const [t, s] of [['Rearme', 'decrescente'], ['Desarme', 'crescente']] as const) {
    texto(pdf, t, xl, q.y + 4, 6.3, COR_GRAFICO.apoio, { align: 'right' });
    xl -= pdf.getTextWidth(t) + 1.7;
    marcador(pdf, s, xl, q.y + 3.3, 0.7);
    xl -= 3;
  }
  const x0 = q.x + 9;
  const x1 = q.x + q.largura - 4;
  const topo = q.y + 6.5;
  const base = q.y + q.altura - 4;
  const px = (v: number) => x0 + ((v - ex[0]) / (ex[ex.length - 1] - ex[0])) * (x1 - x0);
  for (const v of ex) {
    pdf.setDrawColor(COR_GRAFICO.grade);
    pdf.setLineWidth(0.15);
    pdf.line(px(v), topo, px(v), base);
    texto(pdf, fmtCurto(v), px(v), base + 2.7, 6.3, COR_GRAFICO.apoio, { align: 'center' });
  }
  if (setPoint !== null) {
    pdf.setDrawColor(COR_GRAFICO.tinta);
    pdf.setLineWidth(0.3);
    pdf.setLineDashPattern([1, 0.8], 0);
    pdf.line(px(setPoint), topo - 0.5, px(setPoint), base);
    pdf.setLineDashPattern([], 0);
  }
  ensaios.forEach((e, i) => {
    const y = topo + ((base - topo) / ensaios.length) * (i + 0.5);
    texto(pdf, `${i + 1}º`, x0 - 2, y + 0.8, 6.8, COR_GRAFICO.tinta, { align: 'right' });
    pdf.setDrawColor(COR_GRAFICO.eixo);
    pdf.setLineWidth(0.5);
    pdf.line(px(e.rearme), y, px(e.desarme), y);
    marcador(pdf, 'crescente', px(e.desarme), y);
    marcador(pdf, 'decrescente', px(e.rearme), y);
  });
}
