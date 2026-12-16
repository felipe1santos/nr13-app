import { desenharPranchaReferencia, type FontePranchaReferencia } from './pranchaReferencia';
import { CAIXA, COR, FONTE, LIMITE_CORPO } from './documentoA4';
import { foto, imagemEncaixada } from './primitivas';
import type { CelulaDoc, Documento } from './documento';
import { textoOu } from './modelo';
import { extremosDaRegiao } from './folhas';
import { destaqueDaMedida } from './destaqueMedida';
import { formulaDoLatex } from './latexMemorial';
import type { FolhaDadosProntuario, ModeloProntuario } from './modeloProntuario';
import { COLUNAS_DIMENSAO, rotulosDimensoes } from '../../prontuarios/rotulosDimensoes';
import { NR13_REFERENCIA } from '../../normas/nr13';
import { NOTA_ILUSTRATIVA } from '../../modelador/pranchaCroqui';
import { FAMILIA } from './carlito';

/**
 * O PRONTUÁRIO — modelo próprio, em 4 ou 5 folhas.
 *
 * ## Por que ele não é o relatório
 *
 * O relatório é o documento de um EVENTO: uma inspeção, com ensaios, laudo e
 * validade; ele é lido de ponta a ponta e por isso tem capa e sumário. O
 * prontuário é o documento de VIDA do equipamento — dados construtivos,
 * parâmetros de projeto e a última medição de integridade. Ele é CONSULTADO:
 * capa e sumário custavam duas folhas para anunciar quatro, e uma assinatura
 * por folha repetia seis vezes a mesma responsabilidade técnica (foi isso que
 * o levou a dez páginas, porque o bloco pede ~40 mm contíguos e, não cabendo,
 * ia sozinho para a página seguinte).
 *
 * O DESENHO é o mesmo do sistema — cabeçalho, faixas, tabelas, o realce da
 * medição, o memorial em álgebra. O que muda é a arrumação: compacto, e
 * **uma assinatura só, no fim**.
 *
 * ## As folhas
 *
 * 1. identificação do equipamento, do contratante e do documento;
 * 2. dados técnicos: construção, pressões, categorização, procedimentos;
 * 3. medição de espessura e instrumento;
 * 4. croqui cotado e dimensões — **só para vaso de pressão** (§8);
 * 5. memorial de cálculo e a responsabilidade técnica.
 *
 * Caldeira e autoclave não têm croqui: para elas são quatro folhas.
 */

function tabelaChaveValor(doc: Documento, campos: [string, string | null][], colunas = 2): void {
  const linhas: CelulaDoc[][] = [];
  for (let i = 0; i < campos.length; i += colunas) {
    const linha: CelulaDoc[] = [];
    for (let k = 0; k < colunas; k++) {
      const par = campos[i + k];
      linha.push({ texto: par ? par[0] : '', rotulo: !!par });
      linha.push({ texto: par ? textoOu(par[1]) : '', valor: true });
    }
    linhas.push(linha);
  }
  doc.tabela({
    compacta: true,
    colunas: colunas === 2 ? [0.22, 0.28, 0.22, 0.28] : [0.3, 0.7],
    linhas,
  });
}

/**
 * A RESPONSABILIDADE TÉCNICA — uma vez, no fim do documento.
 *
 * Assinatura de documento fica no fim do documento. Repeti-la em cada folha
 * não acrescenta responsabilidade nenhuma e consome, por folha, mais espaço do
 * que a maioria das seções.
 */
function responsabilidadeTecnica(doc: Documento, m: ModeloProntuario): void {
  const assinam = m.assinantes.slice(0, 2);
  if (assinam.length === 0) return;

  const alturaBloco = 6 + 7 + 2 + 15 + 1 + 3 * 4.4;
  doc.garantirEspaco(alturaBloco);
  doc.y += 6;
  doc.faixa('RESPONSABILIDADE TÉCNICA');
  doc.y += 2;

  const largura = (CAIXA.largura - 8) / 2;
  const base = doc.y;
  assinam.forEach((a, i) => {
    const x = CAIXA.x + i * (largura + 8);
    if (a.rubrica) {
      try {
        // Mesma regra do relatório: quadro fixo, proporção real (ver `foto`).
        imagemEncaixada(doc.pdf, a.rubrica, { x: x + largura / 2 - 20, y: base, largura: 40, altura: 15 });
      } catch {
        // Rubrica ilegível não impede o documento de sair assinado por nome.
      }
    }
    const yLinha = base + 15;
    doc.pdf.setDrawColor(COR.texto);
    doc.pdf.setLineWidth(0.6 * (25.4 / 72));
    doc.pdf.line(x, yLinha, x + largura, yLinha);
    doc.y = yLinha + 1;
    doc.texto(a.nome, { negrito: true, alinhamento: 'center', x, largura });
    doc.texto(a.funcao, { tamanho: FONTE.mini, alinhamento: 'center', x, largura });
    if (a.registro) {
      doc.texto(`CREA / Registro: ${a.registro}`, { tamanho: FONTE.mini, alinhamento: 'center', x, largura });
    }
    if (i === 0) doc.y = base;
  });
}

