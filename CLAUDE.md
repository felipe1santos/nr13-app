# CLAUDE.md — Sistema NR-13 (estrutura fixa do sistema)

> **REGRA Nº 1 (custo): nenhuma chamada paga sem passar pela guarda; nunca em loop.**
> No navegador, toda API cobrada por uso passa por `chamarPago` (`src/services/guardaCusto.ts`);
> na Edge, envio em lote reserva a linha antes de enviar e tem teto por execução. Efeito que
> baixa ou chama API depende de primitivos, nunca de objeto montado no render. Segredo de
> servidor nunca em `VITE_*`. `src/__tests__/regraDeCusto.test.ts` quebra o build se isso
> for violado. Regras: `docs/REGRAS-DE-CUSTO.md`; auditoria: `docs/AUDITORIA-CUSTO.md`.

Este arquivo é a **fonte de verdade** do sistema. Toda implementação, folha de relatório/prontuário,
formulário de inspeção e regra de injeção de dados DEVE respeitar o que está aqui. A ordem dos
documentos no relatório DEVE seguir a seção "Organização do Relatório".

---

## 1. Objetivo e fluxo do usuário

O sistema torna a inspeção NR-13 e a elaboração da documentação **mais rápida e fácil**. Fluxo real:

1. **Em campo (celular):** o usuário abre o botão **"Inspeções"**, preenche as ferramentas de
   inspeção (checklist, visual externo/interno, ultrassom/ME, teste hidrostático) respondendo
   perguntas e anexando fotos com descrição. Salva no container de inspeção.
2. **No escritório (computador):** o usuário gera a documentação. O sistema **puxa automaticamente**
   tudo que foi salvo (ficha do equipamento, memorial, cadastro da empresa/funcionários, cadastro do
   cliente, dados de campo) e monta as folhas do relatório e do prontuário, com assinatura do
   engenheiro responsável.

Por isso: **as telas de inspeção precisam ser 100% responsivas para mobile**, e os dados delas são
**injetados** nas folhas que geram o relatório e o prontuário.

---

## 2. Stack e arquitetura

- React 19 + TypeScript + Vite. Estado em Zustand. Rotas em `react-router-dom`.
- PDF: `html2canvas` + `jspdf` (A4 210×297mm, JPEG 0.95) — `src/features/relatorios/pdfService.ts`.
- **As folhas do relatório/prontuário são templates HTML estáticos** em `public/arquivos-inspecao/`
  e `public/arquivos-prontuario/`, renderizados em `<iframe>` com `?tag=<TAG>&page=<N>`.
- Cada template lê os dados que precisa **direto do `localStorage`** no `DOMContentLoaded`.
  Não há backend: o "banco" é o `localStorage` (via `src/services/storage.ts`).

### §2-ter — Armazenamento v1 (localStorage) e v2 (Map + IndexedDB) — 05/08/2026

O `localStorage` tem cota de ~5 MB para a origem INTEIRA. Medido em produção, a conta
`cmam.caldeiras` precisava de 5.692 KB e **nenhum** dos seus 38 equipamentos entrava no
cache: a hidratação, ordenada por nome, estourava a cota dentro de `nr13_fotos_` e nunca
chegava em `nr13_info_`. Spec completa em
`docs/superpowers/specs/2026-08-04-armazenamento-offline-design.md`.

`src/services/storage.ts` é um **DESPACHANTE** entre duas implementações, escolhidas pela
flag `nr13_armazenamento_v2` — memoizada por sessão (reler a cada chamada faria o caminho
trocar no meio da sessão) e gravada no login a partir de `org_sync.v2_ativa`.

> **ORGANIZAÇÃO NOVA NASCE EM v2 (11/08/2026).** `v2_ativa` era `default false` e a ativação
> de 10/08 foi um tiro único sobre as 27 orgs existentes — toda conta criada depois caía na v1
> e voltava a bater no teto de 5 MB. Agora: `flag.ts` trata "consulta respondeu e NÃO veio
> linha" como org nova → v2; `supabase/v2_por_default.sql` põe `default true`, faz backfill e
> cria a linha por trigger (`trg_garantir_org_sync` em `profiles`). Linha PRESENTE com `false`
> (rollback deliberado) continua vencendo. Errar para o lado da v2 é o lado barato:
> `aplicar_mutacao_storage` nunca consulta `v2_ativa`, então org que o servidor ainda considera
> v1 grava normal pela RPC — o erro caro é o inverso (bundle v1 × servidor v2 = o bug do `cmam`).
>
> **QUEM LIGA A FLAG (10/08/2026):** `flag.sincronizarFlagDoServidor()`, chamada dentro de
> `carregarPerfil()` (auth.ts) logo depois de `nr13_org_id` ser gravada — ou seja, no login E
> em todo boot pelo `verificarAcesso()` do `RotaProtegida`. **Esse elo não existia**: a v2
> ficou pronta e desligada, e quando `definir_v2_org(org, true)` foi executado para
> `cmam.caldeiras` em 05/08, o bundle continuou na v1 contra um servidor já migrado. Resultado
> medido: a guarda `trg_guardar_app_storage` recusava TODA escrita direta
> (`nr13_escrita_direta_bloqueada`), a v1 empilhava tudo em `nr13_fila_sync`, e a leitura
> estourava a cota antes de chegar em `nr13_info_` — 38 equipamentos no banco, zero na tela,
> `profiles.ultima_sync` parada em 05/08. Erro de rede na consulta **não rebaixa** para v1:
> rebaixar mostraria a conta vazia, que é o sumiço que este projeto conserta.
>
> **Herança do aparelho que vinha da v1** (`migracaoV1.ts`, aplicada por `storageV2.lerTudo`
> depois de uma hidratação bem-sucedida): a fila `nr13_fila_sync` é ADOTADA pela fila da v2
> (é onde estão as escritas recusadas — os equipamentos "que sumiram") e o cache v1 do
> `localStorage` é purgado, senão não sobra espaço para o palco. A purga só recua diante de um
> palco **vivo**; manifesto órfão (trava `nr13_palco_dono` vencida) sai junto — encontrado em
> produção travando a purga para sempre.
>
> **Drenagem automática:** a v2 nasceu sem o listener de `online` que a v1 tinha. Agora escuta
> `online` **e** `visibilitychange` (no celular a rede volta com a aba em segundo plano e
> nenhum evento `online` chega à página). O selo da topbar (`SyncStatus`) conta pendências por
> `storage.contarPendencias()` — lia direto o `nr13_fila_sync` e anunciava "Sincronizado" com
> trabalho de campo inteiro parado no aparelho.

| | v1 (`storageV1.ts`) | v2 (`storageV2.ts`) |
|---|---|---|
| Cache | `localStorage`, teto de 5 MB | `Map` em memória + IndexedDB `nr13_dados_<org_id>` |
| Escrita | upsert direto | RPC `aplicar_mutacao_storage` + fila transacional |
| Remoção local | apagava chave ausente no servidor | **só tombstone explícito** |
| Offline | `lerTudo` devolvia `{}` | devolve snapshot do `Map` |

> **REGRA QUE NÃO SE QUEBRA:** na v2 nada é apagado localmente por não ter voltado do
> servidor. Era o apagar-por-ausência que transformava qualquer falha de rede ou de cota
> em sumiço de dado.

Na v2 o `localStorage` vira só o **PALCO** (`palco.ts`): antes de abrir um documento, o app
materializa ali as chaves daquela TAG, monta os iframes e limpa depois — os 40+ templates
HTML **não mudaram**. O palco tem dono exclusivo por aba (`palcoTrava.ts`), orçamento de
3.400 KB, degradação de imagem em passos fixos (qualidade 0,60/0,45/0,35, depois largura
900/700/560) e materialização tudo-ou-nada com restauração dos valores anteriores.

> **SÓ VAI PRO PALCO O QUE ALGUM TEMPLATE LÊ** (`FORA_DO_PALCO`). O orçamento é de 3.368 KB
> por DOCUMENTO (3.400 menos a margem), e é o limite do navegador, não do sistema — o dado
> mora no IndexedDB/Supabase sem esse teto. Antes de deixar uma família de chave entrar no
> palco, confira por varredura em `public/` que alguma folha realmente a lê. Já saíram por
> isso: `nr13_docs_`, `nr13_pront_fab_` (05/08) e `nr13_componentes_cal_`/`nr13_lotes_cal_`
> (11/08 — a foto base64 de cada válvula/manômetro; 2.518 KB dos 3.959 KB de um documento na
> conta `gabriel.dadona`, recusando o relatório inteiro por foto que nenhuma folha imprime).
>
> **E TUDO QUE ALGUM TEMPLATE LÊ PRECISA IR (13/08/2026).** A regra acima só cuidava do
> excesso; a falta é o defeito mais caro, porque é SILENCIOSO — a folha cai no `|| '{}'`,
> imprime "-" e ninguém vê erro nenhum. Faltavam quatro famílias, e cada uma virou uma queixa
> separada do usuário: `nr13_relatorio_meta_atual` (a 2ª chave mais lida do sistema, 36
> ocorrências) deixava a CAPA com "Nº RELATÓRIO / DATA INSPEÇÃO / VALIDADE: -" mesmo com o
> modal Configurações preenchido, e a folha INSPECOES sem marcar natureza, tipo de exame nem
> resultado; `nr13_rastreab_` deixava "INSTRUMENTO DE MEDIÇÃO UTILIZADO" com "--" no
> ULTRASSOM; `nr13_calibracao_item_` deixava o certificado de calibração em branco; e
> `nr13_prontuario_` (lida pela PLACA) nem família tinha em `familiasChave` — caía em
> 'global', então não ia para o palco e nem era apagada por `excluirVaso`.
> `nr13_calibracao_item_` entra FILTRADA pela lista de `nr13_calibracoes_<TAG>`, não por
> varredura de prefixo: ela é global por organização, e varrer traria o parque inteiro.
> `nr13_historico_relatorios` é o caso raro do meio-termo — é lida (`LIVRO-REGISTRO.html`) e
> mesmo assim fica em `FORA_DO_PALCO`, porque cresce sem teto (224 KB e subindo) e desde
> §7-ter o `ro=1` já faz o que ela fazia. **`palco.varreduraTemplates.test.ts` varre `public/`
> e quebra se aparecer chave nova sem cobertura** — a conferência que antes era manual.
>
> **A degradação só recomprime `nr13_fotos_`** (`ehChaveDeFoto`). As fotos de campo que vêm
> em `nr13_inspecao_atual`/`nr13_injecao_atual` (640 KB × 2, duplicação obrigatória do §2)
> NÃO degradam — é o teto que volta a apertar conforme a inspeção cresce, e o que a Fase 2
> (fotos no bucket) resolve de vez.

Módulos: `db` (IndexedDB por org), `cacheLocal` (Map + índice por TAG), `familiasChave`
(tabela explícita prefixo→escopo — a dedução por regex errava em `nr13_med_esp_`,
`nr13_livro_config_` e `nr13_minha_empresa`), `sync` (fila + tombstones + drenagem),
`errosSync`, `manifesto`, `quotaDispositivo`, `palco`/`palcoTrava`, `ponteTemplates`,
`sessaoArmazenamento`, `flag`, `gateEscrita`.

SQL em `supabase/armazenamento_v2.sql` — aplicado em produção em 05/08/2026 com
`v2_ativa` **desligada** em todas as organizações. Ver `PENDENCIAS.md`.

### Como o documento puxa as informações (chaves de `localStorage`)

Tudo que o usuário salva pode ser fonte de injeção. Chaves por TAG do equipamento e globais:

