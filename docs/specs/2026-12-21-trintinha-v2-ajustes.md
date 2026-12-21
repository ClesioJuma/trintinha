# Plano: Ajustes e Correções da Nova Versão do TRINTINHA (v2)

Data: 2026-12-21  
Repositório alvo: `/home/clesio/test/trintinha`  
Stack confirmada: Node.js `v24.22.0` (sem dependências npm externas), HTTP + SSE (`text/event-stream`), HTML/CSS/JS vanilla, testes com `node:test`.

---

## Contexto e objectivo

A nova versão do TRINTINHA em `/home/clesio/test/trintinha` adota uma arquitetura leve (zero dependências npm, `server.js` + `app.js` + `style.css` + `index.html`), mas contém falhas críticas de regras de jogo, UX e estabilidade detetadas na auditoria:

1. O dono da sala (anfitrião) não participa no jogo e `hostName` nunca é usado.
2. Iniciar a partida com jogadores ainda sem equipa causa crash (`TEAM[null]` em `app.js`).
3. O relógio de 30 s começa antes de o jogador ativo estar pronto.
4. É permitido iniciar com 1 pessoa por equipa (sem ninguém para adivinhar).
5. A carta puxa palavras infinitas na mesma ronda, força ordem sequencial e marca palavras passadas com `✓`.
6. O relógio do cliente usa `Date.now()` direto contra `deadline` do servidor (vulnerável a desfasamento entre dispositivos).
7. Colegas da equipa ativa recebem a mensagem *"A tua equipa descansa"* em vez de indicação para adivinhar.
8. O dado de handicap é escolhido manualmente e `handicapChoice` reseta em eventos SSE; o ecrã de pausa perde o layout; faltam IP LAN/QR code, recuperação de sessão sem segredos na URL, gestão de desconexão, TTL de salas, revanche, seletor de baralho PT-MZ/Internacional e testes automáticos.

**Objectivo:** Corrigir todos os itens P0, P1 e P2 prioritários mantendo a arquitetura zero-dependências, preservando `30-seconds-cards.json` e os 4 `.zip` na raiz, e provando os fluxos críticos com suite `node:test`.

---

## Decisões fixadas (com trade-offs)

1. **Anfitrião joga (Opção A — Flexível):**
   - *Alternativas:* (A) Toggle "Também vou jogar" ao criar sala + alternável no lobby, com modo ecrã partilhado (link para jogar no telemóvel) ou jogar no mesmo ecrã com cortina "Toca para revelar"; (B) Anfitrião obrigado a jogar sempre.
   - *Escolha:* **A.** Cobre tanto noites com TV/PC partilhado (evita expor cartas no ecrã grande) como jogos só com telemóveis, sem obrigar o anfitrião a abrir outra sala.
2. **Regra da carta por ronda:**
   - *Alternativas:* (1) 1 carta de 5 palavras por ronda, marcável/desmarcável em qualquer ordem; (2) Fluxo contínuo de cartas durante 30 s.
   - *Escolha:* **1.** Alinha com o 30 Seconds / TRINTINHA clássico, faz sentido com o dado de handicap (0–2) e elimina o erro de marcar "passar" com `✓`.
3. **Baralhos:**
   - *Escolha:* Integrar cópia do baralho PT-MZ de `/home/clesio/OpenBot/Agents/agent-84b43158-193d-4bee-99d9-37aa8a83596d/trintinha-assets/deck.json` em `deck-mz.json` (30 azuis + 30 amarelas = 60 cartas) e manter `30-seconds-cards.json` (500 cartas internacionais) intacto. Seletor no lobby (`mz` por defeito, alternável para `intl`).

---

## Contratos (API / Estado / Tipos)

### 1. Exportação do servidor (`server.js`)
```js
// server.js exporta para testes e só chama listen() se require.main === module
function createAppServer(options = {})
// options: {
//   now?: () => number,            // default: Date.now
//   randomInt?: (min, max) => int, // default: crypto.randomInt
//   turnDurationMs?: number,       // default: 30_000
//   finishedTtlMs?: number,        // default: 30 * 60_000
//   idleTtlMs?: number,            // default: 2 * 60 * 60_000
//   cleanupIntervalMs?: number,    // default: 60_000
//   tickIntervalMs?: number,       // default: 250
// }
// retorna { server, rooms, tick, cleanupRooms, close }
```

