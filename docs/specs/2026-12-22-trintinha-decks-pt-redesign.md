# Plano Técnico: Baralhos Internacionais PT + Mix e Arquitetura do Redesign (TRINTINHA v3)

**Data:** 2026-12-22  
**Autor:** Atlas (Arquiteto & Planejador Técnico)  
**Estado:** Rascunho — aguarda decisão de produto do utilizador e direção visual do Picasso antes de passar ao Bolt.  
**Alvo:** `/home/clesio/test/trintinha` (`main` em `5b38d37`)

---

## 1. Diagnóstico factual (medido no código)

### 1.1 Por que os baralhos atuais não chegam
- **`deck-mz.json` (`mz`):** apenas **60 cartas / 300 palavras** (`5.187 bytes`), com repetição rápida e problemas reais de qualidade: erros/falta de acentuação (`"Danca"`), termos demasiado genéricos (`"Música"`, `"Chá"`, `"Dançar"`), sobreposição na mesma carta (`"Música de Mafalala"` + `"Bairro de Mafalala"`) e entradas aleatórias (`"Coupe"`, `"Tchan"`, `"Bola de Sabugo"`, `"Hercules"`).
- **`30-seconds-cards.json` (`intl`):** **500 cartas / 2.500 palavras** (`70.933 bytes`), apenas em inglês e com forte presença de nicho gamer/anime/meme (`"Raistlin"`, `"Lul"`, `"Talonflame"`, `"Lasgun"`, `"Rizzler"`, `"Gg ez"`, `"Blue-eyes ultimate dragon"`).

### 1.2 Por que a UI ainda parece "slop" (visão estrutural, complementar ao Picasso)
1. **Parede de caixas (`.panel` em excesso):** quase todos os blocos (`style.css:89`) partilham o mesmo cartão `border: 1px solid var(--line); border-radius: 20px; background: var(--surface)`, criando monotonia visual.
2. **Estética genérica de SaaS dark-mode:** fundo `#0c0d12` + glow radial amarelo + `eyebrow` uppercase em todas as vistas + badges pill mono.
3. **Tabuleiro sem fisicalidade:** a trilha `5×7` são 35 retângulos iguais (`border-radius: 13px`) sem sentido de percurso conectado, peão/dado com presença tátil ou ritmo espacial.
4. **Estilos inline espalhados em `app.js`:** dificultam aplicar um sistema de tokens consistente vindo do Penpot.
5. **Re-render completo (`app.innerHTML = ...`)** a cada evento WS/clique: corta transições de estado (virar carta, avançar peão, lançar dado, marcar palavra).

---

## 2. Arquitetura de baralhos proposta

### 2.1 Novos baralhos e IDs
| ID | Rótulo UI | Origem | Cartas | Idioma | Default? |
| --- | --- | --- | --- | --- | --- |
| `intl-pt` | **Internacional (PT)** | Novo `deck-intl-pt.json` | 500 | PT | **Sim (recomendado)** |
| `intl` | **Internacional (EN)** | `30-seconds-cards.json` (intacto) | 500 | EN | Não |
| `mix` | **Mix Internacional (PT + EN)** | Composição em runtime de `intl-pt` + `intl` | 1.000 | PT/EN (50/50) | Não |
| `mz` *(decisão)* | PT-MZ (Legado) | `deck-mz.json` (mantido em disco) | 60 | PT-MZ | Ocultar ou manter como extra |

### 2.2 Contratos (`room-core.js`, `worker.js`, `server.js`)
- `validDeckId(value, fallback = "intl-pt")`: aceita `"intl-pt"`, `"intl"`, `"mix"`, `"mz"` (se `mz` permanecer suportado na API).
- `buildDeckCatalog(rawIntlCards, rawMzDeck, rawIntlPtCards)`: adiciona `intlPt: { all }` (cada carta com `lang: "pt"`), mantendo `intl.all` com `lang: "en"`.
- `cardsResponse(deckCatalog, deckId)`:
  - `intl-pt`: `{ deckId: "intl-pt", total: 500, blue: 0, yellow: 0, cards }`
  - `intl`: `{ deckId: "intl", total: 500, blue: 0, yellow: 0, cards }`
  - `mix`: `{ deckId: "mix", total: 1000, blue: 0, yellow: 0, cards }` (sem ficheiro extra no disco/bundle)
  - `mz`: compatibilidade se mantido.
- **Sorteio justo no modo `mix` (sem duplicar ficheiro e sem sequências enviesadas):**
  - `deckState` mantém `intl` + `intlIndex`, `intlPt` + `intlPtIndex`, e `mixQueue` (array embaralhado equilibrado 50/50 de `"intl-pt"` / `"intl"`, re-embaralhado ao esgotar).
  - Garante que nenhuma carta repete antes de esgotar o pool de 500 do seu idioma e evita longas sequências só em inglês ou só em português.
- **Contrato de snapshot (`snapshotRoom`):**
  - Adicionar `cardLang: turn?.cardLang || null` (`"pt"` | `"en"` | `null`) para mostrar a etiqueta de idioma no modo `mix` (sem expor `words`/`checked`).