// ── CAPA (15/12/2026) ───────────────────────────────────────────────────────
/**
 * A capa do prontuário — pedido do dono: o documento é entregue ao cliente e
 * abre como documento. Mesmo desenho da capa do relatório (título, tabela,
 * imagem elástica, bloco inferior), com os dados do PRONTUÁRIO. A imagem é a
 * foto de capa da ficha; sem foto, a perspectiva 3D do croqui (vaso); sem
 * nenhuma das duas, a área não é desenhada — nada de imagem inventada.
 */
export function folhaProntCapa(doc: Documento, m: ModeloProntuario): void {
  doc.tituloFolha = 'Capa';
  doc.novaFolha();
  doc.y += 4;
  doc.texto('Prontuário do Equipamento', {
    tamanho: FONTE.tituloDoc,
    negrito: true,
    alinhamento: 'center',
  });
  doc.texto(`${textoOu(m.identificacao['TIPO DE EQUIPAMENTO'], 'Equipamento')} — NR-13`, {
    tamanho: FONTE.subtituloDoc,
    negrito: true,
    alinhamento: 'center',
  });
  doc.texto(`(${NR13_REFERENCIA})`, { tamanho: FONTE.nota, italico: true, cor: COR.nota, alinhamento: 'center', espacoAntes: 0.8 });
  doc.y += 3;

  doc.tabela({
    colunas: [0.22, 0.36, 0.16, 0.26],
    linhas: [
      [
        { texto: 'EQUIPAMENTO', rotulo: true },
        { texto: textoOu(m.identificacao['TIPO DE EQUIPAMENTO']), valor: true },
        { texto: 'T.A.G.', rotulo: true },
        { texto: textoOu(m.tag), valor: true },
      ],
      [
        { texto: 'FABRICANTE', rotulo: true },
        { texto: textoOu(m.identificacao.FABRICANTE), valor: true },
        { texto: 'Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(m.identificacao['Nº DE SÉRIE']), valor: true },
      ],
      [
        { texto: 'CLASSE DO FLUIDO', rotulo: true },
        { texto: textoOu(m.categoria.classeFluido), valor: true },
        { texto: 'CATEGORIA', rotulo: true },
        { texto: textoOu(m.categoria.categoria), valor: true },
      ],
    ],
  });

  // Imagem elástica: ocupa o que sobra entre as duas tabelas.
  const cache = (doc as unknown as { __croquis?: Map<string, { png: string; proporcao: number }> }).__croquis;
  const persp = m.croqui.perspectiva ? cache?.get(m.croqui.perspectiva) : undefined;
  const imagem = m.fotoCapa ? { png: m.fotoCapa, proporcao: undefined as number | undefined } : persp ? { png: persp.png, proporcao: persp.proporcao } : null;
  const linhasInferiores = 6;
  const alturaInferior = linhasInferiores * 5.6 + 4;
  if (imagem) {
    const altura = Math.max(50, Math.min(170, LIMITE_CORPO - doc.y - alturaInferior - 10));
    doc.y += 4;
    try {
      imagemEncaixada(doc.pdf, imagem.png, { x: CAIXA.x, y: doc.y, largura: CAIXA.largura, altura }, { alinhamento: 'center', proporcao: imagem.proporcao });
    } catch {
      // Imagem ilegível não derruba a capa.
    }
    doc.y += altura + 4;
  } else {
    doc.y = Math.max(doc.y + 6, LIMITE_CORPO - alturaInferior - 2);
  }

  doc.tabela({
    colunas: [0.28, 0.72],
    linhas: [
      [{ texto: 'Nº DO PRONTUÁRIO', rotulo: true }, { texto: textoOu(m.numero), valor: true }],
      [{ texto: 'DATA DE EMISSÃO', rotulo: true }, { texto: textoOu(m.emissao), valor: true }],
      [
        { texto: 'PROPRIETÁRIO', rotulo: true },
        { texto: [textoOu(m.cliente.razao), m.cliente.cnpj ? `CNPJ: ${m.cliente.cnpj}` : null].filter(Boolean).join('   •   '), valor: true },
      ],
      [{ texto: 'ENDEREÇO', rotulo: true }, { texto: textoOu(m.cliente.endereco), valor: true }],
      [
        { texto: 'RESPONSÁVEL TÉCNICO', rotulo: true },
        { texto: [textoOu(m.responsavel.nome), m.responsavel.registro ? `CREA: ${m.responsavel.registro}` : null].filter(Boolean).join('   •   '), valor: true },
      ],
      [{ texto: 'ELABORADO POR', rotulo: true }, { texto: textoOu(m.empresa.razao || null), valor: true }],
    ],
  });
}

// ── 1. IDENTIFICAÇÃO ────────────────────────────────────────────────────────
export function folhaProntIdentificacao(doc: Documento, m: ModeloProntuario): void {
  doc.tituloFolha = 'Identificação';
  doc.novaFolha();
  // Cobalto: o título do documento mora no cabeçalho ("Prontuário NR-13 —
  // Identificação"); aqui fica só a referência normativa, discreta.
  doc.texto(`${textoOu(m.identificacao['TIPO DE EQUIPAMENTO'], 'Equipamento')} — ${NR13_REFERENCIA}`, {
    tamanho: FONTE.nota,
    cor: COR.nota,
  });

  doc.banner('1. IDENTIFICAÇÃO DO EQUIPAMENTO');
  tabelaChaveValor(doc, Object.entries(m.identificacao) as [string, string | null][]);

  doc.faixa('CONTRATANTE');
  tabelaChaveValor(doc, [
    ['RAZÃO SOCIAL', m.cliente.razao],
    ['CNPJ', m.cliente.cnpj],
  ]);
  doc.tabela({
    compacta: true,
    colunas: [0.22, 0.78],
    linhas: [[{ texto: 'ENDEREÇO', rotulo: true }, { texto: textoOu(m.cliente.endereco), valor: true }]],
  });

  doc.faixa('CONTROLE DO DOCUMENTO');
  tabelaChaveValor(doc, [
    ['Nº DO PRONTUÁRIO', m.numero],
    ['DATA DE EMISSÃO', m.emissao],
    ['REVISÃO', m.revisao],
    ['DATA DA REVISÃO', m.dataRevisao],
  ]);

  // 15/12/2026 · a foto do equipamento mora na CAPA (`folhaProntCapa`).

}

// ── 2. DADOS TÉCNICOS ───────────────────────────────────────────────────────
export function folhaProntDadosTecnicos(doc: Documento, m: ModeloProntuario): void {
  // Sem `novaFolha`: as seções FLUEM. Forçar uma folha por seção deixava
  // metade de cada página em branco — a identificação terminava a 10 cm do
  // topo e a medição a 12, num documento que se queria compacto. Quem quebra
  // a folha é o `Documento`, quando ela enche.
  doc.tituloFolha = 'Dados técnicos e categorização';
  doc.banner('2. DADOS TÉCNICOS E CATEGORIZAÇÃO');

  doc.faixa('ASPECTOS CONSTRUTIVOS');
  tabelaChaveValor(doc, Object.entries(m.construtivos) as [string, string | null][]);

  // PRESSÕES na unidade FIXA do equipamento (22/09/2026). Eram quatro colunas
  // — MPa, psi, kgf/cm², bar —, uma tabela de conversão. O prontuário é
  // documentação normal do equipamento e segue a unidade da criação (§4), como
  // o relatório e o TH. O valor já chega formatado do modelo, pelo helper
  // oficial; aqui não se converte nada.
  doc.faixa('PRESSÕES');
  doc.tabela({
    compacta: true,
    colunas: [0.6, 0.4],
    cabecalho: ['GRANDEZA', m.unidadePressao],
    linhas: m.pressoes.map((p) => [
      { texto: p.rotulo, rotulo: true },
      { texto: textoOu(p.valor), centro: true, valor: true },
    ]),
  });

  doc.faixa('ASPECTOS OPERACIONAIS');
  tabelaChaveValor(doc, Object.entries(m.operacionais) as [string, string | null][], 1);

  doc.faixa('CATEGORIZAÇÃO DO EQUIPAMENTO');
  doc.tabela({
    compacta: true,
    colunas: [0.34, 0.16, 0.34, 0.16],
    linhas: [
      [
        { texto: 'RELAÇÃO P (kPa) × V (m³)', rotulo: true },
        { texto: textoOu(m.categoria.kpaVolume), centro: true, valor: true },
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(m.categoria.resultadoKpa), centro: true, valor: true },
      ],
      [
        { texto: 'RELAÇÃO P (MPa) × V (m³)', rotulo: true },
        { texto: textoOu(m.categoria.mpaVolume), centro: true, valor: true },
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(m.categoria.resultadoMpa), centro: true, valor: true },
      ],
      [
        { texto: 'CLASSIFICAÇÃO DO FLUIDO', rotulo: true },
        { texto: textoOu(m.categoria.classeFluido), centro: true, valor: true },
        { texto: 'GRUPO / CATEGORIA', rotulo: true },
        {
          texto: `${textoOu(m.categoria.grupo)} / ${textoOu(m.categoria.categoria)}`,
          centro: true,
          valor: true,
        },
      ],
    ],
  });
  doc.texto(
    'O enquadramento na NR-13 usa a base kPa × m³ > 8; o grupo de potencial de risco, MPa × m³. ' +
      'Os dois valores são os calculados pelo sistema — esta folha não recalcula nenhum deles.',
    { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 1.5 },
  );

  // Os três textos do engenheiro fecham a folha, um sob o outro.
  doc.faixa('PROCEDIMENTOS DE INSPEÇÃO');
  doc.texto(textoOu(m.procedimentos, ''), { cor: COR.valor });
  doc.faixa('DISPOSITIVOS DE SEGURANÇA');
  doc.texto(textoOu(m.dispositivos, ''), { cor: COR.valor });
  doc.faixa('PONTOS DE ATENÇÃO');
  doc.texto(textoOu(m.atencao, ''), { cor: COR.valor });
}

