/**
 * "Esp. Mín. Casco" e "Esp. Mín. Tampo" — de onde vêm (11/12/2026).
 *
 * Vaso e caldeira gravam `ecasco`/`etampo` escolhendo o componente pelo TIPO.
 * O memorial da autoclave gravava `ecasco = resultado.t_min`, que na vertical é
 * a requerida do TAMPO PLANO (a ficha mostrava 8,7477 mm como mínima do casco,
 * cuja requerida é 0,29 mm), e não gravava `etampo` nenhum ("—" na ficha).
 *
 * A fonte certa é a mesma que a folha 6 imprime: `componentes[].tReqMm`.
 * Nada é recalculado — só se escolhe a linha certa.
 */
import type { ComponenteResumo } from './tiposMemorial';

/** Casco/costado/corpo — o mesmo critério usado pelo relatório. */
export const RE_CASCO = /casco|costado|corpo|cilindr/i;
/**
 * Extremidades: tampo, tampa, espelho, calota, e os nomes da autoclave
 * ("Fundo Torisférico/Plano/Cônico", "Porta Plana Reforçada").
 */
export const RE_EXTREMIDADE = /tampo|tampa|espelho|calota|fundo|porta/i;

type LinhaComTReq = Pick<ComponenteResumo, 'nome'> & { tReqMm?: number | string | null };

function textoMm(v: unknown): string | undefined {
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? String(n) : undefined;
}

/** `{ ecasco, etampo }` a partir das linhas do memorial; campo sem fonte fica ausente. */
export function espessurasDosComponentes(componentes: LinhaComTReq[] | undefined): { ecasco?: string; etampo?: string } {
  const lista = componentes ?? [];
  const casco = lista.find((c) => RE_CASCO.test(String(c?.nome ?? '')));
  const tampo = lista.find((c) => RE_EXTREMIDADE.test(String(c?.nome ?? '')) && !RE_CASCO.test(String(c?.nome ?? '')));
  const saida: { ecasco?: string; etampo?: string } = {};
  const ec = textoMm(casco?.tReqMm);
  const et = textoMm(tampo?.tReqMm);
  if (ec !== undefined) saida.ecasco = ec;
  if (et !== undefined) saida.etampo = et;
  return saida;
}

interface CalcComEspessuras {
  ecasco?: string;
  etampo?: string;
  componentes?: LinhaComTReq[];
}

/**
 * O que a ficha mostra. Memorial de vaso/caldeira sempre gravou `etampo`
 * (pode ser vazio): nesse caso vale o gravado, como sempre. Memorial de
 * autoclave anterior a esta correção não tem a chave `etampo` — aí os dois
 * valores saem das linhas, o que conserta também o `ecasco` errado já salvo,
 * sem exigir que o usuário salve o memorial de novo.
 */
export function espessurasMinimasDaFicha(calc: CalcComEspessuras | null | undefined): { ecasco?: string; etampo?: string } {
  if (!calc) return {};
  if ('etampo' in calc) return { ecasco: calc.ecasco, etampo: calc.etampo };
  const doMemorial = espessurasDosComponentes(calc.componentes);
  return { ecasco: doMemorial.ecasco ?? calc.ecasco, etampo: doMemorial.etampo };
}
