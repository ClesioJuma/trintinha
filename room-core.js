const DEFAULT_TEAMS = {
  leoes: { name: "Os Leões", color: "coral" },
  panteras: { name: "As Panteras", color: "emerald" },
};

const DEFAULT_TURN_DURATION_MS = 30_000;
const DEFAULT_FINISHED_TTL_MS = 30 * 60_000;
const DEFAULT_IDLE_TTL_MS = 2 * 60 * 60_000;
const MAX_BODY_BYTES = 16_384;
const MAX_PLAYERS = 12;

function httpError(message, status) {
  return Object.assign(new Error(message), { status });
}

function randomInt(min, max) {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max <= min) {
    throw new RangeError("Intervalo inválido para randomInt.");
  }
  const range = max - min;
  const maxUint32 = 0x1_0000_0000;
  const limit = maxUint32 - (maxUint32 % range);
  const buf = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(buf);
    const value = buf[0];
    if (value < limit) {
      return min + (value % range);
    }
  }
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

const DEFAULT_DECK_ID = "intl-pt";
const DECK_IDS = ["intl-pt", "intl", "mix", "mz"];

function validDeckId(value, fallback = DEFAULT_DECK_ID) {
  if (value === undefined || value === null || value === "") return fallback;
  if (!DECK_IDS.includes(value)) {
    throw httpError("Baralho inválido. Escolhe Internacional (PT), Internacional (EN) ou Mix (PT + EN).", 400);
  }
  return value;
}

function cardColorForPosition(position) {
  return position % 2 === 1 ? "blue" : "yellow";
}

function buildDeckCatalog(rawIntlCards, rawMzDeck, rawIntlPtCards = []) {
  const blue = rawMzDeck.blue.map((card) => ({ id: card.id, color: "blue", lang: "pt", words: card.words }));
  const yellow = rawMzDeck.yellow.map((card) => ({ id: card.id, color: "yellow", lang: "pt", words: card.words }));
  const intl = rawIntlCards.map((card) => ({ id: `en-${card.id}`, rawId: card.id, color: null, lang: "en", words: card.words }));
  const intlPt = rawIntlPtCards.map((card) => ({ id: `pt-${card.id}`, rawId: card.id, color: null, lang: "pt", words: card.words }));
  return {
    mz: {
      blue,
      yellow,
      all: [...blue, ...yellow],
    },
    intl: {
      all: intl,
    },
    intlPt: {
      all: intlPt,
    },
  };
}

function cardsResponse(deckCatalog, deckId) {
  const valid = validDeckId(deckId, DEFAULT_DECK_ID);
  if (valid === "mz") {
    return {
      deckId: "mz",
      total: deckCatalog.mz.all.length,
      blue: deckCatalog.mz.blue.length,
      yellow: deckCatalog.mz.yellow.length,
      cards: deckCatalog.mz.all,
    };
  }
  if (valid === "intl-pt") {
    return {
      deckId: "intl-pt",
      total: deckCatalog.intlPt.all.length,
      blue: 0,
      yellow: 0,
      cards: deckCatalog.intlPt.all,
    };
  }
  if (valid === "mix") {
    const combined = [];
    const maxLen = Math.max(deckCatalog.intlPt.all.length, deckCatalog.intl.all.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < deckCatalog.intlPt.all.length) combined.push(deckCatalog.intlPt.all[i]);
      if (i < deckCatalog.intl.all.length) combined.push(deckCatalog.intl.all[i]);
    }
    return {
      deckId: "mix",
      total: combined.length,
      blue: 0,
      yellow: 0,
      cards: combined,
    };
  }
  return {
    deckId: "intl",
    total: deckCatalog.intl.all.length,
    blue: 0,
    yellow: 0,
    cards: deckCatalog.intl.all,
  };
}

