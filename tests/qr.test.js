const test = require("node:test");
const assert = require("node:assert/strict");
const { makeMatrix, toSvg } = require("../qr");

// ISO/IEC 18004 ECC-L format information codewords (MSB..LSB) for masks 0..7
const FORMAT_L_BY_MASK = [
  0x77c4, // mask 0
  0x72f3, // mask 1
  0x7daa, // mask 2
  0x789d, // mask 3
  0x662f, // mask 4
  0x6318, // mask 5
  0x6c41, // mask 6
  0x6976, // mask 7
];

const VERSION_SPECS = [
  { version: 1, size: 21, totalData: 19, ecPerBlock: 7, blocks: [19], align: [] },
  { version: 2, size: 25, totalData: 34, ecPerBlock: 10, blocks: [34], align: [6, 18] },
  { version: 3, size: 29, totalData: 55, ecPerBlock: 15, blocks: [55], align: [6, 22] },
  { version: 4, size: 33, totalData: 80, ecPerBlock: 20, blocks: [80], align: [6, 26] },
  { version: 5, size: 37, totalData: 108, ecPerBlock: 26, blocks: [108], align: [6, 30] },
  { version: 6, size: 41, totalData: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34] },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsSyndromes(block, ecCount) {
  const syndromes = [];
  for (let i = 0; i < ecCount; i += 1) {
    const x = GF_EXP[i];
    let val = 0;
    for (let j = 0; j < block.length; j += 1) {
      val = gfMul(val, x) ^ block[j];
    }
    syndromes.push(val);
  }
  return syndromes;
}

function readFormatCopy1(matrix) {
  // MSB (bit 14) at (8,0) .. LSB (bit 0) at (0,8)
  const bits = [
    matrix[8][0], matrix[8][1], matrix[8][2], matrix[8][3], matrix[8][4], matrix[8][5],
    matrix[8][7], matrix[8][8], matrix[7][8],
    matrix[5][8], matrix[4][8], matrix[3][8], matrix[2][8], matrix[1][8], matrix[0][8],
  ];
  return bits.reduce((acc, b) => (acc << 1) | (b ? 1 : 0), 0);
}

function readFormatCopy2(matrix) {
  const size = matrix.length;
  // MSB (bit 14) at (size-1,8) .. LSB (bit 0) at (8,size-1)
  const bits = [
    matrix[size - 1][8], matrix[size - 2][8], matrix[size - 3][8], matrix[size - 4][8],
    matrix[size - 5][8], matrix[size - 6][8], matrix[size - 7][8],
    matrix[8][size - 8], matrix[8][size - 7], matrix[8][size - 6], matrix[8][size - 5],
    matrix[8][size - 4], matrix[8][size - 3], matrix[8][size - 2], matrix[8][size - 1],
  ];
  return bits.reduce((acc, b) => (acc << 1) | (b ? 1 : 0), 0);
}

function buildReservedMask(spec) {
  const size = spec.size;
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const markFinder = (row, col) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = row + dr;
        const c = col + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) reserved[r][c] = true;
      }
    }
  };
  markFinder(0, 0);
  markFinder(0, size - 7);
  markFinder(size - 7, 0);
  for (let i = 8; i < size - 8; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
  }
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          reserved[r + dr][c + dc] = true;
        }
      }
    }
  }
  for (let i = 0; i <= 8; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  reserved[size - 8][8] = true;
  return reserved;
}

function maskFn(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function extractCodewords(matrix, spec, maskId) {
  const size = spec.size;
  const reserved = buildReservedMask(spec);
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let colOffset = 0; colOffset < 2; colOffset += 1) {
        const c = right - colOffset;
        if (reserved[r][c]) continue;
        let bit = Boolean(matrix[r][c]);
        if (maskFn(maskId, r, c)) bit = !bit;
        bits.push(bit ? 1 : 0);
      }
    }
    upward = !upward;
  }
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let cw = 0;
    for (let j = 0; j < 8; j += 1) cw = (cw << 1) | bits[i + j];
    codewords.push(cw);
  }
  return codewords;
}

