import { ler, salvar } from '../../services/storage';
import { excluirPorId, visiveis } from '../../services/colecoes';
import { salvarArquivo, type RefFoto, type FotoArmazenada } from '../../services/fotos';
import type { TipoInstrumento } from './instrumentos';

/**
 * Componentes de calibração do equipamento (válvulas de segurança e manômetros).
 * Como os instrumentos são sempre os mesmos no equipamento, o usuário cadastra
 * UMA vez (com foto opcional) e depois calibra os mesmos componentes a cada
 * inspeção — cada rodada vira um LOTE de calibração, agrupando os certificados.
 *
 * Chaves: nr13_componentes_cal_<TAG> e nr13_lotes_cal_<TAG>.
 */
export interface ComponenteCal {
  id: string;
  /** Fase 2 (D): os seis instrumentos do quadro 7.1.1 — ver `instrumentos.ts`. */
  tipo: TipoInstrumento;
  nome: string;          // ex.: "Manômetro principal", "PSV-01"
  fabricante?: string;
  modelo?: string;
  serie?: string;
  /**
   * ── O QUE NÃO MUDA ENTRE CALIBRAÇÕES (10/09/2026) ──────────────────────
   *
   * A faixa do manômetro, os pontos em que ele é verificado e a pressão de
   * ajuste da válvula são característica do INSTRUMENTO, não da rodada. O
   * formulário de calibração pedia todos eles de novo a cada certificado — e
   * a coluna "valor convencional", que é sempre a mesma sequência de pontos,
   * era redigitada dez vezes por calibração (cinco no sentido crescente,
   * cinco no decrescente).
   *
   * Cadastrados aqui uma vez, viram sugestão em toda calibração seguinte.
   */
  /** Faixa / referência do instrumento — "0 a 10 kgf/cm²". */
  referencia?: string;
  /** Unidade dos pontos e das leituras. */
  unidade?: string;
  /** 31/12/2026 · opcionais, impressos no certificado quando informados. */
  classe?: string;
  valorDivisao?: string;
  resolucao?: string;
  /** Pontos de calibração (valores convencionais), em ordem crescente. */
  pontos?: string[];
  /** Pressão de ajuste da válvula (PSV) — vem da placa dela, não da rodada. */
  pressaoAjuste?: string;
  /**
   * 24/11/2026 · LOCAL / TAG do instrumento na instalação (ex.: "PS1") — o campo
   * "LOCAL" do item calibrado no certificado de pressostato/termostato.
   */
  local?: string;
  /** LEGADO: base64 das fotos gravadas antes de 11/08/2026. Novas nascem ''. */
  foto?: string;
  /**
   * A foto no bucket `inspecao`, em `<org>/componentes/<uuid>.jpg`. É assim que
   * uma foto nova é guardada: o registro leva só esta referência leve.
   *
   * Antes, os 8 componentes de um único equipamento da conta gabriel.dadona
   * somavam 2.518 KB de base64 numa chave só — baixados a cada hidratação para
   * desenhar oito miniaturas de 40px.
   */
  fotoRef?: RefFoto;
  criadoEm: string;
}

/**
 * O que entregar ao `<FotoImg>`: a referência quando existe, o base64 legado
 * quando não, `null` quando o componente não tem foto (a UI mostra o ícone do
 * tipo). Quem exibe não precisa saber onde o arquivo mora.
 */
export function fotoDoComponente(c: ComponenteCal): FotoArmazenada | string | null {
  if (c.fotoRef?.path) return { ref: c.fotoRef };
  return c.foto ? c.foto : null;
}

/** dataURL → bytes, sem passar por string intermediária gigante. */
function dataUrlParaBlob(dataUrl: string): Blob {
  const virgula = dataUrl.indexOf(',');
  const mime = /^data:([^;]+)/.exec(dataUrl)?.[1] ?? 'image/jpeg';
  const bin = atob(dataUrl.slice(virgula + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes as unknown as BlobPart], { type: mime });
}

export interface LoteCal {
  id: string;
  criadoEm: string;      // dd/mm/aaaa — quando o REGISTRO foi feito
  descricao: string;     // ex.: "Calibração inspeção 07/2026"
  /**
   * A data em que a calibração foi EXECUTADA (dd/mm/aaaa).
   *
   * Não é o mesmo que `criadoEm`: lança-se em setembro uma calibração feita em
   * agosto. Ausente = lote anterior a 11/09/2026, e aí `criadoEm` é a única
   * data que ele tem — ver `dataDoLote`.
   */
  data?: string;
  /**
   * Os ids dos componentes que ESTE lote cobre.
   *
   * O lote não guardava isso: o accordion renderizava todos os componentes do
   * equipamento e o "2/2" comparava com o parque de HOJE. Cadastrar um
   * manômetro novo fazia todo lote antigo "Completo" voltar a "Em andamento",
   * retroativamente, sem nada ter mudado naqueles lotes.
   *
   * Ausente = lote legado, que de fato não sabe o que cobria: `itensDoLote`
   * devolve todos os componentes, que é exatamente o comportamento antigo.
   */
  itens?: string[];
  /** Relatório (meta.codigo) a que o lote inteiro está vinculado. */
  relatorioId?: string;
  /** Fila: o próximo relatório salvo deste equipamento captura o lote. */
  vincularProximoRelatorio?: boolean;
}

const chaveComp = (tag: string) => `nr13_componentes_cal_${tag}`;
const chaveLotes = (tag: string) => `nr13_lotes_cal_${tag}`;

/**
 * As listas COMO ESTÃO, tombstones inclusive — é o que os ESCRITORES usam.
 * Gravar de volta a visão filtrada apagaria a marca de exclusão, e o item
 * ressuscitaria no próximo merge com um aparelho que ainda o tem.
 */