| Chave | Conteúdo | Origem (onde o usuário salva) |
|---|---|---|
| `nr13_info_<TAG>` | Dados cadastrais do equipamento | Ficha em "Equipamentos" |
| `nr13_calc_<TAG>` | Resultados do memorial: `pmta`, `pth` (MPa), `memorialHTML`, `logCalculo` e `componentes[]` (array estruturado por componente: nome, pmtaMpa, tReqMm, tNom, E, S, D, raio, ca, material, fórmulas) consumido pelo RESUMO-MEMORIAL | "Salvar Memorial Completo" |
| `nr13_vaso_<TAG>` / `nr13_vaso_ac_corpo_<TAG>` | Componentes/cálculo do memorial | Memorial |
| `nr13_vaso_cald_<TAG>` | Dados do memorial de caldeira (ASME I: costado/tubo/espelho) | Memorial da caldeira |
| `nr13_cat_<TAG>` | Categoria de risco | Calculadora de categoria |
| `nr13_emp_<TAG>` | Empresa/cliente do equipamento | Cadastro de cliente |
| `nr13_fotos_<TAG>` | Fotos da capa/equipamento | Ficha |
| `nr13_med_esp_<TAG>` | Medição de espessura (ultrassom/ME) | Inspeção |
| `nr13_pref_unidade_<TAG>` | Unidade de medida do EQUIPAMENTO (`SI`/`TECNICO`/`PETROBRAS`; ausente = SI) | **Só na criação**, pelos TRÊS fluxos que criam equipamento: modal Criar → `criarEquipamento`; planilha → `importarLinhas` (unidade do LOTE); trial → `injetarDadosDemo` (SI, o default oficial). Sempre ANTES do `nr13_info_`. Não se altera depois (§4) |
| `nr13_minha_empresa` | Dados + logo da empresa executante | "Minha Empresa" |
| `nr13_lista_phs` | Profissionais habilitados / engenheiros (assinatura) | Funcionários |
| `nr13_calibracao_item_<id>` | Certificado de calibração | Calibrações |
| `nr13_livro_<TAG>` / `nr13_livro_config_<TAG>` | Livro de registro de segurança | Auto + config |
| `nr13_vida_<TAG>` | Vida remanescente (taxa de corrosão, vida, próxima inspeção) | Card "Vida Remanescente" na ficha |
| `nr13_rastreab_<id>` | Certificado de calibração do instrumento PADRÃO (PDF base64 fixo, **um por `tipoInstrumento`** entre os ATIVOS: ultrassom/manômetro/válvula/bloco/pressostato/termostato/manovacuômetro/termômetro/outro). Injeção **automática por tipo**: relatório NOVO usa `rastreabilidadesParaRelatorio(documentos)`; relatório ABERTO usa `rastreabilidadesDoRelatorioAberto` (prefere `meta.rastreabIds` congelado). **IMUTABILIDADE (soft-replace)**: editar/excluir NUNCA apaga — grava versão nova (id novo) e marca a antiga `substituidoEm`; substituída sai da lista/prefill/injeção nova mas segue resolvível por id para relatórios salvos. `injetarNoRelatorio` voltou a VALER (30/07/2026): é a caixinha "Injetar no final do relatório" do card — `injetaNoRelatorio(r)` filtra em `rastreabilidadesParaRelatorio`, e **ausente = marcado** (registro legado nunca perde o anexo). `tags[]` segue LEGADO. **O PDF NÃO fica no localStorage** (ver §2-bis): no cache o registro vem com `pdfBase64: ''` + `temPdf`/`pdfBytes`; use `temPdfDe(r)` (síncrono, p/ UI) e `await resolverPdf(r)` (IndexedDB → Supabase) para o arquivo. Só os 3 tipos com rota de injeção são cadastráveis: `ultrassom` (bloco padrão de espessura), `manometro`, `valvula` | Menu **Certificados** (`/certificados`) |
| `nr13_permissoes_<userId>` | Módulos permitidos do sub-login ({ modulos: string[] }) | Acessos (mestre) |
| `nr13_componentes_cal_<TAG>` | Válvulas/manômetros cadastrados (nome, série, foto) | Calibrações → Componentes |
| `nr13_lotes_cal_<TAG>` | Lotes/rodadas de calibração (certificados ganham loteId/componenteId) | Calibrações → Lotes |
| `nr13_agenda_notas` | Anotações do usuário no calendário (`NotaAgenda[]`: data `AAAA-MM-DD`, título, tipo, TAG opcional, observações). **Controle pessoal** — não alimenta relatório, prontuário, livro nem cálculo de vencimento, e nenhum template de `public/` lê, então NÃO entra no palco (a lista `GLOBAIS` do `palco.ts` é explícita) | Dashboard → Agenda (`src/features/agenda/notasAgenda.ts`) |
| `nr13_predef_recomendacoes` | Biblioteca de RECOMENDAÇÕES da empresa (`PredefinicaoRecomendacoes[]`: nome + até 4 pares texto/prazo). Global da organização, como `nr13_lista_phs`: é criada num relatório e usada em todos os outros. Aplicar escreve as 4 linhas da tabela de recomendações como OVERRIDE do relatório aberto (`nr13_ovr_`) e limpa as que sobram — nada de cadastro é alterado. Nenhum template de `public/` lê; fora do palco | Barra do documento → botão **Predefinições**, ao lado do "O que falta" (`src/features/relatorios/predefinicoes.ts`) |
| `nr13_demo_seed` | Marcador do seed de demonstração do trial (`{v,em}`) — impede reinjetar os dados DEMO-* | `src/services/demoSeed.ts` (1ª entrada do trial) |
| `nr13_assinatura_status` / `nr13_assinatura_ate` | Espelho LOCAL da assinatura (ver §11). Só desenha UI e corta ação no bundle — quem decide é a RLS | Gravadas no login por `carregarPerfil` (RPC `assinatura_org()`) |
| `nr13_assinatura_sucesso_pendente` | Marca que falta exibir o modal "Assinatura confirmada" (quem fechou a aba antes do polling detectar) | `ModalAssinatura` / consumida no `Layout` |
| `nr13_rel_<id>_<TAG>` | UM relatório salvo, completo (`RelatorioSalvo`: documentos, meta com os snapshots congelados do §7-bis, `pdfRef`/`sha256`, `livroSnapshot`). A TAG fica no FIM porque a Edge `portal_cliente` filtra por `endsWith('_'+tag)`; o prefixo é `nr13_rel_` e não `nr13_relatorio_` para NÃO colidir com `nr13_relatorio_meta_atual` em filtros por prefixo. **Fora do palco** — nenhuma folha o lê | "Salvar" do relatório |
| `nr13_historico_indice_<TAG>` | Índice LEVE do histórico do equipamento (`RelatorioIndiceItem[]`: id, código, nome, tipo, datas, `pdfRef`, `sha256`) — é o que a lista, o Dashboard, `listarVencimentos` e o Portal leem. É DERIVADO: `listarIndice` reconstrói do registro o que faltar, então perder o índice numa corrida entre aparelhos nunca some com o relatório. **Fora do palco** | Gravado junto com o relatório |
| `nr13_historico_relatorios` | **LEGADO** (até 14/08/2026): array com o histórico da organização inteira. Só LEITURA — fallback enquanto a migração não roda em todo aparelho. Encolhe ao excluir um relatório; nunca cresce. Fora do palco (§7-sexies) | — |
| `nr13_relatorio_meta_atual` | Metadados do relatório em montagem | Gravado na geração |
| `nr13_inspecao_atual` **e** `nr13_injecao_atual` | Dados de campo do container escolhido | Gravado na geração |
| `nr13_prontuario_meta_<TAG>` | Nº do relatório (`REL-<timestamp>`) + data de emissão do prontuário; reusado entre reimpressões (`obterOuCriarMeta`) | Criado na AÇÃO: Visualizar (formulário), Salvar ou Emitir — nunca ao só abrir (Fase 6.1) |
| `nr13_assinantes_pront_<TAG>` | Assinantes do prontuário (`{engenheiroId, tecnicoId}` de `nr13_lista_phs`) — lido por `pront-assinatura.js` nas 6 folhas | Selects Engenheiro/Técnico no visualizador; GRAVADO só em Salvar/Emitir (Fase 6.1) |
| `nr13_assinantes_rel_<TAG>` | Assinantes do relatório (`{engenheiroId, tecnicoId}`) — fallback LEGADO do `rel-assinatura.js` (fonte primária: snapshot `meta.assinantes`, ver §7-bis); espelhado em `meta.phNome/phCrea/tecnicoNome` | Selects no modal Configurações do Relatório |
| `nr13_laudo_<TAG>` | Laudo da conclusão (`{apto, relatorioCodigo, atualizadoEm}`) — alimenta o selo APTO/INAPTO do livro de registro | Checkbox SIM/NÃO da CONCLUSAO.html |
| `nr13_croqui3d_<TAG>` | **LEGADO** (render 3D removido em 11/07/2026): PNG antigo do croqui 3D; nenhum código grava mais — PRONT-ULTRASSOM só lê como fallback de dados antigos | — (só leitura de legado) |
| `nr13_modelo3d_<TAG>` | Modelo do editor de Croqui 2D (`ModeloVaso`: diâmetro, comprimento, casco, virolas, tampos, bocais, suporte) — nome da chave mantido por compatibilidade | Editor de Croqui 2D (Prontuários → botão "Croqui 2D do Equipamento") |
| `nr13_croqui2d_<TAG>` | SVGs 2D gerados no save do editor: `{ longitudinal, transversal, detalheTampo }` | Editor de Croqui 2D (save) → PRONT-CROQUI2D.html + croqui da folha 1 (PRONT-ULTRASSOM.html) |
| `nr13_folha_dados_<TAG>` | Payload derivado do modelo (`FolhaDadosDerivada`: bocais, pesos, dimensões por componente, comprimento total, circunferência) para a folha de dados | Editor de Croqui 2D (save) → PRONT-FOLHA-DADOS.html |

> **REGRA CRÍTICA DE INJEÇÃO:** os dados de campo do container **devem ser gravados nas duas chaves**
> `nr13_inspecao_atual` **e** `nr13_injecao_atual` (ver `gravarInspecaoOrigemAtual`). Os templates não
> são uniformes: VERIFICACAO/checklist1-3/CHECKLIST-FOTOS leem `nr13_inspecao_atual`; VISUAL-EXTERNO/
> INTERNO, suas folhas de fotos, TESTE-HIDROSTATICO, ULTRASSOM e CERTIFICADO-CAL-* leem
> `nr13_injecao_atual`. Ao reabrir um relatório salvo, re-gravar `nr13_relatorio_meta_atual` e os
> dados do container **antes** de remontar os iframes, senão exibe dados do último relatório gerado.

### §2-bis — Campos pesados fora do localStorage (30/07/2026)

A cota do `localStorage` é de **~5 MB para a origem inteira**, dividida com todas as fotos de
inspeção. Medido em conta real: storage a **96%** (4888/5080 KB), com `nr13_rastreab_` sozinho
ocupando 1478 KB — metade disso em versões já substituídas. Nesse estado **nenhum PDF acima de
~144 KB conseguia ser salvo**, e certificado escaneado tem 200–800 KB. Era a causa da queixa
"o sistema não aceita meu PDF".

**Regra:** campos declarados em `CAMPOS_PESADOS` (`src/services/storage.ts`) NÃO vão para o
`localStorage`. Hoje há um: `pdfBase64` das chaves `nr13_rastreab_`.

- **localStorage** — registro enxuto: campo zerado + `temPdf: true` + `pdfBytes`. Os templates em
  iframe seguem lendo os metadados que usam (aparelho, nº série, validade) sem alteração nenhuma.
- **IndexedDB** (`src/services/pdfStore.ts`, db `nr13_pdfs`) — o arquivo, chaveado pela mesma
  chave do storage. Cota na casa das centenas de MB.
- **Supabase** — continua recebendo o registro **COMPLETO**. É ele que sincroniza o PDF entre
  aparelhos; o IndexedDB é repovoado na hidratação (`lerTudo`) e por `resolverPdf`.

**Ao consumir:** `temPdfDe(r)` para saber se existe arquivo (síncrono, para a UI) e
`await resolverPdf(r)` para obtê-lo (objeto → IndexedDB → Supabase). **Nunca** ler `r.pdfBase64`
direto: no cache ele vem vazio e o relatório sairia sem os certificados.

`aliviarCacheLocal()` roda uma vez por sessão no `lerTudo` e migra registros antigos ainda gordos.
Só é seguro mover um campo para cá se **nenhum template HTML o ler** — confira antes de somar
prefixos a `CAMPOS_PESADOS`.

---

## 3. Ficha do equipamento e o Memorial salvo

- Em **"Equipamentos"** ficam os cards. Clicar no card abre a **ficha** do equipamento.
- Ao calcular o memorial, o resultado fica salvo na ficha em **"Ver Memorial Completo"** e a partir
  dele injeta no resto da ficha.
- **O memorial injeta:** Volume (m³), PMTA (kgf/cm²) para cálculo de categoria (basta inserir o
  fluido para calcular a categoria), Tipo de Tampo, material, menor PMTA, PMTA do componente,
  espessura mínima requerida, Volume, etc.