// ── 3. MEDIÇÃO DE ESPESSURA ─────────────────────────────────────────────────
export function folhaProntUltrassom(doc: Documento, m: ModeloProntuario): void {
  doc.tituloFolha = 'Medição de espessura';
  doc.banner('3. MEDIÇÃO DE ESPESSURA POR ULTRASSOM');

  doc.faixa('INFORMAÇÕES DO ENSAIO');
  tabelaChaveValor(doc, [
    ['IDENTIFICAÇÃO / T.A.G.', m.tag],
    ['COMPONENTE', m.ultrassom.componente],
    ['APARELHO', m.ultrassom.aparelho],
    ['ACOPLANTE', m.ultrassom.acoplante],
    ['CABEÇOTE', m.ultrassom.cabecote],
    ['VELOCIDADE SÔNICA', m.ultrassom.velSonica],
    ['TEMP. DA SUPERFÍCIE', m.ultrassom.tempSup],
    ['ESTADO DA SUPERFÍCIE', m.ultrassom.estadoSup],
  ]);

  doc.faixa('PONTOS DE MEDIÇÃO E MEDIDAS ENCONTRADAS (mm)');
  if (m.ultrassom.pontos.length > 0) {
    desenharGradeEspessura(doc, m);
  } else {
    doc.texto('Sem pontos de medição registrados.', { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 2 });
  }

  doc.faixa('INSTRUMENTO DE MEDIÇÃO UTILIZADO');
  doc.tabela({
    compacta: true,
    colunas: [0.12, 0.26, 0.1, 0.16, 0.14, 0.22],
    linhas: [
      [
        { texto: 'PADRÃO', rotulo: true },
        { texto: textoOu(m.ultrassom.instrumento.padrao), valor: true },
        { texto: 'Nº SÉRIE', rotulo: true },
        { texto: textoOu(m.ultrassom.instrumento.serie), valor: true },
        { texto: 'CERTIFICADO', rotulo: true },
        { texto: textoOu(m.ultrassom.instrumento.certificado), valor: true },
      ],
      [
        { texto: 'VALIDADE', rotulo: true },
        { texto: textoOu(m.ultrassom.instrumento.validade), valor: true, colspan: 5 },
      ],
    ],
  });
}

