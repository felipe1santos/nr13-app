/**
 * 07/12/2026 · PERSPECTIVA 3D DE CONTROLE do vaso — o "render de controle" do
 * plano `docs/PLANO-CROQUI-3D-E-CERTIFICADO.md` §2.2.
 *
 * Função PURA sobre o `ModeloVaso` (o mesmo do croqui 2D): mesmas medidas,
 * mesmos tampos, bocais nas MESMAS posições axiais e ângulos. Não usa IA e não
 * tem custo. Serve a dois fins:
 *  1. é a perspectiva que entra no documento enquanto não houver croqui por IA
 *     aprovado (o documento nunca fica sem a vista 3D);
 *  2. é a imagem de CONTROLE que a IA recebe e contra a qual o resultado dela
 *     é conferido (a geometria vem daqui, nunca da IA).
 *
 * Sem three.js (removido de propósito em 11/07): projeção ortográfica feita à
 * mão. Cada corpo de revolução (casco + tampos, bocais, saia, pés) é desenhado
 * como uma PILHA DE ANÉIS: a união das elipses projetadas é a silhueta exata do
 * corpo, e um gradiente no espaço do desenho dá o sombreado metálico.
 *
 * Convenções (as de `croqui2dService.ts`):
 *  - vertical: tampo1 em CIMA; posição axial medida da tangência do tampo1 para
 *    baixo; ângulo 0° = frente (para o observador), 90° = direita;
 *  - horizontal: tampo1 à ESQUERDA; posição axial da tangência do tampo1 para a
 *    direita; ângulo 0° = topo, 90° = frente.
 * Imagem ilustrativa, sem cotas: as cotas são das vistas 2D.
 */
import { pontosPerfilTampo } from './croquiTampos';
import { dimensoesTampo, num } from './geometriaVaso';
import type { BocalModelo, ModeloVaso } from './tiposModelador';

type V3 = [number, number, number];
type V2 = [number, number];

const soma = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const esc3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norma = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const n = norma(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Câmera ortográfica: azimute (a partir da frente, para a direita) e elevação. */
export interface Camera {
  direita: V3;
  cima: V3;
  /** Do objeto PARA o observador: profundidade maior = mais perto. */
  frente: V3;
}

export function camera(azimuteGraus = 28, elevacaoGraus = 18): Camera {
  const az = (azimuteGraus * Math.PI) / 180;
  const el = (elevacaoGraus * Math.PI) / 180;
  const frente: V3 = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  // Vista de topo: olhando de cima, o "para cima" da tela é o fundo (−Z).
  if (Math.abs(elevacaoGraus) >= 89.9) return { direita: [1, 0, 0], cima: [0, 0, -1], frente: [0, 1, 0] };
  const direita = unit(cross([0, 1, 0], frente));
  const cima = cross(frente, direita);
  return { direita, cima, frente };
}

function projetar(c: Camera, p: V3): V2 {
  return [dot(p, c.direita), -dot(p, c.cima)];
}

/** Um anel: centro, eixo (normal do plano) e raio. */
interface Anel {
  centro: V3;
  eixo: V3;
  raio: number;
}

/** Elipse projetada de um anel: centro, semieixos e rotação (graus). */
interface Elipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
}

function elipseDoAnel(c: Camera, a: Anel): Elipse {
  const [cx, cy] = projetar(c, a.centro);
  const n = unit(a.eixo);
  const w = cross(n, c.frente);
  const nw = norma(w);
  if (nw < 1e-9) return { cx, cy, rx: a.raio, ry: a.raio, rot: 0 };
  const dir = projetar(c, esc3(w, 1 / nw));
  const rot = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
  return { cx, cy, rx: a.raio, ry: Math.max(a.raio * Math.abs(dot(n, c.frente)), a.raio * 0.004), rot };
}

/** Um corpo de revolução desenhável: anéis + cor + eixo (para o gradiente). */
interface Corpo {
  aneis: Anel[];
  /** Profundidade do corpo (ordem de desenho: menor primeiro). */
  profundidade: number;
  /** Eixo de revolução (o sombreado corre perpendicular a ele, na tela). */
  eixo: V3;
  centro: V3;
  raioRef: number;
  tom: 'casco' | 'bocal' | 'suporte' | 'flange' | 'valvula';
  /**
   * 15/12/2026 · detalhe desenhado logo DEPOIS do corpo (parafusos da flange,
   * mostrador do manômetro). Recebe a câmera e a espessura de traço da folha.
   */
  detalhe?: (c: Camera, sw: number) => string;
}

