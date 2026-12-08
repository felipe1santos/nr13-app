import type { jsPDF } from 'jspdf';
import { FAMILIA } from './carlito';
import { pedacosComSubscrito } from './latexMemorial';
import {
  origemDoValor,
  resolverValor,
  type MapaOverrides,
} from '../overridesRelatorio';
import type { OrigemValor, Override } from '../overridesRelatorio';
import {
  BORDA_FINA,
  CAIXA,
  PT,
  COR,
  CORPO,
  FONTE,
  LIMITE_CORPO,
  alturaLinha,
} from './documentoA4';
import { AZUL_PRONTUARIO, cabecalho, cabecalhoProntuario, foto, rodape, type DadosCabecalho } from './primitivas';
import type { FormulaDesenhavel } from './formulaMatematica';

/**
 * Fase 11 · o motor do documento — quem sabe QUANDO virar a folha.
 *
 * ## O defeito que ele conserta
 *
 * O piloto desenhava com um `y` solto: cada folha era montada à mão e o autor do
 * código garantia, no olho, que o conteúdo cabia. Funciona com 5 folhas de
 * conteúdo conhecido; com 21 folhas e uma tabela de checklist que muda de
 * tamanho conforme a inspeção, não funciona — a tabela simplesmente passa do fim
 * do papel, sem erro nenhum. Era o problema P3 do piloto.
 *
 * Aqui o cursor é do DOCUMENTO. Todo bloco pergunta se cabe antes de desenhar; a
 * tabela quebra POR LINHA e repete o cabeçalho na folha seguinte, que é o que
 * uma tabela impressa precisa fazer para continuar legível.
 *
 * ## Duas passagens, e o motivo
 *
 * "Página X de Y" exige saber o total antes de escrever a primeira folha. O
 * `putTotalPages` do jsPDF faz substituição de texto no fluxo da página — e não
 * é confiável com fonte CID embutida, que é justamente o nosso caso. Então o
 * documento é gerado DUAS VEZES: a primeira só para contar, a segunda para
 * valer. Custa ~70 ms e não tem armadilha.
 */
export class Documento {
  readonly pdf: jsPDF;
  private readonly cab: DadosCabecalho;
  private readonly total: number;
  private pagina = 0;
  private cursor = 0;

  /**
   * 13D · o MODO do documento.
   *
   * `preview` é o mesmo desenho do `final` — mesmo layout, mesmos dados, mesma
   * paginação — com UMA diferença: célula de valor sem dado sai com fundo
   * amarelo-claro, para o revisor ver o que falta.
   *
   * O amarelo é derivado do conteúdo, nunca gravado, e não existe no `final`.
   * É a mesma regra da 12B, agora dentro do gerador em vez de dentro do iframe.
   */
  private readonly modo: ModoDocumento;

  /**
   * 13D-bis · os overrides DESTE relatório.
   *
   * O gerador resolve o valor na hora de desenhar — automático, manual ou
   * deliberadamente vazio —, então prévia e PDF final saem do MESMO caminho.
   * Um resolvedor à parte, aplicado só na prévia, deixaria o documento emitido
   * diferente do que foi aprovado, que é exatamente o que esta fase evita.
   */
  private readonly overrides: MapaOverrides;
  /** As caixas dos campos editáveis desenhados — a prévia constrói a UI com elas. */
  private readonly campos: CampoEditavel[] = [];

  /** O que a 1ª passagem mediu de sobra em cada seção elástica. */
  private readonly respiro: RespiroMedido;
  private secaoElastica: string | null = null;
  private extraPorLinha = 0;
  private linhasElasticas = 0;
  /** Em que folha DA SEÇÃO o cursor está (1 = a primeira). */
  private folhaDaSecao = 0;
  /** Quantas linhas esticáveis já saíram na folha atual da seção. */
  private linhasNaFolhaAtual = 0;

  constructor(
    pdf: jsPDF,
    cab: DadosCabecalho,
    total: number,
    modo: ModoDocumento = 'final',
    overrides: MapaOverrides = {},
    respiro: RespiroMedido = {},
  ) {
    this.pdf = pdf;
    this.cab = cab;
    this.total = total;
    this.modo = modo;
    this.overrides = overrides;
    this.respiro = respiro;
  }

  /**
   * 22/10/2026 · o número que o CABEÇALHO imprime para a folha `p` deste
   * documento. Ausente = `p`. Existe para o relatório de caldeira, que insere
   * anexos (certificados, prontuário de fabricação, ART) NO MEIO do arquivo,
   * na ordem da referência: a folha que vem depois deles tem de dizer o número
   * que ela terá no arquivo final.
   */
  numeroDaPagina?: (p: number) => number;

  /**
   * Cobalto · o TÍTULO DA FOLHA do prontuário ("Identificação", "Dados
   * técnicos"…). Quem abre a folha o define antes de `novaFolha()`; a folha de
   * continuação herda o mesmo título. Ignorado no relatório.
   */
  tituloFolha = '';

  /** Onde começa cada seção do prontuário — a lista lateral da prévia. */
  readonly marcos: { titulo: string; pagina: number }[] = [];

  /** O documento é o prontuário no desenho do protótipo? */
  get ehProntuario(): boolean {
    return this.cab.estilo === 'prontuario';
  }

  /** Os campos editáveis desta geração, na ordem em que foram desenhados. */
  get editaveis(): CampoEditavel[] {
    return this.campos;
  }

  /**
   * Para quem desenha FORA de `tabela`/`texto` — hoje a placa reconstruída,
   * amanhã qualquer bloco novo do gate das 21 folhas: resolve o override e
   * registra a caixa clicável, sem precisar virar tabela para ser editável.
   */
  campoLivre(
    id: string,
    rotulo: string,
    auto: string,
    caixa: { x: number; y: number; larg: number; alt: number },
  ): string {
    const valor = this.resolver(id, auto);
    const t = valor.trim();
    this.anotarCampo(id, rotulo, auto, valor, false, caixa, 'texto', this.classificar(t === '' || t === '—' || t === '-'));
    return valor;
  }

  /**
   * A classificação do campo, no MESMO ponto que decide o amarelo.
   *
   * `vazio` é a condição que pinta o amarelo na prévia; `opcional` diz que
   * esse vazio é aceitável. Manter as duas juntas aqui é o que impede a barra
   * lateral de discordar do documento.
   */
  private classificar(vazio: boolean, opcional = false): Pendencia {
    if (!vazio) return 'nenhuma';
    return opcional ? 'opcional' : 'critica';
  }

  /**
   * O que o campo `id` VAI MOSTRAR — o automático com o override aplicado —,
   * sem registrar nada. Para quem precisa derivar um valor de outros campos
   * editáveis (o resultado de não conformidade do exame visual sai das marcas
   * que a folha realmente imprime, inclusive as corrigidas no documento).
   */
  valorEfetivo(id: string, auto: string): string {
    return this.resolver(id, auto);
  }

  /**
   * O override CRU daquele campo, ou `undefined`.
   *
   * Existe porque o quadro 7.1.1 precisa decidir se a linha aparece ANTES de
   * desenhá-la: uma linha sem instrumento declarado some, mas não se o
   * engenheiro escreveu algo nela à mão (22/09/2026). `valorEfetivo` não serve
   * para isso — ele já devolve o automático quando não há override, e a
   * pergunta aqui é justamente "houve override?".
   */
  overrideDe(id: string): Override | undefined {
    return this.overrides[id];
  }

  /** O texto que a célula/parágrafo deve mostrar, já com o override aplicado. */
  private resolver(id: string | undefined, auto: string): string {
    if (!id) return auto;
    return resolverValor(auto, this.overrides[id]) ?? '';
  }