### 2. Estrutura de `room` (em memória)
```ts
type RoomStatus = "lobby" | "turnReady" | "playing" | "paused" | "roundResult" | "finished";
type DeckId = "mz" | "intl";
type TeamId = "leoes" | "panteras";

interface Player {
  id: string;
  name: string;
  teamId: TeamId | null;
  isHostPlayer: boolean;
}

interface Turn {
  teamId: TeamId;
  playerId: string;
  playerName: string;
  cardColor: "blue" | "yellow"; // casa ímpar -> "blue", casa par -> "yellow"
  cardId: string | number;
  words: string[];              // sempre 5 palavras
  checked: boolean[];           // sempre 5 booleans (default all false)
  deadline: number | null;      // null em turnReady, paused, roundResult
  handicap: number | null;      // null até lançar/definir em roundResult
  handicapRolled: boolean;
}
```

### 3. Regras de privacidade no `snapshot(room, viewer)`
- `viewer`: `{ hostId?: string, playerId?: string }`.
- Se `viewer.hostId === room.hostId` e `room.hostPlayerId` existe, o servidor reconhece o anfitrião simultaneamente como `isHost: true` e `myPlayer: hostPlayer` (mesmo que `viewer.playerId` não seja enviado separadamente).
- **`words` e `checked`:**
  - Só enviados quando `room.status === "playing"` **E** `isActivePlayer === true`.
  - Em `turnReady`, `paused`, `roundResult`, `finished` ou para qualquer outro viewer (incluindo host que NÃO seja o `activePlayer`), `words: null` e `checked: null`.
  - Exceção controlada em `roundResult`: enviar `roundSummary: { correct, missed, total: 5, handicap, handicapRolled }` (números agregados, sem expor palavras durante o jogo; opcionalmente em `roundResult` não é necessário expor palavras, mantendo privacidade estrita).
- **Lista `players` no snapshot:**
  - `id`: enviado apenas quando `viewer.playerId === p.id || isHost` (o anfitrião precisa do `id` para expulsar/gerir jogadores; outros jogadores recebem `id: null`).
  - `online`: `boolean` derivado dos `subscribers` SSE ligados com esse `playerId` (ou `hostId` se `p.isHostPlayer`).
- **Relógio sem clock skew:**
  - Snapshot inclui `remainingMs: number` e `serverNow: now()`.
  - Cliente ancora `remainingMs` com `performance.now()`, nunca usando `deadline - Date.now()`.

### 4. Endpoints HTTP / SSE

| Método | Rota | Auth | Request / Response |
|---|---|---|---|
| `GET` | `/api/server-info` | Pública | `{ port, urls: string[] }` (IPs IPv4 não-internos via `os.networkInterfaces()`) |
| `GET` | `/api/cards?deck=mz\|intl` | Pública | `{ deckId, total, blue, yellow }` (ou array normalizado com `{ id, color, words }`) |
| `POST` | `/api/rooms` | Pública | Body `{ hostName, hostPlays?: boolean (default true), deckId?: "mz"\|"intl" (default "mz") }` -> `201 { room, hostId, playerId: string\|null }` |
| `GET` | `/api/rooms/:code` | `X-Host-Id` / `X-Player-Id` (ou query fallback) | `200 snapshot` |
| `GET` | `/api/rooms/:code/events` | query `hostId` / `playerId` | SSE `event: state` |
| `POST` | `/api/rooms/:code/join` | Pública | `{ name }` -> `201 { room, playerId }`. Rejeita nome duplicado (case-insensitive) com `409`. |
| `POST` | `/api/rooms/:code/team` | `playerId` (body/header) ou `hostId` (para atribuir jogador) | `{ playerId, teamId: "leoes"\|"panteras"\|null }` -> `200 snapshot` (só em `lobby`). |
| `POST` | `/api/rooms/:code/host-mode` | `hostId` | `{ hostPlays: boolean }` -> `200 { room, playerId: string\|null }` (só em `lobby`; adiciona ou remove o `hostPlayer`). |
| `POST` | `/api/rooms/:code/settings` | `hostId` | `{ deckId?, teamNames?: { leoes?, panteras? }, practiceMode?: boolean }` -> `200 snapshot` (só em `lobby`). |
| `POST` | `/api/rooms/:code/kick` | `hostId` | `{ playerId }` -> `200 snapshot`. Não permite expulsar o próprio `hostPlayer` (para isso usa `host-mode`). Se expulsar o `activePlayer` durante turno, avança/salta o turno com segurança. |
| `POST` | `/api/rooms/:code/start` | `hostId` | Valida: 0 jogadores sem equipa; mínimo `practiceMode ? 1 : 2` jogadores por equipa. Entra em `turnReady`. |
| `POST` | `/api/rooms/:code/turn/start` | `playerId` (do describer ativo) ou `hostId` | Só em `turnReady`. Inicia `deadline = now() + turnDurationMs`, muda para `playing`. |
| `POST` | `/api/rooms/:code/toggle-word` | `playerId` (describer ativo) | `{ wordIndex: 0..4 }` em `playing` dentro do tempo. Alterna `checked[wordIndex]`. |
| `POST` | `/api/rooms/:code/turn/end` | `playerId` (describer ativo) ou `hostId` | Em `playing`, conclui a ronda imediatamente para `roundResult`. |
| `POST` | `/api/rooms/:code/turn/skip` | `hostId` | Em `turnReady`, `playing` ou `paused`: cancela turno atual (0 pontos), regista `lastTurn` com `skipped: true`, passa à equipa seguinte em `turnReady`. |
| `POST` | `/api/rooms/:code/roll-handicap` | `hostId` | Em `roundResult`: sorteia `randomInt(0, 3)` no servidor, grava em `currentTurn.handicap` e devolve snapshot. |
| `POST` | `/api/rooms/:code/score` | `hostId` | Em `roundResult`: `{ handicap?: 0\|1\|2 }` (usa o sorteado se omitido; se não foi sorteado nem enviado, devolve `400`). Avança até casa 35 (`finished`) ou próximo turno (`turnReady`). |
| `POST` | `/api/rooms/:code/pause` | `hostId` | Em `playing` -> `paused` guardando `remainingMs`. |
| `POST` | `/api/rooms/:code/resume` | `hostId` | Em `paused` -> `playing` restaurando `deadline = now() + remainingMs`. |
| `POST` | `/api/rooms/:code/rematch` | `hostId` | Em `finished`: reinicia placar/turnos mantendo jogadores, equipas e definições; regressa a `lobby`. |