const TONS = {
  casco: ['#7d848c', '#c9ced4', '#f4f6f8', '#d4d8dd', '#8a9198'],
  bocal: ['#6f767d', '#bfc5cb', '#eef1f4', '#c6cbd0', '#7b828a'],
  suporte: ['#5f666d', '#9aa1a8', '#c9ced3', '#a3a9af', '#666d74'],
  flange: ['#646b72', '#b3b9bf', '#e8ebee', '#b9bfc5', '#6c737a'],
  // 15/12/2026 · válvula de segurança em latão, como na prancha de referência.
  valvula: ['#7a5a1c', '#c9a043', '#f3dc8e', '#d1ab4e', '#86631f'],
} as const;
// 15/12/2026 · contorno mais leve: o traço grosso e escuro dava aspecto de
// desenho animado; a referência do dono é um render de produto.
const CONTORNO = '#4b525a';

/** Acessório que o serviço do bocal anuncia (só desenho — a geometria do bocal não muda). */
export function acessorioDoBocal(servico: string | undefined): 'mostrador' | 'valvula' | null {
  const s = (servico ?? '').toLowerCase();
  if (/man[oô]metro|manovacu|pressostato|term[oô]metro|indicador de press/.test(s)) return 'mostrador';
  if (/\bpsv\b|v[aá]lvula de (seguran|al[ií]vio)|seguran[cç]a|al[ií]vio/.test(s)) return 'valvula';
  return null;
}

/** Dois vetores unitários perpendiculares ao eixo (base do plano de um anel). */
function baseDoPlano(eixo: V3): [V3, V3] {
  const n = unit(eixo);
  const ref: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(n, ref));
  return [u, cross(n, u)];
}

/** Parafusos na face visível de uma flange. */
function parafusos(c: Camera, face: Anel, raioFuro: number, n: number, sw: number): string {
  if (dot(unit(face.eixo), c.frente) <= 0.05) return '';
  const [u, v] = baseDoPlano(face.eixo);
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / n;
    const centro = soma(face.centro, soma(esc3(u, Math.cos(a) * face.raio * 0.8), esc3(v, Math.sin(a) * face.raio * 0.8)));
    const e = elipseDoAnel(c, { centro, eixo: face.eixo, raio: raioFuro });
    out.push(svgElipse(e, `fill="#5b626a" stroke="#2f343a" stroke-width="${f(sw * 0.5)}"`));
    out.push(svgElipse({ ...e, rx: e.rx * 0.45, ry: e.ry * 0.45, cx: e.cx - e.rx * 0.2, cy: e.cy - e.ry * 0.2 }, `fill="#c9ced3"`));
  }
  return out.join('');
}

/** Mostrador de manômetro na face visível: aro, escala, ponteiro. */
function mostrador(c: Camera, face: Anel, sw: number): string {
  if (dot(unit(face.eixo), c.frente) <= 0.05) return '';
  const [u, v] = baseDoPlano(face.eixo);
  const em = (r: number, a: number): V2 => projetar(c, soma(face.centro, soma(esc3(u, Math.cos(a) * r), esc3(v, Math.sin(a) * r))));
  const e = elipseDoAnel(c, face);
  const out: string[] = [];
  out.push(svgElipse({ ...e, rx: e.rx * 0.86, ry: e.ry * 0.86 }, `fill="#fbfbf8" stroke="#2f343a" stroke-width="${f(sw * 0.6)}"`));
  // Escala de 270°, de 225° a −45°, com 11 traços.
  for (let k = 0; k <= 10; k++) {
    const a = ((225 - k * 27) * Math.PI) / 180;
    const [x1, y1] = em(face.raio * 0.7, a);
    const [x2, y2] = em(face.raio * (k % 5 === 0 ? 0.56 : 0.63), a);
    out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#30353b" stroke-width="${f(sw * (k % 5 === 0 ? 0.7 : 0.4))}"/>`);
  }
  const [cx, cy] = em(0, 0);
  const [px, py] = em(face.raio * 0.6, (100 * Math.PI) / 180);
  out.push(`<line x1="${f(cx)}" y1="${f(cy)}" x2="${f(px)}" y2="${f(py)}" stroke="#c62828" stroke-width="${f(sw * 0.9)}" stroke-linecap="round"/>`);
  out.push(svgElipse({ ...e, rx: e.rx * 0.08, ry: e.ry * 0.08 }, `fill="#30353b"`));
  return out.join('');
}

