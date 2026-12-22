# Spec: TRINTINHA v2 na Cloudflare (Workers + Durable Objects Free)

**Data:** 2026-12-22  
**Autor:** Atlas (Arquiteto & Planejador Técnico)  
**Executor:** Bolt  
**Auditor:** Vex  
**Domínio alvo:** `trintinha.clesio.me` (subdomínio dedicado; `clesio.me` e `www.clesio.me` permanecem no GitHub Pages em modo *DNS Only*)  
**Estado:** Aprovado pelo utilizador (`Workers + Durable Objects`, 100% grátis, sem cartão)

---

## 1. Contexto e objetivo

Migrar o TRINTINHA v2 (`/home/clesio/test/trintinha`) para correr **100% na Cloudflare no plano gratuito** (`Workers Free` + `SQLite-backed Durable Objects` + `Static Assets`), mantendo:

- **Zero dependências npm de produção** (mantendo `package.json` sem `dependencies`).
- **Modo local offline/LAN (`npm start` -> `node server.js` com SSE)** 100% funcional e intacto.
- **Compatibilidade total de regras e privacidade** (12/12 testes existentes + novos testes de núcleo e serialização).
- **Arquivos preservados:** `30-seconds-cards.json`, os 4 `.zip` na raiz e `assets/icon.svg` ficam intactos.

---

## 2. Arquitetura alvo

```text
Browser / Telemóvel (https://trintinha.clesio.me)
  ├── Ficheiros estáticos (/, /index.html, /app.js, /style.css, /qr.js, /assets/*)
  │     └── Cloudflare Static Assets (./public) — grátis e ilimitado, sem invocar Worker
  └── /api/* e /healthz (run_worker_first)
        └── worker.js
              ├── GET /healthz                -> 200 { ok: true, mode: "cloudflare" }
              ├── GET /api/server-info        -> 200 { port: null, urls: [], transport: "ws" }
              ├── GET /api/cards?deck=mz|intl -> 200 { deckId, total, blue, yellow, cards }
              ├── POST /api/rooms             -> gera código TR-XXXX e inicializa RoomDO (retry se colisão)
              └── /api/rooms/:code/*          -> encaminha para env.ROOMS.idFromName(code)
                    └── RoomDO (SQLite + Alarm + WebSocket Hibernation)
                          ├── Tabela SQLite: room_state(id=1, json, updated_at)
                          ├── Alarm único: min(currentTurn.deadline, expirationAt)
                          └── WebSocket (/api/rooms/:code/ws) com auth por primeira mensagem
```

---

## 3. Contratos

### 3.1 `GET /healthz`
- Em `server.js`: `200 { "ok": true, "mode": "node" }`.
- Em `worker.js`: `200 { "ok": true, "mode": "cloudflare" }`.

### 3.2 `GET /api/server-info`
- Em `server.js`: `200 { "port": <number>, "urls": <string[]>, "transport": "sse" }` (quando `NODE_ENV=production`, `urls: []`).
- Em `worker.js`: `200 { "port": null, "urls": [], "transport": "ws" }`.

### 3.3 `GET /api/cards?deck=mz|intl`
- Contrato idêntico ao atual em ambos os modos.

### 3.4 Endpoints de sala (`/api/rooms/:code/*`)
Todos os contratos REST existentes permanecem idênticos:
- `GET /api/rooms/:code`
- `POST /api/rooms/:code/join`
- `POST /api/rooms/:code/team`
- `POST /api/rooms/:code/host-mode`
- `POST /api/rooms/:code/settings`
- `POST /api/rooms/:code/kick`
- `POST /api/rooms/:code/start`
- `POST /api/rooms/:code/turn/start`
- `POST /api/rooms/:code/toggle-word`
- `POST /api/rooms/:code/turn/end`
- `POST /api/rooms/:code/turn/skip`
- `POST /api/rooms/:code/roll-handicap`
- `POST /api/rooms/:code/score`
- `POST /api/rooms/:code/pause`
- `POST /api/rooms/:code/resume`
- `POST /api/rooms/:code/rematch`

