const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  DEFAULT_DECK_ID,
  DEFAULT_FINISHED_TTL_MS,
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_TURN_DURATION_MS,
  buildDeckCatalog,
  cardsResponse,
  createRoomState,
  snapshotRoom,
  isRoomExpired,
  tickRoom,
  applyRoomAction,
  randomInt,
} = require("../room-core.js");

const ROOT = path.resolve(__dirname, "..");
const RAW_INTL = JSON.parse(fs.readFileSync(path.join(ROOT, "30-seconds-cards.json"), "utf8"));
const RAW_INTL_PT = JSON.parse(fs.readFileSync(path.join(ROOT, "deck-intl-pt.json"), "utf8"));
const RAW_MZ = JSON.parse(fs.readFileSync(path.join(ROOT, "deck-mz.json"), "utf8"));
const CATALOG = buildDeckCatalog(RAW_INTL, RAW_MZ, RAW_INTL_PT);

function makeCtx(now = 1_000_000, rng = () => 0) {
  let seq = 0;
  return {
    deckCatalog: CATALOG,
    now,
    rng,
    uuid: () => `id-${++seq}`,
    turnDurationMs: DEFAULT_TURN_DURATION_MS,
  };
}

function roundtrip(room) {
  return JSON.parse(JSON.stringify(room));
}

test("randomInt respects bounds and rejects invalid ranges", () => {
  for (let i = 0; i < 200; i += 1) {
    const v = randomInt(0, 3);
    assert.ok(Number.isInteger(v));
    assert.ok(v >= 0 && v < 3);
  }
  const counts = [0, 0, 0];
  for (let i = 0; i < 300; i += 1) {
    counts[randomInt(0, 3)] += 1;
  }
  assert.ok(counts.every((c) => c > 0));
  assert.throws(() => randomInt(5, 5), RangeError);
  assert.throws(() => randomInt(6, 2), RangeError);
  assert.throws(() => randomInt(0.5, 3), RangeError);
});

test("createRoomState and applyRoomAction survive JSON roundtrip and protect card privacy", () => {
  let ctx = makeCtx(10_000);
  let room = createRoomState({
    code: "TR-1234",
    hostName: "Clesio",
    hostPlays: true,
    deckId: "mz",
    deckCatalog: CATALOG,
    now: ctx.now,
    rng: ctx.rng,
    uuid: () => "host-player-1",
  });
  room = roundtrip(room);

  // Join a second player
  const joined = applyRoomAction(room, "join", { name: "Ana" }, {}, ctx);
  assert.equal(joined.status, 201);
  const anaId = joined.envelope.playerId;
  room = roundtrip(room);

  // Enable practiceMode so 1 per team works
  applyRoomAction(room, "settings", { practiceMode: true }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: room.hostPlayerId, teamId: "leoes" }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: anaId, teamId: "panteras" }, { playerId: anaId }, ctx);
  room = roundtrip(room);

  // Start game -> turnReady (no words exposed to anyone)
  applyRoomAction(room, "start", {}, { hostId: room.hostId }, ctx);
  assert.equal(room.status, "turnReady");
  room = roundtrip(room);

  const hostSnapReady = snapshotRoom(room, { hostId: room.hostId }, new Set([room.hostPlayerId]), { now: ctx.now });
  const anaSnapReady = snapshotRoom(room, { playerId: anaId }, new Set([anaId]), { now: ctx.now });
  assert.equal(hostSnapReady.words, null);
  assert.equal(anaSnapReady.words, null);
  assert.equal(hostSnapReady.players.find((p) => p.name === "Clesio").online, true);
  assert.equal(hostSnapReady.players.find((p) => p.name === "Ana").online, false);

  // Start turn -> playing (words only visible to active player)
  applyRoomAction(room, "turn/start", {}, { hostId: room.hostId }, ctx);
  room = roundtrip(room);
  const hostSnapPlaying = snapshotRoom(room, { hostId: room.hostId }, new Set(), { now: ctx.now });
  const anaSnapPlaying = snapshotRoom(room, { playerId: anaId }, new Set(), { now: ctx.now });
  assert.equal(Array.isArray(hostSnapPlaying.words), true);
  assert.equal(hostSnapPlaying.words.length, 5);
  assert.equal(anaSnapPlaying.words, null);
  assert.equal(anaSnapPlaying.checked, null);

  // Toggle word
  applyRoomAction(room, "toggle-word", { wordIndex: 2 }, { hostId: room.hostId }, ctx);
  room = roundtrip(room);
  assert.equal(room.currentTurn.checked[2], true);

  // End turn, roll handicap, score
  applyRoomAction(room, "turn/end", {}, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "roll-handicap", {}, { hostId: room.hostId }, { ...ctx, rng: () => 0 });
  applyRoomAction(room, "score", {}, { hostId: room.hostId }, ctx);
  room = roundtrip(room);
  assert.equal(room.positions.leoes, 2);
  assert.equal(room.status, "turnReady");
  assert.equal(room.activeTeamId, "panteras");
});

