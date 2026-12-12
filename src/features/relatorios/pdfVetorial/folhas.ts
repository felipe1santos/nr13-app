import { desenharPranchaCroqui, folhaPranchaDeitada } from './folhasProntuario';
import { iniciaisDe } from '../../modelador/pranchaCroqui';
import { BORDA_FINA, CAIXA, COR, FONTE, LIMITE_CORPO, PT, alturaLinha } from './documentoA4';
import { secoesPresentes, type SecaoRelatorio } from './composicao';
import { ALTURA_GRAFICO_TH, desenharGraficoTh, numeroDoTexto, pontosDaCurva } from './graficoTh';
// A semântica das leituras de espessura vive num módulo só: a tabela (aqui) e o
// croqui (7.4.1) precisam apontar o MESMO ponto como o crítico.
import { destaqueDaMedida, extremosDaRegiao } from './destaqueMedida';
import { alturaDoCroqui, desenharCroquiEspessura, modeloCroqui } from './croquiEspessura';
export { extremosDaRegiao } from './destaqueMedida';
import { foto, imagemEncaixada } from './primitivas';
import { FAMILIA } from './carlito';
import { desenharIndice, marcaDagua, quadradinhos, tituloSumario } from './decoracaoRelatorio';
import { PROPORCAO_PLACA, layoutDaPlaca, type FileiraPlaca } from '../placaIdentificacao';
import type { CelulaDoc, Documento } from './documento';
import { rotuloLaudo } from './rotulos';
import { DESCRICAO_VARIAVEL, prepararFormula, variaveisDaFormula } from './formulaMatematica';
import { formulaDoLatex } from './latexMemorial';
import {
  textoOu,
  type ExameVisual,
  type FotoModelo,
  type InstrumentoModelo,
  type ItemChecklist,
  type ModeloRelatorio,
} from './modelo';
import {
  CAMPOS_QUADRO,
  idCampoInstrumento,
  overrideComConteudo,
  type CampoQuadro,
} from '../../calibracoes/idsInstrumentos';
import { listaDeItens, resultadoNcDerivado } from '../../inspecoes/formularios/semanticaNc';
import { NR13_ITENS, NR13_ORGAO, NR13_PORTARIA } from '../../normas/nr13';

/**
 * Fase 11 · as 21 folhas do relatório, na ordem da referência.
 *
 * Cada função recebe o documento (que sabe virar folha) e o modelo (que já leu
 * os dados). Nenhuma delas calcula nada nem toca `localStorage` — se um valor
 * não está no modelo, ele não existe para a folha, e o travessão é a resposta
 * honesta.
 *
 * As folhas que dependem de conteúdo variável — checklist, ultrassom, memorial,
 * fotos — NÃO controlam paginação: elas despejam blocos, e o `Documento` quebra
 * a folha quando precisa. Foi assim que a limitação P3 do piloto (tabela longa
 * passando do fim do papel) deixou de existir.
 */

/**
 * 13D-bis · o identificador SEMÂNTICO de um campo.
 *
 * `equipamento.fabricante`, e nunca `pagina3.linha2.coluna1`: a paginação muda
 * quando um checklist cresce, e um id posicional passaria a apontar para outro
 * campo — o override do fabricante apareceria no número de série.
 *
 * O slug sai do RÓTULO impresso, que é o nome documental do campo. Rótulo é o
 * que o usuário lê, o que o gate das 21 folhas vai conferir contra a referência
 * e o que menos muda; quando um rótulo mudar de fato, o override antigo deixa
 * de casar e o campo volta ao automático — degradação segura, sem valor
 * manual pousando no campo errado.
 */
