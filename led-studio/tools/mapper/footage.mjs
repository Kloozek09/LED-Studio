// Makes video files of what the pretend camera films: pretend lights flashing the mapping code, as a phone in the
// hand would film them (grain, glare, a wandering and drifting hand, exposure that breathes). For watching, and
// for showing what the reader is given to work from. Needs ffmpeg on the path.
//
//   node footage.mjs <folder> [white=1] [gray=1] [seed=2026] [scale=3]
//
// One file a light: a curtain, a tree, the eaves of a house, a strip round a window, bulbs over a patio, a net over
// a shrub. Each is read as well, straight from the frames, and what was found is said.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { flashPlan, readFilm } from '../../studio/js/mapper.js';
import { dice, SCENES, standBefore, walkRound, film, PHONE, grade2d } from './sim.mjs';

const [folder, ...rest] = process.argv.slice(2), args = Object.fromEntries(rest.map((a) => a.split('=')));
if (!folder) { console.log('node footage.mjs <folder> [white=1] [gray=1] [seed=2026] [scale=3]'); process.exit(1); }
mkdirSync(folder, { recursive: true });
const scale = Number(args.scale || 3), seed = Number(args.seed || 2026);
const code = { color: !args.white, mixed: !args.gray }, kind = (args.white ? 'white' : 'colors') + (args.gray ? '-counted-up' : '');

for (const [name, parts, round] of [['curtain', 200, false], ['tree', 100, true], ['eaves', 60, false], ['strip', 40, false], ['bulbs', 30, false], ['dome', 80, true]]) {
  const r = dice(seed + parts), sc = SCENES[name](r, parts), plan = flashPlan(sc.parts, code);
  const cam = round ? walkRound(sc, 1, r, {})[0] : standBefore(sc, r, name === 'bulbs' ? { far: 1.3 } : {});
  const shot = film(sc, cam, plan, r, { ...PHONE, fps: 30, drift: 1.2 });
  const W = shot.width, H = shot.height, raw = Buffer.alloc(3 * W * H * shot.frames.length);
  shot.frames.forEach((f, j) => {
    if (f.rgb) { raw.set(f.rgb, 3 * W * H * j); return; }
    for (let i = 0, o = 3 * W * H * j; i < W * H; i++, o += 3) { raw[o] = raw[o + 1] = raw[o + 2] = f.lum[i]; }
  });
  const file = `${folder}/pretend-${name}-${sc.parts}-lights-${kind}.mp4`;
  const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '30', '-i', '-',
    '-vf', `scale=${W * scale}:${H * scale}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { input: raw, maxBuffer: 1 << 28 });
  if (made.status !== 0) { console.log(`${file}: ffmpeg failed: ${(made.stderr || made.error || '').toString().slice(0, 200)}`); continue; }
  const view = readFilm(shot.frames.filter((_, j) => j % 3 === 0), W, H, plan), g = view.ok ? grade2d(view, shot.truth) : null;
  console.log(`${file}: ${(shot.frames.length / 30).toFixed(1)} s of ${W * scale}x${H * scale}; read from it: ` + (g ? `${g.found} of ${g.visible} lights in view found, usually ${g.middle.toFixed(2)} px out (of the ${W} px picture)` : view.problem));
}
