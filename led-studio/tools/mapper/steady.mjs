// How steady is the 3D map of real passes as passes are added? For each session of passes kept by the server
// (map-passes/ beside the scene's files): the map from its first 2, 3, 4... passes, how well it fits what was seen,
// how long it took to work out, and how far the lights both maps place have moved from one to the next (after
// turning and sizing one onto the other). No film is involved: only where each pass found each light.
//
//   node tools/mapper/steady.mjs <folder of passes> [solver=path/to/mapper.js] [lens=0.49] [session=id]
//
// solver: another copy of the mapper to work the maps out with (tools/mapper/saved/...), to set one against another.
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { grade3d } from './sim.mjs';
const args = Object.fromEntries(process.argv.slice(3).map((a) => a.split('=')));
const { solve3d } = await import(args.solver ? pathToFileURL(resolve(args.solver)).href : '../../studio/js/mapper.js');
const dir = process.argv[2], opts = { way: 1, ...(args.lens ? { lensHint: Number(args.lens) } : {}) };
const all = readdirSync(dir).filter((n) => n.startsWith('pass-')).sort().map((n) => ({ n, d: JSON.parse(readFileSync(dir + '/' + n, 'utf8')) })).filter((x) => !x.d.failed);
const sessions = new Map();
for (const x of all) { (sessions.get(x.d.session) || sessions.set(x.d.session, []).get(x.d.session)).push(x); }
for (const [id, list] of sessions) {
  if (list.length < 3 || (args.session && id !== args.session)) { continue; }
  const views = list.map(({ d }) => { const parts = new Array(d.parts).fill(null); for (const [k, x, y, weight, pixels] of d.found) { parts[k] = { id: k, x, y, weight, pixels }; } return { ok: true, width: d.width, height: d.height, parts, seen: d.found.length }; });
  console.log(`\nsession ${id} (${list[0].n.slice(14, 20)}, ${list[0].d.code}): passes found ${views.map((v) => v.seen).join(', ')}`);
  let before = null;
  for (let k = 2; k <= views.length; k++) {
    const t0 = Date.now(), a = solve3d(views.slice(0, k), opts);
    if (!a.ok) { console.log(`  first ${k}: ${a.problem}`); before = null; continue; }
    let moved = '';
    if (before) {
      const both = a.points.map((p, i) => (p && before.points[i] ? p : null)), n = both.filter(Boolean).length;
      const sc = { leds: before.points.map((p) => p || [0, 0, 0]), parts: before.points.length, part: Int32Array.from(before.points, (_, i) => i) };
      const g = n >= 4 ? grade3d({ points: both }, sc) : null;
      moved = g ? `| against the map before: ${n} lights in both, moved usually ${(100 * g.middle).toFixed(1)}% of its size, ${(100 * (1 - g.near)).toFixed(0)}% of them by more than 5%${g.mirrored ? ', MIRRORED' : ''}` : '';
    }
    console.log(`  first ${k}: ${a.found} from two places, ${a.once} from one; miss ${a.miss.toFixed(2)} px, 90% within ${a.worst.toFixed(1)}; lens ${a.lens.toFixed(2)}; cameras at ${a.bearings.map((b) => b.toFixed(0)).join(' ')}; next best x${a.runnerUp.toFixed(1)}; ${((Date.now() - t0) / 1000).toFixed(1)} s ${moved}`);
    before = a;
  }
}
