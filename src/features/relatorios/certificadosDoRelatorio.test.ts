import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
}
vi.mock('../../services/supabase', () => ({
  supabase: { from: () => ({ upsert: async () => ({ error: null }) }), storage: {} },
  escopoStorageAtual: async () => null,
  idUsuarioAtual: async () => null,
  TABELA_STORAGE: 'app_storage',
}));

import type { DadosCalibracao } from '../calibracoes/tipos';
import { snapshotCalibracoesDosDocs } from '../calibracoes/calibracaoService';
import { certificadosDesatualizados, idsAtuais, idsNoDocumento, itensCalibracaoDaTag, sugestaoAtualizada, trocarCertificados } from './certificadosDoRelatorio';
import { duplicarRelatorio } from './duplicarRelatorio';
import { carregarRelatorio, salvarRelatorio, zerarCacheLegado } from './historicoRelatorios';
import type { RelatorioSalvo } from './tipos';

const TAG = 'VASO P-2000 VERTICAL';
const cal = (id: number, componenteId: string, dataCalibracao: string, x: object = {}) =>
  ({ id: `cal-${id}`, tag: TAG, tipo: 'psv', nome: `V${componenteId}`, componenteId, dataCalibracao, numeroCertificado: `CERT-${id}`, origem: 'interna', status: 'emitido', criadoEm: dataCalibracao, ...x }) as unknown as DadosCalibracao;
const folha = (id: number) => `CERTIIFCADO-CAL-PSV.html?calibId=cal-${id}`;

// O caso medido em produção: 1 manômetro + 6 válvulas em 17/12; válvulas recalibradas depois.
const ANTIGAS = [cal(10, 'man', '17/12/2026', { tipo: 'manometro' }), ...[1, 2, 3, 4, 5, 6].map((n) => cal(10 + n, `c${n}`, '17/12/2026'))];
const NOVAS = [
  cal(21, 'c1', '18/12/2026'), cal(22, 'c1', '18/12/2026'), cal(23, 'c1', '18/12/2026', { substitui: 'cal-21' }),
  ...[2, 3, 4, 5, 6, 7, 8].map((n) => cal(30 + n, `c${n}`, '18/12/2026')),
];
const TODAS = [...ANTIGAS, ...NOVAS];
const DOCS = ['CAPA.html', 'CONCLUSAO.html', folha(16), folha(15), folha(14)];

beforeEach(() => {
  localStorage.clear();
  zerarCacheLegado();
});

describe('qual certificado é o atual', () => {
  it('um por instrumento: o mais novo; o revisado nunca', () => {
    expect([...idsAtuais(TODAS)].sort()).toEqual(['cal-10', 'cal-23', 'cal-32', 'cal-33', 'cal-34', 'cal-35', 'cal-36', 'cal-37', 'cal-38']);
  });
  it('rascunho não torna o emitido antigo', () => {
    expect(idsAtuais([cal(1, 'a', '17/12/2026'), cal(2, 'a', '28/12/2026', { status: 'rascunho' })])).toEqual(new Set(['cal-1']));
  });
  it('vale a data da calibração, não a ordem de cadastro', () => {
    expect(idsAtuais([cal(1, 'a', '20/12/2026'), cal(2, 'a', '01/03/2025')])).toEqual(new Set(['cal-1']));
  });
});

