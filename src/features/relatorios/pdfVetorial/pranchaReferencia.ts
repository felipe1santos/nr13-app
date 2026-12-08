import type { jsPDF } from 'jspdf';
import { FAMILIA } from './carlito';
import { imagemEncaixada } from './primitivas';

/**
 * 07/12/2026 · a PRANCHA DO CROQUI no formato EXATO da referência do dono
 * (WhatsApp 2026-12-01 12.10.49): A4 DEITADA, moldura, tabela "DIMENSÕES DE
 * PROJETO — MEMÓRIA DE CÁLCULO" no alto, vista em perspectiva grande à
 * esquerda, elevação lateral cotada ao centro, vista de topo à direita, nota
 * "Imagens ilustrativas…", bloco de assinatura do profissional habilitado, e
 * na coluna da direita: REV/DATA, título, DADOS DO EQUIPAMENTO, logo da
 * empresa e o quadro RESPONSÁVEL (PROJ./DES./VER./APRO.).
 *
 * Desenhada direto no jsPDF (não passa pelo fluxo do `Documento`): é uma
 * prancha de engenharia, com moldura própria e sem o cabeçalho das folhas em
 * pé. Logo, nome e assinatura são os do CADASTRO de quem emite.
 */

export interface ImagemPrancha {
  png: string;
  proporcao: number;
}

export interface FontePranchaReferencia {
  tag: string;
  cliente: string | null;
  revisao: { rev: string; data: string; descricao: string };
  dimensoes: [string, string | null][];
  dados: [string, string | null][];
  empresa: { razao: string; logo: string | null };
  responsavel: { nome: string; funcao: string; registro: string; rubrica: string | null; iniciais: string } | null;
  imagens: { perspectiva?: ImagemPrancha; elevacao?: ImagemPrancha; topo?: ImagemPrancha };
  folha?: string;
}

const W = 297;
const H = 210;
const M = 6; // margem da moldura
const AZUL = '#1F3A93';
const TINTA = '#111111';
const FIO = '#222222';
const VERMELHO = '#C0392B';
const COL_X = 222; // início da coluna da direita
const COL_W = W - M - COL_X;

/** Versalete: primeira letra de cada palavra maior, resto em maiúsculas menores. */
function versalete(pdf: jsPDF, texto: string, x: number, y: number, tam: number, alinhar: 'left' | 'center' = 'left'): void {
  pdf.setFont('times', 'bold');
  const pedacos: { t: string; s: number }[] = [];
  for (const [i, palavra] of texto.split(' ').entries()) {
    if (i > 0) pedacos.push({ t: ' ', s: tam * 0.8 });
    if (!palavra) continue;
    // Preposição/conjunção fica toda em versalete pequeno, como na referência.
    if (/^(de|da|do|das|dos|e|em|a|o)$/i.test(palavra)) {
      pedacos.push({ t: palavra.toUpperCase(), s: tam * 0.8 });
      continue;
    }
    pedacos.push({ t: palavra[0].toUpperCase(), s: tam });
    if (palavra.length > 1) pedacos.push({ t: palavra.slice(1).toUpperCase(), s: tam * 0.8 });
  }
  const larg = pedacos.reduce((s, p) => {
    pdf.setFontSize(p.s);
    return s + pdf.getTextWidth(p.t);
  }, 0);
  let cx = alinhar === 'center' ? x - larg / 2 : x;
  for (const p of pedacos) {
    pdf.setFontSize(p.s);
    pdf.text(p.t, cx, y);
    cx += pdf.getTextWidth(p.t);
  }
}

/** Texto que encolhe até caber na largura. */
function caber(pdf: jsPDF, texto: string, x: number, y: number, larg: number, tam: number, opts: { align?: 'left' | 'right' | 'center' } = {}): void {
  let t = tam;
  pdf.setFontSize(t);
  const minimo = Math.max(5, tam * 0.6);
  while (t > minimo && pdf.getTextWidth(texto) > larg) pdf.setFontSize((t -= 0.25));
  // Ainda não coube no tamanho mínimo legível: corta com reticências (nunca vaza da célula).
  let saida = texto;
  if (pdf.getTextWidth(saida) > larg) {
    while (saida.length > 1 && pdf.getTextWidth(saida + '…') > larg) saida = saida.slice(0, -1);
    saida = saida.trimEnd() + '…';
  }
  pdf.text(saida, x, y, { align: opts.align ?? 'left' });
}

const ou = (v: string | null | undefined) => (v && String(v).trim() ? String(v) : '—');

