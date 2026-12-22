# Spec: Limpeza de copy e referências locais em produção (TRINTINHA v2)

**Data:** 2026-12-22  
**Autor:** Atlas (Arquiteto & Planejador Técnico)  
**Executor:** Bolt  
**Auditor:** Vex  
**Alvo:** `/home/clesio/test/trintinha` (HEAD `42e3687`)

---

## 1. Contexto e objetivo

Em produção (`https://trintinha.clesio.me` e `https://trintinha.juniorclesionguni.workers.dev`), o lobby do anfitrião está a mostrar:

> `Sem IP Wi-Fi detetado. Liga ao Wi-Fi ou usa localhost:4173.`

Causa raiz: em `app.js:543`, `hasLan` verifica apenas `Boolean(serverInfo?.urls?.length)`. No Cloudflare Worker (`/api/server-info` devolve `{ port: null, urls: [], transport: "ws" }`), `urls` é sempre vazio, pelo que `hasLan` é sempre `false` em produção.

A auditoria completa encontrou mais textos/fallbacks específicos de rede local ou jargão técnico no front-end (`app.js`). O objetivo desta spec é remover todas essas fugas de ambiente local/dev em produção **sem quebrar o modo LAN local (`npm start`)**.

---

## 2. Contratos

### 2.1 Helpers de ambiente em `app.js`
```js
function isLoopbackHost(hostname = location.hostname) {
  const h = String(hostname || "").toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

function isLocalHostname(hostname = location.hostname) {
  const h = String(hostname || "").toLowerCase();
  return (
    isLoopbackHost(h) ||
    h.endsWith(".local") ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
  );
}

function isLanMode() {
  if (serverInfo?.transport === "ws") return false;
  return isLocalHostname();
}
```
- **Produção (`trintinha.clesio.me`, `*.workers.dev`)**: `isLanMode()` devolve sempre `false`, mesmo antes de `/api/server-info` responder.
- **Local Node (`http://localhost:4173` ou `http://192.168.x.x:4173`)**: `isLanMode()` devolve `true`.
- **Wrangler dev (`http://localhost:8787`, `transport: "ws"`)**: `isLanMode()` devolve `false`.

### 2.2 Fallback de `loadServerInfo()`
```js
async function loadServerInfo() {
  if (serverInfo) return serverInfo;
  try {
    serverInfo = await api("/api/server-info");
  } catch {
    serverInfo = isLocalHostname()
      ? { port: location.port || "4173", urls: [], transport: "sse" }
      : { port: null, urls: [], transport: "ws" };
  }
  return serverInfo;
}
```

### 2.3 `lanBaseUrl()`
```js
function lanBaseUrl() {
  if (!isLoopbackHost()) return location.origin;
  if (serverInfo?.urls?.length) return serverInfo.urls[0];
  return location.origin;
}
```
Garante que em produção (e quando acedido diretamente por IP LAN) o QR e o link usam `location.origin`.

---

## 3. Alterações por ficheiro

