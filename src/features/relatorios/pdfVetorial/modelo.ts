import { ler } from '../../../services/storage';
import { ROTULO_NAO_CATEGORIZADO, motivoVasoNaoCategorizado } from '../../categoria/naoCategorizadoVaso';
import type { CategoriaSalva } from '../../equipamento/tipos';
import {
  CASAS_POR_UNIDADE,
  rotuloPressao,
  unidadeValida,
  valorDigitadoNaUnidade,
  valorNaUnidade,
  type SistemaUnidade,
} from '../../../calc/unidades';
import { pressaoDeProjetoMpa } from '../../memorial/pressaoProjeto';
import { fluidoEhOperacional, unidadeDoRegistroTh } from '../../inspecoes/formularios/unidadeTh';
import { REGIOES, carregarMedicoes, type Regiao } from '../medicoesEspessura';
import { linhasMemorial } from '../relatoriosService';
import { padraoDoEnsaio, type Rastreabilidade, type TipoInstrumento } from '../rastreabilidadeService';
import {
  tipoDaLinhaChecklist,
  type TipoInstrumento as TipoInstrumentoQuadro,
} from '../../calibracoes/instrumentos';
import { INSTRUMENTOS_CHECKLIST, SECOES_CHECKLIST } from '../../inspecoes/formularios/FormularioChecklist';
import { linhaQuadro, type RefInstrumentoChecklist } from '../../calibracoes/quadroInstrumentos';
import { ITENS_VISUAL_EXTERNO } from '../../inspecoes/formularios/FormularioVisualExterno';
import { ITENS_VISUAL_INTERNO } from '../../inspecoes/formularios/FormularioVisualInterno';
import { itensDoExame } from '../../caldeira/itensVisuaisCaldeira';
import type { RefFoto } from '../../../services/fotos';
import { normalizarFotos, type FotoDescrita } from '../../inspecoes/fotosDescritas';
import { numeroDoRelatorio, type RelatorioMeta } from '../tipos';
import { modeloAcumulacao, type ModeloAcumulacao } from './modeloAcumulacao';
import { acumulacaoPreenchida, type DadosAcumulacao } from '../../inspecoes/acumulacao';
import { dimensoesDeProjeto, dimensoesReferencia, modeloVasoValido, perspectivaDoModelo, vistasDoModelo } from '../../modelador/pranchaCroqui';
import type { PranchaFonte } from './folhasProntuario';
import { rotuloClasseFluido, rotuloEnquadramento, rotuloResposta, rotuloResultado, rotuloSubtipo, rotuloTipoEquipamento } from './rotulos';
import { RE_CASCO, RE_EXTREMIDADE } from '../../memorial/espessurasMinimas';

/**
 * Fase 11 · o MODELO do relatório completo — a ponte de dados da 10C §11.3,
 * agora para as 21 folhas.
 *
 * ## As duas regras deste arquivo
 *
 * 1. **Ele LÊ; não calcula.** Categoria, PMTA, PTH, memorial, laudo e próximas
 *    inspeções têm dono no sistema. Recalcular qualquer um aqui criaria uma
 *    segunda verdade — e a segunda verdade de um número que vai para documento
 *    assinado é o pior defeito possível. As linhas do memorial vêm de
 *    `linhasMemorial()`, a MESMA função que a paginação do template usa.
 * 2. **Campo ausente é `null`, e `null` chega à folha como travessão.** As 27
 *    folhas de hoje fazem `|| '{}'` e imprimem "-" sem que ninguém saiba que
 *    faltou dado. Aqui a ausência é um valor no modelo, visível a quem lê o
 *    código e a quem lê o teste.
 */

export interface ItemChecklist {
  titulo: string;
  resposta: string;
  observacao: string | null;
  /**
   * As opções que a pergunta oferece — é o que a folha usa para desenhar as
   * COLUNAS marcáveis da referência (Existe/Não ident./Não aplica, ou
   * SIM/NÃO/N.A.) em vez de uma coluna única de texto.
   */
  opcoes?: string[];
}

export interface SecaoChecklistModelo {
  titulo: string;
  itens: ItemChecklist[];
}

export interface FotoModelo {
  dataUrl: string;
  descricao: string;
  /** largura/altura reais — medidas, nunca assumidas. */
  proporcao?: number;
  /**
   * A foto no COFRE, quando ela não é Base64.
   *
   * Toda foto tirada depois de 10/08/2026 é `{ ref }` — o arquivo mora no
   * bucket e o registro carrega só o caminho. O modelo é síncrono e não pode
   * baixar nada; quem resolve é o gerador (`resolverFotos`), antes de medir.
   * Enquanto isto não existiu, as fotos de campo eram descartadas em silêncio
   * e o documento saía sem NENHUMA folha de registro fotográfico.
   */
  ref?: RefFoto;
}

export interface ExameVisual {
  /** T.A.G. e nº de série do cabeçalho da folha de exame, como na referência. */
  tag: string | null;
  serie: string | null;
  itens: ItemChecklist[];
  observacoes: string | null;
  conclusao: string | null;
  resultado: string | null;
  fotos: FotoModelo[];
}

/** Um instrumento conferido em campo (folha do checklist, parte 1). */
export interface InstrumentoModelo {
  /**
   * O TIPO canônico (`manometro`, `psv`, `termometro`…) — a identidade da linha.
   *
   * É dele que sai o id estável do campo editável (`instrumentos.<tipo>.<campo>`)
   * e é ele que decide se a linha aparece. Antes de 22/09/2026 a identidade era
   * a POSIÇÃO no array, e esconder uma linha deslocava os overrides das outras.
   *
   * `null` só para uma linha de checklist sem tipo correspondente — hoje não
   * existe, mas o mapa é por id e não se pode assumir que sempre casará.
   *
   * Cuidado com o nome: `TipoInstrumento` de `rastreabilidadeService` é OUTRA
   * coisa (o instrumento PADRÃO da rastreabilidade — bloco de ultrassom,
   * manômetro padrão…). Aqui é o dispositivo instalado no equipamento.
   */
  tipo: TipoInstrumentoQuadro | null;
  nome: string;
  possui: string;
  /** 'SIM' | 'NÃO' | '' — derivado da calibração escolhida, ou a marcação manual (legado). */
  calibrado: string;
  certificado: string | null;
  /** Fase 2 (D) · de onde veio a linha — ver `quadroInstrumentos.linhaQuadro`. */
  fonte?: 'calibracao' | 'manual';
}

export interface ModeloRelatorio {
  tag: string;
  /**
   * A empresa executante — e a LOGO nas duas formas em que ela existe.
   *
   * `snapshotEmpresa()` REMOVE o base64 do snapshot congelado quando existe
   * `logoRef` (§2-bis: imagem grande dentro de uma chave lida a cada geração
   * foi o que estourou a cota deste sistema). Quem resolvia a referência eram
   * os templates, pelo palco. O gerador vetorial lia só `logo` — e a logo
   * sumia de todo relatório de organização que trocou a dela depois de
   * 10/08/2026: cabeçalho amarelo na prévia, vazio no documento emitido. É o
   * mesmo defeito da foto de capa, noutra imagem.
   */
  empresa: { razao: string; endereco: string; contato: string; logo: string | null; logoRef: RefFoto | null };
  numeroRelatorio: string;
  cliente: string | null;
  /** CNPJ do CONTRATANTE. Cadastrado desde sempre, nunca impresso. */
  clienteCnpj: string | null;
  /**
   * Telefone e e-mail do cliente, numa linha — vão para a folha 5, ao lado de
   * contratante e endereço.
   *
   * A PESSOA de contato (`emps.contato`) e a ATIVIDADE principal ficam de
   * fora de propósito: a referência não tem lugar documental para elas, e
   * abrir uma seção só para encaixá-las seria inventar estrutura. Elas
   * continuam no cadastro, onde servem.
   */
  clienteContato: string | null;
  clienteEndereco: string | null;
  tipoInspecao: string | null;
  emissao: string | null;
  validade: string | null;
  execucao: string | null;
  fotoCapa: string | null;
  /**
   * A foto de capa que mora no COFRE (`{ ref }`), quando é esse o caso.
   *
   * `nr13_fotos_<TAG>` é uma LISTA de `{ id, src, ref, isCapa }`. O modelo a
   * lia como um objeto `{ capa, fotos[].base64 }` — forma que o sistema nunca
   * gravou —, e por isso a capa NUNCA saía no Modelo Novo. Desde 10/08/2026 a
   * foto nova nem tem base64: `src` vem vazio e a imagem está no bucket. Quem
   * baixa é o gerador, porque este módulo é síncrono de propósito.
   */
  fotoCapaRef: RefFoto | null;
  /**
   * Fase 12B · a FOTO REAL da placa, quando o usuário enviou uma.
   *
   * `null` = desenhar a placa RECONSTRUÍDA a partir dos dados da ficha. Entra
   * no modelo já resolvida (dataURL + proporção) porque `montarModeloRelatorio`
   * é síncrono e o arquivo vem do cofre/bucket — quem resolve é o gerador.
   */
  placaReal: { dataUrl: string; proporcao: number } | null;

  equipamento: Record<string, string | null>;
  /**
   * As três pressões da folha 3, nas QUATRO unidades.
   *
   * A referência imprime MPa · psi · kgf/cm²; o sistema sempre imprimiu bar na
   * placa (§7 do CLAUDE.md). As quatro saem da MESMA conversão do valor em
   * MPa — nenhuma coluna é rótulo trocado. E a linha da PMO existe mesmo
   * vazia: a referência a tem, e PMO ausente é informação.
   */
  pressoes: {
    rotulo: string;
    /** O valor na UNIDADE DO EQUIPAMENTO — é o que o documento imprime. */
    valor: string | null;
    mpa: string | null;
    psi: string | null;
    kgf: string | null;
    bar: string | null;
  }[];
  /**
   * A unidade do EQUIPAMENTO (`nr13_pref_unidade_<TAG>`), escolhida na criação.
   *
   * Desde 16/09/2026 o relatório inteiro imprime UMA unidade — a deste campo —
   * no lugar das tabelas de três e quatro colunas que copiavam a referência.
   * As colunas `mpa/psi/kgf/bar` continuam no modelo porque a CONFERÊNCIA campo
   * a campo (`conferencia.ts`) compara contra o canônico, e porque é delas que
   * `valor` deriva — não são rótulo trocado.
   *
   * A CATEGORIZAÇÃO é a exceção e não passa por aqui: enquadramento em kPa·m³ e
   * grupo em MPa·m³ são as unidades que DEFINEM a categoria (§4 do CLAUDE.md).
   */
  unidade: SistemaUnidade;
  /** O rótulo impresso da unidade acima — `MPa`, `kgf/cm²` ou `bar`. */
  unidadeLabel: string;
  categoria: {
    catFinal: string | null;
    grupo: string | null;
    volume: string | null;
    enquadramento: string | null;
    /** 23/11/2026 · "Equipamento não categorizado pela NR-13, pois …" (13.2.1 b/c), em vermelho. */
    naoCategorizado?: string | null;
  };
  /**
   * Bloco 1 · os parâmetros de cada componente, como a referência os imprime.
   *
   * Tudo já vinha calculado em `nr13_calc_<TAG>.componentes[]` — E, S, D, raio,
   * margem de corrosão, espessura comercial e as fórmulas. O relatório só
   * APRESENTA: nenhuma fórmula é reimplementada aqui, e o motor do memorial
   * continua sendo a única fonte de verdade do cálculo.
   */
  componentes: {
    nome: string;
    pmta: string | null;
    espReq: string | null;
    espNom: string | null;
    /** Pressão de PROJETO (MPa) — a variável P das fórmulas. Ver o mapa `valorDe`. */
    p: string | null;
    /** C e d da UG-34 (tampo/porta plana) — 24/11/2026. */
    c?: string | null;
    dAbertura?: string | null;
    material: string | null;
    e: string | null;
    s: string | null;
    raio: string | null;
    ca: string | null;
    /** A fórmula da ESPESSURA mínima, exatamente como o motor a gravou. */
    formulaT: string | null;
    /** A fórmula da PMTA daquele componente, idem. */
    formulaP: string | null;
  }[];
  memorial: string[];