test("tickRoom transitions playing to roundResult when deadline is reached", () => {
  const ctx = makeCtx(50_000);
  const room = createRoomState({
    code: "TR-2222",
    hostName: "Clesio",
    hostPlays: true,
    deckId: "mz",
    deckCatalog: CATALOG,
    now: ctx.now,
    rng: ctx.rng,
    uuid: () => "hp-1",
  });
  const ana = applyRoomAction(room, "join", { name: "Ana" }, {}, ctx).envelope.playerId;
  applyRoomAction(room, "settings", { practiceMode: true }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: room.hostPlayerId, teamId: "leoes" }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: ana, teamId: "panteras" }, { playerId: ana }, ctx);
  applyRoomAction(room, "start", {}, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "turn/start", {}, { hostId: room.hostId }, ctx);

  assert.equal(tickRoom(room, ctx.now + DEFAULT_TURN_DURATION_MS - 1), false);
  assert.equal(room.status, "playing");

  assert.equal(tickRoom(room, ctx.now + DEFAULT_TURN_DURATION_MS), true);
  assert.equal(room.status, "roundResult");
  assert.equal(room.currentTurn.deadline, null);
  assert.equal(room.remainingMs, 0);
  assert.equal(room.lastActivityAt, ctx.now + DEFAULT_TURN_DURATION_MS);
});

test("isRoomExpired respects idle and finished TTLs", () => {
  const now = 1_000_000;
  const room = createRoomState({
    code: "TR-3333",
    hostName: "Host",
    hostPlays: false,
    deckId: "intl",
    deckCatalog: CATALOG,
    now,
    rng: () => 0,
    uuid: () => "host-id",
  });

  assert.equal(isRoomExpired(room, now + DEFAULT_IDLE_TTL_MS - 1), false);
  assert.equal(isRoomExpired(room, now + DEFAULT_IDLE_TTL_MS), true);

  room.status = "finished";
  room.finishedAt = now;
  assert.equal(isRoomExpired(room, now + DEFAULT_FINISHED_TTL_MS - 1), false);
  assert.equal(isRoomExpired(room, now + DEFAULT_FINISHED_TTL_MS), true);
});