/** Perfil r(z) da metade superior de um tampo, z ∈ [0, h] da tangência ao ápice. */
function perfilTampo(tipo: ModeloVaso['tampo1']['tipo'], R: number, h: number): (z: number) => number {
  if (tipo === 'plano') return () => R;
  const pts = pontosPerfilTampo(tipo, R, h)
    .filter(([, r]) => r >= 0)
    .sort((a, b) => a[0] - b[0]);
  return (z: number) => {
    if (z <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (z <= pts[i][0]) {
        const [z0, r0] = pts[i - 1];
        const [z1, r1] = pts[i];
        const t = z1 === z0 ? 0 : (z - z0) / (z1 - z0);
        return r0 + (r1 - r0) * t;
      }
    }
    return 0;
  };
}

/** Dados geométricos mínimos; `null` = modelo incompleto (sem desenho inventado). */
interface Geometria {
  R: number;
  L: number;
  h1: number;
  h2: number;
  vertical: boolean;
  /** Ponto do eixo a uma distância `s` da tangência do tampo1 (s<0 dentro do tampo1). */
  pontoEixo: (s: number) => V3;
  /** Versor do eixo, do tampo1 para o tampo2. */
  eixo: V3;
  /** Direção radial do ângulo do bocal (convenção do croqui 2D). */
  radial: (anguloGraus: number) => V3;
  base: number;
}

function geometria(m: ModeloVaso): Geometria | null {
  const D = num(m.diametroInterno);
  const L = num(m.comprimentoCilindro);
  const tc = num(m.espessuraCasco) ?? 0;
  const t1 = num(m.tampo1.espessura) ?? tc;
  const t2 = num(m.tampo2.espessura) ?? tc;
  if (D === null || L === null || !(D > 0) || !(L > 0)) return null;
  const R = D / 2 + Math.max(0, tc);
  const h1 = dimensoesTampo(m.tampo1.tipo, D, t1 || 1).profundidade;
  const h2 = dimensoesTampo(m.tampo2.tipo, D, t2 || 1).profundidade;
  const vertical = m.orientacao !== 'horizontal';
  const alturaSuporte = m.suporte.tipo === 'nenhum' ? 0 : num(m.suporte.altura) ?? Math.max(0.35 * D, 150);
  if (vertical) {
    // y = 0 no chão; tampo2 embaixo.
    const yTan2 = Math.max(alturaSuporte, h2) + (m.suporte.tipo === 'saia' ? 0 : 0);
    const yTan1 = yTan2 + L;
    return {
      R,
      L,
      h1,
      h2,
      vertical,
      pontoEixo: (s) => [0, yTan1 - s, 0],
      eixo: [0, -1, 0],
      radial: (a) => {
        const r = (a * Math.PI) / 180;
        return [Math.sin(r), 0, Math.cos(r)];
      },
      base: 0,
    };
  }
  const yc = R + alturaSuporte;
  return {
    R,
    L,
    h1,
    h2,
    vertical,
    pontoEixo: (s) => [s - L / 2, yc, 0],
    eixo: [1, 0, 0],
    radial: (a) => {
      const r = (a * Math.PI) / 180;
      return [0, Math.cos(r), Math.sin(r)];
    },
    base: 0,
  };
}

function corpoDoVaso(m: ModeloVaso, g: Geometria): Corpo {
  const aneis: Anel[] = [];
  const p1 = perfilTampo(m.tampo1.tipo, g.R, g.h1);
  const p2 = perfilTampo(m.tampo2.tipo, g.R, g.h2);
  const total = g.L + g.h1 + g.h2;
  const passo = Math.max(total / 260, 0.5);
  for (let s = -g.h1; s <= g.L + g.h2 + 1e-6; s += passo) {
    let r: number;
    if (s < 0) r = p1(-s);
    else if (s > g.L) r = p2(s - g.L);
    else r = g.R;
    if (r > 0.5) aneis.push({ centro: g.pontoEixo(s), eixo: g.eixo, raio: r });
  }
  return { aneis, profundidade: 0, eixo: g.eixo, centro: g.pontoEixo(g.L / 2), raioRef: g.R, tom: 'casco' };
}

