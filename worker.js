import { DurableObject } from "cloudflare:workers";
import roomCore from "./room-core.js";
import rawIntlCards from "./30-seconds-cards.json";
import rawIntlPtCards from "./deck-intl-pt.json";
import rawMzDeck from "./deck-mz.json";

const {
  DEFAULT_DECK_ID,
  DEFAULT_FINISHED_TTL_MS,
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_TURN_DURATION_MS,
  MAX_BODY_BYTES,
  httpError,
  validName,
  validDeckId,
  buildDeckCatalog,
  cardsResponse,
  generateRoomCode,
  createRoomState,
  isRoomExpired,
  tickRoom,
  snapshotRoom,
  applyRoomAction,
} = roomCore;

const DECK_CATALOG = buildDeckCatalog(rawIntlCards, rawMzDeck, rawIntlPtCards);
const MAX_CODE_RETRIES = 10;

function jsonResponse(status, value) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function readJsonBody(request) {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw httpError("O pedido é demasiado grande.", 413);
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_BODY_BYTES) {
    throw httpError("O pedido é demasiado grande.", 413);
  }
  if (!buffer.byteLength) return {};
  const text = new TextDecoder().decode(buffer);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw httpError("O conteúdo enviado não é JSON válido.", 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw httpError("Envia um objeto JSON válido.", 400);
  }
  return parsed;
}

function extractAuth(request, body = {}) {
  return {
    hostId: request.headers.get("x-host-id") || body.hostId || null,
    playerId: request.headers.get("x-player-id") || body.playerId || null,
  };
}