test("applyRoomAction returns expected 400, 403, 404, 409 errors", () => {
  const ctx = makeCtx(10_000);
  const room = createRoomState({
    code: "TR-4444",
    hostName: "Clesio",
    hostPlays: true,
    deckId: "mz",
    deckCatalog: CATALOG,
    now: ctx.now,
    rng: ctx.rng,
    uuid: () => "hp-1",
  });
  const ana = applyRoomAction(room, "join", { name: "Ana" }, {}, ctx).envelope.playerId;

  // 400: invalid name / deck
  assert.throws(
    () => applyRoomAction(room, "join", { name: "A" }, {}, ctx),
    (err) => err.status === 400
  );
  assert.throws(
    () => applyRoomAction(room, "settings", { deckId: "xx" }, { hostId: room.hostId }, ctx),
    (err) => err.status === 400
  );

  // 403: non-host settings, non-owner team change
  assert.throws(
    () => applyRoomAction(room, "settings", { practiceMode: true }, { playerId: ana }, ctx),
    (err) => err.status === 403
  );
  assert.throws(
    () => applyRoomAction(room, "team", { playerId: room.hostPlayerId, teamId: "leoes" }, { playerId: ana }, ctx),
    (err) => err.status === 403
  );

  // 404: unknown player / unknown action
  assert.throws(
    () => applyRoomAction(room, "kick", { playerId: "missing" }, { hostId: room.hostId }, ctx),
    (err) => err.status === 404
  );
  assert.throws(
    () => applyRoomAction(room, "nope", {}, { hostId: room.hostId }, ctx),
    (err) => err.status === 404
  );

  // 409: duplicate name, unassigned at start, too few players
  assert.throws(
    () => applyRoomAction(room, "join", { name: "ana" }, {}, ctx),
    (err) => err.status === 409
  );
  assert.throws(
    () => applyRoomAction(room, "start", {}, { hostId: room.hostId }, ctx),
    (err) => err.status === 409
  );

  // Assign teams and start in practice mode
  applyRoomAction(room, "settings", { practiceMode: true }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: room.hostPlayerId, teamId: "leoes" }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: ana, teamId: "panteras" }, { playerId: ana }, ctx);
  applyRoomAction(room, "start", {}, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "turn/start", {}, { hostId: room.hostId }, ctx);

  // 400: invalid wordIndex
  assert.throws(
    () => applyRoomAction(room, "toggle-word", { wordIndex: 5 }, { hostId: room.hostId }, ctx),
    (err) => err.status === 400
  );

  // 403: non-active player toggle-word
  assert.throws(
    () => applyRoomAction(room, "toggle-word", { wordIndex: 0 }, { playerId: ana }, ctx),
    (err) => err.status === 403
  );

  // 409 with roomChanged when deadline already passed
  assert.throws(
    () => applyRoomAction(
      room,
      "toggle-word",
      { wordIndex: 0 },
      { hostId: room.hostId },
      { ...ctx, now: ctx.now + DEFAULT_TURN_DURATION_MS + 10 }
    ),
    (err) => err.status === 409 && err.roomChanged === true
  );
  assert.equal(room.status, "roundResult");

  // 400: invalid handicap
  assert.throws(
    () => applyRoomAction(room, "score", { handicap: 9 }, { hostId: room.hostId }, ctx),
    (err) => err.status === 400
  );
});

test("intl-pt e mix funcionam com equilíbrio 50/50, cardLang e sem repetição", () => {
  assert.equal(DEFAULT_DECK_ID, "intl-pt");
  assert.equal(cardsResponse(CATALOG, "intl-pt").total, 500);
  assert.equal(cardsResponse(CATALOG, "intl").total, 500);
  assert.equal(cardsResponse(CATALOG, "mix").total, 1000);

  const ctx = makeCtx(20_000);
  const room = createRoomState({
    code: "TR-5555",
    hostName: "Clesio",
    hostPlays: true,
    deckId: "mix",
    deckCatalog: CATALOG,
    now: ctx.now,
    rng: ctx.rng,
    uuid: () => "hp-mix",
  });
  const ana = applyRoomAction(room, "join", { name: "Ana" }, {}, ctx).envelope.playerId;
  applyRoomAction(room, "settings", { practiceMode: true }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: room.hostPlayerId, teamId: "leoes" }, { hostId: room.hostId }, ctx);
  applyRoomAction(room, "team", { playerId: ana, teamId: "panteras" }, { playerId: ana }, ctx);
  applyRoomAction(room, "start", {}, { hostId: room.hostId }, ctx);

  const seenIds = new Set();
  let ptCount = 0;
  let enCount = 0;
  for (let i = 0; i < 8; i += 1) {
    const snap = snapshotRoom(room, { hostId: room.hostId }, new Set(), { now: ctx.now });
    assert.ok(snap.cardLang === "pt" || snap.cardLang === "en");
    assert.equal(seenIds.has(room.currentTurn.cardId), false);
    seenIds.add(room.currentTurn.cardId);
    if (snap.cardLang === "pt") ptCount += 1;
    else enCount += 1;
    applyRoomAction(room, "turn/skip", {}, { hostId: room.hostId }, ctx);
  }
  assert.equal(ptCount, 4);
  assert.equal(enCount, 4);
});
