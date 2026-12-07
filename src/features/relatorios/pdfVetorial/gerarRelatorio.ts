import { perspectivaAprovadaParaDocumento } from '../../croqui3d/croqui3dIa';
import { girar90, svgParaPng } from './gerarProntuario';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import { registrarCarlito } from './carlito';
import { Documento, type CampoEditavel, type ModoDocumento, type RespiroMedido } from './documento';
import { anexarRastreabilidades, contarPaginasRastreabilidades } from '../rastreabilidadeService';
import { anexarFolhasDeCertificado, contarFolhasDeCertificado } from './certificados';
import { secoesPresentes, type SecaoRelatorio } from './composicao';
import { capaDeSecao } from './decoracaoRelatorio';
import { prepararFotosDescritas, secaoRelatorioImagens } from './relatorioImagens';
import type { MapaOverrides } from '../overridesRelatorio';
import { comIdsEstaveis } from '../../calibracoes/idsInstrumentos';
import { resolverImagem } from '../imagensDoDocumento';
import {
  secoesDoRelatorio,
  TITULO_ANEXOS,
  folhaCapa,
  folhaCategorizacao,
  folhaCroquiEquipamento,
  folhaDadosInspecao,
  folhaDadosTecnicos,
  folhaIdentificacao,
  folhaParecer,
  folhaResumoCalculos,
  folhaSumario,
  folhaUltrassom,
  folhaCroquiUltrassom,
  folhasChecklist,
  folhasExameExterno,
  folhasExameInterno,
  folhasFotosDocumentacao,
  folhasMemoria,
  folhasTesteHidrostatico,
} from './folhas';
import { medirFotos, montarModeloRelatorio, type FontesDoModelo, type FotoModelo, type ModeloRelatorio } from './modelo';
import { baixarFoto, blobParaDataUrl } from '../../../services/fotos';
import { TITULO_LIVRO, TITULO_REGISTRO, TITULO_TERMO, secaoLivroRegistro } from './livroRegistro';
import { folhasAcumulacao } from './folhaAcumulacao';
import { fontesCaldeira, gerarCorpoCaldeira } from './gerarRelatorioCaldeira';
import { incluiFolha } from './composicao';
import { ler } from '../../../services/storage';
import { resolverPlacaReal } from '../placaIdentificacao';

/**
 * Fase 11 · o RELATÓRIO COMPLETO em vetor.
 *
 * ## Duas passagens, e o motivo
 *
 * "Página X de Y" precisa do Y antes da primeira folha. O `putTotalPages` do
 * jsPDF faz substituição de texto no fluxo da página, e isso não é confiável com
 * fonte CID embutida — que é exatamente o nosso caso. Então o documento é gerado
 * DUAS vezes: a primeira, descartada, só conta as folhas; a segunda vale. Custa
 * poucas dezenas de milissegundos e não tem armadilha.
 *
 * ## O que NÃO muda
 *
 * Desde 04/09/2026 este gerador é o PADRÃO das finalizações NOVAS
 * (`nr13_motor_pdf = vetorial`, gravado em produção). O raster
 * (`pdfService.gerarPdfBytes`) continua inteiro no bundle como rollback de um
 * passo. Nenhum PDF histórico é regenerado (§7-quater), e os certificados
 * entram preservados, como anexos.
 *
 * O Livro de Registro e o Termo de Abertura ficaram de fora até a Fase 6.2 — o
 * assistente os oferecia e o PDF os ignorava em silêncio. Hoje são a seção 12
 * (`livroRegistro.ts`), desenhada aqui, e NÃO escrevem no livro: o registro
 * oficial continua sendo criado e trancado na tela do Livro (10B.2).
 */

export interface ResultadoVetorial {
  bytes: Uint8Array;
  paginas: number;
  ms: number;
  /** O modelo usado — a comparação campo a campo lê daqui. */
  modelo: ModeloRelatorio;
  /** Certificados que deviam entrar e não entraram — nunca somem calados. */
  falhasAnexo: string[];
  /**
   * 13D-bis · onde cada campo editável caiu no papel (mm), com o valor
   * resolvido e a origem. É com isto que a prévia monta as áreas clicáveis —
   * o PDF pronto nunca é reaberto para adivinhar qual texto é qual.
   */
  editaveis: CampoEditavel[];
}

