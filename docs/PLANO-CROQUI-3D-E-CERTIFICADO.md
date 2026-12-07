# Plano — Croqui 3D por IA (relatório + prontuário) e novo visual do Certificado de Calibração

Data: 07/12/2026 · Status: **A–D implementadas** na branch `croqui3d-certificado` (fedfdc1, 70bbb09 e seguinte); **nada no ar**. Pendências de deploy em `PENDENCIAS.md` §0-CROQUI3D · Referências enviadas pelo dono:
`Downloads/WhatsApp Image 2026-12-01 at 12.10.49.jpeg` (prancha com croqui 3D) e
`Downloads/WhatsApp Image 2026-12-01 at 12.13.03.jpeg` (certificado de manômetro).

---

## 0. Duas regras que guiam o plano inteiro

1. **"Próximo, sem plágio."** Copiamos a *organização da informação* (onde fica cada bloco,
   hierarquia, densidade), nunca a identidade alheia: nada da logo/nome/rodapé da empresa da
   referência, nenhum texto copiado, desenho nosso em Figtree/Carlito + paleta Cobalto (§15).
   **O selo do INMETRO que aparece na referência NÃO entra**: o uso da marca é restrito a
   laboratório acreditado. No lugar, texto: "padrões com rastreabilidade à RBC/INMETRO —
   certificado nº X, validade Y" (dado que já temos em `nr13_rastreab_`).

2. **"O croqui 3D tem que refletir EXATAMENTE o equipamento."** Gerador de imagem por IA,
   sozinho, **não garante medida**: ele inventa bocal, troca proporção e escreve número errado
   na imagem. Por isso o plano separa o que é *medida* do que é *aparência*:

   | Quem desenha | O quê | Garantia |
   |---|---|---|
   | **Nosso código (vetorial)** | cotas, tabelas, elevação lateral cotada, vista de topo | exato — sai do memorial/croqui 2D/ficha |
   | **Render de controle (nosso, determinístico)** | silhueta 3D isométrica com as proporções reais, bocais nos ângulos e posições do `ModeloVaso` | exato em proporção |
   | **IA (imagem → imagem)** | só o acabamento fotorrealista sobre o render de controle, usando a foto de campo como referência de cor/acessórios | conferida automaticamente contra o controle + aprovada pelo engenheiro |

   A IA **nunca escreve texto nem cota** na imagem. Toda cota é desenhada por nós por cima/ao
   lado. E a frase da referência vira regra nossa: *"Imagem ilustrativa; valores dimensionais
   conforme memória de cálculo."*

---

## 1. A prancha "Croqui do Equipamento" (prontuário e relatório)

Layout inspirado na referência, montado no motor vetorial (`pdfVetorial/`):

**A4 RETRATO, com o MESMO cabeçalho, rodapé, banner e margens das outras folhas do
relatório/prontuário** (decisão D3). O conteúdo da referência é reorganizado em faixas
verticais:

```
┌────────────────────────────────────────────────────────────┐
│ [cabeçalho padrão do documento: logo · título · nº · data] │
├────────────────────────────────────────────────────────────┤
│ ▌ N. CROQUI DO EQUIPAMENTO                (banner padrão)  │
│                                                            │
│ DIMENSÕES DE PROJETO — MEMÓRIA DE CÁLCULO   (tabela 2 col.)│
│  Ø externo │ 436 mm      Compr. casco │ 1225 mm            │
│  Aba reta  │  20 mm      Esp. tampa   │   40 mm            │
│  T-T       │ 1285 mm     Tampos       │ elíptico 2:1/plano │
│                                                            │
│ ┌──────────────────────────────┐ ┌───────────────────────┐ │
│ │                              │ │ DADOS DO EQUIPAMENTO  │ │
│ │      PERSPECTIVA 3D          │ │ Fabricante            │ │
│ │  (IA aprovada, ou render de  │ │ Ano de fabricação     │ │
│ │   controle)                  │ │ Nº de série           │ │
│ │                              │ │ P. projeto · trabalho │ │
│ │                              │ │ P. teste · PMTA       │ │
│ │                              │ │ Temp. projeto/oper.   │ │
│ │                              │ │ Eficiência de solda   │ │
│ │                              │ │ Esp. nominal casco/   │ │
│ │                              │ │   tampos              │ │
│ └──────────────────────────────┘ │ Material · Norma      │ │
│      VISTA EM PERSPECTIVA        └───────────────────────┘ │
│                                                            │
│ ┌──────────────────────────────┐ ┌───────────────────────┐ │
│ │ ELEVAÇÃO LATERAL cotada      │ │ VISTA DE TOPO         │ │
│ │ (vetorial, croqui 2D)        │ │ (bocais nos ângulos)  │ │
│ └──────────────────────────────┘ └───────────────────────┘ │
│ Imagem ilustrativa; valores conforme memória de cálculo.   │
│ [assinatura pelo motor padrão do documento]                │
├────────────────────────────────────────────────────────────┤
│ [rodapé padrão]                                            │
└────────────────────────────────────────────────────────────┘
```

