// A QR code for a short piece of text, such as the address of the mobile view: worked out here, so that nothing
// has to be fetched from anywhere. Bytes as they are (UTF-8), error correction level M, the six smallest sizes
// (versions 1 to 6: up to 106 bytes), which is far more than an address needs. Longer text gets no code (null).

// For each version: codewords in all, blocks they are split into, error-correction codewords in each block.
const VERSIONS = [null, [26, 1, 10], [44, 1, 16], [70, 1, 26], [100, 2, 18], [134, 2, 24], [172, 4, 16]];

// ---- arithmetic in the field the error correction is worked in (GF(256), x^8 + x^4 + x^3 + x^2 + 1) ----
function times(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11D);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

// The polynomial a block is divided by to get `degree` error-correction codewords (highest power left out).
function divisor(degree) {
  const out = new Array(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = times(out[j], root);
      if (j + 1 < degree) { out[j] ^= out[j + 1]; }
    }
    root = times(root, 2);
  }
  return out;
}

// The error-correction codewords for a block of data.
export function correction(data, degree) {
  const by = divisor(degree), out = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ out.shift();
    out.push(0);
    by.forEach((c, i) => { out[i] ^= times(c, factor); });
  }
  return out;
}

// The 15 bits that say which error correction and which mask a code has (level M is 00).
export function formatBits(mask) {
  const data = mask;                                        // (level M: two zero bits in front of the mask's three)
  let rem = data;
  for (let i = 0; i < 10; i++) { rem = (rem << 1) ^ ((rem >>> 9) * 0x537); }
  return ((data << 10) | rem) ^ 0x5412;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
];

// How hard a finished pattern is to read, by the standard's four counts (the mask with the lowest is used).
function penalty(m, size) {
  let score = 0, dark = 0;
  const line = (get) => {
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        if (b < size && get(a, b) === get(a, b - 1)) { run++; continue; }
        if (run >= 5) { score += run - 2; }                 // a run of five or more of one color: 3, and 1 for each beyond five
        run = 1;
      }
      // dark-light-dark-dark-dark-light-dark with four light beside it: it looks like a corner square
      for (let b = 0; b + 11 <= size; b++) {
        const at = (k) => get(a, b + k);
        const core = (o) => at(o) && !at(o + 1) && at(o + 2) && at(o + 3) && at(o + 4) && !at(o + 5) && at(o + 6);
        if (core(0) && !at(7) && !at(8) && !at(9) && !at(10)) { score += 40; }
        if (core(4) && !at(0) && !at(1) && !at(2) && !at(3)) { score += 40; }
      }
    }
  };
  line((y, x) => m[y][x]);
  line((x, y) => m[y][x]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) { dark++; }
      if (x + 1 < size && y + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) { score += 3; }
    }
  }
  const total = size * size;                                // far from half dark: 10 for every 5% away
  return score + (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
}

// The code for this text: { size, dark: rows of true and false }, or null if the text is too long for it.
// (mask: one of the eight to use, for checking; left out, the best is chosen.)
export function qrCode(text, mask) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let version = 0;
  for (let v = 1; v < VERSIONS.length && !version; v++) {
    const [all, blocks, ec] = VERSIONS[v];
    if (bytes.length + 2 <= all - blocks * ec) { version = v; }      // (4 bits of kind and 8 of length, and room to end on)
  }
  if (!version) { return null; }
  const [all, blocks, ec] = VERSIONS[version], room = all - blocks * ec;

  // the data: "bytes" (0100), how many, the bytes, an end, then filler up to what the size holds
  const bits = [];
  const put = (value, count) => { for (let i = count - 1; i >= 0; i--) { bits.push((value >>> i) & 1); } };
  put(4, 4);
  put(bytes.length, 8);
  for (const b of bytes) { put(b, 8); }
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) { bits.push(0); }
  const data = [];
  for (let i = 0; i < bits.length; i += 8) { data.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0)); }
  for (let pad = 0xEC; data.length < room; pad ^= 0xEC ^ 0x11) { data.push(pad); }

  // in blocks, each with its error correction; then taken a codeword from each block in turn
  const each = room / blocks, parts = [], checks = [];
  for (let b = 0; b < blocks; b++) {
    parts.push(data.slice(b * each, (b + 1) * each));
    checks.push(correction(parts[b], ec));
  }
  const words = [];
  for (let i = 0; i < each; i++) { for (const p of parts) { words.push(p[i]); } }
  for (let i = 0; i < ec; i++) { for (const c of checks) { words.push(c[i]); } }

  // the square: the fixed patterns first (and which places they take)
  const size = 17 + 4 * version;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, on) => { dark[y][x] = !!on; fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }               // the dotted lines
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {                                  // the three corner squares
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, far = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) { set(x, y, far !== 2 && far !== 4); }
      }
    }
  }
  if (version >= 2) {                                                                               // the small square by the fourth corner
    for (let dy = -2; dy <= 2; dy++) { for (let dx = -2; dx <= 2; dx++) { set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); } }
  }
  const format = (which) => {                                                                       // error correction and mask, twice
    const f = formatBits(which), bit = (i) => (f >>> i) & 1;
    for (let i = 0; i <= 5; i++) { set(8, i, bit(i)); }
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) { set(14 - i, 8, bit(i)); }
    for (let i = 0; i < 8; i++) { set(size - 1 - i, 8, bit(i)); }
    for (let i = 8; i < 15; i++) { set(8, size - 15 + i, bit(i)); }
    set(8, size - 8, true);
  };
  format(0);                                                                                        // (to take their places)

  // the codewords, in a zigzag up and down from the bottom right corner, two columns at a time
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) { right = 5; }
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (!fixed[y][x] && n < words.length * 8) { dark[y][x] = ((words[n >>> 3] >>> (7 - (n & 7))) & 1) === 1; n++; }
      }
    }
  }

  // the mask: each of the eight is tried, and the one that leaves the pattern easiest to read is kept
  const flip = (which) => { for (let y = 0; y < size; y++) { for (let x = 0; x < size; x++) { if (!fixed[y][x] && MASKS[which](x, y)) { dark[y][x] = !dark[y][x]; } } } };
  let best = mask, least = Infinity;
  if (!(Number.isInteger(mask) && mask >= 0 && mask < 8)) {
    for (let which = 0; which < 8; which++) {
      flip(which); format(which);
      const p = penalty(dark, size);
      if (p < least) { least = p; best = which; }
      flip(which);
    }
  }
  flip(best); format(best);
  return { size, dark, version, mask: best };
}

// The code as a picture (an SVG's text): dark squares on white, with the clear border a reader needs around it.
export function qrSvg(text, pixels = 220) {
  const code = qrCode(text);
  if (!code) { return ''; }
  const edge = 4, n = code.size + 2 * edge;
  let path = '';
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) {
      if (!code.dark[y][x]) { continue; }
      let run = 1;
      while (x + run < code.size && code.dark[y][x + run]) { run++; }
      path += `M${x + edge} ${y + edge}h${run}v1h-${run}z`;
      x += run - 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${pixels}" height="${pixels}" shape-rendering="crispEdges" role="img">`
    + `<rect width="${n}" height="${n}" fill="#fff" stroke="none"/><path d="${path}" fill="#000" stroke="none"/></svg>`;
}