  /**
   * Bloco 1 · a folha 5 da referência (DADOS TÉCNICOS / PRONTUÁRIO).
   *
   * Todos os campos saem de fonte que já existe: `nr13_emp_` (cliente),
   * `nr13_info_` (construção/descrição) e `nr13_vaso_` (material, margem de
   * corrosão, temperatura de projeto e pressão de projeto do memorial).
   */
  prontuario: {
    contratante: string | null;
    endereco: string | null;
    materialCorpo: string | null;
    tipoConstrucao: string | null;
    materialTampo1: string | null;
    materialTampo2: string | null;
    volume: string | null;
    pressaoProjeto: string | null;
    margemCorrosao: string | null;
    temperaturaProjeto: string | null;
    descricaoResumida: string | null;
  };
  /**
   * PMO / PMTA / PTH. `valor` é o que a folha imprime (unidade do equipamento);
   * `mpa/psi/kgf` seguem para a conferência campo a campo.
   */
  operacionais: { rotulo: string; valor: string | null; mpa: string | null; psi: string | null; kgf: string | null }[];
  /** A conta do enquadramento e a do grupo de risco, como a referência as mostra. */
  categorizacaoDetalhe: {
    pvKpa: string | null;
    resultadoEnquadramento: string | null;
    pvMpa: string | null;
    resultadoGrupo: string | null;
  };
  /** Quem assina — a capa da referência traz nome e CREA. */
  responsavel: { nome: string | null; registro: string | null };

  /**
   * A folha 4 da referência inteira: o que entra na conta e o que sai dela.
   *
   * Nada é recalculado — `fluidoTrabalho`, `codigoProjeto`, `pmta` e
   * `volumeGeometrico` são os MESMOS valores das outras folhas, trazidos para
   * onde a referência os imprime.
   */
  categorizacaoFolha: {
    fluidoTrabalho: string | null;
    codigoProjeto: string | null;
    pmta: string | null;
    volumeGeometrico: string | null;
    aplicaNr13: string | null;
    operadorTreinado: string | null;
  };

  /** A folha 7 da referência — dados gerais da inspeção. */
  dadosInspecao: {
    dataInicio: string | null;
    dataTermino: string | null;
    equipamento: string | null;
    serie: string | null;
    art: string | null;
    numeroRelatorio: string | null;
    ensaios: { rotulo: string; feito: boolean }[];
    resultadoVisualExterno: string | null;
    resultadoVisualInterno: string | null;
  };

  checklist: SecaoChecklistModelo[];
  /** Instrumentos e dispositivos de segurança conferidos em campo. */
  instrumentos: InstrumentoModelo[];
  comentariosDocumentacao: string | null;
  /**
   * Os quadros "Observações — checklist" das partes 1 e 2 (18/09/2026), do
   * formulário de campo (`checklist.observacoesParte1/2`). Antes nasciam
   * vazios por construção: nenhum formulário os preenchia.
   */
  observacoesChecklist: { parte1: string | null; parte2: string | null };
  fotosDocumentacao: FotoModelo[];
  fotosChecklist: FotoModelo[];

  visualExterno: ExameVisual;
  visualInterno: ExameVisual;

  ultrassom: {
    /** INFORMAÇÕES DO COMPONENTE AVALIADO — o cabeçalho da folha na referência. */
    equipamento: string | null;
    serie: string | null;
    area: string | null;
    espessuraNominal: string | null;
    material: string | null;
    data: string | null;
    observacoes: string | null;
    aparelho: string | null;
    acoplante: string | null;
    tempSup: string | null;
    estadoSup: string | null;
    cabecote: string | null;
    velSonica: string | null;
    resultado: string | null;
    /**
     * 13D · uma linha por PONTO medido, com os ângulos da própria região.
     *
     * A verdade é `nr13_med_grid_<TAG>` — a mesma chave que o editor React
     * grava. Antes o modelo lia `medEsp.pontos`/`us.medidas`, que é a
     * estrutura do CONTAINER de campo: o que o inspetor digitava na grade não
     * chegava à tabela do documento.
     */
    pontos: {
      regiao: string;
      /**
       * A região CANÔNICA (`ts` | `casco` | `ti`), ao lado do título impresso.
       *
       * O croqui (folha 7.5) precisa saber a geometria — tampo, costado, tampo
       * — e `regiao` é o título em português que a tabela imprime. Casar por
       * texto ("Tampo superior") faria o desenho depender do rótulo, que é
       * apresentação: mudar a maiúscula de uma palavra apagaria o tampo do
       * croqui sem erro nenhum.
       *
       * Opcional porque o modelo é serializado dentro de relatórios salvos:
       * documento antigo reaberto não tem o campo, e quem lê precisa aguentar
       * a ausência em vez de quebrar.
       */
      regiaoId?: Regiao;
      ponto: string;
      angulos: string[];
      medidas: string[];
      menor: string | null;
      requerida: string | null;
      /**
       * A requerida como NÚMERO técnico (21/10/2026) — a que decide "abaixo da
       * mínima". Opcional: documento serializado antes disso não a tem, e aí
       * vale o texto de `requerida`.
       */
      requeridaMm?: number | null;
    }[];
    instrumento: { padrao: string | null; serie: string | null; certificado: string | null; validade: string | null };
    /**
     * A VIDA REMANESCENTE do equipamento, calculada no card da ficha.
     *
     * `nr13_vida_<TAG>` guarda taxa de corrosão, sobremetal, vida em anos e o
     * prazo da NR-13 — e NENHUM documento do sistema a lia. É justamente a
     * conclusão que a medição de espessura existe para produzir: sem ela, a
     * folha entrega vinte e quatro números e nenhuma resposta.
     *
     * Só LEITURA: quem calcula é `calc/vidaRemanescente.ts`, pelo card da ficha.
     */
    vida: {
      taxaMmAno: string | null;
      sobremetalMm: string | null;
      vidaAnos: string | null;
      prazoNr13Anos: string | null;
      proximaInspecaoAnos: string | null;
    };
  };

  th: {
    cliente: string | null;
    docNumero: string | null;
    tag: string | null;
    equipamento: string | null;
    fluido: string | null;
    /**
     * As três pressões JÁ NA UNIDADE DO EQUIPAMENTO (`unidadeLabel`), sem rótulo
     * — o rótulo vai na coluna do nome do campo (18/09/2026). Até ali elas eram
     * o texto cru do formulário, digitado sob "(kgf/cm²)" fixo, e o documento as
     * imprimia sem unidade nenhuma.
     *
     * Projeto vem do MEMORIAL (`pressaoDeProjetoMpa`), nunca da PMTA.
     */
    pressaoProjeto: string | null;
    pressaoTrabalho: string | null;
    pressaoTeste: string | null;
    /** Casas da unidade do equipamento — o gráfico escreve os pontos com elas. */
    casas: number;
    dataTeste: string | null;
    /**
     * Campos que a referência imprime e que o FORMULÁRIO de campo ainda não
     * coleta (E2E de 05/09/2026). Entram como `null`: a linha existe no
     * documento, amarela na prévia, e o engenheiro escreve. Suprimi-los da
     * folha seria esconder do documento uma informação que o laudo pede.
     */
    duracao: string | null;
    tempFluido: string | null;
    normas: string | null;
    validadeLaudo: string | null;
    procedimento: string | null;
    parecer: string | null;
    instrumento: { padrao: string | null; serie: string | null; certificado: string | null; validade: string | null };
    resultado: string | null;
    curva: { tempo: string; pressao: string }[];
    fotos: FotoModelo[];
  };