/**
 * A grade: uma tabela só quando todas as regiões medem nos MESMOS ângulos.
 *
 * O realce é o do relatório — maior leitura em azul-petróleo, menor em âmbar
 * e, em vermelho, só a leitura abaixo da espessura mínima requerida.
 */
function desenharGradeEspessura(doc: Documento, m: ModeloProntuario): void {
  const { maior, menor } = extremosDaRegiao(m.ultrassom.pontos);
  // A MESMA regra da tabela 7.4 e do mapa (`destaqueMedida.ts`, 21/10/2026):
  // vermelho só ABAIXO da mínima requerida; a menor leitura é realce neutro.
  const marca = (v: string | null | undefined, p: { requerida: string | null; requeridaMm?: number | null }) =>
    destaqueDaMedida(v, maior, menor, p.requeridaMm ?? p.requerida);
  const mesmosAngulos = new Set(m.ultrassom.pontos.map((p) => p.angulos.join('|'))).size === 1;

  if (mesmosAngulos) {
    const angulos = m.ultrassom.pontos[0]?.angulos ?? [];
    const colMedida = angulos.length > 0 ? 0.4 / angulos.length : 0.4;
    doc.tabela({
      compacta: true,
      colunas: [0.22, 0.16, ...Array(Math.max(angulos.length, 1)).fill(colMedida), 0.11, 0.11],
      cabecalho: [
        'REGIÃO',
        'PONTO',
        ...(angulos.length > 0 ? angulos.map((a) => `${a}°`) : ['MEDIDA']),
        'MENOR',
        'ESP. MÍN. REQ.',
      ],
      linhas: m.ultrassom.pontos.map((p) => [
        { texto: p.regiao },
        { texto: p.ponto },
        ...(Array.from({ length: Math.max(angulos.length, 1) }, (_, i) => ({
          texto: textoOu(p.medidas[i]),
          centro: true,
          valor: true,
          ...marca(p.medidas[i], p),
        })) as CelulaDoc[]),
        { texto: textoOu(p.menor), centro: true, valor: true, ...marca(p.menor, p) },
        { texto: textoOu(p.requerida), centro: true, valor: true },
      ]),
    });
    return;
  }

  // Ângulos diferentes entre regiões: cada uma tem a sua tabela. Um cabeçalho
  // comum inventaria ângulos que aquela região não mediu.
  const porRegiao = new Map<string, typeof m.ultrassom.pontos>();
  for (const linha of m.ultrassom.pontos) {
    const atual = porRegiao.get(linha.regiao) ?? [];
    atual.push(linha);
    porRegiao.set(linha.regiao, atual);
  }
  for (const [regiao, linhas] of porRegiao) {
    const angulos = linhas[0]?.angulos ?? [];
    const colMedida = angulos.length > 0 ? 0.48 / angulos.length : 0.48;
    doc.secao(regiao);
    doc.tabela({
      compacta: true,
      colunas: [0.26, ...Array(Math.max(angulos.length, 1)).fill(colMedida), 0.13, 0.13],
      cabecalho: [
        'REGIÃO / PONTO',
        ...(angulos.length > 0 ? angulos.map((a) => `${a}°`) : ['MEDIDA']),
        'MENOR VALOR',
        'ESP. MÍN. REQUERIDA',
      ],
      linhas: linhas.map((p) => [
        { texto: p.ponto },
        ...(Array.from({ length: Math.max(angulos.length, 1) }, (_, i) => ({
          texto: textoOu(p.medidas[i]),
          centro: true,
          valor: true,
          ...marca(p.medidas[i], p),
        })) as CelulaDoc[]),
        { texto: textoOu(p.menor), centro: true, valor: true, ...marca(p.menor, p) },
        { texto: textoOu(p.requerida), centro: true, valor: true },
      ]),
    });
  }
}

