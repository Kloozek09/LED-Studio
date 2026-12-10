// Works the map out again from what a phone read of its passes (the server keeps each kept pass's data in
// map-passes/ beside the scene's other files: where in the picture each part was found, and a small still).
// For looking into a map that came out wrong, and for trying a change to the solver on real passes, without any film.
//
//   node passes.mjs <pass.json> <pass.json> ...              how far the passes agree, and the 3D map they make
//   node passes.mjs out=<folder> <pass.json> ...             also writes there: map.png (the map from the front, the
//                                                            side and above), map.json ({ coords, tall }, as
//                                                            api/map/save takes it) and each pass's still
//   (flat=1: the flat map of the passes stacked, in place of the 3D one; lens=0.49: the camera's lens, if known)
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { solve3d, checkViews, stackViews, toLayout } from '../../studio/js/mapper.js';

const args = process.argv.slice(2), files = args.filter((a) => !a.includes('=')).sort(), opts = Object.fromEntries(args.filter((a) => a.includes('=')).map((a) => a.split('=')));
if (!files.length) { console.log('node passes.mjs [out=<folder>] [flat=1] <pass.json> ...'); process.exit(1); }
const every = files.map((f) => JSON.parse(readFileSync(f, 'utf8')));
// (a pass that could not be read sent why, in numbers: said here, and left out of the map)
every.filter((v) => v.failed).forEach((v) => {
  console.log(`FAILED pass (take ${v.take}, ${v.code || '?'}): ${v.problem}`);
  if (v.trace) { console.log('   the reader went by: ' + JSON.stringify(v.trace)); }
  if (v.curve) { const lo = Math.min(...v.curve.map((c) => c[1])), hi = Math.max(...v.curve.map((c) => c[1])); console.log(`   ${v.curve.length} frames over ${v.curve[v.curve.length - 1][0]} s of ${v.width}x${v.height}; brightness ${lo} to ${hi}: ` + v.curve.map((c) => ' .:-=+*#%@'[Math.min(9, Math.floor(10 * (c[1] - lo) / (hi - lo + 1e-9)))]).join('')); }
});
const passes = every.filter((v) => !v.failed);
if (!passes.length) { process.exit(0); }
const views = passes.map((v) => {
  const parts = new Array(v.parts).fill(null);
  for (const [id, x, y, weight, pixels] of v.found) { parts[id] = { id, x, y, weight, pixels }; }
  return { ok: true, width: v.width, height: v.height, parts, seen: v.found.length };
});
passes.forEach((v, i) => console.log(`pass ${i + 1}: ${v.found.length} of ${v.parts} found, ${v.width}x${v.height}` + (v.code ? `, flashed in ${v.code} at ${Math.round(100 * (v.level || 1))}%` : '') + (v.read ? `, shake ${v.read.shake}, sync ${(+v.read.sync).toFixed(2)}` : '')));
const check = checkViews(views);
console.log('films two by two (agreeing of shared): ' + check.pairs.map((p) => `${p.a + 1}&${p.b + 1} ${p.good}/${p.shared}${p.sound ? '' : p.shared < 16 ? ' (too few to check)' : ' (NO RULE)'}`).join('  '));
console.log(`not found ${check.counts[0]}, found but not agreed ${check.counts[1]}, agreed ${check.counts[2]}`);

function png(name, rgb, w, h) {                                    // a picture file, with nothing but what Node has
  const rows = Buffer.alloc((3 * w + 1) * h);
  for (let y = 0; y < h; y++) { Buffer.from(rgb.buffer, rgb.byteOffset + 3 * w * y, 3 * w).copy(rows, (3 * w + 1) * y + 1); }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  writeFileSync(name, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
}

let layout, placed;
if (opts.flat) {
  const flat = stackViews(views);
  console.log(`flat: ${flat.seen} placed; each pass added ${flat.added.join(', ')}` + (flat.loose.length ? `; could not be lined up: pass ${flat.loose.map((v) => v + 1).join(', ')}` : ''));
  placed = Array.from({ length: passes[0].parts }, (_, k) => (flat.parts[k] ? [flat.parts[k].x, -flat.parts[k].y, 0] : null));
  layout = toLayout(placed);
} else {
  const a = solve3d(views, { ...(opts.free ? {} : { way: 1 }), ...(opts.lens ? { lensHint: Number(opts.lens) } : {}) });
  if (!a.ok) { console.log('3D: ' + a.problem); process.exit(0); }
  console.log(`3D: ${a.found} placed from two or more places, ${a.once} from one, ${a.parts - a.found - a.once} set between their neighbors`);
  console.log(`    ${a.built ? 'built up pass by pass' : 'settled all at once from a guess at the walk'}` + (a.left && a.left.length ? `; left out as not fitting: pass ${a.left.map((v) => v + 1).join(', ')}` : ''));
  console.log(`    usually ${a.miss.toFixed(2)} px from what was seen, nine in ten within ${a.worst.toFixed(1)} px; lens ${a.lens.toFixed(2)}; cameras stood at ${a.bearings.map((b) => b.toFixed(0)).join(', ')} degrees round; next best answer ${a.runnerUp.toFixed(2)} times worse`);
  placed = a.points; layout = { coords: a.coords, tall: a.tall };
}
if (opts.out) {
  const S = 420, rgb = new Uint8Array(3 * 3 * S * S).fill(12), n = layout.coords.length / 3, k = Math.min(190, 380 / Math.max(layout.tall, 0.1));
  const dot = (x, y, color, r) => { for (let dy = -r; dy <= r; dy++) { for (let dx = -r; dx <= r; dx++) { const px = Math.round(x) + dx, py = Math.round(y) + dy; if (px >= 0 && py >= 0 && px < 3 * S && py < S) { rgb.set(color, 3 * (py * 3 * S + px)); } } } };
  for (const known of [false, true]) {                            // placed parts over the ones set between their neighbors (gray)
    for (let i = 0; i < n; i++) {
      if (!!placed[i] !== known) { continue; }
      const x = layout.coords[3 * i], y = layout.coords[3 * i + 1] * layout.tall, z = layout.coords[3 * i + 2], t = i / Math.max(1, n - 1);
      const color = known ? [Math.round(60 + 195 * t), Math.round(170 - 110 * t), Math.round(255 - 60 * t)] : [80, 80, 80];
      dot(S / 2 + k * x, S - 20 - k * y, color, known ? 1 : 0);                 // from the front
      dot(S + S / 2 + k * z, S - 20 - k * y, color, known ? 1 : 0);             // from the side
      dot(2 * S + S / 2 + k * x, S / 2 - k * z, color, known ? 1 : 0);          // from above
    }
  }
  png(`${opts.out}/map.png`, rgb, 3 * S, S);
  writeFileSync(`${opts.out}/map.json`, JSON.stringify(layout));
  passes.forEach((v, i) => { if (v.still && v.still.startsWith('data:image/jpeg;base64,')) { writeFileSync(`${opts.out}/pass-${i + 1}.jpg`, Buffer.from(v.still.slice(23), 'base64')); } });
  console.log(`wrote map.png, map.json and the stills to ${opts.out}`);
}