  /**
   * Registra uma área clicável do documento.
   *
   * Público porque nem todo campo nasce de uma tabela: a placa de
   * identificação é desenhada à mão e precisa registrar a SUA área — é o que
   * permite trocá-la clicando nela, dentro do documento, em vez de por um
   * botão na barra do topo.
   */
  anotarCampo(
    id: string,
    rotulo: string,
    auto: string,
    valor: string,
    multilinha: boolean,
    caixa: { x: number; y: number; larg: number; alt: number },
    tipo: 'texto' | 'imagem' = 'texto',
    pendencia: Pendencia = 'nenhuma',
  ): void {
    this.campos.push({
      id,
      rotulo,
      pendencia,
      tipo,
      auto,
      valor,
      origem: origemDoValor(this.overrides[id]),
      multilinha,
      pagina: this.pagina,
      ...caixa,
    });
  }

  /**
   * Bloco 1 · UMA ÁREA DE IMAGEM do documento (foto de capa, logo, placa).
   *
   * Com imagem: desenha em `contain`, centralizada, sem distorcer — a mesma
   * primitiva das fotos de inspeção.
   *
   * Sem imagem: em `preview`, o retângulo sai com o amarelo-claro e a legenda
   * de convite; no documento FINAL sai apenas o fio cinza da referência
   * (`.foto-capa:not(.tem-img) { border: .4pt solid #cfcfcf }`) — nunca o
   * amarelo, nunca a legenda.
   *
   * A caixa é registrada como campo editável do tipo `imagem`: é assim que a
   * prévia consegue pôr o clique EM CIMA da área, sem botão distante no topo.
   */
  areaImagem(opcoes: {
    id: string;
    rotulo: string;
    dataUrl: string | null;
    proporcao?: number;
    altura: number;
    x?: number;
    largura?: number;
    convite?: string;
  }): void {
    const x = opcoes.x ?? CAIXA.x;
    const largura = opcoes.largura ?? CAIXA.largura;
    this.garantirEspaco(opcoes.altura);
    const y = this.cursor;

    if (opcoes.dataUrl) {
      foto(this.pdf, opcoes.dataUrl, { x, y, largura, altura: opcoes.altura }, opcoes.proporcao);
    } else {
      const vazioNaPrevia = this.modo === 'preview';
      this.pdf.setDrawColor(vazioNaPrevia ? '#c9bd7a' : COR.bordaFoto);
      this.pdf.setLineWidth(vazioNaPrevia ? BORDA_FINA : 0.4 * (25.4 / 72));
      if (vazioNaPrevia) {
        this.pdf.setFillColor(AMARELO_PREVIA);
        this.pdf.rect(x, y, largura, opcoes.altura, 'FD');
        this.pdf.setFont(FAMILIA, 'normal');
        this.pdf.setFontSize(FONTE.nota);
        this.pdf.setTextColor('#8a7a2e');
        this.pdf.text(opcoes.convite ?? 'Clique para adicionar a imagem', x + largura / 2, y + opcoes.altura / 2, {
          align: 'center',
        });
      } else {
        this.pdf.rect(x, y, largura, opcoes.altura);
      }
    }

    this.anotarCampo(
      opcoes.id,
      opcoes.rotulo,
      opcoes.dataUrl ? '(imagem)' : '',
      opcoes.dataUrl ? '(imagem)' : '',
      false,
      { x, y, larg: largura, alt: opcoes.altura },
      'imagem',
      this.classificar(!opcoes.dataUrl),
    );
    this.cursor = y + opcoes.altura;
  }

  /**
   * Um bloco de texto livre que ocupa o que RESTA da folha.
   *
   * A referência reserva um retângulo grande para observações no pé de várias
   * folhas; imprimir uma linha só deixava um terço de página em branco — foi o
   * que o dono viu na folha de categorização de risco. O bloco tem altura
   * mínima (nunca vira uma tira) e é campo editável como qualquer outro.
   *
   * ## `auto` — o que o SISTEMA já sabe (06/09/2026)
   *
   * O bloco nascia SEMPRE vazio: o valor automático estava fixado em `''`
   * dentro do método. Quatro campos que o inspetor preenche em campo caíam aqui
   * e desapareciam do documento sem erro nenhum — os comentários sobre a
   * documentação, as observações gerais dos exames externo e interno e as
   * observações do ultrassom. O usuário digitava no celular e o relatório saía
   * com a caixa em branco.
   *
   * Passar `auto` mantém o bloco no lugar e faz o que ele já fazia quando não
   * há fonte (nascer vazio e amarelo na prévia), sem perder o que existe. O
   * override manual continua vencendo, e `branco` continua apagando.
   */
  blocoAteOFim(
    id: string,
    rotulo: string,
    titulo?: string,
    minAltura = 22,
    maxAltura = 48,
    auto = '',
    /** mm reservados no pé da folha (23/11/2026: os quadradinhos do sumário). */
    reservaPe = 0,
  ): void {
    if (titulo) this.secao(titulo);
    // O bloco NUNCA abre folha nova. Ele é o último elemento da folha, e a
    // sobra que ele ocupa foi medida na 1ª passagem: se o respiro consumir
    // parte dela, o bloco encolhe — se ele pulasse de página, a 2ª passagem
    // teria mais folhas que a contagem e o rodapé diria "de 10" num documento
    // de 11 (medido no prontuário em 06/09/2026).
    // Teto: uma caixa de observações de meia página é tão feia quanto o vazio
    // que ela veio substituir. O espaço que sobra além do teto é distribuído
    // pelas tabelas da folha (`alturaMinima`), não empilhado aqui.
    const disponivel = LIMITE_CORPO - reservaPe - this.cursor;
    // Altura: o que sobrou, com teto. O `minAltura` é uma INTENÇÃO, não uma
    // exigência — sobrando menos que ele, o bloco fica menor em vez de mudar
    // a paginação. Menos de 6 mm não vira caixa nenhuma.
    const altura = disponivel < 6 ? 0 : Math.min(maxAltura, Math.max(Math.min(minAltura, disponivel), disponivel));
    if (altura === 0) {
      // Sem espaço: o campo continua existindo (o override é por id, não por
      // caixa), mas nada é desenhado no pé da folha.
      const semEspaco = this.resolver(id, auto);
      this.anotarCampo(id, rotulo, auto, semEspaco, true, { x: CAIXA.x, y: this.cursor, larg: CAIXA.largura, alt: 0 }, 'texto', this.classificar(semEspaco.trim() === ''));
      return;
    }
    const y = this.cursor;
    const valor = this.resolver(id, auto);

    const vazio = valor.trim() === '';
    this.pdf.setDrawColor(COR.bordaTabela);
    this.pdf.setLineWidth(BORDA_FINA);
    if (vazio && this.modo === 'preview') {
      this.pdf.setFillColor(AMARELO_PREVIA);
      this.pdf.rect(CAIXA.x, y, CAIXA.largura, altura, 'FD');
    } else {
      this.pdf.rect(CAIXA.x, y, CAIXA.largura, altura);
    }

    if (!vazio) {
      this.pdf.setFont(FAMILIA, 'normal');
      this.pdf.setFontSize(FONTE.tabela);
      this.pdf.setTextColor(COR.valor);
      const linhas = this.pdf.splitTextToSize(valor, CAIXA.largura - 4) as string[];
      let cy = y + 1.4;
      for (const l of linhas) {
        if (cy + alturaLinha(FONTE.tabela) > y + altura) break;
        this.pdf.text(l, CAIXA.x + 2, cy + alturaLinha(FONTE.tabela) * 0.78);
        cy += alturaLinha(FONTE.tabela);
      }
    }

    this.anotarCampo(id, rotulo, auto, valor, true, { x: CAIXA.x, y, larg: CAIXA.largura, alt: altura }, 'texto', this.classificar(vazio));
    this.cursor = y + altura;
  }