### 3.5 Protocolo WebSocket (`GET /api/rooms/:code/ws`)
Usado quando `serverInfo.transport === "ws"`:
1. Cliente abre `wss://<host>/api/rooms/:code/ws` (ou `ws://` em HTTP local de teste). **Não enviar `hostId` nem `playerId` na query string.**
2. No `onopen`, cliente envia JSON:
   ```json
   { "type": "auth", "hostId": "..." }
   ```
   ou
   ```json
   { "type": "auth", "playerId": "..." }
   ```
3. `RoomDO`:
   - Se a sala não existir (ou já expirou), envia `{ "type": "error", "error": "Não encontrámos essa sala. Confirma o código com o anfitrião." }` e fecha com código `4404`.
   - Caso exista, guarda no attachment (`ws.serializeAttachment`) apenas os campos validados:
     `{ authed: true, hostId: <match ou null>, playerId: <match ou null> }`.
   - Não enviar snapshots de estado antes de `authed === true`.
   - Envia `{ "type": "state", "room": <snapshot(room, viewer, onlineSet)> }` e difunde aos restantes sockets autenticados (para atualizar presença `online`).
   - Em `webSocketClose` / `webSocketError`, difunde estado atualizado aos restantes sockets autenticados.
   - Em toda mutação REST da sala, persiste no SQLite, reagenda o alarm e difunde `{ "type": "state", "room": <snapshot(...)> }` a cada socket autenticado.
4. **Privacidade:** `words` e `checked` continuam a ser enviados **apenas** ao `activePlayer` quando `status === "playing"`.
5. **Reconexão no cliente:** se o WebSocket fechar enquanto a sala está aberta (sem o utilizador sair), `sseStatus` passa a `"reconnecting"`, reconecta com backoff exponencial (`1s, 2s, 4s, 8s, 10s max`) e re-envia `{ type: "auth", ... }` no novo `onopen`.

### 3.6 Persistência SQLite e Alarm (`RoomDO`)
- Schema único:
  ```sql
  CREATE TABLE IF NOT EXISTS room_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  ```
- **TTL / Limpeza:**
  - Sala `finished`: expira em `finishedAt + 30 min`.
  - Sala noutro estado: expira em `lastActivityAt + 2 h`.
- **Agendamento do alarm (`scheduleNextAlarm(room)`):**
  - Se não houver sala: `await this.ctx.storage.deleteAlarm()`.
  - `turnDeadline = room.status === "playing" && room.currentTurn?.deadline ? room.currentTurn.deadline : Infinity`.
  - `expirationAt = room.status === "finished" && room.finishedAt !== null ? room.finishedAt + finishedTtlMs : room.lastActivityAt + idleTtlMs`.
  - `nextAt = Math.min(turnDeadline, expirationAt)`.
  - Se `Number.isFinite(nextAt)`, `await this.ctx.storage.setAlarm(nextAt)`.
- **Handler `alarm()`:**
  - Lê a sala do SQLite; se não existir, remove o alarm e sai.
  - Executa `tickRoom(room, now)`: se `status === "playing"` e `now >= deadline`, muda para `"roundResult"`, `deadline = null`, `remainingMs = 0`, atualiza `lastActivityAt`.
  - Verifica se expirou (`isRoomExpired(room, now)`): se sim, fecha todos os WebSockets com código `4410`, apaga a linha de `room_state`, remove o alarm e sai.
  - Caso contrário, guarda no SQLite, difunde aos sockets autenticados e chama `scheduleNextAlarm(room)`.
- **Reutilização de código `TR-XXXX`:**
  - `POST /api/rooms` no Worker tenta até 10 códigos `TR-XXXX` distintos via `POST /internal/init` no `RoomDO`.
  - O `RoomDO` só aceita `/internal/init` se não houver sala ativa (ou se a antiga já estiver expirada). Se já existir sala ativa, devolve `409` e o Worker tenta outro código.

