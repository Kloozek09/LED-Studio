// The camera mapping put through its paces on pretend lights (sim.mjs), where the truth is known.
//
//   node tools/mapper/bench.mjs geometry      the 3D sums alone, given where each part was seen (no film)
//   node tools/mapper/bench.mjs flat          one viewpoint: film -> where each part is in the picture
//   node tools/mapper/bench.mjs round         walking round a light: films -> the light in 3D
//   node tools/mapper/bench.mjs all           everything; exits 1 if anything falls short of its mark
//
// Add  seeds=5  to try each case that many times with different luck, and  only=tree  to pick cases by name.
import { flashPlan, readFilm, flatMap, solve3d } from '../../studio/js/mapper.js';
import { SCENES, dice, film, walkRound, standBefore, grade2d, grade3d, seen, EASY, PHONE, ROUGH } from './sim.mjs';

const args = Object.fromEntries(process.argv.slice(3).map((a) => a.split('=')));
const what = process.argv[2] || 'all', seeds = Number(args.seeds || 3), only = args.only || '';
// color=1: the code flashed in colors (a third as many steps); gray=1: the numbers in the order of the wire, not mixed up; level=0.4: the lights that much dimmer than full
const CODE = { ...(args.color ? { color: true } : {}), ...(args.gray ? { mixed: false } : {}) }, LEVEL = args.level ? { level: Number(args.level) } : {};
const failures = [];
const pad = (s, n) => String(s).padEnd(n), num = (v, d = 1) => (typeof v === 'number' && isFinite(v) ? v.toFixed(d) : String(v));
const mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const worst = (a) => (a.length ? Math.max(...a) : NaN);

// Where each part would be seen from a camera, without any film: the middle of its LEDs that are in view.
function glimpse(sc, cam, r, blur) {
  const sum = Array.from({ length: sc.parts }, () => [0, 0, 0, 0]);
  sc.leds.forEach((p, i) => {
    const [x, y, z] = seen(cam, p);
    let shows = 1;
    if (sc.out && sc.hides) {
      const d = cam.place.map((v, k) => v - p[k]), n = Math.hypot(...d), facing = (sc.out[i][0] * d[0] + sc.out[i][1] * d[1] + sc.out[i][2] * d[2]) / n;
      shows = facing > 0.1 ? 1 : facing < -0.15 ? 1 - sc.hides : 1 - sc.hides * (0.1 - facing) / 0.25;
    }
    const s = sum[sc.part[i]];
    if (z > 0.1 && x >= 0 && x < cam.width && y >= 0 && y < cam.height) { s[0] += x * shows; s[1] += y * shows; s[2] += shows; }
    s[3]++;
  });
  return { width: cam.width, height: cam.height, parts: sum.map((s, id) => (s[2] / s[3] > 0.35 ? { id, x: s[0] / s[2] + r.bell() * blur, y: s[1] / s[2] + r.bell() * blur, weight: s[2] } : null)) };
}

function geometry() {
  console.log('\nGEOMETRY: the 3D sums, given where each part was seen from each place (0.4 pixel of blur)');
  console.log(pad('light', 22), pad('walk', 26), pad('parts placed', 14), pad('out by (middle, worst) % of size', 34), pad('within 5%', 11), pad('lean', 7), 'notes');
  const cases = [
    ['dome', 4, { turn: 90 }, 'told 90'], ['dome', 4, { turn: 90 }, ''], ['dome', 6, { turn: 60 }, ''], ['dome', 3, { turn: 120 }, ''],
    ['tree', 4, { turn: 90 }, ''], ['tree', 6, { turn: 60 }, ''], ['tree', 8, { turn: 45 }, ''], ['tree', 4, { turn: 90, way: -1 }, ''],
    ['cone', 3, { turn: 60 }, ''], ['cone', 4, { turn: 90 }, ''], ['bush', 5, { turn: 72 }, ''], ['bush', 4, { turn: 90 }, ''],
    ['bulbs', 3, { turn: 40, from: -40, far: 1.2 }, ''], ['curtain', 3, { turn: 30, from: -30 }, '', 100], ['strip', 2, { turn: 40, from: -20 }, 'told 40'],
    ['tree', 5, { turn: 70, loose: 2 }, 'careless'], ['dome', 5, { turn: 50, loose: 2 }, 'careless'],
  ];
  for (const [name, views, walk, note, parts] of cases) {
    if (only && !name.includes(only)) { continue; }
    const placed = [], middle = [], bad = [], near = [], lean = [], turns = [], notes = new Set();
    for (let seed = 1; seed <= seeds; seed++) {
      const r = dice(seed * 977 + views), sc = SCENES[name](r, parts), cams = walkRound(sc, views, r, walk);
      const options = note.startsWith('told') ? { turn: Number(note.slice(5)), way: walk.way || 1 } : {};
      const answer = solve3d(cams.map((c) => glimpse(sc, c, r, 0.4)), options);
      if (!answer.ok) { notes.add(answer.problem.slice(0, 40)); placed.push(0); middle.push(1); bad.push(1); near.push(0); lean.push(90); continue; }
      const g = grade3d(answer, sc);
      placed.push(g.placed / sc.parts); middle.push(g.middle); bad.push(g.worst); near.push(g.near); lean.push(g.lean);
      if (g.mirrored) { notes.add('MIRRORED'); }
      if (answer.way !== (walk.way || 1)) { notes.add('way wrong'); }
      turns.push(answer.turn);
    }
    notes.add(`moves found: about ${num(mid(turns), 0)} degrees`);
    // (three places are too few for a solid thing, most of which is then seen from one place only: kept for the
    // record, held to a lower mark)
    const few = views < 4 && name === 'dome';
    if (few) { notes.add('too few places for a solid thing: lower mark'); }
    const ok = worst(middle) < 0.03 && mid(near) > (few ? 0.5 : 0.6) && !notes.has('MIRRORED') && worst(lean) < 12;
    if (!ok) { failures.push(`geometry: ${name} x${views} ${note}`); }
    console.log(pad(name, 22), pad(`${views} places, ${walk.turn} apart ${note}`, 26), pad(num(100 * mid(placed), 0) + '%', 14),
      pad(`${num(100 * mid(middle))}  ${num(100 * worst(bad))}`, 34), pad(num(100 * mid(near), 0) + '%', 11), pad(num(worst(lean), 0), 7), (ok ? '' : 'SHORT  ') + [...notes].join(', '));
  }
}

