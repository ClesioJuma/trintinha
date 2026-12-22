const test = require("node:test");
const assert = require("node:assert/strict");
const { createAppServer } = require("../server");

async function startTestServer(options = {}) {
  const app = createAppServer({
    tickIntervalMs: 60_000,
    cleanupIntervalMs: 60_000,
    ...options,
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function req(method, path, body, headers = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  function openSse(path) {
    const controller = new AbortController();
    const events = [];
    const ready = (async () => {
      const res = await fetch(`${baseUrl}${path}`, { signal: controller.signal });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
          if (dataLine) {
            events.push(JSON.parse(dataLine.slice(6)));
          }
        }
      }
    })().catch(() => {});

    return {
      events,
      close() {
        controller.abort();
      },
      async waitFor(predicate, timeoutMs = 1500) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          const found = events.find(predicate);
          if (found) return found;
          await new Promise((r) => setTimeout(r, 15));
        }
        throw new Error("Timed out waiting for SSE event");
      },
      done: ready,
    };
  }

  return { app, baseUrl, req, openSse };
}

test("1. hostPlays true adiciona anfitrião a players[] e permite alternar host-mode no lobby", async () => {
  const { app, req } = await startTestServer();
  try {
    const created = await req("POST", "/api/rooms", { hostName: "Clésio" });
    assert.equal(created.status, 201);
    assert.equal(created.data.room.hostPlays, true);
    assert.equal(created.data.room.hostName, "Clésio");
    assert.ok(created.data.playerId);
    assert.equal(created.data.room.players.length, 1);
    assert.equal(created.data.room.players[0].isHostPlayer, true);

    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };

    // Anfitrião escolhe equipa
    const teamRes = await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, hostHeaders);
    assert.equal(teamRes.status, 200);
    assert.equal(teamRes.data.myPlayer.teamId, "leoes");

    // Desativar host-mode remove anfitrião
    const offRes = await req("POST", `/api/rooms/${code}/host-mode`, { hostPlays: false }, hostHeaders);
    assert.equal(offRes.status, 200);
    assert.equal(offRes.data.playerId, null);
    assert.equal(offRes.data.room.players.length, 0);

    // Reativar host-mode
    const onRes = await req("POST", `/api/rooms/${code}/host-mode`, { hostPlays: true }, hostHeaders);
    assert.equal(onRes.status, 200);
    assert.ok(onRes.data.playerId);
    assert.equal(onRes.data.room.players.length, 1);

    // Criar com hostPlays: false diretamente
    const spectate = await req("POST", "/api/rooms", { hostName: "TV Sala", hostPlays: false });
    assert.equal(spectate.status, 201);
    assert.equal(spectate.data.playerId, null);
    assert.equal(spectate.data.room.players.length, 0);
  } finally {
    await app.close();
  }
});

test("2. start bloqueia jogadores sem equipa e <2 por equipa (permite 1 com practiceMode)", async () => {
  const { app, req } = await startTestServer();
  try {
    const created = await req("POST", "/api/rooms", { hostName: "Host", hostPlays: false });
    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };

    const p1 = await req("POST", `/api/rooms/${code}/join`, { name: "Ana" });
    const p2 = await req("POST", `/api/rooms/${code}/join`, { name: "Beto" });

    // Sem equipa
    const failUnassigned = await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    assert.equal(failUnassigned.status, 409);

    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": p1.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p2.data.playerId });

    // 1 por equipa sem practiceMode -> bloqueado
    const failMin = await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    assert.equal(failMin.status, 409);

    // Ativar practiceMode -> permite 1 por equipa
    const settingsRes = await req("POST", `/api/rooms/${code}/settings`, { practiceMode: true }, hostHeaders);
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.data.practiceMode, true);

    const startOk = await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    assert.equal(startOk.status, 200);
    assert.equal(startOk.data.status, "turnReady");
  } finally {
    await app.close();
  }
});

test("3. join bloqueia nome duplicado (case-insensitive e espaços)", async () => {
  const { app, req } = await startTestServer();
  try {
    const created = await req("POST", "/api/rooms", { hostName: "Clésio", hostPlays: true });
    const code = created.data.room.code;

    const dupHost = await req("POST", `/api/rooms/${code}/join`, { name: "  clésio  " });
    assert.equal(dupHost.status, 409);

    const ok = await req("POST", `/api/rooms/${code}/join`, { name: "Maria Silva" });
    assert.equal(ok.status, 201);

    const dupPlayer = await req("POST", `/api/rooms/${code}/join`, { name: "maria  silva" });
    assert.equal(dupPlayer.status, 409);
  } finally {
    await app.close();
  }
});

