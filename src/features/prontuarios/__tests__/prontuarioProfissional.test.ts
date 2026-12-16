import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

import { previaProntuarioAtual, previaProntuarioConfigurada, CHAVE_PREVIA_PRONTUARIO } from '../previaProntuario';
import { secoesDoProntuario } from '../../relatorios/pdfVetorial/folhasProntuario';
import type { ModeloProntuario } from '../../relatorios/pdfVetorial/modeloProntuario';

/**
 * O prontuário no layout do relatório — e o croqui que só existe para vaso.
 *
 * O documento passou a ter capa, sumário com página real, o mesmo cabeçalho
 * (trocando só a linha que diz qual documento é), a mesma grade de espessuras
 * com realce e o memorial em álgebra. O que muda em relação ao relatório é a
 * ORDEM e o conteúdo — o desenho é o mesmo, porque os dois documentos saem da
 * mesma empresa para o mesmo equipamento.
 */

const modelo = (tipo: string): ModeloProntuario =>
  ({
    tipoEquipamento: tipo,
    croqui: { longitudinal: '<svg/>', transversal: '<svg/>', detalheTampo: null },
  }) as unknown as ModeloProntuario;

describe('o croqui 2D é do VASO — caldeira e autoclave ficam sem ele', () => {
  const folhas = readFileSync('src/features/relatorios/pdfVetorial/folhasProntuario.ts', 'utf8');
  const gerador = readFileSync('src/features/relatorios/pdfVetorial/gerarProntuario.ts', 'utf8');

  it('a folha de croqui só é emitida para vaso', () => {
    expect(gerador).toContain("const temCroqui = m.tipoEquipamento === 'vaso'");
    expect(gerador).toContain('if (temCroqui) folhaProntCroqui(doc, m)');
  });

  it('a numeração da última folha acompanha a existência do croqui', () => {
    // Sem croqui, o memorial é a seção 4; com croqui, a 5. Um documento que
    // pula de "3" para "5" faz o leitor procurar a folha que não existe.
    expect(gerador).toContain('folhaProntMemorial(doc, m, temCroqui ? 5 : 4)');
  });

  it('as seções acompanham o tipo do equipamento', () => {
    expect(secoesDoProntuario(modelo('vaso'))).toEqual([
      'Identificação do equipamento',
      'Dados técnicos e categorização',
      'Medição de espessura por ultrassom',
      'Croqui do equipamento e dimensões',
      'Memorial de cálculo',
    ]);
    for (const tipo of ['caldeira', 'autoclave']) {
      expect(secoesDoProntuario(modelo(tipo)), tipo).toEqual([
        'Identificação do equipamento',
        'Dados técnicos e categorização',
        'Medição de espessura por ultrassom',
        'Memorial de cálculo',
      ]);
    }
  });

  it('a folha de croqui existe só uma vez no arquivo de folhas', () => {
    expect((folhas.match(/export function folhaProntCroqui/g) ?? []).length).toBe(1);
  });
});