- **Sem carimbo próprio** (o REV/PROJ/DES/VER/APRO da referência): número, revisão e data já
  estão no cabeçalho de toda folha, e a assinatura é a do motor do documento — carimbo do
  relatório (§7-bis) ou a assinatura única do prontuário. Um segundo carimbo só nesta folha
  quebraria a uniformidade.
- Se as quatro faixas não couberem numa folha (muitos bocais, tabela longa), as vistas 2D
  passam para a folha seguinte com o mesmo banner — nunca comprimir a perspectiva.
- **Fontes dos dados — nenhuma nova, nenhuma digitada aqui:**
  - Dimensões de projeto: `nr13_vaso_<TAG>` / `nr13_calc_<TAG>.componentes[]` / `nr13_modelo3d_<TAG>`.
  - Dados do equipamento: `nr13_info_<TAG>`; pressões pela regra §3-bis/§4-bis
    (PMTA = adotada ?? calculada; projeto = `pressaoDeProjetoMpa`; trabalho = PMO adotada;
    teste = aplicada), **na unidade do equipamento** (§4).
  - Carimbo: empresa congelada (§7-bis), assinantes do documento, revisão/data da emissão.
- **Elevação e topo** reaproveitam `croqui2dService` (já exato e cotado) — só ganham estilo
  sombreado leve. Nada de cota vinda da IA.
- **Regras §5:** sem corte, sem vazio; a perspectiva ocupa o espaço que sobrar, mantendo a
  proporção real dos bytes (memória "imagem que não estica").

**No prontuário:** a folha atual "4. Croqui 2D cotado e dimensões" (`folhaProntCroqui`) vira
a prancha acima; a tabela "Dimensões reais" e as medidas derivadas continuam, na folha
seguinte se não couberem. Continua **só para vaso de pressão** (§8) na fase 1.

**No relatório:** folha nova "Croqui do equipamento", logo após a **Caracterização** (#4 do
§7), em `DOCUMENTOS_DISPONIVEIS` + `FOLHAS_SO_VETORIAIS` + `composicao.ts`. Marcada por
padrão quando houver croqui; sem croqui, não é oferecida. Atualizar a tabela do §7 do
CLAUDE.md.

---

## 2. Geração do croqui 3D por IA

### 2.1 Fluxo do usuário

1. Ficha ou Prontuários → **"Croqui 3D do equipamento"** (ao lado do Croqui 2D).
2. Pré-requisito: croqui 2D salvo (é dele que sai a geometria). Opcional, mas recomendado:
   foto do equipamento (`nr13_fotos_<TAG>`).
3. A tela mostra o **render de controle** na hora (grátis, local) e o contador
   **"Gerações hoje: 1 de 3"**.
4. **"Gerar com IA"** → ~10–30 s → mostra lado a lado: controle × resultado + nota de
   conferência automática.
5. Engenheiro clica **"Aprovar para os documentos"**. Sem aprovação, nada entra em relatório
   nem prontuário — vale o render de controle.

### 2.2 Pipeline

1. **Render de controle (cliente, determinístico, sem custo):** projeção isométrica em SVG a
   partir do `ModeloVaso` (casco, tampos pelo tipo real, bocais por posição axial/ângulo/
   projeção, suporte), rasterizado para PNG em enquadramento fixo. Sem three.js (foi removido
   de propósito em 11/07): geometria simples, SVG puro, reaproveitando `geometriaVaso.ts`.