export interface OpcoesVetorial {
  /**
   * A lista de folhas do relatório. Sem ela o documento sai sem CERTIFICADO
   * nenhum: é ela que diz quais tipos de padrão anexar e quais folhas de
   * calibração existem.
   */
  documentos?: string[];
  /** Anexar os certificados (padrão: sim quando há `documentos`). */
  certificados?: boolean;
  /**
   * 13B · **removido**. As folhas de calibração deixaram de sair da tela: cada
   * uma é montada sozinha num host isolado (`hostCertificado.ts`). O gerador não
   * lê mais `.relatorio-preview`, e por isso não há mais container a apontar.
   */
  onProgresso?: (feito: number, total: number) => void;
  /**
   * 13D-bis · os overrides manuais DESTE relatório.
   *
   * Vão para o `Documento`, que resolve campo a campo no momento de desenhar.
   * Prévia e emissão usam o MESMO caminho: o PDF arquivado sai exatamente com o
   * conteúdo que o usuário aprovou na tela.
   */
  overrides?: MapaOverrides;
  /**
   * 13D · `preview` desenha o MESMO documento com os campos vazios em
   * amarelo-claro. Não arquiva, não gera SHA oficial, não cria `pdfRef`, não
   * mexe em vencimento e não escreve no Livro — quem faz isso é o "Finalizar",
   * e ele nunca passa por aqui em modo preview.
   */
  modo?: ModoDocumento;
  /**
   * O código do relatório em edição.
   *
   * É por ele que a FOTO da placa é encontrada: a escolha de trocar a placa
   * reconstruída por uma fotografia vale para UM documento, não para o
   * equipamento (ver `placaIdentificacao.ts`). Sem id, o documento sai com a
   * placa reconstruída — que é o padrão.
   */
  idRelatorio?: string;
  /**
   * Fase 5.1 · meta e dados de campo ENTREGUES, para o documento avulso de um
   * ensaio. Com isto o modelo não lê as chaves vivas do relatório em montagem
   * — e quem chama não precisa sobrescrevê-las (ver `FontesDoModelo`). Ausente
   * = o relatório: lê as chaves, como sempre.
   */
  fontes?: FontesDoModelo;
}

/**
 * Emite as folhas na ordem da referência, **respeitando a composição**.
 *
 * `tem` diz quais seções aquele relatório contém — vem da mesma lista de folhas
 * que o visualizador monta. Sem ela, tudo é emitido (a bancada de comparação).
 *
 * Isto não é enfeite: medido no gate, um relatório de 8 folhas saía com 14
 * páginas porque o vetorial emitia ultrassom e teste hidrostático que o
 * inspetor não tinha selecionado. Paginação diferente é esperada; ENSAIO a mais
 * num documento assinado é conteúdo errado.
 */