- **Inserção manual:** dados do equipamento e a **espessura da parede de teste** (espessura "dona do
  vaso") que o memorial não calcula são preenchidos pelo usuário na ficha em "Equipamentos".

### Memorial de caldeira (ASME I-2004) e bocais opcionais

- **Caldeira** segue ASME I-2004: costado (PG-27.2.2: `e = P·D/(2·S·E+2·y·P) + C`), tubo
  (PG-27.2.1: `e = P·D/(2S+P) + 0,005·D + e`) e espelho (PG-46.1: `e = p·√(P/(S·C))`). Dados em
  `nr13_vaso_cald_<TAG>`; payload padrão (pmta/pth em MPa, componentes, memorialHTML) em
  `nr13_calc_<TAG>`. **PMTA = P de projeto convertida** (kgf/cm² = P×10,19716) e **TH = 1,5×PMTA**
  (não inverter a fórmula pela espessura; caldeira usa 1,5, vaso usa 1,3). Aprovação por etapa:
  espessura encontrada ≥ e calculada. NÃO chamar `atualizarCategoriaComPmta` para caldeira.
- **Bocais opcionais (UG-37/UG-40):** entram como componentes com id `bocal<N>` e tipo `'bocal'` em
  `nr13_vaso_<TAG>.componentes` — verificação de compensação de área (A1+A2+A3+A4 ≥ A_req). O bocal
  não tem PMTA própria, não entra no min() da PMTA nem nos `componentes[]` do RESUMO; reprovado
  derruba o resultado geral. `calcularResumoVaso` injeta `dadosCascoRef` do casco automaticamente.
- **GV do autoclave:** folhas MEMORIAL/RESUMO-MEMORIAL e `relatoriosService.linhasMemorial` mesclam
  `nr13_calc_gv_<TAG>` **na leitura** (nunca na gravação — ver bug documentado em
  `vasoMemorialService.ts`), exibindo o cálculo do GV logo abaixo do memorial principal.

### §3-bis — PRESSÃO CALCULADA ≠ PRESSÃO ADOTADA (15/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** o cartão e a linha de `/equipamentos` mostram a
> pressão **ADOTADA** pelo engenheiro na ficha. Sem adoção, escrevem "—" e
> **nunca** caem na calculada.

O memorial CALCULA (`nr13_calc_<TAG>.pmta`/`.pth`); o engenheiro ADOTA, na seção
"Pressões da Documentação" da ficha (`nr13_info_<TAG>.pmtaAdotadaMpa` /
`.pmoAdotadaMpa` / `.pthAdotadaMpa`, sempre em MPa). São coisas diferentes, e o
cartão — que é o RESUMO DA FICHA — vinha mostrando a primeira com o rótulo da
segunda: 2,33 MPa no cartão onde a ficha dizia 2,2.

Aqui NÃO há queda para a calculada. Um `?? pmtaMpa` faria o resumo afirmar uma
adoção que não houve e esconderia o sinal de que falta definir o valor. **Fora
do cartão a precedência oficial continua sendo `adotada ?? calculada`** — PLACA,
PRONTUARIO, INSPECOES e `pdfVetorial/modelo.ts` não mudaram. O rótulo do PTH no
cartão perdeu o "(1,3×)": o fator descreve a derivação do cálculo, e a adotada
não é obrigada a segui-lo (em caldeira nem seria 1,3×, e sim 1,5×).

Como o cartão lê da PROJEÇÃO (Fase 9) e não do cache, a mudança desceu ao banco
em **colunas próprias** — `equipamentos_index.pmta_adotada_mpa` /
`.pth_adotada_mpa`, devolvidas por `buscar_equipamentos` e mapeadas em
`ItemCatalogo.pmtaAdotadaMpa`/`.pthAdotadaMpa`. `pmta_mpa`/`pth_mpa` seguem
sendo as CALCULADAS e seguem alimentando os cartões de Inspeções, Prontuários,
Relatórios e Calibrações — trocar o significado delas mudaria as cinco listas de
uma vez. Aplicar: `busca_index.sql` → `busca_manutencao.sql` →
`busca_consulta.sql` → `pressoes_adotadas_catalogo.sql` (o backfill; sem ele o
valor já adotado só aparece na próxima gravação da ficha, porque
`auditar_projecao` compara `source_version` e não enxerga coluna nova).
Travado por `pressoesAdotadasCartao.test.ts`.

---

### §3-ter — A FICHA ABRE SEM O CACHE (16/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** cache vazio **não** é motivo para fechar uma
> tela. `/equipamento/:tag` nunca redireciona para `/equipamentos` por não ter
> achado a TAG no cache — busca no servidor e, só então, diz o que houve.

A ficha lia `nr13_info_<TAG>` do cache e, não achando, fazia
`navigate('/equipamentos')` dentro de um efeito. Isso funcionou enquanto o boot
hidratava a organização inteira; desde a 9G.3 o **boot leve é o único caminho**
e `nr13_info_` não está — nem pode estar — em `essencial.ts`, cuja regra é não
crescer com o parque. Num aparelho novo, numa aba nova e depois de um F5 o cache
não tem ficha nenhuma: a lista (que vem da projeção) mostrava os cartões e todo
clique voltava para a lista. Na tela: "piscou e voltou".

Todas as outras telas por equipamento — inspeções, prontuários, calibrações,
livro, relatórios — já semeavam com `carregarEquipamento(tag)` antes de ler. A
ficha foi a única que ficou para trás.

`features/equipamento/aberturaFicha.ts` é a regra: cache (atalho, e o caminho
OFFLINE) → `carregarEquipamento(tag)` (as chaves de UMA TAG, filtradas por
organização e sob RLS) → quatro estados DESENHADOS, nenhum deles um
redirecionamento: `carregando`, `encontrado`, `ausente`, `indisponivel`.

`ausente` e `indisponivel` são separados de propósito, e é por isso que
`semearEquipamentoDetalhado` devolve `{ postas, falhou }`: `postas: 0` sozinho
vale tanto para "a TAG não existe" quanto para "não deu para perguntar", e dizer
"equipamento não encontrado" a quem está sem rede é afirmar uma exclusão que
ninguém fez. TAG de outra organização responde `ausente` igual a uma TAG
inexistente — "sem permissão" confirmaria a existência do equipamento alheio.

URL escrita à mão resolve pela **segunda** tentativa, com `normalizarTag`; a
tentativa EXATA vem primeiro porque equipamento antigo pode ter TAG fora dessa
forma, e normalizar antes de perguntar o deixaria inalcançável para sempre.

Travado por `fichaSobDemanda.test.ts` (22), que roda com o cache VAZIO e confere
também **o que foi pedido ao servidor** — as chaves de uma TAG, nunca o catálogo.

O MEMORIAL (`/equipamento/:tag/memorial`) tinha o mesmo padrão e entrou na
mesma porta em 16/09/2026: `PortaEquipamento.tsx` (os três estados desenhados)
+ `usarAberturaEquipamento.ts` (o estado da busca) servem as DUAS telas — ficha
e memorial —, e `memorialSobDemanda.test.ts` (11) quebra se alguma delas ganhar
cópia própria ou recolocar o redirecionamento. Chegando pela ficha o memorial
funcionava, porque a ficha já havia semeado a TAG; quem abria a URL direta, o
link numa aba nova ou dava F5 dentro dele é que caía na lista.

### §3-quater — A FICHA: DADO PARECE DADO, CAMPO PARECE CAMPO (Fase 4, 24/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** redesign da ficha é VISUAL. Nenhuma seção muda
> de fonte, de conversão ou de regra de edição por causa de layout.

- **Leitura** = rótulo pequeno + valor, fio fino, sem caixa cinza; **edição** (lápis) = os
  campos de sempre + contorno `.ficha-editando` + Salvar/Cancelar. Todo o CSS novo é escopado
  em `.equipamento-page` (as mesmas classes servem Minha Empresa, Inspeções e cadastros).
- **Resumo do topo** (`features/equipamento/resumoFicha.ts`) é REPETIÇÃO VISUAL: categoria,
  PMTA ADOTADA (§3-bis: sem adoção, "—"), vida, fabricante e volume, das mesmas chaves e com
  o mesmo texto das seções. Antes mostrava a CALCULADA com o rótulo "PMTA". Ele reage porque
  Categoria e Vida emitem `emitirDadosAlterados()` depois de gravar.
- **Calculado × adotado** escrito na tela: Memorial com o selo `CALCULADO`, Pressões da
  Documentação com `ADOTADO` e destaque. Com memorial salvo, "Ver Memorial Salvo" é a ação
  principal e "Editar Memorial" a discreta — mesma rota, mesmo modal.
- Travado por `fichaRedesign.test.ts` (16), inclusive um teste que falha se alguma regra do
  bloco CSS da Fase 4 não começar por `.equipamento-page`/`.ficha-`.

---

## 4. Unidades de medida

- **A unidade é característica do EQUIPAMENTO e se escolhe SOMENTE NA CRIAÇÃO (16/09/2026).** Depois
  disso nenhuma tela a altera: cartão e ficha a mostram como TEXTO (sem select, sem select desabilitado,
  sem botão). Só os TRÊS fluxos que CRIAM equipamento escrevem `nr13_pref_unidade_<TAG>`:
  `criarEquipamento` (manual), `importarLinhas` (planilha) e `injetarDadosDemo` (trial) — travado por
  `unidadeSomenteNaCriacao.test.ts`, que varre `src/` e `public/` e quebra com um quarto escritor.
- **TODO EQUIPAMENTO NOVO NASCE COM A UNIDADE GRAVADA.** O recuo SI é só para LEGADO. Nos três fluxos a
  unidade é conferida com `ehSistemaUnidade` (estrito, sem recuo) antes de qualquer gravação, e gravada
  **antes** do `nr13_info_` — que é o que faz o equipamento existir. O storage não tem escrita atômica
  entre chaves; é a ORDEM que garante o invariante: falha na unidade não cria nada; falha no info deixa
  só uma chave de unidade sem equipamento, e repetir a criação conclui. `criarEquipamento` exige a
  unidade (sem default) e recusa TAG já existente sem gravar. `criacaoComUnidade.test.ts` (22) prova
  as falhas artificiais em cada etapa e varre o projeto: só três arquivos gravam `nr13_info_`, e toda
  gravação de criação tem a unidade na linha imediatamente anterior.
- Ela decide APRESENTAÇÃO e ENTRADA (a ficha recebe pressões nela) e a unidade em que o relatório sai.
  O valor técnico continua canônico em **MPa**. Equipamento sem a chave (anterior a 16/09/2026) = SI.
  **Importação de planilha:** a unidade é do LOTE, escolhida na revisão (`Unidade de medida dos
  equipamentos deste lote *`) e gravada em CADA equipamento criado — ANTES do `nr13_info_`, para nunca
  existir equipamento sem ela. Não converte nada (a coluna `pmta` segue em MPa). Linha cuja TAG já
  existe é pulada sem tocar em chave nenhuma. `importarPlanilhaUnidade.test.ts` (18). Sem backfill:
  equipamento anterior a esta regra continua em SI pelo recuo.
- **REGRA ABSOLUTA (exceção):** NUNCA converter as unidades do **cálculo da Categoria de Risco**.
  - **Enquadramento: (kPa) × (m³) > 8** — base confirmada (decisão de engenharia, mesma base do
    texto do checklist). NÃO usar kgf/cm² aqui.
  - Grupo de risco: (MPa) × (m³).
  - Ver `src/calc/categoria.ts` — recebe MPa/m³ e nunca toca nas unidades de exibição.

### §4-bis — Revisão do engenheiro: TH, pressões e exames visuais (18/09/2026)

Plano e auditoria: `docs/PLANO-AJUSTES-REVISAO-ENGENHEIRO.md`. Medição do E2E:
`docs/medicoes/2026-09-18-revisao-engenheiro-b-c1-a.md`.

- **TESTE HIDROSTÁTICO NA UNIDADE DO EQUIPAMENTO.** O registro do TH (`container.dados.th`)
  guarda o que o técnico DIGITOU e passa a dizer em que unidade (`th.unidade`, carimbada pelo
  formulário). Registro SEM carimbo = kgf/cm² (o único rótulo que existiu). Nada é regravado: o
  documento converte na apresentação por `valorDigitadoNaUnidade` (`calc/unidades.ts`). Campos,
  eixo, PT, pontos e leituras saem na unidade do equipamento; unidade no RÓTULO
  (`PRESSÃO DE TESTE (bar)` | `28.60`). Ids de override do TH ganharam `-u`.
- **CADA PRESSÃO DA SUA FONTE — nenhuma substitui outra.** PMTA = `pmtaAdotadaMpa ?? calc.pmta`;
  PRESSÃO DE PROJETO = `pressaoDeProjetoMpa(tag)` (`features/memorial/pressaoProjeto.ts`: o `P` do
  memorial de vaso, corpo do autoclave, caldeira ou autoclave por subtipo); TRABALHO = PMO adotada;
  TESTE = a aplicada (sugerida da PTH). **Nunca a PMTA como pressão de projeto** —
  `thFontes.test.ts` quebra se voltar.
- **FLUIDO DE TESTE ≠ FLUIDO DE OPERAÇÃO.** Sem padrão e sem prefill de `nr13_cat_.fluidoInput`;
  valor antigo idêntico ao da categoria (com prefixo de classe) sai como não informado.
- **FOLHA 6 POR COMPONENTE = UNIDADE DO CÁLCULO (MPa/mm), ESCRITA.** É memória de cálculo, não
  apresentação do equipamento; a tabela do topo (PMO/PMTA/PTH) é documental e segue o equipamento.
- **EXAMES VISUAIS: SIM = NÃO CONFORMIDADE ENCONTRADA.** A pergunta "Foi encontrada alguma não
  conformidade?" é CABEÇALHO (tela e PDF), nunca um booleano gravado; a resposta geral é derivada
  das linhas (`semanticaNc.ts`). SIM em tom `--crit`, NÃO em `--ok`. Registro antigo com respostas
  e sem `semanticaNc` NÃO é reinterpretado: pede revisão no formulário e BLOQUEIA a finalização;
  NC sem descrição também bloqueia (a descrição escrita no documento vale).
- **LOGO DO CERTIFICADO ANEXADO.** O host isolado (`hostCertificado.materializarChaves`) resolve
  `logoRef → logo` pela mesma `hidratarFotosDoBucket` do palco. Templates de certificado sem o
  placeholder `logo.webp` (arquivo inexistente).

### §4-ter — Revisão do engenheiro, fase 2: certificado de calibração e quadro 7.1.1 (18/09/2026)

Medição do E2E: `docs/medicoes/2026-09-18-revisao-engenheiro-fase2.md`.

- **PRONTUÁRIO: CADA PRESSÃO DA SUA FONTE.** `features/prontuarios/pressoesProntuario.ts`:
  projeto = `pressaoDeProjetoMpa`, máx. de operação = PMO adotada, PMTA = adotada ?? calculada.
  Rascunho antigo com a PMTA no campo de projeto (texto idêntico ao preenchimento antigo) é
  reconhecido e substituído; o que o usuário digitou vence.
- **CERTIFICADO INTERNO: RASCUNHO → EMISSÃO → ARQUIVO.** Calibração interna nasce
  `status: 'rascunho'` com o RESPONSÁVEL congelado (`responsavel`: snapshot de
  `nr13_lista_phs`, rubrica por `assinaturaRef`, sem dataURL). Emitir
  (`calibracoes/emissaoCertificado.ts`) monta a folha no host isolado em modo AVULSO
  (`fonte=registro`, sem a meta de relatório), confere que logo e rubrica chegaram, gera 1 página
  A4, SHA-256, grava em `<org>/certificados-calibracao/<uuid>.pdf` pela fila das fotos e só então
  carimba `status: 'emitido'` + `emissao{pdfRef, sha256, emitidoEm, pendente, logoRef,
  assinaturaRef}`. Sem responsável NÃO emite; sem imagem no cadastro sai nome/registro e nunca
  rubrica inventada. Registro sem `status` é LEGADO: abre pelo template, como sempre.
  **Desde a Fase 7 (25/09/2026) a emissão é VETORIAL** (`pdfVetorial/certificadoCalibracao.ts`):
  o mesmo conteúdo do template (`modeloCertificado` segue o script `calibId` campo a campo),
  Carlito embutida, tabelas em linha, só logo/rubrica/selo raster (uma vez cada, sem esticar),
  paginação com "Página X de Y" quando passa de uma folha — ~59 KB/pág contra ~615 KB/pág do
  raster. A prévia do RASCUNHO usa o mesmo gerador com a marca d'água (`PreviaCertificado`,
  sem palco, leitura pura). Emitido raster anterior continua sendo o seu arquivo; nada é
  convertido. Travado por `certificadoCalibracao.test.ts` e `certificadoVetorialFase7.test.ts`.
  Medição: `docs/medicoes/2026-09-25-fase7-certificado-vetorial.md`.
- **GRÁFICOS E NÚMEROS DO CERTIFICADO (31/12/2026).** `metrologiaCertificado.ts` (contas puras) e
  `pdfVetorial/graficosCertificado.ts`. Só o que sai das leituras digitadas: maior erro, erro fiducial
  (da faixa do cadastro; sem faixa legível, da amplitude ensaiada, dito no papel), histerese, curva; PSV
  e pressostato têm os seus. Sem número, o quadro não sai. Incerteza, k e Veff nunca são calculados.
  Os dois sentidos saem numa tabela por ponto; se não casam, duas tabelas. Classe, divisão e resolução
  são opcionais do cadastro do acessório.
- **EMITIDO NÃO SE REGERA.** Visualizar, baixar, imprimir, Portal e anexo ao relatório servem os
  bytes (`artefatoDaCalibracao`); o anexo copia as páginas com pdf-lib e confere o SHA
  (`bytesArquivadosDaFolha`) — arquivo ausente/divergente vira falha NOMEADA, nunca re-render.
  `salvarCalibracao`/`excluirCalibracao` recusam emitido; corrigir = REVISÃO (registro novo com
  `substitui`). Rascunho não entra em relatório (`folhaDoRelatorio`).
- **SEIS INSTRUMENTOS** (`calibracoes/instrumentos.ts`): manômetro, PSV, termômetro, vacuômetro,
  pressostato, transmissor. Unidade é do INSTRUMENTO, por grandeza (pressão × temperatura), nunca
  convertida nem chutada. Só manômetro e PSV têm folha interna.
- **CALIBRAÇÃO DE TERCEIRO** (`origem: 'terceiro'`, `ModalCalibracaoTerceiro`): laboratório,
  responsável externo, nº, datas, instrumento, faixa/unidade, PDF ORIGINAL intacto em
  `<org>/certificados-externos/` com SHA-256. **Nunca gera certificado interno, logo ou
  assinatura nossa para ela.** Registro antigo sem `origem` = "origem não informada".
