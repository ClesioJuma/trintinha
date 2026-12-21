const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const TEAM = {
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
};
let roomStream = null;
let currentRoute = "";
let currentRoom = null;
let chosenTeam = null;
let toastTimer;
let deckCards = [];
let deckCardIndex = 0;
let handicapChoice = 0;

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
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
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

function header() {
  return `<header class="topbar">${logo()}<nav class="nav" aria-label="Navegação principal"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a><span class="locale-tag">PT · MZ</span><a class="button button-primary button-small" href="#/create">Criar sala</a></nav><a class="button button-primary button-small mobile-create" href="#/create">Criar sala</a></header>`;
}

function shell(content) {
  return `<div class="shell">${header()}${content}</div>`;
}

function playerShell(content) {
  return `<div class="player-shell"><header class="player-topbar">${logo()}<span class="mono muted">${esc(currentRoom?.code || "")}</span></header>${content}</div>`;
}

function dock(active = "room", roomHref = "#/home") {
  return `<nav class="mobile-dock" aria-label="Atalhos"><a class="${active === "room" ? "active" : ""}" href="${esc(roomHref)}">${icon("users", 17)}Sala</a><a class="${active === "decks" ? "active" : ""}" href="#/decks">${icon("card", 17)}Baralhos</a><a class="${active === "rules" ? "active" : ""}" href="#/rules">${icon("book", 17)}Regras</a></nav>`;
}

function homePage() {
  return shell(`
    <section class="hero hero-home">
      <div class="hero-copy">
        <div class="hero-edition"><p class="eyebrow">Jogo de equipas · Maputo</p><span class="mono">TRILHA · 01—35</span></div>
        <h1 class="page-title">30 segundos.<br>Cinco pistas.<br>Casa 35.</h1>
        <p class="lede">Descreve sem dizer a palavra. A tua equipa adivinha; cada acerto pode fazê-la avançar pela trilha.</p>
        <div class="hero-actions"><a class="button button-primary" href="#/create">Criar sala</a><a class="button button-secondary" href="#/join">Entrar com código</a></div>
        <div class="host-note">${icon("users", 18)}Anfitrião no computador · jogadores no celular</div>
      </div>
      <div class="hero-art">
        <picture><source media="(max-width: 680px)" srcset="/assets/hero-mobile.svg"><img src="/assets/hero-party.svg" alt="Amigos reunidos para uma noite de jogo"></picture>
        <div class="timer-badge">${icon("clock", 27)}<strong>30s</strong><span>por turno</span></div>
        <div class="image-caption"><span class="eyebrow">O baralho</span><strong>500 cartas · Até 12 jogadores</strong></div>
      </div>
    </section>
    <section class="game-specs" aria-label="Formato do jogo">
      <div class="game-spec"><span class="spec-label">Por turno</span><strong>30<span>s</span></strong></div>
      <div class="game-spec"><span class="spec-label">Pistas na carta</span><strong>05</strong></div>
      <div class="game-spec"><span class="spec-label">Meta da corrida</span><strong>35<span> casas</span></strong></div>
    </section>
    <section class="round-flow">
      <div class="flow-heading"><p class="eyebrow">Ritmo da partida</p><h2>Uma ronda.<br>Três gestos.</h2><p>Sem menus no meio do jogo. Só a equipa, as pistas e o relógio.</p></div>
      <div class="flow-steps">
        <article class="flow-step"><span class="flow-index">01</span><h3>Descreve</h3><p>Dá pistas sem dizer a palavra nem soletrar.</p></article>
        <article class="flow-step"><span class="flow-index">02</span><h3>Adivinha</h3><p>Acerta ou passa antes de o tempo acabar.</p></article>
        <article class="flow-step"><span class="flow-index">03</span><h3>Avança</h3><p>Confirma o resultado e move o peão na trilha.</p></article>
      </div>
    </section>`);
}