function emitir(
  doc: Documento,
  m: ModeloRelatorio,
  tem: Record<SecaoRelatorio, boolean>,
  paginas: Map<string, number> = new Map(),
  registrar?: Map<string, number>,
  /** Há certificados anexados depois do corpo (23/11/2026). */
  comAnexos = false,
): void {
  // O sumário da referência traz a PÁGINA de cada seção. Ela só é conhecida
  // depois de desenhar — e o gerador já desenhava duas vezes por causa do
  // "Página X de Y". A 1ª passagem ANOTA (registrar), a 2ª CONSOME
  // (paginas). Nenhuma passagem extra foi criada para isto.
  const marcar = (titulo: string) => {
    if (registrar && !registrar.has(titulo)) registrar.set(titulo, doc.pdf.getNumberOfPages());
  };

  if (tem.capa) folhaCapa(doc, m);
  if (tem.sumario) {
    folhaSumario(doc, m, secoesDoRelatorio(m, tem, comAnexos), paginas);
    marcar('Objetivo');
    marcar('Documentos de referência');
  }
  if (tem.identificacao) {
    folhaIdentificacao(doc, m);
    marcar('Identificação do equipamento');
  }
  if (tem.croqui && m.croquiEquipamento) {
    folhaCroquiEquipamento(doc, m);
    marcar('Croqui do equipamento');
  }
  if (tem.categorizacao) {
    folhaCategorizacao(doc, m);
    marcar('Categorização de risco');
  }
  if (tem.dadosTecnicos) {
    folhaDadosTecnicos(doc, m);
    marcar('Dados técnicos do equipamento (prontuário)');
  }
  if (tem.resumoCalculos) {
    folhaResumoCalculos(doc, m);
    marcar('Resumo de cálculos da PMTA');
  }
  if (tem.memoria) {
    folhasMemoria(doc, m);
    marcar('Memória de cálculo da PMTA');
  }
  if (tem.dadosInspecao) {
    folhaDadosInspecao(doc, m);
    marcar('Exames realizados');
  }
  if (tem.checklist) {
    const antes = doc.pdf.getNumberOfPages();
    folhasChecklist(doc, m);
    // As três folhas do checklist saem juntas; a 1ª é a da documentação e as
    // outras duas vêm logo depois, na ordem em que folhasChecklist as emite.
    if (registrar) {
      registrar.set('Verificação da documentação', antes + 1);
      registrar.set('Checklist NR-13 — parte 1', Math.min(antes + 2, doc.pdf.getNumberOfPages()));
      registrar.set('Checklist NR-13 — parte 2', Math.min(antes + 3, doc.pdf.getNumberOfPages()));
    }
  }
  const antesFotosDoc = doc.pdf.getNumberOfPages();
  folhasFotosDocumentacao(doc, m, {
    documentacao: tem.fotosDocumentacao,
    checklist: tem.fotosChecklist,
  });
  if (registrar && doc.pdf.getNumberOfPages() > antesFotosDoc) {
    if (tem.fotosDocumentacao && m.fotosDocumentacao.length > 0) {
      registrar.set('Registro fotográfico — documentação', antesFotosDoc + 1);
    }
    if (tem.fotosChecklist && m.fotosChecklist.length > 0) {
      const inicio = antesFotosDoc + folhasDeFotos(m.fotosDocumentacao, tem.fotosDocumentacao) + 1;
      registrar.set('Registro fotográfico — checklist', Math.min(inicio, doc.pdf.getNumberOfPages()));
    }
  }
  if (tem.exameExterno) {
    const antes = doc.pdf.getNumberOfPages();
    folhasExameExterno(doc, m, tem.fotosExterno);
    marcarExame(registrar, 'Exame externo', 'Registro fotográfico — exame externo', antes, doc, m.visualExterno.fotos, tem.fotosExterno);
  }
  if (tem.exameInterno) {
    const antes = doc.pdf.getNumberOfPages();
    folhasExameInterno(doc, m, tem.fotosInterno);
    marcarExame(registrar, 'Exame interno', 'Registro fotográfico — exame interno', antes, doc, m.visualInterno.fotos, tem.fotosInterno);
  }
  if (tem.ultrassom) {
    folhaUltrassom(doc, m);
    marcar('Medição de espessura por ultrassom');
    // 7.4.1 · o MAPA dos pontos, logo depois da tabela que os lista. Ele se
    // recusa a sair quando não há nenhuma leitura — e por isso a página do
    // sumário só é marcada se a folha realmente existiu.
    if (folhaCroquiUltrassom(doc, m)) marcar('Mapa dos pontos de medição de espessura');
  }
  if (tem.th) {
    const antes = doc.pdf.getNumberOfPages();
    folhasTesteHidrostatico(doc, m, tem.fotosTh);
    if (registrar) {
      registrar.set('Teste hidrostático', antes + 1);
      if (tem.fotosTh && m.th.fotos.length > 0) {
        registrar.set(
          'Registro fotográfico — teste hidrostático',
          Math.max(antes + 1, doc.pdf.getNumberOfPages() - folhasDeFotos(m.th.fotos, true) + 1),
        );
      }
    }
  }
  // 7.6 · 21/10/2026 — o Ensaio de Acumulação (só caldeira), logo depois do TH.
  if (tem.acumulacao && m.acumulacao) {
    const antes = doc.pdf.getNumberOfPages();
    folhasAcumulacao(doc, m, true);
    if (registrar) {
      registrar.set('Ensaio de acumulação', antes + 1);
      // A folha de dados é elástica e pode passar de uma página: conta as de fotos do fim.
      if (m.acumulacao.fotos.length > 0)
        registrar.set(
          'Registro fotográfico — ensaio de acumulação',
          Math.max(antes + 2, doc.pdf.getNumberOfPages() - folhasDeFotos(m.acumulacao.fotos, true) + 1),
        );
    }
  }
  // 8.4 · Fase 5.2 — o Relatório de Imagens, pelo MESMO desenho do avulso
  // (`secaoRelatorioImagens` → `desenharFotosDescritas`), no cabeçalho, rodapé
  // e paginação deste documento. Depois dos ensaios e antes do parecer.
  if (tem.imagens && m.relatorioImagens.desenho.length > 0) {
    const antes = doc.pdf.getNumberOfPages();
    secaoRelatorioImagens(doc, m.relatorioImagens.desenho);
    if (registrar) registrar.set('Relatório de imagens', antes + 1);
  }
  if (tem.parecer) {
    folhaParecer(doc, m);
    marcar('Recomendações de segurança');
    marcar('Parecer técnico conclusivo');
    marcar('Data para a próxima inspeção');
  }
  // 12 · Fase 6.2 — o LIVRO DE REGISTRO DE SEGURANÇA, depois do parecer e antes
  // dos anexos (calibrações, padrões): a ordem do §7 (21 · Registro Seg., 22 ·
  // Calibrações). Só com a folha na composição — até aqui ela era ignorada.
  if (tem.livro || tem.termoAbertura) {
    const p = secaoLivroRegistro(doc, m, tem);
    if (registrar) {
      registrar.set(TITULO_LIVRO, (p.termo ?? p.registro)!);
      if (p.termo) registrar.set(TITULO_TERMO, p.termo);
      if (p.registro) registrar.set(TITULO_REGISTRO, p.registro);
    }
  }
  // 13 · ANEXOS (23/11/2026) — a capa de seção dos certificados, no mesmo
  // desenho da caldeira (número como marca d'água, faixa ardósia, quadradinhos).
  // Antes o primeiro certificado entrava colado no fim do corpo, sem aviso.
  if (comAnexos) {
    doc.novaFolha();
    capaDeSecao(doc.pdf, doc.y, '13', TITULO_ANEXOS, [
      'Os certificados de calibração dos instrumentos e dos padrões seguem anexados a partir da próxima página.',
    ]);
    marcar(TITULO_ANEXOS);
  }
}