- **QUADRO 7.1.1 PELA CALIBRAÇÃO VINCULADA.** No checklist, cada linha aponta para uma calibração
  (`checklist.instrumentosRef[id] = {calibracaoId, componenteId, snapshot}`); o relatório lê o
  SNAPSHOT (`quadroInstrumentos.linhaQuadro`), nunca o registro vivo. CALIBRADO é derivado:
  reprovada ou vencida na data da inspeção = NÃO. Terceiro sai com o laboratório "(externo)".
  Inspeção sem vínculo mantém as marcações manuais.
- **O ASSISTENTE DE RELATÓRIO SEMEIA A TAG** (`carregarEquipamento`) antes do passo 2 — em
  aparelho novo ele não oferecia nem a inspeção nem os certificados.

### §4-quater — Calibrações: cadastre uma vez, reutilize sempre (19/09/2026)

Medição: `docs/medicoes/2026-09-19-calibracoes-ux.md`.

- **TRÊS CAMADAS** (`calibracoes/formCalibracao.ts`): ITEM ← componente
  (`nr13_componentes_cal_`); PADRÃO ← cadastro de Certificados (`nr13_rastreab_`, escolhido
  por `padraoId` = id da VERSÃO; série, certificado e validade derivados); EVENTO ← o usuário
  (datas, ambiente, resultados, conclusão). O registro grava o snapshot nos mesmos campos de
  sempre (`fabricante`, `padraoSerie`…) — mudar componente ou renovar o padrão depois não
  altera calibração nenhuma.
- **NADA DERIVADO É INPUT.** Item e padrão são resumo somente leitura;
  corrigir o item é "Editar componente" (cadastro mestre). Nº do certificado vem SUGERIDO
  (`CERT-<timestamp>`, reservado no rascunho) e é EDITÁVEL até emitir (28/10/2026: a empresa
  usa numeração própria); data de emissão carimbada NA EMISSÃO.
- **Nº DO RELATÓRIO idem (28/10/2026):** `meta.numero` é o nº IMPRESSO, editável nas
  Configurações até finalizar; `meta.codigo` segue sendo a IDENTIDADE (chave do registro,
  overrides, laudo) e nunca muda. Ler sempre por `numeroDoRelatorio(meta)`. Os templates
  HTML do rollback raster ainda imprimem `meta.codigo`. Sem padrão cadastrado, o
  formulário manda cadastrar (entrada manual só por "Informar manualmente").
  `novaCalibracaoUx.test.ts` renderiza o formulário e quebra se algum volta a ser input.
- **FLUXO**: "+ Nova calibração" → equipamento (catálogo em modo seleção) → componente
  (cadastra sem sair) → JANELA. A calibração abre em `JanelaCalibracao` (modal ⇄ tela cheia,
  quase tela cheia no celular), nunca numa página; clique fora não fecha e alteração não salva
  pede confirmação. Lote é opcional e discreto. O clique no acessório abre o histórico dele.

### §4-quinquies — Documento oficial trava NO BANCO; rascunho não é calibração (19/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** documento oficial não se altera nem se exclui por caminho
> nenhum — RPC, PostgREST ou bucket. Arquivo imutável sozinho não basta: os METADADOS que o
> descrevem também congelam, senão o Portal mostraria o PDF antigo com dados novos. E
> RASCUNHO não conta como calibração: não gera vencimento, não aparece no Portal.

- **UMA guarda** (`supabase/documentos_emitidos_imutaveis.sql`, desenho de
  `livro_imutavel.sql`): trigger `trg_guardar_documento_emitido` BEFORE UPDATE/DELETE em
  `app_storage`, três documentos:
  - **A · certificado interno emitido** — `status:'emitido'` + `emissao.pdfRef`;
  - **B · calibração de terceiro** — `origem:'terceiro'` e status ≠ `'rascunho'` (nasce oficial
    no "Registrar"); A e B em `nr13_calibracao_oficial`, só regravação IDÊNTICA passa (nada de
    trocar PDF, SHA, laboratório, validade, nem terceiro ↔ interno);
  - **C · relatório finalizado** — `nr13_rel_` com status ≠ `'Rascunho'` (ausente = finalizado).
    Passa só o rótulo `nome` (renomear) e, em relatório LEGADO sem `pdfRef`, o retrofit do
    §7-bis que ACRESCENTA snapshot ausente (`meta.assinantes/empresa/certCalibracoes/rastreabIds`).
- **Representação nas listas**, só a entrada oficial é conferida (rascunho e item novo da mesma
  lista seguem livres): `nr13_calibracoes_<TAG>` (idêntica), `nr13_historico_indice_<TAG>`
  (mesmos dados, vazio = vazio, rótulo livre) e `nr13_historico_relatorios` (idêntica).
- **Bypass**: `nr13_manutencao_autorizada()` — o GUC `nr13.manutencao = '1'` SOZINHO não basta:
  claims `authenticated`/`anon` nunca passam, e pela API (sessão `authenticator`) só
  `service_role`. Na prática: SQL Editor/pg_cron (DBA) e as rotinas `purgar_dados_*`,
  `coletar_tombstones`, `reconciliar_versoes_org` — que perderam o EXECUTE de `anon`.
  Não existe mais DELETE livre do service_role fora dessas rotinas.
- **Cliente**: `ehCongelada` (calibração) e `excluirRelatorio` recusam ANTES da fila; a tela não
  oferece excluir para registro congelado nem na lista legada de relatórios. Erro
  `nr13_documento_emitido` = recusa DEFINITIVA (`errosSync`): a fila encerra o item e
  `sync.restaurarDoServidor` devolve ao cache o valor do servidor — em `set` e em `del`.
- **Bucket**: `relatorios/`, `certificados/`, `certificados-calibracao/` e
  `certificados-externos/` sem UPDATE/DELETE por usuário. Só recebem arquivo no momento oficial,
  sempre em caminho novo (uuid), e ninguém os remove; upload com `upsert: false`.
- **Rascunho fora**: `ehOficial(c)` em `listarVencimentos`, `validadesPorRelatorio`, detalhe do
  equipamento e Portal; `projetar_calibracoes` filtra igual. Travado por
  `documentoEmitidoImutavel.test.ts`.
- **Portal: o rascunho não sai do servidor.** `sanearParaPortal`
  (`supabase/functions/portal_*/oficialidade.ts`, uma cópia idêntica por Edge — deploy é por
  função) é a mesma regra de `ehOficial`: `portal_cliente` tira rascunho de
  `nr13_calibracoes_<TAG>` e não serve relatório em rascunho (nem sob demanda);
  `portal_arquivo` não autoriza arquivo citado só por rascunho. O `ehOficial` da tela fica
  como segunda camada. Travado por `oficialidadePortal.test.ts`.
- **Portal: o servidor é a verdade, o cache só acelera.** A carga do Portal é o RETRATO
  COMPLETO: substitui o cache sem comparar versão (a antiga versão fixa 1 congelava o cache na
  primeira visita) e tira o que não veio — do IndexedDB e das cópias do `localStorage`
  (`nr13_portal_copias`). A versão gravada é a real (`versoes` da Edge). É a exceção declarada
  à regra da v2 de nunca apagar por ausência: só conta de cliente, só após resposta completa.
  Travado por `cachePortal.test.ts` e `copiasPortal.test.ts`.

---

## 5. Layout, responsividade e impressão (todas as folhas)

- **Mobile:** todas as telas do sistema e telas/ferramentas de inspeção são responsivas. O
  preenchimento em campo pelo celular é a base do fluxo.
- **Impressão A4:** folhas de relatório e prontuário ajustam na impressão para sair exatamente a
  folha A4.
- **Sem quebra:** ao injetar/modificar conteúdo, nada pode ser cortado pelo limite da folha nem
  empurrar o rodapé para fora da margem.
- **Sem vazio:** não deixar grande espaço em branco; ajustar fontes/espaçamentos para proporção
  adequada do conteúdo na folha.

### Imagens / registros fotográficos (fotos da documentação, checklists, V.E., V.I. e TH)

- **Máx. 4 fotos por folha.**
- **Overflow (>4):** gera 2ª folha (e seguintes) com o mesmo cabeçalho/rodapé; a 1ª imagem da nova
  folha é a 5ª adicionada. (Ver `buildPages()` em `CHECKLIST-FOTOS.html` como referência.)
- **<4 fotos:** as 1/2/3 imagens se reajustam para ocupar a folha inteira, sem espaço vazio.

---

## 6. Inspeção mobile → fragmentação nas folhas do relatório

O usuário preenche **um arquivo único de inspeção** no celular (botão "Inspeções"): responde o
checklist e anexa fotos com descrição abaixo de cada item. Ao salvar no container, o sistema
**fragmenta** esse arquivo nos documentos do relatório, **nesta ordem**:

1. **Verificação da documentação** — só a lista de perguntas/verificações da documentação.
2. **Checklist 1, 2, 3** — só as listas relativas a eles.
3. **Fotos da documentação** (`FOTOS-DOCUMENTACAO.html`) — folha dedicada, só as fotos da etapa de
   documentação (grupo `fotosDocumentacao` do checklist). Auto-injetada após checklist3.
4. **Fotos do checklist** (`CHECKLIST-FOTOS.html`) — folha dedicada, fotos dos checklists 1-3.
5. **Vis. Externo** — perguntas/respostas do checklist "visual externo".
6. **Registro Foto V.E** — folha com as imagens do visual externo.
7. **Vis. Interno** — perguntas/respostas do checklist "visual interno".
8. **Registro Foto V.I** — folha com as imagens do visual interno.

As folhas de fotos (CHECKLIST-FOTOS, VISUAL-*-FOTOS, TESTE-HIDROSTATICO-FOTOS) e o TERMO-ABERTURA
são **auto-injetados** por `montarListaComTermoAbertura()` logo após sua folha-pai — não entram em
`DOCUMENTOS_DISPONIVEIS` e não são selecionados manualmente (evita duplicação).

### §6-bis — FOTO TEM IDENTIDADE; A LEGENDA É DELA, NÃO DA POSIÇÃO (Fase 5, 24/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** foto de campo é identificada por `id`, nunca pelo índice do
> array. Descrição e ordem andam com o id. Medição: `docs/medicoes/2026-09-24-fase5-fotos-descritas.md`.

- **Um modelo** (`features/inspecoes/fotosDescritas.ts`): `{ id, ordem, ref, base64?, descricao }`.
  Foto antiga sem id ganha id DERIVADO de `ref.path`; normalização NA LEITURA, nada migrado.
  `ordem` gravado **e** array mantido ordenado (templates e vetorial leem o array). "Foto 01" é
  derivado da ordem, nunca gravado.
- **Um editor** (`EditorFotosDescritas`) em checklist, visuais, TH e Relatório de Imagens.
  Remover tira só a REFERÊNCIA — nenhum caminho apaga arquivo do bucket (referência pode ser
  compartilhada com relatório emitido).
- **Relatório de Imagens** (`relatorio_imagens` → formulário `imagens`): só fotos descritas +
  data + observação; equipamento/cliente/empresa vêm da ficha na geração. Rascunho livre;
  Baixar/Imprimir exigem ≥1 foto e todas descritas (regra SÓ deste ensaio). PDF HÍBRIDO próprio
  (`pdfVetorial/relatorioImagens.ts`): capa + 2 colunas com altura medida, descrição nunca
  cortada.
- **Seção 8.4 do relatório completo (5.2).** Folha `RELATORIO-IMAGENS.html` em
  `DOCUMENTOS_DISPONIVEIS`, escolhida como os outros ensaios (desmarcada; revisão só com foto).
  SÓ VETORIAL (`FOLHAS_SO_VETORIAIS`: iframes de rollback a pulam). MESMA fonte
  (`normalizarFotos(inj.imagens.fotos)`) e MESMO desenho (`prepararFotosDescritas` →
  `desenharFotosDescritas`) do avulso; sem capa própria, na paginação do relatório; entre o TH e
  o parecer. Com a 8.4 escolhida, finalizar exige ≥1 foto e todas descritas.
  `integracaoRelatorioImagens.test.ts` (paridade pelos bytes + mutante).
- **DOCUMENTO AVULSO É LEITURA PURA (5.1).** `gerarDocumentoDoEnsaio` e `gerarDocumentoImagens` NÃO
  gravam `nr13_relatorio_meta_atual`, `nr13_inspecao_atual` nem `nr13_injecao_atual` (chaves VIVAS do
  relatório em montagem noutra aba): entregam `fontes` ao gerador (`FontesDoModelo`). Sem `fontes`, o
  modelo lê as chaves — é o relatório completo. `avulsoSemEfeitoColateral.test.ts` (duas abas).
- Travado por `fotosDescritas.test.ts`, `documentoImagens.test.ts` e `relatorioImagens.test.ts`.

---

## 7. Organização do Relatório — ORDEM DE MONTAGEM E INJEÇÃO (fixa)

Esta é a ordem canônica. `DOCUMENTOS_DISPONIVEIS` em `src/features/relatorios/tipos.ts` deve segui-la,
e a auto-injeção insere as folhas de fotos/termo nas posições indicadas.