export function idCampo(prefixo: string, rotulo: string): string {
  const slug = rotulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${prefixo}.${slug}`;
}

function tabelaChaveValor(
  doc: Documento,
  campos: [string, string | null][],
  colunas = 2,
  prefixo?: string,
  esticavel = false,
): void {
  const linhas: CelulaDoc[][] = [];
  const passo = colunas;
  for (let i = 0; i < campos.length; i += passo) {
    const linha: CelulaDoc[] = [];
    for (let k = 0; k < passo; k++) {
      const par = campos[i + k];
      linha.push({ texto: par ? par[0] : '', rotulo: !!par });
      linha.push({
        texto: par ? textoOu(par[1]) : '',
        valor: true,
        ...(par && prefixo ? { id: idCampo(prefixo, par[0]), rotuloCampo: par[0] } : {}),
      });
    }
    linhas.push(linha);
  }
  const largura = colunas === 2 ? [0.22, 0.28, 0.22, 0.28] : [0.3, 0.7];
  doc.tabela({ colunas: largura, linhas, esticavel });
}

/** A resposta guardada, sem acento e em minúsculas — só para COMPARAR. */
function chaveResposta(v: string | null | undefined): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * As três marcas de uma resposta SIM / NÃO / N.A.
 *
 * A referência não imprime a resposta por extenso: ela marca a coluna. E a
 * quarta possibilidade — resposta que não é nenhuma das três, como "Ambiente
 * aberto" ou "Sim (RGI)" — não pode sumir: o `extra` volta para a coluna
 * OBSERVAÇÃO, porque apagar a resposta do inspetor é pior do que imprimi-la
 * fora da coluna.
 */
export function marcasSimNaoNa(resposta: string | null | undefined): {
  sim: boolean;
  nao: boolean;
  na: boolean;
  extra: string | null;
} {
  const k = chaveResposta(resposta);
  if (k === '') return { sim: false, nao: false, na: false, extra: null };
  const na = k === 'na' || k === 'n/a' || k === 'n.a.' || k.startsWith('nao aplica');
  const nao = !na && k === 'nao';
  const sim = k === 'sim' || k.startsWith('sim ');
  const conhecida = na || nao || sim;
  return { sim, nao, na, extra: conhecida ? null : String(resposta ?? '').trim() || null };
}

/** As três marcas da folha da DOCUMENTAÇÃO (Existe / Não ident. / Não aplica). */
export function marcasDocumentacao(resposta: string | null | undefined): {
  existe: boolean;
  naoIdent: boolean;
  naoAplica: boolean;
} {
  const k = chaveResposta(resposta);
  return {
    existe: k === 'existe',
    naoIdent: k.startsWith('nao ident'),
    naoAplica: k.startsWith('nao aplica'),
  };
}

/**
 * Uma coluna de marcação.
 *
 * `semDestaque` porque numa linha de três colunas duas estão sempre vazias — e
 * o vazio ali É a resposta, não uma pendência. Sem isso a prévia pintava de
 * amarelo dois terços de todo checklist respondido.
 */
function celulaMarca(marcado: boolean, id: string, rotulo: string): CelulaDoc {
  return { texto: marcado ? 'X' : '', centro: true, valor: true, semDestaque: true, id, rotuloCampo: rotulo };
}

/**
 * O exame visual, como a referência o imprime: os QUINZE itens, numerados, com
 * a marcação em SIM / NÃO / N.A. e a coluna de observação.
 *
 * O que mudou em 06/09/2026: a folha imprimia o NÚMERO do item no lugar da
 * pergunta (o formulário guarda `{ "1": "sim" }`) e escondia os itens sem
 * resposta, renumerando o resto. As duas coisas produziam um documento
 * assinado que não dizia o que foi verificado.
 */
function blocoExame(
  doc: Documento,
  titulo: string,
  exame: ExameVisual,
  prefixo = 'exame',
  nomeDoExame = 'exame',
): void {
  doc.banner(titulo);
  doc.tabela({
    compacta: true,
    colunas: [0.25, 0.25, 0.25, 0.25],
    linhas: [
      [
        { texto: 'T.A.G. / IDENTIFICAÇÃO', rotulo: true },
        { texto: textoOu(exame.tag), valor: true, id: `${prefixo}.tag`, rotuloCampo: 'T.A.G. / identificação' },
        { texto: 'Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(exame.serie), valor: true, id: `${prefixo}.serie`, rotuloCampo: 'Nº de série' },
      ],
    ],
  });

  // As três colunas marcáveis respondem a UMA pergunta, e ela é o que dá
  // sentido à marca: sem esta faixa, "X" na coluna SIM não diz se o item está
  // conforme ou se a não conformidade foi encontrada.
  doc.faixa('FOI ENCONTRADA ALGUMA NÃO CONFORMIDADE?');
  doc.tabela({
    compacta: true,
    colunas: [0.06, 0.44, 0.08, 0.08, 0.08, 0.26],
    cabecalho: ['Nº', 'ITEM DE VERIFICAÇÃO', 'SIM', 'NÃO', 'N.A.', 'OBSERVAÇÃO'],
    linhas: exame.itens.map((it, i) => {
      const m = marcasSimNaoNa(it.resposta);
      const obs = [it.observacao, m.extra].filter(Boolean).join(' · ');
      const base = `${prefixo}.item-${i + 1}`;
      return [
        { texto: String(i + 1), centro: true },
        { texto: it.titulo },
        celulaMarca(m.sim, `${base}.sim`, `${i + 1}. ${it.titulo} — SIM`),
        celulaMarca(m.nao, `${base}.nao`, `${i + 1}. ${it.titulo} — NÃO`),
        celulaMarca(m.na, `${base}.na`, `${i + 1}. ${it.titulo} — N.A.`),
        // 09/09/2026 · esta NÃO é opcional, por decisão do dono.
        //
        // Ela tem a mesma forma das observações da documentação e dos
        // checklists (resposta marcada na coluna ao lado, comentário livre), e
        // eu a havia incluído na allowlist por analogia. A allowlist autorizada
        // é só aquelas duas — e ampliar sozinho o que NÃO alerta é o tipo de
        // decisão que esconde pendência de um documento assinado.
        { texto: obs, valor: true, id: `${base}.obs`, rotuloCampo: `${i + 1}. ${it.titulo} — observação`, multilinha: true },
      ];
    }),
  });

  // ── A RESPOSTA GERAL, DERIVADA DAS LINHAS (18/09/2026) ────────────────────
  //
  // Não é campo gravado nem editável: é a leitura das marcas que ESTA folha
  // imprime — inclusive as corrigidas no documento (`valorEfetivo`). Um
  // booleano próprio poderia dizer "NÃO" com o item 3 marcado SIM ao lado.
  const efetivas = exame.itens.map((it, i) => {
    const m = marcasSimNaoNa(it.resposta);
    const base = `${prefixo}.item-${i + 1}`;
    const marcada = (col: string, auto: boolean) => doc.valorEfetivo(`${base}.${col}`, auto ? 'X' : '').trim() !== '';
    if (marcada('sim', m.sim)) return 'sim';
    if (marcada('nao', m.nao)) return 'nao';
    if (marcada('na', m.na)) return 'na';
    return '';
  });
  const nc = resultadoNcDerivado(efetivas);
  doc.tabela({
    compacta: true,
    colunas: [0.5, 0.5],
    linhas: [
      [
        { texto: 'NÃO CONFORMIDADE ENCONTRADA? (resultado dos itens)', rotulo: true },
        {
          texto: nc.resposta === 'SIM' ? `SIM — ${listaDeItens(nc.itensNc)}` : (nc.resposta ?? '—'),
          valor: true,
          semDestaque: true,
        },
      ],
    ],
  });

  doc.secao(`Conclusão técnica — ${nomeDoExame}`);
  doc.texto(textoOu(exame.conclusao, ''), {
    cor: COR.valor,
    id: `${prefixo}.conclusao`,
    rotuloCampo: 'Conclusão técnica',
  });
  doc.tabela({
    compacta: true,
    colunas: [0.3, 0.7],
    linhas: [
      [
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(exame.resultado), valor: true, id: `${prefixo}.resultado`, rotuloCampo: 'Resultado do exame' },
      ],
    ],
  });

  // As observações gerais do exame vêm do FORMULÁRIO de campo (`observacoes`).
  // O bloco as ignorava — nascia vazio por construção —, então o que o inspetor
  // escreveu no celular sumia do documento sem erro nenhum.
  doc.blocoAteOFim(
    `${prefixo}.observacoes`,
    'Observações gerais',
    'Observações gerais',
    16,
    44,
    textoOu(exame.observacoes, ''),
  );
}

/**
 * Folha de registro fotográfico — e ela SÓ EXISTE se houver foto.
 *
 * Até o hardening da Fase 11 esta função abria a folha ANTES de olhar a lista:
 * uma inspeção sem foto do exame interno saía com uma página inteira dizendo
 * "sem registro fotográfico nesta etapa". Cinco etapas sem foto viravam cinco
 * páginas vazias dentro de um documento assinado por engenheiro — e a ausência
 * de foto já está dita no corpo do exame, que é onde ela significa alguma coisa.
 *
 * A regra agora é a contagem, sem exceção: 0 fotos → 0 folhas; 1–4 → 1;
 * 5–8 → 2; 9–12 → 3. Quem distribui dentro da folha é `doc.fotos` (4 por folha,
 * §5, proporção real e `contain`); quem conta as folhas é `folhasDeFotos`.
 */
export function folhaDeFotos(doc: Documento, titulo: string, lista: FotoModelo[]): void {
  if (lista.length === 0) return;
  doc.novaFolha();
  const banner = () => doc.banner(titulo);
  banner();
  doc.fotos(lista, banner);
}

// ── 1. CAPA ─────────────────────────────────────────────────────────────────
export function folhaCapa(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.texto('Relatório de Inspeção de Segurança', {
    tamanho: FONTE.tituloDoc,
    negrito: true,
    alinhamento: 'center',
    espacoAntes: 4,
    id: 'capa.titulo',
    rotuloCampo: 'Título do documento',
  });
  doc.texto(`${textoOu(m.equipamento['TIPO DE EQUIPAMENTO'], 'Equipamento')} — NR-13`, {
    tamanho: FONTE.subtituloDoc,
    negrito: true,
    alinhamento: 'center',
    id: 'capa.subtitulo',
    rotuloCampo: 'Subtítulo do documento',
  });
  // A referência traz a Portaria logo abaixo do subtítulo; é texto PADRÃO do
  // documento (não dado do equipamento), e por isso nasce como default
  // editável — quem precisar citar outra portaria reescreve neste relatório.
  // 22/10/2026 · a redação vigente (2022), da constante central. Override já
  // digitado num rascunho continua valendo; documento emitido é arquivo.
  doc.texto(`(${NR13_PORTARIA})`, {
    tamanho: FONTE.sigla,
    italico: true,
    cor: '#6a6a6a',
    alinhamento: 'center',
    espacoAntes: 0.8,
    id: 'capa.portaria',
    rotuloCampo: 'Portaria de referência',
  });

  doc.y += 2;
  // Tabela superior da referência: quatro colunas, três linhas.
  doc.tabela({
    colunas: [0.22, 0.36, 0.14, 0.28],
    linhas: [
      [
        { texto: 'EQUIPAMENTO', rotulo: true },
        { texto: textoOu(m.equipamento['TIPO DE EQUIPAMENTO']), valor: true, id: 'capa.equipamento', rotuloCampo: 'Equipamento' },
        { texto: 'T.A.G.', rotulo: true },
        { texto: textoOu(m.tag), valor: true, id: 'capa.tag', rotuloCampo: 'T.A.G.' },
      ],
      [
        { texto: 'CLASSE DO FLUIDO', rotulo: true },
        { texto: textoOu(m.equipamento['CLASSE DO FLUIDO']), valor: true, id: 'capa.classe-do-fluido', rotuloCampo: 'Classe do fluido' },
        { texto: 'GRUPO', rotulo: true },
        { texto: textoOu(m.categoria.grupo), valor: true, id: 'capa.grupo', rotuloCampo: 'Grupo de risco' },
      ],
      [
        { texto: 'CATEGORIA DO VASO', rotulo: true },
        { texto: textoOu(m.categoria.catFinal), valor: true, id: 'capa.categoria', rotuloCampo: 'Categoria' },
        { texto: 'VALIDADE', rotulo: true },
        { texto: textoOu(m.validade), valor: true, id: 'capa.validade', rotuloCampo: 'Validade da inspeção' },
      ],
    ],
  });

  // ── A FOTO PRINCIPAL, ELÁSTICA ──────────────────────────────────────────
  //
  // A referência usa `flex: 1 1 auto` com base de 92 mm: a foto OCUPA o que
  // sobra entre as duas tabelas. Era isto que faltava — com 92 mm fixos e a
  // foto no fim da folha, a capa do Modelo Novo terminava com um terço do
  // papel em branco. Aqui a altura é calculada: o que resta até o rodapé,
  // menos a tabela de baixo (6 linhas) e os respiros.
  const ALTURA_TABELA_INFERIOR = 6 * (alturaLinha(FONTE.tabela) + 1.2) + 2;
  const disponivel = doc.espacoRestante - ALTURA_TABELA_INFERIOR - 6;
  const alturaFoto = Math.max(40, Math.min(disponivel, 150));
  doc.y += 3;
  doc.areaImagem({
    id: 'capa.foto',
    rotulo: 'Foto do equipamento (capa)',
    dataUrl: m.fotoCapa,
    altura: alturaFoto,
    convite: 'Clique para adicionar a foto do equipamento',
  });
  doc.y += 3;

  // ── BLOCO INFERIOR DE DADOS ─────────────────────────────────────────────
  doc.tabela({
    colunas: [0.26, 0.74],
    linhas: [
      [
        { texto: 'Nº DO RELATÓRIO', rotulo: true },
        { texto: textoOu(m.numeroRelatorio), valor: true, id: 'capa.n-do-relatorio', rotuloCampo: 'Nº do relatório' },
      ],
      [
        { texto: 'Nº DA A.R.T. (CREA)', rotulo: true },
        // A A.R.T. vem das Configurações do Relatório (`meta.art`) — a MESMA
        // fonte da folha de exames. Até 09/09/2026 as duas eram campos
        // documentais independentes, preenchidos à mão um por um, e podiam
        // divergir dentro do mesmo documento.
        { texto: textoOu(m.dadosInspecao.art, ''), valor: true, id: 'capa.art', rotuloCampo: 'Nº da A.R.T. (CREA)' },
      ],
      [
        { texto: 'DATA DA INSPEÇÃO', rotulo: true },
        { texto: textoOu(m.execucao ?? m.emissao), valor: true, id: 'capa.data-da-inspecao', rotuloCampo: 'Data da inspeção' },
      ],
      [
        { texto: 'SOLICITANTE / CONTRATANTE', rotulo: true },
        // O CNPJ do contratante estava cadastrado em `nr13_emp_` e não ia a
        // lugar nenhum. Num laudo, é ele que identifica quem contratou.
        {
          texto: [textoOu(m.cliente), m.clienteCnpj ? `CNPJ: ${m.clienteCnpj}` : null].filter(Boolean).join('   •   '),
          valor: true,
          id: 'capa.contratante',
          rotuloCampo: 'Solicitante / contratante',
        },
      ],
      [
        { texto: 'ENDEREÇO', rotulo: true },
        { texto: textoOu(m.clienteEndereco), valor: true, id: 'capa.endereco', rotuloCampo: 'Endereço' },
      ],
      [
        { texto: 'RESPONSÁVEL TÉCNICO', rotulo: true },
        {
          texto: [textoOu(m.responsavel.nome), `CREA: ${textoOu(m.responsavel.registro)}`].join('   •   '),
          valor: true,
          id: 'capa.responsavel',
          rotuloCampo: 'Responsável técnico e CREA',
        },
      ],
    ],
  });
}
// ── 2. SUMÁRIO / OBJETIVO / REFERÊNCIAS ─────────────────────────────────────
export function folhaSumario(
  doc: Documento,
  m: ModeloRelatorio,
  secoes: SecaoSumario[],
  paginas: Map<string, number> = new Map(),
): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('sumario');
  // 23/11/2026 · ÍNDICE pontilhado (o mesmo da caldeira, pedido do dono): número
  // e título à esquerda, pontilhado cinza claro até a página em negrito. A
  // marca d'água "NR-13" fica quase invisível por baixo e os quadradinhos
  // fecham o canto. A referência numera com o número DA SEÇÃO (7.1, 7.2…) e traz
  // a PÁGINA de cada uma — vinda da 1ª passagem do gerador.
  //
  // Objetivo, referências e escopo continuam nesta folha: o passo das linhas é
  // o que cabe sobrando ~100 mm para eles (com teto e piso).
  marcaDagua(doc.pdf, 'NR-13', CAIXA.x + CAIXA.largura / 2, (doc.y + LIMITE_CORPO) / 2, 130, 32);
  let y = tituloSumario(doc.pdf, doc.y, 'SUMÁRIO GERAL');
  const passo = Math.max(4.6, Math.min(7, (LIMITE_CORPO - 105 - y) / Math.max(1, secoes.length)));
  y = desenharIndice(
    doc.pdf,
    secoes.map((sec) => ({ numero: sec.numero, titulo: sec.titulo, pagina: paginas.get(sec.titulo) ?? null })),
    y,
    passo,
    passo < 5.6 ? 0.86 : 1,
    false,
  );
  doc.y = y + 3;

  doc.banner('1. OBJETIVO');
  // Texto PADRÃO do sistema: o usuário pode manter, reescrever ou apagar, e
  // "Restaurar automático" devolve exatamente esta redação.
  doc.texto(
    `Este relatório apresenta o resultado da ${textoOu(m.tipoInspecao, 'inspeção')} de segurança do ` +
      `equipamento ${m.tag}, realizada conforme a Norma Regulamentadora NR-13 do ${NR13_ORGAO}, ` +
      'com o objetivo de avaliar as condições de integridade e de segurança ' +
      'operacional do equipamento.',
    { id: 'objetivo.texto', rotuloCampo: 'Objetivo do relatório' },
  );

  doc.banner('2. DOCUMENTOS DE REFERÊNCIA');
  doc.tabela({
    compacta: true,
    colunas: [0.3, 0.7],
    cabecalho: ['DOCUMENTO', 'TÍTULO'],
    linhas: [
      [
        { texto: 'NR-13', rotulo: true },
        {
          texto: 'Caldeiras, Vasos de Pressão, Tubulações e Tanques Metálicos de Armazenamento',
          id: 'referencias.nr13',
          rotuloCampo: 'Referência NR-13',
        },
      ],
      [
        { texto: 'ASME VIII Div. 1', rotulo: true },
        {
          texto: 'Rules for Construction of Pressure Vessels',
          id: 'referencias.asme-viii',
          rotuloCampo: 'Referência ASME VIII',
        },
      ],
      [
        { texto: 'ABNT NBR 16035', rotulo: true },
        {
          texto: 'Vasos de pressão e trocadores de calor — Requisitos',
          id: 'referencias.abnt-16035',
          rotuloCampo: 'Referência ABNT NBR 16035',
        },
      ],
      [
        { texto: 'ASME V', rotulo: true },
        {
          texto: 'Nondestructive Examination — Ensaios não destrutivos',
          id: 'referencias.asme-v',
          rotuloCampo: 'Referência ASME V',
        },
      ],
      [
        // A quinta linha da referência é uma linha EM BRANCO, para o documento
        // que aquela inspeção usou e o sistema não conhece.
        { texto: '', valor: true, id: 'referencias.extra-doc', rotuloCampo: 'Documento de referência adicional' },
        { texto: '', valor: true, id: 'referencias.extra-titulo', rotuloCampo: 'Título do documento adicional' },
      ],
    ],
  });

  // 2.1 — o escopo daquela inspeção. Não existe fonte automática: é o que o
  // engenheiro delimita, e a referência reserva o bloco para isso.
  // O bloco do escopo deixa o canto inferior para os quadradinhos.
  doc.blocoAteOFim('escopo.texto', 'Escopo e observações da inspeção', '2.1 ESCOPO E OBSERVAÇÕES DA INSPEÇÃO', 18, 56, '', 16);
  quadradinhos(doc.pdf);
  doc.fecharSecaoElastica();
}

// ── 3. IDENTIFICAÇÃO / PLACA ────────────────────────────────────────────────
/**
 * 07/12/2026 · 3.1 CROQUI DO EQUIPAMENTO — a mesma prancha do prontuário
 * (`desenharPranchaCroqui`). Sem modelo do croqui, a seção não existe.
 */
export function folhaCroquiEquipamento(doc: Documento, m: ModeloRelatorio): void {
  if (!m.croquiEquipamento) return;
  const ref = m.croquiEquipamento.croqui.referencia;
  if (ref) {
    // Empresa e engenheiro já resolvidos (logo e rubrica do cofre), congelados no relatório.
    const eng = m.assinantes.find((a) => a.papel === 'engenheiro' && a.nome) ?? null;
    folhaPranchaDeitada(doc, m.croquiEquipamento, {
      ...ref,
      revisao: { ...ref.revisao, data: m.emissao ?? ref.revisao.data },
      empresa: { razao: m.empresa.razao, logo: m.empresa.logo },
      responsavel: eng
        ? { nome: eng.nome, funcao: eng.funcao, registro: eng.registro, rubrica: eng.rubrica, iniciais: iniciaisDe(eng.nome) }
        : null,
    });
  }
  doc.novaFolha();
  doc.banner('3.1 CROQUI DO EQUIPAMENTO');
  desenharPranchaCroqui(doc, m.croquiEquipamento, { soVistas2d: !!ref });
}

export function folhaIdentificacao(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.banner('3. IDENTIFICAÇÃO DO EQUIPAMENTO — PLACA');
  tabelaChaveValor(doc, Object.entries(m.equipamento) as [string, string | null][], 2, 'equipamento');

  doc.faixa('PRESSÕES');
  doc.tabela({
    // UMA coluna, na unidade do EQUIPAMENTO (16/09/2026). Eram quatro — MPa,
    // psi, kgf/cm² e bar —, copiadas da referência física. Ver o cabeçalho de
    // `unidadeDoEquipamento.test.ts` para o porquê da troca.
    colunas: [0.6, 0.4],
    cabecalho: ['GRANDEZA', m.unidadeLabel],
    // Pressão é campo CALCULADO, e mesmo assim recebe override: a revisão
    // integral antes da emissão é o requisito. O cálculo do sistema não muda —
    // o override vive na chave do relatório e só altera o que este documento
    // imprime.
    //
    // O `id` do override perdeu o sufixo de unidade e virou `pressoes.<rótulo>`.
    // É mudança DELIBERADA: um override digitado na coluna kgf valia 22,43, e
    // reaproveitá-lo numa célula que agora imprime MPa poria 22,43 MPa no
    // papel — dez vezes a pressão real, num documento assinado. Override antigo
    // fica inerte e a célula volta ao valor calculado, que é o certo.
    linhas: m.pressoes.map((p) => [
      { texto: p.rotulo, rotulo: true },
      { texto: textoOu(p.valor), centro: true, valor: true, id: idCampo('pressoes', p.rotulo), rotuloCampo: `${p.rotulo} (${m.unidadeLabel})` },
    ]),
  });

  doc.faixa('DATAS');
  doc.tabela({
    colunas: [0.25, 0.25, 0.25, 0.25],
    linhas: [
      [
        { texto: 'EXECUÇÃO DA INSPEÇÃO', rotulo: true },
        { texto: textoOu(m.execucao), valor: true, id: 'datas.execucao', rotuloCampo: 'Execução da inspeção' },
        { texto: 'VALIDADE DA INSPEÇÃO', rotulo: true },
        { texto: textoOu(m.validade), valor: true, id: 'datas.validade', rotuloCampo: 'Validade da inspeção' },
      ],
    ],
  });

  blocoPlaca(doc, m);
}

/** Altura reservada à placa — a mesma `.foto-larga` da referência (62mm). */
export const ALTURA_PLACA = 62;

/**
 * A placa de identificação: a FOTO REAL quando existe, a RECONSTRUÍDA quando não.
 *
 * A foto prevalece porque ela é o equipamento; a reconstrução é a leitura que o
 * sistema faz da ficha. Quando as duas existissem juntas, a foto é a que um
 * fiscal confere.
 */
export function blocoPlaca(
  doc: Documento,
  m: ModeloRelatorio,
  /** Caldeira (23/11/2026): fileiras próprias. Ausente = a placa de sempre (vaso/autoclave). */
  fileirasProntas?: FileiraPlaca[],
): void {
  doc.faixa('PLACA DE IDENTIFICAÇÃO');
  doc.secao('Registro fotográfico da placa de identificação');
  doc.garantirEspaco(ALTURA_PLACA + 2);

  // A placa é a ÚLTIMA coisa da folha 3, então o que sobra abaixo dela é o
  // fim do papel. Desenhá-la colada no topo desse espaço deixava um vazio de
  // vários centímetros embaixo — o defeito que o dono apontou. Ela agora ocupa
  // até 80% do espaço livre (nunca menos que a altura clássica de 62 mm) e
  // fica CENTRADA no que restou.
  const livre = LIMITE_CORPO - doc.y;
  const altura = Math.max(ALTURA_PLACA, Math.min(livre - 4, livre * 0.8));
  const topo = doc.y + Math.max(0, (livre - altura) / 2);

  if (m.placaReal) {
    // `foto` já encaixa DENTRO do quadro mantendo a proporção medida — é o
    // "contain" pedido, e é o que impede a placa de sair esticada.
    foto(doc.pdf, m.placaReal.dataUrl, { x: CAIXA.x, y: topo, largura: CAIXA.largura, altura }, m.placaReal.proporcao);
  } else {
    // A placa reconstruída tem a PROPORÇÃO da referência: a largura sai da
    // altura, não da largura do papel. Esticá-la de margem a margem produzia
    // uma faixa achatada que não se parece com placa de equipamento nenhuma.
    const larguraPlaca = Math.min(CAIXA.largura * 0.86, altura * PROPORCAO_PLACA);
    desenharPlacaReconstruida(doc, m, topo, altura, larguraPlaca, fileirasProntas);
  }

  // A ÁREA INTEIRA da placa é clicável (13D-bis, tipo imagem): o usuário troca
  // a placa reconstruída por uma foto clicando NELA, dentro do documento, em
  // vez de procurar um botão na barra do topo. "Remover imagem" devolve a
  // reconstrução — ela é o padrão, não um vazio.
  doc.anotarCampo(
    'placa.foto',
    'Foto da placa de identificação',
    m.placaReal ? '(imagem)' : '',
    m.placaReal ? '(imagem)' : '',
    false,
    { x: CAIXA.x, y: topo, larg: CAIXA.largura, alt: altura },
    'imagem',
  );
  doc.y = topo + altura;
}

/**
 * A placa RECONSTRUÍDA — desenhada, não fotografada.
 *
 * Texto, linhas e moldura em vetor: é o mesmo motor que desenha o resto do
 * documento, então a placa fica selecionável e nítida em qualquer zoom. Nenhum
 * dado é inventado: campo sem valor na ficha sai com o travessão do documento.
 *
 * ## O modelo (08/09/2026)
 *
 * Segue a referência que o dono mandou: logo da empresa no canto, título
 * centrado, fio de separação, e daí para baixo QUADROS com o valor grande
 * dentro e o nome do campo pequeno **por fora, embaixo**. É como uma placa de
 * equipamento é lida — o valor primeiro, o rótulo depois, se preciso.
 *
 * A versão anterior era uma grade `RÓTULO | valor` de duas colunas: informação
 * certa, aparência de planilha. As duas pressões viraram mini-tabelas de três
 * unidades (MPa · psi · kgf/cm²), que é como a placa física as traz, e a
 * CATEGORIA ganhou um quadro alto no fim.
 *
 * A largura sai da ALTURA disponível, pela proporção da referência
 * (`PROPORCAO_PLACA`): esticar a placa até a largura do papel produziria uma
 * faixa achatada que não se parece com placa nenhuma.
 */
function desenharPlacaReconstruida(
  doc: Documento,
  m: ModeloRelatorio,
  topo: number,
  alturaTotal: number,
  largura: number,
  fileirasProntas?: FileiraPlaca[],
): void {
  const fileiras = fileirasProntas ?? layoutDaPlaca(
    m.equipamento,
    m.pressoes,
    { execucao: m.execucao, validade: m.validade },
    m.unidadeLabel,
  );
  const x = CAIXA.x + (CAIXA.largura - largura) / 2;
  const y0 = topo;

  // Moldura externa grossa — é o corpo da placa.
  doc.pdf.setDrawColor(COR.texto);
  doc.pdf.setLineWidth(1.0 * PT);
  doc.pdf.rect(x, y0, largura, alturaTotal);

  const pad = Math.min(4, largura * 0.03);
  const xi = x + pad;
  const larguraUtil = largura - pad * 2;

  // ── CABEÇALHO: logo + título + fio ────────────────────────────────────────
  const alturaCab = Math.max(9, alturaTotal * 0.085);
  if (m.empresa?.logo) {
    try {
      imagemEncaixada(
        doc.pdf,
        m.empresa.logo,
        { x: xi, y: y0 + pad * 0.6, largura: larguraUtil * 0.17, altura: alturaCab * 0.8 },
        { alinhamento: 'left' },
      );
    } catch {
      // Logo ilegível não impede a placa de sair.
    }
  }
  doc.pdf.setFont(FAMILIA, 'bold');
  doc.pdf.setFontSize(FONTE.banner);
  doc.pdf.setTextColor(COR.texto);
  doc.pdf.text('PLACA DE IDENTIFICAÇÃO', x + largura / 2, y0 + alturaCab * 0.72, { align: 'center' });
  doc.pdf.setDrawColor(COR.texto);
  doc.pdf.setLineWidth(BORDA_FINA);
  doc.pdf.line(xi, y0 + alturaCab + 1, xi + larguraUtil, y0 + alturaCab + 1);

  // ── FIEIRAS ───────────────────────────────────────────────────────────────
  // Cada fieira é (quadro + rótulo embaixo). O peso da CATEGORIA é maior: ela
  // é o campo pelo qual um fiscal procura a placa.
  const unidades = fileiras.reduce((t, f) => t + (f.fator ?? 1), 0);
  const disponivel = alturaTotal - alturaCab - pad * 2 - 1;
  const alturaUnidade = disponivel / unidades;
  const alturaRotulo = Math.min(3.6, alturaUnidade * 0.34);
  const gap = Math.min(1.4, alturaUnidade * 0.12);

  let y = y0 + alturaCab + 1 + pad * 0.6;
  fileiras.forEach((fileira) => {
    const alturaFileira = alturaUnidade * (fileira.fator ?? 1);
    const alturaQuadro = alturaFileira - alturaRotulo - gap;
    let cx = xi;
    fileira.celulas.forEach((cel) => {
      const larguraCel = larguraUtil * cel.peso;
      // Espaço entre quadros vizinhos da mesma fieira, como na referência.
      const vao = fileira.celulas.length > 1 ? 1.6 : 0;
      const larg = larguraCel - (fileira.celulas.length > 1 ? vao : 0);

      if (cel.tipo === 'pressao') {
        desenharPressaoDaPlaca(doc, cel, cx, y, larg, alturaQuadro);
      } else {
        doc.pdf.setDrawColor(COR.texto);
        doc.pdf.setLineWidth(BORDA_FINA);
        doc.pdf.rect(cx, y, larg, alturaQuadro);

        // A placa é DESENHADA à mão (não é tabela), então o override e a caixa
        // clicável vêm por `campoLivre`. Ela é reconstrução da ficha: corrigir
        // o texto aqui é justamente o caso de uso — a placa física pode dizer
        // outra coisa do que o cadastro.
        const valor = doc.campoLivre(
          idCampo('placa', cel.rotulo),
          `Placa — ${cel.rotulo}`,
          textoOu(cel.valor),
          { x: cx, y, larg, alt: alturaQuadro },
        );
        doc.pdf.setFont(FAMILIA, 'bold');
        doc.pdf.setFontSize(tamanhoDoValorDaPlaca(doc, valor, larg, alturaQuadro, (fileira.fator ?? 1) > 2));
        doc.pdf.setTextColor(COR.texto);
        doc.pdf.text(valor, cx + larg / 2, y + alturaQuadro * 0.5 + alturaQuadro * 0.16, {
          align: 'center',
          maxWidth: larg - 3,
        });
      }

      // O RÓTULO, pequeno, por FORA do quadro — a marca do modelo.
      doc.pdf.setFont(FAMILIA, 'normal');
      doc.pdf.setFontSize(FONTE.nota - 0.5);
      doc.pdf.setTextColor(COR.rotuloDiscreto);
      doc.pdf.text(cel.rotulo, cx + larg / 2, y + alturaQuadro + alturaRotulo * 0.8, {
        align: 'center',
        maxWidth: larguraCel,
      });

      cx += larguraCel;
    });
    y += alturaFileira;
  });
}

/**
 * O corpo do valor dentro do quadro da placa.
 *
 * O valor é o que se lê de longe, então ele começa grande e só encolhe se não
 * couber — nome de fabricante longo não pode vazar do quadro nem virar duas
 * linhas amassadas.
 */
function tamanhoDoValorDaPlaca(
  doc: Documento,
  texto: string,
  largura: number,
  altura: number,
  alta: boolean,
): number {
  const teto = alta ? 20 : Math.min(13, altura / PT * 0.62);
  for (let pt = teto; pt > 6; pt -= 0.5) {
    doc.pdf.setFont(FAMILIA, 'bold');
    doc.pdf.setFontSize(pt);
    if (doc.pdf.getTextWidth(texto) <= largura - 3) return pt;
  }
  return 6;
}

/** O bloco de uma pressão: cabeçalho de unidades + os três valores. */
function desenharPressaoDaPlaca(
  doc: Documento,
  cel: { colunas: { unidade: string; valor: string | null }[] },
  x: number,
  y: number,
  largura: number,
  altura: number,
): void {
  const alturaCab = altura * 0.46;
  const col = largura / cel.colunas.length;

  doc.pdf.setFillColor(COR.fundoCabecalhoTabela);
  doc.pdf.rect(x, y, largura, alturaCab, 'F');
  doc.pdf.setDrawColor(COR.texto);
  doc.pdf.setLineWidth(BORDA_FINA);
  doc.pdf.rect(x, y, largura, altura);
  doc.pdf.line(x, y + alturaCab, x + largura, y + alturaCab);

  cel.colunas.forEach((c, i) => {
    const cx = x + i * col;
    if (i > 0) doc.pdf.line(cx, y, cx, y + altura);
    doc.pdf.setFont(FAMILIA, 'bold');
    doc.pdf.setFontSize(FONTE.nota);
    doc.pdf.setTextColor(COR.texto);
    doc.pdf.text(c.unidade, cx + col / 2, y + alturaCab * 0.72, { align: 'center', maxWidth: col - 1 });
    doc.pdf.setFontSize(Math.min(FONTE.tabela + 1, (altura - alturaCab) / PT * 0.62));
    doc.pdf.text(textoOu(c.valor), cx + col / 2, y + alturaCab + (altura - alturaCab) * 0.72, {
      align: 'center',
      maxWidth: col - 1,
    });
  });
}

// ── 4. CATEGORIZAÇÃO DE RISCO ───────────────────────────────────────────────
/**
 * A MATRIZ do subitem 13.5.1.1 (Tabela 1) — a tabela da norma, como a referência a imprime.
 *
 * Ela é a NORMA impressa, não uma conta: as cinco faixas de P.V. e as quatro
 * classes de fluido são texto fixo do regulamento. A categoria do equipamento
 * continua vindo de `calc/categoria.ts`; esta tabela só mostra ao leitor de
 * onde ela saiu.
 */
const MATRIZ_13512: { classe: string; itens: string[]; categorias: string[] }[] = [
  {
    classe: 'A',
    itens: [
      'Fluido inflamável, combustível com temperatura igual ou superior a 200 °C',
      'Tóxico com limite de tolerância ≤ 20 ppm',
      'Hidrogênio',
      'Acetileno',
    ],
    categorias: ['I', 'I', 'II', 'III', 'III'],
  },
  {
    classe: 'B',
    itens: ['Combustível com temperatura menor que 200 °C', 'Tóxico com limite de tolerância > 20 ppm'],
    categorias: ['I', 'II', 'III', 'IV', 'IV'],
  },
  {
    classe: 'C',
    itens: ['Vapor de água', 'Gases asfixiantes simples', 'Ar comprimido'],
    categorias: ['I', 'II', 'III', 'IV', 'V'],
  },
  { classe: 'D', itens: ['Outro fluido'], categorias: ['II', 'III', 'IV', 'V', 'V'] },
];

// As cinco faixas de P.V. da Tabela 1 (subitem 13.5.1.1): o NÚMERO do grupo em cima, os
// limites embaixo, em corpo menor — como na referência.
const FAIXAS_PV = [['P.V ≥ 100'], ['P.V < 100', 'P.V ≥ 30'], ['P.V < 30', 'P.V ≥ 2,5'], ['P.V < 2,5', 'P.V ≥ 1'], ['P.V < 1']];

/**
 * A MATRIZ da Tabela 1 (subitem 13.5.1.1), desenhada à mão — e com os TRÊS realces.
 *
 * ## Por que não é `doc.tabela`
 *
 * A referência traz um cabeçalho em dois níveis ("GRUPO POTENCIAL DE RISCO"
 * abrangendo as cinco colunas, e sob ele o número do grupo com a sua faixa),
 * uma faixa "CATEGORIAS" mesclada, e a coluna da classe com a letra em cima da
 * lista de fluidos. Nada disso cabe numa grade de células iguais.
 *
 * ## Os três realces, e por que são dois tons
 *
 * O amarelo aqui não é decoração: ele mostra **como a categoria foi obtida**.
 * A linha da classe e a coluna do grupo são as duas ENTRADAS da consulta e
 * levam o tom suave; a célula onde elas se cruzam é o RESULTADO e leva o tom
 * âmbar, com borda. Pintar tudo do mesmo tom faria a resposta desaparecer no
 * meio do caminho que leva até ela.
 *
 * A matriz continua sendo a NORMA impressa: nada aqui calcula. `classe` e
 * `grupo` chegam prontos de `calc/categoria.ts`, e quando não há categorização
 * salva os dois vêm nulos e a tabela sai sem realce nenhum — nunca com um
 * palpite.
 */
/**
 * "SIM" / "NÃO" a partir do rótulo de enquadramento, para o campo `P.V. > 8`.
 *
 * Apresentação, não conta: quem decide o enquadramento é `calc/categoria.ts`
 * (base kPa × m³ > 8, §4 do CLAUDE.md), e o modelo já entrega a decisão pronta
 * em `aplicaNr13`. Aqui ela só é dita na forma que aquele campo pede. Sem
 * categorização salva o valor é ausente, e ausente continua ausente.
 */
function simNaoDoEnquadramento(rotulo: string | null): string {
  const t = (rotulo ?? '').trim();
  if (t === '' || t === '—') return '—';
  return /^não/i.test(t) ? 'NÃO' : 'SIM';
}

export function matrizCategorizacao(doc: Documento, classe: string | null, grupo: string | null): void {
  const larguraClasse = CAIXA.largura * 0.4;
  const larguraGrupo = (CAIXA.largura - larguraClasse) / 5;
  const iGrupo = grupo && /^[1-5]$/.test(grupo.trim()) ? Number(grupo.trim()) - 1 : -1;
  // O modelo entrega "Classe A" (é o rótulo que a folha de identificação
  // imprime), não a letra solta. Comparar o texto inteiro com 'A' não casava
  // com nada, e a linha da classe saía sem realce enquanto a coluna do grupo
  // acendia — o cruzamento ficava sem uma das duas entradas.
  const letra = /\b([A-D])\b/.exec((classe ?? '').trim().toUpperCase())?.[1] ?? '';

  const px = (t: number) => t * PT;
  const alturaTopo = 5.2;
  const alturaSub = 11.2;
  const alturaCategorias = 4.8;
  const alturaCab = alturaTopo + alturaSub + alturaCategorias;
  const alturaLinhaClasse = (n: number) => Math.max(13, 7 + n * 3.6);
  const alturaCorpo = MATRIZ_13512.reduce((s, l) => s + alturaLinhaClasse(l.itens.length), 0);

  doc.garantirEspaco(alturaCab + alturaCorpo);
  const x0 = CAIXA.x;
  const yTopoMatriz = doc.y;
  let y = yTopoMatriz;
  // A geometria da célula do RESULTADO, guardada para o corredor âmbar ser
  // traçado depois de toda a matriz — desenhado durante o laço, ele seria
  // coberto pelo preenchimento branco das linhas seguintes.
  // Caixa mutável, e não um `let`: o TypeScript não segue atribuição feita
  // dentro de callback e estreitaria o tipo para `never` na leitura de baixo.
  const alvo: { cel: { x: number; y: number; alt: number } | null } = { cel: null };
  const xGrupo = (i: number) => x0 + larguraClasse + i * larguraGrupo;

  doc.pdf.setLineWidth(BORDA_FINA);
  doc.pdf.setDrawColor(COR.bordaTabela);

  // ── Cabeçalho, nível 1: a coluna da classe (alta, atravessa os 3 níveis) e
  //    a faixa "GRUPO POTENCIAL DE RISCO" sobre as cinco colunas.
  doc.pdf.setFillColor(COR.fundoRotulo);
  doc.pdf.rect(x0, y, larguraClasse, alturaCab, 'FD');
  doc.pdf.rect(x0 + larguraClasse, y, larguraGrupo * 5, alturaTopo, 'FD');
  doc.pdf.setFont(FAMILIA, 'bold');
  doc.pdf.setFontSize(FONTE.nota);
  doc.pdf.setTextColor(COR.texto);
  doc.pdf.text('GRUPO POTENCIAL DE RISCO', x0 + larguraClasse + (larguraGrupo * 5) / 2, y + alturaTopo * 0.72, {
    align: 'center',
  });

  doc.pdf.setFontSize(FONTE.tabela);
  doc.pdf.setTextColor(COR.valor);
  doc.pdf.text('CLASSE DE FLUIDO', x0 + larguraClasse / 2, y + alturaCab * 0.42, { align: 'center' });
  doc.pdf.setFont(FAMILIA, 'italic');
  doc.pdf.setFontSize(FONTE.nota);
  doc.pdf.setTextColor(COR.nota);
  doc.pdf.text('(CORPO / TUBO)', x0 + larguraClasse / 2, y + alturaCab * 0.42 + 3.4, { align: 'center' });

  // ── Cabeçalho, nível 2: número do grupo + faixa de P.V. A coluna do grupo
  //    CALCULADO é a que acende — é uma das duas entradas da consulta.
  FAIXAS_PV.forEach((faixa, i) => {
    const x = xGrupo(i);
    const aceso = i === iGrupo;
    // Tom SUAVE: o cabeçalho do grupo é uma ENTRADA da consulta, não a
    // resposta. O âmbar forte fica reservado ao cruzamento, senão dois lugares
    // da matriz disputam o olho com a mesma intensidade.
    doc.pdf.setFillColor(aceso ? COR.fundoRealceSuave : COR.fundoRotulo);
    doc.pdf.setDrawColor(aceso ? COR.bordaRealce : COR.bordaTabela);
    doc.pdf.setLineWidth(aceso ? BORDA_FINA * 2 : BORDA_FINA);
    doc.pdf.rect(x, y + alturaTopo, larguraGrupo, alturaSub, 'FD');
    doc.pdf.setLineWidth(BORDA_FINA);
    doc.pdf.setDrawColor(COR.bordaTabela);

    doc.pdf.setFont(FAMILIA, 'bold');
    doc.pdf.setFontSize(FONTE.tabela);
    doc.pdf.setTextColor(aceso ? COR.textoRealce : COR.texto);
    doc.pdf.text(String(i + 1), x + larguraGrupo / 2, y + alturaTopo + 3.8, { align: 'center' });
    doc.pdf.setFont(FAMILIA, 'normal');
    doc.pdf.setFontSize(FONTE.nota);
    doc.pdf.setTextColor(aceso ? COR.textoRealce : COR.nota);
    faixa.forEach((l, k) => {
      doc.pdf.text(l, x + larguraGrupo / 2, y + alturaTopo + 7.6 + k * 3.1, { align: 'center' });
    });
  });

  // ── Cabeçalho, nível 3: a faixa "CATEGORIAS", mesclada sobre as 5 colunas.
  doc.pdf.setFillColor(COR.fundoRotulo);
  doc.pdf.rect(x0 + larguraClasse, y + alturaTopo + alturaSub, larguraGrupo * 5, alturaCategorias, 'FD');
  doc.pdf.setFont(FAMILIA, 'bold');
  doc.pdf.setFontSize(FONTE.nota);
  doc.pdf.setTextColor(COR.texto);
  doc.pdf.text(
    'CATEGORIAS',
    x0 + larguraClasse + (larguraGrupo * 5) / 2,
    y + alturaTopo + alturaSub + alturaCategorias * 0.72,
    { align: 'center' },
  );

  y += alturaCab;

  // ── Corpo: uma faixa por classe de fluido.
  for (const linha of MATRIZ_13512) {
    const alt = alturaLinhaClasse(linha.itens.length);
    const daClasse = linha.classe === letra;

    // A célula da CLASSE — a segunda entrada da consulta.
    doc.pdf.setFillColor(daClasse ? COR.fundoRealceSuave : '#ffffff');
    doc.pdf.setDrawColor(daClasse ? COR.bordaRealce : COR.bordaTabela);
    doc.pdf.setLineWidth(daClasse ? BORDA_FINA * 2 : BORDA_FINA);
    doc.pdf.rect(x0, y, larguraClasse, alt, 'FD');
    doc.pdf.setLineWidth(BORDA_FINA);
    doc.pdf.setDrawColor(COR.bordaTabela);

    doc.pdf.setFont(FAMILIA, 'bold');
    doc.pdf.setFontSize(FONTE.tabela);
    doc.pdf.setTextColor(daClasse ? COR.textoRealce : COR.texto);
    doc.pdf.text(linha.classe, x0 + 2.2, y + 4.2);
    doc.pdf.setFont(FAMILIA, 'normal');
    doc.pdf.setFontSize(FONTE.nota);
    doc.pdf.setTextColor(daClasse ? COR.textoRealce : COR.nota);
    linha.itens.forEach((it, k) => {
      const partes = doc.pdf.splitTextToSize(`- ${it}`, larguraClasse - 5) as string[];
      doc.pdf.text(partes[0], x0 + 3, y + 8.2 + k * 3.6);
    });

    // As cinco categorias. A do CRUZAMENTO é o resultado: tom âmbar e borda.
    //
    // 08/09/2026 · SÓ O CRUZAMENTO ACENDE. Antes a linha inteira da classe e a
    // coluna inteira do grupo saíam pintadas de amarelo-claro: onze células
    // acesas numa matriz de vinte, e o olho não achava a resposta no meio
    // delas. O que liga as duas entradas ao resultado agora é o CORREDOR
    // desenhado abaixo — linha, não preenchimento.
    linha.categorias.forEach((cat, i) => {
      const x = xGrupo(i);
      const cruzamento = daClasse && i === iGrupo;
      doc.pdf.setFillColor(cruzamento ? COR.fundoRealce : '#ffffff');
      doc.pdf.setDrawColor(cruzamento ? COR.bordaRealce : COR.bordaTabela);
      doc.pdf.setLineWidth(cruzamento ? BORDA_FINA * 2.5 : BORDA_FINA);
      doc.pdf.rect(x, y, larguraGrupo, alt, 'FD');
      doc.pdf.setLineWidth(BORDA_FINA);
      doc.pdf.setDrawColor(COR.bordaTabela);

      doc.pdf.setFont(FAMILIA, cruzamento ? 'bold' : 'normal');
      doc.pdf.setFontSize(cruzamento ? FONTE.base : FONTE.tabela);
      doc.pdf.setTextColor(cruzamento ? COR.textoRealce : COR.texto);
      doc.pdf.text(cat, x + larguraGrupo / 2, y + alt / 2 + px(cruzamento ? 3.6 : 3), { align: 'center' });

      if (cruzamento) alvo.cel = { x, y, alt };
    });

    y += alt;
  }

  // ── O CORREDOR ÂMBAR ──────────────────────────────────────────────────────
  //
  // A ligação visual entre as duas entradas da consulta e a resposta. São as
  // BORDAS do caminho que acendem — a faixa horizontal da linha da classe, da
  // célula da classe até o resultado, e a faixa vertical da coluna do grupo, do
  // cabeçalho até o resultado.
  //
  // Por que as bordas e não uma seta pelo meio: uma linha traçada no centro da
  // coluna passaria por cima das letras das outras categorias, riscando "I",
  // "II", "III" pelo caminho. Pela borda ela conduz o olho sem tocar em texto
  // nenhum, e some quando o documento é impresso em preto e branco sem virar
  // uma tarja sobre a tabela.
  //
  // Só é desenhado quando as DUAS entradas existem: meia consulta não tem
  // caminho, e uma linha partindo para lugar nenhum afirmaria um resultado que
  // o sistema não calculou.
  const cel = alvo.cel;
  if (cel && iGrupo >= 0 && letra !== '') {
    doc.pdf.setDrawColor(COR.bordaRealce);
    doc.pdf.setLineWidth(BORDA_FINA * 1.6);
    // Horizontal: da borda direita da célula da classe até o resultado.
    const xIni = x0 + larguraClasse;
    doc.pdf.line(xIni, cel.y, cel.x, cel.y);
    doc.pdf.line(xIni, cel.y + cel.alt, cel.x, cel.y + cel.alt);
    // Vertical: do fim do cabeçalho (abaixo da faixa CATEGORIAS) até o topo do
    // resultado. Se o resultado é a primeira classe, os dois pontos coincidem e
    // não há trecho a desenhar.
    const yIni = yTopoMatriz + alturaCab;
    if (cel.y > yIni + 0.2) {
      doc.pdf.line(cel.x, yIni, cel.x, cel.y);
      doc.pdf.line(cel.x + larguraGrupo, yIni, cel.x + larguraGrupo, cel.y);
    }
    doc.pdf.setLineWidth(BORDA_FINA);
    doc.pdf.setDrawColor(COR.bordaTabela);
  }

  doc.y = y;
}

export function folhaCategorizacao(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.banner('4. CATEGORIZAÇÃO DE RISCO');
  doc.texto(`Classificação do vaso de pressão conforme o subitem ${NR13_ITENS.categoriaVaso} da NR-13.`, {
    tamanho: FONTE.nota,
    cor: COR.nota,
    espacoAntes: 1,
  });

  // ── O RESUMO, em pílulas ──────────────────────────────────────────────────
  // Era uma grade de 20 células coladas, com o mesmo peso visual em rótulo e
  // valor: dez campos assim viram planilha, e a resposta da folha (classe,
  // grupo, categoria) ficava indistinguível das entradas da conta. Agora cada
  // campo é uma caixa própria, rótulo pequeno e valor em azul ao lado — e os
  // três RESULTADOS ganham uma fileira só deles, em âmbar.
  const c = m.categorizacaoFolha;
  doc.y += 1.5;
  doc.pilulas([
    [
      { rotulo: 'Fluido de trabalho', valor: textoOu(c.fluidoTrabalho), id: 'categoria.fluido-trabalho', rotuloCampo: 'Fluido de trabalho' },
      { rotulo: 'Código de projeto', valor: textoOu(c.codigoProjeto), id: 'categoria.codigo-projeto', rotuloCampo: 'Código de projeto' },
    ],
    [
      { rotulo: 'Pressão máx. admissível (PMTA)', valor: textoOu(c.pmta), id: 'categoria.pmta', rotuloCampo: 'PMTA na categorização' },
      { rotulo: 'Volume geométrico', valor: textoOu(c.volumeGeometrico), id: 'categoria.volume', rotuloCampo: 'Volume geométrico' },
    ],
    [
      { rotulo: 'Produto P.V. (kPa × m³)', valor: textoOu(m.categorizacaoDetalhe.pvKpa), id: 'categoria.pv-kpa', rotuloCampo: 'Produto P.V. (kPa × m³)' },
      // A referência traz DOIS campos a partir do mesmo enquadramento: a
      // resposta da comparação (`P.V > 8`) e a sua consequência (`NR-13 deve
      // ser aplicada?`). O dado é um só — `cat.isEnquadrado` —, e cada campo
      // apresenta a sua face dele. Nada é recalculado nem inventado aqui.
      { rotulo: 'P.V. > 8 (kPa × m³)', valor: simNaoDoEnquadramento(c.aplicaNr13), id: 'categoria.aplica-nr13', rotuloCampo: 'P.V. > 8 (kPa × m³)?' },
    ],
    [
      { rotulo: 'Produto P.V. para risco (MPa × m³)', valor: textoOu(m.categorizacaoDetalhe.pvMpa), id: 'categoria.pv-mpa', rotuloCampo: 'Produto P.V. para risco (MPa × m³)' },
      { rotulo: 'NR-13 deve ser aplicada?', valor: textoOu(c.aplicaNr13), id: 'categoria.nr13-aplicada', rotuloCampo: 'NR-13 deve ser aplicada?' },
    ],
    [
      { rotulo: 'Classe do fluido', valor: textoOu(m.equipamento['CLASSE DO FLUIDO']), id: 'categoria.classe-do-fluido', rotuloCampo: 'Classe do fluido', destaque: true },
      { rotulo: 'Grupo potencial de risco', valor: textoOu(m.categoria.grupo), id: 'categoria.grupo', rotuloCampo: 'Grupo de potencial de risco', destaque: true },
      { rotulo: 'Categoria do vaso', valor: textoOu(m.categoria.catFinal), id: 'categoria.categoria', rotuloCampo: 'Categoria do equipamento', destaque: true },
    ],
  ]);

  // 23/11/2026 · vaso NÃO CATEGORIZADO: o motivo em vermelho (13.2.1 b/c).
  if (m.categoria.naoCategorizado) {
    doc.y += 2;
    doc.texto(m.categoria.naoCategorizado, {
      cor: COR.textoAbaixoMinima,
      negrito: true,
      id: 'categoria.nao-categorizado',
      rotuloCampo: 'Equipamento não categorizado — motivo',
    });
  }

  doc.y += 3.4;
  doc.texto(`Matriz de categoria conforme a Tabela 1 do subitem ${NR13_ITENS.categoriaVaso} da NR-13.`, {
    tamanho: FONTE.nota,
    cor: COR.nota,
  });
  doc.y += 1.4;
  // Não categorizado: a matriz sai SEM célula destacada — destacar "V" afirmaria
  // uma categoria que o vaso não tem (23/11/2026).
  matrizCategorizacao(doc, m.equipamento['CLASSE DO FLUIDO'], m.categoria.naoCategorizado ? null : m.categoria.grupo);

  doc.y += 3.4;
  doc.faixa('OPERAÇÃO DO VASO DE PRESSÃO');
  doc.y += 1.5;
  // A mesma pílula do resumo: a faixa de baixo tem de parecer parte da folha,
  // não um bloco de outra tabela colado no pé.
  doc.pilulas([
    [
      { rotulo: 'Categoria do vaso', valor: textoOu(m.categoria.catFinal), id: 'categoria.operacao-categoria', rotuloCampo: 'Categoria do vaso (operação)' },
      { rotulo: 'É obrigatório operador treinado (anexo I-B)?', valor: textoOu(c.operadorTreinado), id: 'categoria.operador-treinado', rotuloCampo: 'Operador treinado obrigatório?' },
    ],
  ]);

  doc.texto(
    `A categorização segue o subitem ${NR13_ITENS.categoriaVaso} da NR-13 (classes em 13.5.1.1.1, grupos em 13.5.1.1.3 e Tabela 1): o grupo de potencial de risco resulta do ` +
      'produto pressão × volume, e a categoria, do cruzamento desse grupo com a classe do fluido.',
    { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 2, id: 'categoria.nota', rotuloCampo: 'Nota da categorização' },
  );

  // O bloco de observações é o ÚLTIMO da folha e cresce até o fim dela. A
  // referência reserva um retângulo grande para ele; deixá-lo do tamanho de
  // uma linha era o que deixava um terço da folha 4 em branco.
  doc.blocoAteOFim('categoria.observacoes', 'Observações sobre a categorização', 'Observações sobre a categorização');
}

