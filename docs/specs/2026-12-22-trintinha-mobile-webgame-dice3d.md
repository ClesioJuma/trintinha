# Plano: TRINTINHA Mobile-First Webgame, Dado 3D (Three.js) e Home com "Como Jogar"

## Contexto e objectivo
A maioria dos jogadores usa o **TRINTINHA** no telemóvel (`390×844`), mas hoje:
1. **Tabuleiro quebrado no mobile:** a grelha clássica `9×7` (`aspect-ratio: 9/7`) esmaga cada casa para ~`34px` no telemóvel, deixando números, carimbos e peões (`14px`) ilegíveis; além disso, o ecrã do jogador (`playerInGame`) não mostra o tabuleiro.
2. **Sem sensação de webgame no dado:** o lançamento do dado de handicap (`0–2`) é apenas um botão de texto que troca o número instantaneamente, sem animação física nem feedback de jogo.
3. **Página inicial "off" e sem guia claro:** a Home não explica como começar nem como funciona o jogo passo a passo, nem esclarece como adaptar o jogo para grupos que jogam com variações ("regras da casa").

**Objectivo:** transformar a experiência mobile num **webgame tátil e claro**, mantendo o tema frio `kinetic-ui` (`dark-performance`), sem quebrar o backend nem o deploy Cloudflare Free (`<= 3 MB`, zero deps npm de runtime).

---

## Decisões com trade-offs

### 1. Motor do Dado 3D
- **Opção A (Escolhida):** módulo dedicado `dice3d.js` com **Three.js carregado sob demanda (ESM via `https://esm.sh/three@0.170.0`)** + **fallback automático em CSS 3D (`preserve-3d`)** se WebGL falhar, a rede estiver offline ou `prefers-reduced-motion: reduce`.
  - *Custo/Risco:* zero aumento no bundle do Cloudflare Worker (continua ~`189 KiB`); funciona em 100% dos telemóveis (mesmo sem WebGL ou em LAN offline via fallback CSS 3D). Reversível removendo `<script src="/dice3d.js">`.
- **Opção B:** embutir `three.min.js` (~600 KiB) em `assets/`.
  - *Rejeitada:* aumenta desnecessariamente o peso dos assets estáticos e o tempo de carregamento em 3G/4G mobile.

### 2. Tabuleiro Mobile vs Desktop
- **Opção A (Escolhida):** manter o tabuleiro clássico `9×7` no **desktop (`> 720px`)** e renderizar uma **Trilha Mobile Serpentina `5×7` (35 casas grandes)** no **mobile (`<= 720px`)**, acessível tanto no ecrã do anfitrião como num painel retrátil ("Ver tabuleiro") no ecrã do jogador.
  - *Custo/Risco:* zero alteração de backend (`positions` continua `1..35`, ímpar = azul, par = amarelo). Cada casa no mobile passa de `34px` para ~`64×56px`, com carimbos e peões grandes (`24px`).
- **Opção B:** manter `9×7` com scroll horizontal/pinch-zoom no mobile.
  - *Rejeitada:* obriga a arrastar o ecrã durante turnos de 30s e continua a parecer "quebrado" num telemóvel vertical.

---

## Contratos (API / Frontend / Módulos)

### Backend (`room-core.js`, `server.js`, `worker.js`)
**Sem alterações de contrato de API.** O servidor continua a ser a única fonte de verdade:
- `POST /api/rooms/:code/roll-handicap` -> devolve `{ room }` com `room.roundSummary.handicap` (`0 | 1 | 2`) e `handicapRolled: true`.
- `POST /api/rooms/:code/score` -> confirma o avanço (`Math.max(0, correct - handicap)`).

### Novo módulo `dice3d.js` (global `window.TrintinhaDice`)
```js
window.TrintinhaDice = {
  /**
   * Monta o palco do dado 3D (Three.js com fallback CSS 3D) dentro de `container`.
   * Faces do cubo (6 lados, 2 faces por valor como no 30 Seconds):
   * +Y: 0, -Y: 0, +X: 1, -X: 1, +Z: 2, -Z: 2
   * @param {HTMLElement} container
   * @param {{ value?: 0|1|2|null, reducedMotion?: boolean }} opts
   * @returns {{ startSpin: () => void, landOn: (value: 0|1|2) => Promise<void>, setStatic: (value: 0|1|2|null) => void, destroy: () => void }}
   */
  mount(container, opts) {},
};
```