| Ficheiro | Linha(s) | Atual | Novo |
| --- | --- | --- | --- |
| `app.js` | `211-226` | Fallback `port: location.port \|\| "4173"` sem `transport`; `isLocal` só `localhost`/`127.0.0.1` | Usar `isLoopbackHost()`, `isLocalHostname()`, `isLanMode()` e fallback diferenciado local/cloud |
| `app.js` | `305` (`homePage`) | `<p class="eyebrow">Maputo · Rede local</p>` | `<p class="eyebrow">${isLanMode() ? "Maputo · Rede local" : "Maputo · Jogo de equipas"}</p>` |
| `app.js` | `346` (`createPage`) | `Até 12 jogadores. Para jogar em telemóveis, liga todos os dispositivos à mesma rede Wi-Fi.` | Em produção: `Até 12 jogadores. Cada pessoa entra no seu telemóvel pelo código ou QR, em qualquer rede.` / Em LAN: manter texto Wi-Fi |
| `app.js` | `415` (`decksPage`) | `As 500 cartas originais fornecidas (em inglês), sorteadas para qualquer equipa.` | `500 cartas em inglês do baralho clássico, sorteadas para qualquer equipa.` |
| `app.js` | `543` (`hostLobby`) | `${hasLan ? ... : "Sem IP Wi-Fi detetado. Liga ao Wi-Fi ou usa localhost:4173."}` | Em produção: `Link: <code class="mono">${esc(joinLink)}</code>` / Em LAN: `Wi-Fi: ...` se `hasLan`, senão `Sem IP Wi-Fi detetado. Liga ao Wi-Fi ou usa <code class="mono">${esc(location.host)}</code>.` |
| `app.js` | `705` (`hostResult`) | `Lança o dado de handicap (0–2) no servidor e confirma o avanço na trilha.` | `Lança o dado de handicap (0–2) e confirma o avanço na trilha.` |
| `app.js` | `1329` (`offline`) | `showToast("Sem ligação à rede local.");` | `showToast(isLanMode() ? "Sem ligação à rede local." : "Sem ligação à internet.");` |
| `public/*` | build | Cópia antiga de `42e3687` | Reconstruir via `npm run build:public` (obrigatório antes de redeploy Cloudflare) |
| `tests/prod-copy.test.js` | novo | — | Teste automático `node:test` que carrega `app.js` (ou verifica estaticamente os textos/branches de prod) garantindo que em contexto de produção (`trintinha.clesio.me`, `transport: "ws"`) nunca surge `localhost:4173`, `Sem IP Wi-Fi`, `mesma rede Wi-Fi`, `Rede local`, `fornecidas` nem `no servidor`. |

*(Sem alterações em `worker.js`, `server.js`, `room-core.js`, `index.html`, `style.css` ou `qr.js`.)*

---

## 4. Edge cases

1. **Falha transitória de `/api/server-info` em produção:** o fallback devolve `transport: "ws"` e `port: null`, impedindo queda para texto/porta local `4173`.
2. **Acesso em `wrangler dev` (`http://localhost:8787`):** `serverInfo.transport === "ws"` força `isLanMode() === false` assim que `loadServerInfo()` responde.
3. **Acesso via IP LAN (`http://192.168.x.x:4173`):** `isLocalHostname()` é `true` (mostra contexto LAN), mas `isLoopbackHost()` é `false` (QR preserva o IP real do `location.origin`).
4. **Acesso via IPv6 loopback (`http://[::1]:4173`):** tratado corretamente por `isLoopbackHost()`.
5. **Reconstrução de `public/`:** o Wrangler publica `./public`, não a raiz. Esquecer `npm run build:public` manteria o bug em produção.

---

## 5. Passos para o Bolt

1. Aplicar as alterações de `app.js` descritas na secção 3 (preservando todo o resto da lógica de jogo, WebSocket/SSE, QR e UI).
2. Adicionar `tests/prod-copy.test.js` cobrindo produção (`trintinha.clesio.me`, `transport: "ws"`) e fallback local (`localhost:4173`).
3. Executar em ciclo fechado:
   - `npm run check`
   - `npm test`
   - `npm run build:public`
   Aceite: todos os comandos saem com código `0`; `diff -q app.js public/app.js` vazio; `tests/prod-copy.test.js` verde.
4. Commit em `main` com mensagem clara e trailer `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`.
5. **Não** executar `wrangler deploy` sem confirmação explícita do utilizador (a atualização em produção e auditoria Vex seguem depois).

---

## 6. Riscos e fora de scope

- **Risco baixo / reversível:** alteração restrita a strings e helpers de ambiente no front-end `app.js` + `public/`. Rollback simples via `git revert`.
- **Itens funcionais mantidos (decisão pendente do utilizador, não alterar):**
  - `Modo treino (1/equipa)` em `rulesPage`, `hostLobby` e `room-core.js` — funcionalidade útil para testes/partidas 1v1.
  - Botões `0, 1, 2` de dado físico em `hostResult` — funcionalidade real para quem usa dado físico na mesa.
  - Endpoint `/healthz` (`mode: "cloudflare"`) — diagnóstico de backend, invisível na UI.
- **Fora de scope:** deploy em produção (requer aprovação após auditoria Vex), alterações em DNS ou `style.css`.
