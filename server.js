const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomInt, randomUUID } = require("node:crypto");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);
const CARDS = JSON.parse(fs.readFileSync(path.join(ROOT, "30-seconds-cards.json"), "utf8"));
const rooms = new Map();
const subscribers = new Map();
const teams = {
  leoes: { name: "Os Leões", color: "coral" },
  panteras: { name: "As Panteras", color: "emerald" },
};

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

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
        reject(Object.assign(new Error("O pedido é demasiado grande."), { status: 413 }));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error("O conteúdo enviado não é JSON válido."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function getRoom(code) {
  return rooms.get(String(code || "").toUpperCase());
}

function drawCard(room) {
  if (room.deckIndex >= room.deck.length) {
    room.deck = shuffle(CARDS.map((card) => card.id));
    room.deckIndex = 0;
  }
  const cardId = room.deck[room.deckIndex++];
  return CARDS.find((card) => card.id === cardId);
}

function shuffle(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function nextSpeaker(room, teamId) {
  const players = room.players.filter((player) => player.teamId === teamId);
  if (!players.length) return null;
  const index = room.turnsByTeam[teamId] % players.length;
  room.turnsByTeam[teamId] += 1;
  return players[index];
}

function beginTurn(room, teamId) {
  const speaker = nextSpeaker(room, teamId);
  if (!speaker) throw Object.assign(new Error("Cada equipa precisa de pelo menos uma pessoa."), { status: 409 });
  const card = drawCard(room);
  room.lastTurn = null;
  room.currentTurn = {
    teamId,
    playerId: speaker.id,
    playerName: speaker.name,
    deadline: Date.now() + 30_000,
    correct: 0,
    passed: 0,
    wordIndex: 0,
    words: card.words,
  };
  room.status = "playing";
}

function snapshot(room, viewer = {}) {
  const turn = room.currentTurn;
  const isActivePlayer = Boolean(turn && viewer.playerId === turn.playerId);
  const isHost = viewer.hostId === room.hostId;
  const remainingMs = room.status === "paused"
    ? room.remainingMs
    : turn?.deadline
      ? Math.max(0, turn.deadline - Date.now())
      : 0;

  return {
    code: room.code,
    status: room.status,
    createdAt: room.createdAt,
    teams,
    players: room.players.map(({ id, name, teamId }) => ({
      id: viewer.playerId === id ? id : null,
      name,
      teamId,
    })),
    positions: room.positions,
    roundNumber: room.roundNumber,
    activeTeamId: turn?.teamId || room.activeTeamId,
    activePlayerId: turn && viewer.playerId === turn.playerId ? turn.playerId : null,
    activePlayerName: turn?.playerName || null,
    remainingMs,
    deadline: turn?.deadline || null,
    correct: turn?.correct ?? 0,
    passed: turn?.passed ?? 0,
    wordIndex: turn?.wordIndex ?? 0,
    words: isActivePlayer && room.status === "playing" ? turn.words : null,
    isActivePlayer,
    isHost,
    myPlayer: viewer.playerId
      ? room.players.find((player) => player.id === viewer.playerId) || null
      : null,
    lastTurn: room.lastTurn,
    winner: room.winner || null,
  };
}

function broadcast(room) {
  for (const watcher of subscribers.get(room.code) || []) {
    watcher.write(`event: state\ndata: ${JSON.stringify(snapshot(room, watcher.viewer))}\n\n`);
  }
}

function requireHost(room, hostId) {
  if (!hostId || hostId !== room.hostId) {
    throw Object.assign(new Error("Esta ação só pode ser feita pelo anfitrião."), { status: 403 });
  }
}

function requirePlayer(room, playerId) {
  const player = room.players.find((person) => person.id === playerId);
  if (!player) throw Object.assign(new Error("Este jogador já não está na sala."), { status: 404 });
  return player;
}

function validName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 24) {
    throw Object.assign(new Error("Usa um nome entre 2 e 24 caracteres."), { status: 400 });
  }
  return name;
}