### Estado de animação do dado em `app.js`
- `diceAnimState`: `{ phase: "idle" | "spinning" | "landing" | "settled", value: null | 0 | 1 | 2, roundKey: string }`.
- Durante `spinning` ou `landing`, `renderRoomState()` **não pode destruir o canvas WebGL** em curso: ou atualiza apenas os nós de texto/botões à volta do `#dice-stage`, ou mantém a instância do palco montada num nó persistente fora do `innerHTML` substituído.
- O botão **"Confirmar e continuar"** fica `disabled` enquanto `diceAnimState.phase !== "settled"` (ou até existir valor manual selecionado).

---

## Alterações por ficheiro

1. **`/home/clesio/test/trintinha/dice3d.js`** *(novo)*
   - Implementar `window.TrintinhaDice.mount(container, opts)`.
   - Lazy-load de Three.js (`import("https://esm.sh/three@0.170.0")`) com timeout de `2500ms`.
   - Cena Three.js: cubo com cantos biselados/textura procedural em `<canvas>` para cada face (`0`, `1`, `2` com pintas de alto contraste em estilo dado de mesa), `AmbientLight` + `DirectionalLight`, plano de sombra sutil, `requestAnimationFrame` com rotação contínua em `startSpin()` e interpolação cúbica (`easeOutCubic`) + pequeno *bounce* vertical em `landOn(value)` (~`950ms`).
   - Fallback CSS 3D (`preserve-3d` com 6 `.dice-face`) idêntico em API (`startSpin`, `landOn`, `setStatic`, `destroy`) caso WebGL/rede falhe ou `prefers-reduced-motion: reduce`.

2. **`/home/clesio/test/trintinha/index.html`**
   - Incluir `<script src="/dice3d.js" defer></script>` antes de `/app.js`.

3. **`/home/clesio/test/trintinha/app.js`**
   - **Home (`homePage()`):**
     - Hero mobile-first compacto acima da dobra: badge de jogo, título direto, 2 CTAs grandes (`Criar sala`, `Entrar com código`) e link âncora `Como jogar ↓` (`#como-jogar`).
     - Secção `#como-jogar` integrada na Home com:
       - **4 passos visuais** (1. Criar/Entrar com QR ou código · 2. Duas equipas · 3. 30s para 5 pistas · 4. Dado 0–2 e Meta na casa 35).
       - **Exemplo rápido de pontuação** (`Ex.: 4 acertos − dado 1 = avanças 3 casas`).
       - **Bloco "Regras da casa / Personalização"**: explica claramente o que se pode adaptar na sala (nomes das equipas, baralho PT/EN/Mix, Modo Treino 1/equipa, anfitrião só ecrã vs jogador, dado físico manual `0/1/2`).
   - **Regras (`rulesPage()`):**
     - Reutilizar o mesmo bloco estruturado de `howToPlayMarkup()` para manter consistência total entre Home e `#/rules`.
   - **Tabuleiro (`board(room)`):**
     - Manter `.classic-board-rail` (`9×7`) para desktop (`> 720px`).
     - Adicionar `.mobile-board-track` (`5×7` em serpentina de baixo para cima ou topo para baixo, 35 casas grandes com setas direcionais `→ ↓ ←`, carimbos `TILE_ICONS`, destaque da casa ativa e peões legíveis) para mobile (`<= 720px`).
     - No ecrã do jogador (`playerInGame`), adicionar um botão/drawer compacto **"Ver tabuleiro"** para que quem está no telemóvel também acompanhe os peões em tempo real.
   - **Dado 3D em `hostResult(room)` e sons (`beep`):**
     - Montar `#dice-stage` com `window.TrintinhaDice.mount(...)`.
     - Ao clicar em `roll-handicap`: iniciar `startSpin()`, tocar som sintético de dado a rolar (Web Audio, se `soundEnabled`), chamar `POST /api/rooms/:code/roll-handicap`, executar `await dice.landOn(room.roundSummary.handicap)`, vibrar (`navigator.vibrate?.(40)`), tocar som de impacto e libertar o botão **"Confirmar e continuar"**.
     - Preservar o palco do dado entre updates SSE/WS durante a animação (não destruir `#dice-stage` com `app.innerHTML`).
     - Corrigir o minor pendente em `decksPage()`: guarda `if (!cards.length)` antes de aceder a `cards[0]`.

4. **`/home/clesio/test/trintinha/style.css`**
   - Estilos mobile-first da nova Home (hero compacto em `390×844`, cards de "Como jogar", bloco "Regras da casa", exemplo de pontuação).
   - Media query `@media (max-width: 720px)`:
     - Esconder `.classic-board-rail` e mostrar `.mobile-board-track` (grelha `5×7`, `gap: 6px`, casas com `min-height: 54px`, carimbos visíveis, peões `22px`, setas de direção da serpentina).
     - Melhorar espaçamentos e alvos de toque (`min-height: 48px`) em botões e lista de palavras.
   - Estilos do palco `#dice-stage` (altura `180px` desktop / `150px` mobile, fundo radial sutil `dark-performance`, cubo CSS 3D fallback, estado `is-rolling`, destaque do resultado).

