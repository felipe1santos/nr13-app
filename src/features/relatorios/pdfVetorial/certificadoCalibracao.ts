import { jsPDF } from 'jspdf';
import { FAMILIA, registrarCarlito } from './carlito';
import { alturaLinha } from './documentoA4';
import { imagemEncaixada } from './primitivas';
import { ITENS_INSPECAO_PRESSOSTATO, type DadosCalibracaoInterna, type LinhaResultado } from '../../calibracoes/tipos';
import { ehChaveamento, type ModeloInterno } from '../../calibracoes/instrumentos';
import { diferencialDoCertificado, veffParaDocumento } from '../../calibracoes/metrologiaChaveamento';
import {
  fmtBr,
  fmtCurto,
  metrologiaPontos,
  metrologiaPsv,
  numeroLido,
  parearSentidos,
  textoCurva,
  type MetrologiaPontos,
} from '../../calibracoes/metrologiaCertificado';
import { COR_GRAFICO, graficoAtuacao, graficoCurva, graficoErros, graficoRegua, type Quadro } from './graficosCertificado';

/**
 * Fase 7 · o CERTIFICADO INTERNO DE CALIBRAÇÃO em vetor.
 *
 * ## O que muda, e o que não muda
 *
 * Até aqui a emissão montava `CERTIFICADO-CAL-MANOMETRO.html` /
 * `CERTIIFCADO-CAL-PSV.html` num iframe fora da tela, fotografava a folha com
 * `html2canvas` (escala 2, JPEG 0,95) e colava a FOTO numa página A4: ~600 KB
 * por certificado, texto que não se seleciona nem se pesquisa, e um documento
 * preso a uma página só (a folha "apertava" a fonte até caber).
 *
 * Aqui a MESMA folha é desenhada direto no PDF: texto com Carlito embutida (a
 * fonte do relatório e do prontuário), tabelas e fios como linhas. Só três
 * coisas continuam raster, porque são raster na origem: a LOGO da empresa, a
 * RUBRICA do responsável e o SELO do Inmetro — cada uma embutida uma vez só,
 * no tamanho do quadro, sem esticar (`imagemEncaixada`).
 *
 * O CONTEÚDO não muda: seções, rótulos, textos fixos, marcadores de campo vazio
 * (`----`, `DD/MM/AAAA`) e a ordem são os do template. `modeloCertificado` é a
 * leitura do registro com as MESMAS regras do script de injeção dos dois
 * templates — é o contrato que o teste de paridade confere campo a campo.
 *
 * ## O que ele NÃO é
 *
 * - Não é o certificado do LABORATÓRIO (`origem: 'terceiro'`): aquele é PDF de
 *   origem e é servido byte a byte. Nada aqui o toca.
 * - Não regenera certificado EMITIDO: emitido abre sempre o `pdfRef`
 *   arquivado (§4-ter). Este gerador só roda na emissão NOVA e na prévia do
 *   rascunho.
 * - Não converte registro legado (sem `status`): esse continua pelo template,
 *   como sempre abriu.
 *
 * ## 31/12/2026 · visual e gráficos (pedido do dono)
 *
 * Resultado em destaque no topo, dados em fichas (rótulo discreto, valor forte), uma tabela só por
 * ponto e, ao lado, curva de calibração, erro por ponto e os números calculados das leituras
 * (`metrologiaCertificado.ts`). Os textos fixos e todos os campos continuam os mesmos; sem leitura
 * numérica, os quadros calculados não saem. Certificado já EMITIDO é o seu arquivo: não muda.
 *
 * ## Paginação
 *
 * O template tinha uma página fixa e encolhia a fonte em três passos
 * (`aperto-1..3`) quando o texto não cabia — e, passado o último passo, o
 * rodapé saía cortado. Aqui o conteúdo QUEBRA de página: cabeçalho repetido,
 * tabela quebra por linha, e o rodapé é desenhado por último em toda folha.
 * Com mais de uma página sai "Página X de Y"; com uma, nada (o certificado de
 * uma folha nunca imprimiu número de página — revisão do engenheiro, 07/2026).
 */

// ── Tipos ────────────────────────────────────────────────────────────────────

/** A empresa executante, como o template a lê de `nr13_minha_empresa`. */
export interface EmpresaCertificado {
  razao?: string;
  fantasia?: string;
  endereco?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  cnpj?: string;
  cep?: string;
  telefone?: string;
  email?: string;
}

export interface ResultadoLinha {
  vc: string;
  vi: string;
  erro: string;
}

/**
 * 24/11/2026 · os resultados de PRESSOSTATO e TERMOSTATO (o mesmo certificado,
 * pressão × temperatura), com o bloco do modelo do engenheiro parceiro:
 * Range/Diferencial e as características metrológicas (todas opcionais — `null`
 * sai "—").
 */
export interface CamposResultadoChaveamento {
  /** Sem unidade no registro, os rótulos saem sem parênteses (como a PSV). */
  unidade: string | null;
  setPoint: string;
  ensaios: { desarme: string; rearme: string }[];
  /** `null` = não informado: a coluna não sai. */
  fluido: string | null;
  tempoMin: string | null;
  inspecao: { item: string; condicao: 'APROVADO' | 'REPROVADO' | '----' }[];
  /** Range = o set point. */
  range: string;
  /** O digitado, ou a média de |desarme − rearme|; sem nada, "—". */
  diferencial: string;
  /** Em % da amplitude da faixa de indicação; "—" quando não informado. */
  metrologia: { incerteza: string; erroFiducial: string; k: string; veff: string };
}

export type ResultadosCertificado =
  | {
      /** Manômetro e, desde 24/11/2026, a MALHA DE PRESSÃO (transmissor). */
      tipo: 'manometro';
      /** O rótulo entre parênteses dos dois títulos: a unidade, ou `Kgf/cm²` do template. */
      unidade: string;
      crescente: ResultadoLinha[];
      incertezaC: string;
      coefC: string;
      decrescente: ResultadoLinha[];
      incertezaD: string;
      coefD: string;
    }
  | {
      tipo: 'psv';
      /** Sem unidade no registro, os rótulos saem sem parênteses (como o template). */
      unidade: string | null;
      abertura: string;
      ajuste: string;
      fechamento: string;
      incerteza: string;
      coef: string;
    }
  | ({
      /** 23/11/2026 · pressostato: set point, dois ensaios e inspeção visual. */
      tipo: 'pressostato';
    } & CamposResultadoChaveamento)
  | ({
      /** 24/11/2026 · termostato: o mesmo, em temperatura. */
      tipo: 'termostato';
    } & CamposResultadoChaveamento);

export interface ModeloCertificado {
  tipo: ModeloInterno;
  titulo: string;
  numero: string;
  dataEmissao: string;
  cliente: { empresa: string; endereco: string };
  item: {
    instrumento: string;
    fabricante: string;
    modelo: string;
    serie: string;
    referencia: string;
    dataCalibracao: string;
    dataProxima: string;
    /**
     * 24/11/2026 · LOCAL / TAG do instrumento — só no pressostato e no
     * termostato (o modelo do engenheiro). `null` = a coluna não existe.
     */
    local: string | null;
    /** Só os informados no cadastro do instrumento (classe, divisão, resolução). */
    extras: { rotulo: string; valor: string }[];
  };
  procedimento: string;
  ambiente: { temperatura: string; umidade: string; local: string };
  padrao: { instrumento: string; serie: string; certificado: string; validade: string };
  rastreabilidade: string;
  resultados: ResultadosCertificado;
  definicoes: { termo: string; texto: string }[];
  conclusao: { status: 'APROVADO' | 'REPROVADO' | '--'; motivo: string };
  /** `null` = registro sem bloco de responsável (legado sem status). */
  responsavel: { nome: string; funcao: string; registro: string; falta: boolean } | null;
  rascunho: boolean;
  /** As linhas do rodapé (1 a 3), como o template as monta. */
  rodape: string[];
}

// ── Textos FIXOS do template (copiados, não reescritos) ─────────────────────

export const TITULOS = {
  manometro: 'CERTIFICADO DE CALIBRAÇÃO MANÔMETRO',
  psv: 'CERTIFICADO DE CALIBRAÇÃO PSV',
  pressostato: 'CERTIFICADO DE CALIBRAÇÃO PRESSOSTATO',
  termostato: 'CERTIFICADO DE CALIBRAÇÃO TERMOSTATO',
  transmissor: 'CERTIFICADO DE CALIBRAÇÃO MALHA DE PRESSÃO',
} as const;

/** O título do certificado pelo tipo. */
export function tituloDoCertificado(tipo: ModeloInterno): string {
  return TITULOS[tipo] ?? TITULOS.manometro;
}

/** Marcador dos campos NOVOS do modelo do engenheiro quando não informados. */
export const NAO_INFORMADO = '—';

/** O título do bloco metrológico, como no modelo do engenheiro parceiro. */
export const TITULO_METROLOGIA =
  'CARACTERÍSTICAS METROLÓGICAS APRESENTADAS PELO INSTRUMENTO EM RELAÇÃO À AMPLITUDE DA FAIXA DE INDICAÇÃO (%)';

export const TEXTO_PROCEDIMENTO =
  'A calibração é realizada por comparação direta com o padrão de referência e a leitura do erro indicada no instrumento em calibração.';

export const TEXTO_RASTREABILIDADE =
  'O instrumento de medição padrão utilizado encontra-se calibrado por laboratório pertencente à RBC (Rede Brasileira de Calibração) ou acreditado pelo INMETRO, com certificado válido, garantindo a rastreabilidade metrológica e confiabilidade dos resultados de acordo com o Sistema Internacional de Unidades (SI).';

export const DEFINICOES = [
  { termo: 'Valor Convencional:', texto: 'refere-se à indicação no padrão utilizado.' },
  { termo: 'Valor Nominal:', texto: 'refere-se ao valor referenciado no instrumento sob calibração.' },
  {
    termo: 'Fator de abrangência k:',
    texto: 'corresponde, para uma distribuição normal, a uma probabilidade de abrangência de aproximadamente 95%.',
  },
  {
    termo: 'Incerteza da Medição:',
    texto:
      'é o parâmetro, associado ao resultado de uma medição, que caracteriza a dispersão dos valores que podem ser fundamentalmente atribuídos a um mensurando.',
  },
] as const;

