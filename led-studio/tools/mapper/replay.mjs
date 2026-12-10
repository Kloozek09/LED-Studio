// Reads again one of the three films a phone sent on 9 December 2026, when the mapping screen could still send a
// whole film to be looked into (they are in map-films/ beside the owner's scene). No film is sent or kept any more:
// the phone reads each and lets it go. This is for those three only: what mapper.js makes of them now.
//
//   node replay.mjs <film>            what was found, beside what the phone found at the time
//   node replay.mjs <film> picture    also writes <film>.png: the lights all on, a mark on every part found
//   node replay.mjs <film> frames     also writes a picture of each step of the code, as the film has it
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, deflateSync, crc32 } from 'node:zlib';
import { flashPlan, readFilm } from '../../studio/js/mapper.js';

const [file, ...wants] = process.argv.slice(2);
if (!file) { console.log('node replay.mjs <film> [picture] [frames]'); process.exit(1); }
let raw = readFileSync(file);
if (raw[0] === 0x1f && raw[1] === 0x8b) { raw = gunzipSync(raw); }
const cut = raw.indexOf(10), about = JSON.parse(raw.subarray(0, cut).toString('utf8'));
const { width: W, height: H } = about, N = W * H;
// (a film in colors has, after each frame's brightness, its red, green and blue)
const each = about.color ? 4 * N : N;
const frames = about.times.map((t, j) => ({ t, lum: new Uint8Array(raw.buffer, raw.byteOffset + cut + 1 + j * each, N), ...(about.color ? { rgb: new Uint8Array(raw.buffer, raw.byteOffset + cut + 1 + j * each + N, 3 * N) } : {}) }));
const gaps = frames.slice(1).map((f, j) => f.t - frames[j].t).sort((a, b) => a - b);
const long = frames[frames.length - 1].t - frames[0].t;

console.log(`${file}`);
console.log(`  flashed in ${about.color ? 'colors' : 'white'}${about.level ? ' at ' + Math.round(100 * about.level) + '%' : ''}`);
console.log(`  ${about.parts} parts (${about.devices.map((d) => `${d.kind} ${d.leds} LEDs in ${d.parts}`).join('; ')}), film ${about.take}${about.pretend ? ', PRETEND camera' : ''}`);
console.log(`  ${frames.length} frames of ${W}x${H} over ${long.toFixed(1)} s: ${(frames.length / long).toFixed(1)} a second; between frames usually ${(1000 * gaps[gaps.length >> 1]).toFixed(0)} ms, at most ${(1000 * gaps[gaps.length - 1]).toFixed(0)} ms`);
console.log(`  camera ${about.camera ? about.camera.join('x') : '-'}; ${about.browser}`);
const said = (v) => (v.ok ? `found ${v.seen} of ${about.parts}` : `NOT READ: ${v.problem}`) + `; shake ${v.shake === undefined ? '-' : (+v.shake).toFixed(1)}, noise ${v.noise === undefined ? '-' : (+v.noise).toFixed(1)}, code began ${v.start === undefined || v.start === null ? '-' : (+v.start - frames[0].t).toFixed(2)} s into the film`;
console.log(`  on the phone: ${said(about.read)}`);
// (those films were flashed with the numbers in the order of the wire, before they were mixed up)
const plan = flashPlan(about.parts, { color: !!about.color, mixed: false }), began = Date.now(), view = readFilm(frames, W, H, plan, { tell: wants.includes('tell') });
console.log(`  here, now:    ${said(view)}  (${((Date.now() - began) / 1000).toFixed(1)} s)`);
console.log(`  how well the film follows the code (1 is exactly): phone ${about.read.sync === undefined ? '-' : (+about.read.sync).toFixed(2)}, here ${view.sync === undefined ? '-' : (+view.sync).toFixed(2)}`);
if (view.ok) { console.log(`  not found: ${view.parts.map((p, k) => (p ? null : k)).filter((k) => k !== null).join(' ') || 'none'}`); }

// how bright the whole picture was, through the film: the code should show in it as steps
const mean = frames.map((f) => { let s = 0; for (let p = 0; p < N; p += 7) { s += f.lum[p]; } return s / Math.ceil(N / 7); });
const lo = Math.min(...mean), hi = Math.max(...mean), bars = ' .:-=+*#%@';
console.log(`  brightness through the film (${lo.toFixed(1)} to ${hi.toFixed(1)}):`);
for (let j = 0; j < frames.length; j += 90) { console.log('    ' + mean.slice(j, j + 90).map((v) => bars[Math.min(9, Math.floor(10 * (v - lo) / (hi - lo + 1e-9)))]).join('')); }

function png(name, rgb, w, h) {                                    // a picture file, with nothing but what Node has
  const rows = Buffer.alloc((3 * w + 1) * h);
  for (let y = 0; y < h; y++) { Buffer.from(rgb.buffer, rgb.byteOffset + 3 * w * y, 3 * w).copy(rows, (3 * w + 1) * y + 1); }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  writeFileSync(name, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
  console.log(`  wrote ${name}`);
}
const gray = (lum) => { const rgb = new Uint8Array(3 * N); for (let p = 0; p < N; p++) { rgb[3 * p] = rgb[3 * p + 1] = rgb[3 * p + 2] = lum[p]; } return rgb; };
if (wants.includes('picture')) {
  const rgb = gray(frames[mean.indexOf(hi)].lum);
  if (view.ok) {
    view.parts.forEach((part, k) => {
      if (!part) { return; }
      const t = k / Math.max(1, about.parts - 1), color = [Math.round(60 + 195 * t), Math.round(160 - 100 * t), 255 - Math.round(60 * t)];
      for (let dy = -2; dy <= 2; dy++) { for (let dx = -2; dx <= 2; dx++) { const x = Math.round(part.x) + dx, y = Math.round(part.y) + dy; if (x >= 0 && y >= 0 && x < W && y < H && Math.abs(dx) + Math.abs(dy) < 4) { rgb.set(color, 3 * (y * W + x)); } } }
    });
  }
  png(file + '.png', rgb, W, H);
}
if (wants.includes('frames')) {                                    // each step, as the frame nearest its last quarter shows it
  const start = view.start !== undefined ? view.start : about.read.start !== undefined ? about.read.start : frames[0].t;
  plan.steps.forEach((step, n) => {
    const at = start + step.at + 0.75 * step.seconds;
    let best = 0; frames.forEach((f, j) => { if (Math.abs(f.t - at) < Math.abs(frames[best].t - at)) { best = j; } });
    png(`${file}.step${String(n).padStart(2, '0')}-${step.kind}${step.kind === 'bit' ? step.bit + (step.inverse ? 'n' : '') : ''}.png`, gray(frames[best].lum), W, H);
  });
}