// ── 4. CROQUI — SÓ PARA VASO DE PRESSÃO ─────────────────────────────────────
export function folhaProntCroqui(doc: Documento, m: ModeloProntuario): void {
  // Esta é a única que abre folha: a prancha de vistas precisa da altura
  // inteira, e espremê-la no que sobrou da página anterior devolveria o
  // croqui-risco que a prancha veio consertar.
  doc.tituloFolha = 'Croqui do equipamento';
  // 07/12/2026 · com o modelo do croqui, a 1ª folha é a PRANCHA DEITADA (clone
  // da referência do dono); as vistas cotadas 2D seguem na folha em pé.
  const ref = m.croqui.referencia;
  if (ref) folhaPranchaDeitada(doc, m, ref);
  doc.novaFolha();
  doc.banner('4. CROQUI DO EQUIPAMENTO E DIMENSÕES');

  desenharPranchaCroqui(doc, m, { soVistas2d: !!ref });

  if (m.dimensoes.length > 0) {
    doc.y += 2;
    doc.faixa('DIMENSÕES REAIS');
    // Os cabeçalhos vêm dos MESMOS rótulos do formulário — com a unidade, e
    // com o nome que aquele tipo de equipamento usa. Ver `rotulosDimensoes`.
    const r = rotulosDimensoes(m.tipoEquipamento, m.subtipo);
    doc.tabela({
      compacta: true,
      colunas: [0.2, 0.11, 0.11, 0.14, 0.11, 0.11, 0.11, 0.11],
      cabecalho: COLUNAS_DIMENSAO.map((c) => r[c].toLocaleUpperCase('pt-BR')),
      linhas: m.dimensoes.map((d) => [
        { texto: d.modelo },
        { texto: d.diametro, centro: true, valor: true },
        { texto: d.altura, centro: true, valor: true },
        { texto: d.comprimento, centro: true, valor: true },
        { texto: d.espCorpo, centro: true, valor: true },
        { texto: d.espFundo, centro: true, valor: true },
        { texto: d.espTampa, centro: true, valor: true },
        { texto: d.volume, centro: true, valor: true },
      ]),
    });
  }

  // A folha de dados derivada do modelo entra aqui, e não numa folha própria:
  // são poucos campos, e separá-los custava uma página inteira.
  medidasDerivadas(doc, m.folhaDados);
}

/**
 * As medidas que o modelo do croqui DERIVA — comprimento total, circunferência,
 * pesos, componentes e bocais.
 *
 * Isto já foi um despejo de JSON (ver `FolhaDadosProntuario`). Cada bloco aqui
 * existe porque o `PRONT-FOLHA-DADOS.html` e o `PRONT-CROQUI2D.html` já o
 * tinham; o que a folha vetorial fazia era imprimir a estrutura interna do
 * payload no lugar do conteúdo dele.
 *
 * `geradoEm` ficou de fora de propósito: é o carimbo de quando o payload foi
 * calculado, não uma medida do equipamento, e o documento já traz a data de
 * emissão no cabeçalho de toda folha.
 */
function medidasDerivadas(doc: Documento, fd: FolhaDadosProntuario): void {
  const medidas: [string, string | null][] = [
    ['ORIENTAÇÃO', fd.orientacao],
    ['COMPRIMENTO TOTAL', fd.comprimentoTotal],
    ['CIRCUNFERÊNCIA', fd.circunferencia],
    ['PESO VAZIO', fd.pesoVazio],
    ["PESO CHEIO D'ÁGUA", fd.pesoCheio],
    ['PESO EM OPERAÇÃO', fd.pesoOperacao],
  ].filter(([, v]) => v !== null) as [string, string][];

  if (medidas.length > 0) {
    doc.y += 2;
    doc.faixa('MEDIDAS DERIVADAS DO MODELO');
    tabelaChaveValor(doc, medidas);
    if (fd.notaSuporte) {
      // O modelador não soma o peso de pés/selas. Sem esta linha, o peso vazio
      // do documento seria lido como o peso do conjunto — e ele não é.
      doc.texto('Pesos calculados para o casco, os tampos e os bocais; o suporte (pés/selas) não está incluído.', {
        tamanho: FONTE.nota,
        cor: COR.nota,
        espacoAntes: 1,
      });
    }
  }

  if (fd.dimensoes.length > 0) {
    doc.y += 2;
    doc.faixa('DIMENSÕES POR COMPONENTE');
    doc.tabela({
      compacta: true,
      colunas: [1],
      linhas: fd.dimensoes.map((linha) => [{ texto: linha }]),
    });
  }

  if (fd.bocais.length > 0) {
    doc.y += 2;
    doc.faixa('LISTA DE BOCAIS');
    doc.tabela({
      compacta: true,
      colunas: [0.1, 0.24, 0.09, 0.14, 0.13, 0.1, 0.12, 0.08],
      cabecalho: ['TAG', 'SERVIÇO', 'DN', 'Ø × t (mm)', 'FLANGE', 'LOCAL', 'POS. LONG.', 'ÂNGULO'],
      linhas: fd.bocais.map((b) => [
        { texto: b.tag },
        { texto: b.servico },
        { texto: b.dn, centro: true, valor: true },
        { texto: b.diametroEspessura, centro: true, valor: true },
        { texto: b.flange, centro: true },
        { texto: b.local, centro: true },
        { texto: b.posicao, centro: true, valor: true },
        { texto: b.angulo, centro: true, valor: true },
      ]),
    });
  }
}

