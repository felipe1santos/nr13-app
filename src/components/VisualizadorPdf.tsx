import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { baixarArtefato, chaveDoArtefato, type PdfArtefato } from '../features/relatorios/artefatoRelatorio';
import { useAnotacoesDoDocumento } from '../features/relatorios/anotacoes/contexto';
import BarraAnotacoes from '../features/relatorios/anotacoes/BarraAnotacoes';
import CamadaAnotacoes from '../features/relatorios/anotacoes/CamadaAnotacoes';
import { Icone } from './Icone';

/**
 * Onde a barra do visualizador é desenhada (redesign Forja Compacto, 25/10/2026).
 *
 * `undefined` (o padrão): logo acima do documento, como sempre — Portal,
 * Prontuários e Certificados não mudam. Um elemento: a barra vai para DENTRO
 * dele por portal, e é assim que o Relatórios junta "voltar + título + páginas +
 * zoom + ações" numa linha só, sem duplicar o estado de página e zoom, que
 * continua morando aqui. `null`: o elemento ainda não montou — não desenha a
 * barra em lugar nenhum por um quadro, em vez de piscar no lugar antigo.
 */
type DestinoBarra = HTMLElement | null | undefined;

/**
 * Mostra o PDF ARQUIVADO de um documento finalizado.
 *
 * POR QUE ISTO EXISTE: um relatório finalizado não pode ser remontado a partir
 * dos templates e dos dados vivos. Enquanto era assim, editar a ficha do
 * equipamento mudava documento assinado, e no Portal do Cliente bastava abrir o
 * DevTools, remover a trava de somente-leitura, trocar "Aprovado" por
 * "Reprovado" e clicar em Baixar PDF — o arquivo saía do domínio oficial, com a
 * logo e a assinatura do engenheiro, adulterado.
 *
 * Aqui não existe DOM do documento para adulterar: o que se vê, o que se imprime
 * e o que se baixa são o MESMO arquivo, byte a byte, o que subiu no dia da
 * emissão.
 *
 * O blob vem do cofre local antes do bucket (`baixarArtefato`), então documento
 * já aberto uma vez abre offline e sem gastar egress.
 *
 * ## Fase 12B · por que deixou de ser um `<iframe>`
 *
 * O `<iframe src={blob}>` entrega a página ao leitor de PDF do NAVEGADOR, e ali
 * o app não manda em nada: a coluna de miniaturas abre por conta própria e come
 * um terço da largura, a barra de ferramentas dele soma altura à barra do app, e
 * os parâmetros de abertura (`#navpanes=0`, `#toolbar=0`) são convenção da
 * Adobe que cada navegador implementa como quer — e nenhum garante entre
 * versões. Forçar aquilo por CSS seria pior: o conteúdo é de outra origem e não
 * há folha de estilo que o alcance.
 *
 * Então o desenho passou a ser nosso: **pdf.js** (que o projeto JÁ usa para
 * rasterizar certificados na impressão) desenha as páginas em `<canvas>`, e o
 * app decide o que aparece — miniaturas FECHADAS por padrão, uma barra de uma
 * linha e o documento ocupando o resto.
 *
 * **Viewer ≠ gerador.** Nada aqui produz PDF: só desenha na tela os bytes que
 * vieram do `pdfRef`. Nenhum gerador novo entrou no projeto, e o pdf.js já
 * estava nas dependências.
 *
 * Se o pdf.js falhar (ambiente sem worker, arquivo que ele recusa), a tela cai
 * no `<iframe>` de antes em vez de ficar em branco — pior visual, mesmo
 * documento.
 */