/** Quantas folhas uma lista de fotos ocupa — 4 por folha, zero se vazia (§5). */
function folhasDeFotos(lista: FotoModelo[], habilitada = true): number {
  return habilitada ? Math.ceil(lista.length / 4) : 0;
}

function marcarExame(
  registrar: Map<string, number> | undefined,
  tituloExame: string,
  tituloFotos: string,
  antes: number,
  doc: Documento,
  fotos: FotoModelo[],
  comFotos = true,
): void {
  if (!registrar) return;
  registrar.set(tituloExame, antes + 1);
  const paginasFotos = folhasDeFotos(fotos, comFotos);
  if (paginasFotos > 0) {
    registrar.set(tituloFotos, Math.max(antes + 1, doc.pdf.getNumberOfPages() - paginasFotos + 1));
  }
}

/**
 * Mede as fotos ANTES de desenhar.
 *
 * O piloto assumia 4:3 e centralizava; foto em retrato ficava com sobra
 * lateral. A proporção real é lida uma vez, aqui, e viaja no modelo.
 */
/**
 * As fotos que estão no COFRE viram imagem.
 *
 * Toda foto de campo posterior a 10/08/2026 é `{ ref }` — caminho no bucket,
 * sem bytes. Este passo baixa cada uma (o cofre local primeiro, o bucket
 * depois) e a devolve como dataURL. Sem ele o documento vetorial saía com ZERO
 * folha de registro fotográfico mesmo com 27 fotos gravadas, e sem erro
 * nenhum: o filtro do modelo descartava tudo que não fosse Base64 (E2E de
 * 05/09/2026).
 *
 * Foto que não resolve é DESCARTADA, não inventada — e o console registra.
 */
async function resolverFotos(lista: FotoModelo[]): Promise<FotoModelo[]> {
  const resolvidas = await Promise.all(
    lista.map(async (f) => {
      if (f.dataUrl.startsWith('data:image') || !f.ref) return f;
      try {
        const blob = await baixarFoto(f.ref);
        if (!blob) return { ...f, dataUrl: '' };
        return { ...f, dataUrl: await blobParaDataUrl(blob) };
      } catch (e) {
        console.error('Falha ao resolver a foto do cofre para o relatório:', f.ref?.path, e);
        return { ...f, dataUrl: '' };
      }
    }),
  );
  return resolvidas.filter((f) => f.dataUrl.startsWith('data:image'));
}