/**
 * 23/11/2026 · as definições do certificado de PRESSOSTATO. Ele não imprime
 * valor nominal, incerteza nem fator k — imprime set point, desarme e rearme,
 * e é isso que se define.
 */
export const DEFINICOES_PRESSOSTATO = [
  { termo: 'Valor Convencional:', texto: 'refere-se à indicação no padrão utilizado.' },
  { termo: 'Set Point:', texto: 'pressão de ajuste na qual o pressostato deve atuar.' },
  {
    termo: 'Pressão de Desarme:',
    texto: 'pressão, lida no padrão, em que o pressostato atuou (mudou o estado do contato).',
  },
  {
    termo: 'Pressão de Rearme:',
    texto: 'pressão, lida no padrão, em que o pressostato retornou ao estado inicial.',
  },
  {
    termo: 'Diferencial:',
    texto: 'diferença entre os valores de desarme e de rearme (média dos ensaios).',
  },
] as const;

/** 24/11/2026 · as definições do certificado de TERMOSTATO (o do pressostato, em temperatura). */
export const DEFINICOES_TERMOSTATO = [
  { termo: 'Valor Convencional:', texto: 'refere-se à indicação no padrão utilizado.' },
  { termo: 'Set Point:', texto: 'temperatura de ajuste na qual o termostato deve atuar.' },
  {
    termo: 'Temperatura de Desarme:',
    texto: 'temperatura, lida no padrão, em que o termostato atuou (mudou o estado do contato).',
  },
  {
    termo: 'Temperatura de Rearme:',
    texto: 'temperatura, lida no padrão, em que o termostato retornou ao estado inicial.',
  },
  {
    termo: 'Diferencial:',
    texto: 'diferença entre os valores de desarme e de rearme (média dos ensaios).',
  },
] as const;

export const TEXTO_CONCLUSAO_ANTES =
  'De acordo com os resultados obtidos na calibração, o equipamento no qual este relatório faz referência está';
export const TEXTO_CONCLUSAO_MEIO = ', pois durante o processo, o mesmo';

export const MARCA_RASCUNHO = 'RASCUNHO — NÃO EMITIDO';
export const ROTULO_RESPONSAVEL = 'RESPONSÁVEL PELA CALIBRAÇÃO';
export const RESPONSAVEL_FALTA = 'RESPONSÁVEL NÃO DEFINIDO';
/** O template sem `nr13_minha_empresa` mostrava um rodapé de EXEMPLO (CNPJ 00.000…); aqui não se inventa. */
export const EMPRESA_NAO_INFORMADA = 'NOME DA EMPRESA NÃO INFORMADO';

const VAZIO = '----';
const DATA_VAZIA = 'DD/MM/AAAA';

// ── Modelo: o registro lido com as regras do template ───────────────────────

/** `inj(id, val)` do template: só troca o marcador quando há valor. */
function v(valor: unknown, marcador = VAZIO): string {
  if (valor === null || valor === undefined || valor === '') return marcador;
  return String(valor);
}

/** O rodapé exatamente como os dois templates o montam. */
export function linhasRodape(dados: EmpresaCertificado | null | undefined): string[] {
  if (!dados) return [EMPRESA_NAO_INFORMADA];
  const linhas = [dados.razao || dados.fantasia || EMPRESA_NAO_INFORMADA];
  const l2: string[] = [];
  if (dados.endereco) l2.push(dados.endereco);
  if (dados.bairro) l2.push(dados.bairro);
  if (dados.cidade && dados.estado) l2.push(`${dados.cidade}/${dados.estado}`);
  if (dados.cnpj) l2.push(`CNPJ: ${dados.cnpj}`);
  if (dados.cep) l2.push(`CEP: ${dados.cep}`);
  if (l2.length) linhas.push(l2.join(' • '));
  const l3: string[] = [];
  if (dados.telefone) l3.push(`Telef: ${dados.telefone}`);
  if (dados.email) l3.push(`E-mail: ${dados.email}`);
  if (l3.length) linhas.push(l3.join(' • '));
  return linhas;
}

function linhas(lista: LinhaResultado[] | undefined): ResultadoLinha[] {
  const origem = Array.isArray(lista) ? lista : [];
  // O template tinha SEIS linhas fixas; menos dados = linhas com `----`. Mais
  // de seis nunca é descartado aqui (o template perdia a 7ª em silêncio).
  const n = Math.max(6, origem.length);
  return Array.from({ length: n }, (_, i) => ({
    vc: v(origem[i]?.vc),
    vi: v(origem[i]?.vi),
    erro: v(origem[i]?.erro),
  }));
}

/**
 * O CONTEÚDO do certificado. Pura: não lê storage, não baixa imagem.
 *
 * Cada campo segue a linha correspondente do script `calibId` dos templates —
 * inclusive o que parece estranho (`instrumento || nome`, `Kgf/cm²` quando não
 * há unidade, `--` cinza sem conclusão). Mudar isso seria redesenhar o
 * documento; esta fase só troca a tecnologia.
 */
export function modeloCertificado(
  c: DadosCalibracaoInterna,
  empresa: EmpresaCertificado | null | undefined,
): ModeloCertificado {
  /** Campo novo opcional: vazio → "—". */
  const n = (valor: unknown) => v(valor, NAO_INFORMADO);
  const resultados: ResultadosCertificado =
    c.tipo === 'pressostato' || c.tipo === 'termostato'
      ? {
          tipo: c.tipo,
          unidade: c.unidade ? c.unidade : null,
          setPoint: v(c.setPoint),
          ensaios: (Array.isArray(c.ensaios) && c.ensaios.length ? c.ensaios : [{}, {}]).map((e) => ({
            desarme: v((e as { desarme?: string }).desarme),
            rearme: v((e as { rearme?: string }).rearme),
          })),
          fluido: c.fluido ? c.fluido : null,
          tempoMin: c.tempoMin ? c.tempoMin : null,
          inspecao: ITENS_INSPECAO_PRESSOSTATO.map((i) => {
            const cond = c.inspecaoVisual?.[i.id];
            return {
              item: i.rotulo,
              condicao: cond === 'aprovado' ? 'APROVADO' : cond === 'reprovado' ? 'REPROVADO' : VAZIO,
            };
          }),
          range: v(c.setPoint),
          diferencial: n(diferencialDoCertificado(c.diferencial, c.ensaios)),
          metrologia: {
            incerteza: n(c.incertezaMedicao),
            erroFiducial: n(c.erroFiducial),
            k: n(c.fatorK),
            veff: n(veffParaDocumento(c.veff)),
          },
        }
      : c.tipo === 'psv'
      ? {
          tipo: 'psv',
          unidade: c.unidade ? c.unidade : null,
          abertura: v(c.pressaoAbertura),
          ajuste: v(c.pressaoAjuste),
          fechamento: v(c.fechamento),
          incerteza: v(c.incerteza),
          coef: v(c.coef),
        }
      : {
          tipo: 'manometro',
          unidade: v(c.unidade, 'Kgf/cm²'),
          crescente: linhas(c.crescente),
          incertezaC: v(c.incertezaC),
          coefC: v(c.coefC),
          decrescente: linhas(c.decrescente),
          incertezaD: v(c.incertezaD),
          coefD: v(c.coefD),
        };

  const r = c.responsavel;
  const responsavel =
    !r && c.status !== 'rascunho'
      ? null
      : !r || !r.nome
        ? { nome: RESPONSAVEL_FALTA, funcao: '', registro: '', falta: true }
        : {
            nome: r.nome,
            funcao: r.funcao || '',
            registro: r.registro ? `Registro profissional: ${r.registro}` : '',
            falta: false,
          };

  return {
    tipo: c.tipo in TITULOS ? c.tipo : 'manometro',
    titulo: tituloDoCertificado(c.tipo),
    numero: v(c.numeroCertificado),
    dataEmissao: v(c.dataEmissao, DATA_VAZIA),
    cliente: { empresa: v(c.empresa), endereco: v(c.endereco) },
    item: {
      instrumento: v(c.instrumento || c.nome),
      fabricante: v(c.fabricante),
      modelo: v(c.modelo),
      serie: v(c.serie),
      referencia: v(c.referencia),
      dataCalibracao: v(c.dataCalibracao, DATA_VAZIA),
      dataProxima: v(c.dataProxCalibracao, DATA_VAZIA),
      local: ehChaveamento(c.tipo) ? v((c as { localInstrumento?: string }).localInstrumento) : null,
      extras: [
        ['CLASSE DE EXATIDÃO', c.classe, ''],
        ['VALOR DE UMA DIVISÃO', c.valorDivisao, c.unidade],
        ['RESOLUÇÃO', c.resolucao, c.unidade],
      ].flatMap(([rot, val, un]) => {
        const t = (val ?? '').trim();
        // A unidade é a do instrumento; só completa quando o texto é um número puro.
        return t ? [{ rotulo: rot as string, valor: un && numeroLido(t) !== null ? `${t} ${un}` : t }] : [];
      }),
    },
    procedimento: TEXTO_PROCEDIMENTO,
    ambiente: { temperatura: v(c.tempAr), umidade: v(c.umidade), local: v(c.local) },
    padrao: {
      instrumento: v(c.padraoInst),
      serie: v(c.padraoSerie),
      certificado: v(c.padraoCert),
      validade: v(c.padraoVal, DATA_VAZIA),
    },
    rastreabilidade: TEXTO_RASTREABILIDADE,
    resultados,
    definicoes: (c.tipo === 'pressostato'
      ? DEFINICOES_PRESSOSTATO
      : c.tipo === 'termostato'
        ? DEFINICOES_TERMOSTATO
        : DEFINICOES
    ).map((d) => ({ ...d })),
    conclusao: c.statusConclusao
      ? { status: c.statusConclusao === 'aprovado' ? 'APROVADO' : 'REPROVADO', motivo: c.textoMotivo || '' }
      : { status: '--', motivo: '' },
    responsavel,
    rascunho: c.status === 'rascunho',
    rodape: linhasRodape(empresa),
  };
}

/**
 * O modelo achatado em `campo → valor` — a lista que a paridade semântica
 * compara (antigo × novo) e que o teste procura no texto extraído do PDF.
 */