export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  loadRoom() {
    const cursor = this.ctx.storage.sql.exec(
      "SELECT json FROM room_state WHERE id = 1"
    );
    const rows = cursor.toArray();
    if (!rows.length) return null;
    try {
      return JSON.parse(rows[0].json);
    } catch {
      return null;
    }
  }

  saveRoom(room, now = Date.now()) {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO room_state (id, json, updated_at) VALUES (1, ?, ?)",
      JSON.stringify(room),
      now
    );
  }

  deleteRoom() {
    this.ctx.storage.sql.exec("DELETE FROM room_state WHERE id = 1");
  }

  async scheduleNextAlarm(room) {
    if (!room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const turnDeadline =
      room.status === "playing" && room.currentTurn?.deadline
        ? room.currentTurn.deadline
        : Infinity;
    const expirationAt =
      room.status === "finished" && room.finishedAt !== null
        ? room.finishedAt + DEFAULT_FINISHED_TTL_MS
        : room.lastActivityAt + DEFAULT_IDLE_TTL_MS;
    const nextAt = Math.min(turnDeadline, expirationAt);
    if (Number.isFinite(nextAt)) {
      await this.ctx.storage.setAlarm(nextAt);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  getOnlineSet(room, excludeWs = null) {
    const online = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.authed) continue;
      if (att.playerId) online.add(att.playerId);
      if (room.hostPlayerId && att.hostId && att.hostId === room.hostId) {
        online.add(room.hostPlayerId);
      }
    }
    return online;
  }

  broadcast(room, excludeWs = null) {
    const now = Date.now();
    const onlineSet = this.getOnlineSet(room, excludeWs);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.authed) continue;
      const snap = snapshotRoom(
        room,
        { hostId: att.hostId, playerId: att.playerId },
        onlineSet,
        { now, turnDurationMs: DEFAULT_TURN_DURATION_MS }
      );
      try {
        ws.send(JSON.stringify({ type: "state", room: snap }));
      } catch {
        try {
          ws.close(1011, "Send failed");
        } catch {}
      }
    }
  }

  closeAllSockets(code = 4410, reason = "Room expired") {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(code, reason);
      } catch {}
    }
  }

  async expireAndDestroy() {
    this.closeAllSockets(4410, "Room expired");
    this.deleteRoom();
    await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const room = this.loadRoom();
    if (!room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    tickRoom(room, now);
    if (isRoomExpired(room, now)) {
      await this.expireAndDestroy();
      return;
    }
    this.saveRoom(room, now);
    this.broadcast(room);
    await this.scheduleNextAlarm(room);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    try {
      if (request.method === "POST" && url.pathname === "/internal/init") {
        const now = Date.now();
        const existing = this.loadRoom();
        if (existing) {
          if (isRoomExpired(existing, now)) {
            await this.expireAndDestroy();
          } else {
            return jsonResponse(409, { error: "Código de sala já está em uso." });
          }
        }
        const body = await readJsonBody(request);
        const room = createRoomState({
          code: body.code,
          hostName: body.hostName,
          hostPlays: body.hostPlays !== false,
          deckId: body.deckId,
          deckCatalog: DECK_CATALOG,
          now,
        });
        this.saveRoom(room, now);
        await this.scheduleNextAlarm(room);
        const snap = snapshotRoom(room, { hostId: room.hostId }, new Set(), { now });
        return jsonResponse(201, {
          room: snap,
          hostId: room.hostId,
          playerId: room.hostPlayerId,
        });
      }

      if (parts[0] !== "api" || parts[1] !== "rooms" || !parts[2]) {
        return jsonResponse(404, { error: "Endereço não encontrado." });
      }

      if (request.method === "GET" && parts[3] === "ws") {
        const upgrade = request.headers.get("Upgrade");
        if (!upgrade || upgrade.toLowerCase() !== "websocket") {
          return jsonResponse(426, { error: "Upgrade para WebSocket necessário." });
        }
        const pair = new WebSocketPair();
        const client = pair[0];
        const server = pair[1];
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({ authed: false, hostId: null, playerId: null });
        return new Response(null, { status: 101, webSocket: client });
      }

      const now = Date.now();
      const room = this.loadRoom();
      if (!room) {
        return jsonResponse(404, { error: "Não encontrámos essa sala. Confirma o código com o anfitrião." });
      }
      const ticked = tickRoom(room, now);
      if (isRoomExpired(room, now)) {
        await this.expireAndDestroy();
        return jsonResponse(404, { error: "Não encontrámos essa sala. Confirma o código com o anfitrião." });
      }
      if (ticked) {
        this.saveRoom(room, now);
        this.broadcast(room);
        await this.scheduleNextAlarm(room);
      }

      if (request.method === "GET" && parts.length === 3) {
        const auth = extractAuth(request);
        const onlineSet = this.getOnlineSet(room);
        return jsonResponse(200, snapshotRoom(room, auth, onlineSet, { now }));
      }

      if (request.method !== "POST") {
        return jsonResponse(405, { error: "Método não permitido." });
      }

      const action = parts.slice(3).join("/");
      const body = await readJsonBody(request);
      const auth = extractAuth(request, body);

      let result;
      try {
        result = applyRoomAction(room, action, body, auth, {
          deckCatalog: DECK_CATALOG,
          now,
          turnDurationMs: DEFAULT_TURN_DURATION_MS,
        });
      } catch (err) {
        if (err && err.roomChanged) {
          this.saveRoom(room, now);
          this.broadcast(room);
          await this.scheduleNextAlarm(room);
        }
        throw err;
      }

      this.saveRoom(room, now);
      await this.scheduleNextAlarm(room);
      this.broadcast(room);

      const onlineSet = this.getOnlineSet(room);
      const snap = snapshotRoom(room, result.viewer, onlineSet, { now });
      if (result.envelope) {
        return jsonResponse(result.status, { room: snap, ...result.envelope });
      }
      return jsonResponse(result.status, snap);
    } catch (error) {
      return jsonResponse(error.status || 500, {
        error: error.message || "Ocorreu um erro inesperado.",
      });
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      try {
        ws.send(JSON.stringify({ type: "error", error: "Mensagem inválida." }));
      } catch {}
      return;
    }

    if (!data || data.type !== "auth") {
      return;
    }

    let currentAtt = null;
    try {
      currentAtt = ws.deserializeAttachment();
    } catch {
      currentAtt = null;
    }
    if (currentAtt?.authed === true) {
      return;
    }

    const now = Date.now();
    const room = this.loadRoom();
    if (!room) {
      try {
        ws.send(JSON.stringify({ type: "error", error: "Não encontrámos essa sala. Confirma o código com o anfitrião." }));
      } catch {}
      try {
        ws.close(4404, "Room not found");
      } catch {}
      return;
    }

    const ticked = tickRoom(room, now);
    if (isRoomExpired(room, now)) {
      try {
        ws.send(JSON.stringify({ type: "error", error: "Não encontrámos essa sala. Confirma o código com o anfitrião." }));
      } catch {}
      await this.expireAndDestroy();
      return;
    }
    if (ticked) {
      this.saveRoom(room, now);
      await this.scheduleNextAlarm(room);
    }

    const validHostId = typeof data.hostId === "string" && data.hostId === room.hostId
      ? data.hostId
      : null;
    const validPlayerId = typeof data.playerId === "string" && room.players.some((p) => p.id === data.playerId)
      ? data.playerId
      : null;

    ws.serializeAttachment({
      authed: true,
      hostId: validHostId,
      playerId: validPlayerId,
    });

    this.broadcast(room);
  }

  async webSocketClose(ws) {
    const room = this.loadRoom();
    if (!room) return;
    const now = Date.now();
    if (isRoomExpired(room, now)) {
      await this.expireAndDestroy();
      return;
    }
    this.broadcast(room, ws);
  }

  async webSocketError(ws) {
    const room = this.loadRoom();
    if (!room) return;
    const now = Date.now();
    if (isRoomExpired(room, now)) {
      await this.expireAndDestroy();
      return;
    }
    this.broadcast(room, ws);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    try {
      if (request.method === "GET" && url.pathname === "/healthz") {
        return jsonResponse(200, { ok: true, mode: "cloudflare" });
      }

      if (request.method === "GET" && url.pathname === "/api/server-info") {
        return jsonResponse(200, { port: null, urls: [], transport: "ws" });
      }

      if (request.method === "GET" && url.pathname === "/api/cards") {
        const deckId = validDeckId(url.searchParams.get("deck"), DEFAULT_DECK_ID);
        return jsonResponse(200, cardsResponse(DECK_CATALOG, deckId));
      }

      if (request.method === "POST" && url.pathname === "/api/rooms") {
        const body = await readJsonBody(request);
        const hostName = validName(body.hostName);
        const hostPlays = body.hostPlays !== false;
        const deckId = validDeckId(body.deckId, DEFAULT_DECK_ID);

        for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt += 1) {
          const code = generateRoomCode();
          const id = env.ROOMS.idFromName(code);
          const stub = env.ROOMS.get(id);
          const initRes = await stub.fetch("https://do/internal/init", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, hostName, hostPlays, deckId }),
          });
          if (initRes.status === 409) {
            continue;
          }
          const payload = await initRes.text();
          return new Response(payload, {
            status: initRes.status,
            headers: {
              "Cache-Control": "no-store",
              "Content-Type": "application/json; charset=utf-8",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        return jsonResponse(503, { error: "Não foi possível gerar um código de sala livre. Tenta novamente." });
      }

      if (parts[0] === "api" && parts[1] === "rooms" && parts[2]) {
        const code = decodeURIComponent(parts[2]).toUpperCase();
        const id = env.ROOMS.idFromName(code);
        const stub = env.ROOMS.get(id);
        return stub.fetch(request);
      }

      if (url.pathname.startsWith("/api/")) {
        return jsonResponse(404, { error: "Endereço não encontrado." });
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse(404, { error: "Ficheiro não encontrado." });
    } catch (error) {
      return jsonResponse(error.status || 500, {
        error: error.message || "Ocorreu um erro inesperado.",
      });
    }
  },
};
