const app = document.querySelector("#app");
const toast = document.querySelector("#toast");

const DEFAULT_TEAMS = {
  leoes: { name: "Os Leões", color: "coral", hex: "#e85d4a" },
  panteras: { name: "As Panteras", color: "emerald", hex: "#1fa971" },
};

const icons = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  play: '<path d="m8 5 12 7-12 7z"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.95 16.11a6 6 0 0 1 6.1 0M12 20h.01"/>',
  card: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  arrow: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  trophy: '<path d="M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 7H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4.4m-6.8 7 6.8 4.4"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m23 9-6 6m0-6 6 6"/>',
  skip: '<path d="m5 4 10 8-10 8V4z"/><path d="M19 5v14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01"/>',
};

let roomStream = null;
let currentStreamKey = "";
let wsReconnectTimer = null;
let wsReconnectAttempt = 0;
let currentRoom = null;
let currentRole = null;
let currentCode = null;
let serverInfo = null;
let sseStatus = "idle"; // idle | connected | reconnecting
let chosenTeam = null;
let toastTimer;
const DEFAULT_DECK_ID = "intl-pt";
const DECK_META = {
  "intl-pt": {
    id: "intl-pt",
    label: "Internacional (PT)",
    short: "PT",
    count: 500,
    selectLabel: "Internacional (PT) · 500 cartas",
    title: "Internacional em Português",
    description: "500 cartas (2.500 pistas) de cinema, música, desporto, ciência, comida, viagens e cultura pop, feitas para jogar em grupo.",
  },
  intl: {
    id: "intl",
    label: "Internacional (EN)",
    short: "EN",
    count: 500,
    selectLabel: "Internacional (EN) · 500 cartas",
    title: "Baralho clássico em inglês",
    description: "500 cartas em inglês do baralho clássico, sorteadas para qualquer equipa.",
  },
  mix: {
    id: "mix",
    label: "Mix (PT + EN)",
    short: "Mix",
    count: 1000,
    selectLabel: "Mix (PT + EN) · 1.000 cartas",
    title: "Mix Internacional (PT + EN)",
    description: "1.000 cartas equilibradas 50/50 entre português e inglês. Cada carta mostra o selo PT ou EN antes de descrever.",
  },
};

function deckLabel(id) {
  if (DECK_META[id]) return DECK_META[id].short;
  if (id === "mz") return "PT-MZ";
  return "PT";
}

function deckOptionsHtml(selectedId) {
  const current = DECK_META[selectedId] ? selectedId : DEFAULT_DECK_ID;
  return Object.values(DECK_META)
    .map((deck) => `<option value="${deck.id}" ${current === deck.id ? "selected" : ""}>${esc(deck.selectLabel)}</option>`)
    .join("");
}

let deckIdView = DEFAULT_DECK_ID;
let deckDataCache = {};
let deckCardIndex = 0;
let hostCardRevealed = false;
let hostCardTurnKey = "";
let showClaimQr = false;
let showLobbySettings = false;
let lobbySettingsDraft = null;
let lastBoardPositions = null;
let boardMoveEffects = {}; // { leoes: { from, to, until }, panteras: { from, to, until } }
let diceInstance = null;
let diceStageEl = null;
let diceAnimState = { phase: "idle", value: null, roundKey: "" };

// Relative clock state (immune to client/server clock skew)
let clockAnchorMs = 0;
let clockAnchorPerf = 0;
let clockRunning = false;
let lastBeepSecond = null;
let soundEnabled = localStorage.getItem("trintinha:sound") !== "off";
let audioCtx = null;

