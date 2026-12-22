# Spec: Tabuleiro Clássico 9×7 Único para Todos

## Contexto
O utilizador confirmou que prefere o **tabuleiro clássico `9×7`** (em vez da grelha mobile `5×7` de quadrados com ícones) e que **todos os participantes** (anfitrião e jogadores) devem vê-lo durante toda a partida.

## Alterações por ficheiro

### 1. `/home/clesio/test/trintinha/app.js`
- `board(room)`: devolver apenas `.classic-board-rail` (deixar de anexar `mobileBoard(room)`).
- `playerBoardDrawerMarkup(room)`: renderizar o tabuleiro clássico (`<div class="board-grid">${board(room)}</div>`) em vez de `mobileBoard(room)`.
- Incluir o tabuleiro clássico (`.panel.board-panel` com `<div class="board-grid">${board(room)}</div>`) nos 3 estados do anfitrião onde faltava:
  - `hostPlay()` quando `room.status === "paused"`
  - `hostResult()` (abaixo dos controlos do dado 3D/confirmação)
  - `hostFinished()` (abaixo do resultado final ou na grelha de vitória)

### 2. `/home/clesio/test/trintinha/style.css`
- Remover `.classic-board-rail { display: none; }` dentro de `@media (max-width: 720px)`.
- Garantir que `.classic-board-rail` fica legível e sem overflow horizontal em `320px`, `360px`, `390px`, `720px`, `768px` e `1440px`:
  - Em `<= 720px`: `gap: 3px; padding: 6px; border-radius: 12px; border-width: 1.5px;`
  - `.classic-board-rail .board-tile`: `padding: 2px; border-radius: 5px; border-width: 1px; gap: 1px;`
  - `.classic-board-rail .tile-num`: `font-size: 7px;`
  - `.classic-board-rail .tile-center-label`: `font-size: 6px;`
  - `.classic-board-rail .board-wing span`: `font-size: clamp(9px, 2.8vw, 14px); letter-spacing: 0.1em;`
  - Em `<= 420px`: `.classic-board-rail .tile-stamp { display: none; }` e `.classic-board-rail .pawn { width: 12px; height: 12px; font-size: 7px; border-width: 1px; }`.
  - Em `<= 720px`: `.player-board-inline { padding: 8px; }`.
- Ocultar `.mobile-board-track` caso ainda exista regra residual que a force a aparecer.

### 3. `/home/clesio/test/trintinha/tests/`
- Atualizar `tests/mobile-webgame.test.js` (e qualquer outro teste que exija `mobile-board-track` / grelha `5×7`) para validar o tabuleiro clássico `9×7` (`classic-board-rail`) visível para todos os jogadores e anfitrião.

## Critérios de aceite
- Zero uso de `mobileBoard` / `.mobile-board-track` no DOM em qualquer viewport.
- Tabuleiro clássico `9×7` visível em `turnReady`, `playing`, `paused`, `roundResult` e `finished` tanto para **jogador** como para **anfitrião**.
- Zero overflow horizontal (`scrollWidth <= innerWidth`) em `320px`, `360px`, `390px`, `720px`, `768px` e `1440px`.
- `npm run validate:decks && npm run check && npm test && npm run build:public` verdes.
- Verificação visual no navegador (sala simulada em `320px`/`390px` e desktop `1440px`) antes de fazer `git push` e deploy.