### 5. Rotas de front-end e sessão
- `#/home`, `#/create`, `#/join`, `#/join/:code`, `#/rules`, `#/decks`, `#/host/:code`, `#/player/:code`.
- `hostId` e `playerId` **não** aparecem na URL hash (exceto link de transferência temporário `#/claim/:code/:playerId` que grava no `localStorage` e redireciona imediatamente com `history.replaceState` para `#/player/:code`, permitindo ao anfitrião abrir o seu lugar de jogador no telemóvel via QR/link!).
- `localStorage` guarda `trintinha:session:${code}` e `trintinha:lastSession` (mostra atalho "Retomar sala TR-XXXX" na Home e no dock).

---

## Alterações por ficheiro

- `deck-mz.json` (novo): cópia validada de `/home/clesio/OpenBot/Agents/agent-84b43158-193d-4bee-99d9-37aa8a83596d/trintinha-assets/deck.json` (60 cartas PT-MZ: 30 `blue`, 30 `yellow`).
- `qr.js` (novo): gerador minimalista de QR Code SVG offline em JS puro (zero dependências, suporta URLs até ~80 chars em modo byte ECC-L) servido estaticamente por `server.js` e carregado em `index.html`.
- `server.js`: refatorar para `createAppServer(options)`; suportar dois baralhos (`mz`/`intl`) com cor por casa; adicionar `hostPlays`/`hostPlayerId`, `turnReady`, `toggle-word`, `turn/start`, `turn/end`, `turn/skip`, `roll-handicap`, `kick`, `settings`, `rematch`, `/api/server-info`; validações de nomes duplicados, jogadores sem equipa e mínimo 2 por equipa; presença online via SSE; TTL de salas; impressão dos IPs LAN no arranque; auth por headers `X-Host-Id`/`X-Player-Id` + fallback query para SSE.
- `app.js`:
  - Remover segredos da URL (`#/host/:code`, `#/player/:code`) com persistência em `localStorage` e suporte a `#/claim/:code/:playerId`.
  - Atualizar `createPage` com opção "Também vou jogar" e seletor de baralho (PT-MZ / Internacional).
  - Atualizar `hostLobby`: mostrar nome do anfitrião, IP LAN real + QR Code SVG para entrada, toggle "Jogar / Só ecrã", botão "Abrir o meu lugar no telemóvel" (QR/link `#/claim/...`), lista de jogadores **sem equipa** com aviso e botão de remover, edição de nomes das equipas, toggle modo treino, estado online dos jogadores.
  - Implementar estado `turnReady` no host e no jogador (com botão **"Começar 30s"** e, se for o anfitrião no mesmo ecrã, cortina **"Afasta a tela e toca para revelar a carta"**).
  - Atualizar carta em `playing`: 5 palavras clicáveis em qualquer ordem (toggle acertada/não acertada), sem marcação falsa em palavras não acertadas, indicador `X/5 acertadas` e botão **"Concluir ronda"**.
  - Separar vista de jogador não-describer: **colega da equipa ativa** (*"A tua equipa está a jogar — adivinha as pistas!"*) vs. **equipa adversária**.
  - Corrigir `hostPlay` em `paused` (dentro de `.shell` + botão "Saltar turno"), corrigir `hostResult` com botão **"Lançar dado"** (sem resetar em eventos SSE), adicionar **"Nova partida"** (`rematch`) em `hostFinished`.
  - Corrigir relógio relativo (`remainingMs` + `performance.now()`), indicador real de ligação SSE, som Web Audio API nos últimos 5s e fim de tempo (com botão silenciar/ativar), e seletor de baralho em `/decks`.
