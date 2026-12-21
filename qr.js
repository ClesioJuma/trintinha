(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TrintinhaQR = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  // ISO/IEC 18004 — Byte mode, Error Correction Level L, Versions 1..6 (up to 134 UTF-8 bytes)
  const VERSIONS = [
    null,
    { version: 1, size: 21, totalData: 19, ecPerBlock: 7, blocks: [19], align: [], maxBytes: 17 },
    { version: 2, size: 25, totalData: 34, ecPerBlock: 10, blocks: [34], align: [6, 18], maxBytes: 32 },
    { version: 3, size: 29, totalData: 55, ecPerBlock: 15, blocks: [55], align: [6, 22], maxBytes: 53 },
    { version: 4, size: 33, totalData: 80, ecPerBlock: 20, blocks: [80], align: [6, 26], maxBytes: 78 },
    { version: 5, size: 37, totalData: 108, ecPerBlock: 26, blocks: [108], align: [6, 30], maxBytes: 106 },
    { version: 6, size: 41, totalData: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34], maxBytes: 134 },
  ];

  // GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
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
    for (let i = 255; i < 512; i += 1) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(poly.length + 1).fill(0);
      const root = GF_EXP[i];
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i += 1) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(String(text)));
    }
    const out = [];
    const str = String(text);
    for (let i = 0; i < str.length; i += 1) {
      let code = str.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (code < 0x800) {
        out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return out;
  }

  function pickVersion(byteLength) {
    for (let v = 1; v < VERSIONS.length; v += 1) {
      if (byteLength <= VERSIONS[v].maxBytes) return VERSIONS[v];
    }
    return null;
  }

  function encodeDataCodewords(bytes, spec) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
    };
    // Byte mode indicator: 0100
    pushBits(0b0100, 4);
    // Character count (8 bits for versions 1..9)
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);

    const maxBits = spec.totalData * 8;
    const terminator = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < terminator; i += 1) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    const pads = [0xec, 0x11];
    let padIdx = 0;
    while (data.length < spec.totalData) {
      data.push(pads[padIdx % 2]);
      padIdx += 1;
    }

    // Split into blocks and interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const len of spec.blocks) {
      const block = data.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(block);
      ecBlocks.push(Array.from(rsComputeEc(block, spec.ecPerBlock)));
    }

    const result = [];
    const maxDataLen = Math.max(...spec.blocks);
    for (let i = 0; i < maxDataLen; i += 1) {
      for (const block of dataBlocks) {
        if (i < block.length) result.push(block[i]);
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i += 1) {
      for (const block of ecBlocks) {
        result.push(block[i]);
      }
    }
    return result;
  }

  function createEmptyGrid(size) {
    return Array.from({ length: size }, () => new Array(size).fill(null));
  }

  function setFinder(modules, reserved, row, col) {
    const size = modules.length;
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        let dark = false;
        if (inOuter) {
          if (dr === 0 || dr === 6 || dc === 0 || dc === 6) dark = true;
          else if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) dark = true;
        }
        modules[r][c] = dark;
        reserved[r][c] = true;
      }
    }
  }

  function setAlignment(modules, reserved, centerRow, centerCol) {
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const r = centerRow + dr;
        const c = centerCol + dc;
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        modules[r][c] = dark;
        reserved[r][c] = true;
      }
    }
  }

  function reserveFormatAreas(modules, reserved) {
    const size = modules.length;
    for (let i = 0; i <= 8; i += 1) {
      if (!reserved[8][i]) { modules[8][i] = false; reserved[8][i] = true; }
      if (!reserved[i][8]) { modules[i][8] = false; reserved[i][8] = true; }
    }
    for (let i = size - 8; i < size; i += 1) {
      if (!reserved[8][i]) { modules[8][i] = false; reserved[8][i] = true; }
      if (!reserved[i][8]) { modules[i][8] = false; reserved[i][8] = true; }
    }
    // Dark module (version 1..40)
    modules[size - 8][8] = true;
    reserved[size - 8][8] = true;
  }

  function formatBitsFor(maskId) {
    // ECC level L = 01
    const data = (0b01 << 3) | maskId;
    let rem = data << 10;
    const poly = 0x537;
    for (let i = 14; i >= 10; i -= 1) {
      if ((rem >>> i) & 1) rem ^= poly << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function applyFormatBits(modules, maskId) {
    const size = modules.length;
    const bits = formatBitsFor(maskId);
    const getBit = (i) => Boolean((bits >>> i) & 1);

    for (let i = 0; i <= 5; i += 1) modules[8][i] = getBit(14 - i);
    modules[8][7] = getBit(8);
    modules[8][8] = getBit(7);
    modules[7][8] = getBit(6);
    for (let i = 9; i <= 14; i += 1) modules[14 - i][8] = getBit(14 - i);

    for (let i = 0; i <= 6; i += 1) modules[size - 1 - i][8] = getBit(14 - i);
    for (let i = 7; i <= 14; i += 1) modules[8][size - 15 + i] = getBit(14 - i);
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

  function computePenalty(modules) {
    const size = modules.length;
    let penalty = 0;

    // Rule 1: adjacent modules in row/col
    for (let r = 0; r < size; r += 1) {
      let runLen = 1;
      for (let c = 1; c < size; c += 1) {
        if (modules[r][c] === modules[r][c - 1]) {
          runLen += 1;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c += 1) {
      let runLen = 1;
      for (let r = 1; r < size; r += 1) {
        if (modules[r][c] === modules[r - 1][c]) {
          runLen += 1;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r += 1) {
      for (let c = 0; c < size - 1; c += 1) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }

    // Rule 4: dark ratio
    let darkCount = 0;
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (modules[r][c]) darkCount += 1;
      }
    }
    const total = size * size;
    const pct = (darkCount * 100) / total;
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return penalty;
  }

  function makeMatrix(text) {
    const bytes = utf8Bytes(text);
    const spec = pickVersion(bytes.length);
    if (!spec) return null;

    const codewords = encodeDataCodewords(bytes, spec);
    const size = spec.size;
    const baseModules = createEmptyGrid(size);
    const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

    setFinder(baseModules, reserved, 0, 0);
    setFinder(baseModules, reserved, 0, size - 7);
    setFinder(baseModules, reserved, size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i += 1) {
      const dark = i % 2 === 0;
      if (!reserved[6][i]) { baseModules[6][i] = dark; reserved[6][i] = true; }
      if (!reserved[i][6]) { baseModules[i][6] = dark; reserved[i][6] = true; }
    }

    // Alignment patterns
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (reserved[r][c]) continue;
        setAlignment(baseModules, reserved, r, c);
      }
    }

    reserveFormatAreas(baseModules, reserved);

    // Place data bits in zig-zag columns
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step += 1) {
        const r = upward ? size - 1 - step : step;
        for (let colOffset = 0; colOffset < 2; colOffset += 1) {
          const c = right - colOffset;
          if (reserved[r][c]) continue;
          let bit = false;
          if (bitIdx < totalBits) {
            const cw = codewords[bitIdx >>> 3];
            bit = Boolean((cw >>> (7 - (bitIdx & 7))) & 1);
            bitIdx += 1;
          }
          baseModules[r][c] = bit;
        }
      }
      upward = !upward;
    }

    let bestMatrix = null;
    let bestScore = Infinity;
    for (let maskId = 0; maskId < 8; maskId += 1) {
      const candidate = baseModules.map((row) => [...row]);
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
          if (!reserved[r][c] && maskFn(maskId, r, c)) {
            candidate[r][c] = !candidate[r][c];
          }
        }
      }
      applyFormatBits(candidate, maskId);
      const score = computePenalty(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestMatrix = candidate;
      }
    }

    return bestMatrix;
  }

  function toSvg(text, options = {}) {
    const matrix = makeMatrix(text);
    if (!matrix) return null;
    const quiet = options.margin ?? 4;
    const pixelSize = options.size ?? 168;
    const dark = options.dark || "#111318";
    const light = options.light || "#ffffff";
    const dim = matrix.length + quiet * 2;
    const paths = [];
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix.length; c += 1) {
        if (matrix[r][c]) {
          paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }
    return `<svg class="qr-svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="Código QR para entrar na sala" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="${light}"/><path d="${paths.join("")}" fill="${dark}"/></svg>`;
  }

  return { makeMatrix, toSvg };
});