export function camposSemanticos(m: ModeloCertificado): Record<string, string> {
  const out: Record<string, string> = {
    titulo: m.titulo,
    numero: m.numero,
    dataEmissao: m.dataEmissao,
    'cliente.empresa': m.cliente.empresa,
    'cliente.endereco': m.cliente.endereco,
    'item.instrumento': m.item.instrumento,
    'item.fabricante': m.item.fabricante,
    'item.modelo': m.item.modelo,
    'item.serie': m.item.serie,
    'item.referencia': m.item.referencia,
    'item.dataCalibracao': m.item.dataCalibracao,
    'item.dataProxima': m.item.dataProxima,
    ...(m.item.local !== null ? { 'item.local': m.item.local } : {}),
    ...Object.fromEntries(m.item.extras.map((e) => [`item.${e.rotulo}`, e.valor])),
    'ambiente.temperatura': m.ambiente.temperatura,
    'ambiente.umidade': m.ambiente.umidade,
    'ambiente.local': m.ambiente.local,
    'padrao.instrumento': m.padrao.instrumento,
    'padrao.serie': m.padrao.serie,
    'padrao.certificado': m.padrao.certificado,
    'padrao.validade': m.padrao.validade,
    'conclusao.status': m.conclusao.status,
    'conclusao.motivo': m.conclusao.motivo,
  };
  const res = m.resultados;
  if (res.tipo === 'manometro') {
    out['resultados.unidade'] = res.unidade;
    res.crescente.forEach((l, i) => {
      out[`crescente.${i + 1}.vc`] = l.vc;
      out[`crescente.${i + 1}.vi`] = l.vi;
      out[`crescente.${i + 1}.erro`] = l.erro;
    });
    res.decrescente.forEach((l, i) => {
      out[`decrescente.${i + 1}.vc`] = l.vc;
      out[`decrescente.${i + 1}.vi`] = l.vi;
      out[`decrescente.${i + 1}.erro`] = l.erro;
    });
    out['resultados.incertezaC'] = res.incertezaC;
    out['resultados.coefC'] = res.coefC;
    out['resultados.incertezaD'] = res.incertezaD;
    out['resultados.coefD'] = res.coefD;
  } else if (res.tipo === 'pressostato' || res.tipo === 'termostato') {
    out['resultados.unidade'] = res.unidade ?? '';
    out['resultados.range'] = res.range;
    out['resultados.diferencial'] = res.diferencial;
    out['metrologia.incerteza'] = res.metrologia.incerteza;
    out['metrologia.erroFiducial'] = res.metrologia.erroFiducial;
    out['metrologia.k'] = res.metrologia.k;
    out['metrologia.veff'] = res.metrologia.veff;
    out['resultados.setPoint'] = res.setPoint;
    res.ensaios.forEach((e, i) => {
      out[`ensaio.${i + 1}.desarme`] = e.desarme;
      out[`ensaio.${i + 1}.rearme`] = e.rearme;
    });
    if (res.fluido !== null) out['resultados.fluido'] = res.fluido;
    if (res.tempoMin !== null) out['resultados.tempoMin'] = res.tempoMin;
    res.inspecao.forEach((l) => (out[`inspecao.${l.item}`] = l.condicao));
  } else {
    out['resultados.unidade'] = res.unidade ?? '';
    out['resultados.abertura'] = res.abertura;
    out['resultados.ajuste'] = res.ajuste;
    out['resultados.fechamento'] = res.fechamento;
    out['resultados.incerteza'] = res.incerteza;
    out['resultados.coef'] = res.coef;
  }
  if (m.responsavel) {
    out['responsavel.nome'] = m.responsavel.nome;
    out['responsavel.funcao'] = m.responsavel.funcao;
    out['responsavel.registro'] = m.responsavel.registro;
  }
  m.rodape.forEach((l, i) => (out[`rodape.${i + 1}`] = l));
  return out;
}

// ── Geometria (mm) — a do CSS dos templates, convertida (1px = 0,2646 mm) ────

const PX = 25.4 / 96;
/** Tamanho de fonte CSS (px) em pt, a unidade do jsPDF. */
const pt = (px: number) => px * 0.75;

const FOLHA = { largura: 210, altura: 297 } as const;
const MARGEM_X = 15;
const LARGURA = FOLHA.largura - 2 * MARGEM_X;
const TOPO = 8;
/** `.pgr-footer-new { bottom: 12mm }`. */
const RODAPE_BAIXO = 8;
/** A folga mínima entre o último conteúdo e o rodapé (`caberNaFolha`: 6 mm). */
const FOLGA_RODAPE = 3;
const ENTRELINHA = 1.3;

export const COR_CERT = {
  texto: '#1F2937',
  tinta: '#14213D',
  valor: '#14213D',
  destaque: '#0C4F9B',
  rotulo: '#5B6678',
  linha: '#D9E0EA',
  fundoSuave: '#F3F6FA',
  fundoTituloResultado: '#E7EFF8',
  aprovado: '#0A7A33',
  fundoAprovado: '#E3F6EA',
  reprovado: '#B91C1C',
  fundoReprovado: '#FDE8E8',
  semConclusao: '#6B7280',
  falta: '#B91C1C',
  // `rgba(185, 28, 28, .16)` do template: a cor aqui, a opacidade no GState.
  rascunho: '#b91c1c',
} as const;

const F = {
  corpo: 8.3,
  valorFicha: 9,
  rotulo: 6.3,
  titulo: 14,
  infoRotulo: 6.8,
  infoValor: 11,
  secao: 8.8,
  nota: 6.6,
  respNome: 9,
  resp: 7.3,
  respRotulo: 6.5,
  rodape: 7.6,
  rascunho: pt(46),
  pagina: 7,
} as const;

const passo = (tamanho: number, fator = ENTRELINHA) => alturaLinha(tamanho, fator);

// ── Texto rico: trechos com peso e cor, quebrados por palavra ───────────────

export interface Trecho {
  texto: string;
  negrito?: boolean;
  cor?: string;
}

interface LinhaRica {
  trechos: Trecho[];
  largura: number;
}

function medir(pdf: jsPDF, t: string, negrito: boolean, tamanho: number): number {
  pdf.setFont(FAMILIA, negrito ? 'bold' : 'normal');
  pdf.setFontSize(tamanho);
  return pdf.getTextWidth(t);
}

/**
 * Quebra trechos numa largura, palavra por palavra — mantendo o negrito e a
 * cor de cada pedaço. Palavra maior que a linha (nº de série sem espaço) é
 * cortada por caractere: nada pode passar da borda da célula.
 */
export function quebrarRico(pdf: jsPDF, trechos: Trecho[], largura: number, tamanho: number): LinhaRica[] {
  const saida: LinhaRica[] = [];
  let atual: Trecho[] = [];
  let larguraAtual = 0;
  const fechar = () => {
    // Espaço no fim da linha não ocupa lugar.
    const ult = atual[atual.length - 1];
    if (ult && /\s$/.test(ult.texto)) {
      const aparado = ult.texto.replace(/\s+$/, '');
      larguraAtual -= medir(pdf, ult.texto, !!ult.negrito, tamanho) - medir(pdf, aparado, !!ult.negrito, tamanho);
      ult.texto = aparado;
    }
    saida.push({ trechos: atual.filter((t) => t.texto !== ''), largura: larguraAtual });
    atual = [];
    larguraAtual = 0;
  };
  const acrescentar = (t: Trecho, texto: string, w: number) => {
    const ult = atual[atual.length - 1];
    if (ult && ult.negrito === t.negrito && ult.cor === t.cor) ult.texto += texto;
    else atual.push({ texto, negrito: t.negrito, cor: t.cor });
    larguraAtual += w;
  };

  for (const t of trechos) {
    const partes = t.texto.split('\n');
    partes.forEach((parte, idxParte) => {
      if (idxParte > 0) fechar();
      // Palavras COM o espaço que as segue: "a b" → ["a ", "b"].
      const palavras = parte.match(/\S+\s*|\s+/g) ?? [];
      for (const palavra of palavras) {
        const w = medir(pdf, palavra, !!t.negrito, tamanho);
        const semEspaco = palavra.replace(/\s+$/, '');
        const wSem = medir(pdf, semEspaco, !!t.negrito, tamanho);
        if (larguraAtual + wSem <= largura + 0.01) {
          acrescentar(t, palavra, w);
          continue;
        }
        if (larguraAtual > 0 && /^\s+$/.test(palavra)) continue;
        if (larguraAtual > 0) fechar();
        if (wSem <= largura) {
          acrescentar(t, palavra.replace(/^\s+/, ''), medir(pdf, palavra.replace(/^\s+/, ''), !!t.negrito, tamanho));
          continue;
        }
        // Palavra maior que a linha: corta por caractere.
        let pedaco = '';
        for (const ch of semEspaco) {
          if (medir(pdf, pedaco + ch, !!t.negrito, tamanho) > largura && pedaco) {
            acrescentar(t, pedaco, medir(pdf, pedaco, !!t.negrito, tamanho));
            fechar();
            pedaco = '';
          }
          pedaco += ch;
        }
        if (pedaco) acrescentar(t, pedaco + (palavra.length > semEspaco.length ? ' ' : ''), medir(pdf, pedaco + ' ', !!t.negrito, tamanho));
      }
    });
  }
  if (atual.length || saida.length === 0) fechar();
  return saida;
}

function desenharLinhaRica(
  pdf: jsPDF,
  linha: LinhaRica,
  x: number,
  linhaBase: number,
  tamanho: number,
  alinhamento: 'left' | 'center',
  largura: number,
  corPadrao: string,
): void {
  let cx = alinhamento === 'center' ? x + (largura - linha.largura) / 2 : x;
  for (const t of linha.trechos) {
    pdf.setFont(FAMILIA, t.negrito ? 'bold' : 'normal');
    pdf.setFontSize(tamanho);
    pdf.setTextColor(t.cor ?? corPadrao);
    pdf.text(t.texto, cx, linhaBase);
    cx += pdf.getTextWidth(t.texto);
  }
}

// ── O desenhista: cursor, quebra de página, cabeçalho repetido ──────────────

export interface ImagensCertificado {
  /** dataURL PNG/JPEG da logo da executante — ou `null` (sem logo). */
  logo: string | null;
  /** dataURL PNG/JPEG da rubrica do responsável — ou `null` (sai só nome/registro). */
  rubrica: string | null;
  /** dataURL PNG/JPEG do selo do Inmetro da seção 5 — ou `null`. */
  selo: string | null;
}