---

## 4. Alterações por ficheiro

| Ficheiro | Ação | Descrição |
| --- | --- | --- |
| `room-core.js` | Criar | Extrair de `server.js` toda a lógica pura de domínio das salas (constantes, validações, `buildDeckCatalog`, `createRoomState`, `snapshotRoom`, `isRoomExpired`, `tickRoom`, `applyRoomAction`, `randomInt` via `crypto.getRandomValues` com rejeição de módulo para zero viés, `crypto.randomUUID()`). **Sem** imports `node:*`. Usar ESM compatível ou CJS? **Atenção:** `package.json` não tem `"type": "module"`. Usar **UM módulo limpo**: ou `room-core.mjs` / manter `room-core.js` em **ESM** (Node 24 importa ESM com `await import(...)` ou ficheiro `.mjs`, ou melhor: `room-core.js` em CommonJS `module.exports` que o Wrangler/esbuild faz bundle nativo para Workers!). **Decisão:** `room-core.js` em **CommonJS (`module.exports`)**, compatível diretamente com `require("./room-core.js")` em `server.js` e nos testes Node, e importável por `worker.js` no Wrangler/esbuild! Confirmar no `wrangler deploy --dry-run`. |
| `server.js` | Alterar | Passar a usar `room-core.js` (removendo duplicação). Adicionar `GET /healthz`, `transport: "sse"` em `GET /api/server-info` (escondendo `urls` quando `NODE_ENV === "production"`). Manter `node:http`, `node:fs`, SSE, `serveStatic` e todos os contratos intactos. |
| `worker.js` | Criar | Entrypoint Cloudflare Workers (ESM `export default` + `export class RoomDO extends DurableObject`). Importa `room-core.js`, `30-seconds-cards.json` e `deck-mz.json` (JSON imports). Implementa `fetch` (rotas `/healthz`, `/api/server-info`, `/api/cards`, `POST /api/rooms`, encaminhamento `/api/rooms/:code/*` com validação de método/tamanho 16 KB) e `RoomDO` (SQLite, WebSocket Hibernation, Alarm, REST). |
| `scripts/build-public.js` | Criar | Script Node puro (zero deps) que recria `public/` copiando **apenas** `index.html`, `style.css`, `app.js`, `qr.js`, `assets/` e gera `public/_headers` (`Cache-Control: public, max-age=86400` em `/assets/*`; `no-store` em `/`, `/index.html`, `/style.css`, `/app.js`, `/qr.js`; headers `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`). Nunca copiar `.zip`, `server.js`, `room-core.js`, `worker.js`, `docs/`, `tests/`, `.git/`, `30-seconds-cards.json` ou `deck-mz.json`. |
| `wrangler.jsonc` | Criar | Configuração Cloudflare Workers (`name: "trintinha"`, `main: "worker.js"`, `compatibility_date: "2026-12-19"`, `assets` -> `./public` com `run_worker_first: ["/api/*", "/healthz"]`, binding `ROOMS` -> `RoomDO`, migration `v1` com `new_sqlite_classes: ["RoomDO"]`). |
| `app.js` | Alterar | Adaptar `openRoomStream` para escolher **WebSocket** (`wss://.../ws` com auth na 1.ª mensagem + backoff reconnect + `close()` limpo ao sair da sala) quando `serverInfo?.transport === "ws"`, mantendo **EventSource** (`/events`) quando `transport === "sse"` (ou indefinido). |
| `package.json` | Alterar | Adicionar `engines: { "node": ">=22" }`, script `"build:public": "node scripts/build-public.js"`, atualizar `"check"` para incluir `room-core.js`, `scripts/build-public.js` e `worker.js` (via `node --input-type=module --check` se necessário). **Sem** adicionar `dependencies`. |
| `.gitignore` | Alterar | Adicionar `public/` e `.wrangler/`. |
| `tests/room-core.test.js` | Criar | Testes unitários do núcleo (`room-core.js`): roundtrip `JSON.parse(JSON.stringify(room))`, privacidade de carta, `tickRoom`, `isRoomExpired`, `applyRoomAction` (erros 400/403/404/409), `randomInt` sem viés. |
| `tests/build-public.test.js` | Criar | Verifica que `public/` contém apenas os ficheiros públicos permitidos, `_headers` correto e zero `.zip` / `.json` de baralhos / `.js` de servidor. |
| `README.md` | Alterar | Documentar secção curta de deploy Cloudflare Free (`npm run build:public`, `npx wrangler deploy`, custom domain `trintinha.clesio.me`, DNS *DNS Only* em `clesio.me` e `www`). |

