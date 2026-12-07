/**
 * 07/12/2026 · croqui 3D: a perspectiva de CONTROLE é fiel ao modelo do croqui
 * 2D, a conferência de silhueta separa igual de diferente, e o custo segue a
 * regra nº 1 (Edge reserva no banco antes de chamar a OpenAI).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { camera, gerarPerspectivaControle, gerarVistaControle } from '../modelador/croqui3dControle';
import { dimensoesDeProjeto, perspectivaDoModelo } from '../modelador/pranchaCroqui';
import { mascaraNormalizada, semelhancaSilhuetas } from './croqui3dIa';
import type { ModeloVaso } from '../modelador/tiposModelador';

const bocal = (id: string, local: 'casco' | 'tampo1' | 'tampo2', pos: number | '', ang: number) => ({
  id, doMemorial: false, servico: '', dn: '', diametro: 60 as number | '', espessura: '' as const, flange: '',
  local, posicaoAxial: pos, angulo: ang, projecao: 150 as number | '',
});

function vaso(over: Partial<ModeloVaso> = {}): ModeloVaso {
  return {
    tag: 'T', orientacao: 'vertical', diametroInterno: 420, comprimentoCilindro: 1225, espessuraCasco: 8, virolas: 2,
    tampo1: { tipo: 'eliptico', espessura: 8 }, tampo2: { tipo: 'eliptico', espessura: 8 },
    bocais: [], suporte: { tipo: 'saia', altura: 200, quantidade: '' }, densidadeAco: 7850, pesoOperacao: '', material: '',
    ...over,
  };
}

const viewBox = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1].split(' ').map(Number);

describe('perspectiva de controle', () => {
  it('sem medidas mínimas não desenha nada (nunca um vaso genérico)', () => {
    expect(gerarPerspectivaControle(vaso({ diametroInterno: '' }))).toBeNull();
    expect(gerarPerspectivaControle(vaso({ comprimentoCilindro: '' }))).toBeNull();
    expect(perspectivaDoModelo(null)).toBeNull();
    expect(perspectivaDoModelo({ qualquer: 1 })).toBeNull();
  });

  it('é determinística: o mesmo modelo dá o mesmo SVG (o hash de aprovação depende disso)', () => {
    const m = vaso({ bocais: [bocal('N1', 'casco', 300, 90)] });
    expect(gerarPerspectivaControle(m)!.svg).toBe(gerarPerspectivaControle(m)!.svg);
  });

  it('a proporção acompanha a geometria: vaso mais alto → desenho mais alto', () => {
    const baixo = gerarPerspectivaControle(vaso({ comprimentoCilindro: 600 }))!;
    const alto = gerarPerspectivaControle(vaso({ comprimentoCilindro: 2400 }))!;
    expect(alto.proporcao).toBeLessThan(baixo.proporcao);
    const horiz = gerarPerspectivaControle(vaso({ orientacao: 'horizontal', comprimentoCilindro: 2400 }))!;
    expect(horiz.proporcao).toBeGreaterThan(1);
  });

  it('cada bocal vira tubo + flange; bocal a 90° (direita) aumenta a largura do desenho', () => {
    const sem = gerarPerspectivaControle(vaso())!;
    const com = gerarPerspectivaControle(vaso({ bocais: [bocal('N1', 'casco', 600, 90)] }))!;
    expect(viewBox(com.svg)[2]).toBeGreaterThan(viewBox(sem.svg)[2]);
    // 90° fica à DIREITA do vaso: a borda direita cresce mais que a esquerda.
    const [x0s, , ws] = viewBox(sem.svg);
    const [x0c, , wc] = viewBox(com.svg);
    expect(x0c + wc - (x0s + ws)).toBeGreaterThan(Math.abs(x0c - x0s));
  });

  it('bocal no tampo superior aumenta a altura para CIMA', () => {
    const sem = gerarPerspectivaControle(vaso())!;
    const com = gerarPerspectivaControle(vaso({ bocais: [bocal('N2', 'tampo1', '', 0)] }))!;
    expect(viewBox(com.svg)[1]).toBeLessThan(viewBox(sem.svg)[1]);
  });

  it('elevação traz as cotas reais do casco e do Ø externo; topo não tem cota', () => {
    const elev = gerarVistaControle(vaso(), 'elevacao')!.svg;
    expect(elev).toContain('CASCO 1.225 mm');
    expect(elev).toContain('Ø EXTERNO 436 mm');
    const h = gerarVistaControle(vaso({ orientacao: 'horizontal', comprimentoCilindro: 3500 }), 'elevacao')!.svg;
    expect(h).toContain('CASCO 3.500 mm');
    expect(gerarVistaControle(vaso(), 'topo')!.svg).not.toContain('CASCO');
  });

  it('a câmera vê a frente (0°) e a direita (90°)', () => {
    const c = camera();
    expect(c.frente[2]).toBeGreaterThan(0);
    expect(c.frente[0]).toBeGreaterThan(0);
    expect(c.frente[1]).toBeGreaterThan(0);
  });

  it('dimensões de projeto saem do modelo, com Ø externo = Ø interno + 2e', () => {
    const d = Object.fromEntries(dimensoesDeProjeto(vaso()));
    expect(d['Ø INTERNO']).toBe('420 mm');
    expect(d['Ø EXTERNO']).toBe('436 mm');
    expect(d['COMPRIMENTO DO CASCO']).toBe('1.225 mm');
    expect(d['TAMPO SUPERIOR']).toBe('Elíptico 2:1, e = 8 mm');
    expect(d['SUPORTE']).toBe('Saia');
  });
});

describe('conferência da silhueta', () => {
  /** Imagem RGBA sintética: retângulo escuro em fundo branco. */
  function img(w: number, h: number, ret: [number, number, number, number]) {
    const px = new Uint8ClampedArray(w * h * 4).fill(255);
    const [x0, y0, x1, y1] = ret;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.set([60, 60, 60, 255], (y * w + x) * 4);
    return mascaraNormalizada(px, w, h)!;
  }

  it('mesma forma em outra escala/posição = ~100%', () => {
    const a = img(100, 200, [30, 20, 70, 180]);
    const b = img(300, 600, [100, 50, 220, 530]);
    expect(semelhancaSilhuetas(a, b)).toBeGreaterThan(0.95);
  });

  it('forma esticada perde nota pela proporção', () => {
    const a = img(100, 200, [30, 20, 70, 180]);
    const b = img(200, 200, [20, 20, 180, 180]);
    expect(semelhancaSilhuetas(a, b)).toBeLessThan(0.5);
  });

  it('imagem em branco não tem silhueta', () => {
    expect(mascaraNormalizada(new Uint8ClampedArray(10 * 10 * 4).fill(255), 10, 10)).toBeNull();
  });
});