/** Bocal flangeado: tubo + flange na ponta. */
function corposDoBocal(b: BocalModelo, m: ModeloVaso, g: Geometria, c: Camera): Corpo[] {
  const ang = num(b.angulo) ?? 0;
  const dBocal = Math.max(num(b.diametro) ?? 60, 10);
  const rb = Math.min(dBocal / 2, g.R * 0.72);
  const proj = num(b.projecao) ?? Math.max(120, g.R * 0.45);
  let base: V3;
  let dir: V3;
  if (b.local === 'tampo1' || b.local === 'tampo2') {
    const ehT1 = b.local === 'tampo1';
    const h = ehT1 ? g.h1 : g.h2;
    const perfil = perfilTampo((ehT1 ? m.tampo1 : m.tampo2).tipo, g.R, h);
    // Mesma regra do 2D: o bocal do tampo fica a 0,8·R do eixo, na direção do ângulo.
    const off = 0.8 * g.R * (g.vertical ? Math.sin((ang * Math.PI) / 180) : Math.cos((ang * Math.PI) / 180));
    const offAbs = Math.min(Math.abs(off), g.R - rb);
    // Profundidade do tampo naquele raio (onde o perfil cruza o raio |off|).
    let zEm = 0;
    for (let z = 0; z <= h; z += h / 60) if (perfil(z) >= offAbs) zEm = z;
    const lateral: V3 = g.vertical ? [Math.sign(off) * offAbs, 0, 0] : [0, Math.sign(off) * offAbs, 0];
    const s = ehT1 ? -zEm : g.L + zEm;
    base = soma(g.pontoEixo(s), lateral);
    dir = ehT1 ? esc3(g.eixo, -1) : g.eixo;
  } else {
    const pos = num(b.posicaoAxial);
    const s = pos === null ? g.L / 2 : Math.min(Math.max(pos, 0), g.L);
    dir = g.radial(ang);
    base = soma(g.pontoEixo(s), esc3(dir, g.R * 0.85));
  }
  const comp = proj + g.R * 0.15;
  const tubo: Anel[] = [];
  const passo = Math.max(comp / 50, 0.5);
  for (let t = 0; t <= comp; t += passo) tubo.push({ centro: soma(base, esc3(dir, t)), eixo: dir, raio: rb });
  const espFlange = Math.max(rb * 0.28, 8);
  const flange: Anel[] = [];
  for (let t = comp - espFlange; t <= comp + 1e-6; t += espFlange / 8) {
    flange.push({ centro: soma(base, esc3(dir, t)), eixo: dir, raio: rb * 1.65 });
  }
  const meio = soma(base, esc3(dir, comp / 2));
  const prof = dot(dir, c.frente);
  const acessorio = acessorioDoBocal(b.servico);
  const nFuros = rb < 30 ? 4 : rb < 80 ? 8 : 12;
  const faceFlange = (ponta: number): Anel => ({ centro: soma(base, esc3(dir, ponta)), eixo: dir, raio: rb * 1.65 });
  const corpos: Corpo[] = [
    { aneis: tubo, profundidade: prof, eixo: dir, centro: meio, raioRef: rb, tom: 'bocal' },
    {
      aneis: flange,
      profundidade: prof + 1e-3,
      eixo: dir,
      centro: soma(base, esc3(dir, comp)),
      raioRef: rb * 1.65,
      tom: 'flange',
      // Sem acessório a flange fica à vista com os parafusos; com acessório os
      // parafusos ficam no aro, por trás dele.
      detalhe: acessorio ? undefined : (cam, sw) => parafusos(cam, faceFlange(comp), rb * 0.16, nFuros, sw),
    },
  ];
  if (acessorio === 'valvula') {
    // Corpo da válvula + castelo: cilindros de latão em linha com o bocal.
    const r1 = rb * 1.25;
    const l1 = rb * 3;
    const r2 = rb * 0.75;
    const l2 = rb * 1.6;
    const pilha = (t0: number, t1: number, r: number): Anel[] => {
      const a: Anel[] = [];
      for (let t = t0; t <= t1 + 1e-6; t += Math.max((t1 - t0) / 30, 0.5)) a.push({ centro: soma(base, esc3(dir, t)), eixo: dir, raio: r });
      return a;
    };
    corpos.push({ aneis: pilha(comp, comp + l1, r1), profundidade: prof + 2e-3, eixo: dir, centro: soma(base, esc3(dir, comp + l1 / 2)), raioRef: r1, tom: 'valvula' });
    corpos.push({
      aneis: pilha(comp + l1, comp + l1 + l2, r2),
      profundidade: prof + 3e-3,
      eixo: dir,
      centro: soma(base, esc3(dir, comp + l1 + l2 / 2)),
      raioRef: r2,
      tom: 'valvula',
    });
  } else if (acessorio === 'mostrador') {
    // Caixa do manômetro: disco raso, de face para fora, bem maior que o bocal.
    const rg = Math.max(rb * 2.4, 45);
    const esp = rg * 0.35;
    const t0 = comp + rb * 0.6;
    const aneis: Anel[] = [];
    for (let t = t0; t <= t0 + esp + 1e-6; t += esp / 12) aneis.push({ centro: soma(base, esc3(dir, t)), eixo: dir, raio: rg });
    corpos.push({
      aneis,
      profundidade: prof + 2e-3,
      eixo: dir,
      centro: soma(base, esc3(dir, t0 + esp / 2)),
      raioRef: rg,
      tom: 'flange',
      detalhe: (cam, sw) => mostrador(cam, { centro: soma(base, esc3(dir, t0 + esp)), eixo: dir, raio: rg }, sw),
    });
  }
  return corpos;
}

