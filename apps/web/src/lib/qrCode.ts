"use client";

type Matrix = boolean[][];

type EccSpec = {
  version: number;
  totalCodewords: number;
  eccCodewords: number;
};

const ECC_L_SPECS: EccSpec[] = [
  { version: 1, totalCodewords: 26, eccCodewords: 7 },
  { version: 2, totalCodewords: 44, eccCodewords: 10 },
  { version: 3, totalCodewords: 70, eccCodewords: 15 },
  { version: 4, totalCodewords: 100, eccCodewords: 20 },
  { version: 5, totalCodewords: 134, eccCodewords: 26 },
];

function getEccSpec(version: number): EccSpec | null {
  const spec = ECC_L_SPECS.find((s) => s.version === version) ?? null;
  return spec;
}

function createMatrix(size: number, fill: boolean): Matrix {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => fill));
}

function cloneMatrix(m: Matrix): Matrix {
  return m.map((row) => row.slice());
}

function bitLength(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(Math.log2(n)) + 1;
}

function getByteCapacity(version: number): number {
  // Byte-mode capacity at EC Level L (approx standard table), versions 1–5.
  switch (version) {
    case 1:
      return 17;
    case 2:
      return 32;
    case 3:
      return 53;
    case 4:
      return 78;
    case 5:
      return 106;
    default:
      return 0;
  }
}

type BitBuffer = { bits: number[] };

function appendBits(buf: BitBuffer, value: number, length: number): void {
  if (length <= 0) return;
  const maxBits = bitLength(value);
  if (maxBits > length) {
    // trim high bits (caller error safe-guard)
    value &= (1 << length) - 1;
  }
  for (let i = length - 1; i >= 0; i -= 1) {
    buf.bits.push((value >>> i) & 1);
  }
}

function bitsToBytes(bits: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | (bits[i + j] ?? 0);
    }
    out.push(b & 0xff);
  }
  return out;
}

function makeGfTables(): { exp: number[]; log: number[] } {
  const exp = Array.from({ length: 512 }, () => 0);
  const log = Array.from({ length: 256 }, () => 0);
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) exp[i] = exp[i - 255];
  return { exp, log };
}

const GF = makeGfTables();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const idx = GF.log[a] + GF.log[b];
  return GF.exp[idx] & 0xff;
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = Array.from({ length: poly.length + 1 }, () => 0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= gfMul(poly[j], GF.exp[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next.map((v) => v & 0xff);
  }
  return poly;
}

function rsComputeRemainder(data: number[], eccLen: number): number[] {
  if (eccLen <= 0) return [];
  const gen = rsGeneratorPoly(eccLen);
  const res = Array.from({ length: eccLen }, () => 0);
  for (const byte of data) {
    const factor = (byte ^ res[0]) & 0xff;
    res.shift();
    res.push(0);
    for (let j = 0; j < gen.length - 1; j += 1) {
      res[j] ^= gfMul(gen[j], factor);
      res[j] &= 0xff;
    }
  }
  return res.map((v) => v & 0xff);
}

function setFunctionModule(modules: Matrix, isFunction: Matrix, x: number, y: number, dark: boolean): void {
  if (y < 0 || x < 0) return;
  if (y >= modules.length || x >= modules.length) return;
  modules[y][x] = dark;
  isFunction[y][x] = true;
}

function drawFinder(modules: Matrix, isFunction: Matrix, x: number, y: number): void {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= modules.length || yy >= modules.length) continue;
      const inPattern = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const dark =
        inPattern &&
        (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
      setFunctionModule(modules, isFunction, xx, yy, dark);
    }
  }
}

function drawAlignment(modules: Matrix, isFunction: Matrix, cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const dark = dist === 2 || dist === 0;
      setFunctionModule(modules, isFunction, x, y, dark);
    }
  }
}

function drawTiming(modules: Matrix, isFunction: Matrix): void {
  const size = modules.length;
  for (let i = 0; i < size; i += 1) {
    if (!isFunction[6][i]) setFunctionModule(modules, isFunction, i, 6, i % 2 === 0);
    if (!isFunction[i][6]) setFunctionModule(modules, isFunction, 6, i, i % 2 === 0);
  }
}