/** O que o desenho mediu — para os testes de geometria (nada sai do papel). */
export interface GeometriaCertificado {
  paginas: number;
  /** Onde o conteúdo pode terminar (acima do rodapé, com a folga do template). */
  limiteConteudo: number;
  /** Topo do fio do rodapé. */
  topoRodape: number;
  /** Por página: o fundo do último bloco desenhado. */
  fundoConteudo: number[];
  /** O bloco do responsável: página e caixa. */
  responsavel: { pagina: number; x: number; y: number; largura: number; altura: number } | null;
  /** A conclusão (texto), por página em que aparece. */
  conclusao: { pagina: number; y: number; fim: number; x: number; largura: number }[];
}

interface Celula {
  paragrafos: { trechos: Trecho[]; tamanho: number; alinhamento?: 'left' | 'center'; cor?: string; depois?: number }[];
  colspan?: number;
  fundo?: string;
  alinhamento?: 'left' | 'center';
  /** Imagem à esquerda do texto (selo do Inmetro), com a altura em mm. */
  imagem?: { dataUrl: string | null; altura: number; largura: number };
  pad?: { x: number; y: number };
}

interface LinhaTabela {
  celulas: Celula[];
  /** Repetida no alto da folha quando a tabela quebra. */
  cabecalho?: boolean;
}

class Desenhista {
  readonly pdf: jsPDF;
  private readonly m: ModeloCertificado;
  private readonly img: ImagensCertificado;
  readonly limite: number;
  readonly topoRodape: number;
  private readonly topo: number;
  y = 0;
  pagina = 0;
  readonly fundo: number[] = [];
  resp: GeometriaCertificado['responsavel'] = null;
  readonly conclusao: GeometriaCertificado['conclusao'] = [];

  constructor(pdf: jsPDF, m: ModeloCertificado, img: ImagensCertificado) {
    this.pdf = pdf;
    this.m = m;
    this.img = img;
    this.topo = TOPO;
    this.topoRodape = FOLHA.altura - RODAPE_BAIXO - alturaRodape(m.rodape.length);
    this.limite = this.topoRodape - FOLGA_RODAPE;
  }

  get restante(): number {
    return this.limite - this.y;
  }

  novaPagina(): void {
    if (this.pagina > 0) {
      this.fundo[this.pagina - 1] = Math.max(this.fundo[this.pagina - 1] ?? 0, this.y);
      this.pdf.addPage();
    }
    this.pagina++;
    this.y = this.topo;
    this.cabecalho();
  }

  /** Cabe? Senão, folha nova. `altura` maior que a folha inteira não força folha em branco. */
  garantir(altura: number): void {
    if (this.y + altura <= this.limite) return;
    if (this.y <= this.topo + ALTURA_CABECALHO + 0.01) return;
    this.novaPagina();
  }

  marcarFundo(): void {
    this.fundo[this.pagina - 1] = Math.max(this.fundo[this.pagina - 1] ?? 0, this.y);
  }

  /** Logo · título · nº e emissão, sobre um fio forte — em toda folha. */
  private cabecalho(): void {
    const { pdf, m } = this;
    const x = MARGEM_X;
    const y = this.y;
    const alt = ALTURA_CABECALHO - MARGEM_CABECALHO;
    // A caixa tem a proporção da logo: ela encosta na margem, seja quadrada ou comprida.
    let wLogo = 0;
    if (this.img.logo) {
      const p = pdf.getImageProperties(this.img.logo);
      wLogo = Math.min(42, (alt - 3) * (p.width / p.height));
    }
    const wInfo = 46;
    if (this.img.logo) imagemEncaixada(pdf, this.img.logo, { x, y, largura: wLogo, altura: alt - 3 });
    const xt = x + (this.img.logo ? wLogo + 5 : 0);
    const wt = LARGURA - (xt - x) - wInfo - 4;
    const ls = quebrarRico(pdf, [{ texto: m.titulo, negrito: true, cor: COR_CERT.tinta }], wt, F.titulo);
    const h = passo(F.titulo, 1.12);
    let base = y + (alt - 3 - ls.length * h) / 2 + h * 0.78;
    for (const l of ls) {
      desenharLinhaRica(pdf, l, xt, base, F.titulo, 'left', wt, COR_CERT.tinta);
      base += h;
    }
    const xd = x + LARGURA;
    const direita = (t: string, yy: number, tam: number, negrito: boolean, cor: string) => {
      pdf.setFont(FAMILIA, negrito ? 'bold' : 'normal');
      pdf.setFontSize(tam);
      pdf.setTextColor(cor);
      // Uma linha só: nº longo encolhe até caber.
      let atual = tam;
      while (atual > 5 && pdf.getTextWidth(t) > wInfo) pdf.setFontSize((atual -= 0.25));
      pdf.text(t, xd, yy, { align: 'right' });
    };
    direita('Certificado nº.', y + 3, F.infoRotulo, false, COR_CERT.rotulo);
    direita(m.numero, y + 7.6, F.infoValor, true, COR_CERT.destaque);
    direita('Data de Emissão:', y + 11.6, F.infoRotulo, false, COR_CERT.rotulo);
    direita(m.dataEmissao, y + 15.4, 9, true, COR_CERT.tinta);
    pdf.setFillColor(COR_CERT.tinta);
    pdf.rect(x, y + alt - 0.7, LARGURA, 0.7, 'F');
    pdf.setFillColor(COR_CERT.destaque);
    pdf.rect(x, y + alt - 0.7, 38, 0.7, 'F');
    this.y = y + ALTURA_CABECALHO;
  }

  /** A faixa do topo: quando foi calibrado, até quando vale e o RESULTADO — o que se procura primeiro. */
  resumo(): void {
    const { pdf, m } = this;
    const alt = 11.8;
    const y = this.y;
    const wRes = 46;
    pdf.setFillColor(COR_CERT.fundoSuave);
    pdf.roundedRect(MARGEM_X, y, LARGURA, alt, 1.5, 1.5, 'F');
    const col = (LARGURA - wRes) / 2;
    [
      ['DATA DA CALIBRAÇÃO', m.item.dataCalibracao],
      ['DATA DA PRÓXIMA CALIBRAÇÃO', m.item.dataProxima],
    ].forEach(([rot, val], i) => {
      const x = MARGEM_X + 4 + i * col;
      pdf.setFont(FAMILIA, 'bold');
      pdf.setFontSize(F.rotulo);
      pdf.setTextColor(COR_CERT.rotulo);
      pdf.text(rot, x, y + 4.4);
      pdf.setFontSize(12);
      pdf.setTextColor(COR_CERT.tinta);
      let tam = 12;
      while (tam > 6 && pdf.getTextWidth(val) > col - 6) pdf.setFontSize((tam -= 0.5));
      pdf.text(val, x, y + 9.6);
    });
    const st = m.conclusao.status;
    const [cor, fundo] =
      st === 'APROVADO' ? [COR_CERT.aprovado, COR_CERT.fundoAprovado] : st === 'REPROVADO' ? [COR_CERT.reprovado, COR_CERT.fundoReprovado] : [COR_CERT.semConclusao, '#E9ECF1'];
    const xr = MARGEM_X + LARGURA - wRes;
    pdf.setFillColor(fundo);
    pdf.roundedRect(xr, y, wRes, alt, 1.5, 1.5, 'F');
    pdf.setFont(FAMILIA, 'bold');
    pdf.setTextColor(cor);
    pdf.setFontSize(F.rotulo);
    pdf.text('RESULTADO', xr + wRes / 2, y + 4.4, { align: 'center' });
    pdf.setFontSize(13);
    pdf.text(st, xr + wRes / 2, y + 9.8, { align: 'center' });
    this.y = y + alt;
    this.marcarFundo();
  }

  /** Um número calculado: rótulo, valor grande, de onde veio. */
  indicador(q: Quadro, rot: string, val: string, nota: string): void {
    const { pdf } = this;
    pdf.setFillColor(COR_CERT.fundoSuave);
    pdf.roundedRect(q.x, q.y, q.largura, q.altura, 1.2, 1.2, 'F');
    const linha = (t: string, yy: number, tam: number, negrito: boolean, cor: string) => {
      pdf.setFont(FAMILIA, negrito ? 'bold' : 'normal');
      pdf.setFontSize(tam);
      pdf.setTextColor(cor);
      let atual = tam;
      while (atual > 5 && pdf.getTextWidth(t) > q.largura - 4) pdf.setFontSize((atual -= 0.25));
      pdf.text(t, q.x + 2, yy);
    };
    linha(rot, q.y + 3.3, F.rotulo, true, COR_CERT.rotulo);
    linha(val, q.y + 7.7, 11, true, COR_CERT.destaque);
    linha(nota, q.y + 10.7, 6.2, false, COR_CERT.rotulo);
  }

  /** Título de seção: número em destaque, título e um fio até a margem. */
  secao(texto: string, largura = LARGURA, x = MARGEM_X, espacoAntes = ANTES_SECAO): number {
    const { pdf } = this;
    const y = this.y + espacoAntes;
    const base = y + 3.4;
    const [, num, titulo] = /^(\d+\.)\s*(.*)$/.exec(texto) ?? [null, '', texto];
    pdf.setFont(FAMILIA, 'bold');
    pdf.setFontSize(F.secao);
    pdf.setTextColor(COR_CERT.destaque);
    pdf.text(num, x, base);
    const xt = x + (num ? pdf.getTextWidth(num) + 1.2 : 0);
    pdf.setTextColor(COR_CERT.tinta);
    pdf.text(titulo.toUpperCase(), xt, base);
    const fim = xt + pdf.getTextWidth(titulo.toUpperCase()) + 2.5;
    pdf.setDrawColor(COR_CERT.linha);
    pdf.setLineWidth(0.25);
    if (fim < x + largura) pdf.line(fim, base - 1.1, x + largura, base - 1.1);
    return y + ALTURA_SECAO;
  }

  alturaSecao(espacoAntes = ANTES_SECAO): number {
    return espacoAntes + ALTURA_SECAO;
  }

  // ── Tabela: mede, quebra por linha, repete o cabeçalho ──