test("qr gera matriz quadrada válida e bits de formato ISO/IEC 18004 MSB->LSB para V1-L HELLO WORLD", () => {
  const matrix = makeMatrix("HELLO WORLD");
  assert.ok(Array.isArray(matrix));
  assert.equal(matrix.length, 21);
  assert.equal(matrix[0].length, 21);

  const f1 = readFormatCopy1(matrix);
  const f2 = readFormatCopy2(matrix);
  assert.equal(f1, f2, "As duas cópias de formato devem ser idênticas");

  const maskId = FORMAT_L_BY_MASK.indexOf(f1);
  assert.ok(maskId >= 0, `Codeword de formato inválido: 0x${f1.toString(16)}`);
  assert.equal(f1, 0x6976, "Para HELLO WORLD (V1-L, máscara 7) o formato ISO/IEC 18004 é 0x6976");
});

test("qr valida cópias de formato ISO/IEC 18004 e síndromes Reed-Solomon em V1..V6", () => {
  const samples = [
    { version: 1, text: "A".repeat(12) },
    { version: 2, text: "http://10.10.4.63:4173/j/1" },
    { version: 3, text: "http://192.168.1.10:4173/#/join/TR-1234" },
    { version: 4, text: "http://192.168.1.10:4173/#/claim/TR-1234/11111111-2222-3333" },
    { version: 5, text: "http://192.168.1.10:4173/#/claim/TR-1234/" + "a".repeat(50) },
    { version: 6, text: "http://example.com/" + "x".repeat(100) },
  ];

  for (const sample of samples) {
    const spec = VERSION_SPECS[sample.version - 1];
    const matrix = makeMatrix(sample.text);
    assert.ok(matrix, `V${sample.version} deve gerar matriz`);
    assert.equal(matrix.length, spec.size, `V${sample.version} deve ter dimensão ${spec.size}`);

    const f1 = readFormatCopy1(matrix);
    const f2 = readFormatCopy2(matrix);
    assert.equal(f1, f2, `V${sample.version}: cópias de formato devem coincidir`);

    const maskId = FORMAT_L_BY_MASK.indexOf(f1);
    assert.ok(maskId >= 0, `V${sample.version}: formato 0x${f1.toString(16)} inválido para ECC-L`);

    const codewords = extractCodewords(matrix, spec, maskId);
    assert.equal(codewords.length, spec.totalData + spec.ecPerBlock * spec.blocks.length);

    // De-interleave data + EC blocks and check all Reed-Solomon syndromes == 0
    const dataBlocks = spec.blocks.map(() => []);
    const ecBlocks = spec.blocks.map(() => []);
    const maxDataLen = Math.max(...spec.blocks);
    let idx = 0;
    for (let i = 0; i < maxDataLen; i += 1) {
      for (let b = 0; b < spec.blocks.length; b += 1) {
        if (i < spec.blocks[b]) dataBlocks[b].push(codewords[idx++]);
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i += 1) {
      for (let b = 0; b < spec.blocks.length; b += 1) {
        ecBlocks[b].push(codewords[idx++]);
      }
    }
    for (let b = 0; b < spec.blocks.length; b += 1) {
      const fullBlock = [...dataBlocks[b], ...ecBlocks[b]];
      const syndromes = rsSyndromes(fullBlock, spec.ecPerBlock);
      assert.ok(
        syndromes.every((s) => s === 0),
        `V${sample.version} bloco ${b}: síndromes RS devem ser zero`
      );
    }
  }
});

test("qr toSvg usa quiet zone default margin=4 (ISO/IEC 18004)", () => {
  const url = "http://192.168.1.10:4173/#/join/TR-1234";
  const matrix = makeMatrix(url);
  const svg = toSvg(url);
  assert.ok(svg && svg.startsWith("<svg") && svg.includes("</svg>"));
  const expectedDim = matrix.length + 8; // margin 4 on each side
  assert.ok(
    svg.includes(`viewBox="0 0 ${expectedDim} ${expectedDim}"`),
    `viewBox esperado ${expectedDim}x${expectedDim}, obtido: ${svg.slice(0, 140)}`
  );
  assert.ok(
    svg.includes('d="M4,4h1v1h-1z'),
    "O primeiro módulo escuro (canto superior-esquerdo do finder) deve começar em (4,4)"
  );
});

test("qr devolve null graciosamente quando excede capacidade da versão 6", () => {
  const huge = `http://example.com/${"a".repeat(200)}`;
  assert.equal(makeMatrix(huge), null);
  assert.equal(toSvg(huge), null);
});
