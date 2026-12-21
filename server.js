const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DEFAULT_PORT = Number(process.env.PORT || 4173);

const RAW_INTL_CARDS = JSON.parse(fs.readFileSync(path.join(ROOT, "30-seconds-cards.json"), "utf8"));
const RAW_MZ_DECK = JSON.parse(fs.readFileSync(path.join(ROOT, "deck-mz.json"), "utf8"));

const DECK_CARDS = {
  mz: {
    blue: RAW_MZ_DECK.blue.map((card) => ({ id: card.id, color: "blue", words: card.words })),
    yellow: RAW_MZ_DECK.yellow.map((card) => ({ id: card.id, color: "yellow", words: card.words })),
    all: [
      ...RAW_MZ_DECK.blue.map((card) => ({ id: card.id, color: "blue", words: card.words })),
      ...RAW_MZ_DECK.yellow.map((card) => ({ id: card.id, color: "yellow", words: card.words })),
    ],
  },
  intl: {
    all: RAW_INTL_CARDS.map((card) => ({ id: card.id, color: null, words: card.words })),
  },
};

const DEFAULT_TEAMS = {
  leoes: { name: "Os Leões", color: "coral" },
  panteras: { name: "As Panteras", color: "emerald" },
};

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function httpError(message, status) {
  return Object.assign(new Error(message), { status });
}

function sendJson(res, status, value) {
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 16_384) {
        reject(httpError("O pedido é demasiado grande.", 413));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(httpError("O conteúdo enviado não é JSON válido.", 400));
      }
    });
    req.on("error", reject);
  });
}

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function validName(value) {
  const name = normalizeName(value);
  if (name.length < 2 || name.length > 24) {
    throw httpError("Usa um nome entre 2 e 24 caracteres.", 400);
  }
  return name;
}

function validTeamName(value, fallback) {
  const name = normalizeName(value);
  if (!name) return fallback;
  if (name.length < 2 || name.length > 24) {
    throw httpError("O nome da equipa deve ter entre 2 e 24 caracteres.", 400);
  }
  return name;
}