- `style.css`: estilos para QR code, lista de jogadores sem equipa, badge online/offline, estado `turnReady`, cortina de carta do anfitrião, toggle de palavras clicáveis (acertada vs. pendente), vista de colega a adivinhar, barra de estado SSE, controlo de som e responsividade a 390px sem corte de palavras longas.
- `index.html`: incluir `<script src="/qr.js" defer></script>` antes de `/app.js`.
- `package.json`: adicionar script `"test": "node --test tests/*.test.js"` e `"check": "node --check server.js && node --check app.js && node --check qr.js"`.
- `README.md`: atualizar documentação com os dois baralhos, modo anfitrião jogador/TV, QR Code e comando `npm test`.
- `.gitignore` (novo): ignorar `node_modules/`, `.DS_Store`, `*.log`, etc.
- `tests/server.test.js` (novo): suite completa usando `node:test` + `createAppServer` com relógio/RNG injectáveis.

---

## Edge cases obrigatórios

1. **Anfitrião joga no mesmo ecrã vs. outro ecrã:** nunca vazar `words` em `turnReady`, `paused`, `roundResult` nem quando outra pessoa descreve; no mesmo ecrã exigir toque explícito para revelar.
2. **Jogador sem equipa no lobby:** `start` devolve `409` listando que há jogadores sem equipa; UI mostra esses jogadores claramente no lobby do host com opção de expulsar ou atribuir.
3. **Expulsão durante turno ativo:** se o `activePlayer` for expulso durante `turnReady`/`playing`/`paused`, o turno é fechado/saltado sem crashar e, se a equipa ficar abaixo do mínimo (0 jogadores), a sala encerra com aviso limpo.
4. **Concorrência no fim do tempo:** se `toggle-word` chegar após `deadline`, o servidor transita para `roundResult`, faz `broadcast` e devolve `409` sem contar o clique tardio.
5. **Nomes duplicados e espaços:** `" Clésio "` e `"clésio"` contam como duplicados -> `409`.
6. **Re-embaralhamento de baralhos:** no baralho PT-MZ (30 azuis / 30 amarelas), se esgotarem as cartas de uma cor, reembaralha automaticamente só essa cor sem crashar.
7. **Sem rede Wi-Fi (só localhost):** `/api/server-info` devolve lista vazia de LAN e UI avisa graciosamente para usar `localhost:4173` ou ligar ao Wi-Fi.
8. **TTL de salas:** salas terminadas expiram após `finishedTtlMs` e fecham eventuais SSE pendentes; salas abandonadas expiram após `idleTtlMs`.

---

## Passos para o Bolt

1. **Inicializar Git e copiar baralho PT-MZ**
   - Criar `.gitignore`, copiar `/home/clesio/OpenBot/Agents/agent-84b43158-193d-4bee-99d9-37aa8a83596d/trintinha-assets/deck.json` para `deck-mz.json` (preservando `30-seconds-cards.json` e os 4 `.zip` intactos).
   - *Aceite:* `git status` ativo na pasta e `node -e 'const d=require("./deck-mz.json"); if(d.blue.length!==30||d.yellow.length!==30) process.exit(1)'` passa com código 0.