  /**
   * O RESPIRO de uma seção — como uma folha deixa de terminar no meio do papel
   * sem virar uma caixa vazia gigante.
   *
   * A folha de verificação da documentação e a de ultrassom têm conteúdo curto
   * e fixo: sobravam oito, dez centímetros no pé. Encher isso com um bloco em
   * branco troca um defeito por outro; o certo é dar o espaço ao CONTEÚDO.
   *
   * O gerador já desenha o documento duas vezes (o "Página X de Y" precisa do
   * total antes da primeira folha). A 1ª passagem MEDE quanto sobrou em cada
   * seção elástica e quantas linhas poderiam crescer; a 2ª distribui essa
   * sobra entre elas. Nenhuma passagem nova foi criada.
   *
   * O fator 0,9 é o que impede a distribuição de empurrar conteúdo para uma
   * folha a mais — o que faria a 2ª passagem ter mais páginas que a contagem
   * da 1ª, e o rodapé mentir. O teto por linha existe pelo mesmo motivo e
   * porque uma linha de 2 cm não fica melhor, fica estranha.
   */
  abrirSecaoElastica(chave: string): void {
    this.secaoElastica = chave;
    this.linhasElasticas = 0;
    this.folhaDaSecao = 1;
    this.linhasNaFolhaAtual = 0;
    const medido = this.respiro[chave];
    const util = medido ? Math.max(0, medido.sobra - RESERVA_RESPIRO) : 0;
    this.extraPorLinha = medido && medido.linhas > 0 ? Math.min(TETO_RESPIRO_LINHA, util / medido.linhas) : 0;
  }

  /**
   * Avisado quando uma seção elástica fecha. Quem escuta é a 1ª passagem do
   * gerador, que guarda a medida para a 2ª distribuir.
   */
  aoFecharSecaoElastica: ((m: { chave: string; sobra: number; linhas: number; folhaFinal: number }) => void) | null = null;

  /** Fecha a seção e ANOTA o que sobrou nela — só a 1ª passagem usa isto. */
  fecharSecaoElastica(): { chave: string; sobra: number; linhas: number; folhaFinal: number } | null {
    if (this.secaoElastica === null) return null;
    const medida = {
      chave: this.secaoElastica,
      sobra: Math.max(0, LIMITE_CORPO - this.cursor),
      // Só as linhas da ÚLTIMA folha dividem a sobra dela.
      linhas: this.linhasNaFolhaAtual,
      folhaFinal: this.folhaDaSecao,
    };
    this.secaoElastica = null;
    this.extraPorLinha = 0;
    this.linhasElasticas = 0;
    this.folhaDaSecao = 0;
    this.linhasNaFolhaAtual = 0;
    this.aoFecharSecaoElastica?.(medida);
    return medida;
  }

  get paginaAtual(): number {
    return this.pagina;
  }

  get y(): number {
    return this.cursor;
  }

  set y(v: number) {
    this.cursor = v;
  }

  private fundoDaCelula(cel: CelulaDoc): string {
    if (this.ehProntuario && cel.rotulo && !cel.destaque) return '#F6F7F9';
    return corDeFundo(cel, this.modo);
  }

  /** Abre uma folha nova, com cabeçalho e rodapé, e devolve o cursor ao topo. */
  novaFolha(): void {
    // Explícito: depois de uma prancha DEITADA, `addPage()` repetiria o formato dela.
    if (this.pagina > 0) this.pdf.addPage('a4', 'p');
    this.pagina++;
    if (this.secaoElastica !== null) {
      this.folhaDaSecao++;
      this.linhasNaFolhaAtual = 0;
    }
    if (this.ehProntuario) {
      cabecalhoProntuario(
        { pdf: this.pdf, cabecalho: this.cab },
        this.numeroDaPagina ? this.numeroDaPagina(this.pagina) : this.pagina,
        this.total,
        this.tituloFolha || 'Prontuário do equipamento',
      );
    } else {
      cabecalho(
        { pdf: this.pdf, cabecalho: this.cab },
        this.numeroDaPagina ? this.numeroDaPagina(this.pagina) : this.pagina,
        this.total,
        this.modo === 'preview',
      );
    }
    rodape({ pdf: this.pdf, cabecalho: this.cab });
    this.cursor = CORPO.y;

    // A área da logo é clicável em TODAS as folhas (Bloco 1.1): o revisor pode
    // estar na folha 9 quando percebe que a logo falta, e obrigá-lo a voltar à
    // capa para corrigir seria esconder a ação onde ele não está. Todas as
    // entradas têm o mesmo id, então abrem o mesmo editor e produzem UM override.
    {
      this.anotarCampo(
        'cabecalho.logo',
        'Logo da empresa',
        this.cab.logo ? '(imagem)' : '',
        this.cab.logo ? '(imagem)' : '',
        false,
        { x: CAIXA.x, y: CAIXA.y, larg: 50, alt: 14 },
        'imagem',
        this.classificar(!this.cab.logo),
      );
    }
  }

  /**
   * 07/12/2026 · uma folha DEITADA (A4 paisagem) desenhada inteira por quem
   * chama — a prancha do croqui, com moldura própria e sem o cabeçalho das
   * folhas em pé. Depois dela, a próxima seção abre folha nova, em pé
   * (`novaFolha` pede A4 retrato explicitamente).
   */
  folhaPaisagem(desenhar: (pdf: jsPDF, rotuloFolha: string) => void): void {
    this.pdf.addPage('a4', 'l');
    // Documento que COMEÇA pela prancha: a 1ª página (em pé, criada com o PDF)
    // dá lugar à deitada.
    if (this.pagina === 0) this.pdf.deletePage(1);
    this.pagina++;
    const n = this.numeroDaPagina ? this.numeroDaPagina(this.pagina) : this.pagina;
    desenhar(this.pdf, this.total > 0 ? `Folha ${n} de ${this.total}` : `Folha ${n}`);
    this.cursor = LIMITE_CORPO;
  }

  /** Quanto ainda cabe nesta folha. */
  get espacoRestante(): number {
    return LIMITE_CORPO - this.cursor;
  }

  /**
   * Garante espaço para um bloco. Vira a folha se não couber.
   *
   * Devolve `true` quando virou — quem desenha tabela usa isso para repetir o
   * cabeçalho dela.
   */
  garantirEspaco(altura: number): boolean {
    if (this.cursor + altura <= LIMITE_CORPO) return false;
    this.novaFolha();
    return true;
  }

  // ── Blocos ────────────────────────────────────────────────────────────────

