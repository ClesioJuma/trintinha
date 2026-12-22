const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const APP_SOURCE = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

const FORBIDDEN_PROD_STRINGS = [
  "localhost:4173",
  "Sem IP Wi-Fi",
  "mesma rede Wi-Fi",
  "Rede local",
  "fornecidas",
  "no servidor",
];

function createAppHarness({
  protocol = "https:",
  hostname = "trintinha.clesio.me",
  port = "",
  serverInfoResponse = { port: null, urls: [], transport: "ws" },
  failServerInfo = false,
} = {}) {
  const host = port ? `${hostname}:${port}` : hostname;
  const origin = `${protocol}//${host}`;
  const location = { protocol, hostname, port, host, origin, hash: "#/home" };
  const listeners = new Map();
  const storage = new Map();
  const toastEl = { textContent: "", className: "", classList: { add() {}, remove() {} } };
  const appEl = { innerHTML: "", addEventListener() {} };

  const context = {
    location,
    history: { replaceState() {} },
    navigator: {},
    performance: { now: () => 0 },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    document: {
      querySelector: (sel) => (sel === "#app" ? appEl : sel === "#toast" ? toastEl : null),
      getElementById: () => null,
      addEventListener() {},
      activeElement: null,
    },
    window: {
      TrintinhaQR: { toSvg: () => "<svg></svg>" },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      AudioContext: null,
      webkitAudioContext: null,
    },
    fetch: async (url) => {
      if (url === "/api/server-info") {
        if (failServerInfo) throw new Error("offline");
        return {
          ok: true,
          json: async () => serverInfoResponse,
        };
      }
      if (url.startsWith("/api/cards")) {
        return {
          ok: true,
          json: async () => ({
            total: 500,
            cards: [
              { id: "c1", color: "blue", words: ["A", "B", "C", "D", "E"] },
              { id: "c2", color: "yellow", words: ["F", "G", "H", "I", "J"] },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    },
    setInterval: () => 0,
    setTimeout: () => 0,
    clearTimeout() {},
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    console,
  };

  vm.createContext(context);
  vm.runInContext(APP_SOURCE, context, { filename: "app.js" });

  return {
    context,
    toastEl,
    appEl,
    listeners,
    eval: (code) => vm.runInContext(code, context),
  };
}

function makeRoom() {
  return {
    code: "TR-4829",
    status: "lobby",
    hostName: "Clésio",
    hostPlays: true,
    hostPlayerId: "hp-1",
    deckId: "mz",
    practiceMode: false,
    teams: {
      leoes: { name: "Os Leões", color: "coral" },
      panteras: { name: "As Panteras", color: "emerald" },
    },
    players: [{ id: "hp-1", name: "Clésio", teamId: "leoes", isHostPlayer: true, online: true }],
    positions: { leoes: 1, panteras: 1 },
    roundNumber: 1,
    activeTeamId: "leoes",
    activePlayerName: "Clésio",
    roundSummary: { correct: 3, missed: 2, total: 5, handicap: 1, handicapRolled: true },
    isHost: true,
  };
}

test("produção (trintinha.clesio.me, ws) nunca expõe copy local nem jargão de servidor", async () => {
  const h = createAppHarness({
    protocol: "https:",
    hostname: "trintinha.clesio.me",
    serverInfoResponse: { port: null, urls: [], transport: "ws" },
  });

  await h.eval("loadServerInfo()");
  assert.equal(h.eval("isLanMode()"), false);
  assert.equal(h.eval("lanBaseUrl()"), "https://trintinha.clesio.me");

  h.context.__testRoom = makeRoom();
  const home = h.eval("homePage()");
  const create = h.eval("createPage()");
  h.eval('deckIdView = "intl"');
  const decks = await h.eval("decksPage()");
  const lobby = h.eval("hostLobby(__testRoom)");
  const result = h.eval("hostResult(__testRoom)");

  h.listeners.get("offline")();
  const offlineToast = h.toastEl.textContent;

  const outputs = [
    ["homePage", home],
    ["createPage", create],
    ["decksPage", decks],
    ["hostLobby", lobby],
    ["hostResult", result],
    ["offlineToast", offlineToast],
  ];

  for (const [name, html] of outputs) {
    for (const forbidden of FORBIDDEN_PROD_STRINGS) {
      assert.equal(
        html.includes(forbidden),
        false,
        `${name} não deveria conter "${forbidden}" em produção`
      );
    }
  }

  assert.match(home, /Maputo · Jogo de equipas/);
  assert.match(create, /em qualquer rede/);
  assert.match(decks, /500 cartas em inglês do baralho clássico/);
  assert.match(lobby, /Link: <code class="mono">https:\/\/trintinha\.clesio\.me\/#\/join\/TR-4829<\/code>/);
  assert.equal(offlineToast, "Sem ligação à internet.");
});

test("falha de /api/server-info em produção mantém modo cloud/ws sem porta 4173", async () => {
  const h = createAppHarness({
    protocol: "https:",
    hostname: "trintinha.clesio.me",
    failServerInfo: true,
  });

  const info = await h.eval("loadServerInfo()");
  assert.deepEqual(
    { port: info.port, urls: Array.from(info.urls), transport: info.transport },
    { port: null, urls: [], transport: "ws" }
  );
  assert.equal(h.eval("isLanMode()"), false);
});

test("wrangler dev (localhost:8787 com transport ws) usa copy de produção", async () => {
  const h = createAppHarness({
    protocol: "http:",
    hostname: "localhost",
    port: "8787",
    serverInfoResponse: { port: null, urls: [], transport: "ws" },
  });

  await h.eval("loadServerInfo()");
  assert.equal(h.eval("isLanMode()"), false);
  assert.match(h.eval("homePage()"), /Maputo · Jogo de equipas/);
});

test("modo LAN local (localhost:4173, sse) mantém copy Wi-Fi e fallback de host", async () => {
  const withLan = createAppHarness({
    protocol: "http:",
    hostname: "localhost",
    port: "4173",
    serverInfoResponse: { port: 4173, urls: ["http://192.168.18.2:4173"], transport: "sse" },
  });
  await withLan.eval("loadServerInfo()");
  withLan.context.__testRoom = makeRoom();

  assert.equal(withLan.eval("isLanMode()"), true);
  assert.equal(withLan.eval("lanBaseUrl()"), "http://192.168.18.2:4173");
  assert.match(withLan.eval("homePage()"), /Maputo · Rede local/);
  assert.match(withLan.eval("createPage()"), /mesma rede Wi-Fi/);
  assert.match(withLan.eval("hostLobby(__testRoom)"), /Wi-Fi: <code class="mono">http:\/\/192\.168\.18\.2:4173\/#\/join\/TR-4829<\/code>/);

  withLan.listeners.get("offline")();
  assert.equal(withLan.toastEl.textContent, "Sem ligação à rede local.");

  const withoutLan = createAppHarness({
    protocol: "http:",
    hostname: "localhost",
    port: "4173",
    serverInfoResponse: { port: 4173, urls: [], transport: "sse" },
  });
  await withoutLan.eval("loadServerInfo()");
  withoutLan.context.__testRoom = makeRoom();
  assert.match(
    withoutLan.eval("hostLobby(__testRoom)"),
    /Sem IP Wi-Fi detetado\. Liga ao Wi-Fi ou usa <code class="mono">localhost:4173<\/code>\./
  );
});

test("acesso por IP LAN preserva origin e IPv6 loopback é detetado corretamente", async () => {
  const lanIp = createAppHarness({
    protocol: "http:",
    hostname: "192.168.18.2",
    port: "4173",
    serverInfoResponse: { port: 4173, urls: ["http://10.42.0.1:4173"], transport: "sse" },
  });
  await lanIp.eval("loadServerInfo()");
  assert.equal(lanIp.eval("isLocalHostname()"), true);
  assert.equal(lanIp.eval("isLoopbackHost()"), false);
  assert.equal(lanIp.eval("lanBaseUrl()"), "http://192.168.18.2:4173");

  const ipv6 = createAppHarness({
    protocol: "http:",
    hostname: "[::1]",
    port: "4173",
    serverInfoResponse: { port: 4173, urls: ["http://192.168.18.2:4173"], transport: "sse" },
  });
  await ipv6.eval("loadServerInfo()");
  assert.equal(ipv6.eval("isLoopbackHost()"), true);
  assert.equal(ipv6.eval("lanBaseUrl()"), "http://192.168.18.2:4173");
});
