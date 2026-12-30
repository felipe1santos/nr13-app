import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import RelatoriosV9 from '../features/relatorios/RelatoriosV9';
import {
  alvoLegadoDaUrl,
  escolhaProntaDoState,
  modoRelatorios,
  papelDaTelaLegada,
  telaInicialDoEditor,
  urlDoEditor,
  urlDoLegado,
} from '../features/relatorios/rotaRelatorios';
import { usePalcoDocumento } from '../features/documentos/usePalcoDocumento';
import { paramsSomenteLeitura, travarIframeSomenteLeitura } from '../features/documentos/somenteLeituraDoc';
import { acompanharCamposVazios } from '../features/documentos/camposVazios';
import CardPlacaIdentificacao from '../features/relatorios/CardPlacaIdentificacao';
import MenuMais from '../components/MenuMais';
import BarraDocumento from '../features/relatorios/BarraDocumento';
import ModalMedicoes from '../features/relatorios/ModalMedicoes';
import ModalLaudo from '../features/relatorios/ModalLaudo';
import { CAMPOS_SO_DO_PAINEL } from '../features/relatorios/destinoPendencia';
import { edicaoAtual, folhaTravadaPelaEdicaoReact } from '../features/relatorios/edicaoReact';
import PreviaVetorial from '../features/relatorios/PreviaVetorial';
import { previaAtual } from '../features/relatorios/previaDocumento';
import { fluxoDaTela, montaIframes, motorPossivel, papelDaPrevia,
  precisaPainelDeLaudo, precisaPalco } from '../features/relatorios/fluxoDocumento';
import {
  carregarOverrides,
  contarOverrides,
  gravarOverrides,
  semOverride,
  type MapaOverrides,
} from '../features/relatorios/overridesRelatorio';
import { drenarPonte } from '../services/ponteTemplates';
import { ler, salvar } from '../services/storage';
import RecusaPalco from '../components/RecusaPalco';
import CatalogoRelatoriosV9 from '../features/relatorios/CatalogoRelatoriosV9';
import {
  abrirEquipamentoParaRelatorio,
} from '../features/relatorios/catalogoRelatorios';
import ModalNovaInspecao from '../features/relatorios/ModalNovaInspecao';
import ModalSelecionarContainer from '../features/relatorios/ModalSelecionarContainer';
import { carregarContainer } from '../features/inspecoes/inspecaoService';
import { resumirContainer } from '../features/inspecoes/resumoContainer';
import { impedimentoRelatorioImagens } from '../features/relatorios/relatorioImagensNoRelatorio';
import {
  expandirFolhasFoto,
  expandirMemorial,
  filtrarDocumentosValidos,
  filtrarFolhasFotoVazias,
  gravarAssinantesRel,
  gravarInspecaoOrigemAtual,
  gravarMetaAtual,
  carregarRelatorio,
  listarHistorico,
  montarListaComTermoAbertura,
  obterAssinantesRel,
  salvarNoHistorico,
  snapshotAssinantes,
  snapshotEmpresa,
  type AssinanteTermoLivro,
  type AssinantesRelatorio,
} from '../features/relatorios/relatoriosService';
import { expandirFolhasUltrassom } from '../features/relatorios/ultrassomPaginacao';
import ModalFinalizar from '../features/relatorios/ModalFinalizar';
import { nomeDoDocumento, nomeSugerido } from '../features/relatorios/nomeDocumento';
import PainelPiloto from '../features/relatorios/pdfVetorial/PainelPiloto';
import { validarParaFinalizar, type LaudoConclusao, type ResultadoValidacao } from '../features/relatorios/validacaoFinalizacao';
import { salvarRascunho as gravarRascunho } from '../features/relatorios/historicoRelatorios';
import { ehRascunhoConhecido } from '../features/relatorios/rascunhos';
import { duplicarRelatorio } from '../features/relatorios/duplicarRelatorio';
import { pmtaDoDocumentoMpa, tipoDaTag } from '../features/equipamento/perfilEquipamento';
import { categoriaExibida } from '../features/caldeira/categoriaExibida';
import { prazoMaximoCaldeira, proximasSugeridasCaldeira, somarMesesBr } from '../features/caldeira/prazosCaldeira';
import { abrirRelatorio, avisoDaAbertura } from '../features/relatorios/aberturaRelatorio';
import { ultimaLacrada, type LivroEntrada } from '../features/relatorios/livroLacre';
import { listarFuncionarios } from '../features/cadastros/cadastroService';
import type { Funcionario } from '../features/cadastros/tipos';
import { validadesPorRelatorio, vincularLotesPendentes } from '../features/calibracoes/componentesService';
import { listarRastreabilidadesAtivas, rastreabilidadesParaRelatorio } from '../features/relatorios/rastreabilidadeService';
import { listarCalibracoes, snapshotCalibracoesDosDocs } from '../features/calibracoes/calibracaoService';
import type { DadosCalibracao } from '../features/calibracoes/tipos';
import ModalCertificadosRelatorio from '../features/relatorios/ModalCertificadosRelatorio';
import { carregarCalibracoes, certificadosDesatualizados, marcarLotesUsados, trocarCertificados } from '../features/relatorios/certificadosDoRelatorio';
import AnexosRastreabPreview from '../features/relatorios/AnexosRastreabPreview';
import { registrarUso } from '../services/usoMetricas';
import { avisarBloqueioDocumentos, documentosBloqueados } from '../services/trial';
import { mascararData } from '../services/mascaras';
import { exportarPdf, gerarPdfBytes } from '../features/relatorios/pdfService';
import { modeloDaEmpresa, motorDoRelatorio } from '../features/relatorios/modeloDocumento';
import { ehRelatorioCompletoDeCaldeira, gerarPreviaRelatorio, gerarRelatorioVetorial } from '../features/relatorios/pdfVetorial/gerarRelatorio';
import { publicarArtefato, artefatoDe } from '../features/relatorios/artefatoRelatorio';
import { anexarArt } from '../features/relatorios/anexoArt';
import { imprimirRelatorio, prepararFolhasImpressao, limparFolhasImpressao } from '../features/relatorios/printService';
import { ehRascunho, numeroDoRelatorio, temArtefato, temTemplateHtml, type RelatorioIndiceItem, type RelatorioMeta, type RelatorioSalvo, type TipoInspecao } from '../features/relatorios/tipos';
import { ContextoAnotacoes, useEstadoAnotacoes } from '../features/relatorios/anotacoes/contexto';
import { aplicarAnotacoes } from '../features/relatorios/anotacoes/aplicarAnotacoes';
import { copiaAnotadaDoArtefato } from '../features/relatorios/anotacoes/copiaAnotada';
import { nomeDaCopiaAnotada } from '../features/relatorios/anotacoes/modelo';
import VisualizadorPdf, { abrirPdfEmAba, baixarPdfArquivado, baixarPdfDeBytes, imprimirPdfArquivado } from '../components/VisualizadorPdf';
import { fonteDeImpressao, rotuloImpressao } from '../features/documentos/fonteImpressao';
import { Icone } from '../components/Icone';
import './relatorios.css';
import PaginaA4 from '../components/PaginaA4';

// `criacao` é a etapa entre escolher o equipamento e montar o documento: ela
// não mostra lista nenhuma, só o modal de folhas por cima.
/**
 * `montando` (09/09/2026) é a tela de quem NÃO tem pergunta nenhuma a fazer: a
 * criação chegou decidida de `/relatorios` e o editor só precisa montar o
 * documento. Ela existe para que o valor inicial de `tela` nunca mais seja o
 * seletor de equipamento num fluxo que já escolheu o equipamento.
 */
type Tela = 'equipamentos' | 'montando' | 'criacao' | 'historico' | 'visualizador';
type EtapaModal = 'nenhuma' | 'documentos' | 'container';

const TIPOS_INSPECAO: TipoInspecao[] = ['Inspeção Inicial', 'Inspeção Periódica', 'Inspeção Extraordinária'];

const hoje = () => new Date().toLocaleDateString('pt-BR');

const IconeOlho = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconeDuplicar = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const IconeLapis = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </svg>
);

const IconePdf = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6Z" opacity="0.15" />
    <path d="M14 2v6h6" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

/**
 * A meta de um relatório NOVO.
 *
 * `modeloDocumento` é carimbado AQUI, no nascimento do rascunho, e não na
 * finalização: é isso que faz a configuração da empresa valer para o próximo
 * relatório sem alcançar o que já estava em andamento (Fase 12B).
 */
function metaPadrao(tipo: TipoInspecao): RelatorioMeta {
  return {
    modeloDocumento: modeloDaEmpresa(),
    codigo: `REL-${Date.now()}`,
    emissao: hoje(),
    validade: '',
    execucaoInspecao: hoje(),
    proximaInspecaoInterna: '',
    proximaInspecaoExterna: '',
    validadeValvula: '',
    tipoInspecao: tipo,
    phNome: '',
    phCrea: '',
    tecnicoNome: '',
    art: '',
  };
}