function shuffle(items, rng = randomInt) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = rng(0, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function buildMixQueue(rng = randomInt) {
  return shuffle(["intl-pt", "intl-pt", "intl", "intl"], rng);
}

function initDeckState(deckId, deckCatalog, rng = randomInt) {
  if (deckId === "mz") {
    return {
      blue: shuffle(deckCatalog.mz.blue.map((c) => c.id), rng),
      blueIndex: 0,
      yellow: shuffle(deckCatalog.mz.yellow.map((c) => c.id), rng),
      yellowIndex: 0,
      intl: [],
      intlIndex: 0,
      intlPt: [],
      intlPtIndex: 0,
      mixQueue: [],
      mixIndex: 0,
    };
  }
  if (deckId === "intl-pt") {
    return {
      blue: [],
      blueIndex: 0,
      yellow: [],
      yellowIndex: 0,
      intl: [],
      intlIndex: 0,
      intlPt: shuffle(deckCatalog.intlPt.all.map((c) => c.id), rng),
      intlPtIndex: 0,
      mixQueue: [],
      mixIndex: 0,
    };
  }
  if (deckId === "mix") {
    return {
      blue: [],
      blueIndex: 0,
      yellow: [],
      yellowIndex: 0,
      intl: shuffle(deckCatalog.intl.all.map((c) => c.id), rng),
      intlIndex: 0,
      intlPt: shuffle(deckCatalog.intlPt.all.map((c) => c.id), rng),
      intlPtIndex: 0,
      mixQueue: buildMixQueue(rng),
      mixIndex: 0,
    };
  }
  return {
    blue: [],
    blueIndex: 0,
    yellow: [],
    yellowIndex: 0,
    intl: shuffle(deckCatalog.intl.all.map((c) => c.id), rng),
    intlIndex: 0,
    intlPt: [],
    intlPtIndex: 0,
    mixQueue: [],
    mixIndex: 0,
  };
}

function drawFromLinearPool(deckState, poolKey, source, cardColor, lang, rng) {
  const idxKey = `${poolKey}Index`;
  if (!Array.isArray(deckState[poolKey]) || !deckState[poolKey].length || deckState[idxKey] >= deckState[poolKey].length) {
    deckState[poolKey] = shuffle(source.map((c) => c.id), rng);
    deckState[idxKey] = 0;
  }
  const cardId = deckState[poolKey][deckState[idxKey]++];
  const found = source.find((c) => c.id === cardId);
  return { id: found.id, color: cardColor, lang, words: found.words };
}

function drawCard(room, cardColor, deckCatalog, rng = randomInt) {
  if (room.deckId === "mz") {
    const poolKey = cardColor === "yellow" ? "yellow" : "blue";
    return drawFromLinearPool(room.deckState, poolKey, deckCatalog.mz[poolKey], poolKey, "pt", rng);
  }
  if (room.deckId === "intl-pt") {
    return drawFromLinearPool(room.deckState, "intlPt", deckCatalog.intlPt.all, cardColor, "pt", rng);
  }
  if (room.deckId === "mix") {
    if (!Array.isArray(room.deckState.mixQueue) || !room.deckState.mixQueue.length || room.deckState.mixIndex >= room.deckState.mixQueue.length) {
      room.deckState.mixQueue = buildMixQueue(rng);
      room.deckState.mixIndex = 0;
    }
    const chosen = room.deckState.mixQueue[room.deckState.mixIndex++];
    if (chosen === "intl-pt" && deckCatalog.intlPt.all.length) {
      return drawFromLinearPool(room.deckState, "intlPt", deckCatalog.intlPt.all, cardColor, "pt", rng);
    }
    return drawFromLinearPool(room.deckState, "intl", deckCatalog.intl.all, cardColor, "en", rng);
  }
  return drawFromLinearPool(room.deckState, "intl", deckCatalog.intl.all, cardColor, "en", rng);
}

function cloneTeams() {
  return {
    leoes: { ...DEFAULT_TEAMS.leoes },
    panteras: { ...DEFAULT_TEAMS.panteras },
  };
}

function countChecked(turn) {
  if (!turn || !Array.isArray(turn.checked)) return 0;
  return turn.checked.filter(Boolean).length;
}

function generateRoomCode(rng = randomInt) {
  return `TR-${String(rng(1000, 10_000))}`;
}

function createRoomState({
  code,
  hostName,
  hostPlays = true,
  deckId = DEFAULT_DECK_ID,
  deckCatalog,
  now = Date.now(),
  rng = randomInt,
  uuid = () => globalThis.crypto.randomUUID(),
}) {
  const validDeck = validDeckId(deckId, DEFAULT_DECK_ID);
  const normalizedHostName = validName(hostName);
  const hostId = uuid();
  const shouldPlay = hostPlays !== false;
  const players = [];
  let hostPlayerId = null;

  if (shouldPlay) {
    hostPlayerId = uuid();
    players.push({
      id: hostPlayerId,
      name: normalizedHostName,
      teamId: null,
      isHostPlayer: true,
    });
  }

  return {
    code,
    hostId,
    hostName: normalizedHostName,
    hostPlays: shouldPlay,
    hostPlayerId,
    deckId: validDeck,
    deckState: initDeckState(validDeck, deckCatalog, rng),
    practiceMode: false,
    teams: cloneTeams(),
    status: "lobby",
    createdAt: now,
    lastActivityAt: now,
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
}

function isRoomExpired(room, currentNow, options = {}) {
  const finishedTtlMs = options.finishedTtlMs ?? DEFAULT_FINISHED_TTL_MS;
  const idleTtlMs = options.idleTtlMs ?? DEFAULT_IDLE_TTL_MS;
  const expiredFinished =
    room.status === "finished" &&
    room.finishedAt !== null &&
    currentNow - room.finishedAt >= finishedTtlMs;
  const expiredIdle =
    room.status !== "finished" &&
    currentNow - room.lastActivityAt >= idleTtlMs;
  return expiredFinished || expiredIdle;
}

function tickRoom(room, currentNow) {
  if (
    room.status === "playing" &&
    room.currentTurn &&
    room.currentTurn.deadline !== null &&
    currentNow >= room.currentTurn.deadline
  ) {
    room.status = "roundResult";
    room.currentTurn.deadline = null;
    room.remainingMs = 0;
    room.lastActivityAt = currentNow;
    return true;
  }
  return false;
}

function snapshotRoom(room, viewer = {}, onlineSet = new Set(), options = {}) {
  const currentNow = options.now ?? Date.now();
  const turnDurationMs = options.turnDurationMs ?? DEFAULT_TURN_DURATION_MS;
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
        ? Math.max(0, turn.deadline - currentNow)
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
    serverNow: currentNow,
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
      online: onlineSet.has(p.id),
    })),
    unassignedCount: room.players.filter((p) => !p.teamId).length,
    positions: { ...room.positions },
    roundNumber: room.roundNumber,
    activeTeamId: turn?.teamId || room.activeTeamId,
    activePlayerId: turn && (isHost || effectivePlayerId === turn.playerId) ? turn.playerId : null,
    activePlayerName: turn?.playerName || null,
    cardColor: turn?.cardColor || null,
    cardLang: turn?.cardLang || null,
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
          online: onlineSet.has(myPlayerObj.id),
        }
      : null,
    lastTurn: room.lastTurn,
    winner: room.winner || null,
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