// ── 5. DADOS TÉCNICOS / PRONTUÁRIO ──────────────────────────────────────────
export function folhaDadosTecnicos(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('prontuario');
  doc.banner('5. DADOS TÉCNICOS DO EQUIPAMENTO — PRONTUÁRIO');

  doc.faixa('DADOS GERAIS');
  tabelaChaveValor(
    doc,
    [
      ['CONTRATANTE', m.prontuario.contratante],
      ['ENDEREÇO', m.prontuario.endereco],
      // Telefone e e-mail do cliente entram AQUI, e não na capa: a referência
      // não tem linha de contato na capa, e criar uma seria inventar seção
      // para encaixar dado. Esta folha já é o bloco do contratante.
      ['TELEFONE / E-MAIL', m.clienteContato],
    ],
    1,
    'prontuario',
    true,
  );

  doc.faixa('ASPECTOS CONSTRUTIVOS');
  tabelaChaveValor(
    doc,
    [
      ['MATERIAL DO CORPO', m.prontuario.materialCorpo],
      ['TIPO DE CONSTRUÇÃO', m.prontuario.tipoConstrucao],
      ['MATERIAL DO TAMPO 1', m.prontuario.materialTampo1],
      ['MATERIAL DO TAMPO 2', m.prontuario.materialTampo2],
      ['VOLUME (m³)', m.prontuario.volume],
      ['PRESSÃO DE PROJETO', m.prontuario.pressaoProjeto],
      ['MARGEM DE CORROSÃO (mm)', m.prontuario.margemCorrosao],
      ['TEMPERATURA DE PROJETO (°C)', m.prontuario.temperaturaProjeto],
    ],
    2,
    'prontuario',
    true,
  );
  doc.tabela({
    colunas: [0.3, 0.7],
    linhas: [
      [
        { texto: 'DESCRIÇÃO RESUMIDA', rotulo: true },
        {
          texto: textoOu(m.prontuario.descricaoResumida),
          valor: true,
          id: 'prontuario.descricao-resumida',
          rotuloCampo: 'Descrição resumida',
          multilinha: true,
        },
      ],
    ],
  });

  // ASPECTOS OPERACIONAIS — na UNIDADE DO EQUIPAMENTO (16/09/2026). Eram três
  // colunas (MPa · psi · kgf/cm²), as unidades da referência.
  doc.faixa('ASPECTOS OPERACIONAIS');
  doc.tabela({
    esticavel: true,
    colunas: [0.6, 0.4],
    cabecalho: ['GRANDEZA', m.unidadeLabel],
    linhas: m.operacionais.map((o) => [
      { texto: o.rotulo, rotulo: true },
      { texto: textoOu(o.valor), centro: true, valor: true, id: idCampo('operacionais', o.rotulo), rotuloCampo: `${o.rotulo} (${m.unidadeLabel})` },
    ]),
  });
  doc.texto(
    'Legenda: PMO — Pressão Máxima de Operação · PMTA — Pressão Máxima de Trabalho Admissível · ' +
      'PTH — Pressão de Teste Hidrostático.',
    { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 1.2, id: 'prontuario.legenda', rotuloCampo: 'Legenda das pressões' },
  );

  doc.faixa('CATEGORIZAÇÃO DO EQUIPAMENTO');
  doc.tabela({
    esticavel: true,
    colunas: [0.32, 0.18, 0.2, 0.3],
    linhas: [
      [
        { texto: 'RELAÇÃO: P (kPa) × V (m³)', rotulo: true },
        { texto: textoOu(m.categorizacaoDetalhe.pvKpa), centro: true, valor: true, id: 'categorizacao.pv-kpa', rotuloCampo: 'P (kPa) × V' },
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(m.categorizacaoDetalhe.resultadoEnquadramento), valor: true, id: 'categorizacao.resultado-enquadramento', rotuloCampo: 'Resultado do enquadramento' },
      ],
      [
        { texto: 'RELAÇÃO: P (MPa) × V (m³)', rotulo: true },
        { texto: textoOu(m.categorizacaoDetalhe.pvMpa), centro: true, valor: true, id: 'categorizacao.pv-mpa', rotuloCampo: 'P (MPa) × V' },
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(m.categorizacaoDetalhe.resultadoGrupo), valor: true, id: 'categorizacao.resultado-grupo', rotuloCampo: 'Resultado do grupo de risco' },
      ],
      [
        { texto: 'CLASSIFICAÇÃO DO FLUIDO', rotulo: true },
        { texto: textoOu(m.equipamento['CLASSE DO FLUIDO']), centro: true, valor: true, id: 'categorizacao.classificacao-fluido', rotuloCampo: 'Classificação do fluido' },
        { texto: 'GRUPO / CATEGORIA', rotulo: true },
        {
          texto: `${textoOu(m.categoria.grupo)} / ${textoOu(m.categoria.catFinal)}`,
          valor: true,
          id: 'categorizacao.grupo-categoria',
          rotuloCampo: 'Grupo / categoria',
        },
      ],
    ],
  });

  // Bloco textual: não existe fonte automática para observações do prontuário.
  // Nasce vazio (amarelo na prévia) e o engenheiro escreve o que precisa.
  doc.blocoAteOFim(
    'prontuario.observacoes',
    'Observações e pendências do prontuário',
    'OBSERVAÇÕES E PENDÊNCIAS DO PRONTUÁRIO',
    18,
    56,
  );
  doc.fecharSecaoElastica();
}
// ── 6. RESUMO DOS CÁLCULOS ──────────────────────────────────────────────────
export function folhaResumoCalculos(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.banner('6. RESUMO DE CÁLCULOS DA PMTA E ESPESSURA MÍNIMA');
  doc.tabela({
    // Mesma unidade da folha 3 — é o MESMO número, e vê-lo em unidades
    // diferentes em duas folhas do mesmo documento é o que confunde quem lê.
    colunas: [0.6, 0.4],
    cabecalho: ['GRANDEZA', m.unidadeLabel],
    linhas: m.pressoes.map((pr) => [
      { texto: pr.rotulo, rotulo: true },
      { texto: textoOu(pr.valor), centro: true, valor: true, id: idCampo('pressoes', pr.rotulo), rotuloCampo: `${pr.rotulo} (${m.unidadeLabel})` },
    ]),
  });

  // ── MEMORIAL POR COMPONENTE ─────────────────────────────────────────────
  //
  // Bloco 1.1 · a folha deixou de ser uma tabela de números soltos e passou a
  // ler como memorial de engenharia: para cada componente, a EQUAÇÃO aplicada,
  // os dados que entraram nela (símbolo · descrição · valor · unidade) e o
  // resultado que o motor produziu.
  //
  // As duas fórmulas — espessura e PMTA — vêm de `nr13_calc_.componentes[]`,
  // gravadas pelo motor do memorial. O gerador não conhece engenharia: ele
  // reformata a string para poder desenhar a fração, e imprime.
  for (const c of m.componentes) {
    doc.faixa(`MEMÓRIA DE CÁLCULO — ${c.nome.toUpperCase()}`);
    const pref = idCampo('componente', c.nome);

    doc.secao('Fórmulas aplicadas');
    const fT = prepararFormula(c.formulaT);
    const fP = prepararFormula(c.formulaP);
    if (fT) doc.formula(fT);
    if (fP) doc.formula(fP);
    if (!fT && !fP) {
      doc.texto('Memorial sem fórmula registrada para este componente.', {
        tamanho: FONTE.nota,
        cor: COR.nota,
      });
    }

    doc.secao('Dados utilizados');
    // A legenda descreve só os símbolos que ESTAS fórmulas usam; variável que
    // não aparece na equação não entra — legenda com símbolo ausente é ruído.
    const simbolos = variaveisDaFormula(c.formulaT, c.formulaP);
    const valorDe: Record<string, string | null> = {
      // P estava FORA deste mapa: a legenda imprimia "—" para a variável
      // principal das duas fórmulas logo acima (10/09/2026).
      P: c.p,
      S: c.s,
      E: c.e,
      t: c.espNom,
      D: c.raio ? String(Number(c.raio) * 2) : null,
      Ri: c.raio,
      R: c.raio,
      L: c.raio,
      c: c.ca,
      PMTA: c.pmta,
      // 24/11/2026 · tampo/porta plana (UG-34): o C e o d que entraram na fórmula.
      C: c.c ?? null,
      d: c.dAbertura ?? null,
    };
    doc.tabela({
      compacta: true,
      colunas: [0.12, 0.48, 0.22, 0.18],
      cabecalho: ['SÍMBOLO', 'DESCRIÇÃO', 'VALOR', 'UNIDADE'],
      linhas: simbolos.map((sim) => {
        const d = DESCRICAO_VARIAVEL[sim] ?? { descricao: '—', unidade: '—' };
        return [
          { texto: sim, centro: true, rotulo: true },
          { texto: d.descricao },
          {
            texto: textoOu(valorDe[sim] ?? null),
            centro: true,
            valor: true,
            id: `${pref}.var-${sim.toLowerCase()}`,
            rotuloCampo: `${c.nome} — ${d.descricao} (${sim})`,
          },
          { texto: d.unidade, centro: true },
        ];
      }),
    });

    // PARÂMETROS E RESULTADOS — as quatro linhas da referência, com os oito
    // campos que ela imprime. E, S e o raio já apareciam na legenda dos
    // símbolos; aqui eles aparecem com o RÓTULO documental, que é o que um
    // fiscal procura na folha.
    doc.secao(`Parâmetros e resultados: ${c.nome.toUpperCase()}`);
    // ── AS UNIDADES DESTA TABELA SÃO AS DO CÁLCULO (18/09/2026) ─────────────
    //
    // Classificação (decisão D-6 da revisão do engenheiro): esta tabela é a
    // MEMÓRIA DE CÁLCULO do componente, não a apresentação documental do
    // equipamento. Evidência: (1) os números são as variáveis do motor —
    // `nr13_calc_.componentes[].pmtaMpa`, `tReqMm`, `S` —, gravados em MPa/mm;
    // (2) as fórmulas impressas logo acima substituem esses valores em MPa e mm
    // (ASME VIII, dimensionalmente coerentes só nessas unidades); (3) a legenda
    // "Dados utilizados" já declara MPa/mm por símbolo (`DESCRICAO_VARIAVEL`);
    // (4) a memória 6.1 é texto do motor, em MPa. Converter só a PMTA daqui para
    // bar deixaria um resultado em bar ao lado da equação que o produziu em MPa.
    //
    // Então a unidade é a do cálculo — e passa a estar ESCRITA. Até aqui estas
    // oito células eram números nus. A tabela do topo desta folha (PMO/PMTA/PTH)
    // é documental e segue a unidade do equipamento, como antes.
    // 11/12/2026 · o fundo torisférico da autoclave grava em `raio` o L (coroa),
    // e fundo/porta são extremidades: material "DO TAMPO", não "DO CASCO".
    const rotuloRaio = /tampo|fundo torisf/i.test(c.nome) ? 'RAIO DA COROA (L) — mm' : 'RAIO INTERNO (Ri) — mm';
    const ehExtremidade = /tampo|tampa|fundo|porta/i.test(c.nome);
    doc.tabela({
      compacta: true,
      colunas: [0.3, 0.2, 0.3, 0.2],
      linhas: [
        [
          { texto: 'ESPESSURA MÍN. CALCULADA (t) — mm', rotulo: true },
          { texto: textoOu(c.espReq), centro: true, valor: true, id: `${pref}.esp-min-calculada`, rotuloCampo: `${c.nome} — espessura mínima calculada` },
          { texto: 'PMTA CALCULADA (P) — MPa', rotulo: true },
          { texto: textoOu(c.pmta), centro: true, valor: true, id: `${pref}.pmta`, rotuloCampo: `${c.nome} — PMTA calculada` },
        ],
        [
          { texto: 'EFICIÊNCIA DA JUNTA (E)', rotulo: true },
          { texto: textoOu(c.e), centro: true, valor: true, id: `${pref}.eficiencia`, rotuloCampo: `${c.nome} — eficiência da junta` },
          { texto: 'ESP. MÍN. MEDIDA (t) — mm', rotulo: true },
          { texto: textoOu(c.espNom), centro: true, valor: true, id: `${pref}.esp-medida`, rotuloCampo: `${c.nome} — espessura medida` },
        ],
        [
          { texto: 'MARGEM DE CORROSÃO (c) — mm', rotulo: true },
          { texto: textoOu(c.ca), centro: true, valor: true, id: `${pref}.margem`, rotuloCampo: `${c.nome} — margem de corrosão` },
          { texto: rotuloRaio, rotulo: true },
          { texto: textoOu(c.raio), centro: true, valor: true, id: `${pref}.raio`, rotuloCampo: `${c.nome} — ${rotuloRaio.toLowerCase()}` },
        ],
        [
          { texto: ehExtremidade ? 'MATERIAL DO TAMPO' : 'MATERIAL DO CASCO', rotulo: true },
          { texto: textoOu(c.material), centro: true, valor: true, id: `${pref}.material`, rotuloCampo: `${c.nome} — material` },
          { texto: 'TENSÃO ADMISSÍVEL (S) — MPa', rotulo: true },
          { texto: textoOu(c.s), centro: true, valor: true, id: `${pref}.tensao`, rotuloCampo: `${c.nome} — tensão admissível` },
        ],
      ],
    });

    // A situação é COMPARAÇÃO entre dois números que já vieram calculados —
    // não é cálculo de engenharia, é leitura. Sem um dos dois, o documento não
    // afirma nada.
    const medida = Number(String(c.espNom ?? '').replace(',', '.'));
    const requerida = Number(String(c.espReq ?? '').replace(',', '.'));
    const situacao =
      Number.isFinite(medida) && Number.isFinite(requerida)
        ? medida >= requerida
          ? 'Espessura medida MAIOR OU IGUAL à mínima requerida — componente aprovado no critério de espessura.'
          : 'Espessura medida MENOR que a mínima requerida — componente reprovado no critério de espessura.'
        : '';
    doc.secao('Situação do componente');
    doc.texto(situacao, {
      cor: COR.valor,
      id: `${pref}.situacao`,
      rotuloCampo: `${c.nome} — situação`,
    });
  }

  doc.secao('Conclusão do cálculo');
  doc.texto(
    m.componentes.length > 0
      ? `A PMTA do equipamento é a MENOR entre as ${m.componentes.length} PMTA calculadas por componente.`
      : 'Sem cálculo de componentes registrado para este equipamento.',
    { cor: COR.valor, id: 'resumo.conclusao', rotuloCampo: 'Conclusão do cálculo' },
  );
}
// ── 7. MEMÓRIA DE CÁLCULO (quantas folhas forem precisas) ───────────────────
export function folhasMemoria(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.banner('6.1 MEMÓRIA DE CÁLCULO DA PMTA E ESPESSURA MÍNIMA');
  doc.tabela({
    compacta: true,
    colunas: [0.25, 0.25, 0.25, 0.25],
    linhas: [
      [
        { texto: 'T.A.G.', rotulo: true },
        { texto: textoOu(m.tag), valor: true, id: 'memoria.tag', rotuloCampo: 'T.A.G. do memorial' },
        { texto: 'CÓDIGO DE PROJETO', rotulo: true },
        {
          texto: textoOu(m.equipamento['CÓDIGO DE PROJETO']),
          valor: true,
          id: 'memoria.codigo-projeto',
          rotuloCampo: 'Código de projeto do memorial',
        },
      ],
    ],
  });
  if (m.memorial.length === 0) {
    doc.texto('Memorial de cálculo não salvo para este equipamento.', {
      tamanho: FONTE.nota,
      cor: COR.nota,
      espacoAntes: 2,
    });
    return;
  }
  // As linhas vêm do MESMO extrator do template (`linhasMemorial`). A quebra
  // entre folhas é do documento — não há orçamento de linhas a manter aqui,
  // porque quem mede a folha é quem desenha.
  for (const linha of m.memorial) {
    // As equações vêm em LaTeX (`$ t_{req} = \frac{...}{...} $`), que é o que
    // o KaTeX renderiza na tela. Imprimir a string crua punha código-fonte no
    // documento assinado — e o jsPDF ainda cortava no primeiro símbolo ausente.
    // Aqui elas viram fração desenhada, com subscrito de verdade.
    const formula = formulaDoLatex(linha);
    if (formula) {
      doc.formula(formula, { espacoAntes: 1.2 });
      continue;
    }
    const titulo = /^MEMORIAL DE C[ÁA]LCULO\b/i.test(linha);
    doc.texto(linha, {
      tamanho: titulo ? FONTE.secao : FONTE.tabela,
      negrito: titulo,
      espacoAntes: titulo ? 2.5 : 0,
    });
  }
}