function corposDoSuporte(m: ModeloVaso, g: Geometria, c: Camera): Corpo[] {
  const tipo = m.suporte.tipo;
  if (tipo === 'nenhum') return [];
  const out: Corpo[] = [];
  const cilindro = (de: V3, ate: V3, raio: number, tom: Corpo['tom']): Corpo => {
    const v: V3 = [ate[0] - de[0], ate[1] - de[1], ate[2] - de[2]];
    const L = norma(v);
    const e = unit(v);
    const aneis: Anel[] = [];
    for (let t = 0; t <= L + 1e-6; t += Math.max(L / 60, 0.5)) aneis.push({ centro: soma(de, esc3(e, t)), eixo: e, raio });
    const meio = soma(de, esc3(e, L / 2));
    return { aneis, profundidade: dot(meio, c.frente) / 1e4, eixo: e, centro: meio, raioRef: raio, tom };
  };
  if (g.vertical) {
    const yTan2 = g.pontoEixo(g.L)[1];
    if (tipo === 'saia') {
      out.push({ ...cilindro([0, yTan2, 0], [0, 0, 0], g.R, 'suporte'), profundidade: 0.1 });
    } else {
      const n = Math.max(3, Math.min(8, Math.round(num(m.suporte.quantidade) ?? 4)));
      for (let i = 0; i < n; i++) {
        const a = ((45 + (i * 360) / n) * Math.PI) / 180;
        const r: V3 = [Math.sin(a) * g.R * 0.92, 0, Math.cos(a) * g.R * 0.92];
        const leg = cilindro([r[0], yTan2 + g.R * 0.25, r[2]], [r[0], 0, r[2]], Math.max(g.R * 0.07, 12), 'suporte');
        // Pé atrás do casco é desenhado antes dele.
        leg.profundidade = dot(r, c.frente) >= 0 ? 0.2 : -0.6;
        out.push(leg);
      }
    }
    return out;
  }
  const yc = g.pontoEixo(0)[1];
  for (const frac of [0.2, 0.8]) {
    const x = g.pontoEixo(g.L * frac)[0];
    if (tipo === 'selas') {
      // Sela: prisma (chapa) desenhado à parte, em `prismasDasSelas`.
      continue;
    } else {
      for (const z of [-g.R * 0.6, g.R * 0.6]) {
        const leg = cilindro([x, yc - g.R * 0.75, z], [x, 0, z], Math.max(g.R * 0.07, 12), 'suporte');
        leg.profundidade = z >= 0 ? 0.2 : -0.6;
        out.push(leg);
      }
    }
  }
  return out;
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** As selas do vaso horizontal como prismas (chapa de sela + base), faces visíveis sombreadas. */
function prismasDasSelas(m: ModeloVaso, g: Geometria, c: Camera): { svg: string; pontos: V2[] } {
  if (g.vertical || m.suporte.tipo !== 'selas') return { svg: '', pontos: [] };
  const yc = g.pontoEixo(0)[1];
  const topo = yc - g.R * 0.55;
  const meiaX = Math.max(g.R * 0.09, 12);
  const meiaZ = g.R * 0.82;
  const partes: string[] = [];
  const pontos: V2[] = [];
  const faces: { n: V3; q: V3[]; cor: string }[] = [];
  for (const frac of [0.2, 0.8]) {
    const x = g.pontoEixo(g.L * frac)[0];
    const v = (dx: number, y: number, dz: number): V3 => [x + dx, y, dz];
    const b = [v(-meiaX, 0, -meiaZ), v(meiaX, 0, -meiaZ), v(meiaX, 0, meiaZ), v(-meiaX, 0, meiaZ)];
    const t = [v(-meiaX, topo, -meiaZ), v(meiaX, topo, -meiaZ), v(meiaX, topo, meiaZ), v(-meiaX, topo, meiaZ)];
    faces.push({ n: [0, 0, 1], q: [b[3], b[2], t[2], t[3]], cor: '#a3a9af' });
    faces.push({ n: [1, 0, 0], q: [b[1], b[2], t[2], t[1]], cor: '#7f868d' });
    faces.push({ n: [-1, 0, 0], q: [b[0], b[3], t[3], t[0]], cor: '#7f868d' });
    faces.push({ n: [0, 0, -1], q: [b[0], b[1], t[1], t[0]], cor: '#a3a9af' });
  }
  for (const fc of faces) {
    if (dot(fc.n, c.frente) <= 0) continue;
    const pts = fc.q.map((p) => projetar(c, p));
    pontos.push(...pts);
    partes.push(
      `<polygon points="${pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="${fc.cor}" stroke="${CONTORNO}" stroke-width="SW_SELA" stroke-linejoin="round"/>`,
    );
  }
  return { svg: partes.join(''), pontos };
}

function svgElipse(e: Elipse, atributos: string): string {
  return `<ellipse cx="${f(e.cx)}" cy="${f(e.cy)}" rx="${f(e.rx)}" ry="${f(e.ry)}" transform="rotate(${f(e.rot)} ${f(e.cx)} ${f(e.cy)})" ${atributos}/>`;
}

/** Meia elipse VISÍVEL de um anel (o lado voltado ao observador): costuras de solda. */
function arcoVisivel(c: Camera, a: Anel): string {
  const n = unit(a.eixo);
  const ref: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(n, ref));
  const v = cross(n, u);
  const pts: V2[] = [];
  let trechos: string[] = [];
  const fechar = () => {
    if (pts.length > 1) trechos.push('M' + pts.map((p) => `${f(p[0])},${f(p[1])}`).join('L'));
    pts.length = 0;
  };
  for (let i = 0; i <= 72; i++) {
    const t = (i / 72) * 2 * Math.PI;
    const rad = soma(esc3(u, Math.cos(t)), esc3(v, Math.sin(t)));
    if (dot(rad, c.frente) >= -0.02) pts.push(projetar(c, soma(a.centro, esc3(rad, a.raio))));
    else fechar();
  }
  fechar();
  const d = trechos.join('');
  trechos = [];
  return d ? `<path d="${d}" fill="none" stroke="${CONTORNO}" stroke-opacity="0.55" stroke-width="LARGURA_COSTURA"/>` : '';
}