  texto(
    conteudoAuto: string,
    opcoes: {
      tamanho?: number;
      negrito?: boolean;
      italico?: boolean;
      cor?: string;
      alinhamento?: 'left' | 'center' | 'right';
      x?: number;
      largura?: number;
      espacoAntes?: number;
      /** 13D-bis · torna o parágrafo editável, com este identificador. */
      id?: string;
      rotuloCampo?: string;
    } = {},
  ): void {
    // O parágrafo editável mostra o override; sem override, o texto de origem.
    // Um bloco resolvido para vazio ainda ocupa a caixa mínima de uma linha —
    // sem isso o campo apagado ficaria sem área clicável para ser desfeito.
    const conteudo = this.resolver(opcoes.id, conteudoAuto);
    const inicioY = this.cursor + (opcoes.espacoAntes ?? 0);
    const paginaInicio = this.pagina;
    const tamanho = opcoes.tamanho ?? FONTE.base;
    const largura = opcoes.largura ?? CAIXA.largura;
    const estilo = opcoes.negrito
      ? opcoes.italico
        ? 'bolditalic'
        : 'bold'
      : opcoes.italico
        ? 'italic'
        : 'normal';

    this.pdf.setFont(FAMILIA, estilo);
    this.pdf.setFontSize(tamanho);
    const linhas = this.pdf.splitTextToSize(conteudo, largura) as string[];
    const passo = alturaLinha(tamanho);

    this.cursor += opcoes.espacoAntes ?? 0;
    this.pdf.setTextColor(opcoes.cor ?? COR.texto);

    // Quebra o PARÁGRAFO entre folhas, linha a linha: um texto longo de
    // observações não pode sumir por não caber inteiro.
    for (const linha of linhas) {
      this.garantirEspaco(passo);
      const x =
        opcoes.alinhamento === 'center'
          ? (opcoes.x ?? CAIXA.x) + largura / 2
          : opcoes.alinhamento === 'right'
            ? (opcoes.x ?? CAIXA.x) + largura
            : (opcoes.x ?? CAIXA.x);
      this.pdf.text(linha, x, this.cursor + passo * 0.78, { align: opcoes.alinhamento ?? 'left' });
      this.cursor += passo;
      // `setTextColor`/`setFont` sobrevivem à troca de página, mas o cursor não.
      this.pdf.setFont(FAMILIA, estilo);
      this.pdf.setFontSize(tamanho);
      this.pdf.setTextColor(opcoes.cor ?? COR.texto);
    }

    if (opcoes.id) {
      // Um parágrafo que atravessou a folha tem duas caixas possíveis; a que
      // vale é a da folha onde ele COMEÇOU — é onde o revisor clicou.
      const alturaBloco =
        this.pagina === paginaInicio ? Math.max(passo, this.cursor - inicioY) : LIMITE_CORPO - inicioY;
      this.anotarCampo(
        opcoes.id,
        opcoes.rotuloCampo ?? opcoes.id,
        conteudoAuto,
        conteudo,
        true,
        { x: opcoes.x ?? CAIXA.x, y: inicioY, larg: largura, alt: alturaBloco },
        'texto',
        this.classificar(conteudo.trim() === ''),
      );
      // A página do registro é a do início do parágrafo.
      this.campos[this.campos.length - 1].pagina = paginaInicio;
    }
  }

  /**
   * Bloco 1.1 · a FÓRMULA desenhada como equação.
   *
   * Numerador em cima, traço no meio, denominador embaixo — tudo em texto e
   * linha VETORIAIS, selecionáveis e nítidos em qualquer zoom. Rasterizar a
   * fórmula como imagem devolveria ao documento o problema que a Fase 11
   * inteira existiu para resolver.
   *
   * A expressão vem pronta de `prepararFormula`, que só reformata o que o motor
   * do memorial gravou. Este método não conhece engenharia: ele desenha.
   */
  /**
   * A largura que um texto ocupa quando os `_{...}` viram subscrito.
   *
   * Medir com `getTextWidth` do texto cru contaria as chaves e o sublinhado, e
   * a fração sairia descentralizada — o traço mais largo que o numerador de um
   * lado e cortando o denominador do outro.
   */
  private larguraComSubscrito(texto: string, tamanho: number): number {
    let largura = 0;
    for (const p of pedacosComSubscrito(texto)) {
      this.pdf.setFontSize(p.subscrito ? tamanho * 0.72 : tamanho);
      largura += this.pdf.getTextWidth(p.texto);
    }
    this.pdf.setFontSize(tamanho);
    return largura;
  }

  /** Escreve o texto com os `_{...}` desenhados como índice de verdade. */
  private textoComSubscrito(texto: string, x: number, linhaBase: number, tamanho: number): number {
    let cx = x;
    for (const p of pedacosComSubscrito(texto)) {
      this.pdf.setFontSize(p.subscrito ? tamanho * 0.72 : tamanho);
      const y = p.subscrito ? linhaBase + tamanho * PT * 0.28 : linhaBase;
      this.pdf.text(p.texto, cx, y);
      cx += this.pdf.getTextWidth(p.texto);
    }
    this.pdf.setFontSize(tamanho);
    return cx - x;
  }

  formula(f: FormulaDesenhavel, opcoes: { tamanho?: number; espacoAntes?: number } = {}): void {
    const tamanho = opcoes.tamanho ?? FONTE.tabela + 0.5;
    const passo = alturaLinha(tamanho);
    const altura = f.numerador ? passo * 2.4 : passo * 1.2;
    this.cursor += opcoes.espacoAntes ?? 1.5;
    this.garantirEspaco(altura);

    this.pdf.setFont(FAMILIA, 'normal');
    this.pdf.setFontSize(tamanho);
    this.pdf.setTextColor(COR.texto);

    const meio = this.cursor + altura / 2;
    let x = CAIXA.x + 4;

    if (f.lhs) {
      this.pdf.setFont(FAMILIA, 'bold');
      const largura = this.textoComSubscrito(f.lhs, x, meio + tamanho * PT * 0.35, tamanho);
      this.pdf.text(' =', x + largura, meio + tamanho * PT * 0.35);
      x += largura + this.pdf.getTextWidth(' =') + 2.5;
      this.pdf.setFont(FAMILIA, 'normal');
    }

    if (f.numerador && f.denominador) {
      const larguraNum = this.larguraComSubscrito(f.numerador, tamanho);
      const larguraDen = this.larguraComSubscrito(f.denominador, tamanho);
      const larguraTraco = Math.max(larguraNum, larguraDen) + 3;
      this.textoComSubscrito(f.numerador, x + (larguraTraco - larguraNum) / 2, meio - passo * 0.35, tamanho);
      this.pdf.setDrawColor(COR.texto);
      this.pdf.setLineWidth(BORDA_FINA);
      this.pdf.line(x, meio, x + larguraTraco, meio);
      this.textoComSubscrito(f.denominador, x + (larguraTraco - larguraDen) / 2, meio + passo * 0.95, tamanho);
    } else if (f.expressao) {
      this.textoComSubscrito(f.expressao, x, meio + tamanho * PT * 0.35, tamanho);
    }

    this.cursor += altura;
  }

  /**
   * Cobalto · título de seção do PRONTUÁRIO — texto, sem caixa: é o `h3` do
   * protótipo. `nivel` 1 substitui o banner; 2, a faixa.
   */
  private tituloSecaoProntuario(conteudo: string, nivel: 1 | 2): void {
    const tamanho = nivel === 1 ? 11.5 : 9.5;
    const altura = alturaLinha(tamanho);
    this.garantirEspaco(altura + 8);
    if (this.cursor > CORPO.y) this.cursor += nivel === 1 ? 4.2 : 2.8;
    this.pdf.setFont(FAMILIA, 'bold');
    this.pdf.setFontSize(tamanho);
    this.pdf.setTextColor(nivel === 1 ? '#1A1A1A' : '#3A3F47');
    const frase = fraseProntuario(conteudo);
    if (nivel === 1) this.marcos.push({ titulo: frase.replace(/^\d+\.\s*/, ''), pagina: this.pagina });
    this.pdf.text(frase, CAIXA.x, this.cursor + altura * 0.78);
    this.cursor += altura + (nivel === 1 ? 1.6 : 1.1);
  }

  banner(conteudo: string): void {
    if (this.ehProntuario) {
      this.tituloSecaoProntuario(conteudo, 1);
      return;
    }
    const altura = alturaLinha(FONTE.banner) + 1.4;
    this.garantirEspaco(altura + 6); // banner órfão no pé da folha é ruído
    // `margin: 3mm 0 1.2mm` na referência. O respiro DE CIMA estava faltando, e
    // é ele que separa o banner da seção anterior — sem ele os blocos colavam.
    // No topo da folha não se aplica: lá quem manda é a margem do papel.
    if (this.cursor > CORPO.y) this.cursor += 3;
    this.pdf.setFillColor(COR.fundoCabecalhoTabela);
    this.pdf.setDrawColor(COR.texto);
    this.pdf.setLineWidth(BORDA_FINA);
    this.pdf.rect(CAIXA.x, this.cursor, CAIXA.largura, altura, 'FD');
    this.pdf.setFont(FAMILIA, 'bold');
    this.pdf.setFontSize(FONTE.banner);
    this.pdf.setTextColor(COR.texto);
    this.pdf.text(conteudo, CAIXA.x + CAIXA.largura / 2, this.cursor + altura * 0.72, { align: 'center' });
    this.cursor += altura + 1.2;
  }

