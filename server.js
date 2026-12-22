const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const {
  DEFAULT_DECK_ID,
  DEFAULT_FINISHED_TTL_MS,
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_TURN_DURATION_MS,
  MAX_BODY_BYTES,
  httpError,
  randomInt: coreRandomInt,
  validDeckId,
  buildDeckCatalog,
  cardsResponse,
  generateRoomCode,
  createRoomState,
  isRoomExpired,
  tickRoom,
  snapshotRoom,
  applyRoomAction,
} = require("./room-core.js");

const ROOT = __dirname;
const DEFAULT_PORT = Number(process.env.PORT || 4173);

const RAW_INTL_CARDS = JSON.parse(fs.readFileSync(path.join(ROOT, "30-seconds-cards.json"), "utf8"));
const RAW_INTL_PT_CARDS = JSON.parse(fs.readFileSync(path.join(ROOT, "deck-intl-pt.json"), "utf8"));
const RAW_MZ_DECK = JSON.parse(fs.readFileSync(path.join(ROOT, "deck-mz.json"), "utf8"));
const DECK_CATALOG = buildDeckCatalog(RAW_INTL_CARDS, RAW_MZ_DECK, RAW_INTL_PT_CARDS);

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
    const chunks = [];
    let totalBytes = 0;
    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(httpError("O pedido é demasiado grande.", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      if (!body) {
        resolve({});
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch {
        reject(httpError("O conteúdo enviado não é JSON válido.", 400));
        return;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        reject(httpError("Envia um objeto JSON válido.", 400));
        return;
      }
      resolve(parsed);
    });
    req.on("error", reject);
  });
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

function createAppServer(options = {}) {
  const now = options.now || (() => Date.now());
  const rng = options.randomInt || coreRandomInt;
  const uuid = () => crypto.randomUUID();
  const turnDurationMs = options.turnDurationMs ?? DEFAULT_TURN_DURATION_MS;
  const finishedTtlMs = options.finishedTtlMs ?? DEFAULT_FINISHED_TTL_MS;
  const idleTtlMs = options.idleTtlMs ?? DEFAULT_IDLE_TTL_MS;
  const cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
  const tickIntervalMs = options.tickIntervalMs ?? 250;

  const rooms = new Map();
  const subscribers = new Map();

  function getRoom(code) {
    return rooms.get(String(code || "").toUpperCase());
  }

  function buildOnlineSet(room) {
    const online = new Set();
    const watchers = subscribers.get(room.code);
    if (!watchers) return online;
    for (const watcher of watchers) {
      if (watcher.viewer.playerId) online.add(watcher.viewer.playerId);
      if (room.hostPlayerId && watcher.viewer.hostId && watcher.viewer.hostId === room.hostId) {
        online.add(room.hostPlayerId);
      }
    }
    return online;
  }

  function snapshot(room, viewer = {}) {
    return snapshotRoom(room, viewer, buildOnlineSet(room), {
      now: now(),
      turnDurationMs,
    });
  }

  function broadcast(room) {
    const watchers = subscribers.get(room.code);
    if (!watchers) return;
    const onlineSet = buildOnlineSet(room);
    const currentNow = now();
    for (const watcher of watchers) {
      try {
        const snap = snapshotRoom(room, watcher.viewer, onlineSet, {
          now: currentNow,
          turnDurationMs,
        });
        watcher.write(`event: state\ndata: ${JSON.stringify(snap)}\n\n`);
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
        watcher.cleanup?.();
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

  async function handleApi(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean);

    if (req.method === "GET" && url.pathname === "/api/server-info") {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : DEFAULT_PORT;
      const urls = process.env.NODE_ENV === "production" ? [] : getLanUrls(port);
      return sendJson(res, 200, { port, urls, transport: "sse" });
    }

    if (req.method === "GET" && url.pathname === "/api/cards") {
      const deckId = validDeckId(url.searchParams.get("deck"), DEFAULT_DECK_ID);
      return sendJson(res, 200, cardsResponse(DECK_CATALOG, deckId));
    }

    if (req.method === "POST" && url.pathname === "/api/rooms") {
      const body = await readBody(req);
      let code;
      do {
        code = generateRoomCode(rng);
      } while (rooms.has(code));
      const room = createRoomState({
        code,
        hostName: body.hostName,
        hostPlays: body.hostPlays !== false,
        deckId: body.deckId,
        deckCatalog: DECK_CATALOG,
        now: now(),
        rng,
        uuid,
      });
      rooms.set(room.code, room);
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
    const action = parts.slice(3).join("/");

    let result;
    try {
      result = applyRoomAction(room, action, body, auth, {
        deckCatalog: DECK_CATALOG,
        now: now(),
        rng,
        uuid,
        turnDurationMs,
      });
    } catch (error) {
      if (error && error.roomChanged) {
        broadcast(room);
      }
      throw error;
    }

    broadcast(room);
    const snap = snapshot(room, result.viewer);
    if (result.envelope) {
      return sendJson(res, result.status, { room: snap, ...result.envelope });
    }
    return sendJson(res, result.status, snap);
  }

  function serveStatic(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, { error: "Método não permitido." });
    }
    const pathname = decodeURIComponent(url.pathname);
    const allowed = new Set(["/", "/index.html", "/style.css", "/app.js", "/qr.js", "/dice3d.js"]);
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
      if (req.method === "GET" && url.pathname === "/healthz") {
        return sendJson(res, 200, { ok: true, mode: "node" });
      }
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
      if (tickRoom(room, current)) {
        broadcast(room);
      }
    }
  }

  function cleanupRooms() {
    const current = now();
    for (const [code, room] of rooms.entries()) {
      if (isRoomExpired(room, current, { finishedTtlMs, idleTtlMs })) {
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