test("4. ciclo completo até vitória e rematch de volta ao lobby", async () => {
  let clock = 100_000;
  const { app, req } = await startTestServer({
    now: () => clock,
    randomInt: (min, max) => (max === 3 ? 0 : min), // dado = 0, deterministic code
    turnDurationMs: 30_000,
  });
  try {
    const created = await req("POST", "/api/rooms", { hostName: "TV", hostPlays: false, deckId: "mz" });
    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };

    const names = ["A1", "A2", "B1", "B2"];
    const players = [];
    for (let i = 0; i < names.length; i += 1) {
      const joined = await req("POST", `/api/rooms/${code}/join`, { name: names[i] });
      const teamId = i < 2 ? "leoes" : "panteras";
      await req("POST", `/api/rooms/${code}/team`, { teamId }, { "X-Player-Id": joined.data.playerId });
      players.push({ id: joined.data.playerId, name: names[i], teamId });
    }

    const startRes = await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    assert.equal(startRes.data.status, "turnReady");

    // Loop de turnos: leoes marca 5 palavras com handicap 0 (1 -> 6 -> 11 -> 16 -> 21 -> 26 -> 31 -> 35)
    let state = startRes.data;
    let safety = 0;
    while (state.status !== "finished" && safety < 20) {
      safety += 1;
      const activeTeam = state.activeTeamId;
      const turnStart = await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);
      assert.equal(turnStart.data.status, "playing");

      const activeId = turnStart.data.activePlayerId;
      const pHeaders = { "X-Player-Id": activeId };

      if (activeTeam === "leoes") {
        for (let w = 0; w < 5; w += 1) {
          const t = await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: w }, pHeaders);
          assert.equal(t.status, 200);
        }
      }

      if (safety === 1) {
        // Testar pause -> resume no primeiro turno
        clock += 5_000;
        const paused = await req("POST", `/api/rooms/${code}/pause`, {}, hostHeaders);
        assert.equal(paused.data.status, "paused");
        assert.equal(paused.data.remainingMs, 25_000);
        clock += 10_000;
        const resumed = await req("POST", `/api/rooms/${code}/resume`, {}, hostHeaders);
        assert.equal(resumed.data.status, "playing");
        assert.equal(resumed.data.remainingMs, 25_000);
      }

      const ended = await req("POST", `/api/rooms/${code}/turn/end`, {}, pHeaders);
      assert.equal(ended.data.status, "roundResult");

      // Score sem handicap lançado/enviado -> 400
      if (safety === 1) {
        const badScore = await req("POST", `/api/rooms/${code}/score`, {}, hostHeaders);
        assert.equal(badScore.status, 400);
      }

      const rolled = await req("POST", `/api/rooms/${code}/roll-handicap`, {}, hostHeaders);
      assert.equal(rolled.status, 200);
      assert.equal(rolled.data.roundSummary.handicap, 0);
      assert.equal(rolled.data.roundSummary.handicapRolled, true);

      const scored = await req("POST", `/api/rooms/${code}/score`, {}, hostHeaders);
      assert.equal(scored.status, 200);
      state = scored.data;
    }

    assert.equal(state.status, "finished");
    assert.equal(state.winner, "leoes");
    assert.equal(state.positions.leoes, 35);

    const rematch = await req("POST", `/api/rooms/${code}/rematch`, {}, hostHeaders);
    assert.equal(rematch.status, 200);
    assert.equal(rematch.data.status, "lobby");
    assert.equal(rematch.data.positions.leoes, 1);
    assert.equal(rematch.data.positions.panteras, 1);
    assert.equal(rematch.data.players.length, 4);
  } finally {
    await app.close();
  }
});

