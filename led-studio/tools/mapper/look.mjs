// A close look at one film: what the reader made of each frame against what the pretend camera really did.
//   node tools/mapper/look.mjs <scene> <parts> <easy|phone|rough> <seed> [steps]
//   e.g. node tools/mapper/look.mjs curtain 100 rough 2
import { flashPlan, readFilm } from '../../studio/js/mapper.js';
import { SCENES, dice, film, walkRound, standBefore, grade2d, EASY, PHONE, ROUGH } from './sim.mjs';
const [name = 'strip', parts = '20', kind = 'easy', seed = '1'] = process.argv.slice(2);
const r = dice(Number(seed) * 1291 + Number(parts)), sc = SCENES[name](r, Number(parts)), plan = flashPlan(Number(parts));
const cam = sc.flat || name === 'bulbs' ? standBefore(sc, r, name === 'bulbs' ? { far: 1.3 } : {}) : walkRound(sc, 1, r, {})[0];
const shot = film(sc, cam, plan, r, { easy: EASY, phone: PHONE, rough: ROUGH }[kind]);
const view = readFilm(shot.frames, shot.width, shot.height, plan, { tell: true });
console.log('ok', view.ok, view.problem, 'seen', view.seen, 'sync', view.sync && view.sync.toFixed(3), 'start', view.start && view.start.toFixed(3), 'true lead', shot.lead.toFixed(3));
if (view.ok) {
  const keyFrame = view.settled[0][view.settled[0].length >> 1], key = shot.frames[keyFrame].hand;
  let worst = 0, sum = 0, n = 0;
  const lines = [];
  for (const [j, [dx, dy]] of view.slides) {
    const f = shot.frames[j], wantX = key[0] - f.hand[0], wantY = key[1] - f.hand[1];
    const err = Math.hypot(dx - wantX, dy - wantY);
    worst = Math.max(worst, err); sum += err; n++;
    if (err > 1.5) { lines.push(`  frame ${j} step ${f.step} (${plan.steps[f.step] && plan.steps[f.step].kind}): slid ${dx},${dy}  true ${wantX.toFixed(1)},${wantY.toFixed(1)}`); }
  }
  console.log(`slides: ${n} frames, mean error ${(sum / n).toFixed(2)} px, worst ${worst.toFixed(1)} px, off by more than 1.5 px: ${lines.length}`);
  console.log(lines.slice(0, 12).join('\n'));
  // do the settled frames really show their step?
  let mixed = 0;
  view.settled.forEach((list, i) => { for (const j of list) { if (shot.frames[j].step !== i) { mixed++; } } });
  console.log('settled frames that show another step:', mixed);
  const g = grade2d(view, shot.truth);
  console.log('grade', JSON.stringify(g));
  shot.truth.forEach((t, k) => { const p = view.parts[k]; if (t.visible && p && Math.hypot(p.x - t.x, p.y - t.y) > 5) { console.log(`  part ${k}: found ${p.x.toFixed(1)},${p.y.toFixed(1)} (${p.pixels} px, w ${p.weight.toFixed(0)})  truth ${t.x.toFixed(1)},${t.y.toFixed(1)}  also ${JSON.stringify((t.also || []).map((a) => a.map((v) => +v.toFixed(0))))}`); } });
}
if (view.ok && process.argv[6] === 'steps') {
  view.settled.forEach((list, i) => { const bad = list.filter((j) => shot.frames[j].step !== i); if (bad.length) { console.log(`  step ${i} (${plan.steps[i].kind}, due ${(view.start + plan.steps[i].at).toFixed(2)}-${(view.start + plan.steps[i].at + plan.steps[i].seconds).toFixed(2)}): frames ${list.map((j) => `${j}@${shot.frames[j].t.toFixed(2)}=${shot.frames[j].step}`).join(' ')}`); } });
}