const CAMERAS = { easy: EASY, phone: PHONE, rough: ROUGH };

function flat() {
  console.log('\nFLAT: one viewpoint, film -> where each part is in the picture (pixels of a 480-wide picture)');
  console.log(pad('light', 22), pad('camera', 8), pad('code', 8), pad('seconds', 9), pad('found of visible', 18), pad('out by (middle, worst) px', 26), pad('wrong', 7), 'notes');
  const cases = [
    ['strip', 20, 'easy', 'gray'], ['strip', 20, 'phone', 'gray'], ['strip', 20, 'rough', 'gray'],
    ['eaves', 18, 'phone', 'gray'], ['eaves', 18, 'rough', 'gray'], ['curtain', 20, 'phone', 'gray'], ['curtain', 100, 'phone', 'gray'], ['curtain', 100, 'rough', 'gray'],
    ['bulbs', 15, 'phone', 'gray'], ['bulbs', 15, 'rough', 'gray'], ['short', 8, 'phone', 'gray'], ['short', 8, 'rough', 'gray'],
    ['dome', 80, 'phone', 'gray'], ['tree', 100, 'phone', 'gray'], ['tree', 100, 'rough', 'gray'], ['cone', 100, 'phone', 'gray'], ['bush', 40, 'rough', 'gray'],
  ];
  for (const [name, parts, kind, mode] of cases) {
    if (only && !name.includes(only)) { continue; }
    const share = [], middle = [], fair = [], bad = [], wrong = [], notes = new Set();
    let seconds = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = dice(seed * 1291 + parts), sc = SCENES[name](r, parts), plan = flashPlan(parts, CODE);
      const cam = sc.flat || name === 'bulbs' ? standBefore(sc, r, name === 'bulbs' ? { far: 1.3 } : {}) : walkRound(sc, 1, r, {})[0];
      const shot = film(sc, cam, plan, r, { ...CAMERAS[kind], ...LEVEL });
      const view = readFilm(shot.frames, shot.width, shot.height, plan);
      seconds = plan.seconds;
      if (!view.ok) { notes.add(view.problem.slice(0, 50)); share.push(0); middle.push(99); fair.push(99); bad.push(99); wrong.push(parts); continue; }
      const g = grade2d(view, shot.truth);
      share.push(g.share); middle.push(g.middle); fair.push(g.fair); bad.push(g.worst); wrong.push(g.bad + g.ghosts);
      if (view.shake) { notes.add(`steadied by ${view.shake}`); }
      const layout = flatMap(view);
      if (layout.coords.length !== 3 * parts || layout.coords.some((v) => !isFinite(v))) { notes.add('BAD MAP'); }
    }
    // The mark: nearly every visible part found, the usual miss under 2 pixels (for a long part, under a twentieth of
    // its length), hardly any part badly out. A cone of wire is seen straight through, so LEDs on its far side sit
    // behind LEDs on its near side in the picture and some cannot be told apart: it is held to a lower mark.
    const hard = name === 'cone';
    if (hard) { notes.add('see-through: lower mark'); }
    // (the rough camera is meant to be worse than anyone would film with: a part in ten may go astray there)
    const ok = hard ? Math.min(...share) >= 0.7 && mid(fair) < 4 && !notes.has('BAD MAP')
      : Math.min(...share) >= 0.85 && worst(fair) < 2 && worst(wrong) <= Math.max(2, (kind === 'rough' ? 0.1 : 0.06) * parts) && !notes.has('BAD MAP');
    if (!ok) { failures.push(`flat: ${name} ${parts} ${kind} ${mode}`); }
    console.log(pad(name, 22), pad(kind, 8), pad(mode, 8), pad(num(seconds), 9), pad(`${num(100 * mid(share), 0)}% (least ${num(100 * Math.min(...share), 0)}%)`, 18),
      pad(`${num(mid(middle), 2)}  ${num(worst(bad))}`, 26), pad(num(worst(wrong), 0), 7), (ok ? '' : 'SHORT  ') + [...notes].join(', '));
  }
}