function reserveFormatInfo(modules: Matrix, isFunction: Matrix): void {
  const size = modules.length;
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunctionModule(modules, isFunction, 8, i, false);
      setFunctionModule(modules, isFunction, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(modules, isFunction, size - 1 - i, 8, false);
    setFunctionModule(modules, isFunction, 8, size - 1 - i, false);
  }
  setFunctionModule(modules, isFunction, 8, size - 8, true); // dark module
}

function getFormatBits(mask: number): number[] {
  // EC level L = 01
  const data = (1 << 3) | (mask & 7); // 5 bits
  let bits = data << 10;
  const generator = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if (((bits >>> i) & 1) !== 0) bits ^= generator << (i - 10);
  }
  const code = ((data << 10) | bits) ^ 0x5412;
  return Array.from({ length: 15 }, (_, i) => (code >>> i) & 1).reverse();
}

function drawFormatInfo(modules: Matrix, isFunction: Matrix, mask: number): void {
  const size = modules.length;
  const bits = getFormatBits(mask);

  for (let i = 0; i <= 5; i += 1) setFunctionModule(modules, isFunction, 8, i, bits[i] === 1);
  setFunctionModule(modules, isFunction, 8, 7, bits[6] === 1);
  setFunctionModule(modules, isFunction, 8, 8, bits[7] === 1);
  setFunctionModule(modules, isFunction, 7, 8, bits[8] === 1);
  for (let i = 9; i < 15; i += 1) setFunctionModule(modules, isFunction, 14 - i, 8, bits[i] === 1);

  for (let i = 0; i < 8; i += 1) setFunctionModule(modules, isFunction, size - 1 - i, 8, bits[i] === 1);
  for (let i = 8; i < 15; i += 1) setFunctionModule(modules, isFunction, 8, size - 15 + i, bits[i] === 1);
  setFunctionModule(modules, isFunction, 8, size - 8, true);
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function penaltyRule1(modules: Matrix): number {
  const size = modules.length;
  let penalty = 0;
  for (let y = 0; y < size; y += 1) {
    let runColor = modules[y][0];
    let runLen = 1;
    for (let x = 1; x < size; x += 1) {
      if (modules[y][x] === runColor) {
        runLen += 1;
        continue;
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
      runColor = modules[y][x];
      runLen = 1;
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let x = 0; x < size; x += 1) {
    let runColor = modules[0][x];
    let runLen = 1;
    for (let y = 1; y < size; y += 1) {
      if (modules[y][x] === runColor) {
        runLen += 1;
        continue;
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
      runColor = modules[y][x];
      runLen = 1;
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  return penalty;
}

function penaltyRule2(modules: Matrix): number {
  const size = modules.length;
  let penalty = 0;
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = modules[y][x];
      if (modules[y][x + 1] === c && modules[y + 1][x] === c && modules[y + 1][x + 1] === c) {
        penalty += 3;
      }
    }
  }
  return penalty;
}

function hasPattern(line: boolean[], idx: number, pattern: number[]): boolean {
  for (let i = 0; i < pattern.length; i += 1) {
    if ((line[idx + i] ? 1 : 0) !== pattern[i]) return false;
  }
  return true;
}

function penaltyRule3(modules: Matrix): number {
  const size = modules.length;
  let penalty = 0;
  const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

  for (let y = 0; y < size; y += 1) {
    const row = modules[y];
    for (let x = 0; x <= size - 11; x += 1) {
      if (hasPattern(row, x, p1) || hasPattern(row, x, p2)) penalty += 40;
    }
  }
  for (let x = 0; x < size; x += 1) {
    const col = Array.from({ length: size }, (_, y) => modules[y][x]);
    for (let y = 0; y <= size - 11; y += 1) {
      if (hasPattern(col, y, p1) || hasPattern(col, y, p2)) penalty += 40;
    }
  }

  return penalty;
}

function penaltyRule4(modules: Matrix): number {
  const size = modules.length;
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (modules[y][x]) dark += 1;
  }
  const total = size * size;
  const pct = (dark * 100) / total;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  return k * 10;
}

function penaltyScore(modules: Matrix): number {
  return penaltyRule1(modules) + penaltyRule2(modules) + penaltyRule3(modules) + penaltyRule4(modules);
}

function drawFunctionPatterns(version: number, modules: Matrix, isFunction: Matrix): void {
  const size = modules.length;
  drawFinder(modules, isFunction, 0, 0);
  drawFinder(modules, isFunction, size - 7, 0);
  drawFinder(modules, isFunction, 0, size - 7);
  drawTiming(modules, isFunction);

  if (version >= 2) {
    const centers = [6, size - 7];
    for (const cy of centers) {
      for (const cx of centers) {
        const nearFinder =
          (cx === 6 && cy === 6) ||
          (cx === 6 && cy === size - 7) ||
          (cx === size - 7 && cy === 6);
        if (nearFinder) continue;
        drawAlignment(modules, isFunction, cx, cy);
      }
    }
  }

  reserveFormatInfo(modules, isFunction);
}

function placeData(modules: Matrix, isFunction: Matrix, codewords: number[]): void {
  const size = modules.length;
  const bits: number[] = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) bits.push((cw >>> i) & 1);
  }
  let bitIndex = 0;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right -= 1;
    for (let i = 0; i < size; i += 1) {
      const y = upward ? size - 1 - i : i;
      for (let dx = 0; dx < 2; dx += 1) {
        const x = right - dx;
        if (isFunction[y][x]) continue;
        const bit = bits[bitIndex] ?? 0;
        bitIndex += 1;
        modules[y][x] = bit === 1;
      }
    }
    upward = !upward;
  }
}