| # | Documento | Arquivo | Injeta de |
|---|---|---|---|
| 1 | Capa | `CAPA.html` | ficha do equipamento |
| 2 | Sumário | `SUMARIO.html` | — |
| 3 | Placa | `PLACA.html` | ficha; PMTA em 3 unidades (converter) |
| 3.1 | **Croqui do equipamento** | `CROQUI-EQUIPAMENTO.html` *(só vetorial, 07/12/2026)* | perspectiva 3D (controle de `nr13_modelo3d_`, ou a aprovada por IA em `nr13_perspectiva_ia_` se a geometria for a mesma) + dados + vistas 2D; só vaso com croqui salvo |
| 4 | **Caracterização** | `CLASSIFICACAO-RISCO.html` | dados do equipamento + categoria de risco |
| 5 | Prontuário | `PRONTUARIO.html` | memorial (fórmulas) + PMTA/PTH em kgf, bar, mpa |
| 6 | Resumo Memorial | `RESUMO-MEMORIAL.html` | ficha + fórmulas do "Ver Memorial" (não fixas); PMO/PMTA em MPa, kgf, bar |
| 7 | Memorial 1, 2, 3… | `MEMORIAL1/2/3.html` | cálculo de "Ver Memorial Completo"; folhas conforme tamanho do cálculo |
| 8 | Resumo do que foi inspecionado | `INSPECOES.html` | ficha + categoria |
| 9 | Verificação da documentação | `VERIFICACAO-DOCUMENTACAO.html` | só perguntas de documentação |
| 10 | Checklist 1, 2, 3 | `checklist1/2/3.html` | só as listas deles |
| 11 | **Fotos da documentação** | `FOTOS-DOCUMENTACAO.html` *(auto após checklist3)* | fotos da etapa de documentação (`fotosDocumentacao`) |
| 12 | Fotos do checklist | `CHECKLIST-FOTOS.html` *(auto-injetado após checklist3)* | fotos dos checklists 1-3 |
| 13 | Vis. Externo | `VISUAL-EXTERNO.html` | checklist "visual externo" |
| 14 | Registro Foto V.E | `VISUAL-EXTERNO-FOTOS.html` *(auto após VE)* | imagens do visual externo |
| 15 | Vis. Interno | `VISUAL-INTERNO.html` | checklist "visual interno" |
| 16 | Registro Foto V.I | `VISUAL-INTERNO-FOTOS.html` *(auto após VI)* | imagens do visual interno |
| 17 | Resultado inspeção e laudo | `CONCLUSAO.html` | — |
| 18 | ME | `ULTRASSOM.html` | medição de espessura |
| 19 | TH | `TESTE-HIDROSTATICO.html` | gráfico do TH + dados do equipamento |
| 20 | Fotos do TH | `TESTE-HIDROSTATICO-FOTOS.html` *(auto após TH)* | descrição breve + fotos do TH |
| 21 | Registro Seg. | `LIVRO-REGISTRO.html` *(TERMO-ABERTURA auto antes, se 1ª inspeção)* | livro de registro — no vetorial é a **seção 12** (12.1 termo, 12.2 registro; Fase 6.2) |
| 22 | Calibrações | `CERTIFICADO-CAL-MANOMETRO.html` / `CERTIIFCADO-CAL-PSV.html` | injetado ao fim — seção "Calibrações" do Modal lista as **3 últimas** calibrações (lote = 1 item); marcar um LOTE injeta **todas** as folhas `?calibId=` dele + põe o lote na fila de vínculo (`vincularProximoRelatorio` → validades do histórico) + os PDFs dos certificados PADRÃO por tipo entram no export/impressão (ver `nr13_rastreab_`) |

### §7-bis — Motor de assinatura do RELATÓRIO (carimbo flutuante, 14/07/2026)

- `public/rel-assinatura.js` (incluído em todas as folhas do relatório EXCETO `CAPA.html`,
  `SUMARIO.html`, `CAPA-LIVRO-REGISTRO.html` e `CERTIFICADO-CAL-*` — certificados têm assinatura
  própria/independente) sobrepõe **carimbos compactos** (engenheiro + técnico) em posição
  `absolute` logo acima do rodapé de cada `.page`/`.pagina` — **não empurra conteúdo**.
- **Filtro por folha:** cada assinante carimba só as folhas marcadas em `folhasRelatorio[]`
  (Funcionários; lista = `FOLHAS_RELATORIO_ASSINAVEIS` = `DOCUMENTOS_DISPONIVEIS` sem capa/sumário;
  default: Engenheiro todas, Inspetor nenhuma). Folhas auto-injetadas seguem a folha-pai
  (`*-FOTOS` → folha do ensaio; `FOTOS-DOCUMENTACAO`/`checklist1` → VERIFICACAO-DOCUMENTACAO;
  `CHECKLIST-FOTOS` → checklist3; `TERMO-ABERTURA` → LIVRO-REGISTRO, e no termo só o engenheiro).
- **Imutabilidade do relatório salvo:** na geração, `RelatorioMeta` congela `empresa` (cópia de
  `nr13_minha_empresa`) e `assinantes` (snapshots com nome, cargo, CREA, rubrica, camposExtras,
  folhasRelatorio). Os iframes do visualizador rodam com `&ctx=rel`; com esse param,
  `rel-empresa.js` e `rel-assinatura.js` usam os snapshots da meta — trocar rubrica/logo/cadastro
  depois NÃO altera relatório salvo. Sem `ctx=rel` (livro standalone etc.) ou sem snapshot
  (relatórios antigos), caem no dado vivo (`nr13_assinantes_rel_<TAG>` + `nr13_lista_phs`).
  Duplicar = relatório novo → snapshots refeitos com o estado atual; selects de assinante ficam
  desabilitados em relatório salvo (somenteLeitura).
- **Calibrações também congelam (20/07/2026):** `meta.certCalibracoes` (dados das folhas
  `?calibId=`, lidos pelos templates CERTIFICADO-CAL-* com preferência sobre a chave viva) e
  `meta.rastreabIds` (versões dos certificados padrão — ver soft-replace em `nr13_rastreab_`).
  Editar calibração/certificado depois NÃO altera relatório salvo; retrofit na 1ª reabertura
  de relatórios antigos, igual empresa/assinantes.

### §7-quater — RELATÓRIO FINALIZADO É UM ARQUIVO, NÃO UMA RECEITA (12/08/2026)

> **REGRA QUE NÃO SE QUEBRA:** relatório com `pdfRef` NÃO é remontado. Visualizar,
> imprimir, baixar e o Portal do Cliente servem o **arquivo**. `documentos` e `meta`
> continuam gravados só para auditoria.

Até aqui, salvar gravava a RECEITA (lista de templates + campos) e reabrir remontava os 27
templates com os dados **vivos**. Consequências medidas em produção: editar a ficha mudava a
Capa/Placa/Caracterização de relatório assinado; mexer no checkbox da conclusão mudava o
APTO/INAPTO de laudo antigo; corrigir uma margem num `.html` reescrevia todo documento já
emitido; e no Portal bastava o DevTools para adulterar o DOM e baixar um PDF falso com a logo
e a assinatura do engenheiro.

**No "Salvar"** (`Relatorios.tsx:salvarHistorico`), nesta ordem, e cada passo importa:
drenar a ponte → congelar `livroSnapshot` → `gerarPdfBytes` (com progresso) → SHA-256 →
upload em `<org>/relatorios/<uuid>.pdf` → só então gravar o histórico. Falha em gerar ou
subir **NÃO salva**.

`RelatorioSalvo` ganhou `pdfRef`, `sha256`, `geradoEm`, `paginas`, `pdfPendente`,
`livroSnapshot` — todos **opcionais**: sem `pdfRef` o relatório é legado e segue o fluxo
antigo. **Não há retrofit automático**: gerar o PDF ao abrir um relatório antigo produziria um
documento com os dados de HOJE carimbado como "o artefato daquela emissão".

Peças: `features/relatorios/artefatoRelatorio.ts` (hash, publicação, `artefatoDe`),
`components/VisualizadorPdf.tsx`, `pdfService.gerarPdfBytes`. Reusa a fila offline das fotos
(`fotos.salvarArquivo`), e `pdfPendente` vem de `fotos.arquivoPendente` — **nunca** de
`navigator.onLine`, que mente quando o servidor recusa com o navegador online.

### §7-quinquies — LIVRO DE REGISTRO: LACRE + TRAVA NO BANCO (12/08/2026)

Cada entrada nasce lacrada (`livroLacre.ts`): `sha256` do conteúdo canônico, `shaAnterior`
(elo da anterior) e `lacradaEm`. ~180 bytes por entrada, nenhum arquivo — congelar o livro
inteiro em PDF a cada inspeção cresceria ao quadrado, e a folha daquela inspeção já está
dentro do PDF imutável do relatório.

**Serialização CANÔNICA** (chaves ordenadas, sem os campos do lacre): sem isso um
`{...entrada}` reordenado acusaria de adulterada uma entrada íntegra, e o selo viraria ruído.
Entrada sem `sha256` é ANTIGA, não adulterada.

**A trava que impede vive no banco** — `supabase/livro_imutavel.sql`, aplicado em 12/08/2026.
O lacre DETECTA; detectar não é impedir (uma chamada à RPC pelo console alterava entrada
emitida). A regra: a sequência de entradas lacradas do valor novo precisa começar exatamente
pela do valor antigo. Recusa editar, apagar, reordenar e forjar o hash; permite acrescentar ao
fim, inserir ocorrência manual e retificar. Porta de manutenção: `set local nr13.manutencao = '1'`.

### §7-sexies — HISTÓRICO: 1 REGISTRO POR RELATÓRIO + ÍNDICE LEVE (14/08/2026)

> **REGRA QUE NÃO SE QUEBRA:** salvar um relatório grava DUAS chaves — o registro
> daquele relatório e o índice daquele equipamento. Nunca o histórico inteiro.

O histórico da organização vivia numa chave só, `nr13_historico_relatorios`, e cada
entrada carrega os snapshots congelados do §7-bis: `meta.empresa` com a LOGO em base64,
`meta.assinantes` com duas rubricas PNG, `meta.certCalibracoes` e o `livroSnapshot` —
~110 KB por relatório, medidos na conta `engyuricesar`. Salvar reescrevia o array
inteiro; a hidratação incremental (§2-ter) trazia a linha INTEIRA de volta em todo boot,
porque ela muda a cada emissão; e `listarVencimentos` fazia `JSON.parse` de tudo para ler
quatro datas. Com 100 relatórios: 10,8 MB reescritos e retransmitidos por emissão.

Modelo: `nr13_rel_<id>_<TAG>` (o relatório, a VERDADE) + `nr13_historico_indice_<TAG>`
(a lista) + `nr13_historico_relatorios` (legado, só leitura). Medido com 100 relatórios:
reescrita por save **10,8 MB → 170 KB**, leitura para listar **10,8 MB → 60 KB**.

**O conteúdo do `RelatorioSalvo` NÃO mudou.** Os snapshots continuam snapshots dentro do
registro — trocá-los por referência a dado vivo desfaria o §7-bis. Só o contêiner mudou.
`pdfRef` + `sha256` (§7-quater) seguem sendo a fonte do documento finalizado.

**Concorrência sem RPC nova:** o índice é DERIVADO. Dois aparelhos salvando relatórios do
mesmo equipamento ao mesmo tempo fazem a última gravação do índice vencer — mas os dois
REGISTROS existem em chaves distintas, e `listarIndice` recompõe o que faltar varrendo as
chaves daquela TAG (índice explícito da v2, não varredura do cache). Perder o índice custa
uma listagem mais lenta; perder o registro custaria o relatório.

**Migração** (`migrarHistoricoEmSegundoPlano`, chamada no `RotaProtegida` depois da
hidratação): idempotente, valida a contagem por equipamento e **não apaga o legado** — ele
é o backup e o fallback de quem ainda não rodou o código novo. Conta somente leitura
(Portal, assinatura vencida) não migra. O único caminho que ainda reescreve o array antigo
é a EXCLUSÃO de um relatório, e lá ele só encolhe.

### §7-septies — DOIS MOTORES DE PDF, E QUEM ESCOLHE (Fase 11, 04/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** o motor só decide o PDF de uma finalização
> **NOVA**. Documento já emitido abre SEMPRE o seu `pdfRef` arquivado. Nenhum
> PDF histórico é regenerado, nem quando o motor muda (§7-quater).

| motor | onde | o que produz |
|---|---|---|
| `raster` (rollback) | `pdfService.gerarPdfBytes` | html2canvas das folhas montadas — uma fotografia por página |
| `vetorial` (**PADRÃO desde 04/09/2026**) | `pdfVetorial/gerarRelatorio.ts` | texto real, Carlito embutida, tabelas e gráfico desenhados |

Quem escolhe: `features/relatorios/motorPdf.ts`. `?motor=vetorial` na URL vale
para uma sessão do visualizador; a chave global `nr13_motor_pdf` vale para a
organização; a URL vence a chave. **Ausência de valor = `raster`** — só a string
exata `'vetorial'` troca o motor, e é assim que o rollback custa um passo.

> **VIRADO EM 04/09/2026.** `nr13_motor_pdf = {motor:'vetorial'}` está gravado e
> o vetorial é o **padrão global**. Provado com uma finalização pelo fluxo
> normal, SEM parâmetro de URL: 12 páginas em 48.685 bytes (~4 KB/página),
> upload 200, `pdfPendente:false`, SHA conferido e reabertura servindo o MESMO
> arquivo com zero templates remontados. Os relatórios raster já arquivados
> foram baixados e conferidos byte a byte — inalterados. O rollback é
> `definirMotorPdf('raster')`, e o gerador raster continua no bundle.

O vetorial respeita a COMPOSIÇÃO do relatório (`pdfVetorial/composicao.ts`): a
seção só é emitida se a folha correspondente está em `documentos`. Sem isso o
documento afirmaria ensaios que o inspetor não selecionou.

**Certificados não recebem o novo layout.** O certificado do padrão
(`nr13_rastreab_`) entra com as páginas COPIADAS do PDF original pelo pdf-lib —
a mesma `anexarRastreabilidades` do raster; a folha de calibração
(`CERTIFICADO-CAL-*.html`) é rasterizada individualmente, porque não existe PDF
de origem. Falha em anexar volta NOMEADA em `falhasAnexo`. (Fase 7: certificado
interno EMITIDO entra pelos bytes arquivados — hoje vetoriais —; só a folha
LEGADA, sem `status`, ainda é rasterizada aqui.)

Folha de fotos só existe se houver foto: 0 → 0 folhas, 1–4 → 1, 5–8 → 2. Medições,
paridade campo a campo e limitações em
`docs/medicoes/2026-09-04-fase11-hardening.md`.

> **LIVRO DE REGISTRO E TERMO DE ABERTURA SAEM NO VETORIAL (Fase 6.2, 25/09/2026).** Até aqui o
> assistente oferecia o Livro (marcado por padrão) e o PDF o ignorava em silêncio: `FOLHA_DA_SECAO` não
> tinha seção para `LIVRO-REGISTRO`, `TERMO-ABERTURA` nem `CAPA-LIVRO-REGISTRO`. Agora são a **seção 12**
> (`pdfVetorial/livroRegistro.ts`), depois do parecer e antes dos anexos: **12.1 Termo de Abertura** (só
> quando a composição o traz — `montarListaComTermoAbertura`, livro da TAG vazio, NR-13 13.4.1.9; o Termo
> NÃO é selecionável) e **12.2 Registro de segurança desta inspeção** (a folha para colar no livro físico).
> Mesmas fontes das outras seções — meta, laudo do parecer, ficha, assinantes congelados —; o modelo ganhou
> só `livro` (`totalFolhas` de `nr13_livro_config_`, descrição, rascunho `nr13_termo_livro_`, quem assina o
> termo). A capa do livro não vira segunda capa. Sem lista ("tudo" da bancada) o livro NÃO entra. Nada aqui
> escreve no livro: o registro oficial segue manual (10B.2). Travado por `livroRegistroRelatorio.test.ts`.
> Medição: `docs/medicoes/2026-09-25-fase62-livro-termo.md`.

