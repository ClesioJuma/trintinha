# Plano: Dock desde o Início, Correções de UX e Responsividade Mobile

## Contexto e objectivo
Auditoria direta de [app.js](file:///home/clesio/test/trintinha/app.js) e [style.css](file:///home/clesio/test/trintinha/style.css) confirmou que:
1. O **dock inferior (`mobile-dock`) não aparece no início** (`homePage`, `createPage`, `joinPage`, `hostLobby`, `hostTurnReady`, `hostPlay`, `hostResult`, `hostFinished`, `playerTeamPicker` e erro de `decksPage` estão sem dock).
2. Existem **falhas reais de responsividade** em vários ecrãs (principalmente `320px–720px`).
3. Há **problemas de UX no telemóvel** (toasts a tapar o dock, alvos de toque de `26px`, código da sala escondido no topo mobile do anfitrião, `padding-bottom` insuficiente para o dock).

**Objectivo:** garantir que o dock está visível desde o primeiro ecrã em mobile (`<= 720px`), corrigir todos os problemas de responsividade e UX listados abaixo, e validar sem overflow em `320px`, `360px`, `390px`, `680px`, `720px`, `768px` e `1440px`.

---

## Contratos

### Navegação do Dock (`dock(active, roomHref)`)
- **Itens fixos (4 ou 3+1 claro, máx. largura `min(calc(100% - 20px), 420px)`):**
  - **Início** (`#/home`) quando não há sala ativa, ou **Sala** (`#/host/CODE` / `#/player/CODE`) quando há sessão guardada / sala aberta.
  - **Baralhos** (`#/decks`).
  - **Regras** (`#/rules`).
  - *(Se estiver dentro de uma sala ativa, manter Início opcional ou manter 3 abas limpas: `Início`/`Sala`, `Baralhos`, `Regras` — com rótulo dinâmico `Sala` quando `last` existe e `Início` quando não existe.)*
- **Breakpoint unificado:** mostrar `.mobile-dock` em **`max-width: 720px`** (mesmo breakpoint do tabuleiro mobile `5×7`), escondendo-o em `min-width: 721px`.
- **Presente em:** `homePage`, `createPage`, `joinPage`, `rulesPage`, `decksPage` (incluindo estado de erro), `hostLobby`, `hostTurnReady`, `hostPlay`, `hostResult`, `hostFinished`, `playerTeamPicker`, `playerWaiting` e `playerInGame` (incluindo `finished`).

---

## Alterações por ficheiro

### 1. `/home/clesio/test/trintinha/app.js`
- `dock(active, roomHref)`:
  - Mostrar rótulo `"Sala"` se houver sessão ativa (`roomHref !== "#/home"` ou `loadLastSession()`); caso contrário `"Início"` com href `#/home` e ícone adequado.
  - Ativar a classe `active` corretamente em `home`, `create`, `join`, `decks`, `rules` e `room`.
- Adicionar `dock(...)` a:
  - `homePage()` (`dock("home")`)
  - `createPage()` (`dock("home")`)
  - `joinPage()` (`dock("home")`)
  - `decksPage()` estado de erro (`catch`) (`dock("decks")`)
  - `hostLobby()`, `hostTurnReady()`, `hostPlay()`, `hostResult()`, `hostFinished()` (`dock("room", `#/host/${encodeURIComponent(room.code)}`)`)
  - `playerTeamPicker()` e `playerInGame()` no estado `finished` (`dock("room", `#/player/${encodeURIComponent(room.code)}`)`)
- `hostTopbar(room)`:
  - Mostrar o código da sala (`<span class="mono mobile-room-code">${esc(room.code)}</span>`) dentro de `.mobile-header-actions` para o anfitrião ver sempre o código no telemóvel.

### 2. `/home/clesio/test/trintinha/style.css`
- **Breakpoint unificado `720px`:**
  - `.mobile-dock` visível até `720px` (`@media (min-width: 721px) { .mobile-dock { display: none; } }`).
  - Limitar largura do dock: `width: min(calc(100% - 20px), 380px);` e `justify-content: space-around;` para nunca transbordar em `320px`.
  - `.mobile-dock a`: `flex: 1; min-width: 0;` em vez de `min-width: 82px`.
- **Safe-area e espaçamento inferior para o dock (`<= 720px`):**
  - Adicionar `padding-bottom: calc(96px + env(safe-area-inset-bottom));` em `.howto-section`, `.content-page`, `.room-page`, `.player-content` e `.form-card` (via wrapper/margem inferior).
  - Subir `.toast` no mobile para `bottom: calc(88px + env(safe-area-inset-bottom));` para nunca tapar o dock.
- **Corrigir `Baralhos` (`.decks-heading` e `.deck-switcher`):**
  - Adicionar `.decks-heading { flex-wrap: wrap; align-items: flex-start; gap: 16px; }`
  - `.deck-switcher { flex-wrap: wrap; gap: 8px; width: 100%; }` e em `<= 720px`: `.deck-switcher .button { flex: 1 1 auto; min-width: 0; font-size: 12px; padding: 0 10px; }`.
- **Corrigir `Lobby` / `invite-code-block` / `mini-btn` em mobile:**
  - `.invite-code-block { min-width: 0; width: 100%; }` (remove o `min-width: 240px` que aperta ecrãs de `320px`).
  - `.mini-btn { min-width: 36px; height: 36px; font-size: 14px; }` em `<= 720px` (alvo de toque confortável).
  - `.mobile-room-code` visível no mobile com `font-size: 11px; color: var(--muted);` em `.mobile-header-actions`.
- **Corrigir `.m-tile` (Trilha Mobile `5×7`) em ecrãs pequenos (`<= 380px`):**
  - Esconder `.m-tile-num` nas casas `is-start` e `is-finish` para não sobrepor `INÍCIO`/`META`.
  - Reduzir `.m-tile-flag` para `font-size: 6.5px; margin-top: 8px;` e `.m-pawn` para `18px` em `<= 380px`.
- **Hero mobile mais compacto (`<= 720px`):**
  - Alterar `.hero-art` de `aspect-ratio: 3 / 4` para `aspect-ratio: 16 / 10` no mobile para mostrar melhor o título, botões e início da secção "Como jogar".
- **Higiene CSS:**
  - Consolidar o bloco `@media (prefers-reduced-motion: reduce)` duplicado.

---

## Passos para o Bolt
1. **Unificar e ativar `dock()` desde o início em todos os ecrãs (`app.js`)**
   - Aceite: `homePage`, `createPage`, `joinPage`, `rulesPage`, `decksPage` (incluindo erro), `host*` e `player*` renderizam `.mobile-dock`.
2. **Corrigir responsividade, safe-area, toast, `decks-heading`/`deck-switcher`, `invite-code-block`, `.mini-btn`, `.m-tile` e `.hero-art` (`style.css`)**
   - Aceite: zero overflow horizontal (`scrollWidth <= innerWidth`) em `320×568`, `360×640`, `390×844`, `720×800`, `768×1024` e `1440×900`.
3. **Validar e testar**
   - Aceite: `npm run validate:decks && npm run check && npm test && npm run build:public` todos verdes.
   - Não fazer `git push` nem deploy antes da validação visual/aprovação do utilizador.

## Fora de scope
- Alterações de backend (`room-core.js`, `server.js`, `worker.js`) ou baralhos JSON.
- Alteração da lógica do dado 3D (`dice3d.js`).