2. **Edge Function `croqui3d_gerar`** (a chave da IA fica em *Supabase Secrets*; **nunca**
   `VITE_*`, regra nº 1):
   - valida sessão, org e assinatura (trial/somente-leitura: ver D4);
   - calcula `hashEntrada = sha256(geometria canônica + ref da foto + versão do prompt)`;
     **se já existe imagem com esse hash, devolve ela e não cobra nada**;
   - **reserva** a geração no banco (2.3) **antes** de chamar o provedor;
   - chama o provedor (imagem→imagem) com: render de controle + foto de campo + prompt fixo
     versionado ("render técnico fotorrealista, fundo branco, manter exatamente geometria,
     proporções e posição dos bocais da imagem 1; acabamento e acessórios da imagem 2; sem
     texto, sem cotas, sem pessoas");
   - erro do provedor → **estorna** a reserva; sucesso → grava a imagem em
     `<org>/croquis3d/<uuid>.webp` (sem upsert, caminho novo) e devolve `ref`.
   - **uma tentativa, sem retry automático**, timeout fixo.
3. **Conferência automática (cliente):** compara a silhueta do resultado com a do controle
   (máscara de fundo branco → IoU). Abaixo do limiar (ex.: 0,90) → selo "geometria divergente,
   não recomendado aprovar". É o que transforma "exatamente" de promessa em verificação.
4. **Aprovação** grava `nr13_croqui3d_ia_<TAG>`.

### 2.3 Limite de 3 por dia e custo

- **Limite POR USUÁRIO (decisão D2): 3 gerações por dia por login**, mestre ou sub-login.
- **Trava que vale = banco.** Tabela `croqui3d_uso(user_id, dia, contador)` (com `org_id`
  para relatório) + RPC `reservar_geracao_croqui3d()` atômica, que pega o usuário do JWT —
  nunca de parâmetro (`insert … on conflict (user_id, dia) do update … where contador < limite
  returning`). Sem linha devolvida = limite atingido → a Edge responde 429 sem chamar a IA.
  Limite lido de `config_global` (`croqui3d_limite_dia`, default 3) — muda sem deploy.
- **Conta em teste grátis (trial) não gera** (decisão D4): a Edge recusa antes de reservar; a
  tela mostra o render de controle e "Disponível na assinatura". Somente-leitura também não.
- **Regerar conta no limite** (decisão D5): toda chamada real ao provedor conta.
- Custo no pior caso: ~US$ 0,04–0,19 × 3 × 30 ≈ até ~US$ 17/mês **por usuário**. Recomendado
  também o limite mensal de gasto no painel da OpenAI como teto final.
- **Dia = America/Sao_Paulo** (a guarda já teve o bug do dia UTC virar às 21h).
- **Segunda camada no navegador:** política nova em `guardaCusto.POLITICAS`
  (`croqui3d_ia`: `tetoDiario 3`, `tetoSessao 3`, `intervaloMinMs 10000`) e a chamada passa por
  `chamarPago` — deduplica duplo clique e corta loop na origem. Botão desabilitado durante a
  geração; efeito nenhum dispara geração (só clique).
- **Cache por hash**: reabrir, reimprimir, gerar relatório ou prontuário **nunca** chama a IA —
  leem a imagem aprovada do bucket.
- Log por geração (org, usuário, TAG, provedor, custo estimado) para o painel admin.
- `regraDeCusto.test.ts` estendido: Edge reserva antes de enviar, sem chave em `VITE_*`,
  nenhuma chamada fora de `chamarPago`.

### 2.4 Dado e imutabilidade

- Chave nova por TAG `nr13_croqui3d_ia_<TAG>`:
  `{ ref, sha256, hashEntrada, larguraPx, alturaPx, provedor, modelo, versaoPrompt,
  geradoEm, geradoPor, aprovadoEm, aprovadoPor, iou }`.
- Entra em `familiasChave` (escopo TAG, apagada por `excluirVaso`), `FORA_DO_PALCO` (nenhum
  template HTML lê; só o vetorial) — o teste de varredura do palco confirma.
- **Não reaproveita** `nr13_croqui3d_<TAG>` (legado do render removido, lido como fallback
  pelo PRONT-ULTRASSOM).
- Relatório/prontuário emitido é o PDF arquivado (§7-quater): trocar o croqui depois não muda
  documento emitido. Regerar = nova imagem, ref nova; a antiga continua no bucket.
- Portal do Cliente: recebe só via PDF emitido (nada novo na Edge do Portal).

### 2.5 Provedor de IA (D1 = OpenAI)

OpenAI `gpt-image` pelo endpoint de edição (imagem→imagem: render de controle + foto de campo),
atrás de um adaptador (`provedores/openai.ts`) para poder trocar sem mexer no resto. Antes de
liberar: **prova com 3 equipamentos reais** (vertical, horizontal, com muitos bocais) medindo
o IoU e o custo real por imagem.

---

## 3. Certificado de calibração no novo padrão visual

Base: o gerador vetorial que já existe (`pdfVetorial/certificadoCalibracao.ts`, Fase 7).
**Só o desenho muda**; `modeloCertificado` (o conteúdo) continua sendo a fonte.

### 3.1 O que entra (organização inspirada na referência)

1. **Cabeçalho**: logo da empresa (`nr13_minha_empresa`) + contato à esquerda; à direita, caixa
   com Nº do certificado, data da calibração e — se for revisão — "Revisão N — substitui o
   certificado X emitido em DD/MM" (já temos `substitui`). Linha "Motivo da revisão" quando houver.
2. **Título** grande na cor de destaque: "CERTIFICADO DE CALIBRAÇÃO — <INSTRUMENTO>".
3. Seções numeradas compactas, em faixa fina: **1. Cliente** (nome + endereço) · **2. Instrumento
   calibrado** (código, série, marca, modelo, tipo, classe, em 3 colunas) · **3. Condições
   ambientais** · **4. Padrões utilizados** (nº, certificado, próxima calibração + frase de
   rastreabilidade, **sem selo INMETRO**) · **5. Valores encontrados**.
4. **Tabela de resultados** no estilo da referência: SI | instrumento | ciclo 1 (carga/descarga)
   | ciclo 2 (carga/descarga) | incerteza U | k | veff. Faixa de indicação, valor de uma divisão
   e resolução numa linha acima.
5. **Faixa "Características metrológicas"**: histerese, repetibilidade entre ciclos, erro
   fiducial, curva de calibração `Y = m·x + b` com m e b.
6. **Dois gráficos vetoriais** (mesma técnica do `graficoTh.ts`): curva de calibração (médias,
   ajuste linear, ideal Y=X) e erro por ponto com barras de incerteza e limite ± da classe.
7. **Observações**, local e data por extenso.
8. **Rodapé técnico**: assinatura do responsável congelado (rubrica por `assinaturaRef`, nome,
   cargo, registro) + **quadro de dispositivo** (tipo, critério de aceitação, erro fiducial,
   APROVADO ( ) / REPROVADO ( ) marcado) + norma do critério.
9. Faixa de rodapé com razão social e endereço da empresa executante.

Tudo em 1 página A4 para manômetro; se estourar, a paginação "Página X de Y" que já existe.

### 3.2 Dados — o que já existe e o que falta

| Item | Situação | Ação |
|---|---|---|
| Carga/descarga, incerteza, k, veff, erro fiducial | já existem (1 ciclo) | só redesenho |
| **2º ciclo** | não existe | campo **opcional** no `ModalResultados`; sem 2º ciclo, a tabela mostra 1 ciclo e "repetibilidade" sai como "não avaliada (1 ciclo)" — **nunca inventada** |
| Histerese, curva `m·x+b`, erro por ponto | não calculados | funções puras novas em `resultadosCalibracao.ts` (mínimos quadrados), com teste |
| Valor de uma divisão, resolução, classe | conferir no componente | se faltar, campo no cadastro do componente (cadastre uma vez, §4-quater) |
| Critério de aceitação / norma | parcial | derivado da classe + tabela da norma, por instrumento |

PSV, pressostato e termostato ganham o **mesmo cabeçalho, seções e rodapé**; o miolo continua
o deles (set point, abertura/fechamento etc.) — sem gráfico onde não faz sentido.

### 3.3 Imutabilidade

Certificado **emitido não se regera** (§4-ter/§4-quinquies): os já emitidos continuam com o
PDF deles. O visual novo vale para emissões novas e para a prévia do rascunho.

---

## 4. Fases de entrega

| Fase | Entrega | Depende de |
|---|---|---|
| **A** | Certificado no novo visual (cabeçalho, seções, tabela, rodapé, quadro de dispositivo) com os dados de hoje | — |
| **B** | Certificado: 2º ciclo opcional, histerese, curva m·x+b, 2 gráficos | A |
| **C** | Prancha "Croqui do Equipamento" no prontuário e no relatório, com **render de controle** (sem IA) + tabelas + carimbo | — |
| **D** | Edge `croqui3d_gerar` + SQL de limite + adaptador de provedor + tela de gerar/aprovar | C, chave da IA |
| **E** | Prova com 3 equipamentos reais, calibração do limiar de IoU, liberação | D |
| **F** (depois) | Caldeira e autoclave (sem `ModeloVaso` hoje: precisam de modelo geométrico próprio antes de qualquer 3D "exato") | E |

A e C não dependem da chave da IA — dá para começar já. A prancha da fase C já sai completa e
profissional; a IA (D) só troca a perspectiva de controle pela fotorrealista aprovada.

Cada fase: testes de travamento (`*.test.ts`), E2E no laboratório local (§12 — nada de teste
em produção), medição em `docs/medicoes/`, e push/deploy só com autorização.

---

## 5. Decisões do dono (07/12/2026)

- **D1 · Provedor: OpenAI (gpt-image).** Secret `OPENAI_API_KEY` no Supabase. A chave colada
  no chat será trocada antes de ir para produção (combinado com o dono).
- **D2 · Limite: 3 por dia POR USUÁRIO.**
- **D3 · Folha em A4 RETRATO**, mesmo layout das outras folhas do relatório.
- **D4 · Conta grátis (trial) NÃO gera** croqui por IA.
- **D5 · Gerar de novo CONTA** no limite. Reabrir/reimprimir nunca chama a IA (cache por hash).