  private alturaCelula(c: Celula, largura: number): number {
    const pad = c.pad ?? { x: 4 * PX, y: 2 * PX };
    let alt = 0;
    const larguraTexto = largura - 2 * pad.x - (c.imagem ? c.imagem.largura + 8 * PX : 0);
    for (const p of c.paragrafos) {
      alt += quebrarRico(this.pdf, p.trechos, larguraTexto, p.tamanho).length * passo(p.tamanho) + (p.depois ?? 0);
    }
    if (c.imagem) alt = Math.max(alt, c.imagem.altura);
    return alt + 2 * pad.y;
  }

  alturaLinha(l: LinhaTabela, larguras: number[]): number {
    let i = 0;
    let alt = 0;
    for (const c of l.celulas) {
      const span = c.colspan ?? 1;
      const w = larguras.slice(i, i + span).reduce((a, b) => a + b, 0);
      alt = Math.max(alt, this.alturaCelula(c, w));
      i += span;
    }
    return alt;
  }

  private desenharCelula(c: Celula, x: number, y: number, largura: number, altura: number, grade: string): void {
    const { pdf } = this;
    const pad = c.pad ?? { x: 4 * PX, y: 2 * PX };
    // Sem grade: fundo só onde há, e um fio embaixo da linha.
    if (c.fundo) {
      pdf.setFillColor(c.fundo);
      pdf.rect(x, y, largura, altura, 'F');
    }
    pdf.setLineWidth(0.2);
    pdf.setDrawColor(grade);
    pdf.line(x, y + altura, x + largura, y + altura);
    let xt = x + pad.x;
    let larguraTexto = largura - 2 * pad.x;
    if (c.imagem) {
      if (c.imagem.dataUrl) {
        imagemEncaixada(pdf, c.imagem.dataUrl, { x: xt, y: y + (altura - c.imagem.altura) / 2, largura: c.imagem.largura, altura: c.imagem.altura });
      }
      xt += c.imagem.largura + 8 * PX;
      larguraTexto -= c.imagem.largura + 8 * PX;
    }
    // Conteúdo centralizado na vertical (`vertical-align: middle`), salvo
    // quando a célula tem rótulo + valor empilhados (seção 5: `vertical-align: top`).
    const altTexto = this.alturaTextoCelula(c, larguraTexto);
    let yt = c.paragrafos.length > 1 ? y + pad.y : y + (altura - altTexto) / 2;
    for (const p of c.paragrafos) {
      const al = p.alinhamento ?? c.alinhamento ?? 'center';
      for (const l of quebrarRico(pdf, p.trechos, larguraTexto, p.tamanho)) {
        desenharLinhaRica(pdf, l, xt, yt + passo(p.tamanho) * 0.78, p.tamanho, al, larguraTexto, p.cor ?? COR_CERT.texto);
        yt += passo(p.tamanho);
      }
      yt += p.depois ?? 0;
    }
  }

  private alturaTextoCelula(c: Celula, larguraTexto: number): number {
    let alt = 0;
    for (const p of c.paragrafos) {
      alt += quebrarRico(this.pdf, p.trechos, larguraTexto, p.tamanho).length * passo(p.tamanho) + (p.depois ?? 0);
    }
    return alt;
  }

  /**
   * Uma tabela (ou várias LADO A LADO, como as duas de resultados do
   * manômetro): `vaos` são as colunas sem desenho entre elas.
   */
  tabela(opcoes: {
    colunas: number[];
    linhas: LinhaTabela[];
    x?: number;
    vaos?: number[];
    depois?: number;
  }): void {
    const x0 = opcoes.x ?? MARGEM_X;
    const larguras = opcoes.colunas;
    const grade = COR_CERT.linha;
    const vaos = new Set(opcoes.vaos ?? []);
    const cabecalhos = opcoes.linhas.filter((l) => l.cabecalho);

    const desenharLinha = (l: LinhaTabela) => {
      const alt = this.alturaLinha(l, larguras);
      let x = x0;
      let i = 0;
      for (const c of l.celulas) {
        const span = c.colspan ?? 1;
        const w = larguras.slice(i, i + span).reduce((a, b) => a + b, 0);
        if (!vaos.has(i)) this.desenharCelula(c, x, this.y, w, alt, grade);
        x += w;
        i += span;
      }
      this.y += alt;
    };

    // Não começa a tabela no pé da folha: cabeçalho + 1ª linha de dados juntos.
    const primeiraDados = opcoes.linhas.find((l) => !l.cabecalho);
    const minimo =
      cabecalhos.reduce((s, l) => s + this.alturaLinha(l, larguras), 0) +
      (primeiraDados ? this.alturaLinha(primeiraDados, larguras) : 0);
    this.garantir(minimo);
    let inicioSegmento = this.y;

    for (const l of opcoes.linhas) {
      const alt = this.alturaLinha(l, larguras);
      if (!l.cabecalho && this.y + alt > this.limite && this.y > inicioSegmento + 0.01) {
        this.novaPagina();
        inicioSegmento = this.y;
        for (const c of cabecalhos) desenharLinha(c);
      }
      desenharLinha(l);
    }
    this.y += opcoes.depois ?? 0;
    this.marcarFundo();
  }

  /** `.text-block`: caixa com borda cinza, texto rico que quebra de página. */
  bloco(
    paragrafos: { trechos: Trecho[]; marcador?: boolean }[],
    opcoes: { x?: number; largura?: number; tamanho?: number; depois?: number; registrar?: boolean; barra?: string } = {},
  ): void {
    const { pdf } = this;
    const x = opcoes.x ?? MARGEM_X;
    const largura = opcoes.largura ?? LARGURA;
    const tam = opcoes.tamanho ?? F.corpo;
    // Com `barra` (a conclusão) o texto ganha fundo suave e um filete na cor do resultado.
    const pad = opcoes.barra ? { x: 3.5, y: 2 } : { x: 0, y: 0.3 };
    const recuo = 3.5;
    const linhasTodas: { linha: LinhaRica; marcador: boolean; recuo: number }[] = [];
    for (const p of paragrafos) {
      const r = p.marcador ? recuo : 0;
      const ls = quebrarRico(pdf, p.trechos, largura - 2 * pad.x - r, tam);
      ls.forEach((l, i) => linhasTodas.push({ linha: l, marcador: !!p.marcador && i === 0, recuo: r }));
    }
    const h = passo(tam);
    this.garantir(Math.min(linhasTodas.length, 2) * h + 2 * pad.y);
    let i = 0;
    while (i < linhasTodas.length) {
      const cabem = Math.max(1, Math.floor((this.limite - this.y - 2 * pad.y + 0.01) / h));
      const fatia = linhasTodas.slice(i, i + cabem);
      const alt = fatia.length * h + 2 * pad.y;
      if (opcoes.barra) {
        pdf.setFillColor(COR_CERT.fundoSuave);
        pdf.rect(x, this.y, largura, alt, 'F');
        pdf.setFillColor(opcoes.barra);
        pdf.rect(x, this.y, 1, alt, 'F');
      }
      let base = this.y + pad.y + h * 0.78;
      for (const f of fatia) {
        if (f.marcador) {
          pdf.setFillColor(COR_CERT.destaque);
          pdf.circle(x + pad.x + 1.2, base - h * 0.28, 0.4, 'F');
        }
        desenharLinhaRica(pdf, f.linha, x + pad.x + f.recuo, base, tam, 'left', largura - 2 * pad.x - f.recuo, COR_CERT.texto);
        base += h;
      }
      if (opcoes.registrar) this.conclusao.push({ pagina: this.pagina, y: this.y, fim: this.y + alt, x, largura });
      this.y += alt;
      this.marcarFundo();
      i += fatia.length;
      if (i < linhasTodas.length) this.novaPagina();
    }
    this.y += opcoes.depois ?? 4 * PX;
  }

  // ── Responsável: rubrica, fio, nome, função, registro, rótulo ──

  alturaResponsavel(): number {
    const r = this.m.responsavel;
    if (!r) return 0;
    let alt = 11 + 2 * PX + passo(F.respNome, 1.25);
    if (r.funcao) alt += passo(F.resp, 1.25);
    if (r.registro) alt += passo(F.resp, 1.25);
    alt += passo(F.respRotulo, 1.25);
    return alt;
  }

  responsavel(x: number, y: number, largura: number): void {
    const { pdf } = this;
    const r = this.m.responsavel;
    if (!r) return;
    const altRubrica = 11;
    if (this.img.rubrica && !r.falta) {
      imagemEncaixada(pdf, this.img.rubrica, { x: x + (largura - Math.min(60, largura)) / 2, y, largura: Math.min(60, largura), altura: altRubrica });
    }
    let yy = y + altRubrica;
    pdf.setDrawColor(COR_CERT.tinta);
    pdf.setLineWidth(0.25);
    pdf.line(x, yy, x + largura, yy);
    yy += 2 * PX;
    const linha = (t: string, tam: number, negrito: boolean, cor: string) => {
      pdf.setFont(FAMILIA, negrito ? 'bold' : 'normal');
      pdf.setFontSize(tam);
      pdf.setTextColor(cor);
      const txt = (pdf.splitTextToSize(t, largura) as string[]).join(' ');
      const ls = pdf.splitTextToSize(txt, largura) as string[];
      for (const l of ls.slice(0, 1)) pdf.text(l, x + largura / 2, yy + passo(tam, 1.25) * 0.78, { align: 'center' });
      yy += passo(tam, 1.25);
    };
    linha(r.nome, F.respNome, true, r.falta ? COR_CERT.falta : COR_CERT.texto);
    if (r.funcao) linha(r.funcao, F.resp, false, COR_CERT.texto);
    if (r.registro) linha(r.registro, F.resp, false, COR_CERT.texto);
    linha(ROTULO_RESPONSAVEL, F.respRotulo, true, COR_CERT.rotulo);
    this.resp = { pagina: this.pagina, x, y, largura, altura: yy - y };
  }