  laudo: { apto: boolean | null };
  proximas: { interna: string | null; externa: string | null; th: string | null };
  /**
   * Quem assina — e a RUBRICA nas duas formas em que ela existe.
   *
   * `snapshotAssinantes()` faz o mesmo que `snapshotEmpresa()`: quando o
   * funcionário tem `assinaturaRef` (rubrica no cofre), a dataURL **sai** do
   * snapshot congelado. O modelo lia só `assinatura`, então o documento saía
   * **sem a assinatura do engenheiro** — medido no relatório emitido em
   * 08/09/2026, cujo snapshot traz `assinaturaRef` e nenhum `assinatura`.
   *
   * É a terceira imagem com o mesmo defeito (capa → logo → rubrica), e num
   * documento assinado por engenheiro é a pior das três. Quem baixa é o
   * gerador, pelo cofre, como nas outras duas.
   *
   * `camposExtras` são as linhas que o funcionário acrescenta ao próprio bloco
   * de assinatura (registro em conselho, certificação SNQC, validade). O motor
   * do prontuário já as imprime; o do relatório as ignorava.
   */
  assinantes: {
    /** Fase 6.2 · quem é quem — o Termo do Livro é assinado por UM dos dois. */
    papel: 'engenheiro' | 'tecnico';
    nome: string;
    funcao: string;
    registro: string;
    rubrica: string | null;
    rubricaRef: RefFoto | null;
    camposExtras: { rotulo: string; valor: string }[];
  }[];
  /**
   * Fase 5.2 · 8.4 RELATÓRIO DE IMAGENS — as fotos descritas do MESMO ensaio
   * que gera o documento avulso (`container.dados.imagens.fotos`), normalizadas
   * pela MESMA porta (`normalizarFotos`: id, ordem, descrição). Nada copiado:
   * vem das chaves de campo do container, como os outros ensaios.
   *
   * `fotos` é o registro; `desenho` é a imagem pronta (dataURL + proporção),
   * preenchida pelo gerador com `prepararFotosDescritas` — o modelo é síncrono
   * e não baixa nada. Vazio = a seção não existe.
   */
  relatorioImagens: {
    fotos: FotoDescrita[];
    desenho: { dataUrl: string; descricao: string; proporcao?: number }[];
  };
  /**
   * 07/12/2026 · seção 3.1 "Croqui do equipamento" — a MESMA prancha do
   * prontuário (perspectiva 3D de controle + dados + vistas 2D cotadas), das
   * mesmas chaves (`nr13_modelo3d_`, `nr13_croqui2d_`). Só vaso de pressão com
   * modelo do croqui salvo; senão `null` e a seção não existe.
   */
  croquiEquipamento: PranchaFonte | null;
  /**
   * 21/10/2026 · ENSAIO DE ACUMULAÇÃO — só caldeira. `null` quando o container
   * não tem o ensaio (todo vaso e autoclave): nada muda no documento deles.
   */
  acumulacao: ModeloAcumulacao | null;
  /**
   * Fase 6.2 · 12. LIVRO DE REGISTRO DE SEGURANÇA — só o que o resto do modelo
   * ainda não tinha. Empresa proprietária, equipamento, pressões, laudo, datas
   * e assinantes são os MESMOS campos das outras seções: a folha do livro não
   * pode dizer uma coisa e o parecer, outra.
   *
   * - `totalFolhas`: `nr13_livro_config_<TAG>.totalFolhas` (padrão 50 — o do
   *   `TERMO-ABERTURA.html`);
   * - `termoRascunho`: `nr13_termo_livro_<TAG>`, o texto que a folha em iframe
   *   deixava reescrever antes de salvar. Sem ele, o termo é o gerado;
   * - `assinanteTermo`: "Quem assina o Termo do Livro de Registro"
   *   (Configurações do Relatório), congelado na meta.
   */
  livro: {
    totalFolhas: number;
    descricaoEquipamento: string | null;
    termoRascunho: string | null;
    assinanteTermo: 'engenheiro' | 'tecnico';
  };
}