function applyMask(modules: Matrix, isFunction: Matrix, mask: number): Matrix {
  const size = modules.length;
  const out = cloneMatrix(modules);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (isFunction[y][x]) continue;
      if (maskBit(mask, x, y)) out[y][x] = !out[y][x];
    }
  }
  return out;
}

function chooseBestMask(base: Matrix, isFunction: Matrix): { mask: number; modules: Matrix } {
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules = base;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(base, isFunction, mask);
    const candidateFn = cloneMatrix(isFunction);
    drawFormatInfo(candidate, candidateFn, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  const finalFn = cloneMatrix(isFunction);
  drawFormatInfo(bestModules, finalFn, bestMask);
  return { mask: bestMask, modules: bestModules };
}

function encodeBytesToCodewords(bytes: Uint8Array, version: number): number[] | null {
  const spec = getEccSpec(version);
  if (!spec) return null;
  const dataCodewords = spec.totalCodewords - spec.eccCodewords;

  const buf: BitBuffer = { bits: [] };
  appendBits(buf, 0b0100, 4);
  const countBits = version <= 9 ? 8 : 16;
  appendBits(buf, bytes.length, countBits);
  for (const b of bytes) appendBits(buf, b, 8);

  const capacityBits = dataCodewords * 8;
  const remaining = capacityBits - buf.bits.length;
  appendBits(buf, 0, Math.min(4, Math.max(0, remaining)));

  while (buf.bits.length % 8 !== 0) buf.bits.push(0);

  const data = bitsToBytes(buf.bits).slice(0, dataCodewords);
  let padByte = 0xec;
  while (data.length < dataCodewords) {
    data.push(padByte);
    padByte = padByte === 0xec ? 0x11 : 0xec;
  }

  const ecc = rsComputeRemainder(data, spec.eccCodewords);
  return [...data, ...ecc];
}

export function makeQrMatrix(text: string): Matrix | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;

  const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  if (!encoder) return null;
  const bytes = encoder.encode(raw);

  const version = ECC_L_SPECS.find((s) => bytes.length <= getByteCapacity(s.version))?.version ?? null;
  if (!version) return null;

  const codewords = encodeBytesToCodewords(bytes, version);
  if (!codewords) return null;

  const size = 21 + 4 * (version - 1);
  const modules = createMatrix(size, false);
  const isFunction = createMatrix(size, false);

  drawFunctionPatterns(version, modules, isFunction);
  placeData(modules, isFunction, codewords);

  const best = chooseBestMask(modules, isFunction);
  return best.modules;
}

export function qrMatrixToPath(matrix: Matrix, border: number): { path: string; size: number } {
  const b = Math.max(0, Math.floor(border));
  const size = matrix.length + b * 2;
  const parts: string[] = [];
  for (let y = 0; y < matrix.length; y += 1) {
    let x = 0;
    while (x < matrix.length) {
      if (!matrix[y][x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < matrix.length && matrix[y][x + run]) run += 1;
      const xx = x + b;
      const yy = y + b;
      parts.push(`M${xx} ${yy}h${run}v1h-${run}z`);
      x += run;
    }
  }
  return { path: parts.join(""), size };
}