function ensureAudio() {
  if (!soundEnabled) return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function beep(freq = 880, duration = 0.08, gain = 0.06) {
  const ctx = ensureAudio();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {}
}

function playEndSound() {
  beep(520, 0.14, 0.09);
  setTimeout(() => beep(390, 0.24, 0.09), 150);
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
}

function playDiceRollSound() {
  if (!soundEnabled) return;
  beep(280, 0.04, 0.04);
  setTimeout(() => beep(340, 0.04, 0.04), 80);
  setTimeout(() => beep(310, 0.04, 0.04), 160);
}

function playDiceLandSound() {
  if (!soundEnabled) return;
  beep(520, 0.07, 0.07);
  setTimeout(() => beep(740, 0.11, 0.06), 70);
}

function syncClockAnchor(room) {
  if (!room) {
    clockAnchorMs = 0;
    clockAnchorPerf = performance.now();
    clockRunning = false;
    return;
  }
  const prevStatus = clockRunning ? "playing" : "";
  clockAnchorMs = Math.max(0, Number(room.remainingMs || 0));
  clockAnchorPerf = performance.now();
  clockRunning = room.status === "playing";
  if (room.status !== "playing") {
    if (prevStatus === "playing" && room.status === "roundResult") playEndSound();
    lastBeepSecond = null;
  }
}

function currentRemainingMs() {
  if (!currentRoom) return 0;
  if (!clockRunning) return clockAnchorMs;
  const elapsed = Math.max(0, performance.now() - clockAnchorPerf);
  return Math.max(0, clockAnchorMs - elapsed);
}

function formatMs(ms) {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function getTeams(room) {
  return {
    leoes: { ...DEFAULT_TEAMS.leoes, ...(room?.teams?.leoes || {}) },
    panteras: { ...DEFAULT_TEAMS.panteras, ...(room?.teams?.panteras || {}) },
  };
}

function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ""}</svg>`;
}

function logo() {
  return `<a class="brand" href="#/home" aria-label="TRINTINHA — início"><img class="brand-mark" src="/assets/icon.svg" alt=""><span>TRINTINHA</span></a>`;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function saveSession(code, role, id) {
  const norm = String(code || "").toUpperCase();
  const payload = { code: norm, role, id, updatedAt: Date.now() };
  try {
    localStorage.setItem(`trintinha:session:${norm}`, JSON.stringify(payload));
    localStorage.setItem("trintinha:lastSession", JSON.stringify(payload));
  } catch {}
}

function loadSession(code) {
  try {
    const raw = localStorage.getItem(`trintinha:session:${String(code || "").toUpperCase()}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function loadLastSession() {
  try {
    const raw = localStorage.getItem("trintinha:lastSession");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearSession(code) {
  const norm = String(code || "").toUpperCase();
  try {
    localStorage.removeItem(`trintinha:session:${norm}`);
    const last = loadLastSession();
    if (last && last.code === norm) localStorage.removeItem("trintinha:lastSession");
  } catch {}
}

function routeParts() {
  return decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("/").filter(Boolean);
}

function navigate(route) {
  if (location.hash === `#/${route}`) render();
  else location.hash = `/${route}`;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function authHeaders(session) {
  const headers = {};
  if (session?.role === "host" && session.id) headers["X-Host-Id"] = session.id;
  if (session?.role === "player" && session.id) headers["X-Player-Id"] = session.id;
  return headers;
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || "Não foi possível concluir o pedido.");
  return data;
}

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

function lanBaseUrl() {
  if (!isLoopbackHost()) return location.origin;
  if (serverInfo?.urls?.length) return serverInfo.urls[0];
  return location.origin;
}

function joinUrlFor(code) {
  return `${lanBaseUrl()}/#/join/${encodeURIComponent(code)}`;
}

function claimUrlFor(code, playerId) {
  return `${lanBaseUrl()}/#/claim/${encodeURIComponent(code)}/${encodeURIComponent(playerId)}`;
}

function qrBlock(url, label = "Código QR") {
  const svg = window.TrintinhaQR?.toSvg ? window.TrintinhaQR.toSvg(url, { size: 156, margin: 4 }) : null;
  if (!svg) {
    return `<div class="qr-fallback"><p class="helper">${esc(label)}: link longo demais para QR. Usa o botão de copiar.</p><code class="mono">${esc(url)}</code></div>`;
  }
  return `<div class="qr-frame" aria-label="${esc(label)}">${svg}</div>`;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {}
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Não foi possível copiar. Usa o código que aparece na sala.");
}

function sseBadge() {
  const map = {
    connected: { cls: "sse-ok", text: "Ligado" },
    reconnecting: { cls: "sse-warn", text: "A reconectar…" },
    idle: { cls: "sse-idle", text: "Offline" },
  };
  const info = map[sseStatus] || map.idle;
  return `<span class="sse-badge ${info.cls}">${icon("wifi", 15)}<span>${info.text}</span></span>`;
}

function soundButton() {
  return `<button class="button button-icon button-secondary button-small sound-toggle" data-action="toggle-sound" aria-label="${soundEnabled ? "Silenciar sons" : "Ativar sons"}" aria-pressed="${soundEnabled}">${icon(soundEnabled ? "volume" : "mute", 16)}</button>`;
}

function header() {
  return `<header class="topbar">${logo()}<nav class="nav" aria-label="Navegação principal"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a><span class="locale-tag">PT · MZ</span><a class="button button-primary button-small" href="#/create">Criar sala</a></nav><a class="button button-primary button-small mobile-create" href="#/create">Criar sala</a></header>`;
}

function shell(content) {
  return `<div class="shell">${header()}${content}</div>`;
}

function playerShell(content) {
  return `<div class="player-shell"><header class="player-topbar">${logo()}<div class="row" style="gap:8px">${soundButton()}${sseBadge()}</div></header>${content}</div>`;
}

function dock(active = "room", roomHref = "#/home") {
  const last = loadLastSession();
  const hasSession = roomHref !== "#/home" || Boolean(last);
  const href = roomHref !== "#/home" ? roomHref : (last ? `#/${last.role}/${encodeURIComponent(last.code)}` : "#/home");
  const isFirstActive = active === "home" || active === "create" || active === "join" || active === "room";
  const firstLabel = hasSession ? "Sala" : "Início";
  return `<nav class="mobile-dock" aria-label="Atalhos"><a class="${isFirstActive ? "active" : ""}" href="${esc(href)}">${icon("users", 17)}${firstLabel}</a><a class="${active === "decks" ? "active" : ""}" href="#/decks">${icon("card", 17)}Baralhos</a><a class="${active === "rules" ? "active" : ""}" href="#/rules">${icon("book", 17)}Regras</a></nav>`;
}

function howToPlayMarkup() {
  const steps = [
    ["01", "Cria ou entra", "O anfitrião abre a sala e partilha o código ou QR. Cada jogador entra no seu telemóvel."],
    ["02", "Duas equipas", "Divide o grupo em duas equipas (mínimo 2 por equipa, ou 1 no Modo Treino)."],
    ["03", "30s para 5 pistas", "Quem descreve toca em Abrir carta (inicia 30s), vê a carta (azul ou amarela) e marca cada palavra acertada sem dizer a palavra."],
    ["04", "Dado 0–2 e Meta 35", "No fim dos 30s, lança-se o dado 3D. A equipa avança (acertos − dado). Quem chegar primeiro à casa 35 vence."],
  ];
  return `
    <div class="howto-steps">
      ${steps.map(([num, title, copy]) => `
        <article class="panel howto-card">
          <span class="rule-number">${num}</span>
          <div><h3>${title}</h3><p>${copy}</p></div>
        </article>`).join("")}
    </div>
    <div class="panel howto-example">
      <span class="label-mono">Exemplo rápido de pontuação</span>
      <div class="howto-formula">
        <span class="formula-pill is-ok">4 acertos</span>
        <span class="formula-op">−</span>
        <span class="formula-pill is-dice">dado 1</span>
        <span class="formula-op">=</span>
        <span class="formula-pill is-result">avanças 3 casas</span>
      </div>
    </div>
    <div class="panel house-rules-box">
      <div class="house-rules-head">
        <span class="label-mono">Regras da casa / Personalização</span>
        <h3>Adapta ao jeito do teu grupo</h3>
      </div>
      <div class="house-rules-grid">
        <div class="house-rule-item"><strong>Nomes das equipas</strong><span>Muda em Configurar sala no Lobby.</span></div>
        <div class="house-rule-item"><strong>Baralho PT / EN / Mix</strong><span>Internacional PT, EN ou 50/50 com selo na carta.</span></div>
        <div class="house-rule-item"><strong>Modo Treino (1/equipa)</strong><span>Ideal para testar ou jogar a dois.</span></div>
        <div class="house-rule-item"><strong>Anfitrião flexível</strong><span>Fica só no ecrã grande ou também joga.</span></div>
        <div class="house-rule-item"><strong>Dado físico manual</strong><span>Botões 0, 1 e 2 disponíveis se usarem dado real.</span></div>
      </div>
    </div>`;
}

function homePage() {
  const last = loadLastSession();
  const resumeBanner = last
    ? `<div class="panel resume-banner"><div><span class="label-mono">Sessão recente</span><strong>Retomar sala ${esc(last.code)} (${last.role === "host" ? "Anfitrião" : "Jogador"})</strong></div><div class="row"><a class="button button-primary button-small" href="#/${esc(last.role)}/${encodeURIComponent(last.code)}">Retomar</a><button class="button button-secondary button-small" data-action="forget-session" data-code="${esc(last.code)}">Limpar</button></div></div>`
    : "";

  return shell(`
    ${resumeBanner}
    <section class="hero hero-home">
      <div class="hero-copy">
        <p class="eyebrow">${isLanMode() ? "Maputo · Rede local" : "Maputo · Jogo de equipas"}</p>
        <h1 class="page-title">30 segundos.<br>Cinco pistas.</h1>
        <p class="lede">O jogo dos 30 segundos no telemóvel: cria a sala, entra com código ou QR, descreve as 5 palavras e lança o dado 3D até à casa 35.</p>
        <div class="hero-actions">
          <a class="button button-primary" href="#/create">Criar sala</a>
          <a class="button button-secondary" href="#/join">Entrar com código</a>
          <a class="button button-quiet howto-anchor" href="#como-jogar" data-action="scroll-howto">Como jogar ↓</a>
        </div>
        <p class="hero-meta">30s por turno · 2 equipas · Casa 35 · PT, EN &amp; Mix</p>
      </div>
      <div class="hero-art">
        <picture>
          <source media="(max-width: 680px)" srcset="/assets/hero-mobile.jpg">
          <img src="/assets/hero-party.jpg" alt="Amigos reunidos a jogar TRINTINHA">
        </picture>
      </div>
    </section>
    <section id="como-jogar" class="howto-section" aria-label="Como jogar">
      <div class="howto-head">
        <p class="eyebrow">Como jogar</p>
        <h2 class="section-heading">Quatro passos para começar a partida</h2>
        <p class="lede">Sem instalar nada. Tudo acontece no navegador, com cartas privadas no telemóvel de quem descreve.</p>
      </div>
      ${howToPlayMarkup()}
      <div class="howto-cta-row">
        <a class="button button-primary" href="#/create">Criar sala agora</a>
        <a class="button button-secondary" href="#/decks">Ver baralhos</a>
      </div>
    </section>${dock("home")}`);
}

function createPage() {
  return shell(`<section class="panel form-card">
    <a class="back-link" href="#/home">${icon("arrow", 17)}Voltar ao início</a>
    <p class="eyebrow">Anfitrião</p><h1 class="page-title">Abre a sala.</h1>
    <p class="lede" style="font-size:14px;margin:9px 0 24px">Escolhe como te vamos chamar, o baralho e se também vais jogar.</p>
    <form id="create-form" class="stack">
      <div class="field"><label for="host-name">O teu nome</label><input id="host-name" name="hostName" class="input" placeholder="Ex.: Clésio" maxlength="24" required autocomplete="name"></div>
      <label class="toggle-card" for="host-plays">
        <input id="host-plays" name="hostPlays" type="checkbox" checked>
        <div><strong>Também vou jogar</strong><span>Entras como jogador e podes escolher equipa. Podes jogar neste ecrã (com cortina) ou abrir o teu lugar no telemóvel.</span></div>
      </label>
      <div class="field">
        <label for="deck-select">Baralho inicial</label>
        <select id="deck-select" name="deckId" class="input">
          ${deckOptionsHtml(DEFAULT_DECK_ID)}
        </select>
      </div>
      <button class="button button-primary button-wide" type="submit">Criar sala ${icon("arrow", 17)}</button>
      <p class="helper">${isLanMode() ? "Até 12 jogadores. Para jogar em telemóveis, liga todos os dispositivos à mesma rede Wi-Fi." : "Até 12 jogadores. Cada pessoa entra no seu telemóvel pelo código ou QR, em qualquer rede."}</p>
    </form>
  </section>${dock("create")}`);
}

function joinPage(prefill = "") {
  const normalized = prefill.replace(/^TR-?/i, "").slice(0, 4);
  return shell(`<section class="panel form-card">
    <a class="back-link" href="#/home">${icon("arrow", 17)}Voltar ao início</a>
    <p class="eyebrow">Entra na partida</p><h1 class="page-title">A tua equipa espera.</h1>
    <p class="lede" style="font-size:14px;margin:9px 0 24px">Pede ao anfitrião o código de quatro dígitos e escolhe o teu nome.</p>
    <form id="join-form" class="stack">
      <div class="field"><label for="room-code">Código da sala</label><input id="room-code" name="code" class="input input-code" placeholder="TR-4829" maxlength="7" value="${esc(normalized)}" required autocomplete="off"></div>
      <div class="field"><label for="player-name">Nome na partida</label><input id="player-name" name="name" class="input" placeholder="Como te chamam?" maxlength="24" required autocomplete="name"></div>
      <button class="button button-primary button-wide" type="submit">Encontrar sala ${icon("arrow", 17)}</button>
      <p class="helper">Não precisas de instalar uma aplicação. Mantém esta página aberta durante a partida.</p>
    </form>
  </section>${dock("join")}`);
}

function rulesPage() {
  return shell(`<section class="content-page">
    <div class="howto-head" style="margin-bottom:28px">
      <p class="eyebrow">Regras da mesa</p>
      <h1 class="page-title">Rápido de explicar.<br>Fácil de querer outra ronda.</h1>
      <p class="lede">Mínimo de 2 jogadores por equipa (ou 1 no Modo Treino). O anfitrião pode jogar ou ficar só no ecrã grande.</p>
      <div class="panel panel-elevated rules-clock" style="display:inline-flex;margin-top:18px">${icon("clock", 22)}<strong style="font-size:18px">30 segundos · 5 pistas · Casa 35</strong></div>
    </div>
    ${howToPlayMarkup()}
  </section>${dock("rules")}`);
}

async function decksPage() {
  let info;
  try {
    if (!deckDataCache[deckIdView]) {
      deckDataCache[deckIdView] = await api(`/api/cards?deck=${encodeURIComponent(deckIdView)}`);
    }
    info = deckDataCache[deckIdView];
  } catch (error) {
    return shell(`<section class="content-page"><p class="eyebrow">Baralhos</p><h1 class="page-title">As cartas não carregaram.</h1><p class="lede">${esc(error.message)}</p><a class="button button-secondary" href="#/home">Voltar</a></section>${dock("decks")}`);
  }
  const cards = info.cards || [];
  if (!cards.length) {
    return shell(`<section class="content-page"><p class="eyebrow">Baralhos</p><h1 class="page-title">Sem cartas disponíveis.</h1><p class="lede">Este baralho está vazio neste momento. Tenta outro baralho.</p><a class="button button-secondary" href="#/home">Voltar</a></section>${dock("decks")}`);
  }
  const meta = DECK_META[deckIdView] || DECK_META[DEFAULT_DECK_ID];
  const blueCard = cards[(deckCardIndex * 2) % cards.length];
  const yellowCard = cards[(deckCardIndex * 2 + 1) % cards.length];
  const cardMarkup = (card, color) => {
    const langTag = card.lang ? `<span class="card-lang-badge">${esc(card.lang.toUpperCase())}</span>` : "";
    return `<article class="playing-card card-enter ${color}"><div class="card-top-meta"><small>Carta ${color === "blue" ? "azul" : "amarela"} · ${esc(meta.short)}</small>${langTag}</div><ol class="word-list">${card.words.map((word, i) => `<li><span class="word-index">${String(i + 1).padStart(2, "0")}</span><span>${esc(word)}</span></li>`).join("")}</ol></article>`;
  };
  const switcherHtml = Object.values(DECK_META)
    .map((deck) => `<button class="button button-small ${deckIdView === deck.id ? "button-primary" : "button-secondary"}" data-action="switch-deck-view" data-deck="${deck.id}">${esc(deck.label)} (${deck.count})</button>`)
    .join("");
  return shell(`<section class="content-page">
    <div class="content-heading row space-between decks-heading">
      <div><p class="eyebrow">Baralhos disponíveis</p><h1 class="page-title">Duas cores. Mil possibilidades.</h1><p class="lede">Cada carta junta cinco pistas. A cor acompanha a paridade da casa na trilha.</p></div>
      <div class="deck-switcher" role="group" aria-label="Escolher baralho">
        ${switcherHtml}
      </div>
    </div>
    <div class="deck-grid">${cardMarkup(blueCard, "blue")}${cardMarkup(yellowCard, "yellow")}
      <aside class="deck-feature"><div class="deck-art-frame"><img src="/assets/mozambique-deck.jpg" alt="Varanda ao pôr do sol com cartas do TRINTINHA"></div><h3>${esc(meta.title)}</h3><p>${esc(meta.description)}</p><div class="panel privacy-note">${icon("book", 18)}<strong>A carta aparece só para quem descreve em jogo.</strong></div></aside>
    </div>
    <div class="content-footer"><span class="muted">${info.total} cartas (${esc(meta.label)})</span><button class="button button-secondary button-small" data-action="next-deck">Ver outras cartas ${icon("arrow", 16)}</button></div>
  </section>${dock("decks")}`);
}

function avatar(name, color = "") {
  const initials = String(name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  return `<span class="avatar ${color}" aria-hidden="true">${esc(initials)}</span>`;
}

function onlineDot(online) {
  return `<span class="online-dot ${online ? "is-online" : "is-offline"}" title="${online ? "Online" : "Offline"}" aria-label="${online ? "Online" : "Offline"}"></span>`;
}

function teamMembers(room, teamId) {
  return room.players.filter((player) => player.teamId === teamId);
}

function unassignedPlayers(room) {
  return room.players.filter((player) => !player.teamId);
}

function hostLobby(room) {
  const teams = getTeams(room);
  const draft = lobbySettingsDraft?.code === room.code ? lobbySettingsDraft : null;
  const leoesNameDraft = draft?.leoes ?? teams.leoes.name;
  const panterasNameDraft = draft?.panteras ?? teams.panteras.name;
  const deckIdDraft = draft?.deckId ?? room.deckId;
  const practiceDraft = draft?.practiceMode ?? room.practiceMode;
  const minPerTeam = room.practiceMode ? 1 : 2;
  const unassigned = unassignedPlayers(room);
  const leoes = teamMembers(room, "leoes");
  const panteras = teamMembers(room, "panteras");
  const ready = unassigned.length === 0 && leoes.length >= minPerTeam && panteras.length >= minPerTeam;
  const joinLink = joinUrlFor(room.code);
  const hasLan = Boolean(serverInfo?.urls?.length);
  const claimLink = room.hostPlays && room.hostPlayerId ? claimUrlFor(room.code, room.hostPlayerId) : null;

  let startReason = `Pronto! ${leoes.length} vs ${panteras.length}.`;
  if (unassigned.length > 0) {
    startReason = `Há ${unassigned.length} ${unassigned.length === 1 ? "jogador" : "jogadores"} sem equipa. Atribui ou remove antes de começar.`;
  } else if (leoes.length < minPerTeam || panteras.length < minPerTeam) {
    startReason = room.practiceMode
      ? "Modo treino: precisa de pelo menos 1 jogador em cada equipa."
      : `Precisa de pelo menos ${minPerTeam} jogadores em cada equipa (ou ativa o modo treino).`;
  }

  const renderTeamCard = (teamId) => {
    const team = teams[teamId];
    const players = teamMembers(room, teamId);
    const otherId = teamId === "leoes" ? "panteras" : "leoes";
    return `<article class="panel team-panel ${team.color}">
      <div class="row space-between"><h2>${esc(team.name)}</h2><span class="count">${players.length} ${players.length === 1 ? "jogador" : "jogadores"}</span></div>
      <div class="player-chips">${players.length ? players.map((player) => `
        <div class="player-chip">
          <div class="avatar-wrap">${avatar(player.name, team.color)}${onlineDot(player.online)}</div>
          <span class="chip-name">${esc(player.name)}${player.isHostPlayer ? " <small class='host-tag'>(tu)</small>" : ""}</span>
          <div class="chip-actions">
            <button class="mini-btn" data-action="assign-team" data-player-id="${esc(player.id)}" data-team="${otherId}" title="Mover para ${esc(teams[otherId].name)}">⇄</button>
            ${!player.isHostPlayer ? `<button class="mini-btn danger" data-action="kick-player" data-player-id="${esc(player.id)}" title="Remover ${esc(player.name)}">${icon("x", 12)}</button>` : ""}
          </div>
        </div>`).join("") : `<span class="muted helper">Aguardando jogadores nesta equipa.</span>`}</div>
      <div class="team-position"><span class="${team.color}-text">Casa ${String(room.positions[teamId]).padStart(2, "0")}</span><span class="muted">Mín. ${minPerTeam}</span></div>
    </article>`;
  };

  const unassignedSection = unassigned.length ? `
    <section class="panel unassigned-panel">
      <div class="row space-between"><div><p class="eyebrow" style="margin:0 0 4px">Atenção · Sem equipa</p><strong>${unassigned.length} ${unassigned.length === 1 ? "pessoa precisa" : "pessoas precisam"} de escolher equipa</strong></div></div>
      <div class="unassigned-list">${unassigned.map((p) => `
        <div class="unassigned-row">
          <div class="row">${avatar(p.name)}${onlineDot(p.online)}<span>${esc(p.name)}${p.isHostPlayer ? " <small class='host-tag'>(tu)</small>" : ""}</span></div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="button button-small button-secondary" data-action="assign-team" data-player-id="${esc(p.id)}" data-team="leoes">${esc(teams.leoes.name)}</button>
            <button class="button button-small button-secondary" data-action="assign-team" data-player-id="${esc(p.id)}" data-team="panteras">${esc(teams.panteras.name)}</button>
            ${!p.isHostPlayer ? `<button class="button button-small button-danger" data-action="kick-player" data-player-id="${esc(p.id)}" aria-label="Remover ${esc(p.name)}">${icon("x", 14)}</button>` : ""}
          </div>
        </div>`).join("")}</div>
    </section>` : "";

  const claimQrDrawer = claimLink && showClaimQr ? `
    <div class="claim-qr-drawer panel">
      ${qrBlock(claimLink, "QR do lugar do anfitrião")}
      <div>
        <strong>Abre o teu lugar no telemóvel</strong>
        <p class="helper" style="margin:4px 0 10px">Assim este ecrã fica só como tabuleiro e nunca expõe as tuas cartas.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button class="button button-secondary button-small" data-action="copy-claim">${icon("copy", 14)}Copiar link</button>
          <button class="button button-quiet button-small" data-action="toggle-claim-qr">Fechar</button>
        </div>
      </div>
    </div>` : "";

  const settingsDrawer = showLobbySettings ? `
    <section class="panel settings-panel">
      <div class="settings-grid">
        <div class="field"><label for="team-leoes-name">Equipa 1</label><input id="team-leoes-name" class="input input-sm" maxlength="24" value="${esc(leoesNameDraft)}"></div>
        <div class="field"><label for="team-panteras-name">Equipa 2</label><input id="team-panteras-name" class="input input-sm" maxlength="24" value="${esc(panterasNameDraft)}"></div>
        <div class="field"><label for="lobby-deck-select">Baralho</label><select id="lobby-deck-select" class="input input-sm">${deckOptionsHtml(deckIdDraft)}</select></div>
        <label class="inline-toggle" style="align-self:end;min-height:44px" for="lobby-practice"><input id="lobby-practice" type="checkbox" ${practiceDraft ? "checked" : ""}><span>Modo treino (1/equipa)</span></label>
      </div>
      <div class="row" style="margin-top:14px;gap:10px;justify-content:flex-end">
        <button class="button button-quiet button-small" data-action="toggle-lobby-settings">Fechar</button>
        <button class="button button-primary button-small" data-action="save-settings">Guardar definições</button>
      </div>
    </section>` : "";

  return `<div class="shell"><header class="topbar">${logo()}<nav class="nav"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a>${soundButton()}${sseBadge()}<button class="button button-primary button-small" data-action="copy-room">Partilhar sala</button></nav><div class="mobile-header-actions">${soundButton()}${sseBadge()}</div></header>
    <section class="room-page">
      <div class="host-bar">
        <div class="host-bar-left">
          <span class="host-label">Anfitrião: <strong>${esc(room.hostName)}</strong></span>
          <label class="inline-toggle inline-toggle-compact" for="lobby-host-plays"><input id="lobby-host-plays" type="checkbox" data-action="toggle-host-mode" ${room.hostPlays ? "checked" : ""}><span>Também vou jogar</span></label>
          ${claimLink ? `<button class="button button-secondary button-small" data-action="toggle-claim-qr">${icon("phone", 15)}${showClaimQr ? "Esconder QR" : "Jogar no telemóvel (QR)"}</button>` : ""}
        </div>
        <button class="button button-quiet button-small" data-action="toggle-lobby-settings" aria-expanded="${showLobbySettings}">Configurar sala</button>
      </div>
      ${claimQrDrawer}
      ${settingsDrawer}
      <article class="panel invite-unified">
        <div class="invite-unified-main">
          <div class="invite-code-block">
            <span class="label-mono">Código da sala</span>
            <div class="row" style="gap:10px">
              <strong class="room-code">${esc(room.code)}</strong>
              <button class="button button-icon button-secondary button-small" data-action="copy-room" aria-label="Copiar código">${icon("copy", 18)}</button>
            </div>
            <p class="helper invite-wifi">${isLanMode() ? (hasLan ? `Wi-Fi: <code class="mono">${esc(joinLink)}</code>` : `Sem IP Wi-Fi detetado. Liga ao Wi-Fi ou usa <code class="mono">${esc(location.host)}</code>.`) : `Link: <code class="mono">${esc(joinLink)}</code>`}</p>
          </div>
          <div class="invite-qr-block">
            ${qrBlock(joinLink, "QR para entrar na sala")}
          </div>
        </div>
      </article>
      ${unassignedSection}
      <div class="team-matchup">
        ${renderTeamCard("leoes")}
        <div class="matchup-vs" aria-hidden="true">VS</div>
        ${renderTeamCard("panteras")}
      </div>
      <div class="lobby-bottom"><p><strong>${room.players.length} ${room.players.length === 1 ? "pessoa" : "pessoas"} na sala</strong>${esc(startReason)}</p><button class="button button-primary" data-action="host-start" ${ready ? "" : "disabled"}>${icon("play", 18)}Iniciar partida</button></div>
    </section>
    ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}
  </div>`;
}

const BOARD_PATH = [
  [1, 3, 4], [2, 3, 5], [3, 3, 6], [4, 2, 6], [5, 1, 6], [6, 0, 6],
  [7, 0, 5], [8, 0, 4], [9, 0, 3], [10, 0, 2], [11, 0, 1], [12, 0, 0],
  [13, 1, 0], [14, 2, 0], [15, 3, 0], [16, 3, 1], [17, 3, 2], [18, 4, 2],
  [19, 5, 2], [20, 5, 1], [21, 5, 0], [22, 6, 0], [23, 7, 0], [24, 8, 0],
  [25, 8, 1], [26, 8, 2], [27, 8, 3], [28, 8, 4], [29, 8, 5], [30, 8, 6],
  [31, 7, 6], [32, 6, 6], [33, 5, 6], [34, 5, 5], [35, 5, 4],
];

const TILE_ICONS = {
  2: `<path d="M5 17h14l-1.5-5h-11L5 17zm2-5 1-3h8l1 3"/><circle cx="12" cy="14" r="1.5"/>`, // chapéu / moda
  3: `<circle cx="12" cy="12" r="8"/><path d="M4.5 9.5h15M4.5 14.5h15M12 4v16"/>`, // globo
  4: `<path d="M3 16l3-8 4 4 2-6 2 6 4-4 3 8H3z"/><path d="M4 19h16"/>`, // coroa
  5: `<path d="M12 3l3 7h-6l3-7zm-3 7v7l-2 3h10l-2-3v-7"/><circle cx="12" cy="13" r="1.5"/>`, // foguete
  6: `<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="16" r="2.2"/>`, // música
  7: `<path d="M4 11h16v3H4zM6 14v5M18 14v5M8 11l2-5h4l2 5"/><circle cx="12" cy="16.5" r="1.4"/>`, // estádio / bola
  8: `<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>`, // microfone
  9: `<path d="M4 7h16v12H4z"/><path d="M4 11h16M8 7l2 4M14 7l2 4"/>`, // claquete cinema
  10: `<circle cx="12" cy="12" r="7"/><path d="M9 9c1 2 5 2 6 0M8 14h8M12 5v14"/>`, // basquete
  11: `<path d="M5 13v5a2 2 0 0 0 2 2h1v-7H7a2 2 0 0 0-2 2zm14 0v5a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z"/><path d="M5 13a7 7 0 0 1 14 0"/>`, // auscultadores
  12: `<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>`, // coração
  13: `<path d="M3 18h18M5 18l3-9h8l3 9M9 9l3-5 3 5M12 13v5"/>`, // barco
  14: `<path d="M3 15h18M5 15l2-5h10l2 5M7 15v3M17 15v3"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/>`, // carro
  15: `<circle cx="7" cy="16" r="3"/><circle cx="17" cy="16" r="3"/><path d="M7 16l4-7h4l2 7M10 9l-1-3h3"/>`, // bicicleta
  16: `<path d="M4 16l4-9 4 5 4-6 4 10H4z"/><circle cx="18" cy="6" r="1.5"/>`, // montanha / vulcão
  17: `<path d="M12 3l1.8 4.6L19 9l-4 3.4 1.3 5.1L12 14.8 7.7 17.5 9 12.4 5 9l5.2-1.4L12 3z"/>`, // estrela
  18: `<path d="M4 19h16M7 19V9l5-4 5 4v10M10 19v-4h4v4"/>`, // monumento / casa
  19: `<path d="M12 3c3 0 5 2 5 5 0 2-1 3.5-2.2 4.5-.5.5-.8 1.2-.8 2H10c0-.8-.3-1.5-.8-2C8 11.5 7 10 7 8c0-3 2-5 5-5z"/><path d="M10 18h4M10.5 21h3"/>`, // lâmpada
  20: `<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4V5zm16 0h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6V5z"/>`, // livro
  21: `<circle cx="12" cy="12" r="8"/><path d="M15 9l-2 6-4 2 2-6 4-2z"/>`, // bússola
  22: `<path d="M12 3v12M8 7h8M6 13a6 6 0 0 0 12 0"/><circle cx="12" cy="4" r="1"/>`, // âncora
  23: `<path d="M12 3l4 8-3 1 5 6H6l5-6-3-1 4-8z"/>`, // avião / nave
  24: `<path d="M6 18h12M8 18v-2a4 4 0 0 1 8 0v2"/><path d="M6 11a3 3 0 0 1 2-5.2A4 4 0 0 1 16 5.8 3 3 0 0 1 18 11v2H6v-2z"/>`, // chapéu chef
  25: `<path d="M5 9h10v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9z"/><path d="M15 10h2a2 2 0 0 1 0 4h-2M8 5v2M11 4v3"/>`, // café
  26: `<path d="M4 6l16 3-11 11L4 6z"/><circle cx="9.5" cy="10.5" r="1.2"/><circle cx="13" cy="12" r="1.2"/>`, // pizza
  27: `<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>`, // ampulheta
  28: `<rect x="5" y="5" width="14" height="14" rx="2.5"/><circle cx="9" cy="9" r="1.1"/><circle cx="15" cy="9" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="9" cy="15" r="1.1"/><circle cx="15" cy="15" r="1.1"/>`, // dado
  29: `<path d="M5 6h14v9a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V6z"/><path d="M9 10v1M15 10v1M9 14c1.5 1.5 4.5 1.5 6 0"/>`, // máscara teatro
  30: `<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>`, // sol
  31: `<path d="M6 19h12M7 19l2-7h6l2 7M12 3v9M9 6h6"/>`, // torre / troféu
  32: `<path d="M12 21s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>`, // pin viagem
  33: `<path d="M7 14l5-9 5 9M9 14v5h6v-5"/><path d="M5 19h14"/>`, // palmeira / monumento
  34: `<path d="M4 17l4-10 4 5 4-6 4 11M7 17h10"/>`, // ponte / horizonte
};

function tileMoveClasses(n) {
  const now = Date.now();
  const classes = [];
  for (const [teamId, eff] of Object.entries(boardMoveEffects)) {
    if (!eff || now > eff.until) continue;
    const min = Math.min(eff.from, eff.to);
    const max = Math.max(eff.from, eff.to);
    if (n === eff.to) classes.push("is-landed");
    else if (n >= min && n <= max) classes.push("is-trail");
  }
  return classes.join(" ");
}

function pawnMoveClass(teamId, n) {
  const eff = boardMoveEffects[teamId];
  if (!eff || Date.now() > eff.until || eff.to !== n) return "";
  return "is-arriving";
}

function recordBoardMove(room) {
  if (!room?.positions) return;
  if (!lastBoardPositions || lastBoardPositions.code !== room.code) {
    lastBoardPositions = {
      code: room.code,
      leoes: room.positions.leoes,
      panteras: room.positions.panteras,
    };
    boardMoveEffects = {};
    return;
  }
  const now = Date.now();
  for (const teamId of ["leoes", "panteras"]) {
    const prev = lastBoardPositions[teamId];
    const next = room.positions[teamId];
    if (typeof prev === "number" && typeof next === "number" && next !== prev) {
      boardMoveEffects[teamId] = { from: prev, to: next, until: now + 1400 };
    }
    lastBoardPositions[teamId] = next;
  }
}

function mobileBoard(room) {
  const teams = getTeams(room);
  const rows = [];
  for (let r = 0; r < 7; r += 1) {
    const start = r * 5 + 1;
    const nums = [start, start + 1, start + 2, start + 3, start + 4];
    const reversed = r % 2 === 1;
    const displayNums = reversed ? [...nums].reverse() : nums;
    const tiles = displayNums.map((n, col) => {
      const tokens = Object.keys(teams)
        .filter((teamId) => room.positions[teamId] === n)
        .map((teamId) => {
          const initial = (teams[teamId].name || teamId).trim().replace(/^Os\s+|^As\s+/i, "").charAt(0).toUpperCase() || "?";
          return `<span class="m-pawn ${teams[teamId].color} ${pawnMoveClass(teamId, n)}" title="${esc(teams[teamId].name)}">${esc(initial)}</span>`;
        })
        .join("");
      const current = Object.keys(teams).includes(room.activeTeamId) && room.positions[room.activeTeamId] === n;
      const parity = n % 2 === 1 ? "tile-blue" : "tile-yellow";
      const isStart = n === 1;
      const isFinish = n === 35;
      const stampSvg = (!isStart && !isFinish && TILE_ICONS[n])
        ? `<svg class="m-tile-stamp" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TILE_ICONS[n]}</svg>`
        : "";
      const isEndOfRow = (!reversed && col === 4) || (reversed && col === 0);
      const arrow = n === 35 ? "" : (isEndOfRow ? "↓" : (reversed ? "←" : "→"));
      const flag = isStart ? `<span class="m-tile-flag">INÍCIO</span>` : (isFinish ? `<span class="m-tile-flag is-finish">META</span>` : "");
      return `<div class="m-tile ${parity} ${current ? "current" : ""} ${isStart ? "is-start" : ""} ${isFinish ? "is-finish" : ""} ${tileMoveClasses(n)}" style="--tile-step:${n}" aria-label="Casa ${n}${isStart ? " início" : isFinish ? " meta" : ""}">
        <span class="m-tile-num">${String(n).padStart(2, "0")}</span>
        ${flag}
        ${stampSvg}
        ${arrow ? `<span class="m-tile-arrow" aria-hidden="true">${arrow}</span>` : ""}
        <span class="m-pawn-rack">${tokens}</span>
      </div>`;
    }).join("");
    rows.push(`<div class="m-board-row">${tiles}</div>`);
  }
  return `<div class="mobile-board-track" aria-label="Trilha mobile 35 casas">${rows.join("")}</div>`;
}

function board(room) {
  const teams = getTeams(room);
  const tilesHtml = BOARD_PATH.map(([n, col, row]) => {
    const tokens = Object.keys(teams)
      .filter((teamId) => room.positions[teamId] === n)
      .map((teamId) => {
        const initial = (teams[teamId].name || teamId).trim().replace(/^Os\s+|^As\s+/i, "").charAt(0).toUpperCase() || "?";
        return `<span class="pawn ${teams[teamId].color} ${pawnMoveClass(teamId, n)}" title="${esc(teams[teamId].name)}">${esc(initial)}</span>`;
      })
      .join("");
    const current = Object.keys(teams).includes(room.activeTeamId) && room.positions[room.activeTeamId] === n;
    const parity = n % 2 === 1 ? "tile-blue" : "tile-yellow";
    const isStart = n === 1;
    const isFinish = n === 35;
    const stampSvg = (!isStart && !isFinish && TILE_ICONS[n])
      ? `<svg class="tile-stamp" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TILE_ICONS[n]}</svg>`
      : "";
    const centerLabel = isStart
      ? `<span class="tile-center-label">INÍCIO</span>`
      : isFinish
        ? `<span class="tile-center-label">${icon("trophy", 12)}<span>META</span></span>`
        : "";
    return `<div class="board-tile ${parity} ${current ? "current" : ""} ${isStart ? "is-start" : ""} ${isFinish ? "finish is-finish" : ""} ${tileMoveClasses(n)}" style="grid-column:${col + 1};grid-row:${row + 1};--tile-step:${n}" aria-label="Casa ${n}${isStart ? " início" : isFinish ? " meta" : ""}">
      <span class="tile-num">${String(n).padStart(2, "0")}</span>
      ${stampSvg}
      ${centerLabel}
      <span class="pawn-rack">${tokens}</span>
    </div>`;
  }).join("");
  return `<div class="classic-board-rail">
    <div class="board-wing left-wing" aria-hidden="true"><span>TRINTINHA</span></div>
    <div class="board-wing right-wing" aria-hidden="true"><span>TRINTINHA</span></div>
    ${tilesHtml}
  </div>`;
}

function interactiveCardMarkup(room) {
  const words = room.words || [];
  const checked = room.checked || [false, false, false, false, false];
  const color = room.cardColor || (room.positions[room.activeTeamId] % 2 === 1 ? "blue" : "yellow");
  const doneCount = checked.filter(Boolean).length;
  const langBadge = room.cardLang ? `<span class="card-lang-badge">${esc(room.cardLang.toUpperCase())}</span>` : "";
  return `
    <article class="mobile-card card-enter ${color}">
      <div class="row space-between">
        <span class="card-top-label">Carta ${color === "blue" ? "azul" : "amarela"} · ${esc(deckLabel(room.deckId))}${langBadge}</span>
        <span class="mono card-progress-pill">${doneCount}/5 acertadas</span>
      </div>
      <div class="word-toggle-list" role="group" aria-label="Palavras da carta">
        ${words.map((word, index) => `
          <button type="button" class="word-toggle ${checked[index] ? "checked" : ""}" data-action="toggle-word" data-index="${index}" aria-pressed="${Boolean(checked[index])}">
            <span class="word-index">${String(index + 1).padStart(2, "0")}</span>
            <span class="word-text">${esc(word)}</span>
            <span class="word-mark">${checked[index] ? icon("check", 16) : ""}</span>
          </button>`).join("")}
      </div>
    </article>`;
}

function hostTopbar(room) {
  return `<header class="topbar">${logo()}<nav class="nav"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a>${soundButton()}${sseBadge()}<span class="mono">${esc(room.code)}</span></nav><div class="mobile-header-actions"><span class="mono mobile-room-code">${esc(room.code)}</span>${soundButton()}${sseBadge()}</div></header>`;
}

function hostTurnReady(room) {
  const teams = getTeams(room);
  const team = teams[room.activeTeamId];
  const color = room.cardColor || (room.positions[room.activeTeamId] % 2 === 1 ? "blue" : "yellow");
  const isHostDescriber = Boolean(room.isActivePlayer);
  return `<div class="shell">${hostTopbar(room)}
    <section class="room-page board-layout">
      <div><div class="room-heading"><h1>Percurso da partida</h1><p>Ronda ${String(room.roundNumber).padStart(2, "0")} · Carta ${color === "blue" ? "azul" : "amarela"} (Casa ${room.positions[room.activeTeamId]}).</p></div>
        <article class="panel board-panel"><span class="label-mono">Percurso · 35 casas</span><div class="board-grid">${board(room)}</div></article>
      </div>
      <aside class="panel turn-panel">
        <div class="row space-between"><span class="eyebrow" style="margin:0">Preparar turno</span><span class="${team.color}-text">${esc(team.name)}</span></div>
        <div class="score-mini">${Object.keys(teams).map((id) => `<div class="score-box"><span>${esc(teams[id].name)}</span><strong class="${teams[id].color}-text">${room.positions[id]}</strong></div>`).join("")}</div>
        <h2>É a vez de ${esc(room.activePlayerName)}</h2>
        <p>${isHostDescriber ? "É a tua vez! Afasta a tela dos adversários e abre a carta para iniciar os 30s." : `O relógio de 30s arranca assim que ${esc(room.activePlayerName)} abrir a carta no telemóvel.`}</p>
        <div class="reserved-card">${icon("clock", 20)}<div><strong>30 segundos parados</strong><span>Carta ${color === "blue" ? "azul" : "amarela"} fechada e pronta para abrir.</span></div></div>
        <div class="turn-actions">
          <button class="button button-primary button-wide" data-action="turn-start">${icon("play", 18)}${isHostDescriber ? "Abrir carta (inicia 30s)" : "Abrir turno por aqui"}</button>
          <button class="button button-quiet button-wide" data-action="turn-skip">${icon("skip", 16)}Saltar turno</button>
        </div>
      </aside>
    </section>
    ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}
  </div>`;
}

function hostPlay(room) {
  const teams = getTeams(room);
  const team = teams[room.activeTeamId];
  if (room.status === "paused") {
    return `<div class="shell">${hostTopbar(room)}
      <section class="panel result-panel">
        <p class="eyebrow">Partida pausada · ${esc(team.name)}</p>
        <h1>Fica tudo à espera.</h1>
        <p class="lede" style="font-size:14px">Tempo guardado: <strong class="mono">${formatMs(room.remainingMs)}</strong>. A carta permanece oculta durante a pausa.</p>
        <div class="stack" style="margin-top:20px">
          <button class="button button-primary button-wide" data-action="resume">${icon("play", 18)}Retomar partida</button>
          <button class="button button-quiet button-wide" data-action="turn-skip">${icon("skip", 16)}Saltar este turno</button>
        </div>
      </section>
      <article class="panel board-panel" style="margin-top:16px"><span class="label-mono">Percurso · 35 casas</span><div class="board-grid">${board(room)}</div></article>
      ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}
    </div>`;
  }

  const remaining = currentRemainingMs();
  const label = formatMs(remaining);
  const progress = Math.max(0, Math.min(100, (remaining / (room.turnDurationMs || 30_000)) * 100));
  const isHostDescriber = Boolean(room.isActivePlayer && room.words);

  const cardZone = isHostDescriber
    ? (hostCardRevealed
      ? `<div class="host-card-wrap">${interactiveCardMarkup(room)}<div class="row" style="margin-top:10px;gap:8px"><button class="button button-secondary button-small" style="flex:1" data-action="toggle-host-card">${icon("eyeOff", 15)}Esconder</button><button class="button button-success button-small" style="flex:1" data-action="turn-end">${icon("check", 15)}Concluir ronda</button></div></div>`
      : `<div class="curtain-card"><strong>Carta protegida (é a tua vez)</strong><p>Afasta o ecrã dos colegas e adversários antes de revelar as 5 pistas.</p><button class="button button-primary button-wide" data-action="toggle-host-card">${icon("eye", 18)}Toca para revelar a carta</button></div>`)
    : `<div class="reserved-card">${icon("card", 20)}<div><strong>Carta reservada</strong><span>As palavras aparecem apenas no dispositivo de ${esc(room.activePlayerName)}.</span></div></div>`;

  return `<div class="shell">${hostTopbar(room)}
    <section class="room-page board-layout">
      <div><div class="room-heading"><h1>Percurso da partida</h1><p>Casa 35 vence. O anfitrião acompanha o tempo e o percurso.</p></div>
        <article class="panel board-panel"><span class="label-mono">Percurso · 35 casas</span><div class="board-grid">${board(room)}</div></article>
        <div class="panel panel-elevated score-strip">${Object.keys(teams).map((id) => `<div class="score-team"><span>${esc(teams[id].name)}</span><strong class="${teams[id].color}-text">Casa ${room.positions[id]}</strong></div>`).join("")}<span class="muted">${Math.abs(room.positions.leoes - room.positions.panteras)} casas de diferença</span></div>
      </div>
      <aside class="panel turn-panel">
        <div class="row space-between"><span class="eyebrow" style="margin:0">Ronda ${String(room.roundNumber).padStart(2, "0")}</span><span class="${team.color}-text">${esc(team.name)}</span></div>
        <div class="score-mini">${Object.keys(teams).map((id) => `<div class="score-box"><span>${esc(teams[id].name)}</span><strong class="${teams[id].color}-text">${room.positions[id]}</strong></div>`).join("")}</div>
        <h2>É a vez de ${esc(room.activePlayerName)}</h2><p>${esc(team.name)} está a descrever.</p>
        <div class="clock-box"><span class="row">${icon("clock", 22)}<span class="label-mono">Tempo restante</span></span><strong data-clock>${label}</strong><div class="progress-track"><div class="progress-fill" data-progress style="width:${progress}%"></div></div></div>
        ${cardZone}
        <div class="turn-actions">
          <button class="button button-quiet button-wide" data-action="pause">Pausar partida</button>
          <button class="button button-secondary button-wide button-small" data-action="turn-skip">${icon("skip", 15)}Saltar turno</button>
        </div>
      </aside>
    </section>
    ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}
  </div>`;
}

function hostResult(room) {
  const teams = getTeams(room);
  const summary = room.roundSummary || { correct: room.correct || 0, missed: room.missed ?? 5, total: 5, handicap: null, handicapRolled: false };
  const team = teams[room.activeTeamId];
  const rolled = summary.handicapRolled && summary.handicap !== null;
  const handicapVal = rolled ? summary.handicap : null;
  const roundKey = `${room.code}:${room.roundNumber}:${room.activeTeamId}`;
  const isAnimating = diceAnimState.roundKey === roundKey && (diceAnimState.phase === "spinning" || diceAnimState.phase === "landing");
  const displayVal = isAnimating ? null : handicapVal;
  const projected = displayVal !== null ? Math.max(0, summary.correct - displayVal) : null;
  const confirmDisabled = !rolled || isAnimating;

  return `<div class="shell">${hostTopbar(room)}<section class="panel result-panel">
    <p class="eyebrow">Fim da ronda · ${esc(team.name)}</p><h1>Boa ronda, ${esc(room.activePlayerName)}.</h1>
    <p class="lede" style="font-size:14px">Lança o dado 3D de handicap (0–2) e confirma o avanço na trilha.</p>
    <div class="dice-arena panel panel-elevated">
      <div id="dice-stage-slot" class="dice-stage-slot"></div>
      <div class="dice-arena-status" id="dice-status-text">
        ${isAnimating ? `<span class="dice-rolling-label">A lançar dado…</span>` : (rolled ? `<span>Saiu <strong class="dice-result-num">${handicapVal}</strong> no dado</span>` : `<span class="muted">Pronto para lançar</span>`)}
      </div>
    </div>
    <div class="result-detail"><span>Palavras acertadas</span><strong>${summary.correct} / ${summary.total}</strong></div>
    <div class="result-detail"><span>Não acertadas</span><strong>${summary.missed}</strong></div>
    <p class="label-mono" style="margin-top:20px">Dado de handicap</p>
    <div class="handicap-roll-row">
      <button class="button button-primary" id="btn-roll-handicap" data-action="roll-handicap" ${isAnimating ? "disabled" : ""}>${icon("dice", 18)}${isAnimating ? "A rodar…" : (rolled ? `Voltar a lançar (saiu ${handicapVal})` : "Lançar dado")}</button>
      <div class="handicap-options" role="group" aria-label="Ajuste manual se usarem dado físico">${[0, 1, 2].map((n) => `<button class="handicap-option" data-action="confirm-score-manual" data-value="${n}" title="Usar dado físico: ${n}" aria-pressed="${displayVal === n}" ${isAnimating ? "disabled" : ""}>${n}</button>`).join("")}</div>
    </div>
    <div class="panel panel-elevated result-detail"><span>Avanço de ${esc(team.name)}</span><strong id="dice-projected-text" class="${team.color}-text">${projected !== null ? `${projected} ${projected === 1 ? "casa" : "casas"}` : (isAnimating ? "A calcular…" : "Lança o dado")}</strong></div>
    <button class="button button-primary button-wide" id="btn-confirm-score" style="margin-top:20px" data-action="confirm-score" ${confirmDisabled ? "disabled" : ""}>Confirmar e continuar ${icon("arrow", 17)}</button>
    <p class="helper" style="margin-top:10px;text-align:center">Ou clica em 0, 1 ou 2 acima se estiverem a usar um dado físico.</p>
  </section>
  <article class="panel board-panel" style="margin-top:16px"><span class="label-mono">Percurso · 35 casas</span><div class="board-grid">${board(room)}</div></article>
  ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}</div>`;
}

function hostFinished(room) {
  const teams = getTeams(room);
  const winner = teams[room.winner] || teams.leoes;
  return `<div class="shell">${hostTopbar(room)}<section class="content-page finished-layout">
    <div><p class="eyebrow">Fim da partida · ${esc(room.code)}</p><h1 class="page-title">Vitória de ${esc(winner.name)}!</h1><p class="lede">A casa 35 foi alcançada. Podes começar uma revanche mantendo todas as pessoas e equipas.</p>
      <div class="panel final-score-panel"><h2 class="section-title">Resultado final</h2>${Object.keys(teams).sort((a, b) => room.positions[b] - room.positions[a]).map((id) => `<div class="result-detail"><span class="${teams[id].color}-text">${esc(teams[id].name)}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>
      <div class="row" style="flex-wrap:wrap;gap:12px">
        <button class="button button-primary" data-action="rematch">Nova partida com estas equipas</button>
        <a class="button button-secondary" href="#/create">Nova sala</a>
        <a class="button button-secondary" href="#/home">Início</a>
      </div>
    </div><div class="winner-frame"><img class="winner-image" src="/assets/victory.jpg" alt="Amigos a celebrar a vitória do TRINTINHA"></div></section>
    <article class="panel board-panel" style="margin-top:16px"><span class="label-mono">Percurso final · 35 casas</span><div class="board-grid">${board(room)}</div></article>
    ${dock("room", `#/host/${encodeURIComponent(room.code)}`)}</div>`;
}

function playerTeamPicker(room, code) {
  const teams = getTeams(room);
  return playerShell(`<section class="player-content">
    <p class="eyebrow">Sala ${esc(code)}</p><h1 class="page-title">Escolhe uma equipa</h1><p class="lede">Podes mudar de equipa antes do início.</p>
    <div class="stack">${Object.keys(teams).map((id) => {
      const team = teams[id];
      const members = room.players.filter((p) => p.teamId === id);
      return `<button class="choice-team ${team.color}" data-action="choose-team" data-team="${id}" aria-pressed="${chosenTeam === id}">
        <div class="row space-between"><h2>${esc(team.name)}</h2><span class="muted">${members.length} ${members.length === 1 ? "pessoa" : "pessoas"}</span></div>
        <div class="choice-members">${members.map((person) => `<span class="choice-member">${avatar(person.name, team.color)}${esc(person.name)}</span>`).join("")}</div>
        <div class="team-position"><span class="${team.color}-text">Casa ${room.positions[id]}</span></div>
      </button>`;
    }).join("")}</div>
    <button class="button button-primary button-wide" style="margin-top:20px" data-action="confirm-team" ${chosenTeam ? "" : "disabled"}>Confirmar ${chosenTeam ? esc(teams[chosenTeam].name) : "equipa"}</button>
    <p class="helper" style="text-align:center;margin-top:12px">A equipa pode ser alterada até ao início.</p>
  </section>${dock("room", `#/player/${encodeURIComponent(code)}`)}`);
}

function playerWaiting(room, me) {
  const teams = getTeams(room);
  const team = teams[me.teamId];
  return playerShell(`<section class="player-content">
    <div class="row space-between"><p class="eyebrow" style="margin:0">Sala ${esc(room.code)}</p></div>
    <h1 class="page-title" style="margin-top:18px">Já estás na sala.</h1><p class="lede">A partida começa na tela do anfitrião.</p>
    <article class="panel choice-team ${team.color}" style="min-height:auto;cursor:default">
      <span class="helper">A tua equipa</span><div class="row space-between" style="margin-top:8px"><h2>${esc(team.name)}</h2><span class="${team.color}-text mono">Casa ${room.positions[me.teamId]}</span></div>
    </article>
    <section class="member-list"><h3>Pessoas nesta sala</h3>${room.players.map((person) => `<div class="member-row"><div class="avatar-wrap">${avatar(person.name, person.teamId ? teams[person.teamId].color : "")}${onlineDot(person.online)}</div><span>${esc(person.name)}${person.id === me.id ? " <span class='muted'>(tu)</span>" : ""}</span><span class="muted">${person.teamId ? esc(teams[person.teamId].name) : "Sem equipa"}</span></div>`).join("")}</section>
    <div class="waiting-box">${icon("clock", 19)}<div><strong>A aguardar o anfitrião</strong><p>O teu turno aparece aqui quando a partida começar.</p></div></div>
    <button class="button button-secondary button-wide" style="margin-top:14px" data-action="change-team">Trocar de equipa</button>
  </section>${dock("room", `#/player/${encodeURIComponent(room.code)}`)}`);
}

function playerBoardDrawerMarkup(room) {
  return `<div class="player-board-inline panel">
    <div class="row space-between" style="margin-bottom:10px">
      <span class="label-mono">Tabuleiro · 35 casas</span>
    </div>
    <div class="board-grid">${board(room)}</div>
  </div>`;
}

function playerInGame(room, me) {
  const teams = getTeams(room);
  const teamId = me.teamId;
  const team = teams[teamId] || teams.leoes;
  const activeTeam = teams[room.activeTeamId] || teams.leoes;
  const isSameTeam = teamId === room.activeTeamId;
  const href = `#/player/${encodeURIComponent(room.code)}`;

  if (room.status === "finished") {
    const winner = teams[room.winner] || teams.leoes;
    return playerShell(`<section class="player-content"><div class="winner-frame winner-frame-mobile"><img class="winner-image" src="/assets/victory.jpg" alt="Amigos a celebrar a vitória"></div><p class="eyebrow">Partida terminada</p><h1 class="page-title">${esc(winner.name)} venceu!</h1><div class="phone-score-list">${Object.keys(teams).map((id) => `<div class="phone-score-row"><span class="${teams[id].color}-text">${esc(teams[id].name)}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>${playerBoardDrawerMarkup(room)}<p class="helper" style="text-align:center">Se o anfitrião iniciar revanche, voltas automaticamente à sala.</p><a class="button button-secondary button-wide" style="margin-top:12px" href="#/home">Voltar ao início</a></section>${dock("room", href)}`);
  }

  if (room.status === "turnReady") {
    if (room.isActivePlayer) {
      const color = room.cardColor || (room.positions[room.activeTeamId] % 2 === 1 ? "blue" : "yellow");
      return playerShell(`<section class="player-content">
        <p class="eyebrow">Ronda ${String(room.roundNumber).padStart(2, "0")} · É a tua vez</p>
        <h1 class="page-title">Prepara-te, ${esc(me.name)}!</h1>
        <p class="lede">Carta <strong>${color === "blue" ? "azul" : "amarela"}</strong> pronta. O relógio de 30s só arranca quando tocares no botão.</p>
        <button class="button button-primary button-wide" data-action="turn-start">${icon("play", 18)}Abrir carta (inicia 30s)</button>
        <p class="card-privacy" style="margin-top:16px">Certifica-te de que ninguém está a olhar para o teu ecrã.</p>
        ${playerBoardDrawerMarkup(room)}
      </section>${dock("room", href)}`);
    }
    return playerShell(`<section class="player-content">
      <p class="eyebrow">Ronda ${String(room.roundNumber).padStart(2, "0")}</p>
      <h1 class="page-title">${isSameTeam ? "Prepara-te para adivinhar!" : "A equipa adversária prepara-se."}</h1>
      <p class="lede">${isSameTeam ? `${esc(room.activePlayerName)} vai descrever para a tua equipa assim que tocar em começar.` : `${esc(room.activePlayerName)} (${esc(activeTeam.name)}) vai jogar a seguir.`}</p>
      <div class="phone-score-list">${Object.keys(teams).map((id) => `<div class="phone-score-row"><span class="${teams[id].color}-text">${esc(teams[id].name)}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>
      ${playerBoardDrawerMarkup(room)}
    </section>${dock("room", href)}`);
  }

  if (room.status === "roundResult" || room.status === "paused") {
    const waitingText = room.status === "paused" ? "A partida está pausada" : "Fim da ronda";
    return playerShell(`<section class="player-content"><p class="eyebrow">Sala ${esc(room.code)}</p><h1 class="page-title">${waitingText}.</h1><p class="lede">${room.status === "paused" ? "O tempo está guardado. Aguarda o anfitrião retomar." : `Acertos: ${room.roundSummary?.correct ?? 0}/5. A aguardar o dado de handicap.`}</p><div class="waiting-box">${icon("clock", 19)}<div><strong>${esc(activeTeam.name)}</strong><p>${esc(room.activePlayerName || "Próximo jogador")}</p></div></div><div class="phone-score-list">${Object.keys(teams).map((id) => `<div class="phone-score-row"><span class="${teams[id].color}-text">${esc(teams[id].name)}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>${playerBoardDrawerMarkup(room)}</section>${dock("room", href)}`);
  }

  if (!room.isActivePlayer) {
    const label = formatMs(currentRemainingMs());
    const progress = Math.max(0, Math.min(100, (currentRemainingMs() / (room.turnDurationMs || 30_000)) * 100));
    return playerShell(`<section class="player-content">
      <div class="row space-between"><span class="eyebrow" style="margin:0">${isSameTeam ? "A tua equipa joga" : "Equipa adversária"}</span></div>
      <h1 class="page-title" style="margin-top:18px">${isSameTeam ? "Adivinha as pistas!" : "Observa e aguarda a tua vez."}</h1>
      <p class="lede">${isSameTeam ? `Ouve ${esc(room.activePlayerName)} e grita as respostas antes de o tempo acabar!` : `A equipa ${esc(activeTeam.name)} está a tentar acertar as 5 pistas.`}</p>
      <div class="row" style="margin:22px 0">${avatar(room.activePlayerName, activeTeam.color)}<div><strong>${esc(room.activePlayerName)}</strong><div class="${activeTeam.color}-text" style="font-size:12px;margin-top:3px">${esc(activeTeam.name)} · a descrever</div></div></div>
      <div class="mobile-clock"><span class="label-mono">Tempo da ronda</span><strong data-clock>${label}</strong><div class="progress-track"><div class="progress-fill" data-progress style="width:${progress}%;background:${activeTeam.hex}"></div></div></div>
      <div class="phone-score-list">${Object.keys(teams).map((id) => `<div class="phone-score-row"><span class="${teams[id].color}-text">${esc(teams[id].name)}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>
      ${playerBoardDrawerMarkup(room)}
    </section>${dock("room", href)}`);
  }

  const label = formatMs(currentRemainingMs());
  return playerShell(`<section class="player-content">
    <div class="row space-between"><span class="eyebrow" style="margin:0">Ronda ${String(room.roundNumber).padStart(2, "0")}</span><span class="${team.color}-text" style="font-size:12px;font-weight:700">${esc(team.name)}</span></div>
    <h1 class="page-title" style="margin-top:14px">É a tua vez, ${esc(me.name)}.</h1>
    <div class="mobile-clock row space-between" style="margin:14px 0;padding:12px 15px"><span class="row">${icon("clock", 20)}<strong data-clock style="display:inline;margin:0;font:500 24px var(--mono)">${label}</strong></span><span class="helper">toca nas acertadas</span></div>
    ${interactiveCardMarkup(room)}
    <p class="card-privacy">Só tu vês estas palavras. Marca ou desmarca em qualquer ordem.</p>
    <button class="button button-success button-wide" data-action="turn-end">${icon("check", 18)}Concluir ronda</button>
    ${playerBoardDrawerMarkup(room)}
  </section>${dock("room", href)}`);
}

function hostView(room) {
  if (room.status === "lobby") return hostLobby(room);
  if (room.status === "turnReady") return hostTurnReady(room);
  if (room.status === "roundResult") return hostResult(room);
  if (room.status === "finished") return hostFinished(room);
  return hostPlay(room);
}

function playerView(room) {
  const me = room.myPlayer;
  if (!me) {
    return playerShell(`<section class="player-content"><p class="eyebrow">Ligação</p><h1 class="page-title">Não encontrámos o teu lugar.</h1><p class="lede">Podes ter sido removido ou a sala reiniciou. Volta a entrar com o código.</p><a class="button button-primary button-wide" href="#/join">Voltar a entrar</a></section>`);
  }
  if (room.status === "lobby" && !me.teamId) return playerTeamPicker(room, room.code);
  if (room.status === "lobby") return playerWaiting(room, me);
  return playerInGame(room, me);
}

function updateClock() {
  const clock = document.querySelector("[data-clock]");
  const bar = document.querySelector("[data-progress]");
  if (!clock) return;
  const remaining = currentRemainingMs();
  const seconds = Math.ceil(remaining / 1000);
  const urgent = clockRunning && seconds > 0 && seconds <= 5;
  clock.textContent = formatMs(remaining);
  const clockWrap = clock.closest(".clock-box, .mobile-clock");
  if (clockWrap) clockWrap.classList.toggle("is-urgent", urgent);
  if (bar) {
    const total = currentRoom?.turnDurationMs || 30_000;
    bar.style.width = `${Math.max(0, Math.min(100, (remaining / total) * 100))}%`;
  }
  if (urgent && seconds !== lastBeepSecond) {
    lastBeepSecond = seconds;
    beep(seconds === 1 ? 1040 : 780, 0.06, 0.05);
  }
}

function destroyDiceStage() {
  if (diceInstance) {
    try { diceInstance.destroy(); } catch {}
    diceInstance = null;
  }
  diceStageEl = null;
}

function mountOrReuseDiceStage(room) {
  const slot = document.getElementById("dice-stage-slot");
  if (!slot || !window.TrintinhaDice?.mount) return;
  const roundKey = `${room.code}:${room.roundNumber}:${room.activeTeamId}`;
  const summary = room.roundSummary || {};
  const val = summary.handicapRolled && summary.handicap !== null ? summary.handicap : null;

  if (diceStageEl && diceInstance) {
    slot.replaceWith(diceStageEl);
    if (diceAnimState.roundKey !== roundKey) {
      diceAnimState = { phase: val !== null ? "settled" : "idle", value: val, roundKey };
      diceInstance.setStatic(val);
    }
    return;
  }

  diceStageEl = document.createElement("div");
  diceStageEl.id = "dice-stage-slot";
  diceStageEl.className = "dice-stage-slot";
  slot.replaceWith(diceStageEl);
  diceAnimState = { phase: val !== null ? "settled" : "idle", value: val, roundKey };
  diceInstance = window.TrintinhaDice.mount(diceStageEl, { value: val });
}

function renderRoomState(room, role) {
  const turnKey = `${room.roundNumber}:${room.activePlayerName || ""}:${room.status}`;
  if (turnKey !== hostCardTurnKey) {
    if (room.status !== "playing") hostCardRevealed = false;
    hostCardTurnKey = turnKey;
  }
  if (room.status !== "lobby" && lobbySettingsDraft?.code === room.code) {
    lobbySettingsDraft = null;
  }

  // Preserve active 3D dice stage during SSE/WS updates
  const roundKey = `${room.code}:${room.roundNumber}:${room.activeTeamId}`;
  if (role === "host" && room.status === "roundResult" && diceAnimState.roundKey === roundKey && (diceAnimState.phase === "spinning" || diceAnimState.phase === "landing")) {
    recordBoardMove(room);
  syncClockAnchor(room);
    return;
  }

  const activeEl = document.activeElement;
  const focusId = activeEl && app.contains(activeEl) && ["team-leoes-name", "team-panteras-name", "lobby-deck-select", "lobby-practice"].includes(activeEl.id)
    ? activeEl.id
    : null;
  const selStart = focusId && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
  const selEnd = focusId && typeof activeEl.selectionEnd === "number" ? activeEl.selectionEnd : null;

  if (!(role === "host" && room.status === "roundResult")) {
    destroyDiceStage();
  }

  recordBoardMove(room);
  syncClockAnchor(room);
  app.innerHTML = role === "host" ? hostView(room) : playerView(room);

  if (role === "host" && room.status === "roundResult") {
    mountOrReuseDiceStage(room);
  }

  if (focusId) {
    const restored = document.getElementById(focusId);
    if (restored) {
      restored.focus();
      if (selStart !== null && selEnd !== null && typeof restored.setSelectionRange === "function") {
        restored.setSelectionRange(selStart, selEnd);
      }
    }
  }
  updateClock();
}

function closeRoomStream() {
  currentStreamKey = "";
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  wsReconnectAttempt = 0;
  if (roomStream) {
    try {
      roomStream.close();
    } catch {}
    roomStream = null;
  }
  sseStatus = "idle";
}

function updateReconnectingBadge() {
  if (!currentRoom) return;
  const badge = document.querySelector(".sse-badge");
  if (badge) {
    badge.className = "sse-badge sse-warn";
    const span = badge.querySelector("span");
    if (span) span.textContent = "A reconectar…";
  }
}

function openRoomStream(code, session) {
  const key = `${session.role}:${code}:${session.id}`;
  if (currentStreamKey === key && roomStream) return;
  closeRoomStream();
  currentStreamKey = key;
  sseStatus = "reconnecting";

  if (serverInfo?.transport === "ws") {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${location.host}/api/rooms/${encodeURIComponent(code)}/ws`;

    const connectWs = () => {
      if (currentStreamKey !== key) return;
      const ws = new WebSocket(wsUrl);
      roomStream = ws;

      ws.onopen = () => {
        if (currentStreamKey !== key) return;
        wsReconnectAttempt = 0;
        const authPayload = session.role === "host"
          ? { type: "auth", hostId: session.id }
          : { type: "auth", playerId: session.id };
        ws.send(JSON.stringify(authPayload));
      };

      ws.onmessage = (event) => {
        if (currentStreamKey !== key) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.type === "state" && msg.room) {
          sseStatus = "connected";
          currentRoom = msg.room;
          renderRoomState(currentRoom, session.role);
        } else if (msg.type === "error" && msg.error) {
          showToast(msg.error);
        }
      };

      ws.onerror = () => {
        if (currentStreamKey !== key) return;
        sseStatus = "reconnecting";
        updateReconnectingBadge();
      };

      ws.onclose = (event) => {
        if (currentStreamKey !== key) return;
        roomStream = null;
        if (event.code === 4404 || event.code === 4410) {
          sseStatus = "idle";
          return;
        }
        sseStatus = "reconnecting";
        updateReconnectingBadge();
        const delay = Math.min(10_000, 1000 * 2 ** wsReconnectAttempt);
        wsReconnectAttempt += 1;
        wsReconnectTimer = setTimeout(() => {
          wsReconnectTimer = null;
          connectWs();
        }, delay);
      };
    };

    connectWs();
    return;
  }

  const query = session.role === "host"
    ? `hostId=${encodeURIComponent(session.id)}`
    : `playerId=${encodeURIComponent(session.id)}`;
  roomStream = new EventSource(`/api/rooms/${encodeURIComponent(code)}/events?${query}`);
  roomStream.onopen = () => {
    if (currentStreamKey !== key) return;
    sseStatus = "connected";
    if (currentRoom) renderRoomState(currentRoom, session.role);
  };
  roomStream.addEventListener("state", (event) => {
    if (currentStreamKey !== key) return;
    sseStatus = "connected";
    currentRoom = JSON.parse(event.data);
    renderRoomState(currentRoom, session.role);
  });
  roomStream.onerror = () => {
    if (currentStreamKey !== key) return;
    sseStatus = "reconnecting";
    updateReconnectingBadge();
  };
}

async function openRoom(role, code) {
  const norm = String(code || "").toUpperCase();
  const session = loadSession(norm);
  if (!session || session.role !== role || !session.id) {
    closeRoomStream();
    app.innerHTML = shell(`<section class="panel form-card"><p class="eyebrow">Sessão necessária</p><h1 class="page-title">Sem acesso a ${esc(norm)}.</h1><p class="lede" style="font-size:14px">Não encontrámos a tua sessão neste dispositivo. Entra novamente com o código da sala.</p><a class="button button-primary button-wide" href="#/join/${encodeURIComponent(norm)}">Entrar na sala</a></section>`);
    return;
  }

  currentRole = role;
  currentCode = norm;
  app.innerHTML = `<div class="loading">A ligar à sala…</div>`;
  try {
    await loadServerInfo();
    currentRoom = await api(`/api/rooms/${encodeURIComponent(norm)}`, {
      headers: authHeaders(session),
    });
    if (role === "host" && !currentRoom.isHost) throw new Error("Não tens acesso de anfitrião a esta sala.");
    if (role === "player" && !currentRoom.myPlayer) throw new Error("Não encontrámos o teu lugar nesta sala.");
    renderRoomState(currentRoom, role);
    openRoomStream(norm, session);
  } catch (error) {
    closeRoomStream();
    app.innerHTML = shell(`<section class="panel form-card"><p class="eyebrow">Ligação à sala</p><h1 class="page-title">Não foi possível entrar.</h1><p class="lede" style="font-size:14px">${esc(error.message)}</p><a class="button button-primary button-wide" href="#/home">Voltar ao início</a></section>`);
  }
}

async function render() {
  const [route, code, extra] = routeParts();

  if (route === "claim" && code && extra) {
    const norm = String(code).toUpperCase();
    saveSession(norm, "player", extra);
    history.replaceState(null, "", `#/player/${encodeURIComponent(norm)}`);
    await openRoom("player", norm);
    return;
  }

  if (route === "host" || route === "player") {
    await openRoom(route, code);
    return;
  }

  closeRoomStream();
  currentRoom = null;
  currentRole = null;
  currentCode = null;

  if (!route || route === "home") app.innerHTML = homePage();
  else if (route === "create") app.innerHTML = createPage();
  else if (route === "join") app.innerHTML = joinPage(code || "");
  else if (route === "rules" || route === "room-help") app.innerHTML = rulesPage();
  else if (route === "decks") app.innerHTML = await decksPage();
  else app.innerHTML = homePage();
}

async function postRoom(code, action, payload = {}) {
  const session = loadSession(code);
  return api(`/api/rooms/${encodeURIComponent(code)}/${action}`, {
    method: "POST",
    headers: authHeaders(session),
    body: JSON.stringify(payload),
  });
}

function normalizeCode(value) {
  const clean = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.startsWith("TR") ? `TR-${clean.slice(2)}` : `TR-${clean}`;
}

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    if (form.id === "create-form") {
      const hostPlays = Boolean(values.get("hostPlays"));
      const deckId = String(values.get("deckId") || DEFAULT_DECK_ID);
      const result = await api("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ hostName: values.get("hostName"), hostPlays, deckId }),
      });
      saveSession(result.room.code, "host", result.hostId);
      navigate(`host/${encodeURIComponent(result.room.code)}`);
    } else if (form.id === "join-form") {
      const codeValue = normalizeCode(values.get("code"));
      if (!/^TR-\d{4}$/.test(codeValue)) throw new Error("O código da sala deve ter quatro dígitos.");
      const result = await postRoom(codeValue, "join", { name: values.get("name") });
      saveSession(codeValue, "player", result.playerId);
      navigate(`player/${encodeURIComponent(codeValue)}`);
    }
  } catch (error) {
    showToast(error.message);
    if (submit) submit.disabled = false;
  }
});

function captureLobbySettingsDraft() {
  if (!currentCode || !currentRoom || currentRoom.status !== "lobby") return;
  const leoesEl = document.querySelector("#team-leoes-name");
  const panterasEl = document.querySelector("#team-panteras-name");
  const deckEl = document.querySelector("#lobby-deck-select");
  const practiceEl = document.querySelector("#lobby-practice");
  if (!leoesEl && !panterasEl && !deckEl && !practiceEl) return;
  lobbySettingsDraft = {
    code: currentCode,
    leoes: leoesEl?.value ?? getTeams(currentRoom).leoes.name,
    panteras: panterasEl?.value ?? getTeams(currentRoom).panteras.name,
    deckId: deckEl?.value ?? currentRoom.deckId,
    practiceMode: practiceEl ? Boolean(practiceEl.checked) : currentRoom.practiceMode,
  };
}

app.addEventListener("input", (event) => {
  const id = event.target?.id;
  if (id === "team-leoes-name" || id === "team-panteras-name") {
    captureLobbySettingsDraft();
  }
});

app.addEventListener("change", async (event) => {
  const target = event.target;
  if (target.id === "lobby-deck-select" || target.id === "lobby-practice") {
    captureLobbySettingsDraft();
    return;
  }
  if (target.dataset?.action === "toggle-host-mode" && currentCode) {
    try {
      await postRoom(currentCode, "host-mode", { hostPlays: target.checked });
      showToast(target.checked ? "Entraste como jogador na sala." : "Modo só ecrã ativado.");
    } catch (error) {
      showToast(error.message);
      target.checked = !target.checked;
    }
  }
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;

  try {
    if (action === "scroll-howto") {
      const target = document.getElementById("como-jogar");
      if (target) target.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (action === "toggle-player-board") {
      showPlayerBoardDrawer = !showPlayerBoardDrawer;
      if (currentRoom) renderRoomState(currentRoom, currentRole);
      return;
    }
    if (action === "toggle-sound") {
      soundEnabled = !soundEnabled;
      localStorage.setItem("trintinha:sound", soundEnabled ? "on" : "off");
      if (soundEnabled) beep(660, 0.06, 0.04);
      if (currentRoom && currentRole) renderRoomState(currentRoom, currentRole);
      else render();
      return;
    }
    if (action === "forget-session") {
      clearSession(button.dataset.code);
      app.innerHTML = homePage();
      return;
    }
    if (action === "switch-deck-view") {
      deckIdView = button.dataset.deck;
      deckCardIndex = 0;
      app.innerHTML = await decksPage();
      return;
    }
    if (action === "next-deck") {
      deckCardIndex += 1;
      app.innerHTML = await decksPage();
      return;
    }
    if (action === "toggle-claim-qr") {
      showClaimQr = !showClaimQr;
      if (currentRoom) renderRoomState(currentRoom, currentRole);
      return;
    }
    if (action === "toggle-lobby-settings") {
      showLobbySettings = !showLobbySettings;
      if (currentRoom) renderRoomState(currentRoom, currentRole);
      return;
    }
    if (action === "copy-claim") {
      if (currentRoom?.hostPlayerId) {
        await copyText(claimUrlFor(currentRoom.code, currentRoom.hostPlayerId));
        showToast("Link do teu lugar copiado. Abre no telemóvel.");
      }
      return;
    }
    if (action === "toggle-host-card") {
      hostCardRevealed = !hostCardRevealed;
      if (currentRoom) renderRoomState(currentRoom, currentRole);
      return;
    }
    if (action === "choose-team") {
      chosenTeam = button.dataset.team;
      const teams = getTeams(currentRoom);
      document.querySelectorAll(".choice-team[data-action='choose-team']").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.team === chosenTeam)));
      const confirm = document.querySelector("[data-action='confirm-team']");
      if (confirm) {
        confirm.disabled = false;
        confirm.textContent = `Confirmar ${teams[chosenTeam].name}`;
      }
      return;
    }
    if (action === "confirm-team") {
      if (!chosenTeam || !currentCode) return;
      button.disabled = true;
      await postRoom(currentCode, "team", { teamId: chosenTeam });
      chosenTeam = null;
      showToast("Equipa confirmada.");
      return;
    }
    if (action === "change-team") {
      if (!currentCode) return;
      await postRoom(currentCode, "team", { teamId: null });
      chosenTeam = null;
      return;
    }
    if (action === "assign-team") {
      if (!currentCode) return;
      await postRoom(currentCode, "team", { playerId: button.dataset.playerId, teamId: button.dataset.team });
      return;
    }
    if (action === "kick-player") {
      if (!currentCode) return;
      await postRoom(currentCode, "kick", { playerId: button.dataset.playerId });
      showToast("Jogador removido da sala.");
      return;
    }
    if (action === "save-settings") {
      if (!currentCode) return;
      const leoes = document.querySelector("#team-leoes-name")?.value;
      const panteras = document.querySelector("#team-panteras-name")?.value;
      const deckId = document.querySelector("#lobby-deck-select")?.value;
      const practiceMode = Boolean(document.querySelector("#lobby-practice")?.checked);
      await postRoom(currentCode, "settings", {
        deckId,
        practiceMode,
        teamNames: { leoes, panteras },
      });
      lobbySettingsDraft = null;
      showLobbySettings = false;
      showToast("Definições guardadas.");
      if (currentRoom) renderRoomState(currentRoom, currentRole);
      return;
    }
    if (action === "copy-room") {
      const link = joinUrlFor(currentRoom.code);
      await copyText(`${currentRoom.code} · ${link}`);
      showToast("Código e ligação copiados.");
      return;
    }
    if (action === "host-start") {
      button.disabled = true;
      await postRoom(currentCode, "start");
      return;
    }
    if (action === "turn-start") {
      ensureAudio();
      hostCardRevealed = true;
      button.disabled = true;
      await postRoom(currentCode, "turn/start");
      return;
    }
    if (action === "toggle-word") {
      await postRoom(currentCode, "toggle-word", { wordIndex: Number(button.dataset.index) });
      return;
    }
    if (action === "turn-end") {
      button.disabled = true;
      await postRoom(currentCode, "turn/end");
      return;
    }
    if (action === "turn-skip") {
      button.disabled = true;
      await postRoom(currentCode, "turn/skip");
      return;
    }
    if (action === "roll-handicap") {
      if (!currentRoom || !currentCode) return;
      const roundKey = `${currentRoom.code}:${currentRoom.roundNumber}:${currentRoom.activeTeamId}`;
      diceAnimState = { phase: "spinning", value: null, roundKey };
      button.disabled = true;
      button.textContent = "A rodar…";
      const confirmBtn = document.getElementById("btn-confirm-score");
      if (confirmBtn) confirmBtn.disabled = true;
      document.querySelectorAll(".handicap-option").forEach((el) => { el.disabled = true; });
      const statusEl = document.getElementById("dice-status-text");
      if (statusEl) statusEl.innerHTML = `<span class="dice-rolling-label">A lançar dado…</span>`;
      const projEl = document.getElementById("dice-projected-text");
      if (projEl) projEl.textContent = "A calcular…";
      ensureAudio();
      playDiceRollSound();
      if (diceInstance) diceInstance.startSpin();
      try {
        const res = await postRoom(currentCode, "roll-handicap");
        const nextRoom = res?.room || res;
        const val = nextRoom?.roundSummary?.handicap ?? 0;
        currentRoom = nextRoom;
        diceAnimState = { phase: "landing", value: val, roundKey };
        if (diceInstance) await diceInstance.landOn(val);
        playDiceLandSound();
        if (navigator.vibrate) navigator.vibrate(40);
        diceAnimState = { phase: "settled", value: val, roundKey };
        renderRoomState(currentRoom, currentRole);
      } catch (err) {
        diceAnimState = { phase: "idle", value: null, roundKey };
        if (diceInstance) diceInstance.setStatic(null);
        if (currentRoom) renderRoomState(currentRoom, currentRole);
        throw err;
      }
      return;
    }
    if (action === "confirm-score") {
      button.disabled = true;
      await postRoom(currentCode, "score");
      return;
    }
    if (action === "confirm-score-manual") {
      if (diceAnimState.phase === "spinning" || diceAnimState.phase === "landing") return;
      button.disabled = true;
      await postRoom(currentCode, "score", { handicap: Number(button.dataset.value) });
      return;
    }
    if (action === "pause") {
      await postRoom(currentCode, "pause");
      return;
    }
    if (action === "resume") {
      await postRoom(currentCode, "resume");
      return;
    }
    if (action === "rematch") {
      button.disabled = true;
      await postRoom(currentCode, "rematch");
      showToast("Nova partida preparada com as mesmas equipas!");
    }
  } catch (error) {
    showToast(error.message);
    if (button.isConnected) button.disabled = false;
  }
});

window.addEventListener("hashchange", () => {
  chosenTeam = null;
  render();
});
window.addEventListener("online", () => showToast("Ligação restabelecida."));
window.addEventListener("offline", () => {
  sseStatus = "idle";
  showToast(isLanMode() ? "Sem ligação à rede local." : "Sem ligação à internet.");
});
setInterval(updateClock, 150);
render();
