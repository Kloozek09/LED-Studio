// One walk round a light, looked at closely: how each film read, what the 3D answer says against the truth.
//   node tools/mapper/walk.mjs <scene> <parts> <easy|phone|rough> <places> <degrees apart> <seed> [degrees told]
//   e.g. node tools/mapper/walk.mjs dome 80 phone 4 90 1
import { flashPlan, readFilm, solve3d } from '../../studio/js/mapper.js';
import { SCENES, dice, film, walkRound, grade2d, grade3d, partPlaces, middleOf, PHONE, ROUGH, EASY } from './sim.mjs';
const [name = 'dome', parts = '80', kind = 'phone', views = '4', turn = '90', seed = '1', told = ''] = process.argv.slice(2);
const r = dice(Number(seed) * 3571 + Number(parts) + Number(views)), sc = SCENES[name](r, Number(parts)), plan = flashPlan(Number(parts));
const cams = walkRound(sc, Number(views), r, { turn: Number(turn) });
const { middle } = middleOf(sc);
console.log('true bearings:', cams.map((c) => (Math.atan2(c.place[0] - middle[0], c.place[2] - middle[2]) * 180 / Math.PI).toFixed(0)).join(' '), ' distances:', cams.map((c) => Math.hypot(c.place[0] - middle[0], c.place[2] - middle[2]).toFixed(2)).join(' '));
const seen = cams.map((cam, v) => { const shot = film(sc, cam, plan, r, { phone: PHONE, rough: ROUGH, easy: EASY }[kind]); const view = readFilm(shot.frames, shot.width, shot.height, plan); const g = grade2d(view, shot.truth); console.log(`film ${v}: seen ${view.seen}, visible ${g.visible}, middle miss ${g.middle.toFixed(2)} px, worst ${g.worst.toFixed(1)}, bad ${g.bad}, ghosts ${g.ghosts}`); return view; });
const counts = new Array(sc.parts).fill(0);
seen.forEach((v) => v.parts.forEach((p) => { if (p) { counts[p.id]++; } }));
console.log('parts seen from 0,1,2,3+ places:', [0, 1, 2, 3].map((n) => counts.filter((c) => (n < 3 ? c === n : c >= 3)).length).join(' '));
const answer = solve3d(seen, told ? { turn: Number(told), way: 1 } : {});
console.log('answer ok', answer.ok, answer.problem, 'miss', answer.miss && answer.miss.toFixed(2), 'lens', answer.lens && answer.lens.toFixed(3), '(true', (cams[0].lens / Math.max(cams[0].width, cams[0].height)).toFixed(3) + ')', 'guess', JSON.stringify(answer.guess), 'bearings', answer.bearings && answer.bearings.map((b) => b.toFixed(0)).join(' '), 'runner-up', answer.runnerUp && answer.runnerUp.toFixed(2), 'once', answer.once);
const g = grade3d(answer, sc);
console.log('grade', JSON.stringify({ placed: g.placed, middle: +(100 * g.middle).toFixed(1), worst: +(100 * g.worst).toFixed(1), near: g.near, mirrored: g.mirrored, lean: +g.lean.toFixed(1) }));