  /** Rodapé em toda folha: fio de 3px, as linhas da empresa, e "Página X de Y" quando há mais de uma. */
  rodapes(): void {
    const { pdf, m } = this;
    const total = pdf.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      pdf.setPage(p);
      const y = this.topoRodape;
      pdf.setDrawColor(COR_CERT.tinta);
      pdf.setLineWidth(0.35);
      pdf.line(MARGEM_X, y, MARGEM_X + LARGURA, y);
      let yy = y + 1.6;
      m.rodape.forEach((l, i) => {
        pdf.setFont(FAMILIA, i === 0 ? 'bold' : 'normal');
        pdf.setFontSize(F.rodape);
        pdf.setTextColor(i === 0 ? COR_CERT.tinta : COR_CERT.rotulo);
        const ls = pdf.splitTextToSize(l, LARGURA) as string[];
        pdf.text(ls[0] ?? '', MARGEM_X + LARGURA / 2, yy + passo(F.rodape, 1.3) * 0.78, { align: 'center' });
        yy += passo(F.rodape, 1.3);
      });
      if (m.rascunho) this.marcaRascunho();
      if (total > 1) {
        pdf.setFont(FAMILIA, 'normal');
        pdf.setFontSize(F.pagina);
        pdf.setTextColor(COR_CERT.texto);
        pdf.text(`Página ${p} de ${total}`, MARGEM_X + LARGURA, FOLHA.altura - RODAPE_BAIXO + passo(F.pagina) * 0.9, { align: 'right' });
      }
    }
  }

  /** A marca d'água do rascunho (`.cal-rascunho`): só na prévia, nunca no emitido. */
  private marcaRascunho(): void {
    const { pdf } = this;
    pdf.setFont(FAMILIA, 'bold');
    pdf.setFontSize(F.rascunho);
    pdf.setTextColor(COR_CERT.rascunho);
    // POR CIMA do conteúdo e translúcida, como a camada do template: por baixo,
    // o fundo branco das células a apagaria; opaca, taparia um valor.
    const gs = pdf as unknown as { GState: new (o: { opacity: number }) => unknown; setGState: (g: unknown) => void };
    gs.setGState(new gs.GState({ opacity: 0.16 }));
    const w = pdf.getTextWidth(MARCA_RASCUNHO);
    const ang = (24 * Math.PI) / 180;
    const cx = FOLHA.largura / 2;
    const cy = 118 + 8;
    pdf.text(MARCA_RASCUNHO, cx - (w / 2) * Math.cos(ang), cy + (w / 2) * Math.sin(ang), { angle: 24 });
    gs.setGState(new gs.GState({ opacity: 1 }));
  }
}

const MARGEM_CABECALHO = 2.5;
const ALTURA_CABECALHO = 19 + MARGEM_CABECALHO;
const ANTES_SECAO = 2.5;
const ALTURA_SECAO = 5.2;

function alturaRodape(linhas: number): number {
  return 1.6 + Math.max(1, linhas) * passo(F.rodape, 1.3);
}

// ── As seções ───────────────────────────────────────────────────────────────

function rotulo(t: string): Celula {
  return { paragrafos: [{ trechos: [{ texto: t.toUpperCase(), negrito: true }], tamanho: F.rotulo, cor: COR_CERT.rotulo }], pad: { x: 1, y: 0.9 } };
}
function valor(t: string, colspan?: number): Celula {
  return { paragrafos: [{ trechos: [{ texto: t }], tamanho: F.corpo, cor: COR_CERT.valor }], colspan, pad: { x: 1, y: 0.7 } };
}
/** Rótulo discreto em cima, valor forte embaixo: a unidade de leitura do documento. */
function ficha(rot: string, val: string): Celula {
  return {
    alinhamento: 'left',
    pad: { x: 0.6, y: 1 },
    paragrafos: [
      { trechos: [{ texto: rot, negrito: true }], tamanho: F.rotulo, cor: COR_CERT.rotulo, depois: 0.3 },
      { trechos: [{ texto: val, negrito: true }], tamanho: F.valorFicha, cor: COR_CERT.valor },
    ],
  };
}
/** Incerteza e fator k, exatamente como digitados. */
function notaIncerteza(prefixo: string, inc: string, k: string, colspan: number, extra = ''): Celula {
  return {
    colspan,
    alinhamento: 'left',
    pad: { x: 1, y: 1 },
    paragrafos: [
      {
        tamanho: F.nota,
        trechos: [
          ...(prefixo ? [{ texto: `${prefixo} `, cor: COR_CERT.rotulo }] : []),
          { texto: 'Incerteza de Medição: ', negrito: true },
          { texto: inc, cor: COR_CERT.destaque, negrito: true },
          { texto: ' | Coeficiente k: ', negrito: true },
          { texto: k, cor: COR_CERT.destaque, negrito: true },
          ...(extra ? [{ texto: `   ${extra}`, cor: COR_CERT.rotulo }] : []),
        ],
      },
    ],
  };
}

function desenhar(d: Desenhista, m: ModeloCertificado, img: ImagensCertificado): void {
  d.novaPagina();
  d.resumo();
  const fichas = (campos: [string, string, number][], x = MARGEM_X, largura = LARGURA) => {
    const total = campos.reduce((s, c) => s + c[2], 0);
    d.tabela({ x, colunas: campos.map((c) => (c[2] / total) * largura), linhas: [{ celulas: campos.map(([r, val]) => ficha(r, val)) }] });
  };

  // 1. Cliente
  d.garantir(d.alturaSecao() + 12);
  d.y = d.secao('1. DADOS DO CLIENTE / SOLICITANTE');
  fichas([
    ['EMPRESA', m.cliente.empresa, 0.4],
    ['ENDEREÇO', m.cliente.endereco, 0.6],
  ]);

  // 2. Item calibrado
  d.garantir(d.alturaSecao() + 12);
  d.y = d.secao('2. DADOS DO ITEM CALIBRADO');
  fichas([
    ['INSTRUMENTO', m.item.instrumento, 0.34],
    // 24/11/2026 · pressostato/termostato: a coluna LOCAL (TAG do instrumento).
    ...(m.item.local === null ? [] : [['LOCAL', m.item.local, 0.12] as [string, string, number]]),
    ['FABRICANTE', m.item.fabricante, 0.17],
    ['MODELO', m.item.modelo, 0.15],
    ['LOTE / SÉRIE', m.item.serie, 0.17],
    ['REFERÊNCIA', m.item.referencia, 0.17],
  ]);
  if (m.item.extras.length) fichas(m.item.extras.map((e) => [e.rotulo, e.valor, 1]));

  // 3 e 4, lado a lado
  {
    const vao = 6;
    const meia = (LARGURA - vao) / 2;
    const xDir = MARGEM_X + meia + vao;
    const ls = quebrarRico(d.pdf, [{ texto: m.procedimento }], meia, F.corpo);
    const altProc = ls.length * passo(F.corpo) + 1;
    const amb = [ficha('TEMPERATURA DO AR', m.ambiente.temperatura), ficha('UMIDADE RELATIVA', m.ambiente.umidade), ficha('LOCAL', m.ambiente.local)];
    const colAmb = [meia * 0.34, meia * 0.32, meia * 0.34];
    d.garantir(d.alturaSecao() + Math.max(altProc, d.alturaLinha({ celulas: amb }, colAmb)));
    const y0 = d.y;
    const y1 = d.secao('3. PROCEDIMENTO DE CALIBRAÇÃO', meia);
    let base = y1 + 0.6 + passo(F.corpo) * 0.78;
    for (const l of ls) {
      desenharLinhaRica(d.pdf, l, MARGEM_X, base, F.corpo, 'left', meia, COR_CERT.texto);
      base += passo(F.corpo);
    }
    d.y = y0;
    d.y = d.secao('4. CONDIÇÕES AMBIENTAIS', meia, xDir);
    d.tabela({ x: xDir, colunas: colAmb, linhas: [{ celulas: amb }] });
    d.y = Math.max(d.y, y1 + altProc);
    d.marcarFundo();
  }

  // 5. Padrões e rastreabilidade
  d.garantir(d.alturaSecao() + 22);
  d.y = d.secao('5. PADRÕES UTILIZADOS E RASTREABILIDADE METROLÓGICA');
  fichas([
    ['INSTRUMENTO PADRÃO', m.padrao.instrumento, 0.34],
    ['Nº SÉRIE', m.padrao.serie, 0.22],
    ['Nº CERTIFICADO', m.padrao.certificado, 0.24],
    ['VALIDADE', m.padrao.validade, 0.2],
  ]);
  d.tabela({
    colunas: [LARGURA],
    linhas: [
      {
        celulas: [
          {
            fundo: COR_CERT.fundoSuave,
            alinhamento: 'left',
            pad: { x: 2, y: 1 },
            imagem: img.selo ? { dataUrl: img.selo, altura: 6.6, largura: 8 } : undefined,
            paragrafos: [{ trechos: [{ texto: m.rastreabilidade }], tamanho: F.nota, alinhamento: 'left' }],
          },
        ],
      },
    ],
  });

  // 6. Resultados
  const res = m.resultados;
  if (res.tipo === 'manometro') desenharResultadosPontos(d, res, m.item.referencia);
  else {
    d.garantir(d.alturaSecao() + 30);
    d.y = d.secao('6. RESULTADOS OBTIDOS');
    if (res.tipo === 'psv') desenharResultadosPsv(d, res);
    else desenharResultadosPressostato(d, res);
  }

  // 7. Definições
  d.garantir(d.alturaSecao() + 3 * passo(F.nota));
  d.y = d.secao('7. DEFINIÇÕES GERAIS');
  d.bloco(
    m.definicoes.map((df) => ({ marcador: true, trechos: [{ texto: `${df.termo} `, negrito: true }, { texto: df.texto }] })),
    { depois: 0, tamanho: F.nota },
  );

  // 8. Conclusão (+ responsável ao lado, como no template: `td.c2` de 62 mm)
  const cor =
    m.conclusao.status === 'APROVADO'
      ? COR_CERT.aprovado
      : m.conclusao.status === 'REPROVADO'
        ? COR_CERT.reprovado
        : COR_CERT.semConclusao;
  const trechosConclusao: Trecho[] = [
    { texto: `${TEXTO_CONCLUSAO_ANTES} ` },
    { texto: m.conclusao.status, negrito: true, cor },
    { texto: `${TEXTO_CONCLUSAO_MEIO} ` },
    { texto: m.conclusao.motivo },
  ];
  const larguraResp = m.responsavel ? 62 : 0;
  const vaoResp = m.responsavel ? 5 : 0;
  const larguraConcl = LARGURA - larguraResp - vaoResp;
  const altResp = d.alturaResponsavel();
  const linhasConcl = quebrarRico(d.pdf, trechosConclusao, larguraConcl - 7, F.valorFicha).length;
  const altConcl = linhasConcl * passo(F.valorFicha) + 4;
  // Conclusão curta (até ~60 mm) fica inteira com o título e o responsável;
  // longa começa onde estiver, com o responsável ao lado das primeiras linhas,
  // e o resto quebra de página.
  const inicioMinimo = altConcl <= 60 ? altConcl : 3 * passo(F.valorFicha) + 4;
  d.garantir(d.alturaSecao() + Math.max(altResp, inicioMinimo));
  d.y = d.secao('8. CONCLUSÃO TÉCNICA');
  const yConcl = d.y;
  const paginaConcl = d.pagina;
  d.bloco([{ trechos: trechosConclusao }], { largura: larguraConcl, depois: 0, registrar: true, tamanho: F.valorFicha, barra: cor });
  if (m.responsavel) {
    const xResp = MARGEM_X + larguraConcl + vaoResp;
    // Ao lado do INÍCIO da conclusão, se ele couber ali; senão, ao lado do fim;
    // senão, na folha seguinte. Nunca por cima do rodapé.
    if (d.pagina === paginaConcl && yConcl + altResp <= d.limite) {
      d.responsavel(xResp, yConcl, larguraResp);
      d.y = Math.max(d.y, yConcl + altResp);
    } else {
      const ultimo = d.conclusao[d.conclusao.length - 1];
      if (ultimo && ultimo.pagina === d.pagina && ultimo.y + altResp <= d.limite) {
        d.responsavel(xResp, ultimo.y, larguraResp);
        d.y = Math.max(d.y, ultimo.y + altResp);
      } else {
        d.novaPagina();
        d.responsavel(xResp, d.y, larguraResp);
        d.y += altResp;
      }
    }
    d.marcarFundo();
  }
  d.rodapes();
}

