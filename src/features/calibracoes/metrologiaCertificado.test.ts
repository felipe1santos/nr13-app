import { describe, expect, it } from 'vitest';
import { faixaDoInstrumento, fmtBr, metrologiaPontos, metrologiaPsv, numeroLido, parearSentidos, retaMinimosQuadrados, textoCurva } from './metrologiaCertificado';
import { marcasDoEixo } from '../relatorios/pdfVetorial/graficosCertificado';
import { aplicarComponente, formDoComponente, formDeRevisao } from './formCalibracao';

const p = (vc: string, vi: string, erro = '') => ({ vc, vi, erro });

describe('números do certificado', () => {
  it('lê pt-BR e recusa o que não é número', () => {
    expect(['1.234,5', '-0,76', '12.5', '0'].map(numeroLido)).toEqual([1234.5, -0.76, 12.5, 0]);
    expect(['', '----', '0.9bar', undefined, 'a'].map(numeroLido)).toEqual([null, null, null, null, null]);
  });
  it('faixa: as formas usadas pelos clientes; o ambíguo fica de fora', () => {
    expect(faixaDoInstrumento('-0,76 à 5,0 ', 'kgf/cm²')).toEqual({ min: -0.76, max: 5 });
    expect(faixaDoInstrumento('0 A 20')).toEqual({ min: 0, max: 20 });
    expect(faixaDoInstrumento('0 a 17 bar', 'bar')).toEqual({ min: 0, max: 17 });
    expect(faixaDoInstrumento('0 a 17 psi', 'bar')).toBeNull();
    for (const t of ['0/250', '10 bar', '-', '', undefined, '5 a 2']) expect(faixaDoInstrumento(t, 'bar')).toBeNull();
  });
  it('conferência à mão: maior erro, fiducial pela faixa, histerese e curva', () => {
    const c = [p('10', '10,9'), p('12', '12,7'), p('20', '20,5')];
    const d = [p('20', '20,7'), p('12', '12,9'), p('10', '10,8')];
    const m = metrologiaPontos(c, d, '0 a 40', 'bar')!;
    expect(m.maiorErro.erro).toBeCloseTo(-0.9, 10); // valor convencional − nominal, como a tabela
    expect(m.erroFiducial).toBeCloseTo((0.9 / 40) * 100, 10);
    expect(m.base.origem).toBe('faixa');
    expect(m.histerese!.valor).toBeCloseTo(0.2, 10);
    expect(m.histerese!.pct).toBeCloseTo(0.5, 10);
    const exata = retaMinimosQuadrados([0, 1, 2].map((x) => ({ x, y: 2 * x + 1 })))!;
    expect([exata.m, exata.b]).toEqual([2, 1]);
  });
  it('sem faixa, ou com faixa que não contém os pontos, usa a amplitude ensaiada e diz isso', () => {
    const c = [p('0', '0,1'), p('10', '10,2')];
    for (const ref of [undefined, '0 a 5']) {
      const m = metrologiaPontos(c, [], ref, 'bar')!;
      expect(m.base).toMatchObject({ origem: 'ensaio', amplitude: 10 });
      expect(m.histerese).toBeNull();
    }
  });
  it('o erro gravado vence; dado insuficiente não vira número', () => {
    expect(metrologiaPontos([p('0', '0,1', '0,3'), p('10', '10,1')], [])!.maiorErro.erro).toBe(0.3);
    expect(metrologiaPontos([p('1', '1'), p('1', '1')], [p('1', '1')])).toBeNull();
    expect(metrologiaPontos([p('5', '')], undefined)).toBeNull();
  });
  it('casa os sentidos pelo valor do ponto; na dúvida, não casa', () => {
    const r = parearSentidos([p('0', 'a'), p('5,0', 'b')], [p('5', 'c'), p('0,0', 'd')])!;
    expect(r.map((l) => [l.vc, l.crescente?.vi, l.decrescente?.vi])).toEqual([['0', 'a', 'd'], ['5,0', 'b', 'c']]);
    expect(parearSentidos([p('1', 'a')], [p('2', 'b')])).toBeNull();
    expect(parearSentidos([p('1', 'a'), p('1', 'b')], [p('1', 'c'), p('1', 'd')])).toBeNull();
    expect(parearSentidos([p('1', 'a')], [])).toHaveLength(1);
  });
  it('PSV e formatos', () => {
    const m = metrologiaPsv('10,2', '10', '9,3')!;
    expect(m.desvioAbertura).toBeCloseTo(2, 10);
    expect(m.diferencialFechamento).toBeCloseTo(7, 10);
    expect(metrologiaPsv('10', '0', '9')).toBeNull();
    expect(fmtBr(-0.0001)).toBe('0,00');
    expect(textoCurva({ m: 1.02427, b: -1.05997 })).toBe('Y = 1,0243·X − 1,0600');
  });
  it('eixo com marcas redondas que cobrem os dados', () => {
    expect(marcasDoEixo(0, 40)).toEqual([0, 10, 20, 30, 40]);
    const e = marcasDoEixo(-0.76, 5);
    expect(e[0]).toBeLessThanOrEqual(-0.76);
    expect(e[e.length - 1]).toBeGreaterThanOrEqual(5);
  });
});

describe('classe, divisão e resolução vêm do cadastro', () => {
  const comp = { id: 'c', nome: 'PI', tipo: 'manometro' as const, criadoEm: '', unidade: 'bar', classe: ' A1 ', valorDivisao: '0,2' };
  it('entram na calibração nova, e apagar no cadastro apaga no rascunho', () => {
    const f = formDoComponente(comp, 'T');
    expect(f).toMatchObject({ classe: 'A1', valorDivisao: '0,2' });
    expect('resolucao' in f).toBe(false);
    expect(aplicarComponente(f, { ...comp, classe: '' }).classe).toBeUndefined();
    expect(typeof formDeRevisao).toBe('function');
  });
});