// ── 5. MEMORIAL + ASSINATURA ────────────────────────────────────────────────
export function folhaProntMemorial(doc: Documento, m: ModeloProntuario, numero = 5): void {
  doc.tituloFolha = 'Resumo do memorial';
  doc.banner(`${numero}. RESUMO DOS CÁLCULOS`);

  if (m.componentes.length > 0) {
    doc.faixa('PARÂMETROS E RESULTADOS POR COMPONENTE');
    doc.tabela({
      compacta: true,
      colunas: [0.3, 0.18, 0.18, 0.16, 0.18],
      cabecalho: ['COMPONENTE', 'PMTA (MPa)', 'ESP. MÍN. (mm)', 'ESP. NOM.', 'MATERIAL'],
      linhas: m.componentes.map((c) => [
        { texto: c.nome },
        { texto: textoOu(c.pmta), centro: true, valor: true },
        { texto: textoOu(c.espReq), centro: true, valor: true },
        { texto: textoOu(c.espNom), centro: true, valor: true },
        { texto: textoOu(c.material), centro: true },
      ]),
    });

    // AS EQUAÇÕES, não o desenvolvimento numérico.
    //
    // A memória de cálculo linha a linha — parâmetros, substituição, status —
    // ocupava quatro folhas e é do RELATÓRIO, que registra a inspeção em que
    // ela foi feita. O prontuário é consulta: importa qual equação rege cada
    // componente e o que ela produziu. As fórmulas vêm do motor
    // (nr13_calc_.componentes[]), nunca daqui.
    const comFormula = m.componentes.filter((c) => c.formulaT || c.formulaP);
    if (comFormula.length > 0) {
      doc.faixa('EQUAÇÕES APLICADAS');
      for (const c of comFormula) {
        doc.secao(c.nome.toUpperCase());
        const fT = formulaDoLatex(c.formulaT ? `$$ ${c.formulaT} $$` : '');
        const fP = formulaDoLatex(c.formulaP ? `$$ ${c.formulaP} $$` : '');
        if (fT) doc.formula(fT, { espacoAntes: 0.8 });
        if (fP) doc.formula(fP, { espacoAntes: 0.8 });
      }
      doc.texto(
        'A memória de cálculo completa — parâmetros de entrada, substituição numérica e verificação ' +
          'passo a passo — consta do relatório de inspeção de segurança do equipamento.',
        { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 2 },
      );
    }
  } else {
    doc.texto('Memorial de cálculo não salvo para este equipamento.', {
      tamanho: FONTE.nota,
      cor: COR.nota,
      espacoAntes: 2,
    });
  }

  // A ÚNICA assinatura do documento, no fim dele.
  responsabilidadeTecnica(doc, m);
}

/**
 * A PRANCHA de vistas: a longitudinal grande à esquerda, as outras duas
 * empilhadas à direita.
 *
 * O equipamento é comprido: numa pilha de três faixas de largura inteira, a
 * vista longitudinal ficava com 5 cm de altura e as cotas viravam risco. Do
 * jeito da prancha técnica — a principal ocupando a coluna larga em toda a
 * altura, as auxiliares ao lado — nenhuma das três é suprimida e a que se lê
 * de perto é a que ganha espaço.
 */
function desenharPranchaDeVistas(
  doc: Documento,
  m: PranchaFonte,
  presentes: [string, string | null][],
): void {
  const alturaTabela = m.dimensoes.length > 0 ? 14 + m.dimensoes.length * 6 : 0;
  const disponivel = LIMITE_CORPO - doc.y - alturaTabela - 8;

  if (presentes.length < 3) {
    for (const [titulo, svg] of presentes) {
      doc.faixa(titulo);
      desenharCroqui(doc, svg!, Math.max(50, Math.min(110, disponivel / presentes.length - 10)));
      doc.y += 2;
    }
    return;
  }

  const [principal, ...auxiliares] = presentes;
  const alturaPrancha = Math.max(70, Math.min(170, disponivel));
  const larguraEsq = CAIXA.largura * 0.6 - 3;
  const larguraDir = CAIXA.largura * 0.4 - 3;
  const xDir = CAIXA.x + larguraEsq + 6;
  const topo = doc.y;
  const alturaFaixa = 6.4;

  // Qual orientação preenche melhor a coluna: a que, ao caber inteira dentro
  // dela, ocupa mais área. Numa coluna alta e estreita, a vista comprida
  // deitada usa uma fração do espaço e girada usa quase tudo — e é a mesma
  // imagem, com as mesmas cotas.
  const cache = (doc as unknown as { __croquis?: Map<string, { proporcao: number }> }).__croquis;
  const alturaUtil = alturaPrancha - alturaFaixa;
  const areaNa = (p?: { proporcao: number }) => {
    if (!p || !p.proporcao) return 0;
    const larguraCabe = Math.min(larguraEsq, alturaUtil * p.proporcao);
    return larguraCabe * (larguraCabe / p.proporcao);
  };
  const girada = cache?.get(`${principal[1]}#girado`);
  const chavePrincipal =
    girada && areaNa(girada) > areaNa(cache?.get(principal[1]!)) ? `${principal[1]}#girado` : principal[1]!;

  doc.faixaEm(principal[0], { x: CAIXA.x, largura: larguraEsq });
  desenharCroqui(doc, chavePrincipal, alturaUtil, { x: CAIXA.x, largura: larguraEsq, y: doc.y });

  const alturaCada = (alturaPrancha - alturaFaixa * auxiliares.length) / auxiliares.length;
  let y = topo;
  for (const [titulo, svg] of auxiliares) {
    doc.y = y;
    doc.faixaEm(titulo, { x: xDir, largura: larguraDir });
    desenharCroqui(doc, svg!, alturaCada, { x: xDir, largura: larguraDir, y: doc.y });
    y += alturaCada + alturaFaixa;
  }

  doc.y = topo + alturaPrancha + 3;
}

