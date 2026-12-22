const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createAppServer } = require("../server");

const ROOT = path.resolve(__dirname, "..");

async function startTestServer() {
  const app = createAppServer({ tickIntervalMs: 60_000, cleanupIntervalMs: 60_000 });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  async function req(method, urlPath, body, headers = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text, headers: res.headers };
  }
  return { app, req };
}

test("regressão: modo Node local serve /dice3d.js (script do dado 3D)", async () => {
  const { app, req } = await startTestServer();
  try {
    const res = await req("GET", "/dice3d.js");
    assert.equal(res.status, 200, "/dice3d.js deve ser servido no modo local (npm start)");
    assert.match(res.headers.get("content-type") || "", /javascript/, "Content-Type deve ser JavaScript");
    assert.ok(res.text.includes("TrintinhaDice"), "conteúdo deve ser o módulo do dado");
  } finally {
    await app.close();
  }
});

test("regressão: roll-handicap devolve o snapshot directo e app.js deve ler res.roundSummary (não res.room)", async () => {
  const { app, req } = await startTestServer();
  try {
    const created = await req("POST", "/api/rooms", { hostName: "Host", hostPlays: true, deckId: "intl-pt" });
    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };
    const p2 = await req("POST", `/api/rooms/${code}/join`, { name: "Beto" });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": created.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p2.data.playerId });
    await req("POST", `/api/rooms/${code}/settings`, { practiceMode: true }, hostHeaders);
    await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/turn/end`, {}, { "X-Player-Id": created.data.playerId });

    const rolled = await req("POST", `/api/rooms/${code}/roll-handicap`, {}, hostHeaders);
    assert.equal(rolled.status, 200);
    // Contrato real do servidor: snapshot directo, sem envelope { room }.
    assert.equal(typeof rolled.data.roundSummary?.handicap, "number");
    assert.equal(rolled.data.roundSummary.handicapRolled, true);
    assert.equal(rolled.data.room, undefined, "roll-handicap não devolve { room: ... }");

    // Regressão de frontend: o handler não pode assumir res.room.
    const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
    const handlerStart = appJs.indexOf('if (action === "roll-handicap")');
    assert.ok(handlerStart > -1, "handler roll-handicap deve existir");
    const handlerBlock = appJs.slice(handlerStart, appJs.indexOf('if (action === "confirm-score")', handlerStart));
    assert.ok(!/currentRoom\s*=\s*res\.room\b/.test(handlerBlock), "app.js não pode atribuir currentRoom = res.room (a resposta é o snapshot directo)");
    assert.ok(/res\??\.room\s*\|\|\s*res\b/.test(handlerBlock), "app.js deve aceitar o snapshot directo: const nextRoom = res?.room || res");
    assert.ok(/nextRoom\??\.roundSummary\b/.test(handlerBlock), "app.js deve ler o handicap de nextRoom.roundSummary");
  } finally {
    await app.close();
  }
});