### §7-ter — RELATÓRIO SALVO NÃO SE EDITA (05/08/2026)

> **REGRA QUE NÃO SE QUEBRA:** relatório salvo é registro técnico assinado. Depois do
> "Salvar", NENHUM caminho do sistema pode alterar o documento — nem a UI React, nem o
> conteúdo dentro do iframe, nem as chaves por TAG que a folha grava. Quem quiser mudar
> alguma coisa usa **Duplicar** (nasce editável, com snapshots refeitos).

**Causa raiz do bug** (relatório salvo continuava editável): `somenteLeitura`
(`Relatorios.tsx`) é estado React e só alcançava a **UI React** — modal de configurações,
selects de assinante, botão Salvar. O conteúdo do relatório **não mora no React**: mora nos
27 templates de `public/arquivos-inspecao/`, que são preenchíveis por design
(`contenteditable`, `input`, `div` com `onclick`). A flag nunca era propagada para o iframe.
Pior: 3 templates **persistem** o que é digitado via `window.sbSalvar` —
`ULTRASSOM.html` (`nr13_med_esp_`, `nr13_med_grid_`) e `CONCLUSAO.html` (`nr13_laudo_`) —
contaminando o prontuário e os próximos relatórios da mesma TAG.
(`LIVRO-REGISTRO.html` já tinha trava própria, via `relatorioJaSalvo`.)

**Três camadas, e as três precisam existir** — a de DOM é visual e pode ser burlada pelo
DevTools; a de dados é quem realmente protege:

| Camada | Onde | O que faz |
|---|---|---|
| 1 · DOM | `src/features/documentos/somenteLeituraDoc.ts`, aplicada por efeito em `Relatorios.tsx` | `contenteditable=false`, `readOnly`, CSS de trava e bloqueio em **captura** de `beforeinput/keydown/keypress/paste/cut/drop/dragstart/click/dblclick`. `click` está na lista porque **todo `onclick` inline dos templates é ação de edição** (`selOpt`, `toggleCb`, `selectSN`, `removerFoto`, trocar logo/foto). `mousedown` fica **de fora** de propósito: sem ele o usuário não conseguiria selecionar e copiar texto. `MutationObserver` reaplica, porque os templates montam conteúdo depois do `DOMContentLoaded`. |
| 2 · Dados (iframe) | `public/sb-storage.js` | Com `ro=1` na query, `window.sbSalvar` **retorna sem gravar** — nada entra na ponte. Mesmo lugar do gate do papel `cliente`. |
| 3 · Dados (app) | `usePalcoDocumento` | Em documento somente leitura **não drena** `nr13_fila_ponte`. |

`paramsSomenteLeitura(true)` → `&ro=1` na URL do iframe. `documentoSomenteLeitura(search)` é
o espelho do gate do `sb-storage.js` do lado do app, para a regra ter **um único teste de
verdade** (`somenteLeituraDoc.test.ts`): mudar um sem o outro quebra o teste.

**Ordem que importa em `salvarHistorico()`:** drenar a ponte → `setSomenteLeitura(true)` →
`setVersao(v+1)`. Trancar antes de drenar **descarta** a medição de espessura/laudo digitada
enquanto o relatório ainda era editável. O bump de versão remonta os iframes para a folha
nascer já com `ro=1`.

Guardas de dados nos handlers (o gate visual do botão/`disabled` não basta):
`trocarAssinanteRel`, `trocarAssinanteTermoLivro`, `atualizarMetadados`, `setCampoMeta` e
`salvarHistorico` retornam cedo com `somenteLeitura`. `visualizar()` chama
`carregarAssinantesRel(..., { gravar: false })` — abrir um relatório salvo não pode regravar
`nr13_assinantes_rel_<TAG>`, que é chave viva compartilhada.

**Fora da regra, de propósito:** renomear (rótulo do histórico, não altera o documento),
excluir, e o retrofit de snapshots na 1ª reabertura de relatório antigo (§7-bis) — esse
último congela o que faltava, ou seja, protege a imutabilidade em vez de violá-la.

O Portal do Cliente usa a **mesma** trava (`travarIframeSomenteLeitura`), agora em
`features/documentos/` por ser compartilhada — antes vivia em `features/portal/`.

---

## 8. Prontuário

O prontuário deve puxar automaticamente: o **cálculo** (memorial), o **croqui 2D**
(`nr13_croqui2d_<TAG>`), a **logo e dados da empresa** (`nr13_minha_empresa`), e os dados do
**engenheiro responsável** para **assinar** (`nr13_lista_phs`). `PAGINAS_PRONTUARIO`
(`src/features/prontuarios/tipos.ts`) define as 6 folhas, nesta ordem fixa:

1. `PRONT-ULTRASSOM.html` — grade de espessuras (ultrassom) + croqui (SVG longitudinal do croqui
   2D; fallback: PNG legado `nr13_croqui3d_` → "Croqui não gerado") + rastreabilidade dos
   instrumentos + responsabilidade técnica.
2. `PRONT-CROQUI2D.html` — croqui 2D cotado (SVG gerado em runtime) + tabela de dimensões reais.
3. `PRONT-FOLHA-DADOS.html` — prancha técnica do equipamento.
4. `PRONT-PRONTUARIO.html` — dados construtivos + categorização de risco.
5. `PRONT-CONTINUACAO.html` — procedimentos, dispositivos de segurança e pontos de atenção.
6. `PRONT-MEMORIAL.html` — resumo dos cálculos do memorial.

Rodapés das 6 folhas são **sem paginação** (nº de página/total não impresso).

**Motor de assinatura (prontuário — implementado 13/07/2026):** Funcionários (`nr13_lista_phs`)
guarda por funcionário: `funcao` (cargo exibido), `camposExtras[{rotulo,valor}]`,
`folhasProntuario[]`/`folhasRelatorio[]` (quais folhas ele assina — pré-setado no cadastro;
default: Engenheiro todas / Inspetor nenhuma, inclusive para registros antigos sem o campo).
O visualizador do prontuário tem selects de Engenheiro/Técnico que gravam
`nr13_assinantes_pront_<TAG>` (`{engenheiroId, tecnicoId}`) antes de remontar os iframes.
`public/pront-assinatura.js` (incluído nas 6 folhas, antes do script inline) preenche o bloco
"Responsabilidade Técnica" com nome, função, CREA/Registro, campos extras e a imagem da
assinatura, respeitando `folhasProntuario` de cada assinante (não assina a folha → coluna limpa).
**Fallback:** sem a chave de assinantes ou ambos vazios → a folha mantém a assinatura fictícia
de exemplo ("Fulano Da Silva"). **Relatório: motor próprio em modo carimbo (ver §7-bis).**
Certificados de calibração ainda usam o fluxo antigo (ver PENDENCIAS.md).

> **AS FOLHAS 2 e 3 SÓ EXISTEM PARA VASO DE PRESSÃO (13/08/2026).** `PRONT-CROQUI2D` e
> `PRONT-FOLHA-DADOS` derivam do mesmo modelo do editor de croqui, que nunca soube desenhar
> caldeira nem autoclave — o prontuário delas saía com um desenho genérico que não é o
> equipamento e uma tabela de dimensões vazia, num documento assinado por engenheiro.
> `paginasProntuario(tipo)` (`features/prontuarios/tipos.ts`) é a fonte única: dela saem os
> iframes do visualizador, o `page`/`total` de cada folha e — porque impressão e PDF
> rasterizam `.prontuario-preview` — também o papel e o arquivo. O Portal do Cliente usa a
> MESMA função (`info.tipo` do equipamento), senão o cliente receberia duas folhas que o
> engenheiro não vê. O botão "Croqui 2D do Equipamento" também passou a aparecer só para
> vaso.

> **`PRONTUARIO-RECONSTITUICAO-1..4` NÃO EXISTEM neste repositório (verificado em 04/09/2026).**
> Este parágrafo dizia que elas "seguem como folhas do relatório (ver §7)" — o §7 não as lista,
> `DOCUMENTOS_DISPONIVEIS` não as contém, não há arquivo em `public/` com esse nome e nenhuma
> referência em código (`find public -iname "*recons*"` e `grep -ril reconstitui public/` voltam
> vazios). Ficam registradas aqui como folhas do prontuário do fabricante que nunca chegaram a
> ser portadas para este sistema; quem for criá-las começa do zero, não de um arquivo existente.

`obterOuCriarMeta(tag)` grava `nr13_prontuario_meta_<TAG>` (nº `REL-<timestamp>` + data de emissão, reusado
entre reimpressões) nas AÇÕES que precisam do número: Visualizar (do formulário), Salvar e Emitir — nesta, ANTES
de gerar o PDF, para o número do papel ser o do registro. Abrir a TAG NÃO cria a meta (Fase 6.1): criava-a até
para equipamento sem prontuário. Sem meta, a prévia mostra "—". **Abrir é 100% leitura:** a pré-seleção do
engenheiro (exatamente 1 cadastrado e nenhum escolhido) e a troca no select vivem no estado da tela, vão ENTREGUES
ao gerador (`FontesProntuario.assinantes`) e só são gravadas em `nr13_assinantes_pront_<TAG>` por Salvar ou Emitir
(nesta, antes do PDF). Seleção já gravada vence a pré-seleção. O croqui vem direto de `nr13_croqui2d_<TAG>` — nada é regravado na abertura.

> **ABRIR O PRONTUÁRIO NÃO GRAVA DADO TÉCNICO (Fase 6.1, 24/09/2026).** Abrir, pré-visualizar, imprimir e
> baixar são LEITURA em relação a `nr13_med_grid_<TAG>` e `nr13_med_esp_<TAG>` — chaves do editor de medições
> do RELATÓRIO. A espessura do container escolhido no formulário (`containerEnsaioId`) vai ENTREGUE ao gerador
> (`FontesProntuario.espessura`, `features/prontuarios/espessuraProntuario.ts`); o rollback em iframe a recebe
> só pelo palco (`usePalcoDocumento({ sobrepor })`), junto com `nr13_prontuario_atual`, que também deixou de ser
> gravada. A capa usa o engenheiro que assina o prontuário, nunca `nr13_relatorio_meta_atual`. Antes, abrir
> `/prontuarios?tag=X` sem container apagava no servidor a grade, a espessura requerida manual e o aparelho.
> Travado por `prontuarioSemMutacao.test.ts`. Medição: `docs/medicoes/2026-09-24-fase61-p0-prontuario-medicao.md`.

**Editor de Croqui 2D (ex-Modelador; render 3D removido em 11/07/2026 — sem three.js):** overlay
com formulário (`PainelElementos`) + preview 2D ao vivo (`gerarCroquis2d`, função pura sobre
`ModeloVaso`). O save alimenta a folha 1 (SVG longitudinal), a folha 2 (`nr13_croqui2d_<TAG>` —
SVGs substituem o desenho genérico do `PRONT-CROQUI2D.html`) e a folha 3 (`nr13_folha_dados_<TAG>`
— bocais, pesos e dimensões reais do `PRONT-FOLHA-DADOS.html`). Sem o modelo salvo, as folhas
mantêm o comportamento genérico/vazio de sempre (fallback).

**Croqui 2D é OPCIONAL e vive só no Prontuário** (gates removidos em 20/07/2026 a pedido do
usuário): o memorial salva sem abrir o editor e "Ver Memorial Completo" da ficha abre o documento
direto. Único ponto de edição: botão "Croqui 2D do Equipamento" em Prontuários. O editor continua
pré-preenchendo do memorial ao abrir (`carregarOuPreCarregar` re-sincroniza Ø, espessuras, tampos,
material e bocais do `nr13_vaso_<TAG>`, preservando comprimento/virolas/suporte já digitados;
comprimento sugerido pelo volume de `nr13_cat_<TAG>` quando vazio). Sem croqui salvo, as folhas
do prontuário usam os fallbacks ("Croqui não gerado" / desenho genérico).

### §8-bis — PRONTUÁRIO EXISTENTE ANEXADO EM PDF (20/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** o PDF que o cliente já tinha entra como ele é. Nada de OCR,
> de extrair campos, de converter para o modelo interno, de rasterizar ou de remontar — e
> ele **não se passa** pelo prontuário que o sistema gera. `origem: 'anexado'` no registro,
> `PDF ANEXADO` na tela. Medição: `docs/medicoes/2026-09-20-anexar-prontuario.md`.

Um prontuário passa a entrar por dois caminhos, e os dois convivem no mesmo equipamento:
**A ·** montado aqui (formulário → prévia → Emitir) e **B ·** o PDF existente, anexado.

- **Nenhuma família de chave nova.** O anexo é um documento da MESMA lista append-only da
  Fase 12A (`nr13_pront_emitido_<TAG>`) e uma linha do MESMO índice (`nr13_pront_indice`).
  Um segundo catálogo significaria duas listas para conciliar e duas regras de
  imutabilidade. O arquivo vai para `<org>/relatorios/<uuid>.pdf` pela mesma
  `publicarArtefato` — a pasta imutável do §4-quinquies —, com SHA-256 dos bytes ENVIADOS.
- **DOIS pontos de entrada, UM serviço** (`features/prontuarios/anexoProntuario.ts`) e UM
  modal (`ModalAnexarProntuario`): da FICHA o equipamento já vem decidido (`tag` fixa, bloco
  só leitura); da LISTA o primeiro passo é escolher o equipamento pelo catálogo da projeção
  (`buscar_equipamentos`) — nunca `lerTudo`.
- **O anexo não é revisão do nosso documento.** `emissaoAtual` devolve a última emissão
  GERADA aqui; `revisaoDe` conta só as geradas (anexo = 0) e a linha do índice nasce com
  `revisao: null`. Anexar não apaga nem substitui o documento emitido, e emitir não apaga o
  anexo.
- **Validação em camadas, e a que importa é a última:** extensão, MIME declarado, vazio,
  tamanho (8 MB) e a **assinatura real dos bytes** (`%PDF-`) — é a única que um `.docx`
  renomeado não engana. Arquivo inválido não gera registro NEM upload.
- **Ordem que importa:** validar → publicar o arquivo → gravar o registro → indexar. Falha no
  upload não grava nada; registro apontando para arquivo inexistente seria pior. Órfão no
  bucket é possível (processo morto no meio) e é inofensivo: ninguém o lista e o Portal só
  autoriza path CITADO em chave do cliente.
- **Duplo clique não duplica:** `registrarEmissao` deduplica por `sha256` — a tela também
  trava o botão, mas a garantia está no serviço, onde o teste alcança.