function componentesBrutos(tag: string): ComponenteCal[] {
  return ler<ComponenteCal[]>(chaveComp(tag)) ?? [];
}

function lotesBrutos(tag: string): LoteCal[] {
  return ler<LoteCal[]>(chaveLotes(tag)) ?? [];
}

export function listarComponentes(tag: string): ComponenteCal[] {
  // `visiveis` é a porta ÚNICA do tombstone (services/colecoes.ts).
  return visiveis(componentesBrutos(tag));
}

export async function salvarComponente(tag: string, comp: ComponenteCal): Promise<void> {
  let final = comp;

  if (comp.fotoRef?.path) {
    // Já está no bucket. O `foto` que a tela porventura carregue é só o que ela
    // resolveu para exibir — zerado aqui para o peso não voltar ao app_storage.
    final = { ...comp, foto: '' };
  } else if (comp.foto?.startsWith('data:')) {
    try {
      const ref = await salvarArquivo(dataUrlParaBlob(comp.foto), 'componentes', 'jpg', 'image/jpeg');
      final = { ...comp, foto: '', fotoRef: ref };
    } catch {
      // Sem organização ativa ou cofre indisponível: grava o base64 como antes.
      // Pesado, porém salvo — perder a foto que o usuário acabou de tirar é o
      // único desfecho inaceitável aqui.
      final = comp;
    }
  }

  const lista = componentesBrutos(tag);
  const i = lista.findIndex((c) => c.id === final.id);
  if (i >= 0) lista[i] = final;
  else lista.push(final);
  await salvar(chaveComp(tag), lista);
}

export async function excluirComponente(tag: string, id: string): Promise<void> {
  await salvar(chaveComp(tag), excluirPorId(componentesBrutos(tag), id));
}

export function listarLotes(tag: string): LoteCal[] {
  return visiveis(lotesBrutos(tag));
}

export async function criarLote(tag: string, descricao?: string): Promise<LoteCal> {
  const lotes = lotesBrutos(tag);
  const agora = new Date();
  const lote: LoteCal = {
    id: `lote-${Date.now()}`,
    criadoEm: agora.toLocaleDateString('pt-BR'),
    descricao: descricao?.trim() || `Lote de calibração — ${agora.toLocaleDateString('pt-BR')}`,
  };
  lotes.unshift(lote);
  await salvar(chaveLotes(tag), lotes);
  return lote;
}

export async function excluirLote(tag: string, id: string): Promise<void> {
  await salvar(chaveLotes(tag), excluirPorId(lotesBrutos(tag), id));
}

export async function salvarLote(tag: string, lote: LoteCal): Promise<void> {
  const lotes = lotesBrutos(tag);
  const i = lotes.findIndex((l) => l.id === lote.id);
  if (i >= 0) lotes[i] = lote;
  else lotes.unshift(lote);
  await salvar(chaveLotes(tag), lotes);
}

/**
 * Captura os lotes marcados "vincular ao próximo relatório": recebem o id do
 * relatório recém-salvo e saem da fila. Chamado por salvarHistorico() em Relatórios.
 */
export async function vincularLotesPendentes(tag: string, relatorioId: string): Promise<void> {
  const lotes = lotesBrutos(tag);
  let mudou = false;
  for (const l of lotes) {
    if (l.vincularProximoRelatorio) {
      l.relatorioId = relatorioId;
      l.vincularProximoRelatorio = false;
      mudou = true;
    }
  }
  if (mudou) await salvar(chaveLotes(tag), lotes);
}

/**
 * Validades derivadas dos lotes vinculados, por relatório: menor dataProxCalibracao
 * por tipo de componente (psv → válvula, manômetro → manômetro). Vários lotes no
 * mesmo relatório: vale a menor data entre todos (o que vence primeiro).
 */
export function validadesPorRelatorio(tag: string): Map<string, { valvula?: string; manometro?: string }> {
  const mapa = new Map<string, { valvula?: string; manometro?: string }>();
  const lotes = listarLotes(tag).filter((l) => l.relatorioId);
  if (lotes.length === 0) return mapa;
  // Rascunho não dá validade a relatório nenhum (19/09/2026).
  const cals = visiveis(
    ler<Array<{ loteId?: string; tipo: TipoInstrumento; dataProxCalibracao?: string; status?: string }>>(
      `nr13_calibracoes_${tag}`,
    ) ?? [],
  ).filter((c) => c.status !== 'rascunho');
  const ts = (d: string) => {
    const p = d.split('/');
    return p.length === 3 ? new Date(Number(p[2]), Number(p[1]) - 1, Number(p[0])).getTime() : NaN;
  };
  for (const lote of lotes) {
    const relId = lote.relatorioId!;
    const atual = mapa.get(relId) ?? {};
    for (const cal of cals) {
      if (cal.loteId !== lote.id || !cal.dataProxCalibracao) continue;
      // O histórico tem duas colunas (válvula, manômetro): os outros instrumentos
      // não entram nelas — pô-los em 'manômetro' afirmaria uma validade que não é dele.
      if (cal.tipo !== 'psv' && cal.tipo !== 'manometro') continue;
      const campo = cal.tipo === 'psv' ? 'valvula' : 'manometro';
      const antiga = atual[campo];
      if (!antiga || (!isNaN(ts(cal.dataProxCalibracao)) && ts(cal.dataProxCalibracao) < ts(antiga))) {
        atual[campo] = cal.dataProxCalibracao;
      }
    }
    mapa.set(relId, atual);
  }
  return mapa;
}