async function comFotosMedidas(m: ModeloRelatorio): Promise<ModeloRelatorio> {
  const [doc, chk, ve, vi, th] = await Promise.all([
    resolverFotos(m.fotosDocumentacao).then(medirFotos),
    resolverFotos(m.fotosChecklist).then(medirFotos),
    resolverFotos(m.visualExterno.fotos).then(medirFotos),
    resolverFotos(m.visualInterno.fotos).then(medirFotos),
    resolverFotos(m.th.fotos).then(medirFotos),
  ]);
  // 21/10/2026 · fotos da acumulação: só existe em caldeira; `null` não baixa nada.
  const acumulacao = m.acumulacao
    ? { ...m.acumulacao, fotos: await resolverFotos(m.acumulacao.fotos).then(medirFotos) }
    : null;
  return {
    ...m,
    fotosDocumentacao: doc,
    fotosChecklist: chk,
    visualExterno: { ...m.visualExterno, fotos: ve },
    visualInterno: { ...m.visualInterno, fotos: vi },
    th: { ...m.th, fotos: th },
    acumulacao,
  };
}

/**
 * Páginas que serão acrescentadas ao fim: folhas de calibração + certificados
 * dos padrões. Zero quando o relatório não leva certificado nenhum.
 */
async function contarPaginasAnexadas(opcoes: OpcoesVetorial): Promise<number> {
  const documentos = opcoes.documentos ?? [];
  if (opcoes.certificados === false || documentos.length === 0) return 0;
  try {
    return (
      contarFolhasDeCertificado(documentos) + (await contarPaginasRastreabilidades(documentos))
    );
  } catch (e) {
    // Falhar a contagem não pode derrubar o relatório: sem ela o total volta a
    // ser só o do corpo, que é o comportamento anterior.
    console.error('Falha ao contar as páginas anexadas; o total usará só o corpo.', e);
    return 0;
  }
}

/**
 * O relatório completo de CALDEIRA usa `gerarCorpoCaldeira`. "Completo" = sem
 * lista (a bancada), ou com capa, sumário, prontuário ou relatório de inspeção
 * na composição — o documento avulso de um ensaio (só a folha do ensaio) segue
 * no caminho de sempre.
 */
export function ehRelatorioCompletoDeCaldeira(tag: string, documentos?: string[]): boolean {
  let info: { tipo?: unknown; subtipo?: unknown } | null;
  try {
    info = ler<{ tipo?: unknown; subtipo?: unknown }>(`nr13_info_${tag}`);
  } catch {
    info = null;
  }
  if (info?.tipo !== 'caldeira') return false;
  // Só a flamotubular (a única que o sistema cria): caldeira legada de outro
  // subtipo segue no caminho de sempre, sem fórmulas que não são as dela.
  if (info.subtipo && info.subtipo !== 'flamotubular') return false;
  if (!documentos || documentos.length === 0) return true;
  return incluiFolha(
    documentos,
    'CAPA.HTML',
    'SUMARIO.HTML',
    'CALD-PRONTUARIO.HTML',
    'CALD-ACESSORIOS.HTML',
    'CALD-RELATORIO-INSPECAO.HTML',
    'CALD-CALCULOS.HTML',
    'PRONTUARIO.HTML',
    'INSPECOES.HTML',
    'CONCLUSAO.HTML',
  );
}