export interface PerspectivaControle {
  svg: string;
  /** largura / altura do desenho (para encaixar sem esticar). */
  proporcao: number;
}

/**
 * A perspectiva de controle em SVG. `null` quando o modelo do croqui 2D não
 * tem as medidas mínimas (Ø interno e comprimento do casco) — sem medidas não
 * há desenho, e o documento diz isso em vez de mostrar um vaso genérico.
 */
/** As três vistas da prancha (referência do dono, 07/12/2026). */
export type VistaControle = 'perspectiva' | 'elevacao' | 'topo';

export const CAMERAS: Record<VistaControle, Camera> = {
  perspectiva: camera(28, 18),
  elevacao: camera(0, 0),
  topo: camera(0, 90),
};

const mmBr = (v: number) => `${Math.round(v).toLocaleString('pt-BR')} mm`;

/** Uma linha de cota com setas e texto (em mm do desenho). */
function cotaSvg(x1: number, y1: number, x2: number, y2: number, texto: string, fs: number, sw: number, lado: 1 | -1): string {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const a = fs * 0.55;
  const seta = (x: number, y: number, dir: number) => {
    const p1 = [x + a * Math.cos(dir + 0.35), y + a * Math.sin(dir + 0.35)];
    const p2 = [x + a * Math.cos(dir - 0.35), y + a * Math.sin(dir - 0.35)];
    return `<polygon points="${f(x)},${f(y)} ${f(p1[0])},${f(p1[1])} ${f(p2[0])},${f(p2[1])}" fill="#1f2937"/>`;
  };
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const graus = (ang * 180) / Math.PI;
  const rot = Math.abs(graus) > 90 ? graus + 180 : graus;
  const off = fs * 0.55 * lado;
  const tx = mx + off * Math.sin(ang) * -1;
  const ty = my + off * Math.cos(ang);
  return (
    `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#1f2937" stroke-width="${f(sw)}"/>` +
    seta(x1, y1, ang) +
    seta(x2, y2, ang + Math.PI) +
    `<text x="${f(tx)}" y="${f(ty)}" font-family="Arial, Helvetica, sans-serif" font-size="${f(fs)}" fill="#1f2937" text-anchor="middle" dominant-baseline="${lado < 0 ? 'auto' : 'hanging'}" transform="rotate(${f(rot)} ${f(tx)} ${f(ty)})">${texto}</text>`
  );
}

function linhaChamada(x1: number, y1: number, x2: number, y2: number, sw: number): string {
  return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#6b7280" stroke-width="${f(sw * 0.6)}"/>`;
}