5. **`/home/clesio/test/trintinha/scripts/build-public.js` e `/home/clesio/test/trintinha/package.json`**
   - Adicionar `"dice3d.js"` a `ALLOWED_FILES` em `scripts/build-public.js` e ao `_headers` (`Cache-Control: no-store`).
   - Adicionar `node --check dice3d.js` ao script `check` em `package.json`.

6. **`/home/clesio/test/trintinha/tests/build-public.test.js`** *(se validar `ALLOWED_FILES`)*
   - Atualizar asserção para incluir `dice3d.js` e garantir que nenhum `.json` continua a entrar em `public/`.

---

## Edge cases
- **WebGL indisponível ou bloqueado no telemóvel / LAN sem internet:** `dice3d.js` faz fallback silencioso para o cubo CSS 3D sem lançar erro nem bloquear o botão de confirmar.
- **SSE/WS a chegar durante o roll do dado:** `renderRoomState()` deteta que a animação do dado está ativa para a mesma ronda e não destrói o canvas; aplica o `landOn(handicap)` assim que o valor do servidor chega.
- **Duplo clique em "Lançar dado":** botão fica `disabled` durante `spinning`/`landing`.
- **`prefers-reduced-motion: reduce`:** o dado salta diretamente para a face final (`setStatic(value)`) sem rotação longa.
- **Baralho vazio em `decksPage()`:** mostra estado vazio amigável em vez de lançar `TypeError`.

---

## Passos para o Bolt

1. **Criar o módulo `dice3d.js` e integrá-lo no build**
   - Ficheiros: `dice3d.js`, `index.html`, `scripts/build-public.js`, `package.json`, `tests/build-public.test.js`.
   - **Aceite:** `npm run check && npm test && npm run build:public` passam a verde e `public/dice3d.js` existe sem `.json` em `public/`.

2. **Redesenhar a Home Mobile-First com "Como jogar" e "Regras da casa"**
   - Ficheiros: `app.js` (`homePage`, `rulesPage`, `howToPlayMarkup`, guarda em `decksPage`), `style.css`.
   - **Aceite:** captura headless em `390×844` e `1440×900` mostra hero com CTAs acima da dobra, secção `#como-jogar` completa e legível, zero overflow horizontal (`scrollWidth <= innerWidth`).

3. **Implementar o Tabuleiro Mobile Serpentina `5×7` + acesso no ecrã do jogador**
   - Ficheiros: `app.js` (`board`, `playerInGame`), `style.css`.
   - **Aceite:** captura headless em `390×844` mostra as 35 casas em `5×7` com números, carimbos, setas e peões legíveis sem sobreposição; captura em `1440×900` mantém o tabuleiro clássico `9×7` intacto.

4. **Ligar o Dado 3D ao `roundResult` com preservação de palco e som Web Audio**
   - Ficheiros: `app.js` (`hostResult`, `renderRoomState`, handlers de `roll-handicap`), `style.css`.
   - **Aceite:** fluxo completo em Chromium headless (`turnReady -> playing -> roundResult -> roll-handicap -> score`) anima o dado, aterra no valor exato do servidor, ativa o botão de confirmar e avança o peão sem erros de consola; `npm run check && npm test && npm run build:public` passam.

5. **Entregar prints mobile (`390×844`) e desktop (`1440×900`) antes de qualquer push/deploy**
   - Capturar: Home mobile (topo + "Como jogar"), Tabuleiro mobile (`5×7`), Dado 3D no `roundResult` (mobile e desktop) e Tabuleiro desktop (`9×7`).
   - **Aceite:** prints anexados no canal para revisão do Vex e aprovação do utilizador antes de `git push` e deploy Cloudflare.

---

## Riscos e rollback
- **Risco:** CDN `esm.sh` lenta em redes móveis instáveis.
  - *Mitigação:* timeout curto (`2.5s`) com fallback imediato para o cubo CSS 3D local; a partida nunca fica bloqueada.
- **Rollback:** reverter o commit em `main` (`git revert`) e republicar via `wrangler deploy`. Nenhuma migração de base de dados ou alteração de API é feita.

---

## Fora de scope
- Alterações às regras do servidor (`room-core.js`), API HTTP/WS ou baralhos (`deck-intl-pt.json`, `30-seconds-cards.json`, `deck-mz.json`).
- Deploy automático em produção (só após revisão do Vex e aprovação do utilizador).
- Física 3D completa com motor de colisão (Cannon.js/Rapier) — desnecessário para um dado de handicap `0–2`.