/**
 * Pinta um croqui na folha.
 *
 * **Este é o único raster do prontuário, e é declarado.** O croqui é um
 * DESENHO, não uma fotografia — o ideal seria convertê-lo em traços do PDF,
 * mas o jsPDF não importa SVG sem plugin, e trazer um segundo motor de desenho
 * contradiz "não criar um segundo framework". A imagem é gerada em alta
 * resolução (3×) para não perder nitidez na impressão.
 */
function desenharCroqui(
  doc: Documento,
  svgOuPng: string,
  altura: number,
  caixa?: { x: number; largura: number; y?: number },
): void {
  if (!caixa) doc.garantirEspaco(altura + 4);
  const cache = (doc as unknown as { __croquis?: Map<string, { png: string; proporcao: number }> }).__croquis;
  const pronto = cache?.get(svgOuPng);
  if (!pronto) {
    // Sem a versão rasterizada (o pré-processo não rodou): a folha não inventa
    // um desenho, e diz o que faltou.
    doc.texto('Croqui não pôde ser convertido para impressão.', { tamanho: FONTE.nota, cor: COR.nota });
    return;
  }
  const x = caixa?.x ?? CAIXA.x;
  const largura = caixa?.largura ?? CAIXA.largura;
  const y = caixa?.y ?? doc.y;
  // A proporção REAL vai junto: sem ela a primitiva assume 4:3 e o croqui sai
  // esticado — cota errada num documento técnico.
  foto(doc.pdf, pronto.png, { x, y, largura, altura }, pronto.proporcao);
  if (!caixa) doc.y += altura;
}

/**
 * 07/12/2026 · a folha DEITADA no formato da referência. `extra` completa
 * empresa e responsável quando o modelo os resolve só na hora de desenhar
 * (relatório: logo/rubrica vêm do cofre).
 */
export function folhaPranchaDeitada(
  doc: Documento,
  m: PranchaFonte,
  ref: Omit<FontePranchaReferencia, 'imagens' | 'folha'>,
): void {
  const cache = (doc as unknown as { __croquis?: Map<string, { png: string; proporcao: number }> }).__croquis;
  const img = (svg: string | null) => (svg ? cache?.get(svg) : undefined);
  doc.folhaPaisagem((pdf, folha) =>
    desenharPranchaReferencia(pdf, {
      ...ref,
      imagens: { perspectiva: img(m.croqui.perspectiva), elevacao: img(m.croqui.elevacao), topo: img(m.croqui.topo) },
      folha,
    }),
  );
}

/**
 * O que a prancha "Croqui do equipamento" precisa — o prontuário e o relatório
 * (seção 3.1) entregam isto das MESMAS chaves (`nr13_modelo3d_`,
 * `nr13_croqui2d_`, ficha, prontuário).
 */
export interface PranchaFonte {
  croqui: {
    longitudinal: string | null;
    transversal: string | null;
    detalheTampo: string | null;
    perspectiva: string | null;
    elevacao: string | null;
    topo: string | null;
    referencia?: Omit<FontePranchaReferencia, 'imagens' | 'folha'>;
  };
  dimensoesProjeto: [string, string | null][];
  dadosPrancha: [string, string | null][];
  /** Só para reservar a altura da tabela "Dimensões reais" do prontuário. */
  dimensoes: { length: number };
}

/**
 * 07/12/2026 · a prancha: dimensões de projeto, perspectiva 3D com os dados
 * do equipamento ao lado, e as vistas 2D cotadas abaixo (ou na folha
 * seguinte, se não couberem — nunca espremidas). Quem chama já abriu a folha
 * e o banner.
 */
export function desenharPranchaCroqui(doc: Documento, m: PranchaFonte, opcoes: { soVistas2d?: boolean } = {}): void {
  if (!opcoes.soVistas2d) {
    if (m.dimensoesProjeto.length > 0) {
      doc.faixa('DIMENSÕES DE PROJETO');
      tabelaChaveValor(doc, m.dimensoesProjeto);
    }
    desenharPerspectivaComDados(doc, m);
    desenharElevacaoETopo(doc, m);
  }

  const vistas: [string, string | null][] = [
    ['VISTA LONGITUDINAL', m.croqui.longitudinal],
    ['VISTA TRANSVERSAL', m.croqui.transversal],
    ['DETALHE DO TAMPO', m.croqui.detalheTampo],
  ];
  const presentes = vistas.filter(([, svg]) => !!svg);

  if (presentes.length === 0) {
    doc.texto('Croqui não gerado para este equipamento.', { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 3 });
  } else {
    // As vistas cotadas pedem altura: sem ~95 mm livres, vão para a folha seguinte.
    doc.garantirEspaco(95);
    doc.faixa('VISTAS COTADAS — CROQUI 2D');
    desenharPranchaDeVistas(doc, m, presentes);
  }
}

/**
 * 07/12/2026 · a segunda linha da prancha (referência do dono): ELEVAÇÃO
 * LATERAL com as cotas do casco e do Ø externo, e VISTA DE TOPO, lado a lado,
 * no mesmo estilo sombreado da perspectiva. Sem as duas, a linha não existe.
 */
