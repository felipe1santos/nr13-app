/**
 * Espessura mínima do memorial chegando ao relatório e à ficha — autoclave com
 * fundo torisférico / de bancada (11/12/2026).
 *
 * A grade de ultrassom casava as extremidades só por "tampo": a vertical punha a
 * requerida do TAMPO PLANO no fundo torisférico (leitura sã em vermelho) e a de
 * bancada ficava sem requerida nenhuma. A ficha mostrava a requerida do tampo
 * como "Esp. Mín. Casco" e "—" no tampo.
 */
import { describe, expect, it } from 'vitest';
import {
  calcularAutoclave,
  carregarDadosAutoclave,
  componentesAutoclave,
  type DadosAutoclave,
  type SubtipoAutoclaveMemorial,
} from '../../memorial/autoclaveMemorialService';
import { espessurasDosComponentes, espessurasMinimasDaFicha } from '../../memorial/espessurasMinimas';
import { requeridaDoMemorial, requeridaMmDoMemorial } from './modelo';

function linhas(subtipo: SubtipoAutoclaveMemorial, extra: Partial<DadosAutoclave>) {
  const dados = { ...carregarDadosAutoclave('TESTE-ESP', subtipo), ...extra } as DadosAutoclave;
  return componentesAutoclave(subtipo, dados, calcularAutoclave(subtipo, dados));
}
const tReq = (comps: { nome: string; tReqMm: unknown }[], re: RegExp) =>
  Number(comps.find((c) => re.test(c.nome))!.tReqMm);

describe('grade de ultrassom — requerida por região', () => {
  it('autoclave vertical com fundo torisférico: o fundo recebe a requerida DO FUNDO', () => {
    const comps = linhas('vertical', { tipo_fundo: 'torisferico' });
    const mm = requeridaMmDoMemorial(comps as never);
    expect(mm.ts).toBe(tReq(comps, /^Tampo Plano/));
    expect(mm.casco).toBe(tReq(comps, /^Costado/));
    expect(mm.ti).toBe(tReq(comps, /^Fundo Torisf/));
    // o defeito: o fundo herdava a do tampo plano
    expect(mm.ti).not.toBe(mm.ts);
    expect(requeridaDoMemorial(comps as never).ti).toBe('0,513');
  });

  it('autoclave vertical com fundo cônico: o fundo é a ponta inferior', () => {
    const comps = linhas('vertical', { tipo_fundo: 'conico' });
    expect(requeridaMmDoMemorial(comps as never).ti).toBe(tReq(comps, /^Fundo/));
  });

  it('autoclave de bancada: porta em cima, fundo embaixo — nenhuma região vazia', () => {
    const comps = linhas('bancada', { t_costado: 3, t_fundo: 3, t_porta1: 8 });
    const mm = requeridaMmDoMemorial(comps as never);
    expect(mm.ts).toBe(tReq(comps, /^Porta/));
    expect(mm.casco).toBe(tReq(comps, /^Costado/));
    expect(mm.ti).toBe(tReq(comps, /^Fundo Torisf/));
  });

  it('vaso e caldeira seguem como antes', () => {
    const vaso = [
      { nome: 'Casco Cilíndrico', tReqMm: 6 },
      { nome: 'Tampo Superior', tReqMm: 5 },
      { nome: 'Tampo Inferior', tReqMm: 4 },
    ];
    expect(requeridaMmDoMemorial(vaso)).toEqual({ ts: 5, casco: 6, ti: 4 });
    const vasoGenerico = [
      { nome: 'Casco', tReqMm: 6 },
      { nome: 'Tampo Elíptico 2:1', tReqMm: 5 },
      { nome: 'Tampo Torisférico', tReqMm: 3 },
    ];
    expect(requeridaMmDoMemorial(vasoGenerico)).toEqual({ ts: 5, casco: 6, ti: 3 });
    const caldeira = [
      { nome: 'Costado (PG-27.2.2)', tReqMm: 9 },
      { nome: 'Tubo (PG-27.2.1)', tReqMm: 2 },
      { nome: 'Espelho Diant./Tras. (PG-46.1)', tReqMm: 12 },
    ];
    expect(requeridaMmDoMemorial(caldeira)).toEqual({ ts: 12, casco: 9, ti: 12 });
  });
});

describe('ficha — Esp. Mín. Casco / Tampo', () => {
  it('memorial da autoclave vertical: casco = costado, tampo = tampo plano', () => {
    const comps = linhas('vertical', { tipo_fundo: 'torisferico' });
    const e = espessurasDosComponentes(comps);
    expect(Number(e.ecasco)).toBe(tReq(comps, /^Costado/));
    expect(Number(e.etampo)).toBe(tReq(comps, /^Tampo Plano/));
  });

  it('autoclave salva ANTES da correção (sem etampo, ecasco = tampo) é corrigida na leitura', () => {
    const comps = linhas('vertical', { tipo_fundo: 'torisferico' });
    const legado = { pmta: '1', pth: '1.3', memorialHTML: '', ecasco: String(tReq(comps, /^Tampo Plano/)), componentes: comps };
    const e = espessurasMinimasDaFicha(legado);
    expect(Number(e.ecasco)).toBe(tReq(comps, /^Costado/));
    expect(Number(e.etampo)).toBe(tReq(comps, /^Tampo Plano/));
  });

  it('vaso/caldeira com etampo gravado: vale o gravado', () => {
    const calc = { ecasco: '4.75', etampo: '3.2', componentes: [{ nome: 'Casco', tReqMm: 99 }] };
    expect(espessurasMinimasDaFicha(calc)).toEqual({ ecasco: '4.75', etampo: '3.2' });
  });
});