export async function gerarRelatorioVetorial(
  tag: string,
  opcoes: OpcoesVetorial = {},
): Promise<ResultadoVetorial> {
  const inicio = performance.now();
  const modelo = await comFotosMedidas(montarModeloRelatorio(tag, opcoes.fontes));
  // A foto de CAPA da ficha mora no cofre desde 10/08/2026 (`{ ref }`, sem
  // bytes) — o mesmo caminho das fotos de campo, e por isso o mesmo resolvedor.
  // Sem este passo a capa fica vazia mesmo com a foto visível na ficha.
  if (!modelo.fotoCapa && modelo.fotoCapaRef) {
    const [resolvida] = await resolverFotos([{ dataUrl: '', descricao: '', ref: modelo.fotoCapaRef }]);
    modelo.fotoCapa = resolvida?.dataUrl ?? null;
  }
  // A placa REAL vem do cofre/bucket, então só dá para resolver aqui — o modelo
  // é montado de forma síncrona. Sem foto, `placaReal` fica `null` e a folha
  // desenha a placa reconstruída.
  modelo.placaReal = await resolverPlacaReal(tag, opcoes.idRelatorio);

  // Bloco 1 · as imagens que o RELATÓRIO trocou (foto de capa, logo).
  //
  // O override guarda o caminho do arquivo no cofre; aqui ele vira a imagem.
  // `branco` (o usuário removeu de propósito) resolve para 'sem imagem' e a
  // área fica vazia — a foto do cadastro NÃO volta sozinha.
  // Os ids do quadro 7.1.1 deixaram de ser posicionais (22/09/2026). A tradução
  // oficial mora em `sanear`, por onde passa quem carrega do storage; aqui ela é
  // repetida porque o gerador aceita um mapa vindo de QUALQUER chamador, e um
  // mapa não traduzido imprimiria o override de um instrumento em outro.
  const ovr = comIdsEstaveis(opcoes.overrides ?? {});
  const fotoDoRelatorio = await resolverImagem(ovr['capa.foto']?.modo === 'manual' ? ovr['capa.foto'].valor : null);
  if (fotoDoRelatorio) modelo.fotoCapa = fotoDoRelatorio.dataUrl;
  else if (ovr['capa.foto']?.modo === 'branco') modelo.fotoCapa = null;

  // A PLACA do documento: o override vale para ESTE relatório e vence a foto
  // do equipamento. `branco` (o usuário clicou "Remover imagem" na placa) volta
  // para a placa RECONSTRUÍDA — que é informação verdadeira, não um vazio.
  const placaDoRelatorio = await resolverImagem(ovr['placa.foto']?.modo === 'manual' ? ovr['placa.foto'].valor : null);
  if (placaDoRelatorio) {
    modelo.placaReal = { dataUrl: placaDoRelatorio.dataUrl, proporcao: placaDoRelatorio.proporcao ?? 1.6 };
  } else if (ovr['placa.foto']?.modo === 'branco') {
    modelo.placaReal = null;
  }

  // A LOGO da empresa também mora no cofre desde 10/08/2026, e o snapshot
  // congelado do relatório NÃO leva o base64 (`snapshotEmpresa` o remove quando
  // há `logoRef`). Sem este passo o cabeçalho de todas as 23 folhas sai vazio
  // com a logo cadastrada e visível em "Meus dados".
  if (!modelo.empresa.logo && modelo.empresa.logoRef) {
    const [logo] = await resolverFotos([{ dataUrl: '', descricao: '', ref: modelo.empresa.logoRef }]);
    modelo.empresa = { ...modelo.empresa, logo: logo?.dataUrl ?? null };
  }

  // E as RUBRICAS, pela mesma razão e pelo mesmo caminho — `snapshotAssinantes`
  // congela `assinaturaRef` OU a dataURL, nunca as duas. Sem este passo o
  // documento sai SEM a assinatura do engenheiro, que é o pior lugar possível
  // para uma imagem faltar.
  modelo.assinantes = await Promise.all(
    modelo.assinantes.map(async (a) => {
      if (a.rubrica || !a.rubricaRef) return a;
      const [img] = await resolverFotos([{ dataUrl: '', descricao: '', ref: a.rubricaRef }]);
      return { ...a, rubrica: img?.dataUrl ?? null };
    }),
  );

  const logoDoRelatorio = await resolverImagem(ovr['cabecalho.logo']?.modo === 'manual' ? ovr['cabecalho.logo'].valor : null);
  const logoResolvida = logoDoRelatorio ? logoDoRelatorio.dataUrl : ovr['cabecalho.logo']?.modo === 'branco' ? null : modelo.empresa.logo;

  const novoPdf = () => new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const cab = {
    logo: logoResolvida,
    numeroRelatorio: modelo.numeroRelatorio,
    rodape: [modelo.empresa.razao, modelo.empresa.endereco, modelo.empresa.contato] as [string, string, string],
  };

  // ── CALDEIRA FLAMOTUBULAR (22/10/2026) ────────────────────────────────
  // O relatório COMPLETO de caldeira tem gerador próprio (ordem, seções e
  // anexos da referência). O documento AVULSO de um ensaio continua aqui, no
  // caminho de sempre. Vaso e autoclave nunca entram neste desvio.
  if (ehRelatorioCompletoDeCaldeira(tag, opcoes.documentos)) {
    const { meta, injecao } = fontesCaldeira(opcoes.fontes);
    const r = await gerarCorpoCaldeira({
      tag,
      modelo,
      documentos: opcoes.documentos ?? [],
      meta,
      injecao,
      certificados: opcoes.certificados !== false,
      modo: opcoes.modo ?? 'final',
      overrides: ovr,
      cab,
      novoPdf,
      temBase: secoesPresentes(opcoes.documentos),
    });
    return {
      bytes: r.bytes,
      paginas: r.paginas,
      ms: Math.round(performance.now() - inicio),
      modelo,
      falhasAnexo: r.falhasAnexo,
      editaveis: r.editaveis,
    };
  }

  // 1ª passagem: contar. O total ainda é desconhecido, então o cabeçalho
  // escreve um número provisório que ninguém verá — este PDF é descartado.
  const contagem = novoPdf();
  await registrarCarlito(contagem);
  const rascunho = new Documento(contagem, cab, 0, opcoes.modo ?? 'final', ovr);
  const tem = secoesPresentes(opcoes.documentos);
  // 07/12/2026 · 3.1 · as vistas do croqui (SVG) rasterizadas UMA vez, antes
  // das duas passagens — o mesmo caminho do prontuário.
  const croquis = new Map<string, { png: string; proporcao: number }>();
  if (tem.croqui && modelo.croquiEquipamento) {
    const c = modelo.croquiEquipamento.croqui;
    for (const [nome, svg] of [
      ['longitudinal', c.longitudinal],
      ['transversal', c.transversal],
      ['detalhe', c.detalheTampo],
      ['perspectiva', c.perspectiva],
      ['elevacao', c.elevacao],
      ['topo', c.topo],
    ] as [string, string | null][]) {
      if (!svg) continue;
      const aprovada = nome === 'perspectiva' ? await perspectivaAprovadaParaDocumento(tag, svg) : null;
      const png = await svgParaPng(aprovada ?? svg, nome === 'perspectiva' ? 1400 : 1800);
      if (!png) continue;
      croquis.set(svg, png);
      if (nome === 'longitudinal') {
        const girada = await girar90(png.png);
        if (girada) croquis.set(`${svg}#girado`, girada);
      }
    }
  }
  (rascunho as unknown as { __croquis: typeof croquis }).__croquis = croquis;
  // 8.4 · as fotos descritas só são preparadas se a seção foi ESCOLHIDA. Pela
  // mesma porta do avulso: foto que não carrega para a geração, nomeada.
  if (tem.imagens && modelo.relatorioImagens.fotos.length > 0) {
    modelo.relatorioImagens = {
      ...modelo.relatorioImagens,
      desenho: await prepararFotosDescritas(modelo.relatorioImagens.fotos),
    };
  }
  const paginasDasSecoes = new Map<string, number>();
  const respiro: RespiroMedido = {};
  // A 1ª passagem também MEDE o que sobrou no pé das folhas elásticas — a de
  // verificação da documentação e a de ultrassom têm conteúdo curto e fixo, e
  // terminavam no meio do papel. A 2ª passagem distribui essa sobra entre as
  // linhas, em vez de empurrar tudo para um retângulo em branco.
  rascunho.aoFecharSecaoElastica = (m) => {
    respiro[m.chave] = { sobra: m.sobra, linhas: m.linhas, folhaFinal: m.folhaFinal };
  };
  // Os anexos são contados ANTES da 1ª passagem: com eles, o corpo ganha a capa
  // da seção 13 (23/11/2026), e a contagem precisa incluí-la.
  const anexas = await contarPaginasAnexadas(opcoes);
  emitir(rascunho, modelo, tem, new Map(), paginasDasSecoes, anexas > 0);
  const paginasDoCorpo = contagem.getNumberOfPages();

  // O "de Y" tem que dizer o tamanho do arquivo que o usuário vai receber, e o
  // arquivo inclui os certificados anexados ao fim. Sem esta soma, a última
  // folha de um relatório com certificado dizia "22 de 22" num PDF de 27
  // páginas. Os anexos não são NUMERADOS — são documentos de terceiro e não se
  // carimbam (a própria folha CERTIFICADO-CAL esconde o número em produção) —
  // mas contam no total.
  const total = paginasDoCorpo + anexas;

  // 2ª passagem: para valer, já com "Página X de Y" correto.
  const desenhar = async (totalDoRodape: number) => {
    const p = novoPdf();
    await registrarCarlito(p);
    const d = new Documento(p, cab, totalDoRodape, opcoes.modo ?? 'final', ovr, respiro);
    (d as unknown as { __croquis: typeof croquis }).__croquis = croquis;
    emitir(d, modelo, tem, paginasDasSecoes, undefined, anexas > 0);
    return d;
  };

  let doc = await desenhar(total);

  // O RODAPÉ NÃO PODE MENTIR: se a 2ª passagem terminar com um número de
  // folhas diferente do que a 1ª contou — o respiro pode mudar uma quebra —,
  // o documento é desenhado de novo com o total certo. Custa uma passagem, e
  // só no caso em que o "de Y" estaria errado.
  if (doc.pdf.getNumberOfPages() !== total - anexas) {
    doc = await desenhar(doc.pdf.getNumberOfPages() + anexas);
  }

  const pdf = doc.pdf;
  let bytes = new Uint8Array(pdf.output('arraybuffer'));
  let paginas = pdf.getNumberOfPages();
  const falhasAnexo: string[] = [];

  // ── CERTIFICADOS ──────────────────────────────────────────────────────────
  // O corpo do relatório é vetor; os certificados entram DEPOIS e preservados.
  // Falha em anexar NÃO invalida o relatório — ela volta nomeada, do mesmo
  // jeito que no gerador raster, para o chamador avisar o usuário.
  const documentos = opcoes.documentos ?? [];
  if (opcoes.certificados !== false && documentos.length > 0) {
    // 1. Folhas de calibração (HTML montado): rasterizadas UMA A UMA.
    try {
      const cal = await anexarFolhasDeCertificado(bytes, documentos, tag);
      if (cal.anexadas > 0) bytes = new Uint8Array(cal.bytes);
      falhasAnexo.push(...cal.falhas);
    } catch (e) {
      console.error('Falha ao anexar as folhas de certificado de calibração:', e);
      falhasAnexo.push('folhas de calibração');
    }
    // 2. Certificados dos padrões: PÁGINAS COPIADAS do PDF original (pdf-lib),
    //    sem rasterizar — é a mesma função que o gerador raster usa.
    try {
      const r = await anexarRastreabilidades(bytes.slice().buffer as ArrayBuffer, documentos);
      if (r.anexados > 0) bytes = new Uint8Array(r.bytes);
      falhasAnexo.push(...r.falhas);
    } catch (e) {
      console.error('Falha ao anexar as rastreabilidades ao relatório vetorial:', e);
      falhasAnexo.push('certificados padrão');
    }
    paginas = (await PDFDocument.load(bytes)).getPageCount();
  }

  return {
    bytes,
    paginas,
    ms: Math.round(performance.now() - inicio),
    modelo,
    falhasAnexo,
    editaveis: doc.editaveis,
  };
}