/** Os quatro números do quadro, na ordem: maior erro, erro fiducial, histerese, curva. */
function indicadoresDePontos(mt: MetrologiaPontos, u: string): [string, string, string][] {
  const base =
    mt.base.origem === 'faixa'
      ? `da faixa ${fmtCurto(mt.base.min)} a ${fmtCurto(mt.base.max)} ${u}`
      : `da amplitude ensaiada (${fmtCurto(mt.base.amplitude)} ${u})`;
  return [
    ['MAIOR ERRO', `${fmtBr(mt.maiorErro.erro)} ${u}`, `em ${fmtCurto(mt.maiorErro.vc)} ${u}, sentido ${mt.maiorErro.sentido}`],
    ['ERRO FIDUCIAL', `${fmtBr(mt.erroFiducial)}%`, base],
    mt.histerese
      ? ['HISTERESE', `${fmtBr(mt.histerese.pct)}%`, `${fmtBr(mt.histerese.valor)} ${u} em ${fmtCurto(mt.histerese.em)} ${u}`]
      : ['HISTERESE', NAO_INFORMADO, 'exige os dois sentidos'],
    ['CURVA DE CALIBRAÇÃO', textoCurva(mt.curva), 'Y = padrão, X = indicação'],
  ];
}

const ALT_INDICADOR = 12;
const VAO = 2.5;

/**
 * Manômetro e malha de pressão. Uma tabela por PONTO à esquerda, com os números embaixo; os dois
 * gráficos à direita. Se os sentidos não casam ponto a ponto, saem as duas tabelas, como gravadas,
 * e os quadros vão embaixo.
 */
function desenharResultadosPontos(d: Desenhista, res: Extract<ResultadosCertificado, { tipo: 'manometro' }>, referencia: string): void {
  const u = res.unidade;
  const mt = metrologiaPontos(res.crescente, res.decrescente, referencia, u);
  const pares = parearSentidos(res.crescente, res.decrescente);
  const vazia = (l: ResultadoLinha) => [l.vc, l.vi, l.erro].every((t) => t === VAZIO);
  const tituloRes = (t: string, colspan: number): Celula => ({
    colspan,
    fundo: COR_CERT.fundoTituloResultado,
    pad: { x: 1, y: 1 },
    paragrafos: [{ trechos: [{ texto: t, negrito: true }], tamanho: F.nota + 0.3, cor: COR_CERT.tinta }],
  });
  const forte = (t: string): Celula => ({ ...valor(t), paragrafos: [{ trechos: [{ texto: t, negrito: true }], tamanho: F.corpo, cor: COR_CERT.valor }] });
  const erro = (t: string): Celula => ({ ...valor(t), paragrafos: [{ trechos: [{ texto: t, negrito: true }], tamanho: F.corpo, cor: COR_CERT.destaque }] });
  const comoSeCalcula = 'Erro = convencional − nominal';

  if (pares) {
    const lado = (x: { vi: string; erro: string } | null) => [valor(x?.vi ?? VAZIO), erro(x?.erro ?? VAZIO)];
    const corpo: LinhaTabela[] = (
      pares.length ? pares : res.crescente.map(() => ({ vc: VAZIO, crescente: null, decrescente: null }))
    ).map((p) => ({ celulas: [forte(p.vc), ...lado(p.crescente), ...lado(p.decrescente)] }));
    const iguais = res.incertezaC === res.incertezaD && res.coefC === res.coefD;
    const linhasTab: LinhaTabela[] = [
      { cabecalho: true, celulas: [tituloRes('PADRÃO', 1), tituloRes(`SENTIDO CRESCENTE (${u})`, 2), tituloRes(`SENTIDO DECRESCENTE (${u})`, 2)] },
      { cabecalho: true, celulas: ['VALOR CONVENCIONAL', 'VALOR NOMINAL', 'ERRO', 'VALOR NOMINAL', 'ERRO'].map(rotulo) },
      ...corpo,
      ...(iguais
        ? [{ celulas: [notaIncerteza('', res.incertezaC, res.coefC, 5, comoSeCalcula)] }]
        : [
            { celulas: [notaIncerteza('Crescente ·', res.incertezaC, res.coefC, 5)] },
            { celulas: [notaIncerteza('Decrescente ·', res.incertezaD, res.coefD, 5, comoSeCalcula)] },
          ]),
    ];
    const wTab = mt ? 104 : LARGURA;
    const col = [0.22, 0.21, 0.18, 0.21, 0.18].map((f) => f * wTab);
    const altTab = linhasTab.reduce((s, l) => s + d.alturaLinha(l, col), 0);
    const altBloco = Math.max(altTab + VAO + 2 * ALT_INDICADOR + VAO, 70);
    if (mt && altBloco <= 150) {
      d.garantir(d.alturaSecao() + altBloco);
      d.y = d.secao('6. RESULTADOS OBTIDOS');
      const y0 = d.y;
      d.tabela({ colunas: col, linhas: linhasTab });
      const xG = MARGEM_X + wTab + 4;
      const wG = LARGURA - wTab - 4;
      const altG = (altBloco - VAO) / 2;
      graficoCurva(d.pdf, { x: xG, y: y0, largura: wG, altura: altG }, mt, u);
      graficoErros(d.pdf, { x: xG, y: y0 + altG + VAO, largura: wG, altura: altG }, mt, u);
      const yI = y0 + altBloco - 2 * ALT_INDICADOR - VAO;
      const wI = (wTab - VAO) / 2;
      indicadoresDePontos(mt, u).forEach(([r, val, nota], i) =>
        d.indicador({ x: MARGEM_X + (i % 2) * (wI + VAO), y: yI + Math.floor(i / 2) * (ALT_INDICADOR + VAO), largura: wI, altura: ALT_INDICADOR }, r, val, nota),
      );
      d.y = y0 + altBloco;
      d.marcarFundo();
      return;
    }
    d.garantir(d.alturaSecao() + 30);
    d.y = d.secao('6. RESULTADOS OBTIDOS');
    d.tabela({ colunas: [0.22, 0.21, 0.18, 0.21, 0.18].map((f) => f * LARGURA), linhas: linhasTab });
  } else {
    d.garantir(d.alturaSecao() + 30);
    d.y = d.secao('6. RESULTADOS OBTIDOS');
    const vao = 5;
    const meia = (LARGURA - vao) / 2;
    const col = [meia * 0.36, meia * 0.34, meia * 0.3];
    const vazioVao: Celula = { paragrafos: [] };
    const cab = () => ['VALOR CONVENCIONAL', 'VALOR NOMINAL', 'ERRO'].map(rotulo);
    const a = res.crescente.filter((l) => !vazia(l));
    const b = res.decrescente.filter((l) => !vazia(l));
    const tres = (l: ResultadoLinha | undefined) => [forte(l?.vc ?? ''), valor(l?.vi ?? ''), erro(l?.erro ?? '')];
    d.tabela({
      colunas: [...col, vao, ...col],
      vaos: [3],
      linhas: [
        { cabecalho: true, celulas: [tituloRes(`SENTIDO CRESCENTE (${u})`, 3), vazioVao, tituloRes(`SENTIDO DECRESCENTE (${u})`, 3)] },
        { cabecalho: true, celulas: [...cab(), vazioVao, ...cab()] },
        ...Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ celulas: [...tres(a[i]), vazioVao, ...tres(b[i])] })),
        { celulas: [notaIncerteza('', res.incertezaC, res.coefC, 3), vazioVao, notaIncerteza('', res.incertezaD, res.coefD, 3, comoSeCalcula)] },
      ],
    });
  }
  if (!mt) return;
  const altG = 34;
  d.y += VAO;
  d.garantir(ALT_INDICADOR + VAO + altG);
  const wI = (LARGURA - 3 * VAO) / 4;
  indicadoresDePontos(mt, u).forEach(([r, val, nota], i) =>
    d.indicador({ x: MARGEM_X + i * (wI + VAO), y: d.y, largura: wI, altura: ALT_INDICADOR }, r, val, nota),
  );
  d.y += ALT_INDICADOR + VAO;
  const wG = (LARGURA - VAO) / 2;
  graficoCurva(d.pdf, { x: MARGEM_X, y: d.y, largura: wG, altura: altG }, mt, u);
  graficoErros(d.pdf, { x: MARGEM_X + wG + VAO, y: d.y, largura: wG, altura: altG }, mt, u);
  d.y += altG;
  d.marcarFundo();
}

