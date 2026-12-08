/**
 * 07/12/2026 · conteúdo da prancha "Croqui do equipamento" (prontuário e
 * relatório). Puro: recebe o `ModeloVaso` já lido e devolve o que a folha
 * imprime. Nenhuma fonte nova — o modelo é o do editor de croqui 2D
 * (`nr13_modelo3d_<TAG>`), que já nasce pré-preenchido pelo memorial.
 */
import { gerarPerspectivaControle, gerarVistaControle } from './croqui3dControle';
import { comprimentoTotalMm, dimensoesTampo, num } from './geometriaVaso';
import type { ModeloVaso, TampoModelo } from './tiposModelador';

const mm = (v: number | null, casas = 0): string | null =>
  v === null || !Number.isFinite(v)
    ? null
    : `${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })} mm`;

function tampoPorExtenso(t: TampoModelo): string | null {
  const nome =
    t.tipo === 'eliptico'
      ? 'Elíptico 2:1'
      : t.tipo === 'toriesferico'
        ? 'Toriesférico'
        : t.tipo === 'hemisferico'
          ? 'Hemisférico'
          : t.tipo === 'plano'
            ? 'Plano'
            : null;
  if (!nome) return null;
  const e = num(t.espessura);
  return e === null ? nome : `${nome}, e = ${mm(e, e % 1 ? 1 : 0)}`;
}

const SUPORTE: Record<string, string> = { saia: 'Saia', pes: 'Pés', selas: 'Selas', nenhum: 'Sem suporte' };

/** É um modelo de croqui com as medidas mínimas para desenhar? */
export function modeloVasoValido(m: unknown): m is ModeloVaso {
  if (!m || typeof m !== 'object') return false;
  const v = m as Partial<ModeloVaso>;
  return !!v.tampo1 && !!v.tampo2 && !!v.suporte && Array.isArray(v.bocais);
}

/** "DIMENSÕES DE PROJETO": pares rótulo → valor, na ordem da folha. */
export function dimensoesDeProjeto(m: ModeloVaso): [string, string | null][] {
  const D = num(m.diametroInterno);
  const tc = num(m.espessuraCasco);
  const L = num(m.comprimentoCilindro);
  const total = comprimentoTotalMm(m);
  const vertical = m.orientacao !== 'horizontal';
  const prof = (t: TampoModelo) => (D === null ? null : dimensoesTampo(t.tipo, D, num(t.espessura) ?? 0).profundidade);
  return [
    ['Ø INTERNO', mm(D)],
    ['Ø EXTERNO', mm(D !== null && tc !== null ? D + 2 * tc : null)],
    ['COMPRIMENTO DO CASCO', mm(L)],
    ['COMPRIMENTO TOTAL', mm(total)],
    ['ESPESSURA DO CASCO', mm(tc, tc !== null && tc % 1 ? 2 : 0)],
    ['Nº DE VIROLAS', m.virolas === '' || m.virolas === undefined ? null : String(m.virolas)],
    [vertical ? 'TAMPO SUPERIOR' : 'TAMPO ESQUERDO', tampoPorExtenso(m.tampo1)],
    [vertical ? 'TAMPO INFERIOR' : 'TAMPO DIREITO', tampoPorExtenso(m.tampo2)],
    [vertical ? 'ALTURA DO TAMPO SUP.' : 'PROF. TAMPO ESQ.', mm(prof(m.tampo1))],
    [vertical ? 'ALTURA DO TAMPO INF.' : 'PROF. TAMPO DIR.', mm(prof(m.tampo2))],
    ['ORIENTAÇÃO', vertical ? 'Vertical' : 'Horizontal'],
    ['SUPORTE', SUPORTE[m.suporte.tipo] ?? null],
  ];
}

/** A perspectiva de controle do modelo (SVG), ou `null` sem medidas. */
export function perspectivaDoModelo(m: unknown): string | null {
  if (!modeloVasoValido(m)) return null;
  return gerarPerspectivaControle(m)?.svg ?? null;
}

/** Elevação lateral (com cotas) e vista de topo, no estilo sombreado. */
export function vistasDoModelo(m: unknown): { elevacao: string | null; topo: string | null } {
  if (!modeloVasoValido(m)) return { elevacao: null, topo: null };
  return { elevacao: gerarVistaControle(m, 'elevacao')?.svg ?? null, topo: gerarVistaControle(m, 'topo')?.svg ?? null };
}

const NOME_TAMPO: Record<string, string> = {
  eliptico: 'elíptico 2:1',
  toriesferico: 'toriesférico',
  hemisferico: 'hemisférico',
  plano: 'plano',
};

/**
 * 07/12/2026 · as linhas de "DIMENSÕES DE PROJETO — MEMÓRIA DE CÁLCULO" na
 * redação da prancha de referência do dono.
 */
export function dimensoesReferencia(m: ModeloVaso): [string, string | null][] {
  const D = num(m.diametroInterno);
  const tc = num(m.espessuraCasco);
  const vertical = m.orientacao !== 'horizontal';
  const [n1, n2] = vertical ? ['superior', 'inferior'] : ['esquerdo', 'direito'];
  const esp = (t: TampoModelo, pos: string) => {
    const e = num(t.espessura);
    const rot = t.tipo === 'plano' ? `Espessura da tampa plana ${pos === 'superior' ? 'superior' : pos}` : `Espessura do tampo ${pos}`;
    return [rot, mm(e, e !== null && e % 1 ? 1 : 0)] as [string, string | null];
  };
  const curto = (t: TampoModelo) => (t.tipo === 'plano' ? 'plano' : NOME_TAMPO[t.tipo] ?? t.tipo);
  return [
    ['Diâmetro externo do vaso', D !== null && tc !== null ? `Ø ${mm(D + 2 * tc)}` : null],
    ['Diâmetro interno do vaso', D !== null ? `Ø ${mm(D)}` : null],
    ['Comprimento do casco cilíndrico', mm(num(m.comprimentoCilindro))],
    ['Espessura do casco', mm(tc, tc !== null && tc % 1 ? 2 : 0)],
    esp(m.tampo1, n1),
    esp(m.tampo2, n2),
    ['Comprimento total (ápice a ápice)', mm(comprimentoTotalMm(m))],
    [
      'Tampos',
      vertical
        ? `Inf. ${curto(m.tampo2)} / Sup. ${curto(m.tampo1)}`
        : `Esq. ${curto(m.tampo1)} / Dir. ${curto(m.tampo2)}`,
    ],
  ];
}

/** Iniciais do nome (para o quadro RESPONSÁVEL): "Enio Costa Soeiro" → "ECS". */
export function iniciaisDe(nome: string | null | undefined): string {
  return String(nome ?? '')
    .split(/\s+/)
    .filter((p) => p.length > 2 || /^[A-ZÁÉÍÓÚ]/.test(p))
    .filter((p) => !/^(da|de|do|das|dos|e)$/i.test(p))
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 4);
}

export const NOTA_ILUSTRATIVA =
  'Vista em perspectiva ilustrativa, sem escala, gerada a partir do modelo do croqui do equipamento. ' +
  'Valores dimensionais conforme memória de cálculo e vistas cotadas.';