function nextSpeaker(room, teamId) {
  const players = room.players.filter((player) => player.teamId === teamId);
  if (!players.length) return null;
  const index = room.turnsByTeam[teamId] % players.length;
  room.turnsByTeam[teamId] += 1;
  return players[index];
}

function prepareTurn(room, teamId, context) {
  const speaker = nextSpeaker(room, teamId);
  if (!speaker) {
    throw httpError("Cada equipa precisa de pelo menos um jogador.", 409);
  }
  const cardColor = cardColorForPosition(room.positions[teamId]);
  const card = drawCard(room, cardColor, context.deckCatalog, context.rng);
  room.activeTeamId = teamId;
  room.remainingMs = context.turnDurationMs;
  room.currentTurn = {
    teamId,
    playerId: speaker.id,
    playerName: speaker.name,
    cardColor,
    cardLang: card.lang || null,
    cardId: card.id,
    words: card.words,
    checked: [false, false, false, false, false],
    deadline: null,
    handicap: null,
    handicapRolled: false,
  };
  room.status = "turnReady";
  room.lastActivityAt = context.now;
}

function skipCurrentTurn(room, reason, context) {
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
    room.status = "finished";
    room.winner = nextTeam;
    room.finishedAt = context.now;
    room.currentTurn = null;
    room.remainingMs = 0;
    return;
  }

  room.roundNumber += 1;
  const chosenTeam = teamHasPlayers(nextTeam) ? nextTeam : skipped.teamId;
  prepareTurn(room, chosenTeam, context);
}