describe('custo: a Edge reserva no banco ANTES de chamar a OpenAI', () => {
  const edge = readFileSync('supabase/functions/croqui3d_gerar/index.ts', 'utf8');
  const sql = readFileSync('supabase/croqui3d_ia.sql', 'utf8');

  it('ordem: cache → reserva → OpenAI; erro do provedor estorna', () => {
    const iCache = edge.indexOf(".from('croqui3d_geracoes')");
    const iReserva = edge.indexOf("rpc('reservar_geracao_croqui3d')");
    const iOpenAi = edge.indexOf('https://api.openai.com/v1/images/edits');
    expect(iCache).toBeGreaterThan(0);
    expect(iReserva).toBeGreaterThan(iCache);
    expect(iOpenAi).toBeGreaterThan(iReserva);
    expect(edge).toContain("rpc('estornar_geracao_croqui3d')");
    expect(edge).toContain("form.append('n', '1')");
    expect(edge).toContain('AbortSignal.timeout(');
  });

  it('a chave é segredo do servidor e nunca aparece no front', () => {
    expect(edge).toContain("Deno.env.get('OPENAI_API_KEY')");
    const front = readFileSync('src/features/croqui3d/croqui3dIa.ts', 'utf8');
    expect(front).not.toMatch(/OPENAI|api\.openai\.com/);
    expect(front).toContain("chamarPago('croqui3d_ia'");
  });

  it('limite por USUÁRIO, 3 por padrão, trial não gera', () => {
    expect(sql).toContain('primary key (user_id, dia)');
    expect(sql).toContain(`'{"limite": 3}'`);
    expect(sql).toMatch(/assinatura_status_org\(\) in \('ativa','graca','cancelada_no_prazo'\)/);
    expect(sql).not.toMatch(/in \([^)]*'trial'/);
  });
});