/** Válvula: as três pressões, a régua que as compara e os dois desvios. */
function desenharResultadosPsv(d: Desenhista, res: Extract<ResultadosCertificado, { tipo: 'psv' }>): void {
  const u = res.unidade ? ` (${res.unidade})` : '';
  const grande = (t: string): Celula => ({ paragrafos: [{ trechos: [{ texto: t, negrito: true }], tamanho: 12, cor: COR_CERT.destaque }], pad: { x: 1, y: 1.2 } });
  d.tabela({
    colunas: [1, 1, 1].map((f) => (f * LARGURA) / 3),
    linhas: [
      { cabecalho: true, celulas: [`PRESSÃO DE ABERTURA${u}`, `PRESSÃO DE AJUSTE${u}`, `FECHAMENTO${u}`].map((t) => ({ ...rotulo(t), fundo: COR_CERT.fundoTituloResultado })) },
      { celulas: [grande(res.abertura), grande(res.ajuste), grande(res.fechamento)] },
      { celulas: [notaIncerteza('', res.incerteza, res.coef, 3)] },
    ],
  });
  const mp = metrologiaPsv(res.abertura, res.ajuste, res.fechamento);
  if (!mp) return;
  const alt = 34;
  d.y += VAO;
  d.garantir(alt);
  const wI = 56;
  const wG = LARGURA - wI - VAO;
  graficoRegua(
    d.pdf,
    { x: MARGEM_X, y: d.y, largura: wG, altura: alt },
    'Pressões do ensaio',
    [
      { rotulo: 'Ajuste', valor: mp.ajuste, cor: COR_GRAFICO.tinta },
      { rotulo: 'Abertura', valor: mp.abertura, cor: COR_GRAFICO.crescente },
      ...(mp.fechamento === null ? [] : [{ rotulo: 'Fechamento', valor: mp.fechamento, cor: COR_GRAFICO.decrescente }]),
    ],
    res.unidade ?? 'unidade do instrumento',
  );
  const altI = (alt - VAO) / 2;
  const x = MARGEM_X + wG + VAO;
  const sinal = (n: number) => `${n > 0 ? '+' : ''}${fmtBr(n)}%`;
  d.indicador({ x, y: d.y, largura: wI, altura: altI }, 'DESVIO DA ABERTURA', sinal(mp.desvioAbertura), '(abertura − ajuste) ÷ ajuste');
  d.indicador(
    { x, y: d.y + altI + VAO, largura: wI, altura: altI },
    'DIFERENCIAL DE FECHAMENTO',
    mp.diferencialFechamento === null ? NAO_INFORMADO : `${fmtBr(mp.diferencialFechamento)}%`,
    '(ajuste − fechamento) ÷ ajuste',
  );
  d.y += alt;
  d.marcarFundo();
}

/**
 * 23/11/2026 · seção 6 do PRESSOSTATO: set point (com fluido e tempo, quando
 * informados), os ensaios de desarme/rearme e a inspeção visual dos nove itens.
 * Mesmas células e cores das tabelas da PSV.
 */
function desenharResultadosPressostato(
  d: Desenhista,
  res: Extract<ResultadosCertificado, { tipo: 'pressostato' | 'termostato' }>,
): void {
  const u = res.unidade ? ` (${res.unidade})` : '';
  // 24/11/2026 · termostato: o mesmo certificado, em temperatura.
  const grandeza = res.tipo === 'termostato' ? 'TEMPERATURA' : 'PRESSÃO';

  // (a) range (= set point) · diferencial · fluido · tempo — o "Range" e o
  // "Diferencial" do modelo do engenheiro parceiro.
  const cab: Celula[] = [rotulo(`RANGE — SET POINT${u}`), rotulo(`DIFERENCIAL${u}`)];
  const val: Celula[] = [valor(res.range), valor(res.diferencial)];
  if (res.fluido !== null) {
    cab.push(rotulo('FLUIDO DE ENSAIO'));
    val.push(valor(res.fluido));
  }
  if (res.tempoMin !== null) {
    cab.push(rotulo('TEMPO DE ENSAIO (MIN)'));
    val.push(valor(res.tempoMin));
  }
  d.tabela({
    colunas: cab.map(() => LARGURA / cab.length),
    depois: 1.6,
    linhas: [
      { cabecalho: true, celulas: cab },
      { celulas: val },
    ],
  });

  // (b) os ensaios de atuação, com o gráfico ao lado quando as leituras são números
  const lidos = res.ensaios.map((e) => ({ desarme: numeroLido(e.desarme), rearme: numeroLido(e.rearme) }));
  const numericos = lidos.every((e) => e.desarme !== null && e.rearme !== null) ? (lidos as { desarme: number; rearme: number }[]) : null;
  const linhasEns: LinhaTabela[] = [
    {
      cabecalho: true,
      celulas: [rotulo('ENSAIO'), rotulo(`${grandeza} DE DESARME${u}`), rotulo(`${grandeza} DE REARME${u}`)],
    },
    ...res.ensaios.map((e, i) => ({
      celulas: [
        { paragrafos: [{ trechos: [{ texto: `${i + 1}º ENSAIO`, negrito: true }], tamanho: F.rotulo }] } as Celula,
        valor(e.desarme),
        valor(e.rearme),
      ],
    })),
  ];
  const wEns = numericos ? 98 : LARGURA;
  const colEns = [0.22, 0.39, 0.39].map((f) => f * wEns);
  const altEns = Math.max(linhasEns.reduce((a, l) => a + d.alturaLinha(l, colEns), 0), numericos ? 21 : 0);
  d.garantir(altEns);
  const yEns = d.y;
  d.tabela({ colunas: colEns, linhas: linhasEns });
  if (numericos) {
    graficoAtuacao(d.pdf, { x: MARGEM_X + wEns + 4, y: yEns, largura: LARGURA - wEns - 4, altura: altEns }, numeroLido(res.setPoint), numericos);
    d.y = Math.max(d.y, yEns + altEns);
  }
  d.y += 1.6;

  // (c) as características metrológicas (% da amplitude da faixa de indicação)
  d.tabela({
    colunas: [0.3, 0.3, 0.2, 0.2].map((f) => f * LARGURA),
    depois: 1.6,
    linhas: [
      {
        cabecalho: true,
        celulas: [
          {
            colspan: 4,
            fundo: COR_CERT.fundoTituloResultado,
            paragrafos: [{ trechos: [{ texto: TITULO_METROLOGIA, negrito: true }], tamanho: F.rotulo }],
          },
        ],
      },
      {
        cabecalho: true,
        celulas: [
          rotulo('INCERTEZA DA MEDIÇÃO'),
          rotulo('ERRO FIDUCIAL (ÍNDICE DE EXATIDÃO)'),
          rotulo('k'),
          rotulo('VEFF'),
        ],
      },
      {
        celulas: [
          valor(res.metrologia.incerteza),
          valor(res.metrologia.erroFiducial),
          valor(res.metrologia.k),
          valor(res.metrologia.veff),
        ],
      },
    ],
  });

  // (d) inspeção visual — três pares ITEM | CONDIÇÃO por linha, na ordem do relatório de referência
  const porLinha = 3;
  const cond = (t: string): Celula => ({
    paragrafos: [
      {
        trechos: [{ texto: t, negrito: t !== VAZIO }],
        tamanho: F.corpo,
        cor: t === 'APROVADO' ? COR_CERT.aprovado : t === 'REPROVADO' ? COR_CERT.reprovado : COR_CERT.valor,
      },
    ],
  });
  const item = (t: string): Celula => ({
    alinhamento: 'left',
    paragrafos: [{ trechos: [{ texto: t }], tamanho: F.corpo, alinhamento: 'left' }],
  });
  const linhasInsp: LinhaTabela[] = [
    {
      cabecalho: true,
      celulas: [
        {
          colspan: 2 * porLinha,
          fundo: COR_CERT.fundoTituloResultado,
          paragrafos: [{ trechos: [{ texto: 'INSPEÇÃO VISUAL', negrito: true }], tamanho: F.corpo }],
        },
      ],
    },
    {
      cabecalho: true,
      celulas: Array.from({ length: porLinha }, () => [rotulo('ITEM'), rotulo('CONDIÇÃO')]).flat(),
    },
  ];
  for (let i = 0; i < res.inspecao.length; i += porLinha) {
    const celulas: Celula[] = [];
    for (let k = 0; k < porLinha; k++) {
      const l = res.inspecao[i + k];
      celulas.push(l ? item(l.item) : { paragrafos: [] }, l ? cond(l.condicao) : { paragrafos: [] });
    }
    linhasInsp.push({ celulas });
  }
  const terco = LARGURA / porLinha;
  d.tabela({
    colunas: Array.from({ length: porLinha }, () => [terco * 0.55, terco * 0.45]).flat(),
    linhas: linhasInsp,
  });
}

// ── Geração ─────────────────────────────────────────────────────────────────

export interface ResultadoCertificado {
  bytes: Uint8Array;
  paginas: number;
  geometria: GeometriaCertificado;
}

/**
 * O PDF do certificado. Uma passagem só: o layout não depende do total de
 * folhas (o "Página X de Y" vai no rodapé, desenhado por último em cada folha
 * com `setPage`), então não há o que recontar.
 *
 * Datas do PDF fixas, como na emissão raster: o hash depende só do conteúdo.
 */
export async function gerarCertificadoCalibracaoPdf(
  m: ModeloCertificado,
  imagens: ImagensCertificado,
): Promise<ResultadoCertificado> {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  await registrarCarlito(pdf);
  pdf.setProperties({
    title: `Certificado de calibração ${m.numero}`,
    creator: 'NR-13',
    subject: m.titulo,
  });
  pdf.setCreationDate(new Date(0));
  pdf.setFileId('4e5231334345525449464943414430ff'.slice(0, 32));
  const d = new Desenhista(pdf, m, imagens);
  desenhar(d, m, imagens);
  const paginas = pdf.getNumberOfPages();
  return {
    bytes: new Uint8Array(pdf.output('arraybuffer')),
    paginas,
    geometria: {
      paginas,
      limiteConteudo: d.limite,
      topoRodape: d.topoRodape,
      fundoConteudo: Array.from({ length: paginas }, (_, i) => d.fundo[i] ?? 0),
      responsavel: d.resp,
      conclusao: d.conclusao,
    },
  };
}
