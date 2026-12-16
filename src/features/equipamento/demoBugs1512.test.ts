// 15/12/2026 · defeitos achados ao montar a conta de demonstração.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dataDaMedicao } from './VidaRemanescente';

describe('vida remanescente usa a data do ENSAIO', () => {
  it('converte a data ISO do formulário de ultrassom', () => {
    expect(dataDaMedicao('2021-08-17', '15/12/2026')).toBe('17/08/2021');
  });
  it('sem data de ensaio, recua para a criação do container', () => {
    expect(dataDaMedicao(undefined, '15/12/2026')).toBe('15/12/2026');
    expect(dataDaMedicao('', '15/12/2026')).toBe('15/12/2026');
  });
});

describe('pressões adotadas não perdem precisão na ida e volta', () => {
  it('o canônico em MPa é gravado com 8 casas', () => {
    const src = readFileSync('src/features/equipamento/PressoesDocumentacao.tsx', 'utf8');
    expect(src).toContain('(n / mult).toFixed(8)');
    // 8,0 kgf/cm² → MPa → kgf/cm² volta 8 (com 4 casas voltava 7.9997)
    const mult = 10.19716;
    const mpa = Number((8 / mult).toFixed(8));
    expect(Number((mpa * mult).toFixed(4))).toBe(8);
  });
});

describe('relatório nasce com a data da inspeção escolhida', () => {
  it('execucaoInspecao vem do resumo do container', () => {
    const src = readFileSync('src/pages/Relatorios.tsx', 'utf8');
    expect(src).toContain('novaMeta.execucaoInspecao = dataCampo');
  });
});