function validDeckId(value, fallback = "mz") {
  if (value === undefined || value === null || value === "") return fallback;
  if (value !== "mz" && value !== "intl") {
    throw httpError("Baralho inválido. Escolhe PT-MZ ou Internacional.", 400);
  }
  return value;
}

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`);
      }
    }
  }
  return urls;
}

function cardColorForPosition(position) {
  return position % 2 === 1 ? "blue" : "yellow";
}

function createAppServer(options = {}) {
  const now = options.now || (() => Date.now());
  const randomInt = options.randomInt || ((min, max) => crypto.randomInt(min, max));
  const turnDurationMs = options.turnDurationMs ?? 30_000;
  const finishedTtlMs = options.finishedTtlMs ?? 30 * 60_000;
  const idleTtlMs = options.idleTtlMs ?? 2 * 60 * 60_000;
  const cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
  const tickIntervalMs = options.tickIntervalMs ?? 250;

  const rooms = new Map();
  const subscribers = new Map();

  function shuffle(items) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = randomInt(0, i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function initDeckState(deckId) {
    if (deckId === "mz") {
      return {
        blue: shuffle(DECK_CARDS.mz.blue.map((c) => c.id)),
        blueIndex: 0,
        yellow: shuffle(DECK_CARDS.mz.yellow.map((c) => c.id)),
        yellowIndex: 0,
        intl: [],
        intlIndex: 0,
      };
    }
    return {
      blue: [],
      blueIndex: 0,
      yellow: [],
      yellowIndex: 0,
      intl: shuffle(DECK_CARDS.intl.all.map((c) => c.id)),
      intlIndex: 0,
    };
  }

  function drawCard(room, cardColor) {
    if (room.deckId === "mz") {
      const poolKey = cardColor === "yellow" ? "yellow" : "blue";
      const idxKey = `${poolKey}Index`;
      const source = DECK_CARDS.mz[poolKey];
      if (!room.deckState[poolKey].length || room.deckState[idxKey] >= room.deckState[poolKey].length) {
        room.deckState[poolKey] = shuffle(source.map((c) => c.id));
        room.deckState[idxKey] = 0;
      }
      const cardId = room.deckState[poolKey][room.deckState[idxKey]++];
      const found = source.find((c) => c.id === cardId);
      return { id: found.id, color: poolKey, words: found.words };
    }
    const source = DECK_CARDS.intl.all;
    if (!room.deckState.intl.length || room.deckState.intlIndex >= room.deckState.intl.length) {
      room.deckState.intl = shuffle(source.map((c) => c.id));
      room.deckState.intlIndex = 0;
    }
    const cardId = room.deckState.intl[room.deckState.intlIndex++];
    const found = source.find((c) => c.id === cardId);
    return { id: found.id, color: cardColor, words: found.words };
  }

  function getRoom(code) {
    return rooms.get(String(code || "").toUpperCase());
  }

  function cloneTeams() {
    return {
      leoes: { ...DEFAULT_TEAMS.leoes },
      panteras: { ...DEFAULT_TEAMS.panteras },
    };
  }

  function touch(room) {
    room.lastActivityAt = now();
  }

  function nextSpeaker(room, teamId) {
    const players = room.players.filter((player) => player.teamId === teamId);
    if (!players.length) return null;
    const index = room.turnsByTeam[teamId] % players.length;
    room.turnsByTeam[teamId] += 1;
    return players[index];
  }

  function prepareTurn(room, teamId) {
    const speaker = nextSpeaker(room, teamId);
    if (!speaker) {
      throw httpError("Cada equipa precisa de pelo menos um jogador.", 409);
    }
    const cardColor = cardColorForPosition(room.positions[teamId]);
    const card = drawCard(room, cardColor);
    room.activeTeamId = teamId;
    room.remainingMs = turnDurationMs;
    room.currentTurn = {
      teamId,
      playerId: speaker.id,
      playerName: speaker.name,
      cardColor,
      cardId: card.id,
      words: card.words,
      checked: [false, false, false, false, false],
      deadline: null,
      handicap: null,
      handicapRolled: false,
    };
    room.status = "turnReady";
    touch(room);
  }

  function isPlayerOnline(room, player) {
    const watchers = subscribers.get(room.code);
    if (!watchers) return false;
    for (const watcher of watchers) {
      if (watcher.viewer.playerId && watcher.viewer.playerId === player.id) return true;
      if (player.isHostPlayer && watcher.viewer.hostId && watcher.viewer.hostId === room.hostId) return true;
    }
    return false;
  }

  function countChecked(turn) {
    if (!turn || !Array.isArray(turn.checked)) return 0;
    return turn.checked.filter(Boolean).length;
  }

  function snapshot(room, viewer = {}) {
    const turn = room.currentTurn;
    const isHost = Boolean(viewer.hostId && viewer.hostId === room.hostId);
    const effectivePlayerId = viewer.playerId || (isHost && room.hostPlayerId ? room.hostPlayerId : null);
    const myPlayerObj = effectivePlayerId
      ? room.players.find((player) => player.id === effectivePlayerId) || null
      : null;
    const isActivePlayer = Boolean(turn && effectivePlayerId && effectivePlayerId === turn.playerId);

    const remainingMs = room.status === "paused"
      ? room.remainingMs
      : room.status === "turnReady"
        ? turnDurationMs
        : room.status === "playing" && turn?.deadline
          ? Math.max(0, turn.deadline - now())
          : 0;

    const showCard = room.status === "playing" && isActivePlayer && Boolean(turn);
    const correctCount = countChecked(turn);
    const roundSummary = room.status === "roundResult" && turn
      ? {
          correct: correctCount,
          missed: 5 - correctCount,
          total: 5,
          handicap: turn.handicap,
          handicapRolled: turn.handicapRolled,
        }
      : null;

    return {
      code: room.code,
      status: room.status,
      createdAt: room.createdAt,
      serverNow: now(),
      turnDurationMs,
      hostName: room.hostName,
      hostPlays: room.hostPlays,
      hostPlayerId: isHost ? room.hostPlayerId : null,
      deckId: room.deckId,
      practiceMode: room.practiceMode,
      teams: room.teams,
      players: room.players.map((p) => ({
        id: isHost || effectivePlayerId === p.id ? p.id : null,
        name: p.name,
        teamId: p.teamId,
        isHostPlayer: p.isHostPlayer,
        online: isPlayerOnline(room, p),
      })),
      unassignedCount: room.players.filter((p) => !p.teamId).length,
      positions: { ...room.positions },
      roundNumber: room.roundNumber,
      activeTeamId: turn?.teamId || room.activeTeamId,
      activePlayerId: turn && (isHost || effectivePlayerId === turn.playerId) ? turn.playerId : null,
      activePlayerName: turn?.playerName || null,
      cardColor: turn?.cardColor || null,
      remainingMs,
      deadline: turn?.deadline || null,
      correct: correctCount,
      missed: turn ? 5 - correctCount : 0,
      words: showCard ? [...turn.words] : null,
      checked: showCard ? [...turn.checked] : null,
      roundSummary,
      isActivePlayer,
      isHost,
      myPlayer: myPlayerObj
        ? {
            id: myPlayerObj.id,
            name: myPlayerObj.name,
            teamId: myPlayerObj.teamId,
            isHostPlayer: myPlayerObj.isHostPlayer,
            online: isPlayerOnline(room, myPlayerObj),
          }
        : null,
      lastTurn: room.lastTurn,
      winner: room.winner || null,
    };
  }

  function broadcast(room) {
    const watchers = subscribers.get(room.code);
    if (!watchers) return;
    for (const watcher of watchers) {
      try {
        watcher.write(`event: state\ndata: ${JSON.stringify(snapshot(room, watcher.viewer))}\n\n`);
      } catch {
        watcher.cleanup?.();
        watchers.delete(watcher);
      }
    }
    if (!watchers.size) {
      subscribers.delete(room.code);
    }
  }

  function closeRoomStreams(code) {
    const watchers = subscribers.get(code);
    if (!watchers) return;
    for (const watcher of watchers) {
      try {
        watcher.res.end();
      } catch {}
    }
    subscribers.delete(code);
  }

  function extractAuth(req, url, body = {}) {
    return {
      hostId: req.headers["x-host-id"] || body.hostId || url.searchParams.get("hostId") || null,
      playerId: req.headers["x-player-id"] || body.playerId || url.searchParams.get("playerId") || null,
    };
  }

  function requireHost(room, hostId) {
    if (!hostId || hostId !== room.hostId) {
      throw httpError("Esta ação só pode ser feita pelo anfitrião.", 403);
    }
  }

  function requirePlayer(room, playerId) {
    const player = room.players.find((person) => person.id === playerId);
    if (!player) throw httpError("Este jogador já não está na sala.", 404);
    return player;
  }

  function hasDuplicateName(room, name, excludePlayerId = null) {
    const key = normalizeName(name).toLowerCase();
    return room.players.some(
      (player) => player.id !== excludePlayerId && normalizeName(player.name).toLowerCase() === key
    );
  }

  function createRoom({ hostName, hostPlays = true, deckId = "mz" }) {
    let code;
    do {
      code = `TR-${String(randomInt(1000, 10_000))}`;
    } while (rooms.has(code));

    const validDeck = validDeckId(deckId, "mz");
    const hostId = crypto.randomUUID();
    const shouldPlay = hostPlays !== false;
    const players = [];
    let hostPlayerId = null;

    if (shouldPlay) {
      hostPlayerId = crypto.randomUUID();
      players.push({
        id: hostPlayerId,
        name: hostName,
        teamId: null,
        isHostPlayer: true,
      });
    }

    const room = {
      code,
      hostId,
      hostName,
      hostPlays: shouldPlay,
      hostPlayerId,
      deckId: validDeck,
      deckState: initDeckState(validDeck),
      practiceMode: false,
      teams: cloneTeams(),
      status: "lobby",
      createdAt: now(),
      lastActivityAt: now(),
      finishedAt: null,
      players,
      positions: { leoes: 1, panteras: 1 },
      roundNumber: 1,
      activeTeamId: "leoes",
      turnsByTeam: { leoes: 0, panteras: 0 },
      remainingMs: 0,
      currentTurn: null,
      lastTurn: null,
      winner: null,
    };
    rooms.set(code, room);
    return room;
  }

  function skipCurrentTurn(room, reason = "skipped") {
    const skipped = room.currentTurn;
    if (!skipped) return;
    room.lastTurn = {
      teamId: skipped.teamId,
      playerName: skipped.playerName,
      correct: 0,
      missed: 5,
      handicap: 0,
      gained: 0,
      skipped: true,
      reason,
    };
    const nextTeam = skipped.teamId === "leoes" ? "panteras" : "leoes";
    const teamHasPlayers = (teamId) => room.players.some((p) => p.teamId === teamId);

    if (!teamHasPlayers("leoes") && !teamHasPlayers("panteras")) {
      room.status = "lobby";
      room.currentTurn = null;
      room.remainingMs = 0;
      return;
    }

    if (!teamHasPlayers(skipped.teamId)) {
      // Opponent wins cleanly if a team is completely empty after a kick
      room.status = "finished";
      room.winner = nextTeam;
      room.finishedAt = now();
      room.currentTurn = null;
      room.remainingMs = 0;
      return;
    }

    room.roundNumber += 1;
    const chosenTeam = teamHasPlayers(nextTeam) ? nextTeam : skipped.teamId;
    prepareTurn(room, chosenTeam);
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean);

    if (req.method === "GET" && url.pathname === "/api/server-info") {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : DEFAULT_PORT;
      return sendJson(res, 200, { port, urls: getLanUrls(port) });
    }

    if (req.method === "GET" && url.pathname === "/api/cards") {
      const deckId = validDeckId(url.searchParams.get("deck"), "mz");
      if (deckId === "mz") {
        return sendJson(res, 200, {
          deckId: "mz",
          total: DECK_CARDS.mz.all.length,
          blue: DECK_CARDS.mz.blue.length,
          yellow: DECK_CARDS.mz.yellow.length,
          cards: DECK_CARDS.mz.all,
        });
      }
      return sendJson(res, 200, {
        deckId: "intl",
        total: DECK_CARDS.intl.all.length,
        blue: 0,
        yellow: 0,
        cards: DECK_CARDS.intl.all,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/rooms") {
      const body = await readBody(req);
      const room = createRoom({
        hostName: validName(body.hostName),
        hostPlays: body.hostPlays !== false,
        deckId: body.deckId,
      });
      return sendJson(res, 201, {
        room: snapshot(room, { hostId: room.hostId }),
        hostId: room.hostId,
        playerId: room.hostPlayerId,
      });
    }

    if (parts[0] !== "api" || parts[1] !== "rooms" || !parts[2]) {
      return sendJson(res, 404, { error: "Endereço não encontrado." });
    }

    const room = getRoom(decodeURIComponent(parts[2]));
    if (!room) {
      return sendJson(res, 404, { error: "Não encontrámos essa sala. Confirma o código com o anfitrião." });
    }

    if (req.method === "GET" && parts[3] === "events") {
      const viewer = {
        hostId: url.searchParams.get("hostId") || null,
        playerId: url.searchParams.get("playerId") || null,
      };
      res.writeHead(200, {
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      });
      let keepAlive = null;
      const cleanup = () => {
        if (keepAlive) {
          clearInterval(keepAlive);
          keepAlive = null;
        }
      };
      const watcher = { write: (data) => res.write(data), viewer, res, cleanup };
      const watchers = subscribers.get(room.code) || new Set();
      watchers.add(watcher);
      subscribers.set(room.code, watchers);
      broadcast(room);

      keepAlive = setInterval(() => {
        try {
          res.write(": keep-alive\n\n");
        } catch {
          cleanup();
          watchers.delete(watcher);
          if (!watchers.size) subscribers.delete(room.code);
        }
      }, 25_000);
      keepAlive.unref();

      res.on("close", () => {
        cleanup();
        watchers.delete(watcher);
        if (!watchers.size) {
          subscribers.delete(room.code);
        } else {
          broadcast(room);
        }
      });
      return;
    }

    if (req.method === "GET" && parts.length === 3) {
      const auth = extractAuth(req, url);
      return sendJson(res, 200, snapshot(room, auth));
    }

    if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
    const body = await readBody(req);
    const auth = extractAuth(req, url, body);

    if (parts[3] === "join") {
      if (room.status !== "lobby") {
        throw httpError("A partida já começou; pede ao anfitrião uma nova sala.", 409);
      }
      if (room.players.length >= 12) {
        throw httpError("A sala já tem o máximo de 12 jogadores.", 409);
      }
      const name = validName(body.name);
      if (hasDuplicateName(room, name)) {
        throw httpError("Já existe um jogador com esse nome nesta sala.", 409);
      }
      const player = { id: crypto.randomUUID(), name, teamId: null, isHostPlayer: false };
      room.players.push(player);
      touch(room);
      broadcast(room);
      return sendJson(res, 201, { room: snapshot(room, { playerId: player.id }), playerId: player.id });
    }

    if (parts[3] === "team") {
      if (room.status !== "lobby") {
        throw httpError("As equipas já não podem ser alteradas.", 409);
      }
      const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
      const targetPlayerId = body.playerId || (isHost ? room.hostPlayerId : auth.playerId);
      const player = requirePlayer(room, targetPlayerId);
      if (!isHost && auth.playerId !== player.id) {
        throw httpError("Só podes alterar a tua própria equipa.", 403);
      }
      if (body.teamId !== null && !Object.hasOwn(room.teams, body.teamId)) {
        throw httpError("Escolhe uma das duas equipas.", 400);
      }
      player.teamId = body.teamId;
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, isHost ? { hostId: room.hostId } : { playerId: player.id }));
    }

    if (parts[3] === "host-mode") {
      requireHost(room, auth.hostId);
      if (room.status !== "lobby") {
        throw httpError("O modo do anfitrião só pode ser alterado na sala de espera.", 409);
      }
      const nextHostPlays = Boolean(body.hostPlays);
      if (nextHostPlays && !room.hostPlayerId) {
        if (room.players.length >= 12) {
          throw httpError("A sala já tem o máximo de 12 jogadores.", 409);
        }
        let hostPlayerName = room.hostName;
        if (hasDuplicateName(room, hostPlayerName)) {
          throw httpError("Já existe um jogador com o nome do anfitrião na sala.", 409);
        }
        const hostPlayerId = crypto.randomUUID();
        room.players.unshift({
          id: hostPlayerId,
          name: hostPlayerName,
          teamId: null,
          isHostPlayer: true,
        });
        room.hostPlayerId = hostPlayerId;
        room.hostPlays = true;
      } else if (!nextHostPlays && room.hostPlayerId) {
        room.players = room.players.filter((p) => p.id !== room.hostPlayerId);
        room.hostPlayerId = null;
        room.hostPlays = false;
      }
      touch(room);
      broadcast(room);
      return sendJson(res, 200, {
        room: snapshot(room, { hostId: room.hostId }),
        playerId: room.hostPlayerId,
      });
    }

    if (parts[3] === "settings") {
      requireHost(room, auth.hostId);
      if (room.status !== "lobby") {
        throw httpError("As definições só podem ser alteradas na sala de espera.", 409);
      }
      if (body.deckId !== undefined) {
        const nextDeck = validDeckId(body.deckId, room.deckId);
        if (nextDeck !== room.deckId) {
          room.deckId = nextDeck;
          room.deckState = initDeckState(nextDeck);
        }
      }
      if (body.teamNames && typeof body.teamNames === "object") {
        if (body.teamNames.leoes !== undefined) {
          room.teams.leoes.name = validTeamName(body.teamNames.leoes, DEFAULT_TEAMS.leoes.name);
        }
        if (body.teamNames.panteras !== undefined) {
          room.teams.panteras.name = validTeamName(body.teamNames.panteras, DEFAULT_TEAMS.panteras.name);
        }
      }
      if (body.practiceMode !== undefined) {
        room.practiceMode = Boolean(body.practiceMode);
      }
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "kick") {
      requireHost(room, auth.hostId);
      const target = requirePlayer(room, body.playerId);
      if (target.isHostPlayer || target.id === room.hostPlayerId) {
        throw httpError("Usa o controlo 'Também vou jogar' para retirar o anfitrião.", 409);
      }
      const wasActive = Boolean(room.currentTurn && room.currentTurn.playerId === target.id);
      room.players = room.players.filter((p) => p.id !== target.id);
      if (wasActive && ["turnReady", "playing", "paused"].includes(room.status)) {
        skipCurrentTurn(room, "kicked");
      } else if (room.status === "roundResult" && room.currentTurn) {
        const teamHasPlayers = room.players.some((p) => p.teamId === room.currentTurn.teamId);
        if (!teamHasPlayers) {
          skipCurrentTurn(room, "kicked");
        }
      }
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "start") {
      requireHost(room, auth.hostId);
      if (room.status !== "lobby") {
        throw httpError("A sala já saiu da espera.", 409);
      }
      const unassigned = room.players.filter((p) => !p.teamId);
      if (unassigned.length > 0) {
        const names = unassigned.map((p) => p.name).join(", ");
        throw httpError(`Há jogadores sem equipa: ${names}. Atribui ou remove antes de começar.`, 409);
      }
      const minPerTeam = room.practiceMode ? 1 : 2;
      const leoesCount = room.players.filter((p) => p.teamId === "leoes").length;
      const panterasCount = room.players.filter((p) => p.teamId === "panteras").length;
      if (leoesCount < minPerTeam || panterasCount < minPerTeam) {
        throw httpError(
          room.practiceMode
            ? "No modo treino, cada equipa precisa de pelo menos 1 jogador."
            : "Cada equipa precisa de pelo menos 2 jogadores (ou ativa o modo treino).",
          409
        );
      }
      room.positions = { leoes: 1, panteras: 1 };
      room.roundNumber = 1;
      room.turnsByTeam = { leoes: 0, panteras: 0 };
      room.lastTurn = null;
      room.winner = null;
      room.finishedAt = null;
      prepareTurn(room, "leoes");
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "turn" && parts[4] === "start") {
      if (room.status !== "turnReady" || !room.currentTurn) {
        throw httpError("Não há um turno pronto para iniciar.", 409);
      }
      const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
      const isActive = Boolean(
        (auth.playerId && auth.playerId === room.currentTurn.playerId) ||
        (isHost && room.hostPlayerId && room.hostPlayerId === room.currentTurn.playerId)
      );
      if (!isHost && !isActive) {
        throw httpError("Só quem vai descrever ou o anfitrião pode começar o turno.", 403);
      }
      room.currentTurn.deadline = now() + turnDurationMs;
      room.remainingMs = turnDurationMs;
      room.status = "playing";
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, isHost ? { hostId: room.hostId } : { playerId: auth.playerId }));
    }

    if (parts[3] === "toggle-word") {
      const turn = room.currentTurn;
      if (room.status !== "playing" || !turn) {
        throw httpError("Esta ronda já terminou.", 409);
      }
      const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
      const effectivePlayerId = auth.playerId || (isHost && room.hostPlayerId ? room.hostPlayerId : null);
      if (!effectivePlayerId || effectivePlayerId !== turn.playerId) {
        throw httpError("Ainda não é a tua vez de descrever.", 403);
      }
      if (turn.deadline !== null && now() >= turn.deadline) {
        room.status = "roundResult";
        turn.deadline = null;
        room.remainingMs = 0;
        touch(room);
        broadcast(room);
        throw httpError("O tempo da ronda terminou.", 409);
      }
      const wordIndex = Number(body.wordIndex);
      if (!Number.isInteger(wordIndex) || wordIndex < 0 || wordIndex > 4) {
        throw httpError("Índice de palavra inválido (0 a 4).", 400);
      }
      turn.checked[wordIndex] = !turn.checked[wordIndex];
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, isHost ? { hostId: room.hostId } : { playerId: effectivePlayerId }));
    }

    if (parts[3] === "turn" && parts[4] === "end") {
      const turn = room.currentTurn;
      if (room.status !== "playing" || !turn) {
        throw httpError("Não há uma ronda ativa para concluir.", 409);
      }
      const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
      const isActive = Boolean(
        (auth.playerId && auth.playerId === turn.playerId) ||
        (isHost && room.hostPlayerId && room.hostPlayerId === turn.playerId)
      );
      if (!isHost && !isActive) {
        throw httpError("Só quem está a descrever ou o anfitrião pode concluir a ronda.", 403);
      }
      room.status = "roundResult";
      turn.deadline = null;
      room.remainingMs = 0;
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, isHost ? { hostId: room.hostId } : { playerId: auth.playerId }));
    }

    if (parts[3] === "turn" && parts[4] === "skip") {
      requireHost(room, auth.hostId);
      if (!["turnReady", "playing", "paused"].includes(room.status) || !room.currentTurn) {
        throw httpError("Não há um turno ativo para saltar.", 409);
      }
      skipCurrentTurn(room, "skipped");
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "roll-handicap") {
      requireHost(room, auth.hostId);
      if (room.status !== "roundResult" || !room.currentTurn) {
        throw httpError("O dado só pode ser lançado no fim da ronda.", 409);
      }
      const value = randomInt(0, 3);
      room.currentTurn.handicap = value;
      room.currentTurn.handicapRolled = true;
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "score") {
      requireHost(room, auth.hostId);
      if (room.status !== "roundResult" || !room.currentTurn) {
        throw httpError("A ronda ainda não está pronta para pontuar.", 409);
      }
      const completed = room.currentTurn;
      let handicap;
      if (body.handicap !== undefined && body.handicap !== null) {
        handicap = Number(body.handicap);
        if (![0, 1, 2].includes(handicap)) {
          throw httpError("O dado só pode mostrar 0, 1 ou 2.", 400);
        }
      } else if (completed.handicapRolled && completed.handicap !== null) {
        handicap = completed.handicap;
      } else {
        throw httpError("Lança o dado de handicap antes de confirmar.", 400);
      }

      const correct = countChecked(completed);
      const missed = 5 - correct;
      const gained = Math.max(0, correct - handicap);
      room.positions[completed.teamId] = Math.min(35, room.positions[completed.teamId] + gained);
      room.lastTurn = {
        teamId: completed.teamId,
        playerName: completed.playerName,
        correct,
        missed,
        handicap,
        gained,
        skipped: false,
      };
      if (room.positions[completed.teamId] >= 35) {
        room.status = "finished";
        room.winner = completed.teamId;
        room.finishedAt = now();
        room.currentTurn = null;
        room.remainingMs = 0;
      } else {
        room.roundNumber += 1;
        const nextTeam = completed.teamId === "leoes" ? "panteras" : "leoes";
        prepareTurn(room, nextTeam);
      }
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "pause") {
      requireHost(room, auth.hostId);
      if (room.status !== "playing" || !room.currentTurn) {
        throw httpError("Não há uma ronda ativa para pausar.", 409);
      }
      room.remainingMs = Math.max(0, (room.currentTurn.deadline || 0) - now());
      room.currentTurn.deadline = null;
      room.status = "paused";
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "resume") {
      requireHost(room, auth.hostId);
      if (room.status !== "paused" || !room.currentTurn) {
        throw httpError("A partida não está pausada.", 409);
      }
      room.currentTurn.deadline = now() + room.remainingMs;
      room.status = "playing";
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    if (parts[3] === "rematch") {
      requireHost(room, auth.hostId);
      if (room.status !== "finished") {
        throw httpError("A revanche só está disponível após o fim da partida.", 409);
      }
      room.status = "lobby";
      room.positions = { leoes: 1, panteras: 1 };
      room.roundNumber = 1;
      room.activeTeamId = "leoes";
      room.turnsByTeam = { leoes: 0, panteras: 0 };
      room.remainingMs = 0;
      room.currentTurn = null;
      room.lastTurn = null;
      room.winner = null;
      room.finishedAt = null;
      room.deckState = initDeckState(room.deckId);
      touch(room);
      broadcast(room);
      return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
    }

    return sendJson(res, 404, { error: "Ação não encontrada." });
  }

  function serveStatic(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, { error: "Método não permitido." });
    }
    const pathname = decodeURIComponent(url.pathname);
    const allowed = new Set(["/", "/index.html", "/style.css", "/app.js", "/qr.js"]);
    let filename;
    if (allowed.has(pathname)) {
      filename = pathname === "/" ? "index.html" : pathname.slice(1);
    } else if (pathname.startsWith("/assets/") && !pathname.slice(8).includes("..")) {
      filename = pathname.slice(1);
    } else {
      return sendJson(res, 404, { error: "Ficheiro não encontrado." });
    }
    const fullPath = path.resolve(ROOT, filename);
    if (!fullPath.startsWith(`${ROOT}${path.sep}`)) {
      return sendJson(res, 404, { error: "Ficheiro não encontrado." });
    }
    fs.readFile(fullPath, (error, contents) => {
      if (error) return sendJson(res, 404, { error: "Ficheiro não encontrado." });
      const cacheControl = pathname.startsWith("/assets/")
        ? "public, max-age=86400"
        : "no-store";
      res.writeHead(200, {
        "Cache-Control": cacheControl,
        "Content-Length": contents.length,
        "Content-Type": MIME_TYPES[path.extname(fullPath)] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
        "X-Frame-Options": "DENY",
      });
      res.end(req.method === "HEAD" ? undefined : contents);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url);
      }
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, error.status || 500, { error: error.message || "Ocorreu um erro inesperado." });
    }
  });

  function tick() {
    const current = now();
    for (const room of rooms.values()) {
      if (room.status === "playing" && room.currentTurn?.deadline !== null && current >= room.currentTurn.deadline) {
        room.status = "roundResult";
        room.currentTurn.deadline = null;
        room.remainingMs = 0;
        touch(room);
        broadcast(room);
      }
    }
  }

  function cleanupRooms() {
    const current = now();
    for (const [code, room] of rooms.entries()) {
      const expiredFinished = room.status === "finished" && room.finishedAt !== null && (current - room.finishedAt >= finishedTtlMs);
      const expiredIdle = room.status !== "finished" && (current - room.lastActivityAt >= idleTtlMs);
      if (expiredFinished || expiredIdle) {
        closeRoomStreams(code);
        rooms.delete(code);
      }
    }
  }

  const tickTimer = setInterval(tick, tickIntervalMs);
  tickTimer.unref();
  const cleanupTimer = setInterval(cleanupRooms, cleanupIntervalMs);
  cleanupTimer.unref();

  function close() {
    clearInterval(tickTimer);
    clearInterval(cleanupTimer);
    for (const code of [...subscribers.keys()]) {
      closeRoomStreams(code);
    }
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, rooms, tick, cleanupRooms, close };
}

if (require.main === module) {
  const { server } = createAppServer();
  server.listen(DEFAULT_PORT, "0.0.0.0", () => {
    console.log(`TRINTINHA disponível em http://localhost:${DEFAULT_PORT}`);
    const lanUrls = getLanUrls(DEFAULT_PORT);
    if (lanUrls.length) {
      console.log("Na mesma rede Wi-Fi, os jogadores podem abrir:");
      for (const url of lanUrls) console.log(`  ${url}`);
    } else {
      console.log("Nenhuma interface Wi-Fi/LAN ativa detetada (apenas localhost).");
    }
  });
}

module.exports = { createAppServer };
