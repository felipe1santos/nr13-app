// 30/12/2026 · as janelas abertas dentro da página ficavam ATRÁS da barra do topo (título e × cobertos):
// a animação de entrada da página cria uma camada própria, abaixo da .topbar.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync('src/app/layout.css', 'utf8');
const LAYOUT = readFileSync('src/app/Layout.tsx', 'utf8');
const z = (css: string, inicio: string) => {
  const i = css.indexOf(inicio);
  expect(i, inicio).toBeGreaterThan(-1);
  return Number(/z-index:\s*(\d+)/.exec(css.slice(i, css.indexOf('}', i)))?.[1]);
};

describe('janela aberta passa na frente da barra do topo', () => {
  it('a camada da página sobe acima da barra e continua abaixo do aviso global', () => {
    const pagina = z(CSS, '.main-content > .route-wrapper:has(.fj-modal-overlay, [aria-modal="true"])');
    expect(pagina).toBeGreaterThan(z(CSS, '.topbar {\n  grid-column'.replace('\n', CSS.includes('\r\n') ? '\r\n' : '\n')));
    expect(pagina).toBeLessThan(z(readFileSync('src/components/modal-aviso.css', 'utf8'), 'position: fixed'));
  });
  it('a regra casa com a marcação do Layout', () => {
    expect(LAYOUT).toContain('className="nr-anim-in route-wrapper"');
  });
});