function round() {
  console.log('\nROUND: walking round a light, filming from each place -> the light in 3D');
  console.log(pad('light', 22), pad('camera', 8), pad('walk', 22), pad('parts placed', 14), pad('out by (middle, worst) % of size', 34), pad('within 5%', 11), pad('lean', 7), 'notes');
  const cases = [
    ['dome', 80, 'phone', 4, { turn: 90 }], ['dome', 80, 'rough', 4, { turn: 90 }], ['dome', 80, 'phone', 6, { turn: 60 }],
    ['tree', 100, 'phone', 4, { turn: 90 }], ['tree', 100, 'phone', 6, { turn: 60 }], ['tree', 100, 'rough', 6, { turn: 60 }], ['tree', 100, 'phone', 6, { turn: 60, portrait: true }],
    ['cone', 100, 'phone', 4, { turn: 90 }], ['bush', 40, 'phone', 5, { turn: 72 }], ['bush', 40, 'rough', 5, { turn: 72 }],
    ['bulbs', 15, 'phone', 3, { turn: 40, from: -40, far: 1.2 }],
  ];
  for (const [name, parts, kind, views, walk] of cases) {
    if (only && !name.includes(only)) { continue; }
    const placed = [], middle = [], bad = [], near = [], lean = [], notes = new Set();
    for (let seed = 1; seed <= seeds; seed++) {
      const r = dice(seed * 3571 + parts + views), sc = SCENES[name](r, parts), plan = flashPlan(parts, CODE), cams = walkRound(sc, views, r, walk);
      const seenFrom = cams.map((cam) => { const shot = film(sc, cam, plan, r, { ...CAMERAS[kind], ...LEVEL }); return readFilm(shot.frames, shot.width, shot.height, plan); });
      const good = seenFrom.filter((v) => v.ok);
      if (good.length < seenFrom.length) { notes.add(`${seenFrom.length - good.length} film(s) unread`); }
      const answer = good.length >= 2 ? solve3d(good, {}) : { ok: false, problem: 'films unread' };
      if (!answer.ok) { notes.add(answer.problem.slice(0, 40)); placed.push(0); middle.push(1); bad.push(1); near.push(0); lean.push(90); continue; }
      const g = grade3d(answer, sc);
      placed.push(g.placed / sc.parts); middle.push(g.middle); bad.push(g.worst); near.push(g.near); lean.push(g.lean);
      if (g.mirrored) { notes.add('MIRRORED'); }
      notes.add(`miss ${num(answer.miss)}px`);
    }
    const hard = name === 'cone';                                  // (see-through: see the note in flat())
    if (hard) { notes.add('see-through: lower mark'); }
    const ok = (hard ? worst(middle) < 0.12 : worst(middle) < 0.04 && mid(near) > 0.6) && !notes.has('MIRRORED') && worst(lean) < 12;
    if (!ok) { failures.push(`round: ${name} ${kind} x${views}`); }
    console.log(pad(name, 22), pad(kind, 8), pad(`${views} places, ${walk.turn} apart${walk.portrait ? ', upright' : ''}`, 22), pad(num(100 * mid(placed), 0) + '%', 14),
      pad(`${num(100 * mid(middle))}  ${num(100 * worst(bad))}`, 34), pad(num(100 * mid(near), 0) + '%', 11), pad(num(worst(lean), 0), 7), (ok ? '' : 'SHORT  ') + [...notes].join(', '));
  }
}

const started = Date.now();
if (what === 'geometry' || what === 'all') { geometry(); }
if (what === 'flat' || what === 'all') { flat(); }
if (what === 'round' || what === 'all') { round(); }
console.log(`\n${failures.length ? failures.length + ' case(s) fell short:\n  ' + failures.join('\n  ') : 'Every case met its mark.'}  (${num((Date.now() - started) / 1000)} s)`);
process.exit(failures.length ? 1 : 0);