function createPage() {
  return shell(`<section class="panel form-card">
    <a class="back-link" href="#/home">${icon("arrow", 17)}Voltar ao início</a>
    <p class="eyebrow">Anfitrião</p><h1 class="page-title">Abre a sala.</h1>
    <p class="lede" style="font-size:14px;margin:9px 0 24px">Escolhe como te vamos chamar. Depois, partilha o código com a equipa.</p>
    <form id="create-form" class="stack">
      <div class="field"><label for="host-name">O teu nome</label><input id="host-name" name="hostName" class="input" placeholder="Ex.: Clésio" maxlength="24" required autocomplete="name"></div>
      <button class="button button-primary button-wide" type="submit">Criar sala ${icon("arrow", 17)}</button>
      <p class="helper">Até 12 jogadores. Para jogar em telemóveis, liga todos os dispositivos à mesma rede Wi-Fi.</p>
    </form>
  </section>`);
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
  </section>`);
}

function rulesPage() {
  const rules = [
    ["01", "Escolhe quem descreve", "A carta aparece apenas no celular da pessoa que está a descrever."],
    ["02", "Dá pistas sem dizer a palavra", "Não vale usar parte da palavra nem soletrar."],
    ["03", "Acerte ou passa", "Cada acerto conta. Passar mantém o ritmo da ronda."],
    ["04", "Avança até à casa 35", "A primeira equipa a chegar ao fim vence."],
  ];
  return shell(`<section class="content-page rules-layout">
    <div class="rules-intro"><p class="eyebrow">Regras da mesa</p><h1 class="page-title">Rápido de explicar.<br>Fácil de querer outra ronda.</h1>
      <p class="lede">A equipa descreve as pistas; os colegas adivinham antes de o tempo acabar.</p>
      <div class="panel panel-elevated rules-clock">${icon("clock", 26)}<strong style="font-size:22px">30 segundos</strong></div>
    </div>
    <div class="rule-list">${rules.map(([n, title, copy]) => `<article class="panel rule-card"><span class="rule-number">${n}</span><div><h3>${title}</h3><p>${copy}</p></div></article>`).join("")}</div>
  </section>`);
}

async function decksPage() {
  try {
    if (!deckCards.length) deckCards = await api("/api/cards");
  } catch (error) {
    return shell(`<section class="content-page"><p class="eyebrow">Baralhos moçambicanos</p><h1 class="page-title">As cartas não carregaram.</h1><p class="lede">${esc(error.message)}</p><a class="button button-secondary" href="#/home">Voltar</a></section>`);
  }
  const first = deckCards[(deckCardIndex * 2) % deckCards.length];
  const second = deckCards[(deckCardIndex * 2 + 1) % deckCards.length];
  const cardMarkup = (card, color) => `<article class="playing-card ${color}"><small>Carta ${color === "blue" ? "azul" : "amarela"} · Baralho internacional</small><ol class="word-list">${card.words.map((word, i) => `<li><span class="word-index">${String(i + 1).padStart(2, "0")}</span><span>${esc(word)}</span></li>`).join("")}</ol></article>`;
  return shell(`<section class="content-page">
    <div class="content-heading"><p class="eyebrow">Baralhos disponíveis</p><h1 class="page-title">Duas cores. Uma cidade inteira.</h1><p class="lede">Cada carta junta cinco pistas para partilhar música, lugares, pessoas e sabores.</p></div>
    <div class="deck-grid">${cardMarkup(first, "blue")}${cardMarkup(second, "yellow")}
      <aside class="deck-feature"><img src="/assets/mozambique-deck.svg" alt="Ilustração de uma praia moçambicana ao pôr do sol"><h3>Uma referência, não um limite</h3><p>As cartas fornecidas estão em inglês. Um baralho privado de cada equipa mantém as palavras longe da tela do anfitrião.</p><div class="panel privacy-note">${icon("book", 18)}<strong>A carta aparece só para quem descreve.</strong></div></aside>
    </div>
    <div class="content-footer"><span class="muted">${deckCards.length} cartas no ficheiro fornecido</span><button class="button button-secondary button-small" data-action="next-deck">Ver outras cartas ${icon("arrow", 16)}</button></div>
  </section>`);
}

function avatar(name, color = "") {
  const initials = String(name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  return `<span class="avatar ${color}" aria-hidden="true">${esc(initials)}</span>`;
}

function teamMembers(room, teamId) {
  return room.players.filter((player) => player.teamId === teamId);
}

function teamCard(room, teamId) {
  const team = TEAM[teamId];
  const players = teamMembers(room, teamId);
  return `<article class="panel team-panel ${team.color}">
    <div class="row space-between"><h2>${team.name}</h2><span class="count">${players.length} ${players.length === 1 ? "jogador" : "jogadores"}</span></div>
    <div class="player-chips">${players.length ? players.map((player) => `<div class="player-chip">${avatar(player.name, team.color)}<span>${esc(player.name)}</span></div>`).join("") : `<span class="muted helper">Aguardando alguém nesta equipa.</span>`}</div>
    <div class="team-position"><span class="${team.color}-text">Casa ${String(room.positions[teamId]).padStart(2, "0")}</span><span class="muted">A equipa pode ser alterada até ao início.</span></div>
  </article>`;
}

function codeDigits(code) {
  return code.slice(-4).split("").map((digit) => `<span class="digit-box">${digit}</span>`).join("");
}

function hostLobby(room, code, hostId) {
  const ready = teamMembers(room, "leoes").length && teamMembers(room, "panteras").length;
  return `<div class="shell"><header class="topbar">${logo()}<nav class="nav"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a><span class="muted">PT · MZ</span><button class="button button-primary button-small" data-action="copy-room">Partilhar sala</button></nav></header>
    <section class="room-page">
      <div class="room-heading"><h1>A sala está pronta.</h1><p>Partilha o código e distribui cores antes de começar.</p></div>
      <div class="lobby-top">
        <article class="panel code-panel"><p class="label-mono">Código da sala</p><div class="row space-between"><strong class="room-code">${esc(room.code)}</strong><button class="button button-icon button-secondary" data-action="copy-room" aria-label="Copiar código">${icon("copy", 21)}</button></div><p class="muted" style="font-size:13px;margin:12px 0 0">Partilha este código com quem vai jogar.</p></article>
        <article class="panel panel-elevated invite-panel"><div class="row" style="align-items:flex-start">${icon("share", 22)}<div><h2>Convida a equipa</h2><p>As pessoas entram no celular e escolhem a sua equipa. Não precisam instalar nada.</p></div></div><div class="invite-meta">Sala privada · 30 segundos por turno · Até 12 jogadores</div></article>
      </div>
      <div class="team-columns">${teamCard(room, "leoes")}${teamCard(room, "panteras")}</div>
      <div class="lobby-bottom"><p><strong>${room.players.length} ${room.players.length === 1 ? "pessoa" : "pessoas"} na sala</strong>${ready ? "Duas equipas já têm jogadores. A partida começa nesta tela." : "Precisa de pelo menos uma pessoa em cada equipa."}</p><button class="button button-primary" data-action="host-start" ${ready ? "" : "disabled"}>${icon("play", 18)}Iniciar partida</button></div>
    </section>
  </div>`;
}

function board(room) {
  let tiles = "";
  for (let n = 1; n <= 35; n += 1) {
    const tokens = Object.keys(TEAM).filter((teamId) => room.positions[teamId] === n).map((teamId) => `<i class="token-dot ${TEAM[teamId].color}" title="${TEAM[teamId].name}"></i>`).join("");
    const current = Object.keys(TEAM).includes(room.activeTeamId) && room.positions[room.activeTeamId] === n;
    tiles += `<div class="board-tile ${current ? "current" : ""} ${n === 35 ? "finish" : ""}"><span>${String(n).padStart(2, "0")}</span><span class="row">${tokens}</span></div>`;
  }
  return tiles;
}

function hostPlay(room) {
  if (room.status === "paused") {
    return `<section class="panel result-panel"><p class="eyebrow">Partida pausada</p><h1>Fica tudo à espera.</h1><p class="lede" style="font-size:14px">O tempo restante está guardado. Retoma quando a equipa estiver pronta.</p><button class="button button-primary button-wide" data-action="resume">${icon("play", 18)}Retomar partida</button></section>`;
  }
  const team = TEAM[room.activeTeamId];
  const remaining = Math.ceil(room.remainingMs / 1000);
  const label = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
  const progress = Math.max(0, Math.min(100, room.remainingMs / 300));
  return `<div class="shell"><header class="topbar">${logo()}<nav class="nav"><a href="#/rules">Como jogar</a><a href="#/decks">Baralhos</a><span class="muted">${icon("wifi", 17)} Ligação estável</span><span class="mono">${esc(room.code)}</span></nav></header>
    <section class="room-page board-layout">
      <div><div class="room-heading"><h1>Percurso da partida</h1><p>Casa 35 vence. O anfitrião acompanha o tempo e o percurso.</p></div>
        <article class="panel board-panel"><span class="label-mono">Percurso · 35 casas</span><div class="board-grid">${board(room)}</div></article>
        <div class="panel panel-elevated score-strip">${Object.keys(TEAM).map((id) => `<div class="score-team"><span>${TEAM[id].name}</span><strong class="${TEAM[id].color}-text">Casa ${room.positions[id]}</strong></div>`).join("")}<span class="muted">${Math.abs(room.positions.leoes - room.positions.panteras)} casas de diferença</span></div>
      </div>
      <aside class="panel turn-panel">
        <div class="row space-between"><span class="eyebrow" style="margin:0">Ronda ${String(room.roundNumber).padStart(2, "0")}</span><span class="${team.color}-text">${team.name}</span></div>
        <div class="score-mini">${Object.keys(TEAM).map((id) => `<div class="score-box"><span>${TEAM[id].name}</span><strong class="${TEAM[id].color}-text">${room.positions[id]}</strong></div>`).join("")}</div>
        <h2>É a vez de ${esc(room.activePlayerName)}</h2><p>${team.name} descreve pelo celular.</p>
        <div class="clock-box"><span class="row">${icon("clock", 22)}<span class="label-mono">Tempo restante</span></span><strong data-clock data-deadline="${room.deadline || ""}">${label}</strong><div class="progress-track"><div class="progress-fill" data-progress style="width:${progress}%"></div></div></div>
        <div class="reserved-card">${icon("card", 20)}<div><strong>Carta reservada</strong><span>As palavras aparecem apenas no celular de quem está a descrever.</span></div></div>
        <div class="turn-actions"><button class="button button-quiet button-wide" data-action="pause">Pausar partida</button></div>
      </aside>
    </section>
  </div>`;
}

function hostResult(room) {
  const turn = room.lastTurn || { teamId: room.activeTeamId, playerName: room.activePlayerName, correct: room.correct, passed: room.passed };
  const team = TEAM[turn.teamId];
  const projected = Math.max(0, turn.correct - handicapChoice);
  return `<div class="shell">${header()}<section class="panel result-panel">
    <p class="eyebrow">Fim da ronda · ${team.name}</p><h1>Boa ronda, ${esc(turn.playerName)}.</h1>
    <p class="lede" style="font-size:14px">Confirma os acertos, lança o dado de handicap e avança a equipa no percurso.</p>
    <div class="result-detail"><span>Palavras acertadas</span><strong>${turn.correct}</strong></div><div class="result-detail"><span>Palavras passadas</span><strong>${turn.passed}</strong></div>
    <p class="label-mono" style="margin-top:24px">Dado de handicap</p><div class="handicap-options" role="group" aria-label="Dado de handicap">${[0, 1, 2].map((n) => `<button class="handicap-option" data-action="handicap" data-value="${n}" aria-pressed="${handicapChoice === n}">${n} · ${n === 0 ? "sem desconto" : `${n} ${n === 1 ? "casa" : "casas"}`}</button>`).join("")}</div>
    <div class="panel panel-elevated result-detail"><span>Avanço de ${team.name}</span><strong class="${team.color}-text">${projected} ${projected === 1 ? "casa" : "casas"}</strong></div>
    <button class="button button-primary button-wide" style="margin-top:20px" data-action="confirm-score">Confirmar e continuar ${icon("arrow", 17)}</button>
  </section></div>`;
}

function hostFinished(room) {
  const winner = TEAM[room.winner];
  return `<div class="shell">${header()}<section class="content-page finished-layout">
    <div><p class="eyebrow">Fim da partida · ${esc(room.code)}</p><h1 class="page-title">Vitória de ${winner.name}!</h1><p class="lede">A casa 35 foi alcançada. Partilha o resultado e prepara a próxima noite de jogo.</p>
      <div class="panel result-panel" style="margin:28px 0;padding:24px"><h2 class="section-title">Resultado final</h2>${Object.keys(TEAM).sort((a,b)=>room.positions[b]-room.positions[a]).map((id)=>`<div class="result-detail"><span class="${TEAM[id].color}-text">${TEAM[id].name}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>
      <a class="button button-primary" href="#/create">Jogar outra partida</a> <a class="button button-secondary" href="#/home">Voltar ao início</a>
    </div><img class="winner-image" style="height:440px" src="/assets/victory.svg" alt="Amigos a celebrar a vitória"></section></div>`;
}

function playersFor(room, teamId) {
  return room.players.filter((player) => player.teamId === teamId);
}

function playerTeamPicker(room, code, playerId) {
  return playerShell(`<section class="player-content">
    <p class="eyebrow">Sala ${esc(code)}</p><h1 class="page-title">Escolhe uma equipa</h1><p class="lede">Podes mudar de equipa antes do início.</p>
    <div class="stack">${Object.keys(TEAM).map((id) => {
      const team = TEAM[id];
      const members = playersFor(room, id);
      return `<button class="choice-team ${team.color}" data-action="choose-team" data-team="${id}" aria-pressed="${chosenTeam === id}">
        <div class="row space-between"><h2>${team.name}</h2><span class="muted">${members.length} ${members.length === 1 ? "pessoa" : "pessoas"}</span></div>
        <div class="choice-members">${members.map((person) => `<span class="choice-member">${avatar(person.name, team.color)}${esc(person.name)}</span>`).join("")}</div>
        <div class="team-position"><span class="${team.color}-text">Casa ${room.positions[id]}</span></div>
      </button>`;
    }).join("")}</div>
    <button class="button button-primary button-wide" style="margin-top:20px" data-action="confirm-team" ${chosenTeam ? "" : "disabled"}>Confirmar ${chosenTeam ? TEAM[chosenTeam].name : "equipa"}</button>
    <p class="helper" style="text-align:center;margin-top:12px">A equipa pode ser alterada até ao início.</p>
  </section>`);
}

function playerWaiting(room, me, playerId) {
  const team = TEAM[me.teamId];
  return playerShell(`<section class="player-content">
    <div class="row space-between"><p class="eyebrow" style="margin:0">Sala ${esc(room.code)}</p>${icon("wifi", 19)}</div>
    <h1 class="page-title" style="margin-top:24px">Já estás na sala.</h1><p class="lede">A partida começa na tela do anfitrião.</p>
    <article class="panel choice-team ${team.color}" style="min-height:auto;cursor:default">
      <span class="helper">A tua equipa</span><div class="row space-between" style="margin-top:8px"><h2>${team.name}</h2><span class="${team.color}-text mono">Casa ${room.positions[me.teamId]}</span></div>
    </article>
    <section class="member-list"><h3>Pessoas nesta sala</h3>${room.players.map((person) => `<div class="member-row">${avatar(person.name, person.teamId ? TEAM[person.teamId].color : "")}<span>${esc(person.name)}${person.id === playerId ? " <span class='muted'>(tu)</span>" : ""}</span><span class="muted">${person.teamId ? TEAM[person.teamId].name : "A escolher…"}</span></div>`).join("")}</section>
    <div class="waiting-box">${icon("clock", 19)}<div><strong>A aguardar o anfitrião</strong><p>O teu turno aparece aqui quando a partida começar.</p></div></div>
    <button class="button button-secondary button-wide" style="margin-top:14px" data-action="change-team">Trocar de equipa</button>
  </section>${dock("room", playerRoomHref(room.code, playerId))}`);
}

function playerRoomHref(code, playerId) {
  return `#/player/${encodeURIComponent(code)}/${encodeURIComponent(playerId)}`;
}

function playerInGame(room, me, playerId) {
  const teamId = me.teamId;
  const team = TEAM[teamId];
  const isActive = room.isActivePlayer && room.status === "playing";
  if (room.status === "finished") {
    const winner = TEAM[room.winner];
    return playerShell(`<section class="player-content"><img class="winner-image" src="/assets/victory.svg" alt=""><p class="eyebrow">Partida terminada</p><h1 class="page-title">${winner.name} venceu!</h1><div class="phone-score-list">${Object.keys(TEAM).map((id)=>`<div class="phone-score-row"><span class="${TEAM[id].color}-text">${TEAM[id].name}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div><a class="button button-primary button-wide" href="#/home">Voltar ao início</a></section>`);
  }
  if (room.status === "roundResult" || room.status === "paused") {
    const waitingText = room.status === "paused" ? "A partida está pausada" : "A aguardar o anfitrião";
    return playerShell(`<section class="player-content"><p class="eyebrow">Sala ${esc(room.code)}</p><h1 class="page-title">${waitingText}.</h1><p class="lede">A tua equipa continua na casa ${room.positions[teamId]}. O anfitrião já vai confirmar o próximo turno.</p><div class="waiting-box">${icon("clock", 19)}<div><strong>${TEAM[room.activeTeamId].name}</strong><p>${esc(room.activePlayerName || "Próximo jogador")} está a jogar.</p></div></div><div class="phone-score-list">${Object.keys(TEAM).map((id)=>`<div class="phone-score-row"><span class="${TEAM[id].color}-text">${TEAM[id].name}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div></section>${dock("room", playerRoomHref(room.code, playerId))}`);
  }
  if (!isActive) {
    const remaining = Math.ceil(room.remainingMs / 1000);
    const label = `${String(Math.floor(remaining / 60)).padStart(2,"0")}:${String(remaining % 60).padStart(2,"0")}`;
    return playerShell(`<section class="player-content"><div class="row space-between"><span class="eyebrow" style="margin:0">Turno actual</span>${icon("wifi", 18)}</div><h1 class="page-title" style="margin-top:22px">A tua equipa descansa.</h1><p class="lede">A ronda continua no celular de quem descreve.</p>
      <div class="row" style="margin:26px 0">${avatar(room.activePlayerName, TEAM[room.activeTeamId].color)}<div><strong>${esc(room.activePlayerName)}</strong><div class="${TEAM[room.activeTeamId].color}-text" style="font-size:12px;margin-top:3px">${TEAM[room.activeTeamId].name} · a descrever</div></div></div>
      <div class="mobile-clock"><span class="label-mono">Tempo da ronda</span><strong data-clock data-deadline="${room.deadline || ""}">${label}</strong><div class="progress-track"><div class="progress-fill" data-progress style="width:${Math.max(0, Math.min(100, room.remainingMs / 300))}%;background:${TEAM[room.activeTeamId].hex}"></div></div></div>
      <div class="phone-score-list">${Object.keys(TEAM).map((id)=>`<div class="phone-score-row"><span class="${TEAM[id].color}-text">${TEAM[id].name}</span><strong>Casa ${room.positions[id]}</strong></div>`).join("")}</div>
      <div class="waiting-box">${icon("wifi", 19)}<div><strong>Fica por perto</strong><p>A tua vez chega na próxima ronda.</p></div></div>
    </section>${dock("room", playerRoomHref(room.code, playerId))}`);
  }
  const remaining = Math.ceil(room.remainingMs / 1000);
  const label = `${String(Math.floor(remaining / 60)).padStart(2,"0")}:${String(remaining % 60).padStart(2,"0")}`;
  const words = room.words || [];
  return playerShell(`<section class="player-content">
    <div class="row space-between"><span class="eyebrow" style="margin:0">Ronda ${String(room.roundNumber).padStart(2,"0")}</span>${icon("wifi", 18)}</div>
    <h1 class="page-title" style="margin-top:20px">É a tua vez, ${esc(me.name)}.</h1><p class="${team.color}-text" style="font-size:13px;font-weight:700;margin:5px 0 16px">${team.name} · Casa ${room.positions[teamId]}</p>
    <div class="mobile-clock row space-between" style="margin:0 0 16px;padding:13px 15px"><span class="row">${icon("clock", 20)}<strong data-clock data-deadline="${room.deadline || ""}" style="display:inline;margin:0;font:500 24px var(--mono)">${label}</strong></span><span class="helper">para descrever</span></div>
    <article class="mobile-card ${room.roundNumber % 2 ? "blue" : "yellow"}"><span class="label-mono" style="color:inherit">Carta ${room.roundNumber % 2 ? "azul" : "amarela"} · Baralho</span><ol class="word-list">${words.map((word, index)=>`<li class="${index < room.wordIndex ? "done" : ""} ${index === room.wordIndex ? "current" : ""}"><span class="word-index">${String(index+1).padStart(2,"0")}</span><span>${esc(word)}</span></li>`).join("")}</ol></article>
    <p class="card-privacy">Só tu vês estas palavras.</p>
    <div class="player-actions"><button class="button button-success" data-action="player-action" data-value="correct">${icon("check", 18)}Acertei</button><button class="button button-quiet" data-action="player-action" data-value="pass">Passar palavra</button></div>
    <p class="helper" style="text-align:center;margin-top:17px">O tempo termina quando a contagem chega a zero.</p>
  </section>${dock("room", playerRoomHref(room.code, playerId))}`);
}

function hostView(room, code, hostId) {
  if (room.status === "lobby") return hostLobby(room, code, hostId);
  if (room.status === "roundResult") return hostResult(room);
  if (room.status === "finished") return hostFinished(room);
  return hostPlay(room);
}

function playerView(room, code, playerId) {
  const me = room.myPlayer || room.players.find((person) => person.id === playerId);
  if (!me) return playerShell(`<section class="player-content"><p class="eyebrow">Ligação</p><h1 class="page-title">Não encontrámos o teu lugar.</h1><p class="lede">Entra novamente com o código da sala.</p><a class="button button-primary button-wide" href="#/join">Voltar a entrar</a></section>`);
  if (room.status === "lobby" && !me.teamId) return playerTeamPicker(room, code, playerId);
  if (room.status === "lobby") return playerWaiting(room, me, playerId);
  return playerInGame(room, me, playerId);
}

function updateClock() {
  const clock = document.querySelector("[data-clock]");
  const bar = document.querySelector("[data-progress]");
  if (!clock || !clock.dataset.deadline) return;
  const remaining = Math.max(0, Number(clock.dataset.deadline) - Date.now());
  const seconds = Math.ceil(remaining / 1000);
  clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2,"0")}:${String(seconds % 60).padStart(2,"0")}`;
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, remaining / 300))}%`;
}

function openRoomStream(code, role, id) {
  const key = `${role}:${code}:${id}`;
  if (currentRoute === key && roomStream) return;
  if (roomStream) roomStream.close();
  currentRoute = key;
  const query = role === "host" ? `hostId=${encodeURIComponent(id)}` : `playerId=${encodeURIComponent(id)}`;
  roomStream = new EventSource(`/api/rooms/${encodeURIComponent(code)}/events?${query}`);
  roomStream.addEventListener("state", (event) => {
    if (currentRoute !== key) return;
    currentRoom = JSON.parse(event.data);
    if (role === "host" && currentRoom.status === "roundResult" && !currentRoom.lastTurn) {
      currentRoom.lastTurn = {
        teamId: currentRoom.activeTeamId,
        playerName: currentRoom.activePlayerName,
        correct: currentRoom.correct,
        passed: currentRoom.passed,
      };
    }
    if (currentRoom.status === "roundResult") handicapChoice = 0;
    app.innerHTML = role === "host" ? hostView(currentRoom, code, id) : playerView(currentRoom, code, id);
    updateClock();
  });
  roomStream.onerror = () => {
    if (currentRoute === key) showToast("Ligação interrompida. A tentar reconectar…");
  };
}

async function openRoom(role, code, id) {
  app.innerHTML = `<div class="loading">A ligar à sala…</div>`;
  try {
    const param = role === "host" ? `hostId=${encodeURIComponent(id)}` : `playerId=${encodeURIComponent(id)}`;
    currentRoom = await api(`/api/rooms/${encodeURIComponent(code)}?${param}`);
    if (role === "host" && !currentRoom.isHost) throw new Error("Não tens acesso de anfitrião a esta sala.");
    if (role === "player" && !currentRoom.myPlayer) throw new Error("Não encontrámos o teu lugar nesta sala.");
    if (currentRoom.status === "roundResult") handicapChoice = 0;
    app.innerHTML = role === "host" ? hostView(currentRoom, code, id) : playerView(currentRoom, code, id);
    openRoomStream(code, role, id);
  } catch (error) {
    currentRoute = "";
    if (roomStream) roomStream.close();
    roomStream = null;
    app.innerHTML = shell(`<section class="panel form-card"><p class="eyebrow">Ligação à sala</p><h1 class="page-title">Não foi possível entrar.</h1><p class="lede" style="font-size:14px">${esc(error.message)}</p><a class="button button-primary button-wide" href="#/home">Voltar ao início</a></section>`);
  }
}

async function render() {
  const [route, code, id] = routeParts();
  if (route === "host" || route === "player") {
    await openRoom(route, code, id);
    return;
  }
  currentRoute = "";
  currentRoom = null;
  if (roomStream) roomStream.close();
  roomStream = null;
  if (!route || route === "home") app.innerHTML = homePage();
  else if (route === "create") app.innerHTML = createPage();
  else if (route === "join") app.innerHTML = joinPage(code || "");
  else if (route === "rules" || route === "room-help") app.innerHTML = rulesPage();
  else if (route === "decks") app.innerHTML = await decksPage();
  else app.innerHTML = homePage();
}

async function postRoom(code, action, payload) {
  return api(`/api/rooms/${encodeURIComponent(code)}/${action}`, {
    method: "POST",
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
      const result = await api("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ hostName: values.get("hostName") }),
      });
      navigate(`host/${encodeURIComponent(result.room.code)}/${encodeURIComponent(result.hostId)}`);
    } else if (form.id === "join-form") {
      const codeValue = normalizeCode(values.get("code"));
      if (!/^TR-\d{4}$/.test(codeValue)) throw new Error("O código da sala deve ter quatro dígitos.");
      const result = await postRoom(codeValue, "join", { name: values.get("name") });
      navigate(`player/${encodeURIComponent(codeValue)}/${encodeURIComponent(result.playerId)}`);
    }
  } catch (error) {
    showToast(error.message);
    if (submit) submit.disabled = false;
  }
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const parts = routeParts();
  const role = parts[0];
  const code = parts[1];
  const id = parts[2];
  try {
    if (action === "next-deck") {
      deckCardIndex += 1;
      app.innerHTML = await decksPage();
      return;
    }
    if (action === "choose-team") {
      chosenTeam = button.dataset.team;
      document.querySelectorAll(".choice-team[data-action='choose-team']").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.team === chosenTeam)));
      const confirm = document.querySelector("[data-action='confirm-team']");
      if (confirm) {
        confirm.disabled = false;
        confirm.textContent = `Confirmar ${TEAM[chosenTeam].name}`;
      }
      return;
    }
    if (action === "confirm-team") {
      if (!chosenTeam) return;
      button.disabled = true;
      await postRoom(code, "team", { playerId: id, teamId: chosenTeam });
      chosenTeam = null;
      showToast("Equipa confirmada.");
      await openRoom(role, code, id);
      return;
    }
    if (action === "change-team") {
      await postRoom(code, "team", { playerId: id, teamId: null });
      chosenTeam = null;
      await openRoom(role, code, id);
      return;
    }
    if (action === "copy-room") {
      const localAddress = ["localhost", "127.0.0.1"].includes(location.hostname);
      const link = `${location.origin}/#/join/${encodeURIComponent(currentRoom.code)}`;
      await copyText(localAddress ? currentRoom.code : `${currentRoom.code} · ${link}`);
      showToast(localAddress ? `Código ${currentRoom.code} copiado. Partilha também o endereço IP da sala.` : "Código e ligação copiados.");
      return;
    }
    if (action === "host-start") {
      button.disabled = true;
      await postRoom(code, "start", { hostId: id });
      return;
    }
    if (action === "player-action") {
      button.disabled = true;
      await postRoom(code, "action", { playerId: id, action: button.dataset.value });
      return;
    }
    if (action === "handicap") {
      handicapChoice = Number(button.dataset.value);
      app.innerHTML = hostResult(currentRoom);
      return;
    }
    if (action === "confirm-score") {
      button.disabled = true;
      await postRoom(code, "score", { hostId: id, handicap: handicapChoice });
      return;
    }
    if (action === "pause") {
      await postRoom(code, "pause", { hostId: id });
      return;
    }
    if (action === "resume") {
      await postRoom(code, "resume", { hostId: id });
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
window.addEventListener("offline", () => showToast("Sem ligação à internet ou à rede local."));
setInterval(updateClock, 250);
render();
