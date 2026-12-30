// 30/12/2026 · a janela do certificado abria ATRÁS da barra do topo (título e × escondidos), rolava em
// dobro, e com zoom a folha esticava só na vertical.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TELA = readFileSync('src/pages/Calibracoes.tsx', 'utf8');
const CSS = readFileSync('src/pages/calibracoes.css', 'utf8');
const regra = (css: string, seletor: string) => {
  const i = css.indexOf(`\n${seletor} {`);
  expect(i, seletor).toBeGreaterThan(-1);
  return css.slice(i, css.indexOf('}', i));
};

describe('janela do certificado', () => {
  it('é montada no <body>, fora da pilha da página, e abaixo do aviso global', () => {
    const i = TELA.indexOf('function CaixaCalibracao(');
    const caixa = TELA.slice(i, TELA.indexOf('\n}\n', i));
    expect(caixa).toContain('createPortal(');
    expect(caixa).toContain('document.body');
    const z = Number(/z-index:\s*(\d+)/.exec(regra(CSS, '.calv-fundo'))?.[1]);
    const aviso = Number(/z-index:\s*(\d+)/.exec(readFileSync('src/components/modal-aviso.css', 'utf8'))?.[1]);
    expect(z).toBeGreaterThan(1000);
    expect(z).toBeLessThan(aviso);
  });
  it('corrigir fecha o certificado: a revisão não pode abrir atrás dele', () => {
    expect(TELA).toMatch(/setVendo\(false\);\s*abrirRevisao\(calAtual\);/);
  });
  it('só o documento rola: o visualizador não tem altura fixa aqui dentro', () => {
    expect(CSS).toContain('.calv .vpdf-corpo, .calv .vpdf-iframe { flex: 1 1 0; height: auto; min-height: 0; }');
  });
  it('zoom preserva a proporção da folha', () => {
    const folha = regra(readFileSync('src/pages/relatorios.css', 'utf8'), '.vpdf-folha').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(folha).not.toContain('max-width');
  });
});
