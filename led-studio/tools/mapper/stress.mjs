// Where the film reader stops coping: one difficulty at a time, turned up until it fails.
//
//   node tools/mapper/stress.mjs            every sweep, on a strip round a window and on a string up a tree
//   node tools/mapper/stress.mjs shake      one sweep (shake, grain, far, glare, mirror, speed, late, dim, bright, telly, fade, focus)
//
// Each line is three films with different luck. "ok" needs every film read, nine parts in ten found, the usual miss
// under 2 pixels (of a 480-wide picture) and few parts badly out. The first setting of each sweep is an ordinary phone.
import { flashPlan, readFilm } from '../../studio/js/mapper.js';
import { SCENES, dice, film, walkRound, standBefore, grade2d, PHONE } from './sim.mjs';

const only = process.argv[2] || '';
const SWEEPS = {
  shake: ['hand shake, pixels', [1.2, 2.5, 4, 6, 9], (v) => ({ shake: v })],
  grain: ['film grain (of 255)', [3, 6, 12, 20, 30], (v) => ({ noise: v })],
  far: ['how far away (1 = fills the picture)', [1, 2, 3.5, 5, 8], (v) => ({ far: v })],
  glare: ['glare round each LED', [0.04, 0.1, 0.2, 0.35], (v) => ({ glare: v })],
  bright: ['LED brightness (255 is white-out)', [300, 600, 1500, 4000], (v) => ({ gain: v })],
  dim: ['LED brightness, dim', [300, 120, 60, 30, 15], (v) => ({ gain: v })],
  mirror: ['reflection in the ground, strength', [0, 0.3, 0.6, 0.9, 1.2], (v) => ({ mirror: v })],
  speed: ['camera frames a second', [30, 60, 24, 15, 10], (v) => ({ fps: v })],
  late: ['light answers late, seconds (and unevenly)', [0.1, 0.2, 0.3, 0.4], (v) => ({ late: v, jitter: v / 3, hiccup: 0.15 })],
  telly: ['television and passing car in shot', [0, 1], (v) => ({ telly: v, car: v })],
  fade: ['light fades between steps, seconds', [0, 0.1, 0.2, 0.3], (v) => ({ fade: v })],
  focus: ['size of each LED in the picture, pixels (out of focus is large)', [1.3, 0.7, 2.5, 4, 6], (v) => ({ blob: v })],
};
const pad = (s, n) => String(s).padEnd(n);
let fell = 0;
for (const [key, [title, values, change]] of Object.entries(SWEEPS)) {
  if (only && key !== only) { continue; }
  console.log(`\n${title}`);
  console.log(pad('', 10), pad('strip round a window (20 parts)', 44), 'string up a tree (100 parts)');
  for (const v of values) {
    const cells = [];
    for (const [name, parts] of [['strip', 20], ['tree', 100]]) {
      const share = [], miss = [], bad = [];
      let unread = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const r = dice(seed * 7919 + parts), sc = SCENES[name](r, parts), plan = flashPlan(parts), o = change(v);
        const cam = sc.flat ? standBefore(sc, r, { far: o.far }) : walkRound(sc, 1, r, { far: o.far })[0];
        const shot = film(sc, cam, plan, r, { ...PHONE, ...o });
        const view = readFilm(shot.frames, shot.width, shot.height, plan);
        if (!view.ok) { unread++; continue; }
        const g = grade2d(view, shot.truth);
        share.push(g.share); miss.push(g.fair); bad.push(g.bad + g.ghosts);
      }
      const worst = (a) => (a.length ? Math.max(...a) : 0), least = (a) => (a.length ? Math.min(...a) : 0);
      const ok = !unread && least(share) >= 0.9 && worst(miss) < 2 && worst(bad) <= Math.max(2, 0.06 * parts);
      if (!ok && v === values[0]) { fell++; }
      cells.push(pad(`${ok ? 'ok  ' : 'FAIL'} ${unread ? unread + ' unread, ' : ''}found ${(100 * least(share)).toFixed(0)}%, miss ${worst(miss).toFixed(2)} px, bad ${worst(bad)}`, 44));
    }
    console.log(pad(v, 10), cells.join(''));
  }
}
console.log(fell ? `\n${fell} sweep(s) failed at the ordinary-phone setting.` : '\nEvery sweep reads at the ordinary-phone setting; the lines marked FAIL show where each difficulty becomes too much.');
process.exit(fell ? 1 : 0);
