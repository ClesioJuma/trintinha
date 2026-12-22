const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { buildPublic, PUBLIC_DIR } = require("../scripts/build-public.js");

test("buildPublic copies only allowlisted public assets and writes _headers", () => {
  buildPublic();

  const entries = fs.readdirSync(PUBLIC_DIR).sort();
  assert.deepEqual(entries, ["_headers", "app.js", "assets", "dice3d.js", "index.html", "qr.js", "style.css"]);

  const assets = fs.readdirSync(path.join(PUBLIC_DIR, "assets")).sort();
  assert.deepEqual(assets, [
    "hero-mobile.jpg",
    "hero-party.jpg",
    "icon.svg",
    "mozambique-deck.jpg",
    "victory.jpg",
  ]);

  const forbidden = [
    "server.js",
    "room-core.js",
    "worker.js",
    "30-seconds-cards.json",
    "deck-intl-pt.json",
    "deck-mz.json",
    "docs",
    "tests",
    ".git",
    "package.json",
    "wrangler.jsonc",
  ];
  for (const name of forbidden) {
    assert.equal(fs.existsSync(path.join(PUBLIC_DIR, name)), false, `${name} não deve estar em public/`);
  }

  for (const entry of entries) {
    assert.equal(entry.endsWith(".zip"), false, `Ficheiro zip não deve estar em public/: ${entry}`);
  }

  const headers = fs.readFileSync(path.join(PUBLIC_DIR, "_headers"), "utf8");
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /Referrer-Policy:\s*same-origin/);
  assert.match(headers, /X-Frame-Options:\s*DENY/);
  assert.match(headers, /\/assets\/\*[\s\S]*Cache-Control:\s*public,\s*max-age=86400/);
  assert.match(headers, /\/app\.js[\s\S]*Cache-Control:\s*no-store/);
  assert.match(headers, /\/index\.html[\s\S]*Cache-Control:\s*no-store/);
});