export function desenharPranchaReferencia(pdf: jsPDF, f: FontePranchaReferencia): void {
  pdf.setTextColor(TINTA);
  pdf.setDrawColor(FIO);

  // ── Moldura ──
  pdf.setLineWidth(0.6);
  pdf.rect(M, M, W - 2 * M, H - 2 * M);
  pdf.setLineWidth(0.25);
  pdf.line(COL_X, M, COL_X, H - M);

  // ── Coluna da direita ──
  let y = M;
  // REV | DATA | DESCRIÇÃO
  const cRev = [12, 20, COL_W - 32];
  const alt = 6;
  pdf.setLineWidth(0.2);
  let x = COL_X;
  for (const w of cRev) {
    pdf.rect(x, y, w, alt);
    pdf.rect(x, y + alt, w, alt);
    x += w;
  }
  versalete(pdf, 'Rev.', COL_X + cRev[0] / 2, y + 4.2, 7.5, 'center');
  versalete(pdf, 'Data', COL_X + cRev[0] + cRev[1] / 2, y + 4.2, 7.5, 'center');
  versalete(pdf, 'Descrição', COL_X + cRev[0] + cRev[1] + cRev[2] / 2, y + 4.2, 7.5, 'center');
  pdf.setFont('times', 'bold');
  pdf.setTextColor(AZUL);
  pdf.setFontSize(7);
  pdf.text(f.revisao.rev, COL_X + cRev[0] / 2, y + alt + 4.2, { align: 'center' });
  pdf.text(f.revisao.data, COL_X + cRev[0] + cRev[1] / 2, y + alt + 4.2, { align: 'center' });
  caber(pdf, f.revisao.descricao, COL_X + cRev[0] + cRev[1] + cRev[2] / 2, y + alt + 4.2, cRev[2] - 2, 7, { align: 'center' });
  pdf.setTextColor(TINTA);
  y += 2 * alt + 3;

  // Título
  pdf.rect(COL_X, y, COL_W, 22);
  versalete(pdf, 'Croqui do Equipamento', COL_X + COL_W / 2, y + 7, 10, 'center');
  pdf.setFont('times', 'normal');
  pdf.setFontSize(8.5);
  caber(pdf, `TAG: ${f.tag}`, COL_X + COL_W / 2, y + 13, COL_W - 4, 8.5, { align: 'center' });
  if (f.cliente) caber(pdf, f.cliente, COL_X + COL_W / 2, y + 18, COL_W - 4, 7.5, { align: 'center' });
  y += 22 + 3;

  // DADOS DO EQUIPAMENTO
  const altLinha = 5.6;
  const larRot = COL_W * 0.55;
  pdf.rect(COL_X, y, COL_W, 6.5);
  versalete(pdf, 'Dados do Equipamento', COL_X + COL_W / 2, y + 4.6, 8.5, 'center');
  y += 6.5;
  for (const [rot, val] of f.dados) {
    pdf.rect(COL_X, y, larRot, altLinha);
    pdf.rect(COL_X + larRot, y, COL_W - larRot, altLinha);
    versalete(pdf, rot, COL_X + 1.2, y + 3.9, 6.4);
    pdf.setFont('times', 'normal');
    pdf.setTextColor(AZUL);
    caber(pdf, ou(val), COL_X + COL_W - 1.2, y + 3.9, COL_W - larRot - 2, 7, { align: 'right' });
    pdf.setTextColor(TINTA);
    y += altLinha;
  }
  y += 3;

  // Logo da empresa
  const yResp = H - M - 5 * 5.4;
  const altLogo = Math.max(10, yResp - 2 - y);
  pdf.rect(COL_X, y, COL_W, altLogo);
  if (f.empresa.logo) {
    imagemEncaixada(pdf, f.empresa.logo, { x: COL_X + 3, y: y + 2, largura: COL_W - 6, altura: altLogo - 4 });
  } else {
    pdf.setFont('times', 'bold');
    caber(pdf, f.empresa.razao, COL_X + COL_W / 2, y + altLogo / 2 + 1.5, COL_W - 4, 9, { align: 'center' });
  }

  // RESPONSÁVEL
  y = yResp;
  pdf.rect(COL_X, y, COL_W, 5.4);
  versalete(pdf, 'Responsável', COL_X + COL_W / 2, y + 3.9, 7.5, 'center');
  y += 5.4;
  const ini = f.responsavel?.iniciais ?? '';
  for (const r of ['Proj.', 'Des.', 'Ver.', 'Apro.']) {
    pdf.rect(COL_X, y, 16, 5.4);
    pdf.rect(COL_X + 16, y, COL_W - 16, 5.4);
    versalete(pdf, r, COL_X + 1.2, y + 3.9, 7);
    pdf.setFont('times', 'bold');
    pdf.setTextColor(AZUL);
    pdf.setFontSize(7.5);
    pdf.text(ini || '—', COL_X + 16 + (COL_W - 16) / 2, y + 3.9, { align: 'center' });
    pdf.setTextColor(TINTA);
    y += 5.4;
  }

  // ── Área do desenho ──
  // Tabela DIMENSÕES DE PROJETO (alto, à direita do desenho principal).
  const tx = 98;
  const tw = COL_X - 4 - tx;
  let ty = M + 6;
  const altDim = 5.4;
  pdf.setLineWidth(0.25);
  pdf.rect(tx, ty, tw, 6);
  versalete(pdf, 'Dimensões de Projeto — Memória de Cálculo', tx + tw / 2, ty + 4.3, 8, 'center');
  ty += 6;
  for (const [rot, val] of f.dimensoes) {
    pdf.rect(tx, ty, tw * 0.62, altDim);
    pdf.rect(tx + tw * 0.62, ty, tw * 0.38, altDim);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(7.5);
    caber(pdf, rot, tx + 1.5, ty + 3.8, tw * 0.62 - 3, 7.5);
    caber(pdf, ou(val), tx + tw - 1.5, ty + 3.8, tw * 0.38 - 3, 7.5, { align: 'right' });
    ty += altDim;
  }
  const fimTabela = ty;

  const rotuloVista = (t: string, cx: number, cy: number) => {
    pdf.setTextColor(TINTA);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(8.5);
    pdf.text(t.toUpperCase(), cx, cy, { align: 'center' });
  };

  // Perspectiva (grande, à esquerda).
  const p = f.imagens.perspectiva;
  const px = M + 3;
  const pw = 86;
  const pTopo = M + 10;
  const pAlt = H - M - 22 - pTopo;
  if (p) imagemEncaixada(pdf, p.png, { x: px, y: pTopo, largura: pw, altura: pAlt });
  rotuloVista('Vista em Perspectiva', px + pw / 2, H - M - 13);

  // Elevação lateral (centro, abaixo da tabela).
  const e = f.imagens.elevacao;
  const ex = px + pw + 4;
  const ew = 66;
  const eTopo = fimTabela + 4;
  const eAlt = H - M - 22 - eTopo;
  if (e) imagemEncaixada(pdf, e.png, { x: ex, y: eTopo, largura: ew, altura: eAlt });
  rotuloVista('Elevação Lateral', ex + ew / 2, H - M - 8);

  // Vista de topo (à direita, no meio da altura).
  const t = f.imagens.topo;
  const tox = ex + ew + 2;
  const tow = COL_X - 3 - tox;
  const toTopo = fimTabela + 18;
  const toAlt = Math.min(tow, 46);
  if (t) imagemEncaixada(pdf, t.png, { x: tox, y: toTopo, largura: tow, altura: toAlt });
  rotuloVista('Vista de topo (tampa)', tox + tow / 2, toTopo + toAlt + 5);

  // Nota.
  pdf.setFont('times', 'normal');
  pdf.setFontSize(6.5);
  pdf.setTextColor(TINTA);
  pdf.text('Imagens ilustrativas, sem escala. Valores dimensionais conforme memória de cálculo.', M + 3, H - M - 3);

  // Assinatura do profissional habilitado.
  const r = f.responsavel;
  const bw = 52;
  const bx = COL_X - 3 - bw;
  const bh = 30;
  const by = H - M - 3 - bh;
  pdf.setDrawColor(VERMELHO);
  pdf.setLineWidth(0.3);
  pdf.rect(bx, by, bw, bh);
  pdf.setDrawColor(FIO);
  if (r) {
    if (r.rubrica) imagemEncaixada(pdf, r.rubrica, { x: bx + 4, y: by + 1, largura: bw - 8, altura: 11 });
    pdf.setLineWidth(0.15);
    pdf.line(bx + 5, by + 13, bx + bw - 5, by + 13);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(8);
    caber(pdf, r.nome, bx + bw / 2, by + 17, bw - 4, 8, { align: 'center' });
    caber(pdf, r.funcao || 'Profissional habilitado', bx + bw / 2, by + 21, bw - 4, 7.5, { align: 'center' });
    pdf.setLineWidth(0.2);
    pdf.line(bx, by + 23, bx + bw, by + 23);
    pdf.setFontSize(11);
    caber(pdf, r.registro || '—', bx + bw / 2, by + 28.3, bw - 4, 11, { align: 'center' });
  } else {
    pdf.setFont('times', 'italic');
    pdf.setFontSize(8);
    pdf.text('Responsável técnico não definido', bx + bw / 2, by + bh / 2, { align: 'center' });
  }

  if (f.folha) {
    pdf.setFont(FAMILIA, 'normal');
    pdf.setFontSize(6.5);
    pdf.text(f.folha, W - M - 1, H - M + 3.5, { align: 'right' });
  }
}
