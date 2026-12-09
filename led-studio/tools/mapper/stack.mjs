// Several films put together into one flat map (mapper.js's stackViews), tried on pretend lights.
//
// Each case films a light from two or three places a few steps apart, with part of the light missing from each
// film (as if something stood in the way), and stacks the films. The parts the first film found must stay exactly
// where it found them. The parts the later films add are measured against where the first film itself had them
// before they were taken out of it: how far off, in pixels of a 480-wide picture. (Against the first film's own
// reading, not the truth, so that this measures the putting together and not the reading, which bench.mjs measures.)
//
//   node stack.mjs [seeds=3] [only=curtain] [stiff=0.0003,0.003] [tilt=0,0.01] [power=1.5] [reach=2]
import { flashPlan, readFilm, stackViews } from '../../studio/js/mapper.js';
import { dice, SCENES, camera, middleOf, partPlaces, seen, film, PHONE } from './sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const seeds = Number(args.seeds || 3);

// name, parts, [which share of the wire each film cannot see: [from, to]], how far to the side each film stands (degrees)
const CASES = [
  ['curtain', 100, [[0.55, 0.85], [0.0, 0.2]], [-12, 14]],
  ['curtain', 100, [[0.35, 0.7], [0.0, 0.2], [0.8, 1.0]], [-15, 0, 15]],
  ['eaves', 60, [[0.7, 1.0], [0.0, 0.1]], [-10, 12]],
  ['eaves', 60, [[0.6, 1.0], [0.0, 0.25]], [-10, 12]],          // little shared, and the new parts far beyond it: hard
  ['strip', 40, [[0.5, 0.8], [0.0, 0.3]], [-8, 10]],
  ['bulbs', 30, [[0.6, 1.0], [0.0, 0.3]], [-10, 10]],
  ['curtain', 200, [[0.4, 0.75], [0.0, 0.3]], [-18, 18]],
  ['tree', 100, [[0.5, 0.8], [0.0, 0.2]], [-10, 12]],          // not flat at all: what a flat map of it can be
  ['bush', 80, [[0.5, 0.8], [0.0, 0.2]], [-8, 8]]
];

// (the films are made and read once; the putting together is then tried with every setting asked for, so that
// `stiff=0.0003,0.003 tilt=0,0.01,0.1` compares them on the same films)
const list = (v, d) => String(v || d).split(',').map(Number);
const runs = [];
for (const [name, parts, hidden, sides] of CASES) {
  if (args.only && args.only !== name) { continue; }
  const run = { name, parts, sides, flat: !['tree', 'bush', 'bulbs'].includes(name), hard: hidden[1][1] >= 0.25 && name === 'eaves', seeds: [] };
  for (let seed = 1; seed <= seeds; seed++) {
    const r = dice(seed * 7919 + parts), sc = SCENES[name](r, parts), plan = flashPlan(sc.parts), { middle, size } = middleOf(sc);
    const far = (size / 2) / Math.tan(33 * Math.PI / 180) * (sc.flat ? 1.35 : 2.2);
    const cams = sides.map((deg) => camera([middle[0] + far * Math.sin(deg * Math.PI / 180), 1.5 + 0.1 * r.bell(), middle[2] + far * Math.cos(deg * Math.PI / 180)],
      middle.map((m) => m + 0.04 * size * r.bell()), { roll: 3 * r.bell() }));
    let whole = null;
    const views = cams.map((cam, v) => {
      const shot = film(sc, cam, plan, r, PHONE), view = readFilm(shot.frames, shot.width, shot.height, plan), [from, to] = hidden[v];
      if (v === 0) { whole = view.parts; }
      view.parts = view.parts.map((p, k) => (k >= from * sc.parts && k < to * sc.parts ? null : p));       // something stood in the way
      return view;
    });
    const truth = partPlaces(sc).map((p) => seen(cams[0], p));
    let apart = 0;
    for (let k = 1; k < sc.parts; k++) { apart += Math.hypot(truth[k][0] - truth[k - 1][0], truth[k][1] - truth[k - 1][1]) / (sc.parts - 1); }
    run.seeds.push({ views, whole, apart });
  }
  runs.push(run);
}
const pad = (v, n) => String(v).padEnd(n);
let short = 0;
for (const stiff of list(args.stiff, 0)) {
  for (const tilt of list(args.tilt, 0)) {
    const options = { power: Number(args.power || 0) || undefined, reach: Number(args.reach || 0) || undefined, stiff: stiff || undefined, tilt: tilt || undefined };
    console.log(`\nstiff ${stiff || 'as shipped'}, tilt ${tilt || 'as shipped'}`);
    console.log(pad('light', 22) + pad('films', 7) + pad('placed', 12) + pad('kept still', 12) + pad('added', 8) + pad('off: usual', 12) + pad('worst', 8) + 'a part apart');
    for (const run of runs) {
      const sums = { placed: 0, added: 0, still: true, miss: [], apart: 0, loose: 0 };
      for (const { views, whole, apart } of run.seeds) {
        const map = stackViews(views, options);
        map.parts.forEach((p, k) => {
          if (!p) { return; }
          if (p.pass === 0) { sums.still = sums.still && p.x === views[0].parts[k].x && p.y === views[0].parts[k].y; return; }
          if (whole[k]) { sums.miss.push(Math.hypot(p.x - whole[k].x, p.y - whole[k].y)); }
        });
        sums.apart += apart / seeds; sums.placed += map.seen / seeds; sums.added += (map.seen - map.added[0]) / seeds; sums.loose += map.loose.length;
      }
      sums.miss.sort((a, b) => a - b);
      const usual = sums.miss[sums.miss.length >> 1] || 0, worst = sums.miss[Math.floor(0.95 * (sums.miss.length - 1))] || 0;
      const ok = sums.still && !sums.loose && (!run.flat || run.hard || (usual < 2.5 && worst < 12));
      if (!ok) { short++; }
      console.log(pad(`${run.name} ${run.parts}`, 22) + pad(run.sides.length, 7) + pad(`${sums.placed.toFixed(0)} of ${run.parts}`, 12) + pad(sums.still ? 'yes' : 'NO', 12) + pad(sums.added.toFixed(0), 8)
        + pad(usual.toFixed(2) + ' px', 12) + pad(worst.toFixed(1), 8) + sums.apart.toFixed(1) + ' px' + (sums.loose ? `  ${sums.loose} film(s) could not be laid against the rest` : '') + (ok ? '' : '  SHORT') + (run.flat ? '' : '  (not a flat light)') + (run.hard ? '  (hard: no mark)' : ''));
    }
  }
}
console.log(short ? `\n${short} case(s) fell short.` : '\nEvery case met its mark.');
