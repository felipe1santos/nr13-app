// O card "Tudo pronto!" recolhe para uma aba — e só ele: com passo pendente a opção não existe.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const dados: Record<string, unknown> = {};
vi.mock('../services/storage', () => ({ ler: (k: string) => dados[k] ?? null }));
vi.mock('../services/buscaIndex', () => ({ listarPagina: async () => null }));
vi.mock('../services/buscaRelatorios', () => ({ contarRelatorios: async () => null }));
import GuiaComecePorAqui from './GuiaComecePorAqui';

function memoria(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
}
const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(GuiaComecePorAqui, { nEquip: 1 })));

beforeEach(() => {
  vi.stubGlobal('localStorage', memoria());
  vi.stubGlobal('sessionStorage', memoria());
  sessionStorage.setItem('nr13_guia_servidor', JSON.stringify({ inspecao: true, relatorio: true }));
  Object.assign(dados, { nr13_minha_empresa: { razao: 'X' }, nr13_lista_phs: [1], nr13_clientes: [1], nr13_agenda_notas: [1] });
});

describe('recolher o "Tudo pronto!"', () => {
  it('concluído: abre inteiro, com a opção de recolher', () => {
    expect(html()).toContain('Tudo pronto!');
    expect(html()).toMatch(/class="g-aba"[^>]*aria-expanded="true"/);
  });
  it('recolhido: some o conteúdo e fica a aba para subir de volta', () => {
    localStorage.setItem('nr13_guia_pronto_min', '1');
    expect(html()).toMatch(/class="guia pronto min"/);
    expect(html()).toMatch(/aria-expanded="false"/);
    expect(html()).toMatch(/id="guia-pronto" hidden=""/);
  });
  it('com um passo pendente a opção não existe, nem se já tinha sido recolhido', () => {
    localStorage.setItem('nr13_guia_pronto_min', '1');
    dados.nr13_agenda_notas = [];
    expect(html()).not.toContain('g-aba');
    expect(html()).toContain('configure seu sistema');
  });
  it('ENTENDI continua dispensando de vez', () => {
    localStorage.setItem('nr13_guia_fechado', '1');
    expect(html()).toBe('');
  });
});