/**
 * 13D · a PRÉVIA do relatório — o mesmo gerador, em modo `preview`.
 *
 * Existe como função própria para que o caminho seja impossível de confundir
 * com o da emissão: ela devolve **bytes e nada mais**. Não publica artefato,
 * não calcula SHA oficial, não grava `pdfRef`, não toca no histórico, no
 * vencimento nem no Livro. Quem faz tudo isso é `salvarHistorico`, que chama o
 * gerador em modo `final`.
 *
 * ## Os ANEXOS entram na prévia (09/09/2026)
 *
 * Eles ficavam de fora para poupar a rasterização das folhas de calibração, e
 * isso quebrava a promessa da Fase 13D: a prévia deixava de ser o documento. Na
 * tela o buraco era preenchido por OUTRO bloco — `AnexosRastreabPreview`,
 * imagens soltas embaixo do visualizador —, e o resultado parecia dois
 * documentos, com um vão entre eles.
 *
 * Agora a prévia gera com `certificados: true`: os anexos entram nos MESMOS
 * bytes, pelo mesmo caminho da emissão (páginas copiadas pelo pdf-lib, sem
 * rasterizar, sem carimbo por cima), e o visualizador rola do corpo para o
 * anexo sem costura. O "Página X de Y" passa a contar o arquivo inteiro, que é
 * o número que o documento emitido vai ter.
 *
 * O custo é real e conhecido: cada folha de calibração da composição custa uma
 * rasterização no host isolado. Ele é aceito porque prévia que não mostra o
 * anexo é prévia de outro documento.
 */
export async function gerarPreviaRelatorio(
  tag: string,
  documentos: string[],
  overrides: MapaOverrides = {},
  idRelatorio?: string,
): Promise<{ bytes: Uint8Array; paginas: number; ms: number; editaveis: CampoEditavel[] }> {
  const r = await gerarRelatorioVetorial(tag, {
    documentos,
    certificados: true,
    modo: 'preview',
    overrides,
    idRelatorio,
  });
  return { bytes: r.bytes, paginas: r.paginas, ms: r.ms, editaveis: r.editaveis };
}