---

## 5. Passos e critérios de aceite

1. **Extrair `room-core.js` e ligar `server.js`:**
   - **Critério:** `npm run check` e `npm test` (12/12 originais + novos testes de `room-core.js`) passam sem regressão; `GET /healthz` devolve `200 { ok: true, mode: "node" }`; `GET /api/server-info` inclui `transport: "sse"`.
2. **Criar `scripts/build-public.js`, `wrangler.jsonc` e atualizar `.gitignore` / `package.json`:**
   - **Critério:** `npm run build:public` gera `public/` apenas com `index.html`, `style.css`, `app.js`, `qr.js`, `_headers` e `assets/` (5 ficheiros: 4 `.jpg` + `icon.svg`). Teste `build-public.test.js` verde.
3. **Criar `worker.js` (Worker + `RoomDO` SQLite/Alarm/WebSocket Hibernation):**
   - **Critério:** `worker.js` respeita 100% dos contratos da secção 3, valida tamanho do corpo (máx. `16_384` bytes -> `413`), valida JSON inválido (`400`), não aceita `hostId`/`playerId` sem validação no WebSocket e nunca envia `state` antes de `authed === true`.
4. **Atualizar `app.js` (dual transport WS / SSE):**
   - **Critério:** com `transport: "sse"` usa `EventSource` exatamente como antes; com `transport: "ws"` usa `WebSocket`, autentica na 1.ª mensagem (sem query string), fecha corretamente ao navegar para fora da sala e reconecta com backoff.
5. **Validação de empacotamento Cloudflare:**
   - **Critério:** correr `npx wrangler deploy --dry-run` (se disponível/sem login obrigatório; se `npx` pedir rede/pacote, relatar claramente). Verificar zero erros de bundle, tamanho do Worker bem abaixo do limite Free (3 MB comprimido) e `git status` limpo após commit em `main` (com trailer `Co-authored-by: OpenBot`).
   - **Nota:** **NÃO** fazer login/deploy real na Cloudflare nem mexer no DNS/GitHub (isso depende da conta do utilizador).

---

## 6. Riscos e fora de scope

- **Limites Workers Free:** 100.000 pedidos/dia, 13.000 GB-s/dia de duração, 5 GB SQLite (reset 00:00 UTC). Sem cartão, ultrapassar limite devolve erro até 00:00 UTC sem cobrar.
- **Colisão de código `TR-XXXX`:** mitigada com retry (até 10 tentativas) no `POST /api/rooms`.
- **Reutilização de `room-core.js` CJS dentro de `worker.js` ESM:** testar no dry-run do Wrangler. Se o JSON import ou CJS der erro com Wrangler, ajustar sintaxe de import (ex.: `with { type: "json" }` ou default import sem flags experimentais).
- **Ações de utilizador (fora do scope do Bolt):** criar/entrar na conta Cloudflare, adicionar `clesio.me`, manter `clesio.me` e `www` em *DNS Only* (nuvem cinzenta), trocar nameservers na Namecheap, correr `npx wrangler login`, `npx wrangler deploy` e associar o *Custom Domain* `trintinha.clesio.me`.
- **Fora de scope nesta entrega:** os 2 micro-ajustes de UI vistos anteriormente (repetição de "equipa" na Home e barra flutuante em Baralhos desktop) e leitura física do QR code em telemóvel real após HTTPS.