// ── 8. DADOS GERAIS DA INSPEÇÃO ─────────────────────────────────────────────
/** As quatro naturezas de inspeção da NR-13 — marcáveis, como na referência. */
const NATUREZAS = ['INICIAL', 'PERIÓDICA', 'EXTRAORDINÁRIA', 'OCORRÊNCIA'];

export function folhaDadosInspecao(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.banner('7. EXAMES REALIZADOS — DADOS GERAIS DA INSPEÇÃO');

  const d = m.dadosInspecao;
  doc.tabela({
    colunas: [0.25, 0.25, 0.25, 0.25],
    linhas: [
      [
        { texto: 'DATA DE INÍCIO DA INSPEÇÃO', rotulo: true },
        { texto: textoOu(d.dataInicio), valor: true, id: 'inspecao.data-inicio', rotuloCampo: 'Data de início da inspeção' },
        { texto: 'DATA DE TÉRMINO', rotulo: true },
        { texto: textoOu(d.dataTermino), valor: true, id: 'inspecao.data-termino', rotuloCampo: 'Data de término' },
      ],
      [
        { texto: 'EQUIPAMENTO / T.A.G.', rotulo: true },
        { texto: textoOu(d.equipamento), valor: true, id: 'inspecao.equipamento', rotuloCampo: 'Equipamento / T.A.G.' },
        { texto: 'Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(d.serie), valor: true, id: 'inspecao.serie', rotuloCampo: 'Nº de série' },
      ],
      [
        { texto: 'Nº DA A.R.T. (CREA)', rotulo: true },
        { texto: textoOu(d.art), valor: true, id: 'inspecao.art', rotuloCampo: 'Nº da A.R.T. (CREA)' },
        { texto: 'Nº DO RELATÓRIO', rotulo: true },
        { texto: textoOu(d.numeroRelatorio), valor: true, id: 'inspecao.numero-relatorio', rotuloCampo: 'Nº do relatório' },
      ],
    ],
  });

  // NATUREZA e ENSAIOS saem MARCADOS, não escritos por extenso: é assim que a
  // referência os imprime e é o que um fiscal lê de relance.
  doc.faixa('NATUREZA DA INSPEÇÃO');
  const naturezaAtual = String(m.tipoInspecao ?? '').toUpperCase();
  doc.tabela({
    compacta: true,
    colunas: [0.35, 0.15, 0.35, 0.15],
    linhas: [0, 2].map((i) =>
      [i, i + 1].flatMap((k) => [
        { texto: NATUREZAS[k], rotulo: true } as CelulaDoc,
        celulaMarca(
          naturezaAtual.includes(NATUREZAS[k].replace('Ó', 'O').replace('Á', 'A')) || naturezaAtual.includes(NATUREZAS[k]),
          `inspecao.natureza-${NATUREZAS[k].toLowerCase()}`,
          `Natureza — ${NATUREZAS[k]}`,
        ),
      ]),
    ),
  });

  doc.faixa('TIPO DE EXAME / ENSAIOS REALIZADOS');
  const e = d.ensaios;
  doc.tabela({
    compacta: true,
    colunas: [0.35, 0.15, 0.35, 0.15],
    // Duas por linha. Com as seis de sempre são as linhas 0, 2 e 4 — o mesmo
    // desenho de antes; a caldeira tem uma sétima (acumulação), e a meia linha
    // que sobra fica em branco, sem caixa de marcação nem campo editável.
    linhas: Array.from({ length: Math.ceil(e.length / 2) }, (_, r) => r * 2).map((i) =>
      [i, i + 1].flatMap((k) =>
        k < e.length
          ? [
              { texto: e[k]?.rotulo ?? '', rotulo: true } as CelulaDoc,
              celulaMarca(!!e[k]?.feito, `inspecao.ensaio-${k}`, `Ensaio — ${e[k]?.rotulo ?? ''}`),
            ]
          : [{ texto: '', rotulo: true } as CelulaDoc, { texto: '' } as CelulaDoc],
      ),
    ),
  });

  doc.faixa('RESULTADO DO EXAME VISUAL');
  doc.tabela({
    compacta: true,
    colunas: [0.5, 0.5],
    linhas: [
      [
        { texto: 'VISUAL EXTERNO', rotulo: true },
        { texto: textoOu(d.resultadoVisualExterno), centro: true, valor: true, id: 'inspecao.resultado-externo', rotuloCampo: 'Resultado do visual externo' },
      ],
      [
        { texto: 'VISUAL INTERNO', rotulo: true },
        { texto: textoOu(d.resultadoVisualInterno), centro: true, valor: true, id: 'inspecao.resultado-interno', rotuloCampo: 'Resultado do visual interno' },
      ],
    ],
  });

  doc.secao('RESULTADO DOS ENSAIOS REALIZADOS');
  // NEGRITO: este é o VEREDITO da folha de ensaios, e sai como parágrafo — não
  // passa pelo `negritoDaCelula`, que só alcança tabela. Um "APTO" no peso do
  // texto corrido é a informação mais importante da folha impressa igual a uma
  // observação qualquer.
  doc.texto(textoOu(rotuloLaudo(m.laudo.apto)), {
    cor: COR.valor,
    negrito: m.laudo.apto !== null,
    id: 'inspecao.resultado-ensaios',
    rotuloCampo: 'Resultado dos ensaios realizados',
  });

  doc.secao('OBSERVAÇÕES');
  doc.texto('', { cor: COR.valor, id: 'inspecao.observacoes', rotuloCampo: 'Observações da inspeção' });
}

// ── 9 a 11. VERIFICAÇÃO DA DOCUMENTAÇÃO E CHECKLIST NR-13 ───────────────────
//
// São TRÊS folhas na referência, e cada uma tem um papel diferente:
//   7.1   · a documentação existente na data da inspeção (Existe / Não ident. /
//           Não aplica), com observação por item;
//   7.1.1 · o checklist parte 1 — enquadramento, prontuário, exame externo e o
//           quadro de instrumentos e dispositivos de segurança;
//   7.1.2 · o checklist parte 2 — exame interno, ensaio hidrostático e as
//           considerações finais.
//
// Até 06/09/2026 as três viravam UMA folha com uma coluna RESULTADO de texto:
// o documento não tinha o quadro de instrumentos, não separava documentação de
// checklist e escondia todo item sem resposta.

/** Uma seção do checklist, com as marcas SIM / NÃO / N.A. da referência. */
/**
 * O quadro 7.1.1 — SÓ os instrumentos declarados (22/09/2026).
 *
 * ## O defeito que isto conserta
 *
 * A tabela imprimia as SEIS linhas sempre, e num equipamento com manômetro e
 * PSV saíam quatro linhas em branco — termômetro, vacuômetro, pressostato e
 * transmissor — num documento assinado por engenheiro. Foi a queixa do cliente
 * na revisão (pág. 11 de "Modelo Melhorias Vasos").
 *
 * ## Quando a linha aparece
 *
 * Basta UMA destas, e cada uma existe por um motivo diferente:
 *
 * 1. **POSSUI marcado** — o inspetor declarou que o equipamento tem;
 * 2. **calibração vinculada** (`fonte === 'calibracao'`) — há snapshot
 *    estruturado, então o dispositivo existe mesmo que o POSSUI não tenha sido
 *    marcado à mão;
 * 3. **CALIBRADO respondido** — inclusive o `NÃO` derivado de calibração
 *    vencida ou reprovada, que é informação, não ausência;
 * 4. **certificado preenchido** pela fonte estruturada;
 * 5. **override manual com conteúdo em qualquer campo da linha** — é a regra que
 *    impede o filtro de apagar a manifestação do engenheiro. Em produção havia
 *    "Não instalado — não aplicável" escrito à mão em linhas que, sem esta
 *    condição, sumiriam levando o texto junto.
 *
 * O override conta com QUALQUER texto: `'0'` e `'-'` valem. Quem escreveu quis
 * dizer algo, e o sistema não interpreta isso como vazio.
 *
 * ## Nenhuma linha visível ≠ seção ausente
 *
 * Sem nenhum instrumento a seção CONTINUA, com a frase de que nada foi
 * declarado. "Não possui" seria uma inferência do sistema sobre o mundo físico;
 * o documento só pode afirmar o que a inspeção registrou.
 */
function quadroInstrumentosInstalados(doc: Documento, m: ModeloRelatorio): void {
  doc.faixa('INSTRUMENTOS E DISPOSITIVOS DE SEGURANÇA INSTALADOS');

  // O id do campo é ESTÁVEL (`instrumentos.<tipo>.<campo>`): esconder uma linha
  // não pode mudar a identidade das outras. Ver `calibracoes/idsInstrumentos.ts`.
  const idDe = (inst: InstrumentoModelo, campo: CampoQuadro) =>
    inst.tipo ? idCampoInstrumento(inst.tipo, campo) : `instrumentos.sem-tipo.${campo}`;

  const visivel = (inst: InstrumentoModelo): boolean => {
    if (inst.possui === 'SIM') return true;
    if (inst.fonte === 'calibracao') return true;
    if (inst.calibrado === 'SIM' || inst.calibrado === 'NÃO') return true;
    if ((inst.certificado ?? '').trim() !== '') return true;
    return CAMPOS_QUADRO.some((c) => overrideComConteudo(doc.overrideDe(idDe(inst, c))));
  };

  const linhas = m.instrumentos.filter(visivel);

  if (linhas.length === 0) {
    doc.texto('Nenhum instrumento/dispositivo foi declarado como encontrado nesta inspeção.', {
      tamanho: FONTE.nota,
      cor: COR.nota,
      espacoAntes: 1.2,
    });
    doc.y += 1.2;
    return;
  }

  doc.tabela({
    compacta: true,
    colunas: [0.34, 0.13, 0.13, 0.4],
    cabecalho: ['INSTRUMENTO', 'POSSUI', 'CALIBRADO', 'Nº DO CERTIFICADO / VALIDADE'],
    linhas: linhas.map((inst) => [
      { texto: inst.nome, rotulo: true },
      celulaMarca(inst.possui === 'SIM', idDe(inst, 'possui'), `${inst.nome} — possui`),
      // Fase 2 (D) · calibração vencida ou reprovada na data da inspeção sai
      // escrita "NÃO" — um X ausente não diria se faltou marcar ou se não vale.
      inst.calibrado === 'NÃO'
        ? {
            texto: 'NÃO',
            centro: true,
            valor: true,
            semDestaque: true,
            id: idDe(inst, 'calibrado'),
            rotuloCampo: `${inst.nome} — calibrado`,
          }
        : celulaMarca(inst.calibrado === 'SIM', idDe(inst, 'calibrado'), `${inst.nome} — calibrado`),
      {
        texto: textoOu(inst.certificado, ''),
        valor: true,
        id: idDe(inst, 'certificado'),
        rotuloCampo: `${inst.nome} — nº do certificado / validade`,
      },
    ]),
  });
}

function tabelaChecklist(doc: Documento, secao: { titulo: string; itens: ItemChecklist[] }, prefixo: string): void {
  doc.faixa(secao.titulo.toUpperCase());
  doc.tabela({
    compacta: true,
    colunas: [0.5, 0.08, 0.08, 0.08, 0.26],
    cabecalho: ['ITEM VERIFICADO', 'SIM', 'NÃO', 'N.A.', 'OBSERVAÇÃO'],
    linhas: secao.itens.map((it, i) => {
      const marca = marcasSimNaoNa(it.resposta);
      const base = `${prefixo}.${i + 1}`;
      const obs = [it.observacao, marca.extra].filter(Boolean).join(' · ');
      return [
        { texto: it.titulo },
        celulaMarca(marca.sim, `${base}.sim`, `${it.titulo} — SIM`),
        celulaMarca(marca.nao, `${base}.nao`, `${it.titulo} — NÃO`),
        celulaMarca(marca.na, `${base}.na`, `${it.titulo} — N.A.`),
        // FACULTATIVA — ver a nota do exame visual.
        { texto: obs, valor: true, opcional: true, id: `${base}.obs`, rotuloCampo: `${it.titulo} — observação`, multilinha: true },
      ];
    }),
  });
}

export function folhasChecklist(doc: Documento, m: ModeloRelatorio): void {
  const secoes = m.checklist;
  const documentacao = secoes[0];
  const parte1 = secoes.slice(1, 4);
  const parte2 = secoes.slice(4);

  // ── 7.1 · VERIFICAÇÃO DA DOCUMENTAÇÃO ────────────────────────────────────
  doc.novaFolha();
  doc.abrirSecaoElastica('documentacao');
  doc.banner('7.1 VERIFICAÇÃO DA DOCUMENTAÇÃO EXISTENTE NA DATA DA INSPEÇÃO');
  if (documentacao) {
    doc.tabela({
      compacta: true,
      colunas: [0.46, 0.09, 0.1, 0.1, 0.25],
      cabecalho: ['DESCRIÇÃO', 'EXISTE', 'NÃO IDENT.', 'NÃO APLICA', 'OBSERVAÇÃO'],
      linhas: documentacao.itens.map((it, i) => {
        const marca = marcasDocumentacao(it.resposta);
        const base = `documentacao.${i + 1}`;
        return [
          { texto: it.titulo },
          celulaMarca(marca.existe, `${base}.existe`, `${it.titulo} — Existe`),
          celulaMarca(marca.naoIdent, `${base}.nao-ident`, `${it.titulo} — Não identificado`),
          celulaMarca(marca.naoAplica, `${base}.nao-aplica`, `${it.titulo} — Não aplica`),
          // FACULTATIVA: Existe / Não identificado / Não aplica já responde o
          // item. A observação é comentário livre.
          { texto: textoOu(it.observacao, ''), valor: true, opcional: true, id: `${base}.obs`, rotuloCampo: `${it.titulo} — observação`, multilinha: true },
        ];
      }),
    });
  }
  // `comentariosDocumentacao` é do checklist de campo — o parecer livre sobre a
  // documentação analisada. Ele já estava no modelo e não chegava ao papel.
  doc.blocoAteOFim(
    'documentacao.comentarios',
    'Comentários sobre a documentação',
    'Comentários sobre a documentação',
    18,
    52,
    textoOu(m.comentariosDocumentacao, ''),
  );
  doc.fecharSecaoElastica();

  // ── 7.1.1 · CHECKLIST, PARTE 1 ───────────────────────────────────────────
  doc.novaFolha();
  doc.abrirSecaoElastica('checklist1');
  doc.banner('7.1.1 CHECKLIST NR-13 — VASO SOB PRESSÃO (PARTE 1)');
  parte1.forEach((secao, i) => tabelaChecklist(doc, secao, `checklist1.${i}`));

  quadroInstrumentosInstalados(doc, m);

  // O texto vem do formulário de campo (18/09/2026); o override do documento
  // continua vencendo. Antes o quadro nascia vazio: nenhum formulário o preenchia.
  doc.blocoAteOFim(
    'checklist1.observacoes',
    'Observações do checklist (parte 1)',
    'Observações — checklist (parte 1)',
    16,
    52,
    textoOu(m.observacoesChecklist.parte1, ''),
  );
  doc.fecharSecaoElastica();

  // ── 7.1.2 · CHECKLIST, PARTE 2 ───────────────────────────────────────────
  doc.novaFolha();
  doc.abrirSecaoElastica('checklist2');
  doc.banner('7.1.2 CHECKLIST NR-13 — VASO SOB PRESSÃO (PARTE 2)');
  parte2.forEach((secao, i) => tabelaChecklist(doc, secao, `checklist2.${i}`));

  doc.blocoAteOFim(
    'checklist2.observacoes',
    'Observações do checklist (parte 2)',
    'Observações — checklist (parte 2)',
    16,
    52,
    textoOu(m.observacoesChecklist.parte2, ''),
  );
  doc.fecharSecaoElastica();
}

// ── 12. FOTOS DA DOCUMENTAÇÃO · e as do checklist ───────────────────────────
export function folhasFotosDocumentacao(
  doc: Documento,
  m: ModeloRelatorio,
  tem: { documentacao?: boolean; checklist?: boolean } = {},
): void {
  if (tem.documentacao !== false) folhaDeFotos(doc, '8. REGISTRO FOTOGRÁFICO — DOCUMENTAÇÃO', m.fotosDocumentacao);
  if (tem.checklist !== false) folhaDeFotos(doc, '8.0 REGISTRO FOTOGRÁFICO — CHECKLIST', m.fotosChecklist);
}

// ── 13 a 16. EXAMES VISUAIS E SUAS FOTOS ────────────────────────────────────
/**
 * Títulos das folhas reaproveitadas por outro relatório (22/10/2026 — o de
 * caldeira numera as seções de outro jeito). Ausente = os títulos de sempre:
 * o relatório de vaso e autoclave não muda.
 */
export interface TitulosFolha {
  banner?: string;
  fotos?: string;
}

export function folhasExameExterno(doc: Documento, m: ModeloRelatorio, comFotos = true, titulos: TitulosFolha = {}): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('exameExterno');
  blocoExame(doc, titulos.banner ?? '7.2 EXAME EXTERNO (INSPEÇÃO VISUAL EXTERNA)', m.visualExterno, 'exameExterno', 'exame externo');
  doc.fecharSecaoElastica();
  if (comFotos) folhaDeFotos(doc, titulos.fotos ?? '8.1 REGISTRO FOTOGRÁFICO — EXAME EXTERNO', m.visualExterno.fotos);
}