  faixa(conteudo: string): void {
    if (this.ehProntuario) {
      this.tituloSecaoProntuario(conteudo, 2);
      return;
    }
    const altura = alturaLinha(FONTE.faixa) + 1.4;
    this.garantirEspaco(altura + 8);
    // `margin: 2.4mm 0 0` na referência. Estava a cargo do chamador (`doc.y +=
    // 2.4`), e só 2 dos 27 pontos faziam — o resto saía colado. Margem é
    // atributo do elemento, não tarefa de quem o usa.
    if (this.cursor > CORPO.y) this.cursor += 2.4;
    this.pdf.setFillColor(COR.fundoRotulo);
    this.pdf.setDrawColor(COR.bordaTabela);
    this.pdf.setLineWidth(BORDA_FINA);
    this.pdf.rect(CAIXA.x, this.cursor, CAIXA.largura, altura, 'FD');
    this.pdf.setFont(FAMILIA, 'bold');
    this.pdf.setFontSize(FONTE.faixa);
    this.pdf.setTextColor(COR.texto);
    this.pdf.text(conteudo, CAIXA.x + 2, this.cursor + altura * 0.74);
    this.cursor += altura;
  }

  /**
   * Uma faixa dentro de uma CAIXA — usada quando a folha tem duas colunas.
   *
   * A `faixa` normal ocupa a largura útil inteira, que é o certo para o
   * documento em coluna única. A prancha de croquis do prontuário põe a vista
   * principal ao lado das auxiliares, e cada uma precisa do seu próprio
   * rótulo, do tamanho da sua coluna.
   */
  faixaEm(conteudo: string, caixa: { x: number; largura: number }): void {
    const altura = alturaLinha(FONTE.faixa) + 1.4;
    this.pdf.setFillColor(COR.fundoRotulo);
    this.pdf.setDrawColor(COR.bordaTabela);
    this.pdf.setLineWidth(BORDA_FINA);
    this.pdf.rect(caixa.x, this.cursor, caixa.largura, altura, 'FD');
    this.pdf.setFont(FAMILIA, 'bold');
    this.pdf.setFontSize(FONTE.faixa);
    this.pdf.setTextColor(COR.texto);
    this.pdf.text(conteudo, caixa.x + 2, this.cursor + altura * 0.74);
    this.cursor += altura;
  }

  /**
   * Um bloco de resumo em PÍLULAS — rótulo e valor na mesma linha, cada par
   * dentro da sua própria caixinha de borda fina.
   *
   * ## Por que existe (07/09/2026)
   *
   * A folha de categorização de risco usava `tabela()`: uma grade colada, com
   * borda de 0,6 pt em cada célula, rótulo e valor com o mesmo peso e o mesmo
   * fundo cinza em toda coluna ímpar. Dez campos assim viram uma planilha —
   * tudo com a mesma importância, nada que o olho encontre primeiro. Foi o que
   * o dono recusou.
   *
   * Aqui cada campo é uma caixa independente, separada da vizinha por um vão:
   * o rótulo é pequeno e em caixa alta, o valor vem ao lado em azul, e a borda
   * é um filete claro em vez de uma grade. É o desenho da referência
   * (`5.3.6 CLASSIFICAÇÃO DO VASO`).
   *
   * `destaque` é para os RESULTADOS da seção — classe, grupo, categoria: borda
   * âmbar, fundo creme e valor maior. São três campos entre dez; sem isso eles
   * se perdem no meio das entradas da conta.
   *
   * Continua tudo vetorial e continua tudo editável: cada pílula registra a sua
   * área como campo, igual a uma célula de tabela.
   */
  pilulas(fileiras: PilulaDoc[][], opcoes: { vao?: number } = {}): void {
    const vao = opcoes.vao ?? 2;
    for (const fileira of fileiras) {
      if (fileira.length === 0) continue;
      const alta = fileira.some((p) => p.destaque);
      const altura = alta ? 9.6 : 6.8;
      const tamRotulo = FONTE.nota;
      const tamValor = alta ? FONTE.base : FONTE.tabela;
      this.garantirEspaco(altura + vao);

      const largura = (CAIXA.largura - vao * (fileira.length - 1)) / fileira.length;
      fileira.forEach((p, i) => {
        const x = CAIXA.x + i * (largura + vao);
        const y = this.cursor;
        const valor = this.resolver(p.id, p.valor);
        if (p.id) {
          const t = valor.trim();
          this.anotarCampo(
            p.id,
            p.rotuloCampo ?? p.rotulo,
            p.valor,
            valor,
            false,
            { x, y, larg: largura, alt: altura },
            'texto',
            this.classificar(t === '' || t === '—'),
          );
        }

        const vazio = valor.trim() === '' || valor.trim() === '—';
        this.pdf.setLineWidth(BORDA_FINA);
        this.pdf.setDrawColor(p.destaque ? COR.bordaRealce : COR.filete);
        this.pdf.setFillColor(
          p.destaque ? COR.fundoRealceSuave : vazio && this.modo === 'preview' ? AMARELO_PREVIA : '#ffffff',
        );
        // Cantos arredondados: é o que tira o ar de planilha sem tirar a
        // precisão da caixa. 1,2 mm — a referência usa o mesmo raio discreto.
        this.pdf.roundedRect(x, y, largura, altura, 1.2, 1.2, 'FD');

        this.pdf.setFont(FAMILIA, 'bold');
        this.pdf.setFontSize(tamRotulo);
        this.pdf.setTextColor(COR.texto);
        const rotulo = p.rotulo.toLocaleUpperCase('pt-BR');
        this.pdf.text(rotulo, x + 2.2, y + altura * (alta ? 0.42 : 0.68));

        this.pdf.setFont(FAMILIA, p.destaque ? 'bold' : 'normal');
        this.pdf.setFontSize(tamValor);
        this.pdf.setTextColor(p.destaque ? COR.textoRealce : COR.valor);
        // O valor fica na MESMA linha do rótulo (é o desenho da referência) —
        // exceto no destaque, onde ele desce para uma segunda linha e ganha
        // corpo, porque ali o valor é a resposta e o rótulo é só a legenda.
        if (p.destaque) {
          this.pdf.text(valor.trim() || '—', x + 2.2, y + altura * 0.86);
        } else {
          const larguraRotulo = (this.pdf.getStringUnitWidth(rotulo) * tamRotulo) / this.pdf.internal.scaleFactor;
          this.pdf.text(valor.trim() || '—', x + 2.2 + larguraRotulo + 2.4, y + altura * 0.68);
        }
      });
      this.cursor += altura + vao;
    }
    this.cursor -= vao;
  }

  secao(conteudo: string): void {
    this.texto(conteudo, { tamanho: FONTE.secao, negrito: true, espacoAntes: 3.4 });
  }