- **Offline:** usa a fila das fotos. O registro nasce `pdfPendente` (de `arquivoPendente`,
  nunca de `navigator.onLine`) e a tela escreve "aguardando sincronização".
  `confirmarEnvios` + `confirmarEnvioNoIndice` apagam esse aviso quando o arquivo sobe —
  aviso que não some deixa de ser aviso. Quem dispara é o SERVIÇO
  (`agendarConfirmacaoDeEnvios`), não um efeito do React.
- **Abrir serve o ARQUIVO** (`bytesDaEmissao`), nunca uma remontagem. A aba é RESERVADA na
  mesma pilha do clique (`features/prontuarios/abrirArquivo.ts`): `window.open` depois do
  `await` da busca dos bytes é barrado como popup em aparelho que ainda não tem o arquivo no
  cofre — e some em silêncio. Bloqueador que recusa até a reserva vira download por âncora.
- **Badge do catálogo:** `equipamentos_index.tem_prontuario` passou a aceitar também
  `nr13_pront_emitido_<TAG>` (`supabase/busca_manutencao.sql` + o backfill
  `supabase/prontuario_anexado_badge.sql`). Sem isso o catálogo escrevia "Sem Prontuário"
  sobre um equipamento cuja lista de `/prontuarios` mostra um documento.
- **Portal serve o ARQUIVO (Fase 6.3, 25/09/2026):** `nr13_pront_emitido_` entrou na carga do Portal
  (`PREFIXOS_POR_TAG`; `sanearParaPortal` tira as retiradas). O vigente — gerado OU anexado, pela mesma
  `resolverProntuarioVigente` — abre pelo `pdfRef` → `portal_arquivo` → os mesmos bytes (visualizar, baixar,
  imprimir). Antes o Portal remontava as folhas `PRONT-*.html` com os dados de HOJE. Emissão sem arquivo =
  indisponível, nunca remontagem. **Sem emissão/anexo vigente: "Prontuário ainda não emitido", sem botão**
  (decisão do dono, Opção B) — rascunho não é documento, e a Edge não entrega mais ao cliente
  `nr13_prontuario_`, `nr13_prontuario_meta_` nem `nr13_assinantes_pront_` (`FORA_DO_PORTAL`). O PDF do
  fabricante segue em item próprio e nunca vira o prontuário oficial. `features/portal/prontuarioPortal.ts`,
  travado por `prontuarioNoPortal.test.ts`. Medição: `docs/medicoes/2026-09-25-fase63-portal-prontuario.md`.
- **Fase 3 (23/09/2026) — cache miss não é ausência.** A lista da TAG vem de
  `carregarEmissoes` (cache → leitura DIRIGIDA de só aquela chave), e a duplicidade por SHA é
  decidida **antes** do upload: o mesmo PDF na mesma TAG devolve o registro existente com
  `jaAnexado` (o modal diz "já está anexado" e nada sobe — o bucket de documentos não tem
  DELETE, então upload repetido seria órfão permanente). Offline **sem** cópia local da lista:
  recusa ANTES do upload, com mensagem clara; offline **com** cópia: fila das fotos, como antes.
  **Online, o SERVIDOR decide a duplicidade, mesmo com o cache presente**
  (`emissoesConferidasNoServidor`: `lerLinhaDoServidor` só daquela chave + reconciliação do cache
  por `semearEquipamentoDetalhado`, união com o cache local). Cache presente porém desatualizado
  (aparelho A anexou, B tinha a lista de antes) subia o mesmo PDF de novo — provado no E2E com
  o mutante. Corrida perfeita entre dois aparelhos (os dois leem antes de qualquer um gravar)
  ainda pode subir dois arquivos: P3, exige caminho determinístico por SHA ou RPC.
  `registrarEmissao` também lê dirigido, mas nunca recusa (roda depois do upload).
  A ficha ganhou **Baixar** (mesmos bytes do Visualizar, nome original). Excluir o prontuário
  (`removerDoIndice`) tira só a linha de RASCUNHO — antes levava junto as linhas de emitidos e
  anexados, e a ficha e `/prontuarios` discordavam sobre a mesma fonte.
- **Um slot na ficha (24/09/2026).** Regra de produto: 1 equipamento = 1 prontuário VIGENTE.
  Os blocos "Prontuário NR-13" (lista) e "Prontuário do Fabricante" (área de envio) saíram do fim
  da ficha; o prontuário mora num slot compacto do card do topo (`ProntuarioDoEquipamento`).
  Quem decide o que vai nele é `prontuarioVigente.ts`, sem regravar nada.
- **REGRA DEFINITIVA — 1 VIGENTE + HISTÓRICO, política NOVA VERSÃO (24/09/2026).**
  `prontuarioVigente.ts` é a PORTA ÚNICA: a ficha (`resolverProntuarioVigente`, sobre
  `nr13_pront_emitido_<TAG>`) e `/prontuarios` (`agruparPorTag`, sobre o índice) usam o MESMO
  `compararVersoes`: `geradoEm` → carimbo `PRONT-<ms>` do id → posição. **A ordem do array
  sozinha não é critério** (merge da Sync V2 não promete ordem); `revisaoDe` também passou a
  contar pela cronologia — contando pela posição, a ficha chamava de "Rev. 01" o que o índice
  chama de "Rev. 02". A origem (gerado/anexado) é só metadado: o mais recente vence. Rascunho
  NUNCA é vigente (a linha `rascunho` do índice é "Continuar nova revisão"); item com
  `removidoEm` não conta; `nr13_pront_fab_<TAG>` é DOCUMENTO LEGADO, NÃO versão do prontuário
  (dos 8 auditados, 1 parece manual de compressor, e o sistema não classifica conteúdo): só
  ocupa o slot sem emissão ("PDF DO FABRICANTE · LEGADO"), nunca vira emissão, e com
  prontuário na fonte principal fica em `legado` — FORA do histórico e da contagem, na seção
  "Documentos legados" do modal (link "Documento legado" no slot).
  **Atualizar prontuário** = anexar como nova versão (o modal diz que o atual vai para o
  histórico); mesmo SHA do vigente → "já é o prontuário vigente"; SHA de versão antiga → "já
  está no histórico" (sem duplicar nem promover). `/prontuarios` mostra UMA linha por TAG
  (projeção na tela; o índice não mudou de formato) com "Histórico (N)" →
  `ModalHistoricoProntuario` (read-only, Abrir/Baixar pelos bytes, leitura dirigida para TAG
  fora do cache). O PDF do fabricante segue em /prontuarios, no Portal e na recuperação.
  `/prontuarios?tag=X` abre a TAG (`&editar=1` vai ao formulário). Travado por
  `__tests__/prontuarioVigente.test.ts`.
- Travado por `__tests__/anexoProntuario.test.ts` e `__tests__/abrirArquivo.test.ts`.

---

## 9. Pendências conhecidas (gaps vs. esta estrutura)

> **LISTA VIVA: `PENDENCIAS.md` na raiz do repo** — checklist atual de pendências (deploy manual,
> fase do motor de assinatura, polimentos). REGRA: ao concluir um item de lá, REMOVER o item do
> arquivo e commitar (o arquivo encolhe até ser deletado). Os blocos abaixo são histórico
> detalhado; a lista viva é a fonte do que ainda falta.

> **Controle de Acesso multi-papel + Portal do Cliente + Sessão Única: CÓDIGO IMPLEMENTADO**
> (plano em `PLANO-CONTROLE-DE-ACESSO.md`). Pendências de DEPLOY (manuais, pelo dono do projeto):
> 1. Rodar `supabase/acesso_setup.sql` no SQL Editor do Supabase (idempotente; backfill
>    `org_id = user_id` mantém o comportamento atual até criar sub-logins).
> 2. Deploy das Edge Functions `org_admin` e `portal_cliente` (Dashboard → Edge Functions).
> 3. Conferir o trigger `handle_new_user`: não pode sobrescrever `org_id`/`papel`/`cliente_id`
>    (ver comentário no fim do acesso_setup.sql).
> O frontend tem fallback: antes do SQL, tudo segue por `user_id` (deploy do código é seguro).
> Peças: `src/services/{auth,storage,orgAdmin}.ts`, `src/pages/Acesso.tsx`, `src/pages/portal/*`,
> guards em `src/app/Rota*.tsx`, seção "Acesso ao Portal" em Empresas.

> **Redesign "Forja" (03/07/2026):** design system em `design/` (fonte da verdade visual) —
> paleta steel/âmbar, sidebar escura, Space Grotesk/IBM Plex (self-hosted), sprite SVG próprio
> (`src/components/Icone.tsx`, sem lucide/emoji). Novidades: Dashboard com vencimentos
> (`src/services/vencimentos.ts`), rota `/equipamentos` (lista; `/dashboard` é o painel),
> `/vencimentos`, `/livro-registro`, Calibrações→Rastreabilidade (merge de PDF no relatório via
> pdf-lib em `rastreabilidadeService.ts`), Acessos com permissões por módulo
> (`src/services/permissoes.ts`, aplicadas no menu/rotas do Layout).

> **Google Maps/Places nos clientes (03/07/2026): PENDÊNCIAS DE DEPLOY (manuais, pelo dono do projeto)**
> A tela "Empresas" usa a chave `VITE_GOOGLE_MAPS_KEY` (arquivo `.env`, NÃO commitado) para a
> busca de empresas (Places API New, REST) e o mapa do detalhe do cliente (Maps Embed API).
> 1. **Criar a variável `VITE_GOOGLE_MAPS_KEY` no ambiente de deploy** (Vercel/Netlify/etc. →
>    Environment Variables). O `.env` local não vai no push; sem a variável no build de produção,
>    busca e mapa ficam desativados (o resto da tela funciona normal).
> 2. **Restringir a chave no Google Cloud Console** (APIs & Services → Credentials → a chave):
>    - Application restrictions: **HTTP referrers**, com os domínios do app
>      (ex.: `https://SEU-DOMINIO/*` e `http://localhost:*` para dev).
>    - API restrictions: permitir SOMENTE **Places API (New)** e **Maps Embed API**.
>    **Por quê:** chaves `VITE_*` ficam embutidas no bundle JavaScript público — qualquer pessoa
>    que abrir o site consegue ler a chave. Sem restrição, ela pode ser usada por terceiros em
>    outros sites/apps, consumindo sua cota e **gerando cobrança no seu cartão do Google Cloud**.
>    Com a restrição por referrer, a chave só funciona a partir do seu domínio; com a restrição
>    de APIs, mesmo vazada não serve para outros serviços do Google.
> 3. No painel do Google Cloud, ativar as APIs **Places API (New)** e **Maps Embed API** no
>    projeto da chave (sem isso a busca retorna erro 403).

> **Painel Admin robusto (03/07/2026): PENDÊNCIA DE DEPLOY (manual)**
> Rodar `supabase/admin_stats.sql` no SQL Editor do Supabase (idempotente). Cria a função
> `admin_usage_stats()` (SECURITY DEFINER, só role admin) que agrega por usuário: equipamentos
> por tipo, inspeções, relatórios salvos, PDFs/impressões (contador `nr13_uso_contadores`,
> incrementado em Relatórios) e sub-logins criados. Sem o SQL, o painel funciona e essas
> colunas mostram "—". O aviso vermelho de expiração (≤30 dias) usa `nr13_acesso_expira_em`
> gravada no login — não depende do SQL.

> **Troca de senha pelo usuário (08/07/2026): PENDÊNCIA DE DEPLOY (manual, no painel Supabase)**
> O usuário troca a própria senha em três frentes: **"Trocar minha senha"** na tela de login
> (e-mail + senha atual + nova — SEM e-mail/SMTP, funciona sem nenhuma config), botão
> **"Trocar Senha"** na sidebar (logado; código por e-mail OU senha atual) e **"Esqueci minha
> senha"** na tela de login (código por e-mail). Superadmin segue resetando pelo painel Admin
> (`reset_password`) e o mestre pelo Acessos (`resetar_senha` da org_admin) — sem e-mail.
> Para o **código por e-mail** funcionar, configurar no Supabase Dashboard:
> 1. **Authentication → Email Templates → "Reset Password"**: o corpo do e-mail PRECISA conter
>    `{{ .Token }}` (código de 6 dígitos). O template padrão só tem `{{ .ConfirmationURL }}`
>    (link) — sem o `{{ .Token }}` o fluxo de código falha. Exemplo de corpo:
>    `<h2>Troca de senha</h2><p>Seu código de confirmação: <b>{{ .Token }}</b></p><p>Ele expira em 1 hora. Se você não pediu a troca, ignore este e-mail.</p>`
> 2. **SMTP próprio (recomendado p/ produção)**: Authentication → SMTP Settings. O e-mail
>    embutido do Supabase tem limite de ~2 mensagens/hora (só para testes) — em produção,
>    configurar um SMTP (Resend/Brevo/etc.) senão os códigos param de chegar.
> 3. Rate limit no app: 1 envio por minuto por usuário (cooldown de 60s na UI); código expira
>    em 1h (padrão "Email OTP Expiration" em Auth → Providers → Email).
> Enquanto o template não for ajustado, o usuário logado ainda troca a senha pela aba
> **"Senha atual"** do modal — esse caminho não usa e-mail nenhum.
> Código: `enviarCodigoTrocaSenha`/`trocarSenhaComCodigo`/`trocarSenhaComSenhaAtual` em
> `src/services/auth.ts`, `src/components/ModalTrocarSenha.tsx`, modo "recuperar" em Login.tsx.

> **Cadastro automático de trial 48h (19/07/2026): IMPLANTADO** (código + config).
> Fluxo: Login → "Testar o sistema gratuitamente por 2 dias" (só aparece com a flag ligada) →
> form do lead → código por e-mail (verifyOtp type 'signup') → Edge Function `trial` ativa
> server-side (`ativo=true, plano='trial', acesso_expira_em=+48h`) → seed de demonstração
> (`demoSeed.ts`, TAGs DEMO-*) → barra regressiva (`BarraTrial`). Bloqueios do trial:
> `imprimirRelatorio`/`exportarPdf`/`exportarPdfLivroCompleto` (funis únicos), `<a download>` do
> prontuário do fabricante e importação de planilha (só assinantes). Enforcement no servidor:
> `trial_setup.sql` (tabela `config_global`, trigger `trg_proteger_campos_sensiveis` impede o
> usuário estender o próprio prazo, RLS `acesso_vigente()` bloqueia ESCRITA no app_storage de
> conta expirada). Admin: toggle "Permitir cadastro automático" + badge TRIAL + "Liberar acesso
> completo" (converte: `plano='completo'`). Config já aplicada no Supabase em 19/07: toggle
> "Confirm email" LIGADO, `trial_setup.sql` executado, edge `trial` deployada. A geração de
> PDF é 100% client-side — bloqueio de documentos é no bundle/UI (não existe endpoint de PDF).