function RelatoriosLegado() {
  const navegar = useNavigate();

  /**
   * A CONFIGURAÇÃO já escolhida no assistente de `/relatorios` — tipo, folhas
   * e, desde 09/09/2026, o CONTAINER.
   *
   * Vem no `state` da navegação, não na URL: são dezenas de nomes de arquivo, e
   * uma query com isso dentro seria ilegível, quebraria ao ser copiada e viraria
   * um segundo formato de "o que compõe o relatório" — quando o formato de
   * verdade é o `documentos` do registro.
   *
   * Lida uma vez, na montagem. Sem ela nada muda: o editor abre e pergunta, que
   * é o caminho de sempre e o que o `?legado=1` continua fazendo.
   */
  const escolhaPronta = useRef(escolhaProntaDoState(window.history.state?.usr));

  /**
   * A tela de fundo nasce decidida, e não em `useEffect`.
   *
   * Era daqui que saía a duplicidade: `useState<Tela>('equipamentos')` pintava
   * "Para qual equipamento?" e o efeito de montagem só abria o modal do
   * container por cima — sem nunca trocar o fundo. Ver `telaInicialDoEditor`.
   */
  const [tela, setTela] = useState<Tela>(() =>
    telaInicialDoEditor(window.history.state?.usr, window.location.search),
  );

  /**
   * O PAPEL desta tela, decidido pela ROTA — nunca por heurística.
   *
   * 1. `editor` (`?editor=1`): criar ou continuar um documento. A lista
   *    canônica é `/relatorios`, e este papel NUNCA mostra lista de relatório.
   * 2. `legado` (`?legado=1&tag=…`): abrir documento anterior ao §7-quater,
   *    sem PDF arquivado, que só esta tela sabe remontar. Aí o histórico por
   *    TAG é o destino legítimo — é a única forma de achar um documento que
   *    não está na projeção.
   *
   * ## O QUE ESTAVA ERRADO (06/09/2026)
   *
   * A decisão era `alvoLegadoDaUrl(search) === null`, ou seja "tem `tag` na
   * URL?". As DUAS rotas têm `tag`. Resultado:
   * `/relatorios?editor=1&tag=…&rel=…` — a URL que "continuar editando" gera —
   * era classificada como legado e montava o "Histórico de Relatórios" daquele
   * equipamento, com outra tabela e outro "+ Criar Relatório" dentro. No
   * caminho feliz o histórico era um piscar, porque `visualizar` trocava a tela
   * logo depois; quando o registro não carregava, `visualizar` voltava cedo e o
   * usuário FICAVA na segunda lista. Foi assim que o dono a encontrou.
   */
  const papel = useRef(papelDaTelaLegada(window.location.search));
  const [termoCatalogo, setTermoCatalogo] = useState('');
  const [tag, setTag] = useState('');
  const [etapaModal, setEtapaModal] = useState<EtapaModal>('nenhuma');
  /**
   * O nome ESCOLHIDO para o documento. `null` = ninguém escolheu, e vale o
   * sugerido — que é o que o sistema sempre usou.
   *
   * Mora aqui, e não dentro do modal de finalizar, porque o mesmo nome vale
   * para o registro, para a lista e para o arquivo baixado; um estado por
   * lugar seria o começo dos três discordarem.
   */
  const [nomeEscolhido, setNomeEscolhido] = useState<string | null>(null);
  // `pendenteEstado` no nome porque `finalizarGeracao` também aceita a escolha
  // por parâmetro: o React não teria gravado este estado a tempo quando a
  // criação chega pronta de `/relatorios`.
  const [pendenteEstado, setPendente] = useState<{ tipo: TipoInspecao; docs: string[] } | null>(null);
  const [documentos, setDocumentos] = useState<string[] | null>(null);
  const [meta, setMeta] = useState<RelatorioMeta | null>(null);
  const [somenteLeitura, setSomenteLeitura] = useState(false);
  const [versao, setVersao] = useState(0);
  /**
   * Sobe quando um PAINEL grava — Configurações, Medições ou Laudo. A prévia
   * vetorial refaz o documento sozinha nesse caso: o usuário chegou ali pela
   * barra "O que falta", preencheu e mandou aplicar; pedir que ele procure um
   * segundo botão com outro nome para ver o efeito é devolver o trabalho que a
   * barra existe para poupar. Ver `PreviaVetorial`.
   */
  const [aplicadoEm, setAplicadoEm] = useState(0);
  const [modalCertificados, setModalCertificados] = useState(false);
  /** Quantos certificados do rascunho aberto já têm um mais novo do mesmo instrumento. */
  const [certsAntigos, setCertsAntigos] = useState(0);
  // Relatório finalizado sendo VISTO pelo arquivo (não remontado). Null = fluxo
  // legado. Declarado aqui em cima porque o palco depende dele.
  const [relatorioArquivado, setRelatorioArquivado] = useState<RelatorioSalvo | null>(null);
  // Destino da barra do visualizador dentro da BarraDocumento (portal).
  const [slotBarra, setSlotBarra] = useState<HTMLDivElement | null>(null);
  // Uma lista de anotações por DOCUMENTO aberto: trocar de relatório as descarta.
  const anotacoes = useEstadoAnotacoes(relatorioArquivado?.id ?? meta?.codigo ?? tag);
  // 13C · qual superfície edita os dois campos que a folha gravava. `iframe` é o
  // padrão; `react` liga os painéis e trava as folhas correspondentes.
  const superficieEdicao = edicaoAtual(window.location.search);
  const [modalMedicoes, setModalMedicoes] = useState(false);
  const [modalLaudo, setModalLaudo] = useState(false);
  // 13D · a PRÉVIA é o próprio Modelo Novo. Com a flag desligada, a tela segue
  // montando os 27 iframes — o caminho antigo não foi removido.
  const previaVetorial = previaAtual(window.location.search) === 'vetorial';
  // 13E · o fluxo desta tela. Dele dependem, juntos: montar (ou não) os
  // iframes, pular (ou não) o palco, de onde sai o papel da prévia e qual motor
  // pode desenhar a finalização. Ver `features/relatorios/fluxoDocumento.ts`.
  const fluxo = fluxoDaTela(previaVetorial ? 'vetorial' : 'iframe', !!relatorioArquivado);
  /**
   * 13D-bis · os overrides manuais do documento aberto.
   *
   * Vivem na chave do próprio relatório (`nr13_ovr_<id>_<TAG>`) e são passados
   * ao gerador tanto na prévia quanto na FINALIZAÇÃO — é o que faz o PDF
   * arquivado sair exatamente com o texto que o usuário aprovou.
   */
  const [overrides, setOverrides] = useState<MapaOverrides>({});

  // Palco: materializa no localStorage só as chaves desta TAG antes de montar
  // os iframes. Nenhum iframe pode ser renderizado antes de `pronto` — um
  // documento meio montado sai impresso com folha faltando. Sem iframes o palco
  // é trabalho por nada, e ainda toma a trava exclusiva da aba.
  const palco = usePalcoDocumento(tag, `rel-${tag}-${versao}`, {
    somenteLeitura,
    pular: !precisaPalco(fluxo),
  });

  // RELATÓRIO SALVO NÃO SE EDITA. `somenteLeitura` é estado React e só alcança a
  // UI React — o conteúdo do documento mora dentro dos iframes, onde os
  // templates são preenchíveis por design. Esta é a trava de DOM (camada 1); as
  // outras duas são `ro=1` na query (sb-storage.js recusa sbSalvar) e o palco,
  // que não drena a ponte em documento somente leitura.
  // Trocar de documento troca o conjunto de overrides: eles são DAQUELE
  // relatório, e carregar os do anterior mostraria texto de outro documento.
  useEffect(() => {
    setOverrides(meta?.codigo && tag ? carregarOverrides(meta.codigo, tag) : {});
  }, [meta?.codigo, tag]);

  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!montaIframes(fluxo) || !somenteLeitura || tela !== 'visualizador' || palco.estado !== 'pronto') return;
    const iframes = Array.from(previewRef.current?.querySelectorAll('iframe') ?? []);
    const limpezas = iframes.map((f) => travarIframeSomenteLeitura(f));
    return () => limpezas.forEach((limpar) => limpar());
  }, [fluxo, somenteLeitura, tela, palco.estado, documentos, versao]);

  /**
   * 13D · MODO DOCUMENTO: compacta o cabeçalho do app enquanto se revisa.
   *
   * A classe vive no `body` porque quem desenha o cabeçalho é o `Layout`, e
   * levar um estado de página até lá exigiria um contexto novo só para encolher
   * um título. A classe some na saída da tela — inclusive se a aba fechar no
   * meio, porque o efeito limpa na desmontagem.
   */
  useEffect(() => {
    if (tela !== 'visualizador') return;
    document.body.classList.add('doc-foco');
    return () => document.body.classList.remove('doc-foco');
  }, [tela]);

  /**
   * Fase 12B · CAMPO VAZIO EM AMARELO, enquanto o relatório está em edição.
   *
   * É o espelho do efeito acima: onde um documento SALVO ganha a trava, um
   * documento em edição ganha o realce. Os dois nunca coexistem — em documento
   * fechado não falta nada a preencher, e marcar ali diria o contrário.
   *
   * O realce é derivado (campo vazio + modo edição) e não encosta em dado
   * nenhum. Ver `features/documentos/camposVazios.ts`.
   */
  useEffect(() => {
    if (!montaIframes(fluxo) || somenteLeitura || tela !== 'visualizador' || palco.estado !== 'pronto') return;
    const iframes = Array.from(previewRef.current?.querySelectorAll('iframe') ?? []);
    const limpezas: (() => void)[] = [];
    // Os templates só preenchem no `DOMContentLoaded` deles: marcar antes disso
    // pintaria de amarelo campos que estão a um instante de receber o valor.
    iframes.forEach((f) => {
      const ligar = () => limpezas.push(acompanharCamposVazios(f.contentDocument));
      if (f.contentDocument?.readyState === 'complete') window.setTimeout(ligar, 250);
      else f.addEventListener('load', () => window.setTimeout(ligar, 250), { once: true });
    });
    return () => limpezas.forEach((limpar) => limpar());
  }, [fluxo, somenteLeitura, tela, palco.estado, documentos, versao]);

  // ÍNDICE, não os relatórios completos (§achado 1, 14/08/2026): a lista exibe
  // nome, TAG, tipo e datas — nenhum snapshot. O registro inteiro só é carregado
  // em `visualizar`, `duplicar` e `confirmarRenome`, um por vez.
  const [historico, setHistorico] = useState<RelatorioIndiceItem[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [toastSalvo, setToastSalvo] = useState(false);
  // Erro da finalização (geração/upload do PDF). Fica na tela até o próximo save:
  // um alert() sumiria e o usuário concluiria que salvou.
  const [erroSalvar, setErroSalvar] = useState('');
  const [anexandoArt, setAnexandoArt] = useState(false);
  const [erroArt, setErroArt] = useState('');
  // Progresso da rasterização — dezenas de segundos num relatório grande.
  const [progressoPdf, setProgressoPdf] = useState<{ feito: number; total: number } | null>(null);
  // ── Fase 10B.1 · ciclo de vida ─────────────────────────────────────────────
  /** O documento aberto é um RASCUNHO (novo ainda não salvo, ou salvo em rascunho). */
  const [modoRascunho, setModoRascunho] = useState(false);
  const [salvandoRascunho, setSalvandoRascunho] = useState(false);
  const [toastRascunho, setToastRascunho] = useState(false);
  /** Preenchido ao abrir o modal de finalização; `null` = modal fechado. */
  const [validacao, setValidacao] = useState<ResultadoValidacao | null>(null);
  const [renomeandoId, setRenomeandoId] = useState<string | null>(null);
  const [nomeRenomeando, setNomeRenomeando] = useState('');
  const [modalConfig, setModalConfig] = useState(false);
  /**
   * Qual campo das Configurações a barra de pendências pediu para focar.
   *
   * Guardado em estado, e não passado direto ao input, porque o modal só existe
   * no DOM depois de aberto: o foco tem de acontecer no efeito que roda quando
   * ele monta.
   */
  const [focoConfig, setFocoConfig] = useState<string | null>(null);

  // Foco + destaque de ~1,5 s no campo pedido. Espera o modal PINTAR: sem isso
  // o `querySelector` roda antes de o input existir.
  //
  // 09/09/2026 · esta versão nasceu cancelando o próprio quadro. Ela agendava o
  // `requestAnimationFrame` e, na MESMA passagem, chamava `setFocoConfig(null)`
  // — o que dispara um novo render, e o render roda a limpeza do efeito, que
  // era `cancelAnimationFrame`. O quadro morria antes de focar. Medido no app:
  // o modal abria e o input ficava sem foco e sem destaque, exatamente o
  // trabalho que a barra existe para poupar.
  //
  // Duas mudanças: o estado só é limpo DEPOIS de aplicar (não antes), e o
  // `setTimeout` é a rede de segurança do `requestAnimationFrame`, que não roda
  // em aba oculta.
  useEffect(() => {
    if (!modalConfig || !focoConfig) return;
    let aplicado = false;
    const aplicar = () => {
      if (aplicado) return;
      const alvo = document.querySelector<HTMLInputElement>(`.rel-modal [name="${focoConfig}"]`);
      if (!alvo) return;
      aplicado = true;
      alvo.focus();
      alvo.select?.();
      alvo.classList.add('campo-destacado');
      window.setTimeout(() => alvo.classList.remove('campo-destacado'), 1500);
      setFocoConfig(null);
    };
    const quadro = requestAnimationFrame(aplicar);
    const relogio = window.setTimeout(aplicar, 120);
    return () => {
      cancelAnimationFrame(quadro);
      window.clearTimeout(relogio);
    };
  }, [modalConfig, focoConfig]);
  const [imprimindo, setImprimindo] = useState(false);
  const [filtroAberto, setFiltroAberto] = useState(false);
  const [filtroTipos, setFiltroTipos] = useState<Set<TipoInspecao>>(() => new Set(TIPOS_INSPECAO));
  // Motor de assinatura do relatório: assinantes escolhidos (gravados em nr13_assinantes_rel_<TAG>,
  // lidos pelo public/rel-assinatura.js dentro das folhas) + lista de funcionários para os selects.
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [assinantes, setAssinantes] = useState<AssinantesRelatorio>({
    engenheiroId: null,
    tecnicoId: null,
    assinanteTermoLivro: 'engenheiro',
  });

  // Aviso (não impresso) de rastreabilidade ausente: se o relatório tem folha de ULTRASSOM ou
  // TESTE-HIDROSTATICO e não há registro compatível em Calibrações → Rastreabilidade, os blocos
  // "instrumento de medição" dessas folhas ficam em "--". Dispensável com o X; reaparece ao
  // abrir/remontar outro relatório. Fica FORA dos iframes (parte do app, classe no-print), então
  // nunca sai na impressão nem no PDF — exportarPdf rasteriza só os iframes das folhas.
  const [avisoRastreabFechado, setAvisoRastreabFechado] = useState(false);
  useEffect(() => {
    if (tela === 'visualizador') setAvisoRastreabFechado(false);
  }, [tela, versao]);
  const faltaRastreabilidade = useMemo(() => {
    if (tela !== 'visualizador' || !documentos) return false;
    const nomes = documentos.map((d) => d.split('?')[0]);
    const precisaUS = nomes.includes('ULTRASSOM.html');
    const precisaTH = nomes.includes('TESTE-HIDROSTATICO.html');
    if (!precisaUS && !precisaTH) return false;
    // Basta existir QUALQUER rastreabilidade cadastrada para o aviso sumir: exigir um registro
    // por tipo de ensaio fazia o aviso aparecer mesmo com o cadastro feito (ex.: relatório com
    // TH e instrumento cadastrado como ultrassom). Os templates seguem escolhendo o registro
    // compatível por conta própria.
    return listarRastreabilidadesAtivas().length === 0;
  }, [tela, documentos, versao]);

  const historicoVisivel = historico.filter((r) => filtroTipos.has(r.tipo));

  // Validades de válvula/manômetro derivadas dos lotes de calibração vinculados a cada relatório.
  const validadesCal = validadesPorRelatorio(tag);

  // Listas para os seletores de assinantes; se o funcionário salvo foi excluído, o select cai em ''.
  const engenheiros = funcionarios.filter((f) => f.tipo === 'Engenheiro');
  const tecnicos = funcionarios.filter((f) => String(f.tipo).startsWith('Inspetor'));
  const valorAssinante = (id: string | null, lista: Funcionario[]) =>
    id && lista.some((f) => f.id === id) ? id : '';

  async function prepararEImprimir() {
    setImprimindo(true);
    try {
      // Relatório finalizado imprime o ARQUIVO. Re-rasterizar a tela produziria
      // um impresso feito com os dados de hoje — e permitiria que uma alteração
      // no DOM saísse no papel como se fosse o documento assinado.
      // A regra (e o porquê) em `features/documentos/fonteImpressao.ts`.
      if (fonteDeImpressao(relatorioArquivado) === 'arquivo') {
        // Com anotações na tela, imprime a CÓPIA anotada (bytes novos, só na
        // memória). O arquivo da emissão, o `pdfRef` e o SHA não mudam.
        if (anotacoes.lista.length > 0) {
          const copia = await copiaAnotadaDoArtefato(artefatoDe(relatorioArquivado)!, anotacoes.lista);
          if (!copia) setErroSalvar('Não foi possível abrir o PDF para impressão. Verifique a conexão.');
          else if (!abrirPdfEmAba(copia)) setErroSalvar('Não foi possível abrir o PDF para impressão. Verifique o bloqueador de pop-ups.');
          else registrarUso('impressao');
          return;
        }
        const ok = await imprimirPdfArquivado(artefatoDe(relatorioArquivado)!);
        if (!ok) setErroSalvar('Não foi possível abrir o PDF para impressão. Verifique a conexão.');
        else registrarUso('impressao');
        return;
      }
      // 13E · sem os 27 iframes não há tela para rasterizar: a pré-visualização
      // do rascunho sai do MESMO gerador da emissão, aberta para o leitor do
      // sistema imprimir. Continua sem `pdfRef`, sem SHA oficial e sem arquivo
      // guardado — é prévia, e o botão diz isso.
      if (papelDaPrevia(fluxo) === 'previa-vetorial') {
        if (avisarBloqueioDocumentos()) return;
        const { bytes: previa } = await gerarPreviaRelatorio(tag, documentos ?? [], overrides, meta?.codigo);
        const bytes = await aplicarAnotacoes(previa, anotacoes.lista);
        if (!abrirPdfEmAba(bytes)) {
          setErroSalvar('Não foi possível abrir a pré-visualização para impressão. Verifique o bloqueador de pop-ups.');
          return;
        }
        registrarUso('impressao');
        return;
      }
      await imprimirRelatorio('.relatorio-preview', true, documentos ?? []);
      registrarUso('impressao');
    } finally {
      setImprimindo(false);
    }
  }

  // Pré-rasteriza as folhas em #print-root assim que o relatório carrega, e mantém atualizado a
  // cada nova versão. Assim o Ctrl+P nativo já imprime as imagens prontas (1 folha por A4), sem
  // pré-visualização e sem quebrar os iframes. Limpa ao sair do visualizador.
  useEffect(() => {
    // 13E: sem iframes não há folha para pré-rasterizar — o Ctrl+P nativo do
    // fluxo novo é atendido pelo PDF da prévia, não por imagens do DOM.
    if (!montaIframes(fluxo) || tela !== 'visualizador' || !documentos) return;
    let cancelado = false;
    const preview = document.querySelector<HTMLElement>('.relatorio-preview');
    if (!preview) return;
    const iframes = Array.from(preview.querySelectorAll('iframe'));
    const aguardarIframes = Promise.all(
      iframes.map((f) =>
        f.contentDocument && f.contentDocument.readyState === 'complete'
          ? Promise.resolve()
          : new Promise<void>((res) => f.addEventListener('load', () => res(), { once: true })),
      ),
    );
    aguardarIframes
      .then(() => new Promise((r) => setTimeout(r, 500))) // deixa imagens/fontes dos templates assentarem
      .then(() => {
        if (!cancelado) void prepararFolhasImpressao('.relatorio-preview', true, documentos);
      });
    return () => {
      cancelado = true;
      limparFolhasImpressao();
    };
  }, [fluxo, tela, documentos, versao]);




  /**
   * ABERTURA POR LINK (`?tag=…&rel=…`) — o outro lado do conserto da 9E.5.
   *
   * Esta tela é TAG-first: só se chega a um relatório escolhendo o equipamento na
   * lista. Quem vem da busca nova já sabe qual documento quer, e ficava sem por
   * onde entrar.
   *
   * Se o relatório não estiver no índice daquela TAG (aparelho novo sob `boot_v9`,
   * cache ainda frio), a tela para no HISTÓRICO da TAG certa — que é um destino
   * útil, e não a lista de equipamentos de onde o usuário acabou de sair.
   *
   * Roda uma vez, na montagem: reagir a cada mudança de URL faria o documento
   * reabrir sozinho depois de o usuário voltar para a lista.
   */
  /**
   * A CONFIGURAÇÃO já escolhida em `/relatorios` (tipo e folhas).
   *
   * Vem no `state` da navegação, não na URL: são dezenas de nomes de
   * arquivo, e uma query com isso dentro seria ilegível, quebraria ao ser
   * copiada e viraria um segundo formato de "o que compõe o relatório" —
   * quando o formato de verdade é o `documentos` do registro.
   *
   * Lida uma vez, na montagem. Sem ela, nada muda: o editor abre e pergunta,
   * que é o caminho de sempre e o que o `?legado=1` continua fazendo.
   */
  const alvoUrl = useRef(alvoLegadoDaUrl(window.location.search));
  useEffect(() => {
    // Veio de `/relatorios` com tudo escolhido — INCLUSIVE o container. Não há
    // pergunta nenhuma a fazer: monta o documento e mostra o documento.
    const pronta = escolhaPronta.current;
    if (pronta?.tag) {
      void (async () => {
        await abrirEquipamento(pronta.tag);
        // A TAG vai JUNTO: `setTag` acabou de ser chamado e o estado só
        // muda no próximo render — ver o cabeçalho de `finalizarGeracao`.
        const pendenteDaEscolha = { tipo: pronta.tipo as TipoInspecao, docs: pronta.documentos, tag: pronta.tag };
        if (pronta.containerId !== undefined) {
          await finalizarGeracao(pronta.containerId, pendenteDaEscolha);
          return;
        }
        // `state` ANTIGO (antes do assistente): traz folhas mas não container.
        // O fundo é a tela do equipamento já escolhido — nunca o seletor.
        setTela('criacao');
        avancarParaEtapaContainer(pronta.tipo as TipoInspecao, pronta.documentos);
      })();
      return;
    }
    const alvo = alvoUrl.current;
    if (!alvo) {
      // `?editor=1` puro: escolher o equipamento é o passo que falta. O
      // `legado=1` sem TAG não tem destino — cai na escolha, como sempre.
      return;
    }
    void (async () => {
      await abrirEquipamento(alvo.tag);
      if (!alvo.rel) {
        // Sem documento pedido: no legado, o histórico daquela TAG É o destino.
        // No editor, não existe destino sem documento — a lista canônica é
        // `/relatorios`, e criar já teria trazido a escolha pronta.
        if (papel.current === 'legado') setTela('historico');
        else navegar('/relatorios', { replace: true });
        return;
      }
      await abrirDocumentoDaUrl(alvo.tag, alvo.rel);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- montagem, de propósito
  }, []);

  /**
   * O `rel=` da URL aponta para UM documento — então o destino é o documento.
   *
   * Não resolvendo (registro ainda não hidratado, id de outra organização, link
   * antigo), o editor volta para `/relatorios`. Antes ele simplesmente PARAVA:
   * `visualizar` retornava cedo e a tela ficava no histórico por TAG, que é a
   * segunda lista. Uma lista que aparece quando algo falha é pior do que um
   * erro — ela parece um destino.
   */
  async function abrirDocumentoDaUrl(tagAlvo: string, rel: string) {
    // O RASCUNHO NÃO ESTÁ NO ÍNDICE, e é isso que o faz não gerar vencimento
    // nem aparecer no Portal (10B.1). Procurar só no índice deixava o link de
    // "continuar editando" sem abrir nada. O registro existe na mesma chave de
    // sempre, e é o que `visualizar` lê: ele só usa `id` e `tagVaso`.
    const noIndice = listarHistorico(tagAlvo).find((i) => i.id === rel);
    if (noIndice && (await visualizar(noIndice))) return;

    // 22/09/2026 · O CACHE VAZIO NÃO PODE FECHAR A TELA.
    //
    // Antes, o registro era procurado só em `carregarRelatorio` — leitura
    // SÍNCRONA do cache. Não achando, caía-se no `navegar('/relatorios')` lá
    // embaixo: a URL do editor piscava e a tela voltava para a lista sem dizer
    // nada. Em produção isso acontecia com todo RASCUNHO que não estivesse no
    // cache daquele aparelho — e rascunho não é semeado por `carregarEquipamento`
    // porque ele não entra no índice (10B.1). Ver `aberturaRelatorio.ts`.
    const abertura = await abrirRelatorio(rel, tagAlvo);
    if (abertura.relatorio) {
      const achado = { id: rel, tagVaso: tagAlvo } as RelatorioIndiceItem;
      if (await visualizar(achado)) return;
    }

    if (papel.current === 'legado') {
      // No legado o histórico da TAG é o lugar certo para procurar: o documento
      // pode estar lá com outro id, e não existe projeção que o encontre.
      setTela('historico');
      return;
    }
    // Voltar para a lista continua sendo o destino — mas COM O MOTIVO na tela.
    // Um retorno mudo é o que fez este defeito passar despercebido.
    setErroSalvar(avisoDaAbertura(abertura.estado));
    navegar('/relatorios', { replace: true });
  }


  async function abrirEquipamento(novaTag: string) {
    setTag(novaTag);
    // 9F.6 · sob o catálogo novo a TAG ainda não está no cache: semear ANTES de
    // ler, senão o histórico abre VAZIO num equipamento que TEM relatórios — e
    // sem erro nenhum, que é o que torna esse defeito caro. A ordem mora em
    // `abrirEquipamentoParaRelatorio`, onde a suíte alcança (o ambiente de teste
    // é `node`, sem render). Com a flag desligada é a leitura de sempre.
    setHistorico(
      await abrirEquipamentoParaRelatorio(novaTag),
    );
    setDocumentos(null);
    setMeta(null);
    // NÃO decide a tela. Quem chama sabe por que está abrindo o equipamento —
    // criar um documento, continuar um, ou consultar o histórico legado —, e
    // misturar as três decisões aqui dentro foi o que fez a rota do editor
    // cair no histórico.
  }

  /** Escolher o equipamento na lista: criar (editor) ou consultar (legado). */
  async function escolherEquipamento(novaTag: string) {
    await abrirEquipamento(novaTag);
    if (papel.current === 'editor') {
      setTela('criacao');
      setEtapaModal('documentos');
      return;
    }
    setTela('historico');
  }

  function voltarParaEquipamentos() {
    // Pedir o seletor DE PROPÓSITO é o único caminho que o abre depois de uma
    // escolha pronta: a guarda do bloco olha esta ref, e sem limpá-la o
    // "← Voltar" da tela de criação não renderizaria nada.
    escolhaPronta.current = null;
    setTela('equipamentos');
  }

  /**
   * O "voltar" do visualizador.
   *
   * No papel `editor` devolve à lista canônica; só no `legado` volta ao
   * histórico por TAG — que ali é de onde a pessoa veio, e a única lista que
   * enxerga aquele documento.
   */
  function voltarParaHistorico() {
    setRelatorioArquivado(null);
    setErroSalvar('');
    if (papel.current === 'editor') {
      navegar('/relatorios');
      return;
    }
    setHistorico(listarHistorico(tag));
    setDocumentos(null);
    setMeta(null);
    setTela('historico');
  }

  function abrirEtapaDocumentos() {
    setEtapaModal('documentos');
  }

  // Assinantes do relatório (engenheiro + técnico): carrega a escolha salva da TAG e, por
  // conveniência, pré-seleciona o engenheiro quando há exatamente 1 cadastrado. O técnico NUNCA
  // é pré-selecionado sozinho. SEMPRE grava a chave (síncrono no localStorage) ANTES de os
  // iframes remontarem — as folhas leem nr13_assinantes_rel_<TAG> no DOMContentLoaded.
  // `gravar: false` ao ABRIR um relatório salvo: a folha usa o snapshot congelado
  // meta.assinantes (ctx=rel), então regravar a chave viva da TAG só mudaria dado
  // compartilhado por causa de uma leitura.
  function carregarAssinantesRel(
    tagEq: string,
    funcs: Funcionario[],
    opcoes?: { gravar?: boolean },
  ): AssinantesRelatorio {
    const a = obterAssinantesRel(tagEq);
    if (!a.engenheiroId) {
      const engs = funcs.filter((f) => f.tipo === 'Engenheiro');
      if (engs.length === 1) a.engenheiroId = engs[0].id;
    }
    if (opcoes?.gravar !== false) gravarAssinantesRel(tagEq, a);
    setAssinantes(a);
    return a;
  }

  // Reflete os assinantes na meta — o Livro de Registro usa phNome/phCrea (e o campo Técnico usa
  // tecnicoNome). tecnicoNome digitado manualmente NUNCA é sobrescrito.
  function aplicarAssinantesNaMeta(m: RelatorioMeta, a: AssinantesRelatorio, funcs: Funcionario[]): RelatorioMeta {
    const novo = { ...m };
    const eng = funcs.find((f) => a.engenheiroId != null && f.id === a.engenheiroId);
    const tec = funcs.find((f) => a.tecnicoId != null && f.id === a.tecnicoId);
    if (eng) {
      novo.phNome = eng.nome;
      novo.phCrea = eng.crea || '';
    }
    if (tec && !novo.tecnicoNome) novo.tecnicoNome = tec.nome;
    return novo;
  }

  // Troca de assinante com o relatório aberto: regrava a chave e bumpa a versão (remonta os
  // iframes, que releem a chave). Em relatório editável, espelha também na meta.
  function trocarAssinanteRel(campo: 'engenheiroId' | 'tecnicoId', id: string) {
    if (somenteLeitura) return; // relatório salvo não troca assinante (o select já vem desabilitado)
    const novo: AssinantesRelatorio = { ...assinantes, [campo]: id || null };
    setAssinantes(novo);
    gravarAssinantesRel(tag, novo);
    if (meta && !somenteLeitura) {
      const m = { ...meta };
      if (campo === 'engenheiroId') {
        const eng = funcionarios.find((f) => f.id === id);
        m.phNome = eng?.nome ?? '';
        m.phCrea = eng?.crea ?? '';
      } else {
        const tec = funcionarios.find((f) => f.id === id);
        if (tec && !m.tecnicoNome) m.tecnicoNome = tec.nome;
      }
      // Mantém o snapshot congelado em sincronia com a troca (rel-assinatura.js lê meta.assinantes).
      m.assinantes = snapshotAssinantes(novo, funcionarios);
      setMeta(m);
      void gravarMetaAtual(m); // grava localStorage de forma síncrona antes do remount
    }
    setVersao((v) => v + 1);
  }

  // Quem assina o Termo do Livro de Registro (folha LIVRO-REGISTRO.html): engenheiro ou técnico.
  // Grava na mesma chave dos assinantes e mantém o snapshot congelado da meta em sincronia —
  // relatório salvo (somenteLeitura) não passa por aqui: o select fica desabilitado.
  function trocarAssinanteTermoLivro(valor: AssinanteTermoLivro) {
    if (somenteLeitura) return; // idem: o select fica desabilitado, este é o guarda de dados
    const novo: AssinantesRelatorio = { ...assinantes, assinanteTermoLivro: valor };
    setAssinantes(novo);
    gravarAssinantesRel(tag, novo);
    if (meta && !somenteLeitura) {
      const m = { ...meta, assinantes: snapshotAssinantes(novo, funcionarios) };
      setMeta(m);
      void gravarMetaAtual(m); // grava localStorage de forma síncrona antes do remount
    }
    setVersao((v) => v + 1);
  }

  /**
   * O caminho ANTIGO, preservado: abre o modal do container dentro do editor.
   *
   * Continua servindo `?legado=1` e o `state` sem `containerId`. O que ele não
   * pode mais fazer é rodar com `tela === 'equipamentos'` — quem chama troca a
   * tela antes, senão o modal abre em cima do seletor de equipamento.
   */
  function avancarParaEtapaContainer(tipo: TipoInspecao, docsSelecionados: string[]) {
    setPendente({ tipo, docs: docsSelecionados });
    setEtapaModal('container');
  }

  /**
   * `escolhaDireta` existe porque `pendente` é estado do React: quando a
   * criação chega pronta de `/relatorios`, ela é usada NA MESMA passagem em que
   * seria gravada, e ler o estado aqui daria `null`. Quem vem pelo modal do
   * container continua caindo no `pendente` de sempre.
   *
   * ## E `tag` tem exatamente o mesmo problema (10/09/2026)
   *
   * `tag` também é estado. No caminho do assistente, `finalizarGeracao` roda
   * no MESMO tick de `abrirEquipamento`, que acabou de chamar `setTag` — e
   * `tag` ainda vale `''`. `carregarContainer('', id)` lê a chave
   * `nr13_docs_` (sem TAG), não acha nada, e o documento sai com TODOS os
   * ensaios em branco: checklist, exames, ultrassom e teste hidrostático.
   *
   * Medido em produção, com o container "Inspeção da IA" completo:
   * `meta.containerOrigemId` gravado certo (não depende de `tag`) e
   * `nr13_injecao_atual` / `nr13_inspecao_atual` **vazias**. Era este o
   * "TH que não chega ao relatório".
   *
   * Por isso a TAG vem por parâmetro junto da escolha, e não do estado.
   */
  async function finalizarGeracao(
    containerId: string | null,
    escolhaDireta?: { tipo: TipoInspecao; docs: string[]; tag?: string },
  ) {
    const pendente = escolhaDireta ?? pendenteEstado;
    if (!pendente) return;
    // A TAG do parâmetro vence a do estado — ver o bloco acima.
    const tagAtual = escolhaDireta?.tag?.trim() || tag;
    setEtapaModal('nenhuma');
    const validos = filtrarDocumentosValidos(pendente.docs);
    // Carrega o container ANTES de montar: a auto-injeção das folhas de fotos depende de haver
    // fotos de campo (VE/VI/TH) — sem fotos, a folha não entra.
    const dadosContainer = containerId ? (carregarContainer(tagAtual, containerId)?.dados ?? {}) : {};
    // TODAS estas leituras são por TAG — memorial, pontos de ultrassom, livro
    // de registro. Com a TAG vazia, o documento sai sem memorial e sem as
    // folhas expandidas, além de sem os dados de campo.
    const comTermo = expandirFolhasUltrassom(
      tagAtual,
      expandirFolhasFoto(
        expandirMemorial(tagAtual, montarListaComTermoAbertura(tagAtual, validos, dadosContainer)),
        dadosContainer,
      ),
      dadosContainer,
    );
    let novaMeta = metaPadrao(pendente.tipo);
    novaMeta.documentos = comTermo; // SUMARIO/INSPECOES leem isto pra montar TOC e ensaios
    if (containerId) {
      novaMeta.containerOrigemId = containerId;
      // 15/12/2026 · a EXECUÇÃO é a data da inspeção escolhida (a que o
      // assistente mostra no cartão), não a de hoje: o relatório de uma
      // inspeção feita semanas antes saía com a data da geração.
      const cont = carregarContainer(tagAtual, containerId);
      const dataCampo = cont ? resumirContainer(cont).data : null;
      if (dataCampo && /^\d{2}\/\d{2}\/\d{4}$/.test(dataCampo)) novaMeta.execucaoInspecao = dataCampo;
    }
    // 23/11/2026 · caldeira: a próxima inspeção já nasce SUGERIDA pelo prazo
    // máximo da NR-13 (13.4.4.4) — antes a folha 1.3 saía com o prazo em branco.
    // É só o preenchimento inicial; o PLH muda nas Configurações.
    if (tipoDaTag(tagAtual) === 'caldeira') {
      const sug = proximasSugeridasCaldeira(categoriaExibida(tagAtual), novaMeta.execucaoInspecao);
      if (sug) {
        novaMeta.proximaInspecaoInterna = sug.interna;
        novaMeta.proximaInspecaoExterna = sug.externa;
      }
    }
    // Assinantes do motor de assinatura: grava nr13_assinantes_rel_<TAG> ANTES de montar os
    // iframes e espelha engenheiro/técnico na meta (livro de registro usa phNome/phCrea).
    const funcs = listarFuncionarios();
    setFuncionarios(funcs);
    const a = carregarAssinantesRel(tagAtual, funcs);
    novaMeta = aplicarAssinantesNaMeta(novaMeta, a, funcs);
    // Congela empresa + assinantes na meta (relatório salvo não muda com trocas futuras).
    novaMeta.empresa = snapshotEmpresa();
    novaMeta.assinantes = snapshotAssinantes(a, funcs);
    // Congela também as calibrações injetadas (dados das folhas ?calibId=) e as versões dos
    // certificados padrão — editar calibração/certificado depois não altera este relatório.
    novaMeta.certCalibracoes = snapshotCalibracoesDosDocs(comTermo, listarCalibracoes(tagAtual));
    novaMeta.rastreabIds = rastreabilidadesParaRelatorio(comTermo).map((r) => r.id);
    // Sempre regrava (limpa quando não há container): sem isto, um relatório sem container exibe
    // os dados de campo do ÚLTIMO relatório gerado (chaves nr13_inspecao_atual/nr13_injecao_atual).
    await gravarInspecaoOrigemAtual(dadosContainer);
    await gravarMetaAtual(novaMeta);
    setDocumentos(comTermo);
    setMeta(novaMeta);
    setSomenteLeitura(false);
    // Nome AUTOMÁTICO: relatório novo não herda o rótulo de nenhum outro.
    setNomeEscolhido(null);
    // Relatório NOVO nasce rascunho — ainda não salvo, e nada oficial produziu.
    setModoRascunho(true);
    setPendente(null);
    setRelatorioArquivado(null); // relatório NOVO nunca abre no modo arquivo
    setErroSalvar('');
    setVersao((v) => v + 1);
    setTela('visualizador');
  }

  // Re-hidrata as chaves "atuais" que os templates leem do localStorage ANTES de remontar os
  // iframes, senão um relatório reaberto exibe a meta/dados de campo do último relatório gerado.
  /**
   * Abre um documento. Devolve `false` quando o registro não existe.
   *
   * O retorno existe porque antes ela apenas retornava, em silêncio, deixando
   * a tela onde estivesse — e onde estivesse era o histórico por TAG, a
   * segunda lista. Quem chama precisa saber que falhou para escolher um
   * destino honesto.
   */
  async function visualizar(item: RelatorioIndiceItem): Promise<boolean> {
    // A lista é o ÍNDICE. O registro completo (meta com snapshots, documentos,
    // livroSnapshot) é carregado agora, e só o deste relatório.
    let r = carregarRelatorio(item.id, item.tagVaso);
    if (!r) return false;
    // RASCUNHO: abrir é CONTINUAR EDITANDO de onde parou, não visualizar. Ele
    // não tem artefato (nunca gerou PDF), então cai no caminho de remontagem —
    // que aqui é o certo: é o documento em edição, montado dos dados vivos.
    const rascunho = ehRascunho(r.status) || ehRascunhoConhecido(r.id);
    // ARTEFATO: relatório finalizado no modelo novo NÃO é remontado. Abrir o
    // arquivo é o que garante que ele não mude quando a ficha do equipamento, o
    // memorial, o laudo ou os próprios templates mudarem depois. `documentos` e
    // `meta` seguem gravados só para auditoria.
    if (temArtefato(r)) {
      setRelatorioArquivado(r);
      // `meta` e `documentos` são a RECEITA congelada. Preenchê-los aqui é o que
      // faz o cabeçalho e o modal de configurações terem o que exibir — o
      // documento em si NÃO sai daqui, sai do arquivo. Sem isto a tela do
      // visualizador não renderiza nada (o bloco exige `meta && documentos`).
      setMeta(r.meta);
      setDocumentos(r.documentos);
      setSomenteLeitura(true);
      setErroSalvar('');
      setTela('visualizador');
      return true;
    }

    let dadosContainer: unknown = {};
    if (r.meta.containerOrigemId) {
      const container = carregarContainer(r.tagVaso, r.meta.containerOrigemId);
      dadosContainer = container?.dados ?? {};
    }
    // Regrava nr13_assinantes_rel_<TAG> antes de remontar os iframes (motor de assinatura).
    {
      const funcs = listarFuncionarios();
      setFuncionarios(funcs);
      const a = carregarAssinantesRel(r.tagVaso, funcs, { gravar: false });
      // Relatório salvo ANTES dos snapshots (meta sem assinantes/empresa/calibrações): congela
      // AGORA, na 1ª reabertura, e regrava no histórico — para o drift (trocar rubrica/logo/
      // certificado depois não altera mais este relatório). Não toca em quem já tem snapshot.
      if (!r.meta.assinantes || !r.meta.empresa || !r.meta.certCalibracoes || !r.meta.rastreabIds) {
        r = {
          ...r,
          meta: {
            ...r.meta,
            assinantes: r.meta.assinantes ?? snapshotAssinantes(a, funcs),
            empresa: r.meta.empresa ?? snapshotEmpresa(),
            certCalibracoes: r.meta.certCalibracoes ?? snapshotCalibracoesDosDocs(r.documentos, await carregarCalibracoes(r.tagVaso)),
            rastreabIds: r.meta.rastreabIds ?? rastreabilidadesParaRelatorio(r.documentos).map((x) => x.id),
          },
        };
        await salvarNoHistorico(r);
      }
    }
    // Sempre regrava (limpa quando o relatório não tem container): senão um relatório reaberto sem
    // container exibe os dados de campo do último relatório gerado.
    await gravarInspecaoOrigemAtual(dadosContainer);
    // Filtra folhas de fotos sem imagem (a lista salva não passa pela auto-injeção que gateia isso).
    const docsFiltrados = expandirFolhasUltrassom(
      r.tagVaso,
      expandirFolhasFoto(filtrarFolhasFotoVazias(r.documentos, dadosContainer), dadosContainer),
      dadosContainer,
    );
    // meta.documentos (lido pelo SUMARIO p/ o TOC e numeração) deve casar com a lista renderizada
    // já expandida — senão o sumário conta páginas diferente das folhas exibidas.
    await gravarMetaAtual({ ...r.meta, documentos: docsFiltrados });
    setDocumentos(docsFiltrados);
    setMeta(r.meta);
    // O NOME JÁ ESCOLHIDO VOLTA COM O DOCUMENTO (10/09/2026).
    //
    // `nomeEscolhido` só era preenchido no modal de finalizar. Reabrir um
    // rascunho o deixava em `null`, e o "Salvar rascunho" seguinte remontava o
    // registro com `nomeDoDocumento(null, ...)` — o nome automático. Medido em
    // produção: o rascunho renomeado para "RELATORIO DA IA" voltou a
    // "Relatorio_Inspeção_Periódica_ZZ-FASE3.pdf" no primeiro save depois de
    // reabrir, sem nenhum aviso. Renomear virava trabalho que se perde sozinho.
    setNomeEscolhido(r.nome?.trim() ? r.nome : null);
    // Rascunho volta EDITÁVEL; o resto (legado sem PDF arquivado) segue como
    // sempre foi: somente leitura, porque já é documento emitido.
    setSomenteLeitura(!rascunho);
    setModoRascunho(rascunho);
    setVersao((v) => v + 1);
    setTela('visualizador');
    return true;
  }

  /**
   * DUPLICAR — a mesma regra da lista principal (`duplicarRelatorio.ts`,
   * 21/10/2026): a cópia é gravada como RASCUNHO, com id novo, sem PDF/SHA e
   * com as datas da inspeção em branco; o original só é lido. Depois ela abre
   * pelo caminho de qualquer rascunho.
   *
   * Até aqui esta função montava a cópia só no estado da tela, herdando as
   * datas e a ART do documento de origem, e nada era gravado até o "Salvar
   * rascunho" — um F5 perdia a cópia.
   */
  async function duplicar(item: RelatorioIndiceItem) {
    const r = await duplicarRelatorio(item.id, item.tagVaso);
    if (!r.relatorio) {
      setErroSalvar(avisoDaAbertura(r.estado));
      return;
    }
    await visualizar({ id: r.relatorio.id, tagVaso: r.relatorio.tagVaso } as RelatorioIndiceItem);
  }

  // Sem "excluir" aqui (19/09/2026): toda linha desta lista é relatório
  // FINALIZADO, e finalizado não se exclui — o banco recusa
  // (`documentos_emitidos_imutaveis.sql`) e `excluirRelatorio` também.

  function iniciarRenome(r: RelatorioIndiceItem) {
    setRenomeandoId(r.id);
    setNomeRenomeando(r.nome);
  }

  async function confirmarRenome(item: RelatorioIndiceItem) {
    const novoNome = nomeRenomeando.trim();
    // Renomear é rótulo do histórico, não conteúdo do documento (§7-ter). Carrega
    // o registro completo para não gravar um relatório sem meta/documentos.
    const r = novoNome ? carregarRelatorio(item.id, item.tagVaso) : null;
    if (r) await salvarNoHistorico({ ...r, nome: novoNome });
    setRenomeandoId(null);
    setHistorico(listarHistorico(tag));
  }

  // Rascunho aberto: compara os certificados dele com os atuais da TAG (só leitura).
  useEffect(() => {
    let vivo = true;
    if (tela !== 'visualizador' || !documentos || !tag || somenteLeitura) {
      void Promise.resolve().then(() => vivo && setCertsAntigos(0));
    } else {
      void carregarCalibracoes(tag).then((l) => vivo && setCertsAntigos(certificadosDesatualizados(documentos, l).length));
    }
    return () => {
      vivo = false;
    };
  }, [tela, documentos, tag, somenteLeitura]);

  /**
   * Troca os certificados de calibração do RASCUNHO e refaz o que é congelado a partir deles
   * (dados do certificado e padrões anexados). Relatório finalizado não chega aqui.
   */
  async function aplicarCertificados(ids: string[], cals: DadosCalibracao[]) {
    if (!meta || !documentos || somenteLeitura) return;
    const docs = trocarCertificados(documentos, ids, cals);
    const antigos = (meta.certCalibracoes ?? {}) as Record<string, unknown>;
    const certCalibracoes: Record<string, DadosCalibracao> = {};
    for (const id of ids) {
      const c = cals.find((x) => x.id === id) ?? (antigos[id] as DadosCalibracao | undefined);
      if (c) certCalibracoes[id] = c;
    }
    const novaMeta: RelatorioMeta = {
      ...meta,
      documentos: docs,
      certCalibracoes,
      rastreabIds: rastreabilidadesParaRelatorio(docs, certCalibracoes).map((r) => r.id),
    };
    // Rascunho já salvo: a troca vale na hora. Relatório recém-gerado segue sem registro até o Salvar.
    if (carregarRelatorio(meta.codigo, tag)) {
      await drenarPonte((chave, valor) => salvar(chave, JSON.parse(valor)));
      await gravarRascunho(montarRegistro(novaMeta, docs, { status: 'Rascunho' }));
    }
    await marcarLotesUsados(tag, ids, cals);
    await gravarMetaAtual(novaMeta);
    setDocumentos(docs);
    setMeta(novaMeta);
    setVersao((v) => v + 1);
    setAplicadoEm(Date.now());
    setModalCertificados(false);
  }

  async function atualizarMetadados() {
    if (!meta || somenteLeitura) return; // o botão some em relatório salvo; aqui o dado também
    await gravarMetaAtual(meta);
    setVersao((v) => v + 1);
    // ...e o documento se refaz: quem clica aqui está mandando aplicar no
    // documento, não só guardar a meta. Ver `aplicadoEm`.
    setAplicadoEm(Date.now());
    setModalConfig(false);
  }

  async function baixarPdf() {
    setExportando(true);
    try {
      // Finalizado: entrega o MESMO arquivo que subiu na emissão. Regenerar
      // produziria um PDF com os dados de hoje e com hash diferente do que ficou
      // registrado — deixaria de ser o documento assinado.
      if (relatorioArquivado && temArtefato(relatorioArquivado)) {
        if (documentosBloqueados()) return;
        // Com anotações: baixa a CÓPIA anotada, gerada agora na memória. Sem
        // elas, o arquivo da emissão byte a byte, como sempre.
        if (anotacoes.lista.length > 0) {
          const copia = await copiaAnotadaDoArtefato(artefatoDe(relatorioArquivado)!, anotacoes.lista);
          if (!copia) setErroSalvar('Não foi possível baixar o PDF. Verifique a conexão.');
          else {
            baixarPdfDeBytes(copia, nomeDaCopiaAnotada(relatorioArquivado.nome));
            registrarUso('pdf');
          }
          return;
        }
        const ok = await baixarPdfArquivado(artefatoDe(relatorioArquivado)!, relatorioArquivado.nome);
        if (!ok) setErroSalvar('Não foi possível baixar o PDF. Verifique a conexão.');
        else registrarUso('pdf');
        return;
      }
      if (!meta) return;
      const nome = nomeDoDocumento(nomeEscolhido, meta.tipoInspecao, tag);
      // 13E · rascunho no fluxo novo: os bytes do gerador vetorial, gerados
      // agora. Nada é publicado — baixar uma prévia não emite documento.
      if (papelDaPrevia(fluxo) === 'previa-vetorial') {
        if (avisarBloqueioDocumentos()) return;
        const { bytes: gerado } = await gerarRelatorioVetorial(tag, { documentos: documentos ?? [], overrides, idRelatorio: meta.codigo });
        const bytes = await aplicarAnotacoes(gerado, anotacoes.lista);
        baixarPdfDeBytes(bytes, anotacoes.lista.length > 0 ? nomeDaCopiaAnotada(nome) : nome);
        registrarUso('pdf');
        return;
      }
      await exportarPdf('.relatorio-preview', nome, { rastreabilidades: true, documentos: documentos ?? [] });
      registrarUso('pdf');
    } finally {
      setExportando(false);
    }
  }

  /**
   * SALVAR = FINALIZAR: gera o PDF, sobe para o bucket e só então grava.
   *
   * Antes, salvar gravava a RECEITA (documentos + meta) e o documento era
   * remontado dos dados VIVOS a cada abertura — editar a ficha mudava relatório
   * assinado, e no Portal do Cliente dava para adulterar o DOM antes de baixar.
   * Ver `features/relatorios/artefatoRelatorio.ts`.
   *
   * ORDEM, e cada passo está aqui por um motivo:
   *  1. drenar a ponte ANTES DE TUDO — é o que os templates gravaram enquanto o
   *     relatório ainda era editável (medição de espessura, laudo). Gerar o PDF
   *     antes disso congelaria um documento sem o que acabou de ser digitado.
   *  2. congelar o livro — `nr13_livro_<TAG>` é chave única e acumulativa; sem a
   *     cópia não existe "o livro daquela inspeção".
   *  3. gerar o PDF do que está na tela AGORA.
   *  4. publicar (hash + upload).
   *  5. só então gravar o histórico.
   *
   * Falhar em 3 ou 4 NÃO salva: o relatório continua editável e o usuário vê o
   * motivo. Marcar como salvo sem o arquivo seria o pior desfecho possível —
   * o documento pareceria finalizado e não existiria.
   */
  /**
   * O relatório montado, como registro. Um lugar só para a montagem, porque
   * rascunho e finalizado precisam ser o MESMO documento — mudar de estado não
   * pode trocar o id, o nome nem a TAG.
   */
  /** Quantos campos deste documento foram alterados à mão. */
  function contarOverridesMeta(): number {
    return Object.keys(overrides).length;
  }

  function montarRegistro(m: RelatorioMeta, docs: string[], extras: Partial<RelatorioSalvo>): RelatorioSalvo {
    return {
      id: m.codigo,
      tagVaso: tag,
      // O nome é a ETIQUETA. O `id` acima continua sendo o código do
      // relatório, e é ele que carrega a identidade do documento.
      nome: nomeDoDocumento(nomeEscolhido, m.tipoInspecao, tag),
      tipo: m.tipoInspecao,
      data: hoje(),
      documentos: docs,
      // 13D-bis · o mapa das correções manuais entra no registro como
      // rastreabilidade. O PDF já saiu resolvido; isto explica a divergência
      // entre o documento e a ficha, campo a campo, meses depois.
      meta: contarOverridesMeta() > 0 ? { ...m, overrides } : m,
      status: 'Aprovado',
      ...extras,
    };
  }

  /**
   * SALVAR RASCUNHO — persiste tudo e NÃO fecha nada.
   *
   * O que ele faz de diferente do finalizar: não gera PDF, não calcula SHA, não
   * publica no bucket, não entra no índice do equipamento e não deixa o
   * documento somente-leitura. O usuário pode sair, fechar o navegador, voltar
   * de outro aparelho e continuar — o registro vai para `app_storage` pela
   * mesma fila durável de sempre.
   *
   * A ponte é drenada aqui também: medição de espessura e laudo são digitados
   * DENTRO dos iframes e só chegam ao app por `sbSalvar`. Salvar rascunho sem
   * drenar guardaria o documento sem o que o usuário acabou de digitar — que é
   * exatamente a queixa que o rascunho veio resolver.
   */
  async function salvarRascunhoAtual() {
    if (!meta || !documentos || somenteLeitura) return;
    setSalvandoRascunho(true);
    setErroSalvar('');
    try {
      await drenarPonte((chave, valor) => salvar(chave, JSON.parse(valor)));
      await gravarRascunho(montarRegistro(meta, documentos, { status: 'Rascunho' }));
      setModoRascunho(true);
      setToastRascunho(true);
      setTimeout(() => setToastRascunho(false), 2500);
    } catch (e) {
      setErroSalvar(
        `Não foi possível salvar o rascunho: ${e instanceof Error ? e.message : String(e)}. Tente novamente.`,
      );
    } finally {
      setSalvandoRascunho(false);
    }
  }

  /**
   * Abre o modal de finalização com a conferência já feita.
   *
   * A ponte é drenada ANTES de validar: o laudo APTO/INAPTO e a medição de
   * espessura são digitados dentro do iframe, e validar sem drenar acusaria de
   * faltando um campo que o usuário acabou de preencher.
   */
  async function abrirFinalizacao() {
    if (!meta || !documentos || somenteLeitura) return;
    setErroSalvar('');
    await drenarPonte((chave, valor) => salvar(chave, JSON.parse(valor)));
    const dadosContainer = meta.containerOrigemId
      ? ((carregarContainer(tag, meta.containerOrigemId)?.dados ?? {}) as Record<string, unknown>)
      : {};
    setValidacao(
      validarParaFinalizar({
        meta,
        documentos,
        laudo: ler<LaudoConclusao>(`nr13_laudo_${tag}`),
        dadosContainer,
        overrides,
        pmtaMpa: pmtaDoDocumentoMpa(tag),
        tipoEquipamento: tipoDaTag(tag),
        relatorioDeCaldeira: ehRelatorioCompletoDeCaldeira(tag, documentos),
      }),
    );
  }

  async function salvarHistorico() {
    if (!meta || !documentos || somenteLeitura) return; // salvar duas vezes não reabre a edição
    // Fase 5.2 · a seção 8.4 segue a regra de emissão do Relatório de Imagens
    // (≥1 foto, todas descritas) — cobrada ANTES de gerar ou subir qualquer coisa.
    const impedimentoImagens = impedimentoRelatorioImagens(
      documentos,
      meta.containerOrigemId ? (carregarContainer(tag, meta.containerOrigemId)?.dados ?? null) : null,
    );
    if (impedimentoImagens) {
      setErroSalvar(impedimentoImagens);
      return;
    }
    setSalvando(true);
    setErroSalvar('');
    try {
      // 1. Absorve o que os templates gravaram por sbSalvar ENQUANTO era editável.
      await drenarPonte((chave, valor) => salvar(chave, JSON.parse(valor)));

      // 2. O CORTE do livro daquela emissão — não a cópia. `nr13_livro_` é
      //    acumulativo por equipamento, e guardar o array inteiro em cada
      //    relatório crescia ao quadrado, para um campo que ninguém lia. O sha
      //    da última entrada lacrada aponta o ponto exato da cadeia
      //    (§7-quinquies), e a folha daquela inspeção já está dentro do PDF.
      const entradasLivro = ler<LivroEntrada[]>(`nr13_livro_${tag}`) ?? [];
      const livroCorte = {
        sha256: ultimaLacrada(entradasLivro)?.sha256 ?? null,
        entradas: entradasLivro.length,
        em: new Date().toISOString(),
      };

      // 3. PDF do que está montado.
      //
      // QUAL MOTOR: o MODELO congelado no rascunho manda (Fase 12B). A ordem é
      // `?motor=` (rollback) → `meta.modeloDocumento` → configuração da empresa.
      // Nenhum documento já emitido é regenerado, porque relatório finalizado é
      // arquivo, não receita (§7-quater). Ver `features/relatorios/modeloDocumento.ts`.
      setProgressoPdf({ feito: 0, total: documentos.length });
      // 13E · o raster fotografa `.relatorio-preview`; no fluxo novo não há o
      // que fotografar, e ele falharia com "o documento não está montado" no
      // meio da finalização. `motorPossivel` faz a escolha bater com o que a
      // tela realmente montou — o rollback para raster passa a exigir também
      // `?previa=iframe`, porque um depende do outro.
      const motor = motorPossivel(fluxo, motorDoRelatorio(meta, window.location.search));
      const { bytes, paginas, falhasAnexo } =
        motor === 'vetorial'
          ? await gerarRelatorioVetorial(tag, {
              documentos,
              // 13D-bis: o MESMO mapa da prévia. O documento emitido é o que
              // estava na tela — não uma remontagem sem as correções de texto.
              overrides,
              // ...e a mesma placa: a foto pertence a ESTE documento.
              idRelatorio: meta.codigo,
            }).then((r) => ({ bytes: r.bytes, paginas: r.paginas, falhasAnexo: r.falhasAnexo }))
          : await gerarPdfBytes('.relatorio-preview', {
              rastreabilidades: true,
              documentos,
              onProgresso: (feito, total) => setProgressoPdf({ feito, total }),
            });

      // 4. Hash + upload. Offline, `salvarArquivo` deixa no cofre local e
      //    enfileira — o artefato existe, só ainda não chegou ao servidor.
      const artefato = await publicarArtefato(bytes, paginas);
      // A verdade vem do cofre: upload recusado com o navegador ONLINE também é
      // pendente. Usar `navigator.onLine` marcava como sincronizado um documento
      // que nunca chegou ao bucket (medido em 11/08/2026 com upload devolvendo 500).
      const pdfPendente = artefato.pendente;

      // FINALIZADO: o `status: 'Aprovado'` vem de `montarRegistro`, e é ele que
      // faz o registro entrar no índice do equipamento — e só então produzir
      // vencimento, Portal, Livro e contagem de relatório emitido.
      const relatorio: RelatorioSalvo = montarRegistro(meta, documentos, {
        ...artefato,
        pdfPendente,
        livroCorte,
      });

      // 5. Agora sim.
      // `salvarNoHistorico` grava o registro E o índice, e é aqui — só aqui —
      // que o rascunho deixa de ser rascunho: `salvarRelatorio` remove o id do
      // índice de rascunhos ao gravar um 'Aprovado'.
      await salvarNoHistorico(relatorio);
      // 10B.2 · A ENTRADA AUTOMÁTICA NO LIVRO SAIU DAQUI.
      //
      // Até 04/09/2026 esta linha era `await adicionarEntradaLivroAuto(relatorio)`:
      // finalizar um relatório criava, sozinho, um registro OFICIAL E LACRADO no
      // Livro de Segurança do equipamento. O usuário nunca via o que estava sendo
      // escrito no documento legal, e depois de lacrado não dava mais para
      // corrigir — só retificar.
      //
      // Agora o registro é criado À MÃO, na tela do Livro, com "+ Novo registro"
      // (que oferece pré-preenchimento a partir de um relatório finalizado),
      // nasce RASCUNHO e só vira oficial quando o usuário TRANCA.
      //
      // Relatórios e livros históricos não foram tocados: quem já tem registro
      // continua com ele, lacre e cadeia intactos.
      // Lotes de calibração marcados "vincular ao próximo relatório" capturam este relatório.
      await vincularLotesPendentes(tag, relatorio.id);
      setHistorico(listarHistorico(tag));
      setModoRascunho(false);
      setValidacao(null);
      setSomenteLeitura(true);
      // FINALIZAR já entrega o ARQUIVO na tela (Fase 12B). Antes, a tela
      // continuava com os iframes montados e `relatorioArquivado` nulo até
      // alguém reabrir o relatório pelo histórico — e nessa janela "Imprimir"
      // rasterizava a prévia em vez de servir o PDF que acabara de ser emitido.
      // O documento é o mesmo; o que mudava era qual caminho a tela usava.
      setRelatorioArquivado(temArtefato(relatorio) ? relatorio : null);
      // Remonta os iframes para que a folha nasça com ro=1 (sb-storage.js recusa
      // escrita) além da trava de DOM, que o efeito aplica ao ver a flag virar.
      setVersao((v) => v + 1);
      if (falhasAnexo.length > 0) {
        setErroSalvar(
          `Relatório finalizado, mas sem o certificado padrão de: ${falhasAnexo.join(', ')}. Confira o PDF cadastrado em Certificados.`,
        );
      }
      setToastSalvo(true);
      setTimeout(() => setToastSalvo(false), 3000);
    } catch (e) {
      // NÃO marca como salvo. O relatório segue editável e o usuário pode tentar
      // de novo depois de resolver a causa (rede, sessão, memória).
      setErroSalvar(
        `Não foi possível finalizar o relatório: ${e instanceof Error ? e.message : String(e)}. Nada foi salvo — tente novamente.`,
      );
    } finally {
      setSalvando(false);
      setProgressoPdf(null);
    }
  }

  function setCampoMeta(chave: keyof RelatorioMeta, valor: string) {
    if (somenteLeitura) return; // os inputs já são readOnly; este é o guarda de estado
    setMeta((m) => (m ? { ...m, [chave]: valor } : m));
  }

  // Campos de data do modal: máscara dd/mm/aaaa (o usuário digita só os números).
  function setCampoData(chave: keyof RelatorioMeta, valor: string) {
    setCampoMeta(chave, mascararData(valor));
  }

  return (
    <div className={`relatorios-page${tela === 'visualizador' && meta && documentos ? ' tela-documento' : ''}`}>
      {/* MONTANDO · a criação chegou decidida de `/relatorios`.
          Existe para que o fundo NUNCA seja o seletor de equipamento num fluxo
          que já escolheu o equipamento — a duplicidade que esta tela tinha. */}
      {tela === 'montando' && (
        <div className="bloco-dados">
          <div className="meta-breadcrumb">
            <span className="crumb-tag-chip">{tag || 'Novo relatório'}</span>
          </div>
          <div className="meta-card-header">
            <h3>Montando o documento…</h3>
          </div>
          <p className="selecao-dica">
            Reunindo as folhas escolhidas e os dados da inspeção deste equipamento.
          </p>
        </div>
      )}

      {/* SELETOR DE EQUIPAMENTO · só quando ninguém escolheu nada.
          A guarda é ESTRUTURAL, e não uma transição de estado que alguém
          esqueça de cobrir: com escolha pronta no `state`, este bloco não
          renderiza nem por um quadro. */}
      {tela === 'equipamentos' && !escolhaPronta.current && (
        <div className="bloco-dados">
          <div className="meta-breadcrumb">
            <button type="button" className="btn-secundario" onClick={() => navegar('/relatorios')}>
              ← Voltar
            </button>
            <span className="breadcrumb-chevron">›</span>
            <span className="crumb-tag-chip">Novo relatório</span>
          </div>
          <div className="meta-card-header">
            <h3>Para qual equipamento?</h3>
          </div>
          <p className="selecao-dica">
            Escolha o equipamento e o sistema abre a montagem do relatório. O histórico completo fica
            em Relatórios.
          </p>
          <CatalogoRelatoriosV9
            termo={termoCatalogo}
            aoMudarTermo={setTermoCatalogo}
            aoEscolher={(t) => void escolherEquipamento(t)}
          />
        </div>
      )}

      {/* CRIAÇÃO · o equipamento já foi escolhido e o modal de montagem está
          aberto por cima. A tela atrás não mostra lista nenhuma: fechar o modal
          devolve à escolha do equipamento. */}
      {tela === 'criacao' && (
        <div className="bloco-dados">
          <div className="meta-breadcrumb">
            <button type="button" className="btn-secundario" onClick={voltarParaEquipamentos}>
              ← Voltar
            </button>
            <span className="breadcrumb-chevron">›</span>
            <span className="crumb-tag-chip">{tag}</span>
          </div>
          <div className="meta-card-header">
            <h3>Novo relatório — {tag}</h3>
          </div>
          <p className="selecao-dica">Selecione as folhas do documento para continuar.</p>
          <button type="button" className="btn-primario" onClick={abrirEtapaDocumentos}>
            Escolher as folhas
          </button>
        </div>
      )}

      {/* HISTÓRICO POR TAG · SÓ NO PAPEL LEGADO.
          Esta é a segunda lista de relatórios do sistema, e ela existe por um
          motivo que não expirou: documento anterior ao §7-quater não está na
          projeção, não tem PDF arquivado, e não há como alcançá-lo pela lista
          canônica. Fora disso ela não pode aparecer — e a guarda é ESTRUTURAL,
          não uma transição de estado que alguém esqueça de cobrir: mesmo que
          `tela` chegue a 'historico' por outro caminho, no papel `editor` este
          bloco não renderiza. */}
      {tela === 'historico' && papel.current === 'legado' && (
        <div className="bloco-dados">
          <div className="meta-breadcrumb">
            <button type="button" className="btn-secundario" onClick={voltarParaEquipamentos}>
              ← Voltar
            </button>
            <span className="breadcrumb-chevron">›</span>
            <span className="crumb-tag-chip">{tag}</span>
          </div>
          <div className="meta-card-header">
            <h3>Histórico de Relatórios</h3>
            <div style={{ display: 'flex', gap: 10, position: 'relative' }}>
              <button type="button" className="btn-filtrar" onClick={() => setFiltroAberto((a) => !a)}>
                <Icone nome="filter" tam={14} /> Filtrar <Icone nome="chevdown" tam={12} />
              </button>
              {filtroAberto && (
                <div className="filter-menu">
                  <div className="fm-label">Tipo de inspeção</div>
                  {TIPOS_INSPECAO.map((t) => (
                    <label key={t} className="filter-opt">
                      <input
                        type="checkbox"
                        checked={filtroTipos.has(t)}
                        onChange={() =>
                          setFiltroTipos((s) => {
                            const novo = new Set(s);
                            if (novo.has(t)) novo.delete(t);
                            else novo.add(t);
                            return novo;
                          })
                        }
                      />
                      {t}
                    </label>
                  ))}
                </div>
              )}
              {/* O "+ Criar Relatório" SAIU daqui (06/09/2026).
                  Criar um relatório é a ação da lista canônica, e um segundo
                  botão com o mesmo verbo em outra tela é exatamente a
                  duplicidade que esta rodada elimina. Quem está no histórico
                  legado veio consultar um documento antigo. */}
              <button
                type="button"
                className="btn-secundario"
                onClick={() => navegar('/relatorios')}
                title="A criação de relatórios acontece na lista principal"
              >
                Ir para Relatórios
              </button>
            </div>
          </div>
          {historico.length === 0 ? (
            <p className="dashboard-vazio">Nenhum relatório salvo ainda para este equipamento.</p>
          ) : (
            <div className="meta-table-wrap">
            <table className="meta-table">
              <thead>
                <tr>
                  {/* Rótulos curtos, iguais aos `data-rot` do cartão do celular:
                      "Próx. Insp. Interna" quebrava em três linhas na coluna e
                      deixava o cabeçalho três vezes mais alto que o conteúdo. */}
                  <th>Nome do Relatório</th>
                  <th>TAG</th>
                  <th>Tipo</th>
                  <th>Criação</th>
                  <th>Validade</th>
                  <th>Próx. interna</th>
                  <th>Próx. externa</th>
                  <th>Val. válvula</th>
                  <th>Val. manômetro</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {historicoVisivel.map((r) => (
                  <tr key={r.id}>
                    <td className="cel-nome" data-rot="Relatório">
                      <span className="nome-relatorio-cel">
                        <span className="icone-pdf-cel">{IconePdf}</span>
                        {renomeandoId === r.id ? (
                          <input
                            autoFocus
                            value={nomeRenomeando}
                            onChange={(e) => setNomeRenomeando(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && confirmarRenome(r)}
                          />
                        ) : (
                          // Envolvido para poder cortar em duas linhas: o nome gerado
                          // ("Relatorio_Inspeção_Periódica_AUTOCLAVE ESTERILAV - SANTA
                          // CASA MAUÁ.pdf") come metade da tabela e empurra a coluna de
                          // Ações para fora da tela.
                          <span className="nome-relatorio-txt" title={r.nome}>{r.nome}</span>
                        )}
                      </span>
                    </td>
                    {/* data-rot alimenta o ::before de cada célula quando a tabela vira
                        cartão no celular (ver relatorios.css) — sem cabeçalho, o valor
                        sozinho não diz de que data se trata. */}
                    <td data-rot="TAG">
                      <span className="tag-cel-link">{r.tagVaso}</span>
                    </td>
                    <td data-rot="Tipo">
                      <span className="badge-tipo-inspecao">{r.tipo}</span>
                    </td>
                    <td data-rot="Criação">{r.emissao}</td>
                    <td data-rot="Validade">{r.validade || '-'}</td>
                    <td data-rot="Próx. interna">{r.proximaInspecaoInterna || '-'}</td>
                    <td data-rot="Próx. externa">{r.proximaInspecaoExterna || '-'}</td>
                    {/* Derivado do lote de calibração vinculado; fallback: valor manual antigo */}
                    <td data-rot="Val. válvula">{validadesCal.get(r.id)?.valvula || r.validadeValvula || '-'}</td>
                    <td data-rot="Val. manômetro">{validadesCal.get(r.id)?.manometro || '-'}</td>
                    <td className="acoes-relatorio-icones">
                      {renomeandoId === r.id ? (
                        <button type="button" className="btn-secundario" onClick={() => confirmarRenome(r)}>
                          Salvar
                        </button>
                      ) : (
                        <>
                          <button type="button" className="btn-icone cor-cinza" title="Renomear" onClick={() => iniciarRenome(r)}>
                            {IconeLapis}
                          </button>
                          <button type="button" className="btn-icone cor-azul" title="Visualizar" onClick={() => visualizar(r)}>
                            {IconeOlho}
                          </button>
                          <button type="button" className="btn-icone cor-roxo" title="Duplicar" onClick={() => duplicar(r)}>
                            {IconeDuplicar}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}

      {tela === 'visualizador' && meta && documentos && (
        <>
          {/* Barra de ações — só 4 botões */}
          {erroSalvar && (
            <div className="no-print" role="alert" style={{ margin: '8px 0', padding: '10px 14px', border: '1px solid #c0392b', borderRadius: 8, background: '#fdf0ee', color: '#8e2b20', fontSize: 13 }}>
              {erroSalvar}
            </div>
          )}
          {/* Forja Compacto (25/10/2026): UMA barra de 44px. Voltar, título e
              estado à esquerda; páginas, zoom e os controles da prévia no meio
              (o visualizador desenha a barra dele ali, por portal); as ações à
              direita. Antes eram duas faixas e o PDF começava a ~193px. */}
          <BarraDocumento
            rotuloVoltar="Voltar"
            onVoltar={voltarParaHistorico}
            titulo={numeroDoRelatorio(meta) || 'Relatório'}
            detalhe={tag || undefined}
            onSlot={setSlotBarra}
            selos={
              <>
                {/* O estado do documento fica À VISTA enquanto ele é editado: um
                    relatório em rascunho não produz vencimento, não entra no Livro
                    e não aparece no Portal, e quem está com ele aberto precisa
                    saber disso sem abrir a lista. */}
                {modoRascunho && !somenteLeitura && (
                  <span className="rel-chip-rascunho" title="Documento em edição: ainda não gera PDF, vencimento nem entrada no Livro.">
                    <Icone nome="pencil" tam={12} /> <span className="rotulo-compacto">Rascunho</span>
                  </span>
                )}
                {/* 21/10/2026 · a cópia diz que é cópia: quem duplicou um documento
                    assinado precisa ver que está editando o NOVO, não o original. */}
                {modoRascunho && !somenteLeitura && meta?.duplicadoDe && (
                  <span
                    className="rel-chip-rascunho"
                    title={`Cópia de ${meta.duplicadoDe}. O relatório original não muda.`}
                  >
                    <Icone nome="copy" tam={12} /> <span className="so-desktop">Cópia de {meta.duplicadoDe}</span>
                  </span>
                )}
              </>
            }
            acoes={
            <>
            {/* 12B · qual placa a folha de identificação vai levar. Em documento
                salvo o card só INFORMA — trocar a placa mudaria um documento
                assinado (§7-ter).

                Na PRÉVIA VETORIAL o card não aparece: a placa é clicável no
                próprio documento (campo de imagem `placa.foto`), que é onde o
                usuário está olhando quando percebe que quer trocá-la. O card
                continua existindo para o rollback `?previa=iframe`, onde o
                desenho vive dentro de um iframe e não aceita o clique. */}
            {fonteDeImpressao(relatorioArquivado) !== 'arquivo' && papelDaPrevia(fluxo) !== 'previa-vetorial' && (
              <CardPlacaIdentificacao
                tag={tag}
                idRelatorio={meta?.codigo ?? ''}
                desabilitado={somenteLeitura}
                onMudou={() => setVersao((v) => v + 1)}
              />
            )}
            {/* 13C · os DOIS campos do relatório que a folha gravava passam a ser
                editados aqui. Em documento salvo os botões somem: §7-ter.

                MEDIÇÕES sai da barra na prévia vetorial (06/09/2026): a grade
                de espessuras é PUXADA da seção Inspeções, e corrigir um número
                na revisão se faz clicando na própria célula do documento —
                cada leitura é um campo editável. Um botão no topo para digitar
                de novo o que já veio do campo convidava a duas verdades para o
                mesmo número. O botão continua no rollback `?previa=iframe`,
                onde a grade vive dentro do iframe. */}
            {superficieEdicao === 'react' && !somenteLeitura && fonteDeImpressao(relatorioArquivado) !== 'arquivo' && papelDaPrevia(fluxo) !== 'previa-vetorial' && (
              <button type="button" className="barra-doc-btn cor-azul" onClick={() => setModalMedicoes(true)}>
                <Icone nome="sliders" tam={14} /> Medições
              </button>
            )}
            {/* O LAUDO não depende da chave de edição: sem os iframes montados
                não existe folha CONCLUSAO para clicar o SIM/NÃO, e sem este
                botão o APTO/INAPTO não teria onde ser marcado — que é o que
                travava a finalização na configuração padrão (13E). */}
            {precisaPainelDeLaudo(fluxo, superficieEdicao) && !somenteLeitura && fonteDeImpressao(relatorioArquivado) !== 'arquivo' && (
              <button type="button" className="barra-doc-btn cor-verde" onClick={() => setModalLaudo(true)}>
                <Icone nome="checkcircle" tam={14} /> <span className="rotulo-compacto">Laudo</span>
              </button>
            )}
              {/* `gerando`: enquanto o contador de folhas está na cara do botão, ele ocupa a
                  linha inteira no celular — truncar "Gerando PDF 3/27..." tiraria justamente
                  o sinal de que o app não travou. */}
              {/* 10B.1 · DOIS botões, e a separação é o ponto: um guarda o
                  trabalho e devolve o cursor; o outro fecha o documento para
                  sempre. Antes havia um só, chamado "Salvar", que finalizava. */}
              {!somenteLeitura && (
                <button
                  type="button"
                  className={`barra-doc-btn cor-amarelo${salvandoRascunho ? ' is-loading' : ''}`}
                  onClick={salvarRascunhoAtual}
                  disabled={salvandoRascunho || salvando}
                >
                  <Icone nome="cloudcheck" tam={14} />
                  {salvandoRascunho ? (
                    <span className="rotulo-compacto">Salvando…</span>
                  ) : (
                    <span className="rotulo-compacto">
                      Salvar<span className="so-desktop"> rascunho</span>
                    </span>
                  )}
                </button>
              )}
              {!somenteLeitura && (
                <button
                  type="button"
                  className={`barra-doc-btn primaria${salvando ? ' is-loading' : ''}${progressoPdf ? ' gerando' : ''}`}
                  onClick={abrirFinalizacao}
                  disabled={salvando || salvandoRascunho}
                >
                  {/* Finalizar GERA o PDF: num relatório de 30+ folhas são
                      dezenas de segundos, e sem o contador a tela parece travada.
                      O contador continua aqui porque o modal fecha ao confirmar. */}
                  {progressoPdf
                    ? `Gerando PDF ${progressoPdf.feito}/${progressoPdf.total}...`
                    : salvando
                      ? 'Finalizando...'
                      : (
                          <>
                            Finalizar<span className="so-desktop"> relatório</span>
                          </>
                        )}
                </button>
              )}
              {/* Documento SOMENTE LEITURA: imprimir e baixar são as ações dele,
                  então ficam à vista (no celular descem para o "⋯"). Em edição,
                  são de uma vez por documento e moram no "⋯" em qualquer largura
                  — é o que deixa a barra caber numa linha. */}
              {somenteLeitura && (
                <>
                  <button
                    type="button"
                    className={`barra-doc-btn cor-azul mmais-oculto-movel${documentosBloqueados() ? ' btn-bloqueado' : ''}`}
                    onClick={prepararEImprimir}
                    disabled={imprimindo}
                  >
                    {documentosBloqueados() && <Icone nome="cadeado" tam={13} />}
                    {imprimindo ? 'Preparando…' : rotuloImpressao(fonteDeImpressao(relatorioArquivado))}
                  </button>
                  <button
                    type="button"
                    className={`barra-doc-btn cor-laranja mmais-oculto-movel${documentosBloqueados() ? ' btn-bloqueado' : ''}`}
                    onClick={baixarPdf}
                    disabled={exportando}
                  >
                    {documentosBloqueados() ? <Icone nome="cadeado" tam={14} /> : <Icone nome="download" tam={14} />}
                    {exportando ? 'Gerando PDF…' : 'Baixar PDF'}
                  </button>
                </>
              )}
              {/* Configurações só existe para documento NÃO arquivado: a meta do
                  arquivado está congelada e todo campo do modal abre bloqueado. */}
              <MenuMais
                className={somenteLeitura ? 'so-movel' : ''}
                acoes={[
                  {
                    rotulo: imprimindo ? 'Preparando…' : rotuloImpressao(fonteDeImpressao(relatorioArquivado)),
                    aoEscolher: () => void prepararEImprimir(),
                    desabilitado: imprimindo,
                    icone: <Icone nome={documentosBloqueados() ? 'cadeado' : 'filetext'} tam={15} />,
                  },
                  {
                    rotulo: exportando ? 'Gerando PDF…' : 'Baixar PDF',
                    aoEscolher: () => void baixarPdf(),
                    desabilitado: exportando,
                    icone: <Icone nome={documentosBloqueados() ? 'cadeado' : 'download'} tam={15} />,
                  },
                  ...(somenteLeitura
                    ? []
                    : [
                        {
                          rotulo: 'Certificados de calibração',
                          aoEscolher: () => setModalCertificados(true),
                          icone: <Icone nome="award" tam={15} />,
                        },
                      ]),
                  ...(fonteDeImpressao(relatorioArquivado) !== 'arquivo'
                    ? [
                        {
                          rotulo: 'Configurações',
                          aoEscolher: () => setModalConfig(true),
                          icone: <Icone nome="sliders" tam={15} />,
                        },
                      ]
                    : []),
                ]}
              />
            </>
            }
          />

          {certsAntigos > 0 && !somenteLeitura && (
            <div className="rel-aviso-certs no-print" role="status">
              <Icone nome="alerttri" tam={15} />
              <span>
                {certsAntigos === 1
                  ? 'Este relatório usa 1 certificado antigo: o instrumento já tem um mais novo.'
                  : `Este relatório usa ${certsAntigos} certificados antigos: os instrumentos já têm mais novos.`}
              </span>
              <button type="button" onClick={() => setModalCertificados(true)}>Ver certificados</button>
            </div>
          )}
          {modalCertificados && !somenteLeitura && (
            <ModalCertificadosRelatorio
              tag={tag}
              documentos={documentos}
              snapshot={meta.certCalibracoes}
              aoFechar={() => setModalCertificados(false)}
              aoAplicar={aplicarCertificados}
            />
          )}
          {modalMedicoes && (
            <ModalMedicoes
              tag={tag}
              containerId={meta?.containerOrigemId ?? null}
              onFechar={() => setModalMedicoes(false)}
              onSalvou={() => { setVersao((v) => v + 1); setAplicadoEm(Date.now()); }}
            />
          )}
          {modalLaudo && (
            <ModalLaudo
              tag={tag}
              codigoRelatorio={meta?.codigo ?? ''}
              onFechar={() => setModalLaudo(false)}
              onSalvou={() => {
                // O PAINEL MANDA NO CAMPO. Quem escreveu "APTO" à mão no
                // documento antes desta correção deixou um override de texto;
                // sem limpá-lo, marcar INAPTO aqui produziria um PDF dizendo
                // APTO com o laudo gravado como INAPTO — o documento mentindo
                // sobre a conclusão do engenheiro. Ver `editaSoPeloPainel`.
                void (async () => {
                  const limpo = CAMPOS_SO_DO_PAINEL.reduce((mapa, id) => semOverride(mapa, id), overrides);
                  if (meta?.codigo && tag && contarOverrides(limpo) !== contarOverrides(overrides)) {
                    await gravarOverrides(meta.codigo, tag, limpo);
                    setOverrides(limpo);
                  }
                  setVersao((v) => v + 1);
                  setAplicadoEm(Date.now());
                })();
              }}
            />
          )}

          {/* Fase 11 · bancada do piloto vetorial. Atrás de `?piloto=1`: a
              geração de produção continua sendo a raster, e nenhum relatório
              histórico é regenerado. */}
          {new URLSearchParams(window.location.search).get('piloto') === '1' && (
            <PainelPiloto tag={tag} documentos={documentos} />
          )}

          {/* Banner flutuante (âmbar/warning) — fora dos iframes, nunca impresso */}
          {faltaRastreabilidade && !avisoRastreabFechado && (
            <div className="no-print rel-aviso-flutuante" role="alert">
              <span className="rel-aviso-ico">
                <Icone nome="alerttri" tam={16} />
              </span>
              <span>
                Cadastre o certificado do instrumento padrão em <b>Calibrações → Certificados Calibração</b>{' '}
                para os dados do aparelho aparecerem no relatório.
              </span>
              <button
                type="button"
                className="rel-aviso-fechar"
                aria-label="Dispensar aviso"
                onClick={() => setAvisoRastreabFechado(true)}
              >
                ✕
              </button>
            </div>
          )}

          {/* DOCUMENTO FINALIZADO: mostra o arquivo, não remonta. Nem o palco é
              montado — ver relatório salvo deixa de disputar os 3.368 KB. */}
          {/* Anotações (texto / desenho) do visualizador: só memória, e só na
              cópia que sai por Baixar PDF / Imprimir — ver `anotacoes/modelo.ts`. */}
          <ContextoAnotacoes.Provider value={anotacoes}>
          {relatorioArquivado && temArtefato(relatorioArquivado) ? (
            <>
              {relatorioArquivado.pdfPendente && (
                <div className="no-print" style={{ margin: '8px 0', padding: '8px 12px', border: '1px solid #b8860b', borderRadius: 8, background: '#fff8e1', color: '#7a5b00', fontSize: 13 }}>
                  Este documento ainda não terminou de subir para o servidor. Ele está salvo no
                  aparelho e o envio é retomado sozinho quando a conexão voltar.
                </div>
              )}
              <VisualizadorPdf
                artefato={{
                  pdfRef: relatorioArquivado.pdfRef!,
                  sha256: relatorioArquivado.sha256 ?? '',
                  geradoEm: relatorioArquivado.geradoEm ?? '',
                  pendente: relatorioArquivado.pdfPendente === true,
                  paginas: relatorioArquivado.paginas ?? 0,
                }}
                nomeArquivo={relatorioArquivado.nome}
                onErro={setErroSalvar}
                barraEm={slotBarra}
              />
              <p className="no-print vpdf-rodape">
                Arquivado em {relatorioArquivado.geradoEm?.slice(0, 10) ?? '—'} ·{' '}
                {relatorioArquivado.paginas ?? '—'} páginas · código de verificação{' '}
                <code>{relatorioArquivado.sha256 ?? '—'}</code>
              </p>
            </>
          ) : (
          <>
          {palco.estado !== 'pronto' && (
            <RecusaPalco estado={palco.estado} falha={palco.falha} />
          )}

          {fluxo === 'vetorial' && !somenteLeitura && (
            <PreviaVetorial
              tag={tag}
              documentos={documentos}
              versaoDados={versao}
              aplicadoEm={aplicadoEm}
              idRelatorio={meta?.codigo}
              onOverrides={setOverrides}
              barraEm={slotBarra}
              onIrPara={(destino, campo) => {
                if (destino === 'medicoes') setModalMedicoes(true);
                else if (destino === 'laudo') setModalLaudo(true);
                else {
                  setModalConfig(true);
                  // O campo pedido pela barra lateral: foco + destaque de 1,5 s.
                  // Abrir o modal e deixar o revisor procurar qual das nove
                  // caixas ele veio preencher devolveria o trabalho que a barra
                  // existe para poupar.
                  setFocoConfig(campo ?? null);
                }
              }}
            />
          )}

          {/* 13E · o caminho antigo não é mais montado em paralelo. Até a 13D as
              27 folhas ficavam escondidas por CSS — escondidas, mas carregadas,
              com palco, ponte e sb-storage servindo cada uma. Aqui elas só
              existem no fluxo `iframes` (`?previa=iframe`, o rollback). */}
          <div className="relatorio-preview" ref={previewRef}>
            {montaIframes(fluxo) &&
              palco.estado === 'pronto' &&
              // Folha só-vetorial (8.4, Fase 5.2) não tem template: o rollback
              // em iframes a pula em vez de fotografar uma página de erro.
              documentos.filter(temTemplateHtml).map((doc, i) => {
              const sep = doc.includes('?') ? '&' : '?';
              return (
                <PaginaA4 key={`${doc}-${i}-${versao}`}>
                  {/* ctx=rel: avisa rel-empresa.js/rel-assinatura.js que a folha roda dentro do
                      visualizador do relatório — usam os snapshots congelados da meta.
                      ro=1: relatório já salvo — sb-storage.js recusa toda escrita da folha. */}
                  {/* 13C · com a edição no React, ULTRASSOM e CONCLUSAO abrem TRAVADAS:
                      duas superfícies editáveis para o mesmo dado fariam o último save
                      apagar o outro. */}
                  <iframe src={`/arquivos-inspecao/${doc}${sep}tag=${encodeURIComponent(tag)}&page=${i + 1}&ctx=rel${palco.paramsIframe}${paramsSomenteLeitura(somenteLeitura || folhaTravadaPelaEdicaoReact(doc, superficieEdicao))}`} scrolling="no" title={doc} />
                </PaginaA4>
              );
            })}
            {/* PDFs dos certificados padrão no fim — o preview mostra o pacote completo.
                SÓ no fluxo de iframes (09/09/2026). Este bloco estava FORA da guarda
                acima, então no fluxo vetorial — que é o padrão desde a 13E — ele
                desenhava as páginas do certificado como IMAGENS num `.relatorio-preview`
                vazio, logo abaixo do visualizador. Era a causa dos "dois documentos":
                outro contêiner, outro fundo, outra rolagem, e um vão entre eles. No
                vetorial os anexos entram nos próprios bytes da prévia. */}
            {montaIframes(fluxo) && (
              <AnexosRastreabPreview key={`anexos-${versao}`} documentos={documentos} />
            )}
          </div>
          </>
          )}
          </ContextoAnotacoes.Provider>

          {/* Modal de configurações: todas as datas/campos + Atualizar + Baixar PDF */}
          {modalConfig && (
            // O fundo NAO fecha: sao as Configuracoes do Relatorio, com datas e textos
            // digitados. Ver `modaisComEdicao.test.ts`.
            <div className="rel-modal-overlay no-print">
              <div className="rel-modal" onClick={(e) => e.stopPropagation()}>
                <div className="rel-modal-header">
                  <span>Configurações do Relatório</span>
                  <button type="button" className="rel-modal-fechar" onClick={() => setModalConfig(false)}>✕</button>
                </div>
                <div className="rel-modal-corpo">
                  <div className="rel-config-grid">
                    <div className="meta-barra-campo">
                      {/* Nº IMPRESSO, editável até finalizar. O `codigo` segue
                          como identidade (registro, overrides, laudo) e é o
                          sugerido quando o campo fica vazio. */}
                      <label>Nº do relatório</label>
                      <input name="numero" value={meta.numero ?? meta.codigo} placeholder={meta.codigo} readOnly={somenteLeitura} onChange={(e) => setCampoMeta('numero', e.target.value)} />
                    </div>
                    <div className="meta-barra-campo">
                      <label>Emissão</label>
                      <input placeholder="DD/MM/AAAA" inputMode="numeric" name="emissao" value={meta.emissao} readOnly={somenteLeitura} onChange={(e) => setCampoData('emissao', e.target.value)} />
                    </div>
                    <div className="meta-barra-campo">
                      <label>Validade</label>
                      <input placeholder="DD/MM/AAAA" inputMode="numeric" name="validade" value={meta.validade} readOnly={somenteLeitura} onChange={(e) => setCampoData('validade', e.target.value)} />
                    </div>
                    <div className="meta-barra-campo">
                      <label>Execução Insp.</label>
                      <input placeholder="DD/MM/AAAA" inputMode="numeric" name="execucaoInspecao" value={meta.execucaoInspecao} readOnly={somenteLeitura} onChange={(e) => setCampoData('execucaoInspecao', e.target.value)} />
                    </div>
                    <div className="meta-barra-campo">
                      <label>Próx. Interna</label>
                      <input placeholder="DD/MM/AAAA" inputMode="numeric" name="proximaInterna" value={meta.proximaInspecaoInterna} readOnly={somenteLeitura} onChange={(e) => setCampoData('proximaInspecaoInterna', e.target.value)} />
                    </div>
                    <div className="meta-barra-campo">
                      <label>Próx. Externa</label>
                      <input placeholder="DD/MM/AAAA" inputMode="numeric" name="proximaExterna" value={meta.proximaInspecaoExterna} readOnly={somenteLeitura} onChange={(e) => setCampoData('proximaInspecaoExterna', e.target.value)} />
                    </div>
                    {/* 23/11/2026 · CALDEIRA: sugere as próximas inspeções pelo prazo
                        MÁXIMO da NR-13 13.4.4.4 (A/B = 12 meses) a partir da execução.
                        Só preenche — o engenheiro confere e pode mudar. */}
                    {tipoDaTag(tag) === 'caldeira' && !somenteLeitura && (() => {
                      const cat = categoriaExibida(tag);
                      const prazo = prazoMaximoCaldeira(cat);
                      const base = (meta.execucaoInspecao || meta.emissao || '').trim();
                      const data = prazo ? somarMesesBr(base, prazo.meses) : null;
                      return (
                        <div className="meta-barra-campo">
                          <label>Prazo NR-13</label>
                          <button
                            type="button"
                            className="meta-sugerir-prazo"
                            disabled={!data}
                            title={
                              !prazo
                                ? 'Sem categoria A/B: informe a PMO adotada na ficha'
                                : !data
                                  ? 'Informe a data de execução da inspeção (DD/MM/AAAA)'
                                  : `Categoria ${cat}: prazo máximo de ${prazo.meses} meses (NR-13 ${prazo.item})`
                            }
                            onClick={() => {
                              if (!data) return;
                              setCampoData('proximaInspecaoInterna', data);
                              setCampoData('proximaInspecaoExterna', data);
                            }}
                          >
                            {data ? `Sugerir ${data}` : 'Sugerir prazo'}
                          </button>
                        </div>
                      );
                    })()}
                    <div className="meta-barra-campo">
                      <label>Técnico</label>
                      <input name="tecnicoNome" value={meta.tecnicoNome} readOnly={somenteLeitura} onChange={(e) => setCampoMeta('tecnicoNome', e.target.value)} />
                    </div>
                    {/* Nº da A.R.T. — o número do CONTRATO desta inspeção no
                        CREA, que não é o CREA do engenheiro (esse vem do
                        cadastro do funcionário). Até 09/09/2026 a linha existia
                        no documento sem campo no sistema: era preenchida
                        clicando na folha, em dois lugares que podiam divergir. */}
                    <div className="rel-campo">
                      <label>Nº da A.R.T.</label>
                      <input
                        name="art"
                        value={meta.art ?? ''}
                        readOnly={somenteLeitura}
                        placeholder="ART do CREA desta inspeção"
                        onChange={(e) => setCampoMeta('art', e.target.value)}
                      />
                    </div>
                    {/* 22/10/2026 · só caldeira: o PDF da ART entra como anexo da
                        seção 6. Sobe num caminho novo; a meta guarda ref + SHA. */}
                    {tipoDaTag(tag) === 'caldeira' && (
                      <div className="rel-campo">
                        <label>PDF da A.R.T. (opcional)</label>
                        {meta.artAnexo ? (
                          <span className="rel-campo-anexo">
                            {meta.artAnexo.nome}
                            {!somenteLeitura && (
                              <button type="button" className="btn-link" onClick={() => setMeta((m) => (m ? { ...m, artAnexo: undefined } : m))}>
                                Remover
                              </button>
                            )}
                          </span>
                        ) : (
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            disabled={somenteLeitura || anexandoArt}
                            onChange={async (e) => {
                              const arquivo = e.target.files?.[0];
                              e.target.value = '';
                              if (!arquivo || somenteLeitura) return;
                              setErroArt('');
                              setAnexandoArt(true);
                              try {
                                const artAnexo = await anexarArt(arquivo);
                                setMeta((m) => (m ? { ...m, artAnexo } : m));
                              } catch (err) {
                                setErroArt(err instanceof Error ? err.message : 'Não foi possível anexar a ART.');
                              } finally {
                                setAnexandoArt(false);
                              }
                            }}
                          />
                        )}
                        {anexandoArt && <small>Anexando…</small>}
                        {erroArt && <small className="rel-campo-erro" role="alert">{erroArt}</small>}
                      </div>
                    )}
                    {/* Assinantes do relatório (motor de assinatura) — gravados em
                        nr13_assinantes_rel_<TAG> antes do remount dos iframes. */}
                    <div className="meta-barra-campo">
                      <label htmlFor="rel-sel-engenheiro">Engenheiro (assina)</label>
                      {/* Relatório salvo é imutável: o snapshot congelado na meta vence, então
                          trocar assinante não teria efeito — select desabilitado. */}
                      <select
                        id="rel-sel-engenheiro"
                        // O `name` é o endereço do foco vindo da barra de
                        // pendências (`DESTINO_POR_CAMPO`), como nos inputs.
                        name="engenheiroId"
                        value={valorAssinante(assinantes.engenheiroId, engenheiros)}
                        disabled={somenteLeitura}
                        onChange={(e) => trocarAssinanteRel('engenheiroId', e.target.value)}
                      >
                        <option value="">— sem assinatura —</option>
                        {engenheiros.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nome}{f.crea ? ` — ${f.crea}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="meta-barra-campo">
                      <label htmlFor="rel-sel-tecnico">Técnico (assina)</label>
                      <select
                        id="rel-sel-tecnico"
                        name="tecnicoId"
                        value={valorAssinante(assinantes.tecnicoId, tecnicos)}
                        disabled={somenteLeitura}
                        onChange={(e) => trocarAssinanteRel('tecnicoId', e.target.value)}
                      >
                        <option value="">— sem assinatura —</option>
                        {tecnicos.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nome}{f.crea ? ` — ${f.crea}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    {/* Termo do Livro de Registro: quem assina a folha LIVRO-REGISTRO.html.
                        A escolha vai para nr13_assinantes_rel_<TAG> e para o snapshot congelado
                        em meta.assinantes (relatório salvo não muda depois — §7-bis). */}
                    <div className="meta-barra-campo">
                      <label htmlFor="rel-sel-termo-livro">Quem assina o Termo do Livro de Registro</label>
                      <select
                        id="rel-sel-termo-livro"
                        value={assinantes.assinanteTermoLivro}
                        disabled={somenteLeitura}
                        onChange={(e) => trocarAssinanteTermoLivro(e.target.value as AssinanteTermoLivro)}
                      >
                        <option value="engenheiro">Engenheiro</option>
                        <option value="tecnico">Técnico</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div className="rel-modal-acoes">
                  {!somenteLeitura && (
                    // "Atualizar" não dizia o quê. O botão grava a meta E refaz
                    // o documento — o nome passou a dizer isso, porque era
                    // possível clicar, ver a mesma folha e concluir que o campo
                    // não tinha sido aceito.
                    <button type="button" className="btn-primario" onClick={() => { void atualizarMetadados(); }}>
                      Aplicar ao documento
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {etapaModal === 'documentos' && (
        <ModalNovaInspecao
          onClose={() => {
            setEtapaModal('nenhuma');
            if (papel.current === 'editor' && tela === 'criacao') voltarParaEquipamentos();
          }}
          onGerar={avancarParaEtapaContainer}
          tag={tag}
        />
      )}
      {etapaModal === 'container' && (
        <ModalSelecionarContainer
          tag={tag}
          onClose={() => setEtapaModal('nenhuma')}
          onConfirmar={finalizarGeracao}
        />
      )}

      {validacao && (
        <ModalFinalizar
          validacao={validacao}
          ocupado={salvando}
          progresso={progressoPdf}
          erro={erroSalvar}
          // O campo nasce com o nome sugerido preenchido: quem não quiser
          // mexer segue exatamente como antes.
          nome={nomeEscolhido ?? nomeSugerido(meta?.tipoInspecao ?? "", tag)}
          aoMudarNome={setNomeEscolhido}
          aoFechar={() => setValidacao(null)}
          aoConfirmar={() => void salvarHistorico()}
          aoResolver={(campo) => {
            // O laudo só se grava pelo painel: fecha a conferência e abre-o.
            if (campo !== 'laudo') return;
            setValidacao(null);
            setModalLaudo(true);
          }}
        />
      )}

      {toastSalvo && (
        <div className="toast-sucesso" role="status">
          ✓ Relatório finalizado
        </div>
      )}

      {toastRascunho && (
        <div className="toast-sucesso" role="status">
          ✓ Rascunho salvo — dá para fechar e continuar depois
        </div>
      )}
    </div>
  );
}

/**
 * Fase 9 · 9E — o interruptor da flag `busca_v9`, por TELA.
 *
 * DESLIGADA (padrão, e é o padrão de propósito): `RelatoriosLegado` acima, byte
 * a byte como sempre foi — escolhe o equipamento, hidrata, e o histórico daquela
 * TAG aparece sem nenhum campo de busca.
 * LIGADA: `RelatoriosV9`, com busca global no servidor sobre a projeção.
 *
 * ROLLBACK É DESLIGAR A FLAG. Nada precisa ser convertido de volta: a projeção é
 * derivada, os PDFs arquivados nunca foram tocados, e `app_storage` continua
 * sendo a verdade.
 *
 * OS DOIS CAMINHOS NÃO FICAM PARA SEMPRE. Quando o rollout terminar, o legado
 * sai — e é por isso que `RelatoriosV9` não importa nada deste arquivo: a
 * remoção não pode derrubar a tela nova junto.
 */
export default function Relatorios() {
  // A flag é decisão de SESSÃO, lida uma vez no login. Alternar no meio faria a
  // lista trocar de fonte com cursores diferentes, e o usuário veria item
  // repetir ou sumir durante a rolagem.
  const { search } = useLocation();
  const navigate = useNavigate();

  // A URL tem UMA saída explícita da tela nova (`legado=1`), e ela existe por um
  // motivo só: o relatório salvo antes do §7-quater não tem PDF arquivado, e
  // remontá-lo é coisa que só a tela antiga sabe fazer. Sem essa saída, a flag
  // ligada tornava esse documento inalcançável — o defeito do passo 11.
  const modo = modoRelatorios(search);
  if (modo === 'legado') return <RelatoriosLegado />;

  return (
    <RelatoriosV9
      // A V9 abre sozinha todo relatório COM arquivo (§7-quater) — ela resolve o
      // `pdfRef` no próprio visualizador. Este callback só é chamado para o
      // LEGADO sem arquivo, e aí sim leva para a tela antiga, agora por uma rota
      // que a flag não engole.
      aoAbrir={(r) => navigate(urlDoLegado(r.tag, r.relatorioId))}
      // RASCUNHO abre no EDITOR, para continuar de onde parou. Mesma rota do
      // legado — é a tela que sabe montar o documento a partir dos dados —, e
      // lá `visualizar` reconhece o rascunho e destrava a edição.
      aoContinuarRascunho={(r) => navigate(urlDoEditor(r.tag, r.id))}
      // O CAMINHO DE CRIAR UM RELATÓRIO. Esta ligação não existia: a prop já
      // estava declarada na V9 desde a 9E, mas ninguém a passava aqui, e a
      // remoção da tela legada (9G.3) tirou o último caminho que restava — na
      // prática só se chegava ao editor digitando `?legado=1` na barra de
      // endereço. Sem isto não há como criar o rascunho que esta fase inteira
      // existe para guardar.
      // O modal de criar já perguntou equipamento, tipo e folhas. A escolha
      // viaja no `state` da navegação: o editor abre no passo do container, em
      // vez de repetir as duas perguntas do outro lado da rota.
      aoEscolherEquipamento={(escolha) =>
        escolha
          ? navigate(urlDoEditor(escolha.tag), { state: escolha })
          : navigate(urlDoEditor())
      }
    />
  );
}