function applyRoomAction(room, action, payload = {}, auth = {}, context = {}) {
  const ctx = {
    deckCatalog: context.deckCatalog,
    now: context.now ?? Date.now(),
    rng: context.randomInt ?? context.rng ?? randomInt,
    uuid: context.uuid ?? (() => globalThis.crypto.randomUUID()),
    turnDurationMs: context.turnDurationMs ?? DEFAULT_TURN_DURATION_MS,
  };
  const touch = () => {
    room.lastActivityAt = ctx.now;
  };

  if (action === "join") {
    if (room.status !== "lobby") {
      throw httpError("A partida já começou; pede ao anfitrião uma nova sala.", 409);
    }
    if (room.players.length >= MAX_PLAYERS) {
      throw httpError("A sala já tem o máximo de 12 jogadores.", 409);
    }
    const name = validName(payload.name);
    if (hasDuplicateName(room, name)) {
      throw httpError("Já existe um jogador com esse nome nesta sala.", 409);
    }
    const player = { id: ctx.uuid(), name, teamId: null, isHostPlayer: false };
    room.players.push(player);
    touch();
    return { status: 201, viewer: { playerId: player.id }, envelope: { playerId: player.id } };
  }

  if (action === "team") {
    if (room.status !== "lobby") {
      throw httpError("As equipas já não podem ser alteradas.", 409);
    }
    const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
    const targetPlayerId = payload.playerId || (isHost ? room.hostPlayerId : auth.playerId);
    const player = requirePlayer(room, targetPlayerId);
    if (!isHost && auth.playerId !== player.id) {
      throw httpError("Só podes alterar a tua própria equipa.", 403);
    }
    if (payload.teamId !== null && !Object.hasOwn(room.teams, payload.teamId)) {
      throw httpError("Escolhe uma das duas equipas.", 400);
    }
    player.teamId = payload.teamId;
    touch();
    return { status: 200, viewer: isHost ? { hostId: room.hostId } : { playerId: player.id } };
  }

  if (action === "host-mode") {
    requireHost(room, auth.hostId);
    if (room.status !== "lobby") {
      throw httpError("O modo do anfitrião só pode ser alterado na sala de espera.", 409);
    }
    const nextHostPlays = Boolean(payload.hostPlays);
    if (nextHostPlays && !room.hostPlayerId) {
      if (room.players.length >= MAX_PLAYERS) {
        throw httpError("A sala já tem o máximo de 12 jogadores.", 409);
      }
      if (hasDuplicateName(room, room.hostName)) {
        throw httpError("Já existe um jogador com o nome do anfitrião na sala.", 409);
      }
      const hostPlayerId = ctx.uuid();
      room.players.unshift({
        id: hostPlayerId,
        name: room.hostName,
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
    touch();
    return { status: 200, viewer: { hostId: room.hostId }, envelope: { playerId: room.hostPlayerId } };
  }

  if (action === "settings") {
    requireHost(room, auth.hostId);
    if (room.status !== "lobby") {
      throw httpError("As definições só podem ser alteradas na sala de espera.", 409);
    }
    if (payload.deckId !== undefined) {
      const nextDeck = validDeckId(payload.deckId, room.deckId);
      if (nextDeck !== room.deckId) {
        room.deckId = nextDeck;
        room.deckState = initDeckState(nextDeck, ctx.deckCatalog, ctx.rng);
      }
    }
    if (payload.teamNames && typeof payload.teamNames === "object") {
      if (payload.teamNames.leoes !== undefined) {
        room.teams.leoes.name = validTeamName(payload.teamNames.leoes, DEFAULT_TEAMS.leoes.name);
      }
      if (payload.teamNames.panteras !== undefined) {
        room.teams.panteras.name = validTeamName(payload.teamNames.panteras, DEFAULT_TEAMS.panteras.name);
      }
    }
    if (payload.practiceMode !== undefined) {
      room.practiceMode = Boolean(payload.practiceMode);
    }
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "kick") {
    requireHost(room, auth.hostId);
    const target = requirePlayer(room, payload.playerId);
    if (target.isHostPlayer || target.id === room.hostPlayerId) {
      throw httpError("Usa o controlo 'Também vou jogar' para retirar o anfitrião.", 409);
    }
    const wasActive = Boolean(room.currentTurn && room.currentTurn.playerId === target.id);
    room.players = room.players.filter((p) => p.id !== target.id);
    if (wasActive && ["turnReady", "playing", "paused"].includes(room.status)) {
      skipCurrentTurn(room, "kicked", ctx);
    } else if (room.status === "roundResult" && room.currentTurn) {
      const teamHasPlayers = room.players.some((p) => p.teamId === room.currentTurn.teamId);
      if (!teamHasPlayers) {
        skipCurrentTurn(room, "kicked", ctx);
      }
    }
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "start") {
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
    prepareTurn(room, "leoes", ctx);
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "turn/start") {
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
    room.currentTurn.deadline = ctx.now + ctx.turnDurationMs;
    room.remainingMs = ctx.turnDurationMs;
    room.status = "playing";
    touch();
    return { status: 200, viewer: isHost ? { hostId: room.hostId } : { playerId: auth.playerId } };
  }

  if (action === "toggle-word") {
    const turn = room.currentTurn;
    if (room.status !== "playing" || !turn) {
      throw httpError("Esta ronda já terminou.", 409);
    }
    const isHost = Boolean(auth.hostId && auth.hostId === room.hostId);
    const effectivePlayerId = auth.playerId || (isHost && room.hostPlayerId ? room.hostPlayerId : null);
    if (!effectivePlayerId || effectivePlayerId !== turn.playerId) {
      throw httpError("Ainda não é a tua vez de descrever.", 403);
    }
    if (turn.deadline !== null && ctx.now >= turn.deadline) {
      room.status = "roundResult";
      turn.deadline = null;
      room.remainingMs = 0;
      touch();
      const err = httpError("O tempo da ronda terminou.", 409);
      err.roomChanged = true;
      throw err;
    }
    const wordIndex = Number(payload.wordIndex);
    if (!Number.isInteger(wordIndex) || wordIndex < 0 || wordIndex > 4) {
      throw httpError("Índice de palavra inválido (0 a 4).", 400);
    }
    turn.checked[wordIndex] = !turn.checked[wordIndex];
    touch();
    return { status: 200, viewer: isHost ? { hostId: room.hostId } : { playerId: effectivePlayerId } };
  }

  if (action === "turn/end") {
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
    touch();
    return { status: 200, viewer: isHost ? { hostId: room.hostId } : { playerId: auth.playerId } };
  }

  if (action === "turn/skip") {
    requireHost(room, auth.hostId);
    if (!["turnReady", "playing", "paused"].includes(room.status) || !room.currentTurn) {
      throw httpError("Não há um turno ativo para saltar.", 409);
    }
    skipCurrentTurn(room, "skipped", ctx);
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "roll-handicap") {
    requireHost(room, auth.hostId);
    if (room.status !== "roundResult" || !room.currentTurn) {
      throw httpError("O dado só pode ser lançado no fim da ronda.", 409);
    }
    const value = ctx.rng(0, 3);
    room.currentTurn.handicap = value;
    room.currentTurn.handicapRolled = true;
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "score") {
    requireHost(room, auth.hostId);
    if (room.status !== "roundResult" || !room.currentTurn) {
      throw httpError("A ronda ainda não está pronta para pontuar.", 409);
    }
    const completed = room.currentTurn;
    let handicap;
    if (payload.handicap !== undefined && payload.handicap !== null) {
      handicap = Number(payload.handicap);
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
      room.finishedAt = ctx.now;
      room.currentTurn = null;
      room.remainingMs = 0;
    } else {
      room.roundNumber += 1;
      const nextTeam = completed.teamId === "leoes" ? "panteras" : "leoes";
      prepareTurn(room, nextTeam, ctx);
    }
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "pause") {
    requireHost(room, auth.hostId);
    if (room.status !== "playing" || !room.currentTurn) {
      throw httpError("Não há uma ronda ativa para pausar.", 409);
    }
    room.remainingMs = Math.max(0, (room.currentTurn.deadline || 0) - ctx.now);
    room.currentTurn.deadline = null;
    room.status = "paused";
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "resume") {
    requireHost(room, auth.hostId);
    if (room.status !== "paused" || !room.currentTurn) {
      throw httpError("A partida não está pausada.", 409);
    }
    room.currentTurn.deadline = ctx.now + room.remainingMs;
    room.status = "playing";
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  if (action === "rematch") {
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
    room.deckState = initDeckState(room.deckId, ctx.deckCatalog, ctx.rng);
    touch();
    return { status: 200, viewer: { hostId: room.hostId } };
  }

  throw httpError("Ação não encontrada.", 404);
}

module.exports = {
  DEFAULT_TEAMS,
  DEFAULT_DECK_ID,
  DECK_IDS,
  DEFAULT_TURN_DURATION_MS,
  DEFAULT_FINISHED_TTL_MS,
  DEFAULT_IDLE_TTL_MS,
  MAX_BODY_BYTES,
  MAX_PLAYERS,
  httpError,
  randomInt,
  normalizeName,
  validName,
  validTeamName,
  validDeckId,
  cardColorForPosition,
  buildDeckCatalog,
  cardsResponse,
  countChecked,
  generateRoomCode,
  createRoomState,
  isRoomExpired,
  tickRoom,
  snapshotRoom,
  applyRoomAction,
};
