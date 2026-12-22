const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const ALLOWED_FILES = ["index.html", "style.css", "app.js", "qr.js", "dice3d.js"];

const HEADERS_CONTENT = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  X-Frame-Options: DENY

/
  Cache-Control: no-store

/index.html
  Cache-Control: no-store

/style.css
  Cache-Control: no-store

/app.js
  Cache-Control: no-store

/qr.js
  Cache-Control: no-store

/dice3d.js
  Cache-Control: no-store

/assets/*
  Cache-Control: public, max-age=86400
`;

function copyDirectory(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function buildPublic() {
  fs.rmSync(PUBLIC_DIR, { recursive: true, force: true });
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });

  for (const file of ALLOWED_FILES) {
    fs.copyFileSync(path.join(ROOT, file), path.join(PUBLIC_DIR, file));
  }

  copyDirectory(path.join(ROOT, "assets"), path.join(PUBLIC_DIR, "assets"));
  fs.writeFileSync(path.join(PUBLIC_DIR, "_headers"), HEADERS_CONTENT, "utf8");
}

if (require.main === module) {
  buildPublic();
  console.log("public/ criado com sucesso.");
}

module.exports = { buildPublic, PUBLIC_DIR, ALLOWED_FILES };