2. **Refatorar `server.js` com todos os contratos de jogo, anfitrião, baralhos, presença, LAN e TTL**
   - Implementar `createAppServer(options)` com todos os endpoints, validações e regras de privacidade descritas em **Contratos**.
   - Atualizar `package.json` com scripts `check` e `test`.
   - *Aceite:* `npm run check` passa sem erros e `server.js` arranca imprimindo `http://localhost:4173` + IP LAN real (quando presente).

3. **Implementar testes automáticos em `tests/server.test.js` (`node:test`)**
   - Cobrir obrigatoriamente:
     1. Anfitrião com `hostPlays: true` entra em `players[]`, pode trocar `host-mode` no lobby e escolhe equipa; `hostPlays: false` não entra em `players[]`.
     2. Bloqueio de `start` com jogador sem equipa e com `<2` jogadores por equipa (e permissão com `practiceMode: true`).
     3. Bloqueio de nome duplicado (case-insensitive).
     4. Ciclo completo `lobby -> turnReady -> playing -> paused -> playing -> roundResult -> roll-handicap -> score -> turnReady -> ... -> finished -> rematch -> lobby`.
     5. **Privacidade estrita:** `words` é `null` em `turnReady`, `paused`, `roundResult` e em eventos SSE para host não-ativo e outros jogadores; visível apenas para o `activePlayer` em `playing`.
     6. `toggle-word` em qualquer ordem (marcar e desmarcar) + `turn/end` + `turn/skip` + `kick` durante turno ativo.
     7. Baralho PT-MZ respeita cor por paridade da casa (ímpar=`blue`, par=`yellow`) e baralho `intl` preserva as 500 cartas.
     8. Expiração por TTL (`finishedTtlMs` e `idleTtlMs`) limpa `rooms`.
   - *Aceite:* `npm test` passa a 100% (todos os testes verdes, sem timers pendurados).

4. **Implementar QR Code offline (`qr.js`) e atualizar front-end (`index.html`, `app.js`, `style.css`, `README.md`)**
   - Implementar todas as melhorias de UI/UX listadas em **Alterações por ficheiro** (rotas limpas + `localStorage`, cortina de carta para anfitrião jogador, QR/link LAN e link `#/claim/...`, `turnReady`, 5 palavras clicáveis, vista colega vs. adversário, pausa dentro de `.shell`, dado no servidor sem reset SSE, relógio relativo com `performance.now()`, estado SSE real, áudio 5s mutável, revanche, seletor de baralho em `/decks` e lobby).
   - *Aceite:* `npm run check && npm test` verdes + smoke end-to-end com servidor ativo a validar `/`, `/api/server-info`, `/api/cards?deck=mz`, `/api/cards?deck=intl` e fluxo real de criação de sala (host jogador + 3 jogadores), início, `turn/start`, `toggle-word`, `roll-handicap`, `score`.

5. **Commit no Git**
   - Fazer commit limpo no branch `main` com o trailer obrigatório `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>` e verificar `git status --short` limpo.
   - *Aceite:* `git log -n 1` mostra o commit com trailer e `git status --short` está vazio.

---

## Riscos e rollback

- **Risco:** Gerador QR Code manual ter bug de codificação/leitura para URLs longas.
  - *Mitigação:* Implementar QR padrão ISO/IEC 18004 (Byte mode, ECC-L, versões 1–6 até 134 bytes) com teste unitário básico em `tests/qr.test.js` verificando matriz quadrada válida e fallback limpo (link copiável) caso a string exceda o limite.
- **Risco:** `EventSource` nativo não permite headers customizados, obrigando a passar `hostId`/`playerId` na query do SSE.
  - *Mitigação:* A URL do SSE nunca aparece na barra de endereço do browser nem em ecrãs projetados; nas chamadas `fetch` usar headers `X-Host-Id` / `X-Player-Id`.
- **Rollback:** Como o Passo 1 inicializa Git antes de editar qualquer ficheiro, fazer um primeiro commit de baseline (`chore: baseline trintinha v2`) antes das alterações permite rollback imediato via `git revert`.

---

## Fora de scope

- Persistência em base de dados (SQLite/Postgres) — estado continua em memória.
- Autenticação de contas/utilizadores ou hospedagem em nuvem (mantém-se foco em rede Wi-Fi local).
- Migração para React/TypeScript/Socket.IO (mantém-se a stack zero-dependências desta nova versão).
- Alteração ou tradução do ficheiro original `30-seconds-cards.json` ou dos 4 `.zip` na raiz.