function desenharElevacaoETopo(doc: Documento, m: PranchaFonte): void {
  const cache = (doc as unknown as { __croquis?: Map<string, { png: string; proporcao: number }> }).__croquis;
  const elev = m.croqui.elevacao ? cache?.get(m.croqui.elevacao) : undefined;
  const topo = m.croqui.topo ? cache?.get(m.croqui.topo) : undefined;
  if (!elev && !topo) return;
  const alturaFaixa = 6.4;
  // Ocupa o que sobra da folha (sem vazio no pé, §5), entre 72 e 120 mm.
  doc.garantirEspaco(72 + alturaFaixa + 4);
  const altura = Math.max(72, Math.min(120, LIMITE_CORPO - doc.y - alturaFaixa - 6));
  const meia = CAIXA.largura / 2 - 2;
  const topoY = doc.y;
  const colunas: [string, { png: string; proporcao: number } | undefined, number][] = [
    ['ELEVAÇÃO LATERAL', elev, CAIXA.x],
    ['VISTA DE TOPO', topo, CAIXA.x + meia + 4],
  ];
  for (const [titulo, img, x] of colunas) {
    if (!img) continue;
    doc.y = topoY;
    doc.faixaEm(titulo, { x, largura: meia });
    foto(doc.pdf, img.png, { x, y: doc.y + 1, largura: meia, altura: altura - 1 }, img.proporcao);
  }
  doc.y = topoY + alturaFaixa + altura + 2;
}

/**
 * A perspectiva (à esquerda, ~58%) e o quadro "DADOS DO EQUIPAMENTO" (à
 * direita) lado a lado. Sem perspectiva rasterizada, só o quadro, em largura
 * inteira — nunca um desenho genérico no lugar.
 */
function desenharPerspectivaComDados(doc: Documento, m: PranchaFonte): void {
  const cache = (doc as unknown as { __croquis?: Map<string, { png: string; proporcao: number }> }).__croquis;
  const persp = m.croqui.perspectiva ? cache?.get(m.croqui.perspectiva) : undefined;
  const dados = m.dadosPrancha;
  if (!persp) {
    if (m.croqui.perspectiva || dados.some(([, v]) => v)) {
      doc.faixa('DADOS DO EQUIPAMENTO');
      tabelaChaveValor(doc, dados);
    }
    return;
  }
  const passoLinha = 5.2;
  const alturaFaixa = 6.4;
  const alturaQuadro = alturaFaixa + dados.length * passoLinha;
  // A linha tem a altura do quadro de dados (mín. 70 mm): o que sobra da
  // folha fica para as vistas cotadas, que assim cabem na MESMA prancha.
  const altura = Math.max(alturaQuadro, 70);
  doc.garantirEspaco(altura + 8);
  const larguraEsq = CAIXA.largura * 0.56 - 2;
  const larguraDir = CAIXA.largura * 0.44 - 2;
  const xDir = CAIXA.x + larguraEsq + 4;
  const topo = doc.y;

  doc.faixaEm('VISTA EM PERSPECTIVA', { x: CAIXA.x, largura: larguraEsq });
  foto(doc.pdf, persp.png, { x: CAIXA.x, y: doc.y + 1, largura: larguraEsq, altura: altura - alturaFaixa - 1 }, persp.proporcao);

  doc.y = topo;
  doc.faixaEm('DADOS DO EQUIPAMENTO', { x: xDir, largura: larguraDir });
  const pdf = doc.pdf;
  const tam = FONTE.tabelaCompacta;
  let y = doc.y;
  const larguraRot = larguraDir * 0.52;
  for (const [rot, val] of dados) {
    pdf.setDrawColor('#DDDDDD');
    pdf.setLineWidth(0.15);
    pdf.setFillColor('#F1F5FB');
    pdf.rect(xDir, y, larguraRot, passoLinha, 'FD');
    pdf.rect(xDir + larguraRot, y, larguraDir - larguraRot, passoLinha, 'S');
    pdf.setFont(FAMILIA, 'bold');
    pdf.setFontSize(tam * 0.92);
    pdf.setTextColor(COR.texto);
    const r = (pdf.splitTextToSize(rot, larguraRot - 2) as string[])[0] ?? '';
    pdf.text(r, xDir + 1.2, y + passoLinha * 0.66);
    pdf.setFont(FAMILIA, 'normal');
    pdf.setFontSize(tam);
    const v = textoOu(val);
    const linhas = pdf.splitTextToSize(v, larguraDir - larguraRot - 2) as string[];
    pdf.text(linhas[0] + (linhas.length > 1 ? '…' : ''), xDir + larguraRot + 1.2, y + passoLinha * 0.66);
    y += passoLinha;
  }
  doc.y = topo + altura + 1.5;
  doc.texto(NOTA_ILUSTRATIVA, { tamanho: FONTE.nota, cor: COR.nota });
  doc.y += 2;
}

/** As seções do prontuário, na ordem em que saem. */
export function secoesDoProntuario(m: ModeloProntuario): string[] {
  const s = ['Identificação do equipamento', 'Dados técnicos e categorização', 'Medição de espessura por ultrassom'];
  if (m.tipoEquipamento === 'vaso') s.push('Croqui do equipamento e dimensões');
  s.push('Memorial de cálculo');
  return s;
}