export default function VisualizadorPdf({
  artefato,
  nomeArquivo,
  onErro,
  barraEm,
  selo,
}: {
  artefato: PdfArtefato;
  nomeArquivo: string;
  onErro?: (mensagem: string) => void;
  barraEm?: DestinoBarra;
  /** Troca "Documento arquivado" por um dado do próprio arquivo (emissão, SHA). */
  selo?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'falhou'>('carregando');
  const urlRef = useRef<string | null>(null);
  // CUSTO: os chamadores montam `artefato` no render (objeto novo a cada render) e passam
  // `onErro` inline. Com eles nas deps, todo toast/estado do pai BAIXAVA O PDF DE NOVO
  // (egress do bucket). O efeito depende só da IDENTIDADE do arquivo (path + sha256).
  const chave = chaveDoArtefato(artefato);
  const artefatoRef = useRef(artefato);
  const onErroRef = useRef(onErro);
  // Layout effect roda antes do efeito do download: as refs já têm o valor do render atual.
  useLayoutEffect(() => {
    artefatoRef.current = artefato;
    onErroRef.current = onErro;
  });

  useEffect(() => {
    let vivo = true;
    const onErro = onErroRef.current;
    setEstado('carregando');
    void baixarArtefato(artefatoRef.current)
      .then(async (blob) => {
        if (!vivo) return;
        if (!blob) {
          setEstado('falhou');
          onErro?.('Não foi possível abrir o PDF deste documento. Verifique a conexão.');
          return;
        }
        const objeto = URL.createObjectURL(blob);
        urlRef.current = objeto;
        // O ArrayBuffer alimenta o pdf.js; o object URL serve "Abrir em outra
        // aba" e o `<iframe>` de fallback. Os dois saem do MESMO blob.
        const buf = await blob.arrayBuffer();
        if (!vivo) return;
        setBytes(buf);
        setUrl(objeto);
        setEstado('pronto');
      })
      .catch(() => {
        if (!vivo) return;
        setEstado('falhou');
        onErro?.('Não foi possível abrir o PDF deste documento.');
      });
    return () => {
      vivo = false;
      // O object URL segura o blob na memória até ser revogado.
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [chave]);

  if (estado === 'carregando') {
    return <div className="vpdf-aviso">Abrindo o documento...</div>;
  }
  if (estado === 'falhou' || !url) {
    return <div className="vpdf-aviso vpdf-aviso-erro">Não foi possível abrir o PDF deste documento.</div>;
  }

  return <QuadroPdf url={url} bytes={bytes} nomeArquivo={nomeArquivo} paginas={artefato.paginas} barraEm={barraEm} selo={selo} />;
}

/**
 * 13D · o MESMO visualizador, para bytes que ainda não são um artefato.
 *
 * A prévia do relatório em edição é um PDF que existe só na memória: não tem
 * `pdfRef`, não tem SHA, não está no cofre. Mostrá-la num `<iframe src=blob>`
 * traria de volta exatamente o que a 12B tirou — a barra do leitor do navegador
 * somada à do app e a coluna de miniaturas abrindo sozinha, comendo um terço da
 * largura.
 *
 * `extras` entram DENTRO da barra do visualizador; é o que mantém a promessa de
 * **uma única barra horizontal**, em vez de uma fileira de botões nossa em cima
 * da dele. `selo` troca "Documento arquivado" pelo aviso que a prévia precisa
 * dar — ela não é o documento emitido, e isso não pode ficar subentendido.
 */
export function VisualizadorPdfBytes({
  bytes,
  nomeArquivo,
  paginas,
  extras,
  selo,
  sobreposicao,
  irParaPonto,
  barraEm,
  seloCurto,
}: {
  bytes: Uint8Array;
  nomeArquivo: string;
  paginas: number;
  extras?: ReactNode;
  selo?: string;
  /** Ver `QuadroPdf`. */
  seloCurto?: string;
  /** Ver `DestinoBarra`. */
  barraEm?: DestinoBarra;
  /**
   * 13D-bis · a camada de EDIÇÃO sobre a página desenhada.
   *
   * O visualizador não sabe o que são campos: ele entrega o número da página e
   * o tamanho em pixels com que a desenhou, e quem chamou decide o que pôr por
   * cima. É assim que a edição fica em React, sem transformar o canvas nem o
   * `textLayer` do pdf.js em `contenteditable`.
   */
  sobreposicao?: (pagina: number, largura: number, altura: number) => ReactNode;
  /**
   * 09/09/2026 · levar a vista até UM PONTO do documento.
   *
   * Não basta abrir a página: a barra "o que falta revisar" aponta para um
   * campo, e o campo pode estar no pé de uma folha A4. `fracaoY` é a posição
   * vertical dele DENTRO da página (0 = topo, 1 = pé), e o visualizador é quem
   * sabe converter isso em pixels, porque só ele sabe a escala com que
   * desenhou.
   *
   * `pedido` muda a cada clique — inclusive no MESMO campo. Sem ele, clicar
   * duas vezes na mesma pendência não faria nada na segunda.
   */
  irParaPonto?: { pagina: number; fracaoY: number; pedido: number };
}) {
  // Cópia própria: o pdf.js pode ficar dono do buffer que recebe, e quem chamou
  // continua com os bytes dele para baixar ou finalizar.
  const buf = useMemo(() => bytes.slice().buffer as ArrayBuffer, [bytes]);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const objeto = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
    setUrl(objeto);
    return () => URL.revokeObjectURL(objeto);
  }, [buf]);

  if (!url) return <div className="vpdf-aviso">Preparando o documento…</div>;
  return (
    <QuadroPdf
      url={url}
      bytes={buf}
      nomeArquivo={nomeArquivo}
      paginas={paginas}
      extras={extras}
      selo={selo}
      sobreposicao={sobreposicao}
      irParaPonto={irParaPonto}
      barraEm={barraEm}
      seloCurto={seloCurto}
    />
  );
}

/** Uma página desenhada; `null` enquanto ainda não entrou na tela. */
type Pagina = { numero: number; largura: number; altura: number };

function QuadroPdf({
  url,
  bytes,
  nomeArquivo,
  paginas: paginasDoRegistro,
  extras,
  selo = 'Documento arquivado',
  seloCurto = 'Arquivado',
  sobreposicao,
  irParaPonto,
  barraEm,
}: {
  url: string;
  bytes: ArrayBuffer | null;
  barraEm?: DestinoBarra;
  /** O selo na barra compacta; o texto inteiro fica na dica. */
  seloCurto?: string;
  nomeArquivo: string;
  extras?: ReactNode;
  selo?: string;
  sobreposicao?: (pagina: number, largura: number, altura: number) => ReactNode;
  /** Ver `VisualizadorPdfBytes`: levar a vista até um ponto do documento. */
  irParaPonto?: { pagina: number; fracaoY: number; pedido: number };
  paginas: number;
}) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [zoom, setZoom] = useState(1);
  const [atual, setAtual] = useState(1);
  // FECHADO por padrão — é o pedido, e é o que devolve a largura ao documento.
  const [miniaturas, setMiniaturas] = useState(false);
  const [semPdfJs, setSemPdfJs] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const [larguraArea, setLarguraArea] = useState(0);
  // Anotações (texto / desenho) só existem onde a tela que abriu o documento
  // as provê — hoje, o documento do Relatórios. Sem contexto, nada muda.
  const anot = useAnotacoesDoDocumento();

  // Carrega o documento no pdf.js. Import DINÂMICO: o visualizador só pesa
  // quando alguém abre um documento — a mesma escolha do printService.
  useEffect(() => {
    if (!bytes) return;
    let vivo = true;
    let tarefa: { destroy: () => void } | null = null;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        // `slice()`: o pdf.js assume a posse do buffer, e sem a cópia o mesmo
        // ArrayBuffer não poderia ser reaproveitado numa segunda montagem.
        const t = pdfjs.getDocument({ data: bytes.slice(0) });
        tarefa = t as unknown as { destroy: () => void };
        const d = (await t.promise) as unknown as PdfDoc;
        if (!vivo) return;
        const lista: Pagina[] = [];
        for (let n = 1; n <= d.numPages; n += 1) {
          const p = await d.getPage(n);
          const v = p.getViewport({ scale: 1 });
          lista.push({ numero: n, largura: v.width, altura: v.height });
          if (!vivo) return;
        }
        setDoc(d);
        setPaginas(lista);
      } catch (e) {
        console.error('pdf.js indisponível — caindo no leitor do navegador.', e);
        if (vivo) setSemPdfJs(true);
      }
    })();
    return () => {
      vivo = false;
      try {
        tarefa?.destroy();
      } catch {
        /* destruir um documento já descartado não é erro que interesse */
      }
    };
  }, [bytes]);

  // Largura disponível → escala "ajustar à largura", que é o estado inicial pedido.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const medir = () => setLarguraArea(el.clientWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc, miniaturas]);

  /**
   * A escala de UMA página. Por página, e não uma só para o documento inteiro:
   * um relatório leva anexado o PDF do certificado do padrão, que vem do
   * laboratório em outro tamanho de folha. Com uma escala única, tirada da
   * primeira página, esses anexos sairiam maiores que a área e criariam
   * rolagem horizontal — ou seriam espremidos pelo `max-width`, e aí o desenho
   * mentiria sobre a proporção da folha.
   */
  const escalaDe = useCallback(
    (larguraPagina: number) => {
      if (!larguraArea || !larguraPagina) return zoom;
      // −24px: a folga lateral do container. Sem ela a página encosta na barra
      // de rolagem e o navegador cria rolagem HORIZONTAL na página inteira.
      return Math.max(0.15, ((larguraArea - 24) / larguraPagina) * zoom);
    },
    [larguraArea, zoom],
  );

  const aoRolar = useCallback(() => {
    const el = areaRef.current;
    if (!el) return;
    const alvo = el.scrollTop + el.clientHeight * 0.35;
    const filhos = Array.from(el.querySelectorAll<HTMLElement>('[data-pagina]'));
    for (const f of filhos) {
      if (f.offsetTop + f.offsetHeight >= alvo) {
        setAtual(Number(f.dataset.pagina));
        return;
      }
    }
  }, []);

  /**
   * Rola até o ponto pedido. O campo fica a 28% do topo da área — bem dentro do
   * campo de visão, e não colado na borda, que é onde o olho não o encontra.
   */
  useEffect(() => {
    if (!irParaPonto) return;
    const el = areaRef.current;
    if (!el) return;
    const folha = el.querySelector<HTMLElement>(`[data-pagina="${irParaPonto.pagina}"]`);
    if (!folha) return;
    const dentro = folha.offsetHeight * Math.max(0, Math.min(1, irParaPonto.fracaoY));
    const topo = folha.offsetTop + dentro - el.clientHeight * 0.28;
    el.scrollTo({ top: Math.max(0, topo), behavior: 'smooth' });
    // `paginas.length`: enquanto o pdf.js não montou as folhas não há aonde ir,
    // e o pedido é reexecutado quando elas aparecem.
  }, [irParaPonto, paginas.length]);

  function irPara(n: number) {
    const el = areaRef.current;
    const alvo = el?.querySelector<HTMLElement>(`[data-pagina="${n}"]`);
    if (el && alvo) el.scrollTo({ top: alvo.offsetTop - 8, behavior: 'smooth' });
  }

  const total = paginas.length || paginasDoRegistro || 0;

  const barra = (
      <div className="vpdf-barra no-print">
        {extras}
        {anot && !semPdfJs && <BarraAnotacoes estado={anot} />}
        {/* `vpdf-nucleo`: página e zoom. Na barra única do Relatórios eles vêm
            ANTES dos extras (CSS `order`), para não serem os que rolam para
            fora da vista. `vpdf-rotulo`: texto que a barra compacta esconde,
            deixando o ícone — o nome continua no aria-label. */}
        {!semPdfJs && (
          <button
            type="button"
            // `vpdf-alterna`: aceso (azul sólido, ícone branco) enquanto as
            // miniaturas estão abertas — ver anotacoes.css.
            className={`vpdf-btn vpdf-nucleo vpdf-alterna${miniaturas ? ' is-ativo' : ''}`}
            onClick={() => setMiniaturas((v) => !v)}
            aria-pressed={miniaturas}
            aria-label="Páginas"
            title={miniaturas ? 'Esconder as miniaturas das páginas' : 'Mostrar as miniaturas das páginas'}
          >
            <Icone nome="paineis" tam={14} />
            <span className="vpdf-rotulo"> Páginas</span>
          </button>
        )}
        {!semPdfJs && total > 0 && (
          <span className="vpdf-contador vpdf-nucleo">
            {atual} / {total}
          </span>
        )}
        {!semPdfJs && (
          <span className="vpdf-zoom vpdf-nucleo">
            <button type="button" className="vpdf-btn" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))} title="Diminuir">
              −
            </button>
            <button type="button" className="vpdf-btn" onClick={() => setZoom(1)} title="Ajustar à largura">
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className="vpdf-btn" onClick={() => setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))} title="Aumentar">
              +
            </button>
          </span>
        )}
        <span
          className="vpdf-selo"
          title={selo === 'Documento arquivado' ? 'Este documento não é remontado: são os bytes arquivados na emissão.' : selo}
        >
          <span className="vpdf-selo-longo">{selo}</span>
          <span className="vpdf-selo-curto" aria-hidden="true">{seloCurto ?? selo}</span>
        </span>
        <button
          type="button"
          className="vpdf-btn vpdf-btn-aba"
          onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
          aria-label="Abrir em outra aba"
          title="Abrir em outra aba"
        >
          <span className="vpdf-ic" aria-hidden="true">↗</span>
          <span className="vpdf-rotulo">Abrir em outra aba</span>
        </button>
      </div>
  );

  return (
    <div className="vpdf">
      {barraEm === undefined ? barra : barraEm ? createPortal(barra, barraEm) : null}

      {semPdfJs ? (
        // Fallback: o leitor do navegador. Os parâmetros são um PEDIDO — cada
        // navegador atende o que quer —, então eles nunca foram o plano A.
        <iframe title={nomeArquivo} src={`${url}#view=FitH&navpanes=0`} className="vpdf-iframe" />
      ) : (
        <div className={`vpdf-corpo${miniaturas ? ' com-miniaturas' : ''}`}>
          {miniaturas && (
            <nav className="vpdf-miniaturas" aria-label="Páginas do documento">
              {paginas.map((p) => (
                <button key={p.numero} type="button" className={`vpdf-mini${p.numero === atual ? ' is-ativo' : ''}`} onClick={() => irPara(p.numero)}>
                  <PaginaCanvas doc={doc} numero={p.numero} escala={110 / p.largura} />
                  <span>{p.numero}</span>
                </button>
              ))}
            </nav>
          )}
          <div className="vpdf-area" ref={areaRef} onScroll={aoRolar}>
            {paginas.map((p) => (
              <div
                key={p.numero}
                data-pagina={p.numero}
                className="vpdf-folha"
                style={{ width: Math.round(p.largura * escalaDe(p.largura)), height: Math.round(p.altura * escalaDe(p.largura)) }}
              >
                <PaginaCanvas doc={doc} numero={p.numero} escala={escalaDe(p.largura)} />
                {sobreposicao?.(
                  p.numero,
                  Math.round(p.largura * escalaDe(p.largura)),
                  Math.round(p.altura * escalaDe(p.largura)),
                )}
                {anot && (
                  <CamadaAnotacoes
                    pagina={p.numero}
                    largura={Math.round(p.largura * escalaDe(p.largura))}
                    altura={Math.round(p.altura * escalaDe(p.largura))}
                    estado={anot}
                  />
                )}
              </div>
            ))}
            {paginas.length === 0 && <div className="vpdf-aviso">Preparando as páginas…</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Uma página em `<canvas>`, desenhada só quando entra (ou quase entra) na tela.
 *
 * Sem essa preguiça, abrir um relatório de 22 folhas rasterizadas desenharia as
 * 22 de uma vez — segundos de tela travada para mostrar a primeira.
 */
function PaginaCanvas({ doc, numero, escala }: { doc: PdfDoc | null; numero: number; escala: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || visivel) return;
    const io = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          setVisivel(true);
          io.disconnect();
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visivel]);

  useEffect(() => {
    if (!doc || !visivel) return;
    const canvas = ref.current;
    if (!canvas) return;
    let vivo = true;
    let tarefa: { cancel: () => void } | null = null;
    (async () => {
      const pagina = await doc.getPage(numero);
      if (!vivo) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2); // 2× já satisfaz tela retina; 3× só gasta memória
      const viewport = pagina.getViewport({ scale: escala * dpr });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      // v6 do pdf.js recebe o CANVAS, não o contexto — é a mesma chamada do
      // `printService`, e passar `canvasContext` aqui seria uma segunda forma
      // de fazer a mesma coisa, pronta para divergir na próxima atualização.
      const t = pagina.render({ canvas, viewport });
      tarefa = t as unknown as { cancel: () => void };
      try {
        await t.promise;
      } catch {
        /* render cancelado por zoom/desmontagem — não é falha */
      }
    })();
    return () => {
      vivo = false;
      try {
        tarefa?.cancel();
      } catch {
        /* idem */
      }
    };
  }, [doc, numero, escala, visivel]);

  return <canvas ref={ref} className="vpdf-canvas" />;
}

/** O pouco que este arquivo usa do pdf.js — evita `any` espalhado. */
interface PdfDoc {
  numPages: number;
  getPage: (n: number) => Promise<{
    getViewport: (o: { scale: number }) => { width: number; height: number };
    render: (o: { canvas: HTMLCanvasElement; viewport: unknown }) => { promise: Promise<void>; cancel: () => void };
  }>;
}

/**
 * Baixa o arquivo arquivado com o nome do documento.
 *
 * Não regenera nada: é o mesmo arquivo que está no bucket. Regenerar produziria
 * um PDF com os dados de HOJE e ainda por cima com hash diferente do que ficou
 * registrado na emissão.
 */
export async function baixarPdfArquivado(artefato: PdfArtefato, nomeArquivo: string): Promise<boolean> {
  const blob = await baixarArtefato(artefato);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/**
 * 13E · o papel e o arquivo de um documento **em edição**.
 *
 * Sem os 27 iframes não há o que rasterizar: a prévia do rascunho passa a sair
 * dos bytes do mesmo gerador da emissão. É a MESMA mecânica do arquivado (abrir
 * o PDF e deixar o leitor imprimir), com uma diferença que não pode se perder —
 * aqui não existe `pdfRef`, não existe SHA oficial e nada é arquivado. É
 * pré-visualização, e a tela diz isso com essas palavras.
 */
export function abrirPdfEmAba(bytes: Uint8Array): boolean {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }));
  const janela = window.open(url, '_blank', 'noopener,noreferrer');
  if (!janela) {
    URL.revokeObjectURL(url);
    return false;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/** Baixa bytes gerados agora (rascunho). Não publica nem arquiva nada. */
export function baixarPdfDeBytes(bytes: Uint8Array, nomeArquivo: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Abre o arquivo arquivado numa aba, onde o usuário usa a impressão do próprio leitor. */
export async function imprimirPdfArquivado(artefato: PdfArtefato): Promise<boolean> {
  const blob = await baixarArtefato(artefato);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const janela = window.open(url, '_blank', 'noopener,noreferrer');
  if (!janela) {
    URL.revokeObjectURL(url);
    return false;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
