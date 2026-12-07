import { describe, expect, it } from 'vitest';
import {
  metrologiaManometro,
  numeroBr,
  retaMinimosQuadrados,
  textoCurva,
} from '../metrologiaManometro';

const p = (vc: string, vi: string, erro?: string) => ({ vc, vi, erro });

describe('metrologiaManometro · calculado dos pontos digitados, nunca inventado', () => {
  it('lê número em pt-BR e recusa marcador', () => {
    expect(numeroBr('1.234,5')).toBe(1234.5);
    expect(numeroBr('0,05')).toBe(0.05);
    expect(numeroBr('12.5')).toBe(12.5);
    expect(numeroBr('----')).toBeNull();
    expect(numeroBr('')).toBeNull();
    expect(numeroBr(undefined)).toBeNull();
  });

  it('reta dos mínimos quadrados exata em dados colineares', () => {
    const r = retaMinimosQuadrados([0, 1, 2, 3].map((x) => ({ x, y: 2 * x + 1 })))!;
    expect(r.m).toBeCloseTo(2, 10);
    expect(r.b).toBeCloseTo(1, 10);
    expect(retaMinimosQuadrados([{ x: 1, y: 1 }, { x: 1, y: 2 }])).toBeNull();
  });

  it('histerese, erro fiducial e amplitude', () => {
    const c = [p('0,00', '0,05', '0,05'), p('8,00', '8,05', '0,05'), p('16,00', '16,05', '0,05')];
    const d = [p('16,00', '16,10', '0,10'), p('8,00', '8,20', '0,20'), p('0,00', '0,10', '0,10')];
    const m = metrologiaManometro(c, d)!;
    expect(m.amplitude).toBe(16);
    // maior |desc − cresc| no mesmo ponto = 0,15 (em 8,00) → 0,9375%
    expect(m.histerese!).toBeCloseTo((0.15 / 16) * 100, 10);
    // maior |erro| = 0,20 → 1,25%
    expect(m.erroFiducial).toBeCloseTo(1.25, 10);
  });

  it('sem pares no mesmo ponto: histerese não avaliada (null), resto calculado', () => {
    const m = metrologiaManometro([p('0', '0,1'), p('10', '10,1')], [p('5', '5,2')])!;
    expect(m.histerese).toBeNull();
    expect(m.erroFiducial).toBeCloseTo(2, 10);
  });

  it('pontos vazios ou insuficientes → null (o certificado não desenha o bloco)', () => {
    expect(metrologiaManometro([p('----', '----')], [])).toBeNull();
    expect(metrologiaManometro([p('5', '5,1')], [])).toBeNull();
    expect(metrologiaManometro(undefined, undefined)).toBeNull();
    // amplitude zero
    expect(metrologiaManometro([p('5', '5,1'), p('5', '5,2')], [])).toBeNull();
  });

  it('o erro digitado vence o calculado (é o que a tabela imprime)', () => {
    const m = metrologiaManometro([p('0', '0,1', '0,3'), p('10', '10,1', '0,1')], [])!;
    expect(m.crescente[0].erro).toBe(0.3);
  });

  it('texto da curva usa o sinal de menos tipográfico', () => {
    expect(textoCurva({ m: 1.02427, b: -1.05997 })).toBe('Y = 1,02427·X − 1,05997');
    expect(textoCurva({ m: 1, b: 0.5 })).toBe('Y = 1,00000·X + 0,50000');
  });
});