  /**
   * Tabela que QUEBRA entre folhas, repetindo o cabeçalho.
   *
   * Mede cada linha antes de desenhar (a altura é a da célula mais alta) e,
   * quando a próxima não cabe, vira a folha e redesenha o cabeçalho — sem
   * isso, a continuação vira um bloco de números sem título.
   */
  tabela(opcoes: {
    colunas: number[];
    cabecalho?: string[];
    linhas: CelulaDoc[][];
    compacta?: boolean;
    /**
     * A linha desta tabela participa do RESPIRO da seção: ela pode crescer
     * para a folha não terminar no meio do papel. Ver `abrirSecaoElastica`.
     */
    esticavel?: boolean;
    /**
     * Piso da altura de cada linha, em mm.
     *
     * Existe para a folha ocupar o papel: a de categorização de risco tem
     * conteúdo fixo e curto, e terminava aos dois terços da página, com um
     * vazio no pé. Esticar as linhas distribui esse espaço pelo conteúdo, em
     * vez de empurrá-lo todo para um retângulo em branco no fim.
     */
    alturaMinima?: number;
    /**
     * Centraliza o texto na ALTURA da linha (23/11/2026). Só faz diferença
     * quando a linha é mais alta que o texto (`alturaMinima`); sem ela, o texto
     * fica no topo, como sempre — o sumário da caldeira, com linhas altas para
     * ocupar a folha, ficava com o texto grudado na borda de cima.
     */
    centroVertical?: boolean;
  }): void {
    const tamanho = opcoes.compacta ? FONTE.tabelaCompacta : FONTE.tabela;
    const padX = 1.4;
    const padY = opcoes.compacta ? 0.45 : 0.6;
    const larguras = opcoes.colunas.map((f) => f * CAIXA.largura);
    // O cabeçalho QUEBRA em várias linhas quando o título não cabe na coluna.
    // Sem isto, o rótulo era desenhado inteiro a partir do centro da célula e
    // invadia a vizinha: as faixas de P.V. da matriz da NR-13 saíram
    // sobrepostas, ilegíveis, no documento emitido.
    const linhasDoCab = (opcoes.cabecalho ?? []).map((titulo, i) => {
      this.pdf.setFont(FAMILIA, 'bold');
      this.pdf.setFontSize(tamanho);
      return this.pdf.splitTextToSize(titulo, larguras[i] - padX * 2) as string[];
    });
    const maxLinhasCab = linhasDoCab.reduce((n, l) => Math.max(n, l.length), 1);
    const alturaCab = alturaLinha(tamanho) * maxLinhasCab + padY * 2;

    const desenharCabecalho = () => {
      if (!opcoes.cabecalho) return;
      let x = CAIXA.x;
      this.pdf.setLineWidth(BORDA_FINA);
      this.pdf.setDrawColor(this.ehProntuario ? BORDA_PRONTUARIO : COR.bordaTabela);
      for (let i = 0; i < opcoes.cabecalho.length; i++) {
        this.pdf.setFillColor(this.ehProntuario ? '#E7EFF8' : COR.fundoCabecalhoTabela);
        this.pdf.rect(x, this.cursor, larguras[i], alturaCab, 'FD');
        this.pdf.setFont(FAMILIA, 'bold');
        this.pdf.setFontSize(tamanho);
        this.pdf.setTextColor(COR.texto);
        const linhas = linhasDoCab[i];
        // Verticalmente centrado: com uma linha só o resultado é o de sempre.
        let y = this.cursor + padY + (alturaCab - padY * 2 - alturaLinha(tamanho) * linhas.length) / 2;
        for (const l of linhas) {
          this.pdf.text(l, x + larguras[i] / 2, y + alturaLinha(tamanho) * 0.78, { align: 'center' });
          y += alturaLinha(tamanho);
        }
        x += larguras[i];
      }
      this.cursor += alturaCab;
    };

    this.garantirEspaco(alturaCab + alturaLinha(tamanho) * 2);
    desenharCabecalho();

    // 13D-bis: o override é resolvido ANTES da medição. Medir o automático e
    // desenhar o manual daria altura de linha errada — o texto mais longo
    // estouraria a célula que foi medida pelo mais curto.
    for (const linhaAuto of opcoes.linhas) {
      const linha = linhaAuto.map((cel) =>
        cel.id ? { ...cel, texto: this.resolver(cel.id, cel.texto) } : cel,
      );
      // Mede.
      let altura = Math.max(
        alturaLinha(tamanho) + padY * 2,
        opcoes.alturaMinima ?? 0,
      );
      if (opcoes.esticavel && this.secaoElastica !== null) {
        // O crescimento acontece SÓ na última folha da seção — a que tinha
        // espaço sobrando. Esticar as anteriores empurraria conteúdo para
        // frente e a seção ganharia uma folha: foi o que aconteceu na
        // primeira versão, e o rodapé passou a dizer "de 29" num PDF de 30.
        const medido = this.respiro[this.secaoElastica];
        if (!medido || medido.folhaFinal === this.folhaDaSecao) altura += this.extraPorLinha;
        this.linhasElasticas++;
        this.linhasNaFolhaAtual++;
      }
      {
        let i = 0;
        for (const cel of linha) {
          const span = cel.colspan ?? 1;
          const larg = larguras.slice(i, i + span).reduce((a, b) => a + b, 0) - padX * 2;
          // NEGRITO é mais largo. Medir a quebra com a fonte normal e desenhar
          // em negrito fazia o rótulo passar do fim da célula e ser cortado —
          // "PRODUTO P.V. PARA RISCO (MPa ×" saiu assim no documento emitido.
          this.pdf.setFont(FAMILIA, negritoDaCelula(cel) ? 'bold' : 'normal');
          this.pdf.setFontSize(tamanho);
          const n = (this.pdf.splitTextToSize(cel.texto, larg) as string[]).length;
          altura = Math.max(altura, alturaLinha(tamanho) * Math.max(1, n) + padY * 2);
          i += span;
        }
      }

      if (this.garantirEspaco(altura)) desenharCabecalho();

      // Uma linha "que ainda não existe": todas as células de valor dela estão
      // vazias. A conta é da linha JÁ RESOLVIDA (com os overrides aplicados), e
      // não do que a folha declarou — senão a recomendação que o usuário acabou
      // de escrever continuaria contando como linha em branco.
      const linhaEmBranco =
        linha.some((c) => c.linhaOpcional) && linha.filter((c) => c.valor).every((c) => celulaVazia(c));

      let x = CAIXA.x;
      let i = 0;
      for (let k = 0; k < linha.length; k++) {
        const cel = linha[k];
        const span = cel.colspan ?? 1;
        const larg = larguras.slice(i, i + span).reduce((a, b) => a + b, 0);
        if (cel.id) {
          this.anotarCampo(
            cel.id,
            cel.rotuloCampo ?? linhaAuto[k]?.rotuloCampo ?? cel.id,
            linhaAuto[k]?.texto ?? cel.texto,
            cel.texto,
            !!cel.multilinha,
            { x, y: this.cursor, larg, alt: altura },
            'texto',
            // MESMA função que decide o amarelo: `corDeFundo` chama `celulaVazia`.
            // `linhaOpcional`: linha inteira em branco não é pendência — ver o
            // campo em `CelulaDoc`.
            this.classificar(celulaVazia(cel), cel.opcional || (!!cel.linhaOpcional && linhaEmBranco)),
          );
        }
        this.pdf.setLineWidth(BORDA_FINA);
        this.pdf.setDrawColor(this.ehProntuario ? BORDA_PRONTUARIO : COR.bordaTabela);
        this.pdf.setFillColor(this.fundoDaCelula(cel));
        this.pdf.rect(x, this.cursor, larg, altura, 'FD');

        this.pdf.setFont(FAMILIA, negritoDaCelula(cel) ? 'bold' : 'normal');
        this.pdf.setFontSize(tamanho);
        this.pdf.setTextColor(
          cel.destaque === 'abaixo'
            ? COR.textoAbaixoMinima
            : cel.destaque === 'maior'
            ? COR.textoMaiorEspessura
            : cel.destaque === 'menor'
              ? COR.textoMenorEspessura
              : cel.valor
                ? this.ehProntuario
                  ? '#222222'
                  : COR.valor
                : COR.texto,
        );
        const linhasCel = this.pdf.splitTextToSize(cel.texto, larg - padX * 2) as string[];
        let yc = opcoes.centroVertical
          ? this.cursor + Math.max(padY, (altura - alturaLinha(tamanho) * linhasCel.length) / 2)
          : this.cursor + padY;
        for (const l of linhasCel) {
          this.pdf.text(l, cel.centro ? x + larg / 2 : x + padX, yc + alturaLinha(tamanho) * 0.78, {
            align: cel.centro ? 'center' : 'left',
          });
          yc += alturaLinha(tamanho);
        }
        x += larg;
        i += span;
      }
      this.cursor += altura;
    }
  }