export function folhasExameInterno(doc: Documento, m: ModeloRelatorio, comFotos = true, titulos: TitulosFolha = {}): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('exameInterno');
  blocoExame(doc, titulos.banner ?? '7.3 EXAME INTERNO (INSPEÇÃO VISUAL INTERNA)', m.visualInterno, 'exameInterno', 'exame interno');
  doc.fecharSecaoElastica();
  if (comFotos) folhaDeFotos(doc, titulos.fotos ?? '8.2 REGISTRO FOTOGRÁFICO — EXAME INTERNO', m.visualInterno.fotos);
}

// ── 17. ULTRASSOM ───────────────────────────────────────────────────────────
export function folhaUltrassom(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('ultrassom');
  doc.banner('7.4 MEDIÇÃO DE ESPESSURA POR ULTRASSOM');

  // INFORMAÇÕES DO COMPONENTE AVALIADO — a referência abre a folha por aqui, e
  // os três campos já eram coletados pelo formulário de campo: sem esta tabela
  // o documento não dizia em QUE equipamento e em que área o ensaio foi feito.
  doc.faixa('INFORMAÇÕES DO COMPONENTE AVALIADO');
  doc.tabela({
    compacta: true,
    colunas: [0.16, 0.24, 0.14, 0.16, 0.1, 0.2],
    linhas: [
      [
        { texto: 'EQUIPAMENTO', rotulo: true },
        { texto: textoOu(m.ultrassom.equipamento), valor: true, id: 'ultrassom.equipamento', rotuloCampo: 'Equipamento avaliado' },
        { texto: 'Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(m.ultrassom.serie), valor: true, id: 'ultrassom.serie', rotuloCampo: 'Nº de série (ultrassom)' },
        { texto: 'ÁREA', rotulo: true },
        { texto: textoOu(m.ultrassom.area), valor: true, id: 'ultrassom.area', rotuloCampo: 'Área avaliada' },
      ],
      [
        { texto: 'ESPESSURA NOMINAL (mm)', rotulo: true },
        { texto: textoOu(m.ultrassom.espessuraNominal), valor: true, id: 'ultrassom.espessura-nominal', rotuloCampo: 'Espessura nominal' },
        { texto: 'MATERIAL', rotulo: true },
        { texto: textoOu(m.ultrassom.material), valor: true, id: 'ultrassom.material', rotuloCampo: 'Material (ultrassom)' },
        { texto: 'DATA', rotulo: true },
        { texto: textoOu(m.ultrassom.data), valor: true, id: 'ultrassom.data', rotuloCampo: 'Data do ensaio' },
      ],
    ],
  });

  doc.faixa('INFORMAÇÕES PARA O ENSAIO');
  doc.tabela({
    compacta: true,
    colunas: [0.25, 0.25, 0.25, 0.25],
    linhas: [
      [
        { texto: 'APARELHO / Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(m.ultrassom.aparelho), valor: true, id: 'ultrassom.aparelho', rotuloCampo: 'Aparelho / nº de série' },
        { texto: 'ACOPLANTE', rotulo: true },
        { texto: textoOu(m.ultrassom.acoplante), valor: true, id: 'ultrassom.acoplante', rotuloCampo: 'Acoplante' },
      ],
      [
        { texto: 'TEMP. DA SUPERFÍCIE (°C)', rotulo: true },
        { texto: textoOu(m.ultrassom.tempSup), valor: true, id: 'ultrassom.temperatura', rotuloCampo: 'Temperatura da superfície' },
        { texto: 'ESTADO DA SUPERFÍCIE', rotulo: true },
        { texto: textoOu(m.ultrassom.estadoSup), valor: true, id: 'ultrassom.estado-superficie', rotuloCampo: 'Estado da superfície' },
      ],
      [
        { texto: 'CABEÇOTE', rotulo: true },
        { texto: textoOu(m.ultrassom.cabecote), valor: true, id: 'ultrassom.cabecote', rotuloCampo: 'Cabeçote' },
        { texto: 'VELOCIDADE SÔNICA (m/s)', rotulo: true },
        { texto: textoOu(m.ultrassom.velSonica), valor: true, id: 'ultrassom.velocidade', rotuloCampo: 'Velocidade sônica' },
      ],
    ],
  });

  doc.faixa('LOCALIZAÇÃO DOS PONTOS DE MEDIÇÃO E MEDIDAS ENCONTRADAS (mm)');
  if (m.ultrassom.pontos.length > 0) {
    // 13D · UMA TABELA POR REGIÃO. Regiões podem ter contagens de coluna
    // diferentes (o container define quantos ângulos cada uma tem), e uma
    // tabela só obrigaria a inventar um cabeçalho comum — foi o que produzia
    // "P1, P2, P3" no lugar dos ângulos. Cada região imprime os SEUS ângulos,
    // como a folha clássica sempre fez.
    const porRegiao = new Map<string, typeof m.ultrassom.pontos>();
    for (const linha of m.ultrassom.pontos) {
      const atual = porRegiao.get(linha.regiao) ?? [];
      atual.push(linha);
      porRegiao.set(linha.regiao, atual);
    }
    for (const [regiao, linhas] of porRegiao) {
      const angulos = linhas[0]?.angulos ?? [];
      const colMedida = angulos.length > 0 ? 0.48 / angulos.length : 0.48;
      const { maior, menor } = extremosDaRegiao(linhas);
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
        linhas: linhas.map((p) => {
          const pref = idCampo('ultrassom', `${regiao} ${p.ponto}`);
          return [
            { texto: p.ponto },
            // Cada leitura é editável no próprio documento: a grade vem da
            // seção Inspeções, mas corrigir um número na hora da revisão não
            // pode exigir voltar ao formulário de campo.
            ...Array.from({ length: Math.max(angulos.length, 1) }, (_, i) => ({
              texto: textoOu(p.medidas[i]),
              centro: true,
              valor: true,
              id: `${pref}.m${i}`,
              rotuloCampo: `${p.ponto} — ${angulos[i] ? `${angulos[i]}°` : 'medida'}`,
              ...destaqueDaMedida(p.medidas[i], maior, menor, p.requeridaMm ?? p.requerida),
            })),
            {
              texto: textoOu(p.menor),
              centro: true,
              valor: true,
              id: `${pref}.menor`,
              rotuloCampo: `${p.ponto} — menor valor`,
              ...destaqueDaMedida(p.menor, maior, menor, p.requeridaMm ?? p.requerida),
            },
            { texto: textoOu(p.requerida), centro: true, valor: true, id: `${pref}.requerida`, rotuloCampo: `${p.ponto} — espessura mínima requerida` },
          ];
        }),
      });
    }
  } else {
    doc.texto('Sem pontos de medição registrados.', { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 2 });
  }

  blocoInstrumentoPadrao(doc, m.ultrassom.instrumento, 'ultrassom');

  doc.tabela({
    compacta: true,
    colunas: [0.3, 0.7],
    linhas: [
      [
        { texto: 'RESULTADO DO ENSAIO', rotulo: true },
        { texto: textoOu(m.ultrassom.resultado), valor: true, id: 'ultrassom.resultado', rotuloCampo: 'Resultado do ensaio' },
      ],
    ],
  });

  // ── VIDA REMANESCENTE ─────────────────────────────────────────────────────
  // O card da ficha calcula taxa de corrosão, sobremetal, vida em anos e o
  // prazo da NR-13 — e NENHUM documento lia isso. É a conclusão que a medição
  // de espessura existe para produzir: sem ela, a folha entrega vinte e quatro
  // números e nenhuma resposta. Só sai quando há cálculo salvo; o bloco não
  // aparece vazio para não sugerir que a conta foi feita e deu nada.
  const v = m.ultrassom.vida;
  if (v.taxaMmAno || v.vidaAnos || v.proximaInspecaoAnos) {
    doc.faixa('VIDA REMANESCENTE (TAXA DE CORROSÃO)');
    doc.tabela({
      compacta: true,
      colunas: [0.25, 0.25, 0.25, 0.25],
      linhas: [
        [
          { texto: 'TAXA DE CORROSÃO (mm/ano)', rotulo: true },
          { texto: textoOu(v.taxaMmAno), centro: true, valor: true, id: 'vida.taxa', rotuloCampo: 'Taxa de corrosão (mm/ano)' },
          { texto: 'SOBREMETAL (mm)', rotulo: true },
          { texto: textoOu(v.sobremetalMm), centro: true, valor: true, id: 'vida.sobremetal', rotuloCampo: 'Sobremetal (mm)' },
        ],
        [
          { texto: 'VIDA REMANESCENTE (anos)', rotulo: true },
          { texto: textoOu(v.vidaAnos), centro: true, valor: true, id: 'vida.anos', rotuloCampo: 'Vida remanescente (anos)' },
          { texto: 'PRÓXIMA INSPEÇÃO (anos)', rotulo: true },
          {
            texto: textoOu(v.proximaInspecaoAnos ?? v.prazoNr13Anos),
            centro: true,
            valor: true,
            id: 'vida.proxima',
            rotuloCampo: 'Próxima inspeção pela vida remanescente (anos)',
          },
        ],
      ],
    });
  }

  doc.blocoAteOFim(
    'ultrassom.observacoes',
    'Observações / conclusões do ensaio',
    'Observações / conclusões do ensaio',
    16,
    48,
    textoOu(m.ultrassom.observacoes, ''),
  );
  doc.fecharSecaoElastica();
}