- **Impacto Cloudflare Free:**
  - Worker atual: `117,52 KiB / 31,60 KiB gzip`.
  - Com `deck-intl-pt.json` (~70–80 KB raw / ~20 KB gzip): estimado **~195 KiB / ~52 KiB gzip** (< **2%** do limite de 3 MB gzip do plano Free).

---

## 3. Alterações por ficheiro (quando aprovado)

| Ficheiro | Alteração |
| --- | --- |
| `deck-intl-pt.json` *(novo)* | 500 cartas × 5 palavras em português (conforme escolha A ou B abaixo). |
| `room-core.js` | `DECK_IDS`, `validDeckId` (default `"intl-pt"`), `buildDeckCatalog`, `cardsResponse`, `initDeckState`, `drawCard` (pool `intlPt` + `mixQueue` balanceado), `cardLang` em `currentTurn`/`snapshotRoom`. |
| `server.js` | Carregar `deck-intl-pt.json`, passar a `buildDeckCatalog`, default `"intl-pt"` em `/api/cards`. |
| `worker.js` | Importar `deck-intl-pt.json`, passar a `buildDeckCatalog`, default `"intl-pt"` em `/api/cards` e `POST /api/rooms`. |
| `app.js` | Mapa único `DECK_META` substituindo `if/else` de `"mz"`; seletores em `createPage`, `decksPage` e `hostLobby`; etiqueta `PT`/`EN` na carta ativa em `mix`; remover estilos inline críticos e preparar render incremental (sem quebrar foco/animação) alinhado com o sistema visual aprovado com o Picasso. |
| `style.css` | Aplicar o novo sistema visual/tokens entregue pelo Picasso (menos `.panel` repetidos, tabuleiro como percurso real, contraste/tipografia com personalidade e transições CSS). |
| `tests/build-public.test.js` | Adicionar `"deck-intl-pt.json"` à lista `forbidden` (nunca expor em `public/`). |
| `tests/room-core.test.js` e `tests/server.test.js` | Cobrir `intl-pt`, `mix` (equilíbrio PT/EN, sem repetição até esgotar 500, `cardLang`), default novo e compatibilidade. |

*(Preservar intactos: `30-seconds-cards.json`, `deck-mz.json` em disco, os 4 `.zip` na raiz e `assets/icon.svg`.)*

---

## 4. Fases e critérios de aceite

1. **Alinhamento de produto + design (agora):** utilizador decide Opção A vs B para `deck-intl-pt.json`, destino do `mz` na UI e aprova direção visual do Picasso no Penpot.
2. **Fase 1 — Dados e backend (`deck-intl-pt.json`, `room-core.js`, `server.js`, `worker.js`):**
   - Aceite: `npm run check && npm test` verdes; `/api/cards?deck=intl-pt` devolve 500 cartas válidas sem duplicados/typos; `/api/cards?deck=mix` devolve 1.000 cartas; `build-public.test.js` garante zero `.json` em `public/`.
3. **Fase 2 — Redesign UI/UX (`app.js`, `style.css`, assets aprovados):**
   - Aceite: tokens e layouts do Picasso aplicados em todas as telas (`home`, `create`, `join`, `decks`, `rules`, `hostLobby`, `hostTurnReady`, `hostPlay`, `hostResult`, `hostFinished`, `player*`); validação visual em `1440×900` e `390×844` sem scroll horizontal; animações de carta/peão/dado funcionando sem reset de `innerHTML` destrutivo onde animar.
4. **Fase 3 — Auditoria Vex + push + deploy Cloudflare:**
   - Aceite: veredicto `APROVADO` do Vex, Worker gzip bem abaixo de 3 MB, `npm run build:public` e verificação live em `https://trintinha.clesio.me`.

---

## 5. Riscos e decisões pendentes

- **Decisão principal (`deck-intl-pt.json`):**
  - **Opção A (tradução fiel):** traduzir as 500 cartas atuais de `30-seconds-cards.json` mantendo nomes próprios (`Yesterday`, `Paulo Coelho`, `MacBook`). *Risco:* mantém nichos difíceis de gamer/anime/Warhammer (`Raistlin`, `Talonflame`, `Lasgun`, `Gg ez`).
  - **Opção B (curada para festas — recomendada):** criar 500 cartas internacionais em PT acessíveis (cinema, música, desporto, cultura pop, geografia, ciência) e manter `intl` (EN) intacto como está. *Vantagem:* muito mais jogável em grupo.
- **Destino do `mz` na UI:** remover do seletor de sala (ficando só `intl-pt`, `intl` e `mix`) ou manter como 4.ª opção legada?
- **Rollback:** branches/commits separados para Fase 1 (baralhos) e Fase 2 (redesign), facilitando reverter qualquer parte isoladamente.
- **Fora de scope:** eliminar `30-seconds-cards.json` ou `deck-mz.json` do repositório; alterar protocolo WebSocket/Durable Object ou DNS.
