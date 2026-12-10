// The reader on films as a phone now takes them: the camera's full size, a dozen frames a second, in colors,
// packed (packFrame). Each light is filmed small as the bench films it, then three and four times the size with the
// hand's wandering that many times larger too, and what is found is set against the small film's.
//
//   node hires.mjs
import { flashPlan, readFilm, packFrame } from '../../studio/js/mapper.js';
import { dice, SCENES, standBefore, film, PHONE, grade2d } from './sim.mjs';
const cases = [['curtain', 100], ['strip', 40], ['eaves', 60], ['curtain', 200]];
console.log('light         size        code     fps  packed  frames  found      out by (middle, worst), px of a 480 picture   ghosts  steadied by  read in');
for (const [name, parts] of cases) {
  for (const [k, color, fps, pack] of [[1, false, 30, false], [3, false, 13, false], [3, true, 13, false], [3, true, 13, true], [4, true, 13, true]]) {
    const r = dice(977 + parts), sc = SCENES[name](r, parts), plan = flashPlan(sc.parts, { color });
    const cam = standBefore(sc, r, { width: 480 * k, height: 270 * k });
    const shot = film(sc, cam, plan, r, { ...PHONE, fps, blob: PHONE.blob * k, shake: PHONE.shake * k, level: color ? 0.4 : 1 });
    let frames = shot.frames;
    if (pack) { frames = frames.map((f) => { const N = shot.width * shot.height, rgba = new Uint8Array(4 * N); for (let i = 0; i < N; i++) { rgba[4 * i] = f.rgb[3 * i]; rgba[4 * i + 1] = f.rgb[3 * i + 1]; rgba[4 * i + 2] = f.rgb[3 * i + 2]; } return { t: f.t, ...packFrame(rgba, shot.width, shot.height, true) }; }); }
    const t0 = Date.now(), view = readFilm(frames, shot.width, shot.height, plan), took = (Date.now() - t0) / 1000;
    if (!view.ok) { console.log(name, parts, `${480 * k}x${270 * k}`, view.problem); continue; }
    const g = grade2d(view, shot.truth);
    console.log(`${(name + ' ' + parts).padEnd(13)} ${(480 * k + 'x' + 270 * k).padEnd(11)} ${(color ? 'colors' : 'white').padEnd(8)} ${String(fps).padEnd(4)} ${(pack ? 'yes' : 'no').padEnd(7)} ${String(frames.length).padEnd(7)} ${(g.found + ' of ' + g.visible).padEnd(10)} ${(g.middle / k).toFixed(2)}  ${(g.worst / k).toFixed(1)}`.padEnd(108) + ` ${String(g.ghosts).padEnd(7)} ${(view.shake + ' px').padEnd(12)} ${took.toFixed(1)} s`);
  }
}