test("5. privacidade estrita: words/checked apenas para activePlayer em playing (incluindo SSE)", async () => {
  const { app, req, openSse } = await startTestServer();
  let hostSse;
  let otherSse;
  let activeSse;
  try {
    const created = await req("POST", "/api/rooms", { hostName: "HostTV", hostPlays: false });
    const code = created.data.room.code;
    const hostId = created.data.hostId;
    const hostHeaders = { "X-Host-Id": hostId };

    await req("POST", `/api/rooms/${code}/settings`, { practiceMode: true }, hostHeaders);
    const p1 = await req("POST", `/api/rooms/${code}/join`, { name: "Leo" });
    const p2 = await req("POST", `/api/rooms/${code}/join`, { name: "Pan" });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": p1.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p2.data.playerId });

    hostSse = openSse(`/api/rooms/${code}/events?hostId=${encodeURIComponent(hostId)}`);
    otherSse = openSse(`/api/rooms/${code}/events?playerId=${encodeURIComponent(p2.data.playerId)}`);
    activeSse = openSse(`/api/rooms/${code}/events?playerId=${encodeURIComponent(p1.data.playerId)}`);

    await hostSse.waitFor((e) => e.status === "lobby");

    // turnReady: ninguém vê palavras
    await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    const activeReady = await activeSse.waitFor((e) => e.status === "turnReady");
    assert.equal(activeReady.words, null);
    assert.equal(activeReady.checked, null);

    // playing: apenas activePlayer vê palavras
    await req("POST", `/api/rooms/${code}/turn/start`, {}, { "X-Player-Id": p1.data.playerId });
    const activePlaying = await activeSse.waitFor((e) => e.status === "playing");
    const hostPlaying = await hostSse.waitFor((e) => e.status === "playing");
    const otherPlaying = await otherSse.waitFor((e) => e.status === "playing");

    assert.equal(activePlaying.words.length, 5);
    assert.equal(activePlaying.checked.length, 5);
    assert.equal(hostPlaying.words, null);
    assert.equal(otherPlaying.words, null);

    // paused: ninguém vê palavras
    await req("POST", `/api/rooms/${code}/pause`, {}, hostHeaders);
    const activePaused = await activeSse.waitFor((e) => e.status === "paused");
    assert.equal(activePaused.words, null);
    assert.equal(activePaused.checked, null);

    // resume -> turn/end -> roundResult: ninguém vê palavras
    await req("POST", `/api/rooms/${code}/resume`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/turn/end`, {}, { "X-Player-Id": p1.data.playerId });
    const activeResult = await activeSse.waitFor((e) => e.status === "roundResult");
    assert.equal(activeResult.words, null);
    assert.equal(activeResult.roundSummary.total, 5);
  } finally {
    hostSse?.close();
    otherSse?.close();
    activeSse?.close();
    await app.close();
  }
});

test("6. toggle-word fora de ordem, desmarcar, turn/skip e kick durante turno ativo", async () => {
  let clock = 50_000;
  const { app, req } = await startTestServer({ now: () => clock, turnDurationMs: 30_000 });
  try {
    const created = await req("POST", "/api/rooms", { hostName: "Host", hostPlays: false });
    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };

    const p1 = await req("POST", `/api/rooms/${code}/join`, { name: "L1" });
    const p2 = await req("POST", `/api/rooms/${code}/join`, { name: "L2" });
    const p3 = await req("POST", `/api/rooms/${code}/join`, { name: "P1" });
    const p4 = await req("POST", `/api/rooms/${code}/join`, { name: "P2" });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": p1.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": p2.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p3.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p4.data.playerId });

    await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);

    // Toggle índice 4, depois 1, depois desmarca 4
    await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: 4 }, { "X-Player-Id": p1.data.playerId });
    const t2 = await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: 1 }, { "X-Player-Id": p1.data.playerId });
    assert.deepEqual(t2.data.checked, [false, true, false, false, true]);
    const t3 = await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: 4 }, { "X-Player-Id": p1.data.playerId });
    assert.deepEqual(t3.data.checked, [false, true, false, false, false]);
    assert.equal(t3.data.correct, 1);

    // Kick active player (p1) durante turno playing -> salta turno para panteras em turnReady
    const kicked = await req("POST", `/api/rooms/${code}/kick`, { playerId: p1.data.playerId }, hostHeaders);
    assert.equal(kicked.status, 200);
    assert.equal(kicked.data.status, "turnReady");
    assert.equal(kicked.data.activeTeamId, "panteras");
    assert.equal(kicked.data.lastTurn.skipped, true);

    // turn/skip manual volta para leoes
    const skipped = await req("POST", `/api/rooms/${code}/turn/skip`, {}, hostHeaders);
    assert.equal(skipped.status, 200);
    assert.equal(skipped.data.status, "turnReady");
    assert.equal(skipped.data.activeTeamId, "leoes");

    // toggle-word tardio após deadline -> 409 e roundResult
    await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);
    clock += 35_000;
    const late = await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: 0 }, { "X-Player-Id": p2.data.playerId });
    assert.equal(late.status, 409);
  } finally {
    await app.close();
  }
});

test("7. baralhos mz (cor por paridade da casa) e intl (500 cartas)", async () => {
  const { app, req } = await startTestServer({ randomInt: (min, max) => (max === 3 ? 0 : min) });
  try {
    const mzCards = await req("GET", "/api/cards?deck=mz");
    assert.equal(mzCards.status, 200);
    assert.equal(mzCards.data.total, 60);
    assert.equal(mzCards.data.blue, 30);
    assert.equal(mzCards.data.yellow, 30);

    const intlCards = await req("GET", "/api/cards?deck=intl");
    assert.equal(intlCards.status, 200);
    assert.equal(intlCards.data.total, 500);

    const intlPtCards = await req("GET", "/api/cards?deck=intl-pt");
    assert.equal(intlPtCards.status, 200);
    assert.equal(intlPtCards.data.total, 500);

    const mixCards = await req("GET", "/api/cards?deck=mix");
    assert.equal(mixCards.status, 200);
    assert.equal(mixCards.data.total, 1000);

    const defaultCards = await req("GET", "/api/cards");
    assert.equal(defaultCards.status, 200);
    assert.equal(defaultCards.data.deckId, "intl-pt");
    assert.equal(defaultCards.data.total, 500);

    // Casa 1 (ímpar) -> blue; após avançar +1 para casa 2 (par) -> yellow
    const created = await req("POST", "/api/rooms", { hostName: "Host", hostPlays: false, deckId: "mz" });
    const code = created.data.room.code;
    const hostHeaders = { "X-Host-Id": created.data.hostId };
    await req("POST", `/api/rooms/${code}/settings`, { practiceMode: true }, hostHeaders);
    const p1 = await req("POST", `/api/rooms/${code}/join`, { name: "J1" });
    const p2 = await req("POST", `/api/rooms/${code}/join`, { name: "J2" });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "leoes" }, { "X-Player-Id": p1.data.playerId });
    await req("POST", `/api/rooms/${code}/team`, { teamId: "panteras" }, { "X-Player-Id": p2.data.playerId });

    const s1 = await req("POST", `/api/rooms/${code}/start`, {}, hostHeaders);
    assert.equal(s1.data.cardColor, "blue"); // leoes na casa 1 (ímpar)

    await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/toggle-word`, { wordIndex: 0 }, { "X-Player-Id": p1.data.playerId });
    await req("POST", `/api/rooms/${code}/turn/end`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/score`, { handicap: 0 }, hostHeaders); // leoes -> casa 2

    // Turno panteras (casa 1 -> blue)
    await req("POST", `/api/rooms/${code}/turn/start`, {}, hostHeaders);
    await req("POST", `/api/rooms/${code}/turn/end`, {}, hostHeaders);
    const next = await req("POST", `/api/rooms/${code}/score`, { handicap: 0 }, hostHeaders);
    assert.equal(next.data.positions.leoes, 2);
    assert.equal(next.data.cardColor, "yellow"); // leoes na casa 2 (par)
  } finally {
    await app.close();
  }
});

test("8. expiração por TTL (finishedTtlMs e idleTtlMs) limpa rooms", async () => {
  let clock = 1_000_000;
  const { app, req } = await startTestServer({
    now: () => clock,
    finishedTtlMs: 5_000,
    idleTtlMs: 10_000,
  });
  try {
    const r1 = await req("POST", "/api/rooms", { hostName: "Idle", hostPlays: false });
    const codeIdle = r1.data.room.code;

    assert.equal(app.rooms.size, 1);

    clock += 10_000;
    app.cleanupRooms();
    assert.equal(app.rooms.has(codeIdle), false);

    // Finished TTL
    const r2 = await req("POST", "/api/rooms", { hostName: "Done", hostPlays: false });
    const roomObj = app.rooms.get(r2.data.room.code);
    roomObj.status = "finished";
    roomObj.finishedAt = clock;
    clock += 4_999;
    app.cleanupRooms();
    assert.equal(app.rooms.has(r2.data.room.code), true);
    clock += 1;
    app.cleanupRooms();
    assert.equal(app.rooms.has(r2.data.room.code), false);
  } finally {
    await app.close();
  }
});

test("9. POST /api/rooms rejeita JSON não-objeto (null, [], texto) com 400", async () => {
  const { app, req } = await startTestServer();
  try {
    for (const invalidBody of [null, [], "texto"]) {
      const res = await req("POST", "/api/rooms", invalidBody);
      assert.equal(res.status, 400, `Esperado 400 para body ${JSON.stringify(invalidBody)}`);
      assert.equal(res.data.error, "Envia um objeto JSON válido.");
    }
  } finally {
    await app.close();
  }
});