function txt(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/**
 * Data no formato do documento.
 *
 * Os formulários de campo usam `<input type="date">`, que grava ISO
 * (`2026-09-05`). O documento é em português e imprime 05/09/2026 em todas as
 * outras folhas — o ensaio não pode ser a exceção. Valor que não for ISO passa
 * intacto: dado digitado à mão já vem no formato certo.
 */
export function dataBr(v: unknown): string | null {
  const s = txt(v);
  if (s === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

export function textoOu(v: string | null | undefined, vazio = '—'): string {
  return v && String(v).trim() !== '' ? String(v).trim() : vazio;
}

/**
 * Um número a partir do que ESTÁ no storage — que nem sempre é número.
 *
 * `nr13_calc_<TAG>.pmta` é gravado como STRING pelo memorial de vaso
 * (`pmtaFinal.toFixed(2)`) e pelo de caldeira (`P.toFixed(2)`); só o de
 * autoclave grava número. O modelo aceitava exclusivamente `number`, então
 * PMTA e PTH saíam com travessão em vaso e caldeira — a maioria do parque.
 * Medido e provado em documento emitido (13A, 04/09/2026).
 *
 * Aceita `12.5`, `"12.50"` e `"12,50"` (o separador decimal brasileiro
 * aparece em dado digitado à mão). Recusa o resto: `"--"`, `"N/A"`, `""` e
 * qualquer texto viram `null`, e travessão continua sendo a resposta honesta
 * para dado que não existe.
 */
export function numeroDoStorage(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const limpo = v.trim().replace(',', '.');
  if (limpo === '' || !/^-?\d+(\.\d+)?$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/** Número no formato do documento (pt-BR), sem inventar casas decimais. */
export function numeroBr(v: unknown, maxDecimais = 3): string | null {
  const n = numeroDoStorage(v);
  if (n === null) return null;
  return n.toLocaleString('pt-BR', { maximumFractionDigits: maxDecimais });
}

/**
 * O fluido sem o prefixo da classe.
 *
 * `nr13_cat_<TAG>.fluidoInput` guarda a opção inteira — `"A - Fluido
 * inflamável, combustível (T ≥ 200 °C)"`. A classe tem coluna própria no
 * documento; repetir a letra dentro do nome do fluido é ruído. É o mesmo
 * tratamento que `CLASSIFICACAO-RISCO.html` e `PLACA.html` já faziam.
 */
export function fluidoSemClasse(v: unknown): string | null {
  const s = txt(v);
  return s === null ? null : txt(s.replace(/^[A-D]\s*-\s*/, ''));
}

export function converterPressao(mpa: number | null): {
  mpa: string | null;
  kgf: string | null;
  bar: string | null;
  psi: string | null;
} {
  if (mpa === null || !Number.isFinite(mpa)) return { mpa: null, kgf: null, bar: null, psi: null };
  return {
    mpa: mpa.toFixed(3),
    // 1 MPa = 10,19716 kgf/cm² = 10 bar = 145,0377 psi. A referência imprime
    // psi na folha do prontuário e kgf/cm² nas duas tabelas de pressão —
    // renomear a coluna sem converter era o erro a evitar.
    kgf: (mpa * 10.19716).toFixed(2),
    bar: (mpa * 10).toFixed(2),
    psi: (mpa * 145.0377).toFixed(1),
  };
}

type FotoBruta = { base64?: string; ref?: RefFoto; descricao?: string };

/**
 * As fotos de uma etapa, nas DUAS formas em que o sistema as guarda.
 *
 * `base64` é o legado (até 10/08/2026); `ref` é o arquivo no cofre, que é o
 * que toda inspeção nova produz. Descartar a `ref` aqui — o que esta função
 * fazia — apagava em silêncio todas as fotos de campo do documento vetorial:
 * 27 fotos e 5 folhas de registro fotográfico a menos, sem erro nenhum na
 * tela (E2E de 05/09/2026). Quem baixa o arquivo é `resolverFotos`, no
 * gerador, porque este módulo é síncrono de propósito.
 */
function fotos(lista: FotoBruta[] | undefined): FotoModelo[] {
  return (lista ?? [])
    .map((f) => ({
      dataUrl: String(f.base64 ?? ''),
      descricao: String(f.descricao ?? ''),
      ...(f.ref ? { ref: f.ref } : {}),
    }))
    .filter((f) => f.dataUrl.startsWith('data:image') || !!f.ref);
}

interface ComponenteDoMemorial {
  id?: string;
  nome?: string;
  tipo?: string;
  dados?: Record<string, unknown>;
}

/**
 * O memorial salvo, seja qual for o tipo do equipamento.
 *
 * `vasoMemorialService.chaveVaso` grava em três chaves: `nr13_vaso_<TAG>`
 * (vaso), `nr13_vaso_ac_corpo_<TAG>` (corpo do autoclave) e
 * `nr13_vaso_cald_<TAG>` (caldeira). O modelo lia só a primeira — a folha de
 * dados técnicos de autoclave e de caldeira saía inteira em branco, com o
 * memorial calculado e salvo.
 */
function memorialDoEquipamento(tag: string): { P?: number | string; D?: number | string; componentes?: ComponenteDoMemorial[] } {
  for (const chave of [`nr13_vaso_${tag}`, `nr13_vaso_ac_corpo_${tag}`, `nr13_vaso_cald_${tag}`]) {
    const v = ler<{ P?: number | string; D?: number | string; componentes?: ComponenteDoMemorial[] }>(chave);
    if (v && Array.isArray(v.componentes) && v.componentes.length > 0) return v;
  }
  return {};
}

/**
 * A foto de CAPA do equipamento, na forma em que a ficha realmente a guarda.
 *
 * `nr13_fotos_<TAG>` é uma **lista** de `{ id, src, ref, isCapa }`
 * (`FotoEquipamento[]`, gravada por `FotoIdentificacao.tsx`). O modelo lia um
 * objeto `{ capa, fotos[].base64 }` — nome de campo que nenhuma parte do
 * sistema escreve —, então `fotoCapa` era `null` em 100% dos relatórios do
 * Modelo Novo, mesmo com a foto visível na ficha.
 *
 * `src` é o base64 LEGADO (até 10/08/2026); `ref` é o arquivo no cofre, que é o
 * que toda foto nova produz. As duas formas voltam daqui: a segunda o gerador
 * resolve antes de desenhar.
 */
export function fotoDeCapa(tag: string): { dataUrl: string | null; ref: RefFoto | null } {
  const lista = ler<{ src?: string; ref?: RefFoto; isCapa?: boolean }[]>(`nr13_fotos_${tag}`);
  if (!Array.isArray(lista) || lista.length === 0) return { dataUrl: null, ref: null };
  const util = (f: { src?: string; ref?: RefFoto }) => !!f?.ref?.path || !!txt(f?.src);
  // A marcada como capa é a escolha do usuário; sem marcação, a ficha mostra a
  // primeira — e o documento não pode discordar da tela.
  const escolhida = lista.find((f) => f?.isCapa && util(f)) ?? lista.find(util) ?? null;
  if (!escolhida) return { dataUrl: null, ref: null };
  const src = txt(escolhida.src);
  return {
    dataUrl: src && src.startsWith('data:image') ? src : null,
    ref: escolhida.ref?.path ? escolhida.ref : null,
  };
}

/**
 * O bloco "INSTRUMENTO DE MEDIÇÃO UTILIZADO" de uma folha de ensaio.
 *
 * A fonte é o cadastro de Certificados (`nr13_rastreab_`), escolhido por
 * `tipoInstrumento` — exatamente como as folhas HTML sempre fizeram. O modelo
 * lia `ultrassom.instrumento` / `th.instrumento` do CONTAINER de inspeção, e
 * nenhum formulário de campo grava esses campos: o bloco saía com quatro
 * travessões num documento que afirma rastreabilidade metrológica.
 *
 * O que o inspetor tiver digitado na folha vence — por isso o valor do
 * container entra primeiro, quando existe.
 */
function instrumentoDoEnsaio(
  tipo: TipoInstrumento,
  tag: string,
  doContainer: Record<string, unknown> | undefined,
  nomeLegado?: RegExp,
): { padrao: string | null; serie: string | null; certificado: string | null; validade: string | null } {
  let r: Rastreabilidade | null = null;
  try {
    r = padraoDoEnsaio(tipo, tag, nomeLegado);
  } catch {
    // Cadastro corrompido não derruba o documento: o bloco sai vazio, como antes.
    r = null;
  }
  const c = (doContainer ?? {}) as Record<string, unknown>;
  return {
    padrao: txt(c.padrao) ?? txt(r?.nome) ?? txt(r?.aparelho),
    serie: txt(c.serie) ?? txt(r?.numeroSerie),
    certificado: txt(c.certificado) ?? txt(r?.certificadoPadrao),
    validade: dataBr(c.validade) ?? dataBr(r?.validade),
  };
}

/**
 * A espessura mínima requerida de cada REGIÃO da grade, vinda do memorial.
 *
 * `nr13_calc_.componentes[].tReqMm` é o número que o motor calculou e que a
 * ficha mostra em "ESP. MÍN. CASCO" / "ESP. MÍN. TAMPO". Aqui ele só é
 * distribuído pelas três regiões da grade de ultrassom — nada é recalculado.
 *
 * O casamento é pelo NOME do componente, que é o que o memorial grava
 * (`Casco Cilíndrico`, `Tampo Superior`, `Tampo Inferior`/`Tampo Esquerdo`…).
 * Com um tampo só, ele vale para as duas pontas; sem componente de tampo
 * nenhum, a região fica sem requerida — e vazio continua sendo vazio.
 */
export function requeridaDoMemorial(
  componentes: Record<string, unknown>[] | undefined,
): Record<Regiao, string | null> {
  const c = componentesPorRegiao(componentes);
  const valor = (x: Record<string, unknown> | undefined) => (x ? numeroBr(x.tReqMm) : null);
  return { ts: valor(c.ts), casco: valor(c.casco), ti: valor(c.ti) };
}

/**
 * A MESMA requerida, como NÚMERO — o valor técnico que o motor calculou, sem
 * passar pelo texto formatado (21/10/2026).
 *
 * É este que decide se uma leitura está abaixo da mínima. Comparar com o texto
 * exibido (`numeroBr` corta casas) poderia aprovar no papel uma leitura que o
 * cálculo reprova por milésimos.
 */
export function requeridaMmDoMemorial(
  componentes: Record<string, unknown>[] | undefined,
): Record<Regiao, number | null> {
  const c = componentesPorRegiao(componentes);
  const valor = (x: Record<string, unknown> | undefined) => (x ? numeroDoStorage(x.tReqMm) : null);
  return { ts: valor(c.ts), casco: valor(c.casco), ti: valor(c.ti) };
}

/** Qual componente do memorial vale para cada região da grade. */
function componentesPorRegiao(
  componentes: Record<string, unknown>[] | undefined,
): Record<Regiao, Record<string, unknown> | undefined> {
  const lista = componentes ?? [];
  const nome = (c: Record<string, unknown> | undefined) => String(c?.nome ?? '');
  const dos = (re: RegExp) => lista.filter((c) => re.test(nome(c)));
  // 11/12/2026 · a autoclave chama as extremidades de FUNDO ("Fundo Torisférico/
  // Plano/Cônico") e PORTA ("Porta Plana Reforçada"). Procurando só "tampo", a
  // vertical punha a requerida do TAMPO PLANO (8,75 mm) no fundo torisférico
  // (0,51 mm) — leitura sã saía em vermelho — e a de bancada ficava sem nenhuma.
  // O FUNDO é a ponta inferior; tampo/porta/tampa, a superior.
  const tampos = dos(RE_EXTREMIDADE).filter((c) => !RE_CASCO.test(nome(c)));
  const ehFundo = (c: Record<string, unknown>) => /fundo/i.test(nome(c));
  return {
    ts:
      tampos.find((c) => /superior|direit/i.test(nome(c))) ??
      tampos.find((c) => !ehFundo(c) && !/inferior|esquerd/i.test(nome(c))) ??
      tampos[0],
    casco: dos(RE_CASCO)[0],
    ti:
      tampos.find((c) => /inferior|esquerd/i.test(nome(c))) ??
      tampos.find(ehFundo) ??
      tampos[tampos.length - 1],
  };
}

/**
 * Uma entrada da tabela de identificação que só existe quando tem valor.
 *
 * `equipamento` é percorrido inteiro pela folha 3 E por `oQueFalta`: uma chave
 * presente e vazia vira travessão no papel e pendência na lista. Para campos
 * que nem todo equipamento tem — subtipo de vaso, adenda de um código antigo —
 * isso seria acusar o usuário de não preencher o que não existe.
 */
function opcional(rotulo: string, valor: string | null): Record<string, string> {
  return valor ? { [rotulo]: valor } : {};
}

/**
 * O subtipo do equipamento, de onde ele realmente está.
 *
 * Caldeira e autoclave gravam `InfoEquipamento.subtipo` na criação
 * (`flamotubular`, `cilindrica`…). **Vaso não**: `ModalCriarEquipamento`
 * devolve `''` para ele, e a orientação do vaso é escolhida no MEMORIAL
 * (`VasoSalvo.orientacao`: vertical / horizontal). Ler só a ficha deixaria o
 * campo vazio justamente no tipo mais comum.
 */
function subtipoDoEquipamento(subtipo: unknown, orientacao: unknown): string | null {
  return rotuloSubtipo(txt(subtipo)) ?? rotuloSubtipo(txt(orientacao));
}

/**
 * A rubrica de um assinante, nas duas formas, mais os campos extras dele.
 *
 * `snapshotAssinantes()` congela `assinaturaRef` OU `assinatura`, nunca as
 * duas: com referência, a dataURL sai do snapshot (§2-bis). Ler só a dataURL
 * deixava o documento sem assinatura nenhuma.
 */
function rubricaDe(
  a: { assinatura?: string; assinaturaRef?: RefFoto; camposExtras?: { rotulo?: string; valor?: string }[] } | null | undefined,
): { rubrica: string | null; rubricaRef: RefFoto | null; camposExtras: { rotulo: string; valor: string }[] } {
  return {
    rubrica: txt(a?.assinatura),
    rubricaRef: a?.assinaturaRef?.path ? a.assinaturaRef : null,
    // Os DOIS lados são obrigatórios, e é a mesma regra do motor do prontuário
    // (`pront-assinatura.js`: `if (!ex.rotulo || !ex.valor) continue`). Um par
    // pela metade vira "Certificação:" pendurado no laudo — cadastro
    // incompleto não é informação.
    camposExtras: (a?.camposExtras ?? [])
      .map((c) => ({ rotulo: textoOu(txt(c?.rotulo), ''), valor: textoOu(txt(c?.valor), '') }))
      .filter((c) => c.rotulo !== '' && c.valor !== ''),
  };
}

/** Itens do checklist com resposta — os sem resposta ficam de fora da folha. */
function secoesChecklist(
  respostas: Record<string, string>,
  observacoes: Record<string, string>,
): SecaoChecklistModelo[] {
  // TODOS os itens do catálogo entram, respondidos ou não. Filtrar os sem
  // resposta — o que esta função fazia — renumerava a folha e tornava
  // indistinguíveis "item não verificado" e "item que não existe" num
  // documento assinado. A referência imprime a lista inteira, com a marcação
  // em branco onde não houve resposta.
  return SECOES_CHECKLIST.map((s) => ({
    titulo: s.titulo,
    itens: s.perguntas.map((p) => ({
      titulo: p.texto,
      resposta: textoOu(rotuloResposta(respostas?.[p.id]), ''),
      observacao: txt(observacoes?.[p.id]),
      opcoes: p.opcoes,
    })),
  }));
}

function exameVisual(bloco: Record<string, unknown> | undefined, catalogo: string[]): ExameVisual {
  const b = (bloco ?? {}) as {
    itens?: Record<string, string>;
    itemObs?: Record<string, string>;
    observacoes?: string;
    conclusao?: string;
    resultado?: string;
    serie?: string;
    fotos?: FotoBruta[];
  };
  // O formulário grava `{ "1": "sim" }`: a CHAVE é a posição no catálogo, não
  // o texto. Usar a chave como título — o que este mapa fazia — imprimia
  // "1 · 1 · SIM" na coluna VERIFICAÇÃO do documento assinado.
  return {
    tag: null,
    serie: txt(b.serie),
    itens: catalogo.map((pergunta, i) => ({
      titulo: pergunta,
      resposta: textoOu(rotuloResposta(b.itens?.[String(i + 1)]), ''),
      observacao: txt(b.itemObs?.[String(i + 1)]),
      opcoes: ['sim', 'nao', 'na'],
    })),
    observacoes: txt(b.observacoes),
    conclusao: txt(b.conclusao),
    resultado: rotuloResultado(b.resultado),
    fotos: fotos(b.fotos),
  };
}

/**
 * Fase 5.1 · as três fontes "do relatório em montagem", entregues DIRETAMENTE.
 *
 * Sem este parâmetro o modelo lê `nr13_relatorio_meta_atual`,
 * `nr13_inspecao_atual` e `nr13_injecao_atual` — as chaves VIVAS que a tela de
 * Relatórios grava antes de gerar. O documento AVULSO de um ensaio não é esse
 * relatório: antes ele sobrescrevia as três chaves para o modelo ler o que ele
 * queria, e com isso apagava a meta e os dados de campo de um relatório sendo
 * montado noutra aba (e o sync levava a sobrescrita para os outros aparelhos).
 * Com as fontes na mão, gerar um avulso é LEITURA pura.
 */
export interface FontesDoModelo {
  meta: RelatorioMeta | null;
  /** Dados de campo do container (`container.dados`) — o que iria nas duas chaves. */
  inspecao: Record<string, unknown>;
  injecao: Record<string, unknown>;
}

export function montarModeloRelatorio(tag: string, fontes?: FontesDoModelo): ModeloRelatorio {
  const meta = fontes ? fontes.meta : ler<RelatorioMeta>('nr13_relatorio_meta_atual');
  const info = ler<Record<string, unknown>>(`nr13_info_${tag}`) ?? {};
  const cat = ler<Record<string, unknown>>(`nr13_cat_${tag}`) ?? {};
  const calc = ler<{ pmta?: number; pth?: number; componentes?: Record<string, unknown>[] }>(`nr13_calc_${tag}`) ?? {};
  const laudo = ler<{ apto?: boolean | null }>(`nr13_laudo_${tag}`);
  const emps = ler<Record<string, unknown>>(`nr13_emp_${tag}`) ?? {};
  const capa = fotoDeCapa(tag);
  const medEsp = ler<Record<string, unknown>>(`nr13_med_esp_${tag}`) ?? {};
  const vida = ler<Record<string, unknown>>(`nr13_vida_${tag}`) ?? {};

  // Os dados de campo vivem em DUAS chaves, e a duplicação é obrigatória (§2):
  // checklist grava em `inspecao`, os ensaios em `injecao`.
  const insp = fontes ? fontes.inspecao : (ler<Record<string, unknown>>('nr13_inspecao_atual') ?? {});
  const inj = fontes ? fontes.injecao : (ler<Record<string, unknown>>('nr13_injecao_atual') ?? {});

  const emp = (meta?.empresa ?? ler<Record<string, unknown>>('nr13_minha_empresa') ?? {}) as Record<string, unknown>;
  const chk = (insp.checklist ?? {}) as {
    respostas?: Record<string, string>;
    observacoes?: Record<string, string>;
    instrumentos?: Record<string, boolean>;
    instrumentosRef?: Record<string, RefInstrumentoChecklist>;
    dataInspecao?: string;
    fotos?: FotoBruta[];
    fotosDocumentacao?: FotoBruta[];
    comentariosDocumentacao?: string;
    observacoesParte1?: string;
    observacoesParte2?: string;
  };
  const us = (inj.ultrassom ?? {}) as Record<string, unknown>;
  const th = (inj.th ?? {}) as Record<string, unknown>;
  // Quais ensaios ESTA inspeção teve — a mesma leitura que a folha 7 marca com
  // X e que a lista de "ensaios realizados" já usava.
  const respostasDe = (b: unknown) => Object.values(((b ?? {}) as { itens?: Record<string, string> }).itens ?? {});
  const temExameExterno = respostasDe(inj.visual_externo).some((v) => txt(v) !== null);
  const temExameInterno = respostasDe(inj.visual_interno).some((v) => txt(v) !== null);
  const temUltrassom = Array.isArray((us as { pontos?: unknown[] }).pontos)
    ? ((us as { pontos?: unknown[] }).pontos ?? []).length > 0
    : false;

  // O storage guarda PMTA/PTH como string em vaso e caldeira e como número em
  // autoclave. `numeroDoStorage` aceita as duas formas e recusa texto — a
  // fórmula e o cálculo não são tocados, só a leitura.
  //
  // ── A ADOTADA VENCE A CALCULADA ──────────────────────────────────────────
  // `nr13_info_.pmtaAdotadaMpa` / `.pthAdotadaMpa` são as pressões da
  // DOCUMENTAÇÃO do equipamento (placa do fabricante, prontuário original),
  // digitadas no card "Pressões da Documentação" e sempre em MPa. `PLACA.html`
  // (l. 555) e `PRONTUARIO.html` (l. 711) preferem essas desde sempre; o
  // vetorial lia só o memorial, então equipamento SEM memorial saía com PMTA e
  // PTH em branco no documento inteiro — inclusive na placa reconstruída.
  //
  // O que NÃO se faz aqui: derivar PTH de PMTA. Vaso usa 1,3 e caldeira 1,5
  // (§3), e o fator é do motor do memorial. Multiplicar aqui criaria uma
  // segunda verdade, errada para caldeira, dentro de um documento assinado.
  // A unidade do EQUIPAMENTO, escolhida na criação. Ausente = SI, que é o
  // recuo que o sistema já usava em `carregarUnidade` e `montarResumo` — e a base
  // do cálculo (MPa). Ver `unidadeValida`.
  const unidade = unidadeValida(ler<string>(`nr13_pref_unidade_${tag}`));
  const naUnidade = (mpa: number | null) => valorNaUnidade(mpa, unidade);

  const pmtaMpaCanon = numeroDoStorage(info.pmtaAdotadaMpa) ?? numeroDoStorage(calc.pmta);
  const pthMpaCanon = numeroDoStorage(info.pthAdotadaMpa) ?? numeroDoStorage(calc.pth);
  const pmoMpaCanon = numeroDoStorage(info.pmoAdotadaMpa);

  const pmta = { ...converterPressao(pmtaMpaCanon), valor: naUnidade(pmtaMpaCanon) };
  const pth = { ...converterPressao(pthMpaCanon), valor: naUnidade(pthMpaCanon) };
  // PMO é DECLARADA na ficha (pressão máxima de OPERAÇÃO), não calculada: o
  // memorial calcula PMTA e PTH. Sem valor declarado, a linha sai vazia — e
  // vazia é a resposta honesta, não a PMTA repetida.
  const pmo = { ...converterPressao(pmoMpaCanon), valor: naUnidade(pmoMpaCanon) };

  // O memorial do vaso guarda os dados construtivos por componente. Ler daqui
  // é ler a MESMA verdade que gerou o cálculo — nada é recalculado.
  //
  // A chave depende do TIPO do equipamento: vaso grava em `nr13_vaso_<TAG>`,
  // autoclave em `nr13_vaso_ac_corpo_<TAG>` e caldeira em `nr13_vaso_cald_`
  // (ver `chaveVaso` em `vasoMemorialService`). Ler só a primeira deixava a
  // folha de dados técnicos INTEIRA em branco para autoclave e caldeira.
  const vaso = memorialDoEquipamento(tag);
  const compsVaso = vaso.componentes ?? [];
  //
  // ── COMO SE ACHA O CASCO ─────────────────────────────────────────────────
  // `TipoComponenteVaso` é `cilindrico | esferico | eliptico | toroesferico |
  // plano | planoAparafusado | cone` — nunca "casco" nem "tampo". Procurar por
  // esses nomes (o que este trecho fazia) não achava nada, e MATERIAL DO CORPO,
  // MARGEM DE CORROSÃO, TEMPERATURA DE PROJETO e os dois MATERIAIS DE TAMPO
  // saíam em branco em todo relatório.
  //
  // O `id` é o identificador estável do memorial (`casco`, `tampo1`, `tampo2`,
  // criados por `MemorialVaso.novoComponentes`); o tipo e o nome são os recuos
  // para memorial montado à mão ou importado.
  const ehCasco = (c: { id?: string; nome?: string; tipo?: string }) =>
    String(c.id ?? '') === 'casco' ||
    /casco|costado|corpo|cilindr/i.test(String(c.nome ?? '')) ||
    String(c.tipo ?? '') === 'cilindrico';
  const ehTampo = (c: { id?: string; nome?: string }) =>
    /^tampo/i.test(String(c.id ?? '')) || /tampo|espelho/i.test(String(c.nome ?? ''));
  const casco = compsVaso.find(ehCasco) ?? null;
  const edicaoAdenda = txt(
    [info.edicao ? `Ed. ${txt(info.edicao)}` : null, info.adenda ? `Adenda ${txt(info.adenda)}` : null]
      .filter(Boolean)
      .join(" · "),
  );
  const subtipoOuOrientacao = subtipoDoEquipamento(info.subtipo, (vaso as { orientacao?: unknown }).orientacao);
  const tampos = compsVaso.filter(ehTampo);
  const dadoDe = (c: { dados?: Record<string, unknown> } | null, campo: string) =>
    c ? txt((c.dados ?? {})[campo]) : null;
  // 24/11/2026 · autoclave vertical/retangular/de bancada não têm memorial de
  // VASO: material e corrosão vêm das linhas do memorial (`nr13_calc_.componentes`)
  // e a temperatura dos dados do memorial da autoclave. Sem isto a folha 5 saía
  // com MATERIAL, CORROSÃO e TEMPERATURA em branco (achado no E2E de produção).
  const compsCalc = ((calc.componentes ?? []) as Record<string, unknown>[]).map((c) => ({
    nome: String(c.nome ?? ''),
    material: txt(c.material),
    ca: txt(c.ca),
  }));
  const compCorpo = compsCalc.find((c) => /casco|costado|corpo|cilindr/i.test(c.nome)) ?? null;
  const compTampos = compsCalc.filter((c) => /tampo|fundo|porta|espelho/i.test(c.nome));
  const temperaturaAutoclave = String(info.tipo ?? '').startsWith('autoclave')
    ? txt(ler<{ temperatura?: unknown }>(`nr13_autoclave_dados_${txt(info.subtipo) ?? 'cilindrica'}_${tag}`)?.temperatura)
    : null;

  // ── TESTE HIDROSTÁTICO NA UNIDADE DO EQUIPAMENTO (18/09/2026) ───────────────
  //
  // O registro do TH guarda o que o técnico digitou, NA unidade em que digitou
  // (`th.unidade`; ausente = kgf/cm², o rótulo fixo de antes). Nada é regravado:
  // a conversão acontece aqui, na apresentação, pelos helpers oficiais.
  // Texto sem número nenhum passa como veio — apagar o que o inspetor escreveu é
  // pior do que imprimi-lo.
  const unidadeTh = unidadeDoRegistroTh(inj.th ?? null, unidade);
  const thNaUnidade = (v: unknown): string | null =>
    valorDigitadoNaUnidade(v, unidadeTh, unidade) ?? txt(v);
  // PRESSÃO DE PROJETO: o memorial é a fonte. Sem memorial, vale o digitado —
  // EXCETO o número que o prefill antigo punha ali, que era a PMTA convertida
  // para kgf/cm² (`mpaParaKgf`, até 18/09/2026). Registro antigo com exatamente
  // esse número não tem pressão de projeto: tem a PMTA com o nome errado.
  const pmtaPrefillLegado = [numeroDoStorage(info.pmtaAdotadaMpa), numeroDoStorage(calc.pmta)]
    .filter((v): v is number => v !== null && v > 0)
    .map((v) => valorNaUnidade(v, 'TECNICO'));
  const projetoDigitado = txt(th.pressaoProj);
  const projetoEhPmtaLegada =
    !(th as { unidade?: unknown }).unidade && projetoDigitado !== null && pmtaPrefillLegado.includes(projetoDigitado);
  const thPressaoProjeto =
    naUnidade(pressaoDeProjetoMpa(tag)) ?? (projetoEhPmtaLegada ? null : thNaUnidade(projetoDigitado));

  return {
    tag,
    empresa: {
      razao: textoOu(txt(emp.razaoSocial ?? emp.razao ?? emp.nome), ''),
      endereco: [emp.endereco, emp.cidade, emp.cnpj ? `CNPJ: ${emp.cnpj}` : '']
        .filter((p) => p && String(p).trim() !== '')
        .join(' • '),
      contato: [emp.telefone, emp.site, emp.email]
        .filter((p) => p && String(p).trim() !== '')
        .join(' – '),
      logo: txt(emp.logo ?? emp.logoUrl),
      logoRef: (emp.logoRef as RefFoto | undefined)?.path ? (emp.logoRef as RefFoto) : null,
    },
    numeroRelatorio: textoOu(txt(numeroDoRelatorio(meta)), ''),
    cliente: txt(emps.razaoSocial ?? emps.nomeFantasia),
    clienteCnpj: txt(emps.cnpj),
    clienteContato: [emps.telefone, emps.email].map(txt).filter(Boolean).join(" · ") || null,
    clienteEndereco: txt([emps.endereco, emps.bairro, emps.cidade ?? emps.localidade, emps.estado, emps.cep ? `CEP ${emps.cep}` : null].filter(Boolean).join(", ")),
    tipoInspecao: txt(meta?.tipoInspecao),
    emissao: txt(meta?.emissao),
    validade: txt(meta?.validade),
    execucao: txt(meta?.execucaoInspecao),
    fotoCapa: capa.dataUrl,
    fotoCapaRef: capa.ref,
    placaReal: null,

    equipamento: {
      'IDENTIFICAÇÃO / T.A.G.': tag,
      'TIPO DE EQUIPAMENTO': rotuloTipoEquipamento(txt(info.tipo) ?? txt(info.descricao)),
      ...opcional('SUBTIPO / ORIENTAÇÃO', subtipoOuOrientacao),
      FABRICANTE: txt(info.fabricante),
      'NÚMERO DE SÉRIE': txt(info.numeroSerie),
      'ANO DE FABRICAÇÃO': txt(info.ano),
      'CÓDIGO DE PROJETO': txt(info.codigoProjeto),
      ...opcional('EDIÇÃO / ADENDA', edicaoAdenda),
      // Os três campos abaixo saíam SEMPRE com travessão: o modelo lia
      // `cat.fluido`, `cat.classeFluido` e `cat.volume`, e `CategoriaSalva`
      // não tem nenhum dos três — os nomes reais são `fluidoInput`, `classe`
      // e `volInput` (13A, provado em documento emitido).
      'FLUIDO DE OPERAÇÃO': fluidoSemClasse(cat.fluidoInput) ?? fluidoSemClasse(info.fluido),
      'CLASSE DO FLUIDO': rotuloClasseFluido(txt(cat.classe)),
      'VOLUME (m³)': numeroBr(info.volume) ?? numeroBr(cat.volInput),
      'GRUPO DE RISCO': txt(cat.grupo),
      // Não categorizado (13.2.1 b/c) sai escrito, não "N/A (Não Enquadra)".
      'CATEGORIA DO VASO': motivoVasoNaoCategorizado(cat as unknown as CategoriaSalva) ? ROTULO_NAO_CATEGORIZADO : txt(cat.catFinal),
      'LOCAL DA INSTALAÇÃO': txt(info.localizacao),
    },
    unidade,
    unidadeLabel: rotuloPressao(unidade),
    pressoes: [
      { rotulo: 'PMO — Pressão Máxima de Operação', ...pmo },
      { rotulo: 'PMTA — Pressão Máxima de Trabalho Admissível', ...pmta },
      { rotulo: 'PTH — Pressão de Teste Hidrostático', ...pth },
    ],
    categoria: {
      catFinal: motivoVasoNaoCategorizado(cat as unknown as CategoriaSalva) ? ROTULO_NAO_CATEGORIZADO : txt(cat.catFinal),
      naoCategorizado: motivoVasoNaoCategorizado(cat as unknown as CategoriaSalva),
      grupo: txt(cat.grupo),
      volume: numeroBr(info.volume) ?? numeroBr(cat.volInput),
      // O ENQUADRAMENTO é lido, não recalculado: a base é kPa × m³ > 8 (§4) e
      // quem decide é `calc/categoria.ts`, que grava `isEnquadrado`. O modelo
      // procurava `enquadramento`/`enquadra` — nomes que não existem.
      enquadramento: rotuloEnquadramento(cat.isEnquadrado),
    },
    componentes: (calc.componentes ?? []).map((c) => ({
      nome: textoOu(txt(c.nome), 'Componente'),
      pmta: txt(c.pmtaMpa),
      espReq: txt(c.tReqMm),
      espNom: txt(c.tNom),
      // A PRESSÃO DE PROJETO do componente (10/09/2026).
      //
      // Ela é a variável P das duas fórmulas que a folha imprime logo acima da
      // legenda — `t = P·D / (2·S·E − 0,2·P)`. Sem ela, a legenda de símbolos
      // saía com "—" no P em TODO componente: o documento mostrava a equação e
      // omitia o valor da sua principal variável, num relatório assinado.
      //
      // A fonte sempre existiu: é o `P` de `nr13_vaso_<TAG>` — exatamente o
      // número que o motor do memorial usou para calcular `tReqMm`. Nada é
      // recalculado aqui; o componente só passou a carregar o que já estava
      // gravado ao lado dele.
      // 24/11/2026 · sem memorial de vaso (autoclave vertical/retangular/bancada,
      // caldeira), P vem da MESMA fonte do prontuário e do TH.
      p: numeroDoStorage(vaso.P) !== null ? String(numeroDoStorage(vaso.P)) : txt(pressaoDeProjetoMpa(tag)),
      c: txt(c.C),
      dAbertura: txt(c.d),
      material: txt(c.material),
      e: txt(c.E),
      s: txt(c.S),
      raio: txt(c.raio),
      ca: txt(c.ca),
      // As fórmulas vêm do MOTOR do memorial (as tabelas `FORMULAS_*` de
      // `vasoMemorialService` / `autoclaveMemorialService` / caldeira), nunca do
      // gerador: o documento imprime a equação que realmente calculou aquele
      // componente, e não uma que se pareça com ela.
      formulaT: txt(c.formulaT),
      formulaP: txt(c.formulaP),
    })),

    prontuario: {
      contratante: txt(emps.razaoSocial ?? emps.nomeFantasia),
      endereco: txt([emps.endereco, emps.bairro, emps.cidade, emps.estado].filter(Boolean).join(", ")),
      materialCorpo: dadoDe(casco, "mat") ?? compCorpo?.material ?? txt(info.materialCorpo),
      tipoConstrucao: txt(info.tipoConstrucao),
      materialTampo1: dadoDe(tampos[0] ?? null, "mat") ?? compTampos[0]?.material ?? null,
      materialTampo2: dadoDe(tampos[1] ?? null, "mat") ?? compTampos[1]?.material ?? null,
      volume: numeroBr(info.volume) ?? numeroBr(cat.volInput),
      // A pressão de PROJETO é a que o memorial usou (`nr13_vaso_.P`, em MPa).
      // A pressão de PROJETO na unidade do equipamento (16/09/2026). Era fixa
      // em MPa; o valor guardado (`nr13_vaso_.P`) continua canônico em MPa e é
      // ele que as fórmulas usam — só a APRESENTAÇÃO converte.
      //
      // 18/09/2026 · a fonte passou a ser `pressaoDeProjetoMpa`, a MESMA do
      // teste hidrostático: ela conhece as chaves de caldeira e de autoclave
      // (`nr13_vaso_cald_.P`, `nr13_autoclave_dados_<subtipo>_.pressao`), que a
      // leitura de `nr13_vaso_.P` sozinha deixava em branco.
      pressaoProjeto: (() => {
        const v = naUnidade(pressaoDeProjetoMpa(tag));
        return v === null ? null : `${v} ${rotuloPressao(unidade)}`;
      })(),
      margemCorrosao: dadoDe(casco, "ca") ?? compCorpo?.ca ?? null,
      temperaturaProjeto: dadoDe(casco, "temp") ?? temperaturaAutoclave,
      descricaoResumida: txt(info.descricaoResumida) ?? txt(info.descricao),
    },
    operacionais: [
      { rotulo: "PMO", valor: pmo.valor, mpa: pmo.mpa, psi: pmo.psi, kgf: pmo.kgf },
      { rotulo: "PMTA", valor: pmta.valor, mpa: pmta.mpa, psi: pmta.psi, kgf: pmta.kgf },
      { rotulo: "PTH", valor: pth.valor, mpa: pth.mpa, psi: pth.psi, kgf: pth.kgf },
    ],
    categorizacaoDetalhe: {
      // `PV_enq` e `PV_cat` são gravados por `calcularESalvarCategoria`; ler
      // daqui é ler a conta que a calculadora já fez (§4 do CLAUDE.md: o
      // enquadramento é kPa × m³, o grupo é MPa × m³).
      pvKpa: numeroBr(cat.PV_enq),
      resultadoEnquadramento: rotuloEnquadramento(cat.isEnquadrado),
      pvMpa: numeroBr(cat.PV_cat),
      resultadoGrupo: txt(cat.grupo) ? `Grupo de risco ${txt(cat.grupo)}` : null,
    },
    responsavel: {
      nome: txt(meta?.assinantes?.engenheiro?.nome ?? meta?.phNome),
      registro: txt(meta?.assinantes?.engenheiro?.crea ?? meta?.phCrea),
    },
    // O MESMO extrator que a paginação do template usa — sem reimplementar
    // fórmula nenhuma.
    memorial: linhasMemorial(tag),

    categorizacaoFolha: {
      fluidoTrabalho: fluidoSemClasse(cat.fluidoInput) ?? fluidoSemClasse(info.fluido),
      codigoProjeto: txt(info.codigoProjeto),
      // FIXO EM kgf/cm², e não na unidade do equipamento.
      //
      // A folha de CATEGORIZAÇÃO é exceção INTEIRA à unidade por equipamento
      // (decisão do dono, 16/09/2026). Em 16/09 este campo chegou a converter,
      // sob o argumento de que é exibição e não entra na conta da categoria —
      // argumento correto sobre a fórmula e errado sobre o limite pedido: a
      // regra é a SEÇÃO, não só as fórmulas dentro dela.
      //
      // Vale a pena dizer por que o limite é a seção. Esta folha é lida como um
      // conjunto: PMTA, produto em kPa·m³, produto em MPa·m³ e a matriz classe ×
      // grupo, um embaixo do outro. Com a PMTA em bar e os produtos em kPa e
      // MPa, quem confere a categoria teria de converter de cabeça para
      // verificar a conta que está impressa ao lado.
      pmta: pmta.kgf ? `${pmta.kgf} kgf/cm²` : null,
      volumeGeometrico: numeroBr(info.volume) ?? numeroBr(cat.volInput),
      aplicaNr13: rotuloEnquadramento(cat.isEnquadrado),
      // A NR-13 exige operador treinado para as categorias I e II (Anexo I-B).
      // É LEITURA da categoria já decidida, não uma segunda regra de risco.
      operadorTreinado: txt(cat.catFinal)
        ? ['I', 'II'].includes(String(cat.catFinal).trim().toUpperCase())
          ? 'SIM'
          : 'NÃO'
        : null,
    },
    dadosInspecao: {
      // `<input type="date">` do checklist grava ISO (`2026-09-07`); o resto do
      // documento é pt-BR. `dataBr` deixa passar intacto o que já vem
      // formatado, então a data digitada no modal continua igual.
      dataInicio: dataBr(meta?.execucaoInspecao) ?? dataBr(chk.dataInspecao),
      dataTermino: dataBr(meta?.execucaoInspecao),
      equipamento: tag,
      serie: txt(info.numeroSerie),
      // 09/09/2026 · a A.R.T. passou a ter campo próprio nas Configurações do
      // Relatório: `meta.art`. Antes ela nascia vazia e era preenchida
      // clicando na folha, em dois lugares independentes — capa e exames — que
      // podiam divergir no mesmo documento. Agora os dois leem daqui.
      art: txt(meta?.art),
      numeroRelatorio: txt(numeroDoRelatorio(meta)),
      ensaios: [
        { rotulo: 'EXAME EXTERNO', feito: temExameExterno },
        { rotulo: 'EXAME INTERNO', feito: temExameInterno },
        { rotulo: 'TESTE HIDROSTÁTICO', feito: !!txt(th.pressaoTeste) },
        { rotulo: 'ULTRASSOM (MEDIÇÃO DE ESPESSURA)', feito: temUltrassom },
        { rotulo: 'LÍQUIDO PENETRANTE', feito: false },
        { rotulo: 'PARTÍCULA MAGNÉTICA', feito: false },
        // 21/10/2026 · só CALDEIRA ganha a linha: em vaso e autoclave a grade
        // continua com as mesmas seis, e o documento não muda.
        ...(info.tipo === 'caldeira'
          ? [{ rotulo: 'ENSAIO DE ACUMULAÇÃO', feito: !!inj.acumulacao && acumulacaoPreenchida(inj.acumulacao as Partial<DadosAcumulacao>) }]
          : []),
      ],
      resultadoVisualExterno: rotuloResultado((inj.visual_externo as Record<string, unknown>)?.resultado as string),
      resultadoVisualInterno: rotuloResultado((inj.visual_interno as Record<string, unknown>)?.resultado as string),
    },

    checklist: secoesChecklist(chk.respostas ?? {}, chk.observacoes ?? {}),
    // Fase 2 (D) · o quadro 7.1.1 lê o SNAPSHOT que a inspeção guardou da
    // calibração escolhida (nunca o registro vivo); sem escolha, as marcações
    // manuais de sempre. CALIBRADO é derivado na data da inspeção.
    instrumentos: INSTRUMENTOS_CHECKLIST.map((i) => {
      const l = linhaQuadro(i, chk, meta?.execucaoInspecao || chk.dataInspecao);
      return {
        // O TIPO canônico acompanha a linha desde 22/09/2026: é ele que dá o id
        // estável do campo editável e o que decide a visibilidade. Sem ele a
        // folha voltaria a depender da posição.
        tipo: tipoDaLinhaChecklist(i.id),
        nome: l.nome,
        possui: l.possui,
        calibrado: l.calibrado,
        certificado: l.certificado,
        fonte: l.fonte,
      };
    }),
    comentariosDocumentacao: txt(chk.comentariosDocumentacao),
    observacoesChecklist: { parte1: txt(chk.observacoesParte1), parte2: txt(chk.observacoesParte2) },
    fotosDocumentacao: fotos(chk.fotosDocumentacao),
    fotosChecklist: fotos(chk.fotos),

    visualExterno: {
      // 22/10/2026 · a lista de perguntas sai do CATÁLOGO do registro (caldeira
      // ou a de sempre) — nunca se reinterpreta um número já respondido.
      ...exameVisual(
        inj.visual_externo as Record<string, unknown>,
        [...itensDoExame('externo', inj.visual_externo as Record<string, unknown>, info.tipo === 'caldeira', ITENS_VISUAL_EXTERNO)],
      ),
      tag,
    },
    visualInterno: {
      ...exameVisual(
        inj.visual_interno as Record<string, unknown>,
        [...itensDoExame('interno', inj.visual_interno as Record<string, unknown>, info.tipo === 'caldeira', ITENS_VISUAL_INTERNO)],
      ),
      tag,
    },

    ultrassom: {
      equipamento: txt(us.equipamento),
      serie: txt(us.serie) ?? txt(info.numeroSerie),
      area: txt(us.area),
      espessuraNominal: txt(us.espNomCasco),
      material: txt(us.material),
      data: dataBr(us.dataUltrassom),
      observacoes: txt(us.observacoes),
      aparelho: txt(us.aparelho),
      acoplante: txt(us.acoplante),
      tempSup: txt(us.tempSup),
      estadoSup: txt(us.estadoSup),
      cabecote: txt(us.cabecote),
      velSonica: txt(us.velSonica),
      resultado: rotuloResultado(us.resultado as string),
      pontos: pontosUltrassom(
        tag,
        us,
        medEsp,
        requeridaDoMemorial(calc.componentes),
        meta?.containerOrigemId ?? null,
        undefined,
        requeridaMmDoMemorial(calc.componentes),
      ),
      vida: {
        taxaMmAno: numeroBr(vida.taxaMmAno, 4),
        sobremetalMm: numeroBr(vida.sobremetalMm),
        vidaAnos: numeroBr(vida.vidaAnos, 1),
        prazoNr13Anos: numeroBr(vida.prazoNR13Anos, 1),
        proximaInspecaoAnos: numeroBr(vida.proximaInspecaoAnos, 1),
      },
      instrumento: instrumentoDoEnsaio(
        'ultrassom',
        tag,
        us.instrumento as Record<string, unknown> | undefined,
        /ultra.?s?om|espessura/i,
      ),
    },

    th: {
      cliente: txt(th.cliente) ?? txt(emps.razaoSocial ?? emps.nomeFantasia),
      docNumero: txt(th.docNum),
      tag,
      equipamento: txt(th.equipamento),
      // O fluido do ENSAIO. Se o registro traz o fluido de OPERAÇÃO que o prefill
      // antigo copiava da categoria, ele não é informação do teste: sai como não
      // informado (travessão + pendência), nunca como fluido de teste.
      fluido: fluidoEhOperacional(th.fluido, cat.fluidoInput) ? null : txt(th.fluido),
      pressaoProjeto: thPressaoProjeto,
      pressaoTrabalho: thNaUnidade(th.pressaoTrabalho),
      pressaoTeste: thNaUnidade(th.pressaoTeste),
      casas: CASAS_POR_UNIDADE[unidade],
      dataTeste: dataBr(th.dataTeste),
      duracao: txt(th.duracao),
      tempFluido: txt(th.tempFluido),
      normas: txt(th.normas),
      // `<input type="date">` do formulário grava ISO. Este campo entrou no
      // ensaio em 07/09/2026 e chegou ao papel como `2031-09-07`, ao lado de
      // uma DATA DO TESTE em `07/09/2026` — duas datas em formatos diferentes
      // na mesma tabela. `dataBr` deixa passar intacto o que já vem formatado.
      validadeLaudo: dataBr(th.validadeLaudo),
      procedimento: txt(th.procedimento),
      parecer: txt(th.parecer),
      // O padrão do TH é o MANÔMETRO — é a pressão que se mede num teste
      // hidrostático. O regex de nome legado é o da própria folha.
      instrumento: instrumentoDoEnsaio(
        'manometro',
        tag,
        th.instrumento as Record<string, unknown> | undefined,
        /man[oô]metro|press[aã]o/i,
      ),
      resultado: rotuloResultado(th.resultado as string),
      // As leituras, na MESMA unidade das pressões acima — o gráfico e a tabela
      // desenham estes números, então os dois concordam por construção.
      curva: ((th.curva ?? []) as { tempo?: string; pressao?: string }[])
        .filter((l) => txt(l.tempo) || txt(l.pressao))
        .map((l) => ({ tempo: textoOu(txt(l.tempo)), pressao: textoOu(thNaUnidade(l.pressao)) })),
      fotos: fotos(th.fotos as FotoBruta[]),
    },

    laudo: { apto: typeof laudo?.apto === 'boolean' ? laudo.apto : null },
    // Da META — a MESMA fonte do vencimento oficial. Ver a decisão (B) do dono.
    proximas: {
      interna: txt(meta?.proximaInspecaoInterna),
      externa: txt(meta?.proximaInspecaoExterna),
      th: txt(meta?.validadeValvula),
    },
    assinantes: [
      {
        papel: 'engenheiro' as const,
        nome: textoOu(meta?.assinantes?.engenheiro?.nome ?? meta?.phNome, ''),
        funcao: textoOu(meta?.assinantes?.engenheiro?.funcao, 'Engenheiro'),
        registro: textoOu(meta?.assinantes?.engenheiro?.crea ?? meta?.phCrea, ''),
        ...rubricaDe(meta?.assinantes?.engenheiro),
      },
      {
        papel: 'tecnico' as const,
        nome: textoOu(meta?.assinantes?.tecnico?.nome ?? meta?.tecnicoNome, ''),
        funcao: textoOu(meta?.assinantes?.tecnico?.funcao, 'Inspetor'),
        registro: textoOu(meta?.assinantes?.tecnico?.crea, ''),
        ...rubricaDe(meta?.assinantes?.tecnico),
      },
    ].filter((a) => a.nome !== ''),
    croquiEquipamento: (() => {
      const modelo3d = ler<unknown>(`nr13_modelo3d_${tag}`);
      if ((txt(info.tipo) ?? 'vaso') !== 'vaso' || !modeloVasoValido(modelo3d)) return null;
      const c2 = ler<{ longitudinal?: string; transversal?: string; detalheTampo?: string }>(`nr13_croqui2d_${tag}`) ?? {};
      const u = rotuloPressao(unidade);
      const projeto = naUnidade(pressaoDeProjetoMpa(tag));
      const comU = (v: string | null) => (v ? `${v} ${u}` : null);
      const comps = (calc.componentes ?? []) as Record<string, unknown>[];
      const comp0 = comps[0] ?? {};
      const comT = comps.find((c) => /tampo|tampa/i.test(String(c.nome ?? ''))) ?? {};
      const temp = dadoDe(casco, 'temp') ?? temperaturaAutoclave;
      return {
        croqui: {
          longitudinal: txt(c2.longitudinal),
          transversal: txt(c2.transversal),
          detalheTampo: txt(c2.detalheTampo),
          perspectiva: perspectivaDoModelo(modelo3d),
          ...vistasDoModelo(modelo3d),
          // 07/12/2026 · prancha deitada (clone da referência). Empresa e
          // responsável entram na hora de desenhar, já com logo/rubrica resolvidas.
          referencia: {
            tag,
            cliente: txt(emps.razaoSocial ?? emps.nomeFantasia),
            // A data é a de emissão do relatório (`m.emissao`), preenchida na folha.
            revisao: { rev: '0', data: '—', descricao: 'EMISSÃO INICIAL' },
            dimensoes: dimensoesReferencia(modelo3d),
            dados: [
              ['Fabricante', txt(info.fabricante)],
              ['Ano de Fabricação', txt(info.ano)],
              ['Nº Série', txt(info.numeroSerie)],
              ['Pressão de Projeto', comU(projeto)],
              ['Pressão de Trabalho', comU(pmo.valor)],
              ['Pressão de Teste', comU(pth.valor)],
              ['Temperatura de Projeto', temp ? (/°C/.test(temp) ? temp : `${temp} °C`) : null],
              ['PMTA', comU(pmta.valor)],
              ['Eficiência de Solda', txt(comp0.E)],
              ['Espessura Nominal Casco', txt(comp0.tNom) ? `${txt(comp0.tNom)} mm` : null],
              ['Espessura Nominal Tampo', txt(comT.tNom) ? `${txt(comT.tNom)} mm` : null],
              ['Material de Construção', dadoDe(casco, 'mat') ?? compCorpo?.material ?? txt(info.materialCorpo)],
              ['Norma de Fabricação', txt(info.codigoProjeto)],
            ],
            empresa: { razao: '', logo: null },
            responsavel: null,
          },
        },
        dimensoesProjeto: dimensoesDeProjeto(modelo3d),
        dadosPrancha: [
          ['FABRICANTE', txt(info.fabricante)],
          ['ANO DE FABRICAÇÃO', txt(info.ano)],
          ['Nº DE SÉRIE', txt(info.numeroSerie)],
          ['CÓDIGO DE PROJETO', txt(info.codigoProjeto)],
          [`PRESSÃO DE PROJETO (${u})`, projeto],
          [`PMO (${u})`, pmo.valor],
          [`PMTA (${u})`, pmta.valor],
          [`PTH (${u})`, pth.valor],
          ['TEMPERATURA DE PROJETO (°C)', dadoDe(casco, 'temp') ?? temperaturaAutoclave],
          ['MATERIAL DO CORPO', dadoDe(casco, 'mat') ?? compCorpo?.material ?? txt(info.materialCorpo)],
          ['MARGEM DE CORROSÃO (mm)', dadoDe(casco, 'ca') ?? compCorpo?.ca ?? null],
          ['FLUIDO DE OPERAÇÃO', fluidoSemClasse(cat.fluidoInput) ?? fluidoSemClasse(info.fluido)],
          ['VOLUME (m³)', numeroBr(info.volume) ?? numeroBr(cat.volInput)],
          ['CATEGORIA NR-13', motivoVasoNaoCategorizado(cat as unknown as CategoriaSalva) ? ROTULO_NAO_CATEGORIZADO : txt(cat.catFinal)],
        ],
        dimensoes: [],
      };
    })(),
    // 8.4 · o MESMO ensaio do avulso, pela MESMA normalização (Fase 5.2).
    relatorioImagens: {
      fotos: normalizarFotos((inj.imagens as { fotos?: unknown } | undefined)?.fotos),
      desenho: [],
    },
    livro: livroDoModelo(tag, info, meta),
    acumulacao:
      info.tipo === 'caldeira'
        ? modeloAcumulacao(
            inj.acumulacao,
            numeroDoRelatorio(meta) || null,
            numeroDoStorage(info.pmtaAdotadaMpa) ?? numeroDoStorage(calc.pmta),
          )
        : null,
  };
}

/** Fase 6.2 · o que só a seção do Livro usa. Ver `ModeloRelatorio.livro`. */
function livroDoModelo(tag: string, info: Record<string, unknown>, meta: RelatorioMeta | null): ModeloRelatorio['livro'] {
  const config = ler<{ totalFolhas?: unknown }>(`nr13_livro_config_${tag}`) ?? {};
  const folhas = Math.round(Number(config.totalFolhas));
  const rascunho = ler<unknown>(`nr13_termo_livro_${tag}`);
  // Congelado na meta (§7-bis); sem ele, a escolha viva — o mesmo recuo da folha
  // `LIVRO-REGISTRO.html` (`resolverAssinanteTermo`).
  const escolha =
    (meta?.assinantes as { assinanteTermoLivro?: string } | undefined)?.assinanteTermoLivro ??
    ler<{ assinanteTermoLivro?: string }>(`nr13_assinantes_rel_${tag}`)?.assinanteTermoLivro;
  return {
    totalFolhas: Number.isFinite(folhas) && folhas > 0 ? folhas : 50,
    descricaoEquipamento: txt(info.descricao),
    termoRascunho: typeof rascunho === 'string' && rascunho.trim() ? rascunho : null,
    assinanteTermo: escolha === 'tecnico' ? 'tecnico' : 'engenheiro',
  };
}

/**
 * Os pontos de medição de espessura.
 *
 * Origem preferida: `nr13_med_esp_<TAG>`, que é onde a folha ULTRASSOM grava o
 * que foi digitado. O formulário de campo (`nr13_injecao_atual.ultrassom`) é o
 * recuo — é ele que existe quando a inspeção veio do celular e o documento
 * ainda não foi aberto.
 */
const TITULO_REGIAO: Record<Regiao, string> = {
  ts: 'Tampo superior',
  casco: 'Casco',
  ti: 'Tampo inferior',
};

/**
 * A tabela de ultrassom, a partir da GRADE que o inspetor edita.
 *
 * ## Por que mudou (13D)
 *
 * O modelo lia `medEsp.pontos` e `us.medidas` — a estrutura do container de
 * campo. A grade que o editor React grava (`nr13_med_grid_`) não era lida por
 * folha nenhuma do relatório: o inspetor digitava e o documento imprimia outra
 * coisa. Uma verdade documental só existe se o documento ler o que foi
 * escrito.
 *
 * Nenhuma chave nova: a grade já existia e já era gravada pela folha antiga.
 * O que se acrescenta é a LEITURA, e os ângulos vêm com ela — a tabela deixa de
 * rotular as colunas como P1, P2… e passa a dizer 0°, 90°, 180°.
 *
 * ## A espessura mínima REQUERIDA (08/09/2026)
 *
 * Ela é a coluna que dá sentido à tabela: sem ela o leitor vê vinte e quatro
 * números e não sabe se aprovam ou reprovam. Saía vazia em **todos** os
 * relatórios, porque era lida de `medEsp.pontos[].espMinRequerida` — campo que
 * nenhuma tela do sistema grava (o `PontoME` do formulário tem só `id`,
 * `rotulo` e `regiao`).
 *
 * O número existe, e é o do MEMORIAL: `nr13_calc_.componentes[].tReqMm`, o
 * mesmo que a ficha mostra em "ESP. MÍN. CASCO". Cada região da grade casa com
 * o componente que o memorial calculou — tampo superior com o tampo, casco com
 * o casco —, e é dele que a requerida passa a vir. Nada é recalculado aqui: o
 * valor sai pronto do motor.
 *
 * O container continua sendo consultado primeiro: se alguém tiver digitado uma
 * requerida à mão, ela vence.
 */
export function pontosUltrassom(
  tag: string,
  us: Record<string, unknown>,
  medEsp: Record<string, unknown>,
  requeridaPorRegiao: Record<Regiao, string | null> = { ts: null, casco: null, ti: null },
  containerAtual: string | null = null,
  /** A grade entregue (prontuário, Fase 6.1); ausente = a chave `nr13_med_grid_<TAG>`. */
  gradeEntregue?: Parameters<typeof carregarMedicoes>[3],
  /** A requerida do memorial como número técnico; ver `requeridaMmDoMemorial`. */
  requeridaMmPorRegiao: Record<Regiao, number | null> = { ts: null, casco: null, ti: null },
): ModeloRelatorio['ultrassom']['pontos'] {
  const digitadaDe = (id: string): string | null => {
    const lista = (medEsp.pontos ?? us.pontos ?? []) as Record<string, unknown>[];
    const achado = lista.find((p) => String(p.id ?? p.nome ?? '') === id);
    return achado ? txt(achado.espMinRequerida ?? achado.requerida) : null;
  };
  const requeridaDe = (id: string, regiao: Regiao): string | null =>
    // O digitado à mão vence; sem ele, a do memorial daquela região.
    digitadaDe(id) ?? requeridaPorRegiao[regiao];
  // O mesmo limite como número: o digitado é o próprio número; o do memorial
  // vem cru do cálculo, nunca do texto arredondado.
  const requeridaMmDe = (id: string, regiao: Regiao): number | null => {
    const digitada = digitadaDe(id);
    if (digitada !== null) return numeroDoStorage(digitada);
    return requeridaMmPorRegiao[regiao] ?? numeroDoStorage(requeridaPorRegiao[regiao]);
  };

  // O container DESTE documento: sem ele, a grade de outra inspeção do mesmo
  // equipamento sobrepõe as medições escolhidas. Ver `montarGrade`.
  // `us` é o ultrassom do container DESTE documento — entregue, não relido da
  // chave viva `nr13_injecao_atual` (Fase 5.1).
  const { pontos, grade } = carregarMedicoes(tag, containerAtual, us, gradeEntregue);
  const linhas: ModeloRelatorio['ultrassom']['pontos'] = [];
  for (const regiao of REGIOES) {
    const daRegiao = pontos.filter((p) => p.regiao === regiao);
    const g = grade[regiao];
    daRegiao.forEach((ponto, i) => {
      const medidas = (g.linhas[i] ?? []).map((v) => textoOu(txt(v)));
      const numeros = medidas.map((v) => Number(String(v).replace(',', '.'))).filter((n) => Number.isFinite(n));
      linhas.push({
        regiao: TITULO_REGIAO[regiao],
        regiaoId: regiao,
        ponto: ponto.rotulo,
        angulos: g.angulos,
        medidas,
        menor: numeros.length ? String(Math.min(...numeros)).replace('.', ',') : null,
        requerida: requeridaDe(ponto.id, regiao),
        requeridaMm: requeridaMmDe(ponto.id, regiao),
      });
    });
  }
  // Linha sem medida NENHUMA e sem espessura requerida não é informação — é uma
  // fileira de travessões ocupando papel.
  return linhas.filter((l) => l.medidas.some((v) => v !== '—') || l.requerida);
}

/** 4 fotos por folha (§5) — a mesma constante do sistema. */
export const FOTOS_POR_FOLHA = 4;

/**
 * Quantas folhas de registro fotográfico aquela etapa produz.
 *
 * **Zero fotos produzem zero folhas.** O piloto devolvia 1 aqui, para manter a
 * estrutura de seções fixa; o resultado era página em branco dentro de
 * documento assinado. Estrutura fixa não é motivo para imprimir papel vazio.
 */
export function folhasDeFotos(n: number): number {
  return n <= 0 ? 0 : Math.ceil(n / FOTOS_POR_FOLHA);
}

/**
 * Mede a proporção REAL de cada foto.
 *
 * O piloto assumia 4:3 e centralizava — foto em retrato ficava com sobra
 * lateral. Aqui a imagem é decodificada uma vez e a razão vai junto no modelo.
 * É assíncrono, e é por isso que a geração passou a ser assíncrona também.
 */
export async function medirFotos(lista: FotoModelo[]): Promise<FotoModelo[]> {
  return Promise.all(
    lista.map(
      (f) =>
        new Promise<FotoModelo>((resolver) => {
          const img = new Image();
          img.onload = () =>
            resolver({ ...f, proporcao: img.naturalHeight ? img.naturalWidth / img.naturalHeight : undefined });
          // Imagem ilegível não derruba o relatório: ela some da folha, e o
          // desenho não tenta rasterizar um dado que o navegador recusou.
          img.onerror = () => resolver({ ...f, dataUrl: '' });
          img.src = f.dataUrl;
        }),
    ),
  ).then((r) => r.filter((f) => f.dataUrl !== ''));
}
