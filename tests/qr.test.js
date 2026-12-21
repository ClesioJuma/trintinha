const test = require("node:test");
const assert = require("node:assert/strict");
const { makeMatrix, toSvg } = require("../qr");

test("qr gera matriz quadrada válida para URL LAN curta e longa", () => {
  const m1 = makeMatrix("http://192.168.1.10:4173/#/join/TR-1234");
  assert.ok(Array.isArray(m1));
  assert.equal(m1.length, m1[0].length);
  assert.ok(m1.length >= 21 && m1.length <= 41);

  const svg = toSvg("http://192.168.1.10:4173/#/claim/TR-1234/11111111-2222-3333-4444-555555555555");
  assert.ok(svg && svg.startsWith("<svg"));
  assert.ok(svg.includes("</svg>"));
});

test("qr devolve null graciosamente quando excede capacidade da versão 6", () => {
  const huge = `http://example.com/${"a".repeat(200)}`;
  assert.equal(makeMatrix(huge), null);
  assert.equal(toSvg(huge), null);
});