/**
 * 7.4.1 · O MAPA DOS PONTOS DE MEDIÇÃO — a segunda folha do ensaio.
 *
 * A 7.4 diz QUANTO cada ponto mediu; esta diz ONDE ele fica. O desenho é
 * derivado do MESMO array que a tabela imprime (`m.ultrassom.pontos`), então
 * não existe o caso de a tabela mostrar quatro níveis e o croqui três — ver
 * `croquiEspessura.ts`.
 *
 * ## Folha própria, e por quê
 *
 * O croqui poderia ser um bloco no fim da 7.4. Ele ocupa ~13 cm de altura e
 * cairia partido entre duas páginas na maioria dos relatórios — e meio croqui
 * não identifica ponto nenhum. Folha inteira também é o que o pedido descreve,
 * e é o que permite imprimir o mapa sozinho para levar a campo.
 *
 * ## Identificação (§6 do pedido)
 *
 * O cabeçalho do documento traz logo, número e paginação, mas não diz de QUAL
 * equipamento é a folha. Por isso a faixa de identificação logo abaixo do
 * banner: impressa isolada, esta página precisa responder "de que equipamento e
 * de que inspeção é este croqui".
 *
 * ## Quando ela não sai
 *
 * Sem nenhum ponto MEDIDO não há folha. Uma malha inteira de círculos vazios é
 * papel afirmando que houve ensaio onde não houve leitura nenhuma.
 */