/**
 * A vista pedida, no estilo sombreado da perspectiva. Elevação e topo são
 * PROJEÇÕES ORTOGRÁFICAS em mm: as cotas são desenhadas por nós nas posições
 * reais da geometria (nunca pela IA).
 */
export function gerarVistaControle(m: ModeloVaso, vista: VistaControle): PerspectivaControle | null {
  return gerarPerspectivaControle(m, CAMERAS[vista], vista);
}

export function gerarPerspectivaControle(
  m: ModeloVaso,
  cam: Camera = camera(),
  vista: VistaControle = 'perspectiva',
): PerspectivaControle | null {
  const g = geometria(m);
  if (!g) return null;
  const corpos: Corpo[] = [corpoDoVaso(m, g)];
  for (const b of m.bocais ?? []) corpos.push(...corposDoBocal(b, m, g, cam));
  corpos.push(...corposDoSuporte(m, g, cam));
  corpos.sort((a, b) => a.profundidade - b.profundidade);
  const selas = prismasDasSelas(m, g, cam);

  // Limites do desenho.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const elipses = corpos.map((cp) =>
    cp.aneis.map((a, i, todos) => {
      const e = elipseDoAnel(cam, a);
      // Anel visto de PERFIL (elevação, topo) vira um traço: sem espessura, a
      // união das elipses não fecha e o contorno de cada uma aparece como
      // listra. Espessura mínima = o passo entre anéis na tela.
      const vizinho = todos[i + 1] ?? todos[i - 1];
      if (vizinho) {
        const [ax, ay] = projetar(cam, a.centro);
        const [bx, by] = projetar(cam, vizinho.centro);
        e.ry = Math.max(e.ry, Math.hypot(bx - ax, by - ay) * 0.75);
      }
      const r = Math.max(e.rx, e.ry);
      minX = Math.min(minX, e.cx - r);
      maxX = Math.max(maxX, e.cx + r);
      minY = Math.min(minY, e.cy - r);
      maxY = Math.max(maxY, e.cy + r);
      return e;
    }),
  );
  for (const [x, y] of selas.pontos) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  // Cotas da ELEVAÇÃO (desenhadas em mm, nas posições reais).
  const cotas: string[] = [];
  if (vista === 'elevacao') {
    const dim0 = Math.max(maxX - minX, maxY - minY);
    const fs = dim0 / 26;
    const swc = dim0 / 520;
    const off = fs * 2.2;
    const p0 = projetar(cam, g.pontoEixo(0));
    const pL = projetar(cam, g.pontoEixo(g.L));
    if (g.vertical) {
      const xc = minX - off;
      cotas.push(linhaChamada(p0[0] - g.R, p0[1], xc - fs * 0.4, p0[1], swc));
      cotas.push(linhaChamada(pL[0] - g.R, pL[1], xc - fs * 0.4, pL[1], swc));
      cotas.push(cotaSvg(xc, pL[1], xc, p0[1], `CASCO ${mmBr(g.L)}`, fs, swc, -1));
      const yc = maxY + off;
      cotas.push(linhaChamada(pL[0] - g.R, pL[1], pL[0] - g.R, yc + fs * 0.4, swc));
      cotas.push(linhaChamada(pL[0] + g.R, pL[1], pL[0] + g.R, yc + fs * 0.4, swc));
      cotas.push(cotaSvg(pL[0] - g.R, yc, pL[0] + g.R, yc, `Ø EXTERNO ${mmBr(2 * g.R)}`, fs, swc, 1));
      minX = xc - fs * 1.6;
      maxY = yc + fs * 1.6;
    } else {
      const yc = minY - off;
      cotas.push(linhaChamada(p0[0], p0[1] - g.R, p0[0], yc - fs * 0.4, swc));
      cotas.push(linhaChamada(pL[0], pL[1] - g.R, pL[0], yc - fs * 0.4, swc));
      cotas.push(cotaSvg(p0[0], yc, pL[0], yc, `CASCO ${mmBr(g.L)}`, fs, swc, -1));
      const xc = maxX + off;
      cotas.push(linhaChamada(pL[0], pL[1] - g.R, xc + fs * 0.4, pL[1] - g.R, swc));
      cotas.push(linhaChamada(pL[0], pL[1] + g.R, xc + fs * 0.4, pL[1] + g.R, swc));
      cotas.push(cotaSvg(xc, pL[1] + g.R, xc, pL[1] - g.R, `Ø EXTERNO ${mmBr(2 * g.R)}`, fs, swc, 1));
      minY = yc - fs * 1.6;
      maxX = xc + fs * 1.6;
    }
  }
  const largura = maxX - minX;
  const altura = maxY - minY;
  const pad = Math.max(largura, altura) * 0.05;
  const vb = { x: minX - pad, y: minY - pad, w: largura + 2 * pad, h: altura + 2 * pad + Math.max(largura, altura) * 0.03 };
  const sw = Math.max(vb.w, vb.h) / 380;

  const defs: string[] = [];
  const partes: string[] = [];
  // Sombra no chão (não existe na vista de topo).
  const chao = projetar(cam, [0, 0, 0]);
  if (vista !== 'topo') partes.push(
    `<ellipse cx="${f(chao[0])}" cy="${f(chao[1])}" rx="${f(g.vertical ? g.R * 1.5 : (g.L + g.h1 + g.h2) * 0.6)}" ry="${f(g.R * 0.35)}" fill="url(#sombra)"/>`,
  );
  defs.push(
    `<radialGradient id="sombra"><stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`,
  );

  // Selas atrás do casco: o casco as cobre no topo, como na peça real.
  if (selas.svg) partes.push(selas.svg.replace(/SW_SELA/g, f(sw * 1.6)));
  corpos.forEach((cp, i) => {
    const es = elipses[i];
    if (!es.length) return;
    // Gradiente perpendicular ao eixo PROJETADO, cobrindo o diâmetro do corpo.
    const c0 = projetar(cam, cp.centro);
    const eixo2 = projetar(cam, cp.eixo);
    let px = -eixo2[1];
    let py = eixo2[0];
    const n = Math.hypot(px, py);
    if (n < 1e-6) {
      px = 1;
      py = 0;
    } else {
      px /= n;
      py /= n;
    }
    const r = cp.raioRef;
    const id = `g${i}`;
    const tons = TONS[cp.tom];
    defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(c0[0] - px * r)}" y1="${f(c0[1] - py * r)}" x2="${f(c0[0] + px * r)}" y2="${f(c0[1] + py * r)}">` +
        tons.map((cor, k) => `<stop offset="${[0, 0.28, 0.5, 0.72, 1][k]}" stop-color="${cor}"/>`).join('') +
        `</linearGradient>`,
    );
    // Contorno da união: todas com traço, depois todas só com preenchimento.
    partes.push(`<g fill="none" stroke="${CONTORNO}" stroke-width="${f(sw * 1.8)}">${es.map((e) => svgElipse(e, '')).join('')}</g>`);
    // O preenchimento leva um traço da PRÓPRIA cor, mais fino que o contorno:
    // cobre o contorno dos anéis internos e deixa só a borda da união.
    partes.push(
      `<g fill="url(#${id})" stroke="url(#${id})" stroke-width="${f(sw * 1.3)}">${es.map((e) => svgElipse(e, '')).join('')}</g>`,
    );
    // Costuras: tangências e virolas no casco; boca da flange.
    if (cp.tom === 'casco') {
      const seams: number[] = [0, g.L];
      const nv = Math.max(1, Math.min(12, Math.round(num(m.virolas) ?? 1)));
      for (let k = 1; k < nv; k++) seams.push((g.L * k) / nv);
      for (const s of seams) partes.push(arcoVisivel(cam, { centro: g.pontoEixo(s), eixo: g.eixo, raio: g.R }));
    }
    if (cp.tom === 'flange') {
      const ultimo = cp.aneis[cp.aneis.length - 1];
      const primeiro = cp.aneis[0];
      const ponta = dot(ultimo.eixo, cam.frente) >= 0 ? ultimo : primeiro;
      partes.push(svgElipse(elipseDoAnel(cam, ponta), `fill="none" stroke="${CONTORNO}" stroke-width="${f(sw)}"`));
      partes.push(
        svgElipse(elipseDoAnel(cam, { ...ponta, raio: ponta.raio / 1.65 }), `fill="#4a5057" fill-opacity="0.55" stroke="${CONTORNO}" stroke-width="${f(sw * 0.8)}"`),
      );
    }
    if (cp.detalhe) partes.push(cp.detalhe(cam, sw));
  });

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}" width="${f(vb.w)}" height="${f(vb.h)}">` +
    `<defs>${defs.join('')}</defs><rect x="${f(vb.x)}" y="${f(vb.y)}" width="${f(vb.w)}" height="${f(vb.h)}" fill="#ffffff"/>` +
    partes.join('').replace(/LARGURA_COSTURA/g, f(sw * 1.1)) +
    cotas.join('') +
    `</svg>`;
  return { svg, proporcao: vb.w / vb.h };
}