function createRoom(hostName) {
  let code;
  do {
    code = `TR-${String(randomInt(1000, 10_000))}`;
  } while (rooms.has(code));

  const room = {
    code,
    hostId: randomUUID(),
    hostName,
    status: "lobby",
    createdAt: Date.now(),
    players: [],
    positions: { leoes: 1, panteras: 1 },
    roundNumber: 1,
    activeTeamId: "leoes",
    turnsByTeam: { leoes: 0, panteras: 0 },
    deck: shuffle(CARDS.map((card) => card.id)),
    deckIndex: 0,
    currentTurn: null,
    lastTurn: null,
    winner: null,
  };
  rooms.set(code, room);
  return room;
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean);

  if (req.method === "GET" && url.pathname === "/api/cards") {
    return sendJson(res, 200, CARDS);
  }

  if (req.method === "POST" && url.pathname === "/api/rooms") {
    const body = await readBody(req);
    const room = createRoom(validName(body.hostName));
    return sendJson(res, 201, {
      room: snapshot(room, { hostId: room.hostId }),
      hostId: room.hostId,
    });
  }

  if (parts[0] !== "api" || parts[1] !== "rooms" || !parts[2]) {
    return sendJson(res, 404, { error: "Endereço não encontrado." });
  }

  const room = getRoom(decodeURIComponent(parts[2]));
  if (!room) return sendJson(res, 404, { error: "Não encontrámos essa sala. Confirma o código com o anfitrião." });

  if (req.method === "GET" && parts[3] === "events") {
    const viewer = {
      hostId: url.searchParams.get("hostId"),
      playerId: url.searchParams.get("playerId"),
    };
    res.writeHead(200, {
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: state\ndata: ${JSON.stringify(snapshot(room, viewer))}\n\n`);
    const watchers = subscribers.get(room.code) || new Set();
    watchers.add({ write: (data) => res.write(data), viewer, res });
    subscribers.set(room.code, watchers);
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    res.on("close", () => {
      clearInterval(keepAlive);
      watchers.forEach((watcher) => {
        if (watcher.res === res) watchers.delete(watcher);
      });
      if (!watchers.size) subscribers.delete(room.code);
    });
    return;
  }

  if (req.method === "GET" && parts.length === 3) {
    return sendJson(res, 200, snapshot(room, {
      hostId: url.searchParams.get("hostId"),
      playerId: url.searchParams.get("playerId"),
    }));
  }

  if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
  const body = await readBody(req);

  if (parts[3] === "join") {
    if (room.status !== "lobby") throw Object.assign(new Error("A partida já começou; pede ao anfitrião uma nova sala."), { status: 409 });
    if (room.players.length >= 12) throw Object.assign(new Error("A sala já tem o máximo de 12 jogadores."), { status: 409 });
    const player = { id: randomUUID(), name: validName(body.name), teamId: null };
    room.players.push(player);
    broadcast(room);
    return sendJson(res, 201, { room: snapshot(room, { playerId: player.id }), playerId: player.id });
  }

  if (parts[3] === "team") {
    if (room.status !== "lobby") throw Object.assign(new Error("As equipas já não podem ser alteradas."), { status: 409 });
    const player = requirePlayer(room, body.playerId);
    if (body.teamId !== null && !Object.hasOwn(teams, body.teamId)) {
      throw Object.assign(new Error("Escolhe uma das duas equipas."), { status: 400 });
    }
    player.teamId = body.teamId;
    broadcast(room);
    return sendJson(res, 200, snapshot(room, { playerId: player.id }));
  }

  if (parts[3] === "start") {
    requireHost(room, body.hostId);
    if (room.status !== "lobby") throw Object.assign(new Error("A sala já saiu da espera."), { status: 409 });
    const counts = Object.fromEntries(Object.keys(teams).map((id) => [id, room.players.filter((p) => p.teamId === id).length]));
    if (!room.players.length || Object.values(counts).some((count) => count === 0)) {
      throw Object.assign(new Error("É preciso ter pelo menos uma pessoa em cada equipa."), { status: 409 });
    }
    beginTurn(room, "leoes");
    broadcast(room);
    return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
  }

  if (parts[3] === "action") {
    const player = requirePlayer(room, body.playerId);
    const turn = room.currentTurn;
    if (room.status !== "playing" || !turn) throw Object.assign(new Error("Esta ronda já terminou."), { status: 409 });
    if (player.id !== turn.playerId) throw Object.assign(new Error("Ainda não é a tua vez de descrever."), { status: 403 });
    if (Date.now() >= turn.deadline) {
      room.status = "roundResult";
      broadcast(room);
      throw Object.assign(new Error("O tempo da ronda terminou."), { status: 409 });
    }
    if (body.action === "correct") turn.correct += 1;
    else if (body.action === "pass") turn.passed += 1;
    else throw Object.assign(new Error("A ação da carta não é válida."), { status: 400 });
    turn.wordIndex += 1;
    if (turn.wordIndex >= turn.words.length) {
      const card = drawCard(room);
      turn.words = card.words;
      turn.wordIndex = 0;
    }
    broadcast(room);
    return sendJson(res, 200, snapshot(room, { playerId: player.id }));
  }

  if (parts[3] === "score") {
    requireHost(room, body.hostId);
    if (room.status !== "roundResult" || !room.currentTurn) throw Object.assign(new Error("A ronda ainda não está pronta para pontuar."), { status: 409 });
    const handicap = Number(body.handicap);
    if (![0, 1, 2].includes(handicap)) throw Object.assign(new Error("O dado só pode mostrar 0, 1 ou 2."), { status: 400 });

    const completed = room.currentTurn;
    const gained = Math.max(0, completed.correct - handicap);
    room.positions[completed.teamId] = Math.min(35, room.positions[completed.teamId] + gained);
    room.lastTurn = {
      teamId: completed.teamId,
      playerName: completed.playerName,
      correct: completed.correct,
      passed: completed.passed,
      handicap,
      gained,
    };
    if (room.positions[completed.teamId] >= 35) {
      room.status = "finished";
      room.winner = completed.teamId;
      room.currentTurn = null;
    } else {
      room.roundNumber += 1;
      const nextTeam = completed.teamId === "leoes" ? "panteras" : "leoes";
      room.activeTeamId = nextTeam;
      beginTurn(room, nextTeam);
    }
    broadcast(room);
    return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
  }

  if (parts[3] === "pause") {
    requireHost(room, body.hostId);
    if (room.status !== "playing" || !room.currentTurn) throw Object.assign(new Error("Não há uma ronda ativa para pausar."), { status: 409 });
    room.remainingMs = Math.max(0, room.currentTurn.deadline - Date.now());
    room.currentTurn.deadline = null;
    room.status = "paused";
    broadcast(room);
    return sendJson(res, 200, snapshot(room, { hostId: room.hostId }));
  }

  if (parts[3] === "resume") {
    requireHost(room, body.hostId);
    if (room.status !== "paused" || !room.currentTurn) throw Object.assign(new Error("A partida não está pausada."), { status: 409 });
    room.currentTurn.deadline = Date.now() + room.remainingMs;
    room.status = "playing";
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
  const allowed = new Set(["/", "/index.html", "/style.css", "/app.js"]);
  let filename;
  if (allowed.has(pathname)) {
    filename = pathname === "/" ? "index.html" : pathname.slice(1);
  } else if (pathname.startsWith("/assets/") && !pathname.slice(8).includes("..")) {
    filename = pathname.slice(1);
  } else {
    return sendJson(res, 404, { error: "Ficheiro não encontrado." });
  }
  const fullPath = path.resolve(ROOT, filename);
  if (!fullPath.startsWith(`${ROOT}${path.sep}`)) return sendJson(res, 404, { error: "Ficheiro não encontrado." });
  fs.readFile(fullPath, (error, contents) => {
    if (error) return sendJson(res, 404, { error: "Ficheiro não encontrado." });
    res.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Length": contents.length,
      "Content-Type": mimeTypes[path.extname(fullPath)] || "application/octet-stream",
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

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.status === "playing" && room.currentTurn?.deadline && Date.now() >= room.currentTurn.deadline) {
      room.status = "roundResult";
      room.currentTurn.deadline = null;
      broadcast(room);
    }
  }
}, 250).unref();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`TRINTINHA disponível em http://localhost:${PORT}`);
  console.log("Na mesma rede Wi-Fi, os jogadores podem abrir o endereço IP deste computador.");
});