describe('modelo próprio: compacto, com UMA assinatura no fim', () => {
  const folhas = readFileSync('src/features/relatorios/pdfVetorial/folhasProntuario.ts', 'utf8');
  const gerador = readFileSync('src/features/relatorios/pdfVetorial/gerarProntuario.ts', 'utf8');
  const primitivas = readFileSync('src/features/relatorios/pdfVetorial/primitivas.ts', 'utf8');

  it('capa + quatro ou cinco folhas — sem sumário', () => {
    // 15/12/2026 · o dono pediu CAPA (o prontuário é entregue ao cliente).
    // Sumário segue de fora: cinco seções não pedem índice.
    expect(folhas).toContain('export function folhaProntCapa');
    expect(folhas).not.toContain('folhaProntSumario');
    expect(gerador).not.toContain('folhaProntSumario');
    const chamadas = (gerador.match(/folhaPront[A-Za-z]+\(doc, m/g) ?? []).length;
    expect(chamadas).toBe(6); // capa, identificação, dados, ultrassom, croqui, memorial
    expect(gerador.indexOf('folhaProntCapa(doc, m)')).toBeLessThan(gerador.indexOf('folhaProntIdentificacao(doc, m)'));
  });

  it('logo é a VIVA de Meus dados e foto/logo do cofre são resolvidas', () => {
    const modelo = readFileSync('src/features/relatorios/pdfVetorial/modeloProntuario.ts', 'utf8');
    expect(modelo).toContain('logo: txt(empresa.logo) ?? txt(dados.logo)');
    expect(modelo).toContain('fotoDeCapa(tag)');
    expect(gerador).toContain('modelo.empresa.logoRef');
    expect(gerador).toContain('modelo.fotoCapaRef');
  });

  it('a assinatura sai UMA vez, na última folha', () => {
    expect((folhas.match(/responsabilidadeTecnica\(doc, m\)/g) ?? []).length).toBe(1);
    const memorial = folhas.slice(folhas.indexOf('export function folhaProntMemorial'));
    expect(memorial).toContain('responsabilidadeTecnica(doc, m)');
  });

  it('as folhas de croqui e de dados derivadas viraram UMA', () => {
    // A folha de dados tinha meia dúzia de campos e custava uma página.
    expect(folhas).not.toContain('folhaProntFolhaDados');
    // O conteúdo dela entra pela folha do croqui, não por folha própria.
    expect(folhas).toContain('medidasDerivadas(doc, m.folhaDados)');
    const croqui = folhas.slice(
      folhas.indexOf('export function folhaProntCroqui'),
      folhas.indexOf('function medidasDerivadas'),
    );
    expect(croqui).toContain('medidasDerivadas(doc, m.folhaDados)');
  });

  it('o cabeçalho diz PRONTUÁRIO — e não relatório de inspeção', () => {
    expect(gerador).toContain("titulo: 'PRONTUÁRIO DO EQUIPAMENTO — NR-13 N°'");
    expect(primitivas).toContain("ctx.cabecalho.titulo ?? 'RELATÓRIO DE INSPEÇÃO DE SEGURANÇA NR-13 N°'");
  });

  it('a grade de espessuras usa o realce e os ângulos do relatório', () => {
    expect(folhas).toContain('extremosDaRegiao');
    // 21/10/2026 · a grade usa a MESMA regra da tabela 7.4 e do mapa, com a
    // requerida — vermelho só abaixo da mínima.
    expect(folhas).toContain('destaqueDaMedida(v, maior, menor, p.requeridaMm ?? p.requerida)');
  });

  it('o resumo traz as EQUAÇÕES, não a memória linha a linha', () => {
    // A memória completa — parâmetros, substituição, status — ocupava quatro
    // folhas e é do RELATÓRIO, que registra a inspeção em que ela foi feita.
    expect(folhas).toContain('EQUAÇÕES APLICADAS');
    expect(folhas).toContain('formulaDoLatex(c.formulaT');
    expect(folhas).toContain('formulaDoLatex(c.formulaP');
    expect(folhas).not.toContain('for (const linha of m.memorial)');
    // ...e o documento diz onde ela está.
    expect(folhas).toContain('A memória de cálculo completa');
  });

  it('a prancha põe a vista principal ao lado das auxiliares', () => {
    expect(folhas).toContain('desenharPranchaDeVistas');
    expect(folhas).toContain('faixaEm');
    expect(folhas).toContain('#girado');
  });
});

describe('a prévia da tela é o documento', () => {
  const pagina = readFileSync('src/pages/Prontuarios.tsx', 'utf8');

  it('sem chave, a prévia é vetorial', () => {
    localStorage.clear();
    expect(previaProntuarioConfigurada()).toBe('vetorial');
    expect(previaProntuarioAtual('')).toBe('vetorial');
  });

  it('o rollback é um passo, e só a palavra exata', () => {
    expect(previaProntuarioAtual('?previaPront=iframe')).toBe('iframe');
    localStorage.setItem(CHAVE_PREVIA_PRONTUARIO, JSON.stringify({ previa: 'iframe' }));
    expect(previaProntuarioConfigurada()).toBe('iframe');
    // A URL vence a chave — é como se volta para o documento novo numa sessão.
    expect(previaProntuarioAtual('?previaPront=vetorial')).toBe('vetorial');
    localStorage.setItem(CHAVE_PREVIA_PRONTUARIO, JSON.stringify({ previa: 'qualquer' }));
    expect(previaProntuarioConfigurada()).toBe('vetorial');
  });

  it('com prévia vetorial a tela não monta iframe nem palco', () => {
    expect(pagina).toContain("pular: previaPront === 'vetorial',");
    expect(pagina).toContain("previaPront === 'vetorial' ? (");
    expect(pagina).toContain('PreviaProntuarioVetorial');
  });

  it('imprimir sem emissão usa o MESMO gerador da emissão', () => {
    const trecho = pagina.slice(pagina.indexOf('async function prepararEImprimir'), pagina.indexOf('EMITIR: o prontuário vira ARQUIVO'));
    expect(trecho).toContain('gerarProntuarioVetorial(tag, { espessura, assinantes })');
    expect(trecho).toContain('abrirPdfEmAba');
  });
});