describe('rascunho duplicado com certificados antigos', () => {
  it('acusa os três e sugere o atual do MESMO instrumento', () => {
    expect(certificadosDesatualizados(DOCS, TODAS)).toHaveLength(3);
    expect(sugestaoAtualizada(idsNoDocumento(DOCS), TODAS)).toEqual(['cal-36', 'cal-35', 'cal-34']);
  });
  it('troca só as folhas de calibração, no mesmo lugar; o resto não se mexe', () => {
    const docs = trocarCertificados(['CAPA.html', folha(16), 'ANEXO.html'], ['cal-36', 'cal-10'], TODAS);
    expect(docs).toEqual(['CAPA.html', folha(36), 'CERTIFICADO-CAL-MANOMETRO.html?calibId=cal-10', 'ANEXO.html']);
    expect(certificadosDesatualizados(docs, TODAS)).toEqual([]);
    expect(trocarCertificados(['CAPA.html'], ['cal-10'], TODAS)).toHaveLength(2);
    expect(trocarCertificados(DOCS, [], TODAS)).toEqual(['CAPA.html', 'CONCLUSAO.html']);
  });
  it('certificado que saiu da lista continua no documento; id desconhecido não entra', () => {
    expect(trocarCertificados(DOCS, ['cal-16', 'cal-999'], [])).toEqual(['CAPA.html', 'CONCLUSAO.html', folha(16)]);
  });
});

describe('criar relatório', () => {
  it('oferece TODOS os certificados (eram só 3), atuais primeiro, manômetro incluído', () => {
    localStorage.setItem(`nr13_calibracoes_${TAG}`, JSON.stringify(TODAS));
    const itens = itensCalibracaoDaTag(TAG);
    expect(itens).toHaveLength(TODAS.length);
    expect(itens.slice(0, 9).every((i) => i.atual)).toBe(true);
    expect(itens.slice(9).some((i) => i.atual)).toBe(false);
    expect(itens.find((i) => i.id === 'cal-10')?.atual).toBe(true);
  });
  it('sem a chave por id no aparelho, o dado do certificado vem da lista', () => {
    expect(snapshotCalibracoesDosDocs([folha(16)])).toEqual({});
    expect(snapshotCalibracoesDosDocs([folha(16)], TODAS)).toMatchObject({ 'cal-16': { numeroCertificado: 'CERT-16' } });
  });
});

describe('duplicar', () => {
  const original = () =>
    ({ id: 'REL-1', tagVaso: TAG, nome: 'x', tipo: 'Inspeção Periódica', data: '17/12/2026', documentos: DOCS, status: 'Aprovado', meta: { codigo: 'REL-1', tipoInspecao: 'Inspeção Periódica', documentos: DOCS } }) as unknown as RelatorioSalvo;
  it('com a escolha feita, a cópia sai com os novos e o original fica igual', async () => {
    localStorage.setItem(`nr13_calibracoes_${TAG}`, JSON.stringify(TODAS));
    await salvarRelatorio(original());
    const antes = JSON.stringify(carregarRelatorio('REL-1', TAG));
    const { relatorio } = await duplicarRelatorio('REL-1', TAG, 1798455533055, ['cal-36', 'cal-35', 'cal-34']);
    expect(relatorio!.documentos).toEqual(['CAPA.html', 'CONCLUSAO.html', folha(36), folha(35), folha(34)]);
    expect(relatorio!.meta.documentos).toEqual(relatorio!.documentos);
    expect(JSON.stringify(carregarRelatorio('REL-1', TAG))).toBe(antes);
  });
  it('sem escolha, valem os do original (comportamento de antes)', async () => {
    await salvarRelatorio(original());
    expect((await duplicarRelatorio('REL-1', TAG, 1798455533055)).relatorio!.documentos).toEqual(DOCS);
  });
});

describe('a regra é uma só', () => {
  it('nenhuma tela volta a cortar a lista em 3', () => {
    for (const f of ['ModalCriarRelatorio', 'ModalNovaInspecao']) {
      const s = readFileSync(`src/features/relatorios/${f}.tsx`, 'utf8');
      expect(s).toContain('itensCalibracaoDaTag(tag)');
      expect(s).not.toContain('slice(0, 3)');
    }
  });
  it('trocar certificados é recusado em documento somente leitura', () => {
    const s = readFileSync('src/pages/Relatorios.tsx', 'utf8');
    const i = s.indexOf('async function aplicarCertificados(');
    expect(s.slice(i, i + 200)).toContain('somenteLeitura) return;');
  });
});