  /**
   * Grade de fotos: 4 por folha (§5), e a QUINTA abre folha nova.
   *
   * `aoAbrirFolha` deixa o chamador redesenhar o banner da seção na folha nova —
   * uma folha de registro fotográfico sem título não diz de que exame é.
   */
  fotos(itens: FotoDoc[], aoAbrirFolha?: () => void): void {
    const POR_FOLHA = 4;
    const col = (CAIXA.largura - 4) / 2;
    const altQuadro = 74;
    // Duas linhas de legenda, e não uma (10/09/2026). Ver `legendaEmDuasLinhas`.
    const altLegenda = 9;
    const altBloco = altQuadro + altLegenda + 4;

    for (let i = 0; i < itens.length; i++) {
      const posicao = i % POR_FOLHA;
      if (posicao === 0 && i > 0) {
        this.novaFolha();
        aoAbrirFolha?.();
      }
      const linha = Math.floor(posicao / 2);
      const coluna = posicao % 2;
      if (coluna === 0 && linha > 0) {
        // nada: a segunda fileira usa o mesmo bloco de origem
      }
      const base = this.cursor;
      const x = CAIXA.x + coluna * (col + 4);
      const y = base + linha * altBloco;
      foto(this.pdf, itens[i].dataUrl, { x, y, largura: col, altura: altQuadro }, itens[i].proporcao);
      this.pdf.setFont(FAMILIA, 'normal');
      this.pdf.setFontSize(FONTE.mini);
      this.pdf.setTextColor(COR.texto);
      const linhas = legendaEmDuasLinhas(
        this.pdf.splitTextToSize(itens[i].descricao || '', col) as string[],
      );
      linhas.forEach((texto, n) => {
        this.pdf.text(texto, x + col / 2, y + altQuadro + 3.4 + n * 3.4, { align: 'center' });
      });

      // Depois da última foto da folha, o cursor desce o bloco inteiro.
      if (posicao === POR_FOLHA - 1 || i === itens.length - 1) {
        const fileiras = Math.floor(posicao / 2) + 1;
        this.cursor = base + fileiras * altBloco;
      }
    }
  }
}

/**
 * A legenda de uma foto, em até DUAS linhas.
 *
 * Antes só a primeira linha era desenhada — `splitTextToSize(...)[0]` — e o
 * resto sumia. Medido no "RELATORIO DA IA": a legenda "Memorial de cálculo —
 * Folha de rosto do memorial da PMTA de casco e tampos." saiu cortada em
 * "…de casco e", no meio da frase, sem reticência nenhuma. O inspetor digita a
 * legenda e parte dela desaparece do documento assinado, em silêncio.
 *
 * Duas linhas cobrem a legenda descritiva que o formulário pede; o que passar
 * disso termina em reticência, que é o sinal honesto de que há mais texto.
 * Cortar em algum ponto é inevitável — a folha tem 4 fotos e tamanho fixo —,
 * mas o corte precisa APARECER.
 */
export function legendaEmDuasLinhas(linhas: string[]): string[] {
  if (linhas.length <= 2) return linhas.filter((l) => l !== '');
  const segunda = linhas[1].replace(/\s+\S*$/, '').trimEnd();
  return [linhas[0], `${segunda || linhas[1]}…`];
}

/** O amarelo-claro da referência, para campo vazio na PRÉVIA. */
export const AMARELO_PREVIA = '#FFF8C4';

export type ModoDocumento = 'preview' | 'final';

/**
 * A cor de fundo de uma célula.
 *
 * Rótulo tem o cinza da referência; valor tem branco — e, **só em `preview`**,
 * valor AUSENTE tem o amarelo. Documento final nunca passa pelo ramo do
 * amarelo, e é isso que o gate `edicao13d.test.ts` exige: o realce é da
 * revisão, não do documento assinado.
 *
 * É função pura, e não um método privado, porque essa é a regra que o dono
 * escreveu em duas frases ("amarelo na prévia" / "sem amarelo no arquivado") —
 * regra dessas precisa de um teste que a leia direto, sem instanciar jsPDF.
 */
export function corDeFundo(cel: CelulaDoc, modo: ModoDocumento): string {
  // O destaque vale nos DOIS modos: ele é conteúdo do documento, não uma
  // marcação de revisão como o amarelo da prévia.
  if (cel.destaque === 'abaixo') return COR.fundoAbaixoMinima;
  if (cel.destaque === 'maior') return COR.fundoMaiorEspessura;
  if (cel.destaque === 'menor') return COR.fundoMenorEspessura;
  if (cel.rotulo) return COR.fundoRotulo;
  if (modo === 'preview' && celulaVazia(cel)) return AMARELO_PREVIA;
  return '#ffffff';
}

/**
 * As MARCAS DE VEREDITO do documento — o que sai em negrito, sempre.
 *
 * 08/09/2026 · o `X` da natureza da inspeção, dos exames realizados e das
 * colunas SIM/NÃO/N.A. era desenhado no mesmo peso do texto corrido, e o
 * `APROVADO`/`REPROVADO` dos ensaios também. São exatamente os caracteres que
 * um auditor procura na folha, e num relatório impresso em preto e branco um
 * "X" fino no meio de uma grade de trinta células se perde.
 *
 * A regra mora no RENDERIZADOR, não em cada chamada: as marcas nascem em
 * lugares diferentes (`celulaMarca`, `rotuloResultado`, `rotuloLaudo`,
 * `marcasDocumentacao`) e uma flag por chamador garantiria que a próxima folha
 * a imprimir um veredito esqueceria de passá-la.
 */
const MARCAS_FORTES = new Set([
  'X',
  'APROVADO',
  'REPROVADO',
  'APROVADO COM RESSALVAS',
  'APTO',
  'INAPTO',
]);

/**
 * O peso da célula. Rótulo e realce de espessura já eram negrito; as marcas de
 * veredito passaram a ser.
 *
 * Exportada porque a MEDIÇÃO da quebra de linha e o DESENHO precisam concordar:
 * negrito é mais largo, e medir com uma fonte para desenhar com outra corta
 * texto no fim da célula (foi o que aconteceu com "PRODUTO P.V. PARA RISCO").
 */
export function negritoDaCelula(cel: CelulaDoc): boolean {
  if (cel.rotulo || cel.destaque) return true;
  return MARCAS_FORTES.has((cel.texto ?? '').trim().toUpperCase());
}

/** Uma célula "de valor" está vazia quando o modelo não tinha o dado. */
export function celulaVazia(cel: CelulaDoc): boolean {
  if (!cel.valor || cel.semDestaque) return false;
  const t = (cel.texto ?? '').trim();
  return t === '' || t === '—' || t === '-';
}

/**
 * O que a 1ª passagem mediu por seção elástica: quanto sobrou no pé da folha e
 * quantas linhas poderiam ter crescido.
 */
export type RespiroMedido = Record<string, { sobra: number; linhas: number; folhaFinal: number }>;

/**
 * Quanto uma linha pode crescer para a folha respirar, em mm.
 *
 * DOIS milímetros, e a razão é a lição de 06/09/2026: com 10 mm o vazio do pé
 * da página sumia, mas as linhas do checklist, dos exames e das recomendações
 * ficavam com o dobro da altura — a tabela deixava de parecer tabela, que é
 * pior do que a margem em branco que ela veio consertar.
 *
 * O respiro é um ACERTO FINO de proporção, não um preenchedor: dois
 * milímetros por linha são imperceptíveis numa linha e somam três centímetros
 * numa folha de quinze itens. O espaço que ainda sobrar é do bloco de
 * observações, que é onde uma área grande em branco tem sentido — ali ela é
 * lugar de escrever.
 */
const TETO_RESPIRO_LINHA = 2;