export function folhaCroquiUltrassom(doc: Documento, m: ModeloRelatorio): boolean {
  const modelo = modeloCroqui(m.ultrassom.pontos);
  if (!modelo.temAlgo) return false;

  doc.novaFolha();
  doc.abrirSecaoElastica('ultrassom');
  doc.banner('7.4.1 MAPA DOS PONTOS DE MEDIÇÃO DE ESPESSURA');

  doc.faixa('IDENTIFICAÇÃO');
  doc.tabela({
    compacta: true,
    colunas: [0.14, 0.24, 0.1, 0.18, 0.14, 0.2],
    linhas: [
      [
        { texto: 'EQUIPAMENTO', rotulo: true },
        { texto: textoOu(m.ultrassom.equipamento ?? m.equipamento.descricao) },
        { texto: 'TAG', rotulo: true },
        { texto: textoOu(m.tag) },
        { texto: 'Nº DE SÉRIE', rotulo: true },
        { texto: textoOu(m.ultrassom.serie ?? m.equipamento.numeroSerie) },
      ],
      [
        { texto: 'CLIENTE', rotulo: true },
        { texto: textoOu(m.cliente) },
        { texto: 'ENSAIO', rotulo: true },
        { texto: 'Medição de espessura por ultrassom' },
        { texto: 'DATA', rotulo: true },
        { texto: textoOu(m.ultrassom.data) },
      ],
      [
        { texto: 'APARELHO', rotulo: true },
        { texto: textoOu(m.ultrassom.aparelho), colspan: 5 },
      ],
    ],
  });

  // A altura sai do MODELO: um costado de 12 níveis ocupa mais papel do que um
  // de 2, e reservar um número fixo ou desperdiçaria meia folha ou deixaria o
  // desenho cruzar o rodapé.
  doc.garantirEspaco(alturaDoCroqui(modelo));
  doc.y = desenharCroquiEspessura(doc.pdf, doc.y + 1, { modelo });
  doc.fecharSecaoElastica();
  return true;
}

/**
 * O quadro do instrumento PADRÃO — o mesmo nas folhas de ultrassom e de teste
 * hidrostático, porque é o mesmo quadro na referência: PADRÃO, Nº SÉRIE,
 * Nº CERTIFICADO e VALIDADE numa linha só.
 */
function blocoInstrumentoPadrao(
  doc: Documento,
  inst: { padrao: string | null; serie: string | null; certificado: string | null; validade: string | null },
  prefixo: string,
): void {
  doc.faixa('INSTRUMENTO DE MEDIÇÃO UTILIZADO');
  doc.tabela({
    compacta: true,
    colunas: [0.12, 0.26, 0.1, 0.16, 0.14, 0.22],
    linhas: [
      [
        { texto: 'PADRÃO', rotulo: true },
        { texto: textoOu(inst.padrao), valor: true, id: `${prefixo}.instrumento.padrao`, rotuloCampo: 'Instrumento padrão' },
        { texto: 'Nº SÉRIE', rotulo: true },
        { texto: textoOu(inst.serie), valor: true, id: `${prefixo}.instrumento.serie`, rotuloCampo: 'Nº de série do padrão' },
        { texto: 'Nº CERTIFICADO', rotulo: true },
        { texto: textoOu(inst.certificado), valor: true, id: `${prefixo}.instrumento.certificado`, rotuloCampo: 'Nº do certificado do padrão' },
      ],
      [
        { texto: 'VALIDADE', rotulo: true },
        { texto: textoOu(inst.validade), valor: true, colspan: 5, id: `${prefixo}.instrumento.validade`, rotuloCampo: 'Validade do certificado do padrão' },
      ],
    ],
  });
}

// ── 18 e 19. TESTE HIDROSTÁTICO E SUAS FOTOS ────────────────────────────────
export function folhasTesteHidrostatico(doc: Documento, m: ModeloRelatorio, comFotos = true, titulos: TitulosFolha = {}): void {
  doc.novaFolha();
  doc.abrirSecaoElastica('th');
  doc.banner(titulos.banner ?? '7.5 REGISTRO DE TESTE HIDROSTÁTICO');

  doc.faixa('DADOS GERAIS');
  doc.tabela({
    compacta: true,
    esticavel: true,
    colunas: [0.22, 0.28, 0.22, 0.28],
    linhas: [
      [
        { texto: 'CLIENTE', rotulo: true },
        { texto: textoOu(m.th.cliente), valor: true, id: 'th.cliente', rotuloCampo: 'Cliente (TH)' },
        { texto: 'DOC Nº', rotulo: true },
        { texto: textoOu(m.th.docNumero), valor: true, id: 'th.doc-numero', rotuloCampo: 'Documento nº (TH)' },
      ],
      [
        { texto: 'T.A.G.', rotulo: true },
        { texto: textoOu(m.th.tag), valor: true, id: 'th.tag', rotuloCampo: 'T.A.G. (TH)' },
        { texto: 'EQUIPAMENTO', rotulo: true },
        { texto: textoOu(m.th.equipamento), valor: true, id: 'th.equipamento', rotuloCampo: 'Equipamento (TH)' },
      ],
      [
        // A UNIDADE vai no RÓTULO (18/09/2026), como nas tabelas chave-valor das
        // folhas 3, 5 e 6: `PRESSÃO DE TESTE (bar)` | `13.70`.
        //
        // Os ids ganharam `-u` de propósito — a mesma decisão de 16/09 nas
        // pressões da folha 3: um override digitado quando a célula não tinha
        // unidade (e o formulário pedia kgf/cm²) exibido sob "(bar)" ou "(MPa)"
        // seria um número errado num documento assinado. O override antigo fica
        // inerte e a célula volta ao valor do registro.
        { texto: `PRESSÃO DE PROJETO (${m.unidadeLabel})`, rotulo: true },
        { texto: textoOu(m.th.pressaoProjeto), valor: true, id: 'th.pressao-projeto-u', rotuloCampo: `Pressão de projeto (TH, ${m.unidadeLabel})` },
        { texto: `PRESSÃO DE TRABALHO (${m.unidadeLabel})`, rotulo: true },
        { texto: textoOu(m.th.pressaoTrabalho), valor: true, id: 'th.pressao-trabalho-u', rotuloCampo: `Pressão de trabalho (TH, ${m.unidadeLabel})` },
      ],
    ],
  });

  // DADOS DO TESTE — duração, temperatura do fluido, normas, validade do laudo
  // e procedimento estão na referência e o formulário de campo ainda não os
  // coleta (E2E de 05/09/2026). A linha existe e nasce vazia: amarela na
  // prévia, preenchida à mão. Escondê-la seria tirar do laudo o que ele afirma.
  doc.faixa('DADOS DO TESTE');
  doc.tabela({
    compacta: true,
    esticavel: true,
    colunas: [0.22, 0.28, 0.22, 0.28],
    linhas: [
      [
        { texto: 'FLUIDO DE TESTE', rotulo: true },
        { texto: textoOu(m.th.fluido), valor: true, id: 'th.fluido', rotuloCampo: 'Fluido de teste' },
        { texto: `PRESSÃO DE TESTE (${m.unidadeLabel})`, rotulo: true },
        { texto: textoOu(m.th.pressaoTeste), valor: true, id: 'th.pressao-teste-u', rotuloCampo: `Pressão de teste (${m.unidadeLabel})` },
      ],
      [
        { texto: 'DURAÇÃO DO TESTE', rotulo: true },
        { texto: textoOu(m.th.duracao, ''), valor: true, id: 'th.duracao', rotuloCampo: 'Duração do teste' },
        { texto: 'TEMP. DO FLUIDO', rotulo: true },
        { texto: textoOu(m.th.tempFluido, ''), valor: true, id: 'th.temp-fluido', rotuloCampo: 'Temperatura do fluido' },
      ],
      [
        { texto: 'NORMAS DE REFERÊNCIA', rotulo: true },
        { texto: textoOu(m.th.normas, ''), valor: true, id: 'th.normas', rotuloCampo: 'Normas de referência (TH)' },
        { texto: 'VALIDADE DO LAUDO', rotulo: true },
        { texto: textoOu(m.th.validadeLaudo, ''), valor: true, id: 'th.validade-laudo', rotuloCampo: 'Validade do laudo (TH)' },
      ],
      [
        { texto: 'PROCEDIMENTO', rotulo: true },
        { texto: textoOu(m.th.procedimento, ''), colspan: 3, valor: true, id: 'th.procedimento', rotuloCampo: 'Procedimento do teste', multilinha: true },
      ],
      [
        { texto: 'DATA DO TESTE', rotulo: true },
        { texto: textoOu(m.th.dataTeste), valor: true, id: 'th.data', rotuloCampo: 'Data do teste' },
        { texto: 'RESULTADO', rotulo: true },
        { texto: textoOu(m.th.resultado), valor: true, id: 'th.resultado', rotuloCampo: 'Resultado do teste hidrostático' },
      ],
    ],
  });

  if (m.th.curva.length > 0) {
    doc.y += 2.4;
    doc.faixa('GRÁFICO DE PRESSURIZAÇÃO E ESTABILIZAÇÃO');

    // O GRÁFICO, em vetor — eixos, faixas, linha, pontos e valores desenhados
    // com os mesmos dados e os mesmos limiares do Chart.js da folha atual.
    // Nada de captura de tela: a curva é uma polilinha, e continua nítida em
    // qualquer zoom e na impressão.
    const pontos = pontosDaCurva(m.th.curva);
    if (pontos.some((p) => p.pressao !== null)) {
      doc.garantirEspaco(ALTURA_GRAFICO_TH + 4);
      doc.y = desenharGraficoTh(doc.pdf, doc.y, {
        pontos,
        pressaoTeste: numeroDoTexto(m.th.pressaoTeste),
        unidade: m.unidadeLabel,
        casas: m.th.casas,
      });
      doc.y += 2.4;
    }

    // A TABELA fica: o gráfico mostra o comportamento, a tabela dá o valor
    // exato de cada leitura — e é a tabela que se lê num documento impresso em
    // preto e branco.
    doc.faixa('LEITURAS REGISTRADAS');
    doc.tabela({
      compacta: true,
      colunas: [0.5, 0.5],
      cabecalho: ['TEMPO (min)', `PRESSÃO (${m.unidadeLabel})`],
      linhas: m.th.curva.map((l) => [
        { texto: l.tempo, centro: true },
        { texto: l.pressao, centro: true, valor: true },
      ]),
    });
  }

  blocoInstrumentoPadrao(doc, m.th.instrumento, 'th');

  doc.blocoAteOFim(
    'th.parecer',
    'Parecer técnico do teste hidrostático',
    'Parecer técnico do teste hidrostático',
    18,
    50,
    textoOu(m.th.parecer, ''),
  );
  doc.fecharSecaoElastica();

  if (comFotos) folhaDeFotos(doc, titulos.fotos ?? '8.3 REGISTRO FOTOGRÁFICO — TESTE HIDROSTÁTICO', m.th.fotos);
}

