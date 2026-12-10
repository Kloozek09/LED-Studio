// Passes filmed as the owner's real ones were (9 December 2026): in a lit, cluttered room, hand-held, a few hundred
// lights on a string, the film cut to begin 0.6 s before the code is due and the reader told when that is. Reads each
// film as the phone does (a second reading, not following the hand, where the first looks to have gone astray) and
// says how many passes read at all, how many lights each found, and how far out the start was taken to be.
//
//   node tools/mapper/lit.mjs [scene=tree] [parts=200] [seeds=10] [size=2] [cam=lit] [fps=14] [answer=0.5] [reader=path/to/mapper.js]
//
// size: how many times 480 x 270 the film is (the hand's wandering and the lights' blur grow with it).
// reader: another copy of the mapper to read with (tools/mapper/saved/...), to set one against another.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { SCENES, dice, film, standBefore, grade2d, PHONE, ROUGH, LIT } from './sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const name = args.scene || 'tree', parts = Number(args.parts || 200), seeds = Number(args.seeds || 10), k = Number(args.size || 2), fps = Number(args.fps || 14);
// (any of the camera's numbers can be given too: shake=4 drift=1.2 texture=2 bounce=40 room=90 gain=200 ...)
const profile = { ...{ lit: LIT, phone: PHONE, rough: ROUGH }[args.cam || 'lit'] };
for (const key of Object.keys(args)) { if (key in profile || ['drift', 'texture', 'bounce', 'fade'].includes(key)) { profile[key] = Number(args[key]); } }
const { flashPlan, readFilm } = await import(args.reader ? pathToFileURL(resolve(args.reader)).href : '../../studio/js/mapper.js');
const mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

const rows = [];
for (let seed = 1; seed <= seeds; seed++) {
  const r = dice(seed * 7919 + parts), sc = SCENES[name](r, parts), plan = flashPlan(sc.parts, { color: true });
  const cam = standBefore(sc, r, { width: 480 * k, height: 270 * k, far: Number(args.far || 1) });
  const lead = 1.0, shot = film(sc, cam, plan, r, { ...profile, fps, blob: profile.blob * k, shake: profile.shake * k, drift: (profile.drift || 0) * k, lead, level: Number(args.level || 1) });
  // as the phone cuts it: nothing from more than 0.6 s before the code is due, and told when it is due
  // (answer=0.5: the server's answer reached the phone that much late, so the phone took the code to be due that much
  // later than it was, and cut the film and told the reader accordingly)
  const answer = Number(args.answer || 0), frames = shot.frames.filter((f) => f.t >= lead + answer - 0.6), told = { expect: lead + answer };
  const t0 = Date.now();
  let view = readFilm(frames, shot.width, shot.height, plan, told), second = false;
  if (!view.ok || view.shake > 0.04 * Math.max(shot.width, shot.height)) {
    const other = readFilm(frames, shot.width, shot.height, plan, { ...told, follow: false });
    if (other.ok && (!view.ok || other.seen > view.seen)) { view = other; second = true; }
  }
  const took = (Date.now() - t0) / 1000, truly = lead + profile.late;
  if (!view.ok) { rows.push({ seed, ok: false, problem: view.problem.slice(0, 44), trace: view.trace, took }); continue; }
  const g = grade2d(view, shot.truth);
  rows.push({ seed, ok: true, found: g.found, visible: g.visible, share: g.found / Math.max(1, g.visible), wrong: g.bad + g.ghosts, middle: g.middle, startOff: view.start - truly, shake: view.shake, second, took, trace: view.trace, pixels: shot.width * shot.height });
}
for (const row of rows) {
  console.log(row.ok
    ? `seed ${String(row.seed).padEnd(3)} read   found ${String(row.found).padStart(4)} of ${String(row.visible).padEnd(4)} (${(100 * row.share).toFixed(0).padStart(3)}%)  wrong ${String(row.wrong).padEnd(3)} out by ${row.middle.toFixed(2)} px  start ${(row.startOff >= 0 ? '+' : '') + row.startOff.toFixed(2)} s  steadied by ${row.shake}${row.second ? '  (second reading)' : ''}  flashing ${(100 * row.trace.flashing / row.pixels).toFixed(0)}% own ${row.trace.own} sync ${row.trace.first}, ${row.trace.second}  ${row.took.toFixed(1)} s`
    : `seed ${String(row.seed).padEnd(3)} FAILED ${row.problem}  first ${row.trace.first} began ${row.trace.began} (told ${row.trace.expected}) own ${row.trace.own} second ${row.trace.second}  ${row.took.toFixed(1)} s`);
}
const read = rows.filter((x) => x.ok);
console.log(`\n${name} ${parts}, ${480 * k}x${270 * k}, ${args.cam || 'lit'} camera, ${fps} frames a second${args.reader ? ', reader ' + args.reader : ''}:`);
console.log(`  passes read: ${read.length} of ${rows.length}` + (read.length ? `; lights found: ${(100 * read.reduce((s, x) => s + x.share, 0) / read.length).toFixed(1)}% of those in view (worst pass ${(100 * Math.min(...read.map((x) => x.share))).toFixed(0)}%); wrong: ${read.reduce((s, x) => s + x.wrong, 0)} in all; out by ${mid(read.map((x) => x.middle)).toFixed(2)} px (middle)` : ''));