Nenhuma pendência estrutural aberta. Itens já resolvidos:
- ✅ "Fotos da documentação" (folha #11): grupo `fotosDocumentacao` no `FormularioChecklist` +
  `FOTOS-DOCUMENTACAO.html`, auto-injetado após `checklist3` e antes de `CHECKLIST-FOTOS`.
- ✅ Base de enquadramento confirmada em kPa × m³ > 8 (§4).

Sugestões futuras (não bloqueiam): auditoria de responsividade mobile folha a folha; revisão de
`@media print` em cada template para garantir A4 exato sem corte/rodapé empurrado.

---

## 10. Convenções ao alterar o sistema

- Nova folha de relatório → criar HTML em `public/arquivos-inspecao/`, ler dados das chaves do §2 no
  `DOMContentLoaded`, e posicioná-la em `DOCUMENTOS_DISPONIVEIS` (ou na auto-injeção) conforme §7.
- Toda folha nova segue as regras de fotos/impressão/responsividade do §5.
- Qualquer dado novo que o usuário salve deve ser gravado em chave do §2 para poder ser injetado.

---

## 11. Assinatura recorrente (Kiwify) — implantado em 27/07/2026

Trial de 48h → paywall → checkout → o sistema libera sozinho. Conta sem assinatura em dia vira
**somente leitura** (NÃO desloga). Spec: `docs/superpowers/specs/2026-07-26-assinatura-kiwify-design.md`.

### Estados (fonte da verdade: Postgres, na linha do MESTRE da org)

| Status | Entra quando | Pode |
|---|---|---|
| `trial` | Cadastro automático 48h | Tudo, menos PDF/impressão/importação |
| `ativa` | `compra_aprovada` / `subscription_renewed` (+30 dias) | Tudo |
| `graca` | `subscription_late` (piso de 5 dias, alinhado à retentativa de cartão da Kiwify) | Tudo + barra âmbar |
| `cancelada_no_prazo` | `subscription_canceled` com período pago em aberto | Tudo até `assinatura_ate` |
| `somente_leitura` | Prazo venceu · chargeback · reembolso | Lê tudo; não escreve, não gera PDF |

`assinatura_ate` **nulo = SEM VENCIMENTO** (conta vitalícia liberada pelo Admin) — nunca rebaixa.
A regra vive em 3 lugares que precisam concordar: `src/features/assinatura/maquinaEstados.ts`,
`assinatura_status_org()` no SQL e a Edge Function. `consistenciaEdge.test.ts` trava front↔edge.

### Peças

- `supabase/assinatura_setup.sql` — colunas em `profiles`, backfill, `assinatura_status_org()`,
  `assinatura_org()` (RPC lida pelo front), RLS de escrita em `app_storage` (exige
  `acesso_vigente()` **e** `assinatura_permite_escrita()`), tabela `kiwify_eventos`.
- `supabase/functions/kiwify_webhook/` — recebe os 6 eventos. Autentica por **segredo na query**
  (`?s=`), porque a Kiwify não documenta HMAC. **Verify JWT precisa ficar DESLIGADO** na função,
  senão o gateway recusa antes (a Kiwify não manda Authorization).
- `src/services/assinatura.ts` — espelho local; `BarraAssinatura` / `ModalAssinatura` (checkout em
  nova aba + polling de 10s); `ModalAviso` é o modal global de bloqueio/sucesso.
- Admin: coluna de status + seção "Eventos Kiwify sem conta" (pagamento cujo e-mail não casou) com
  vínculo manual.

### Regras que não podem ser quebradas

- **O e-mail casa por igualdade exata (`.eq`), NUNCA `ilike`** — `_`/`%` são coringas e casariam a
  conta errada, liberando/bloqueando quem não devia.
- As colunas legadas `plano`/`acesso_expira_em` continuam mandando no **login**; quem grava
  assinatura (webhook e ações do Admin) precisa gravar as duas coisas, senão a conta "ativa" não
  entra ou a "liberada" não escreve.
- Evento sem conta identificada vira **órfão** em `kiwify_eventos` — nunca se chuta um perfil.

### §11-bis — Painel: a cobrança real manda (30/12/2026)

> **REGRA QUE NÃO SE QUEBRA:** o painel do dono mostra o que foi COBRADO. Nunca um preço padrão,
> nunca "Ativa" para conta vencida; a tag manual só vence a cobrança em Vitalício e Interna.

- `supabase/assinatura_pagamentos.sql`: tabela `pagamentos_assinatura` (Asaas + Kiwify), dados do comprador
  em `asaas_assinaturas` e a RPC `admin_assinaturas()` (só admin). Regra da tela: `assinaturaConta.ts`.
- Edge `asaas_sync`: liga assinatura/cobrança avulsa do Asaas a uma conta (o dono escolhe; a conta Asaas
  é dividida com outros sistemas, nada é ligado por e-mail sozinho) e confere todas uma vez por dia.
- Atraso/cancelamento/estorno só mexem na conta se a assinatura já foi paga e não há outra em vigor (`afetaConta`).
- Kiwify: a primeira compra chega como `order_approved`; a validade vem de `access_until`, não de "+30 dias".

### Pendência

O payload real da Kiwify não é público: o parser lê por tentativa. Validar com uma compra de teste
e, se o e-mail vier em campo não previsto, acrescentar o caminho em `parser.ts` **com teste**.

---

## 12. Escala e laboratório — produção não é banco de teste (01/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** massa de escala, benchmark, gate de 1k/10k/50k e stress
> test rodam **somente em Supabase local** (`npx supabase start`). O projeto de produção
> do NR-13 — **`qqsesrntfvmdxqxrfvmw`** — nunca recebe massa.

**O que motivou a regra, medido.** O ciclo de 20/ago a 20/set fechou com **8,32 GB de
Cached Egress contra 5 GB de cota (166%)**, excedente de 3,32 GB. O grace period venceu
em 16/08 e o projeto passou a exibir `EXCEEDING USAGE LIMITS` — a um passo de responder
**402** para os clientes pagantes. A distribuição diária bate dia a dia com os gates da
Fase 9 rodados contra o banco de produção: picos de ~1 GB/dia em 21–23/08 (instalação da
9A/9B/9C), 25/08 (os 50.000 relatórios da 9E) e o maior deles em **29/08, ~1,8 GB** (gate
de 50k da 9F.1). Nos dois dias seguintes, sem laboratório rodando, o consumo foi a zero.
Quinze usuários ativos no mês não produzem 8 GB — os gates produzem.

**Produção passa a servir só para:** rollout controlado, organização de teste, poucos
registros reais, validação funcional e rollback.

**Onde a trava vive:** `scripts/massa-escala/seguranca.mjs`.

| peça | o que faz |
|---|---|
| `REF_PRODUCAO_NR13` / `REFS_PROIBIDOS` | lista de refs onde massa é proibida em absoluto |
| `refDoProjeto(url)` | extrai `<ref>` de `https://<ref>.supabase.co`; `null` para local |
| `ehProducaoProibida(url)` | a trava; **fail-closed** — URL ausente/ilegível conta como proibida |
| `validarAlvo(...)` | usada por `gerar.mjs`; avalia o bloqueio **antes** de qualquer permissão |

**`NR13_PERMITIR_PRODUCAO=1` NÃO destrava esta regra**, e há teste que garante isso
(`massa.test.mjs`). A variável continua existindo para o caso legítimo de apontar o
gerador a um projeto hospedado descartável; contra o projeto que atende cliente pagante
não existe caso legítimo. Uma trava que se destrava com variável de ambiente é a que se
destrava às 2 da manhã, no meio de um gate, "só para medir uma coisa".

**`limpar.mjs` também é travado** — ele é o que APAGA, e antes desta mudança não tinha
guarda de produção nenhuma: bastava `--org` na lista branca e uma URL de produção.

Testes: `node --test scripts/massa-escala/massa.test.mjs` (35). A suíte do app segue em
`src/**/*.test.ts` e não cobre `scripts/` — os dois runners são separados de propósito.

---

## 13. SQL em produção se confere por HASH, não por leitura (02/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** antes de rodar um arquivo `.sql` no SQL Editor do
> dashboard, compare o **SHA-256 do texto que está no editor** com o do arquivo do
> commit validado. Só rode se for igual.

O que motivou, medido no rollout da 9F.3: o texto chega ao editor por transcrição
(base64 → `atob` → `setValue`, porque o Monaco fecha aspas e colchetes sozinho e
corrompe SQL digitado). Num dos cinco arquivos a transcrição trocou **um byte** —
`array_agg` virou `array_agh`, no offset 5233 de 16.263. Tamanho idêntico, invisível
na tela.

Aquele arquivo (`busca_consulta.sql`) começa com dois `drop function if exists`,
obrigatórios porque o tipo de retorno da RPC muda. Rodar o texto corrompido teria
falhado **depois** dos drops: `buscar_equipamentos` derrubada e a tela de equipamentos
sem catálogo nenhum — a "tela morta" contra a qual o próprio arquivo põe guarda no topo.

Localizar é barato: hash por bloco de 2 KB para achar o bloco, depois por 64 bytes
dentro dele. **"Success" não é verificação** — confirma que o servidor executou o que
recebeu, não que recebeu o que você escreveu. Depois de rodar, conferir por
estrutura/`prosrc`/`proacl`, nunca pela mensagem.

Registro completo do rollout, com a ordem dos arquivos e o que foi verificado em cada
um: `docs/medicoes/2026-08-31-9f3-calibracoes.md` §13.

## 14. Ação destrutiva na interface exige identificação EXATA (04/09/2026)

> **REGRA QUE NÃO SE QUEBRA:** automação que EXCLUI registro pela tela precisa
> provar o alvo por **id → nome no MESMO card → botão dentro daquele card**.
> Ambiguidade PARA, em vez de escolher.

O que motivou: uma automação tentou excluir a empresa `ZZ TESTE CRIACAO CLIENTE
LTDA` procurando o botão assim — subir até 6 ancestrais e casar se o texto do
ancestral contivesse o nome. Um desses ancestrais é o **contêiner da lista
inteira**, cujo texto contém o nome de todos os registros. A condição deu
verdadeira para o PRIMEIRO botão Excluir da página e apagou outro cliente
(`TERCAL`), restaurado depois com os campos capturados antes da exclusão.

O defeito não é o regex: é procurar o alvo pelo TEXTO DE UM ANCESTRAL. Subir na
árvore aumenta o escopo até englobar a lista toda, e "este elemento contém o
nome" deixa de significar "este elemento É o registro".

`scripts/automacao/selecaoSegura.mjs` é a regra executável — a busca só DESCE,
nunca usa `parentElement`, e recusa: sem id, nome divergente, id inexistente,
id duplicado, nenhum botão ou mais de um. O padrão antigo ficou preservado no
módulo (`__padraoInseguroSobeAncestrais`) para o teste **demonstrar** que ele
escolhe o card errado, em vez de a afirmação ficar só no comentário.

Testes: `node --test scripts/automacao/selecaoSegura.test.mjs` (8). O modo
DIRETÓRIO do `--test` está quebrado no Node 24 deste repositório — vale também
para `scripts/massa-escala/`; usar sempre o caminho do arquivo.

Não se aplica só a exclusão: vale para qualquer ação irreversível disparada por
automação (arquivar, trancar registro do Livro, resetar senha).

## 15. Identidade visual — redesign "Cobalto" (definida pelo dono em 18/11/2026)

> **A identidade do sistema é o protótipo `docs/design/prototipo-cobalto/`** (index.html +
> tokens.css), inspirado no SimplesDental. Substitui a paleta "Aço Frio" (25/10/2026), que
> fica só no histórico do git.

- **Fonte ÚNICA:** Figtree (self-hosted, `@fontsource-variable/figtree` — PWA offline).
  Hierarquia só por tamanho e peso (`--t-display` … `--t-tag`). Números tabulares.
- **Cor:** destaque `#0C4F9B` (ação, foco, link, ativo, valor em evidência), menu e topo
  escuros `#0F1631`, aprovado/apto `#009A3D` sobre `#DEFFE8`, PMTA e pressões em azul
  petróleo `#0B5F73`, botão de CRIAR verde `#43A047` (pílula). Categoria NR-13 colorida
  (I vermelha … V verde).
- **Cartão "padrão ouro"** (referência: Dashboard): página `#EBEBEB`, cartão branco, canto
  4px, sombra de elevação (`--card-sh`), SEM borda. Telas de detalhe numa coluna vertical
  (ficha até 1240px).
- **Listas** (referência: Inspeções): página branca, barra de UMA linha, linha de 44px,
  zebra `#F8F9FA` pelo ÍNDICE (`data-z`/`.z`, nunca `:nth-child` em lista virtualizada),
  destaque rosado `#FFF5F4` com faixa e seta vermelhas `#E5484D`, cursor de clique.
- **Shell:** topo escuro de largura total (hambúrguer, marca, título); painel da conta no
  canto superior direito (dados da sessão, acesso rápido, Trocar senha, Notificações,
  Instalar app, Sair); ripple no menu; círculo de carregamento ao trocar de tela (só visual).
- **Ilustrações** (`public/ilustracoes/ilus-A*.webp`, componente `Ilustracao`): SÓ em estado
  vazio, busca sem resultado e confirmação. Licença Freepik/Magnific Premium (o dono confirmou).
- **Onde mora:** valores em `src/styles/tokens.css` (nomes Forja mantidos: `--amber` hoje é o
  azul de destaque), `styles/listas-cobalto.css` (listas), `styles/cartoes-cobalto.css`
  (cartões, importado DEPOIS do App). Blocos "COBALTO" no fim do CSS de cada tela: as regras
  de cima seguem valendo — acrescentar, não reescrever regra travada por teste.
  **Não definir `--surface`/`--border`**: há dezenas de `var(--surface, #fff)` com fallback.
- Travado por `src/__tests__/redesignPiloto.test.ts`.

> **PADRÕES DO DONO (22/11/2026): `docs/design/padroes-cor.md`.** "Vermelho padrão" = a tag do
> tipo de ocorrência escolhido no Novo registro (`#DC2626`, `--vermelho-padrao`); "verde padrão" =
> a aba "Prévia" ativa (`#0F766E`, `--verde-padrao` = `--sel`); "espaçamento de tag" = `3px 9px`,
> raio 4px (`--tag-pad`/`--tag-raio`, classe `.tag-padrao`). Pedido com esses nomes = esses valores.