// ── 20. RECOMENDAÇÕES, PARECER, PRÓXIMAS INSPEÇÕES E ASSINATURAS ────────────
export function folhaParecer(doc: Documento, m: ModeloRelatorio): void {
  doc.novaFolha();

  // ── 9. RECOMENDAÇÕES DE SEGURANÇA ───────────────────────────────────────
  //
  // O sistema NÃO tem recomendações estruturadas: não existe formulário, chave
  // nem campo que as guarde (auditado em 05/09/2026). Inventar uma origem
  // automática aqui produziria recomendação que ninguém escreveu, num documento
  // assinado.
  //
  // Então a seção existe como a referência a desenha — quatro linhas numeradas
  // com recomendação e prazo —, cada célula vazia, amarela na prévia e
  // preenchida à mão. Quando houver origem estruturada, ela entra por aqui sem
  // mudar o desenho.
  doc.abrirSecaoElastica('parecer');
  doc.banner('9. RECOMENDAÇÕES DE SEGURANÇA');
  doc.tabela({
    compacta: true,
    // Sem altura mínima: a linha de recomendação tem a mesma altura das outras
    // do documento. Ela é campo de escrita, mas quem dá espaço para escrever é
    // o editor da prévia, não uma célula inflada no papel.
    colunas: [0.08, 0.62, 0.3],
    cabecalho: ['ITEM', 'RECOMENDAÇÃO', 'PRAZO'],
    linhas: [1, 2, 3, 4].map((n) => [
      { texto: String(n), centro: true },
      // LINHA QUE SÓ EXISTE SE ALGUÉM COMEÇAR A PREENCHÊ-LA: a tabela nasce com
      // quatro linhas em branco, e um relatório pode não ter recomendação
      // nenhuma — as quatro vazias somavam oito pendências e mandavam o
      // engenheiro inventar recomendação. Escrita a recomendação 1, o PRAZO
      // dela passa a faltar de verdade. Ver `linhaOpcional` em `CelulaDoc`.
      { texto: '', valor: true, linhaOpcional: `rec-${n}`, id: `recomendacoes.${n}.texto`, rotuloCampo: `Recomendação ${n}`, multilinha: true },
      { texto: '', valor: true, centro: true, linhaOpcional: `rec-${n}`, id: `recomendacoes.${n}.prazo`, rotuloCampo: `Prazo da recomendação ${n}` },
    ]),
  });

  doc.y += 3;
  doc.banner('10. PARECER TÉCNICO CONCLUSIVO');
  doc.tabela({
    compacta: true,
    colunas: [0.7, 0.3],
    linhas: [
      [
        // A referência pergunta primeiro pela PMTA: manter a PMTA é decisão
        // técnica separada do "apto a operar". Sem fonte automática — é o
        // engenheiro que responde neste relatório.
        { texto: 'A Pressão Máxima de Trabalho Admissível (PMTA) pode ser mantida?', rotulo: true },
        { texto: '', centro: true, valor: true, id: 'parecer.pmta-mantida', rotuloCampo: 'A PMTA pode ser mantida?' },
      ],
      [
        { texto: 'Se não, justifique:', rotulo: true },
        { texto: '', valor: true, id: 'parecer.justificativa', rotuloCampo: 'Justificativa da PMTA', multilinha: true },
      ],
      [
        {
          texto: 'O equipamento está apto a operar nas condições de segurança da NR-13?',
          rotulo: true,
        },
        {
          texto: textoOu(rotuloLaudo(m.laudo.apto)),
          centro: true,
          valor: true,
          id: 'parecer.laudo',
          rotuloCampo: 'Parecer (APTO / INAPTO)',
        },
      ],
    ],
  });

  doc.y += 3;
  doc.banner('11. DATA PARA A PRÓXIMA INSPEÇÃO');
  // A referência tem TRÊS colunas: exame, PRAZO (o intervalo normativo, em
  // anos) e a data limite. O prazo não tem fonte automática — quem o define é
  // a categoria e o julgamento do engenheiro —, então nasce editável.
  doc.tabela({
    compacta: true,
    colunas: [0.45, 0.25, 0.3],
    cabecalho: ['EXAME', 'PRAZO', 'DATA LIMITE'],
    linhas: [
      [
        { texto: 'EXAME VISUAL EXTERNO' },
        { texto: '', centro: true, valor: true, id: 'proximas.prazo-externa', rotuloCampo: 'Prazo — exame visual externo' },
        { texto: textoOu(m.proximas.externa), centro: true, valor: true, id: 'proximas.externa', rotuloCampo: 'Próxima — exame visual externo' },
      ],
      [
        { texto: 'EXAME VISUAL INTERNO' },
        { texto: '', centro: true, valor: true, id: 'proximas.prazo-interna', rotuloCampo: 'Prazo — exame visual interno' },
        { texto: textoOu(m.proximas.interna), centro: true, valor: true, id: 'proximas.interna', rotuloCampo: 'Próxima — exame visual interno' },
      ],
      [
        { texto: 'TESTE HIDROSTÁTICO' },
        { texto: '', centro: true, valor: true, id: 'proximas.prazo-th', rotuloCampo: 'Prazo — teste hidrostático' },
        { texto: textoOu(m.proximas.th), centro: true, valor: true, id: 'proximas.th', rotuloCampo: 'Próxima — teste hidrostático' },
      ],
    ],
  });
  doc.texto(
    'As datas acima são as registradas na emissão deste relatório e são a mesma fonte que alimenta ' +
      'o controle de vencimentos do sistema.',
    { tamanho: FONTE.nota, cor: COR.nota, espacoAntes: 2, id: 'proximas.nota', rotuloCampo: 'Nota das próximas inspeções' },
  );

  doc.fecharSecaoElastica();
  assinaturas(doc, m);
}

/**
 * Quantos campos extras cabem no quadro de assinatura.
 *
 * TRÊS, e o limite é do papel: o bloco é o último elemento da folha e a sua
 * altura entra no `garantirEspaco`. Sem teto, um cadastro com seis
 * certificações empurraria a assinatura para uma folha nova — e uma folha só
 * com a assinatura, separada do parecer que ela assina, é pior do que uma
 * certificação a menos impressa.
 */
const EXTRAS_POR_ASSINANTE = 3;

export function assinaturas(doc: Documento, m: ModeloRelatorio): void {
  // A altura acompanha o assinante com MAIS campos extras: fixá-la em três
  // linhas fazia o texto passar do fim do papel quando havia extras.
  const extras = Math.min(
    EXTRAS_POR_ASSINANTE,
    m.assinantes.reduce((n, a) => Math.max(n, a.camposExtras.length), 0),
  );
  const alturaBloco = 16 + 3 + (3 + extras) * 4.2;
  doc.garantirEspaco(alturaBloco + 6);
  // `.assinaturas { margin-top: 6mm }` na referência — eram 8, medidos pelo gate.
  doc.y += 6;

  const larguraQuadro = (CAIXA.largura - 8) / 2;
  const base = doc.y;
  m.assinantes.slice(0, 2).forEach((a, i) => {
    const x = CAIXA.x + i * (larguraQuadro + 8);
    if (a.rubrica) {
      try {
        // `40×16` é o quadro sobre a linha de assinatura; a rubrica se encaixa
        // dentro dele na proporção real. Rubrica é imagem digitalizada de
        // caneta — deformá-la descaracteriza a assinatura de um engenheiro.
        imagemEncaixada(doc.pdf, a.rubrica, { x: x + larguraQuadro / 2 - 20, y: base, largura: 40, altura: 16 });
      } catch {
        // Rubrica ilegível não impede o documento de sair assinado por nome.
      }
    }
    const yLinha = base + 16;
    doc.pdf.setDrawColor(COR.texto);
    doc.pdf.setLineWidth(0.6 * (25.4 / 72));
    doc.pdf.line(x, yLinha, x + larguraQuadro, yLinha);
    doc.y = yLinha + 1;
    doc.texto(a.nome, { negrito: true, alinhamento: 'center', x, largura: larguraQuadro });
    doc.texto(a.funcao, { tamanho: FONTE.mini, alinhamento: 'center', x, largura: larguraQuadro });
    if (a.registro) {
      doc.texto(`CREA / Registro: ${a.registro}`, {
        tamanho: FONTE.mini,
        alinhamento: 'center',
        x,
        largura: larguraQuadro,
      });
    }
    // Os CAMPOS EXTRAS do funcionário — registro em conselho, certificação
    // SNQC, validade. O motor do prontuário sempre os imprimiu; o do relatório
    // os ignorava, e quem cadastrou uma certificação de END não a via no laudo
    // que a exige.
    for (const c of a.camposExtras.slice(0, EXTRAS_POR_ASSINANTE)) {
      doc.texto([c.rotulo, c.valor].filter(Boolean).join(': '), {
        tamanho: FONTE.mini,
        alinhamento: 'center',
        x,
        largura: larguraQuadro,
      });
    }
    if (i === 0) doc.y = base; // a segunda coluna começa na mesma altura
  });
}

/**
 * Os títulos do sumário — na ordem em que as folhas são emitidas, e **só as
 * que serão emitidas**.
 *
 * As seções fotográficas entram conforme a contagem de fotos daquela etapa.
 * Um sumário que anuncia "Registro fotográfico do exame interno" num relatório
 * que não tem essa folha é conteúdo errado, não estilo: o leitor procura uma
 * página que não existe.
 */
/** Título (e chave do mapa de páginas) da capa de seção dos anexos — 23/11/2026. */
export const TITULO_ANEXOS = 'Anexos — certificados de calibração';

export interface SecaoSumario {
  /** O número DA SEÇÃO na referência (7.1, 7.2…), não a posição na lista. */
  numero: string;
  titulo: string;
}

export function secoesDoRelatorio(
  m: ModeloRelatorio,
  tem: Record<SecaoRelatorio, boolean> = TUDO,
  /** Há certificados anexados ao fim (23/11/2026): a seção 13 abre com capa. */
  comAnexos = false,
): SecaoSumario[] {
  const s: SecaoSumario[] = [];
  const push = (ok: boolean, numero: string, titulo: string) => {
    if (ok) s.push({ numero, titulo });
  };
  // Os números são os da referência. Eles NÃO se renumeram quando uma seção
  // não é emitida: "7.4" é o nome da seção de ultrassom no documento e no
  // vocabulário de quem lê o relatório, e mudá-lo por causa da composição
  // faria a mesma seção ter nomes diferentes em dois relatórios da mesma TAG.
  push(tem.sumario, '1', 'Objetivo');
  push(tem.sumario, '2', 'Documentos de referência');
  push(tem.identificacao, '3', 'Identificação do equipamento');
  push(tem.croqui && m.croquiEquipamento !== null, '3.1', 'Croqui do equipamento');
  push(tem.categorizacao, '4', 'Categorização de risco');
  push(tem.dadosTecnicos, '5', 'Dados técnicos do equipamento (prontuário)');
  push(tem.resumoCalculos, '6', 'Resumo de cálculos da PMTA');
  push(tem.memoria, '6.1', 'Memória de cálculo da PMTA');
  push(tem.dadosInspecao, '7', 'Exames realizados');
  push(tem.checklist, '7.1', 'Verificação da documentação');
  push(tem.checklist, '7.1.1', 'Checklist NR-13 — parte 1');
  push(tem.checklist, '7.1.2', 'Checklist NR-13 — parte 2');
  push(tem.exameExterno, '7.2', 'Exame externo');
  push(tem.exameInterno, '7.3', 'Exame interno');
  push(tem.ultrassom, '7.4', 'Medição de espessura por ultrassom');
  // 7.4.1 só existe quando há leitura: a folha do mapa não é emitida numa
  // malha sem nenhuma medição, e um sumário que a anuncia apontaria para uma
  // página que não está no documento.
  push(tem.ultrassom && modeloCroqui(m.ultrassom.pontos).temAlgo, '7.4.1', 'Mapa dos pontos de medição de espessura');
  push(tem.th, '7.5', 'Teste hidrostático');
  // 21/10/2026 · só caldeira: o modelo só tem acumulação quando o tipo é caldeira.
  push(tem.acumulacao && m.acumulacao !== null, '7.6', 'Ensaio de acumulação');
  push(
    tem.acumulacao && (m.acumulacao?.fotos.length ?? 0) > 0,
    '7.6.1',
    'Registro fotográfico — ensaio de acumulação',
  );
  push(tem.fotosDocumentacao && m.fotosDocumentacao.length > 0, '8', 'Registro fotográfico — documentação');
  push(tem.fotosChecklist && m.fotosChecklist.length > 0, '8.0', 'Registro fotográfico — checklist');
  push(tem.fotosExterno && m.visualExterno.fotos.length > 0, '8.1', 'Registro fotográfico — exame externo');
  push(tem.fotosInterno && m.visualInterno.fotos.length > 0, '8.2', 'Registro fotográfico — exame interno');
  push(tem.fotosTh && m.th.fotos.length > 0, '8.3', 'Registro fotográfico — teste hidrostático');
  // Fase 5.2 · só com foto: seção escolhida num container sem imagem não é
  // anunciada (e não é emitida).
  push(tem.imagens && m.relatorioImagens.fotos.length > 0, '8.4', 'Relatório de imagens');
  push(tem.parecer, '9', 'Recomendações de segurança');
  push(tem.parecer, '10', 'Parecer técnico conclusivo');
  push(tem.parecer, '11', 'Data para a próxima inspeção');
  // Fase 6.2 · o Livro só com a folha NA composição (o "sem lista, tudo" não o
  // inclui — ver `secoesPresentes`). Os títulos são as chaves do mapa de
  // páginas que `emitir` preenche.
  push(tem.livro || tem.termoAbertura, '12', 'Livro de registro de segurança');
  push(tem.termoAbertura, '12.1', 'Termo de abertura do livro');
  push(tem.livro, '12.2', 'Registro de segurança desta inspeção');
  push(comAnexos, '13', TITULO_ANEXOS);
  return s;
}

/** Sem lista de folhas informada, tudo entra — o comportamento do piloto. */
const TUDO: Record<SecaoRelatorio, boolean> = secoesPresentes(undefined);