/**
 * O que NÃO se distribui, em mm.
 *
 * Toda tabela pede `garantirEspaco(cabeçalho + 2 linhas)` antes de começar: se
 * o respiro consumir a sobra inteira, a tabela seguinte não cabe e quebra para
 * uma folha nova — a seção ganha uma página, e o total do rodapé, contado na
 * 1ª passagem, passa a mentir. Catorze milímetros é exatamente o que esse
 * `garantirEspaco` exige numa tabela compacta.
 */
const RESERVA_RESPIRO = 14;

export interface CelulaDoc {
  texto: string;
  rotulo?: boolean;
  /**
   * A célula fica vazia SEM virar amarelo na prévia.
   *
   * É o caso das colunas de marcação: numa linha SIM / NÃO / N.A., duas das
   * três estão sempre vazias, e é isso que significa a resposta. Pintá-las de
   * amarelo dizia "falta preencher" em cima de um item já respondido — a
   * prévia inteira ficava amarela justamente onde o inspetor tinha trabalhado.
   */
  semDestaque?: boolean;
  /**
   * O vazio desta célula é FACULTATIVO — ela continua amarela na prévia (o
   * usuário pode escrever ali), mas não entra na lista "o que falta revisar".
   *
   * Declarado no ponto onde a célula nasce, e não deduzido do rótulo: uma
   * regra como `label.includes('observação')` daria falso negativo no dia em
   * que uma observação passasse a ser exigida (e há observações exigidas neste
   * documento — a conclusão de cada exame, por exemplo).
   *
   * Hoje são as observações POR ITEM: verificação da documentação, checklists
   * e exames visuais. Todas seguem a mesma forma — a resposta está marcada
   * numa coluna ao lado, e o comentário é do inspetor se ele quiser.
   */
  opcional?: boolean;
  /**
   * A célula pertence a uma LINHA QUE SÓ EXISTE SE ALGUÉM COMEÇAR A PREENCHÊ-LA.
   *
   * É o caso das recomendações de segurança: a tabela nasce com quatro linhas em
   * branco, e um relatório pode legitimamente não ter recomendação nenhuma —
   * obrigar o engenheiro a inventar quatro seria o contrário do que o documento
   * pede. Mas assim que ele escrever a recomendação 1, o PRAZO dela passa a
   * faltar de verdade.
   *
   * Regra: enquanto TODAS as células de valor da linha estiverem vazias, nenhuma
   * é pendência; com uma preenchida, as outras da mesma linha viram críticas.
   *
   * O valor identifica a linha e só precisa ser único dentro da tabela — as
   * células da mesma linha compartilham a string.
   */
  linhaOpcional?: string;
  /**
   * Realce de leitura: a MAIOR e a MENOR espessura medida de uma região, e a
   * leitura ABAIXO DA MÍNIMA REQUERIDA — a única em vermelho (21/10/2026).
   *
   * É informação, não enfeite — a menor leitura é a que define a vida
   * remanescente do equipamento, e numa grade de dezenas de números ela some.
   */
  destaque?: 'maior' | 'menor' | 'abaixo';
  centro?: boolean;
  colspan?: number;
  valor?: boolean;
  /**
   * 13D-bis · o identificador SEMÂNTICO do campo, quando ele é editável.
   *
   * Estável por significado (`equipamento.fabricante`), nunca por posição: a
   * paginação muda quando um checklist cresce, e um id derivado de página ou
   * de índice apontaria para outro campo depois disso.
   */
  id?: string;
  /** Como o campo se chama no editor. Sem isto o popover abre sem título. */
  rotuloCampo?: string;
  /** Editor de texto longo (observações, conclusões) em vez de uma linha. */
  multilinha?: boolean;
}

/**
 * Um campo editável, do jeito que a interface precisa dele.
 *
 * A caixa (`x`,`y`,`larg`,`alt`, em mm) é registrada pelo GERADOR no momento em
 * que desenha — é o único lugar que sabe onde o texto caiu. A camada React usa
 * isso para pôr a área clicável exatamente sobre o texto, sem tocar no PDF
 * pronto: nada de reabrir o arquivo para adivinhar qual texto é qual.
 */
/**
 * A CLASSIFICAÇÃO de um campo do documento quanto a estar por preencher.
 *
 * Ela nasce no gerador, no MESMO ponto que decide o amarelo da prévia — não é
 * uma segunda lista mantida à mão, que foi o defeito de `oQueFalta` até
 * 09/09/2026: a barra lateral cobria uma dúzia de campos escolhidos a dedo
 * enquanto o documento mostrava dezenas de áreas amarelas.
 *
 * | valor | amarelo na prévia | entra em "o que falta" |
 * |---|---|---|
 * | `critica` | sim | sim |
 * | `opcional` | sim | não |
 * | `nenhuma` | não | não |
 */
export type Pendencia = 'critica' | 'opcional' | 'nenhuma';

export interface CampoEditavel {
  id: string;
  rotulo: string;
  /** Ver . É esta a fonte da barra lateral e do contador. */
  pendencia: Pendencia;
  /**
   * `texto` abre o editor de texto; `imagem` abre o seletor de arquivo.
   *
   * A área de imagem é o mesmo mecanismo: id semântico, caixa registrada pelo
   * gerador e override por relatório. O que muda é o que o override guarda —
   * o CAMINHO do arquivo no cofre, nunca Base64.
   */
  tipo: 'texto' | 'imagem';
  /** O que a fonte automática diz (antes do override). */
  auto: string;
  /** O que o documento está mostrando agora. */
  valor: string;
  origem: OrigemValor;
  multilinha: boolean;
  pagina: number;
  x: number;
  y: number;
  larg: number;
  alt: number;
}

export interface FotoDoc {
  dataUrl: string;
  descricao: string;
  /** largura/altura reais da imagem. Sem isto o desenho assumiria 4:3. */
  proporcao?: number;
}

/**
 * Um campo do bloco de resumo em pílulas: rótulo curto, valor ao lado.
 *
 * `destaque` marca os campos que são o RESULTADO da seção — na folha 4, a
 * classe do fluido, o grupo de potencial de risco e a categoria do vaso. Eles
 * ganham borda âmbar, fundo creme e o valor numa segunda linha, com corpo
 * maior: são a resposta que a folha inteira existe para dar.
 */
export interface PilulaDoc {
  rotulo: string;
  valor: string;
  /** Editável (13D-bis). Sem id, a pílula é só desenho. */
  id?: string;
  rotuloCampo?: string;
  destaque?: boolean;
}


/** Borda das tabelas do prontuário (protótipo: `#DDD`). */
const BORDA_PRONTUARIO = '#DDDDDD';
void AZUL_PRONTUARIO;

/** Siglas que continuam em maiúsculas quando o título vira frase. */
const SIGLAS = new Set([
  'NR-13', 'PMTA', 'PTH', 'PMO', 'ASME', 'CREA', 'CNPJ', 'TAG', 'ART', 'TH', 'ME', 'PSV',
  'VIII', 'II', 'III', 'IV', 'I', 'V', 'MPA', 'NBR', 'UG', 'CA', 'P.V.', 'PV',
]);

/**
 * "IDENTIFICAÇÃO DO EQUIPAMENTO" → "Identificação do equipamento". Os títulos
 * do prontuário foram escritos em caixa alta para a faixa cinza; no desenho do
 * protótipo eles são frase. Sigla e palavra com número ficam como estão.
 */
export function fraseProntuario(texto: string): string {
  const palavras = texto.trim().split(/\s+/);
  let primeira = true;
  return palavras
    .map((w) => {
      const nu = w.toUpperCase();
      if (SIGLAS.has(nu.replace(/[():,;]/g, '')) || /\d/.test(w)) {
        if (/[A-Za-zÀ-ú]/.test(w)) primeira = false;
        return w;
      }
      const min = w.toLocaleLowerCase('pt-BR');
      if (primeira) {
        primeira = false;
        return min.charAt(0).toLocaleUpperCase('pt-BR') + min.slice(1);
      }
      return min;
    })
    .join(' ');
}
