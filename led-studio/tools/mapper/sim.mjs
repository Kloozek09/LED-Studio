// Pretend lights, a pretend camera, and the film it would take of them: the test bench for studio/js/mapper.js.
//
// Nothing here is part of LED Studio as it runs; it is for trying the camera mapping where the truth is known.
// A scene is a light whose LEDs sit at known places in a room (metres, y up), wired in a known order and shared out
// among the parts the light takes colors for. A camera films it flashing the mapping code, with what a real phone
// adds: blur and glare round each LED, noise, a wandering hand, exposure that breathes, frames caught half way
// through a change, a light that answers late, reflections, a lamp or a television in the background, the far side
// of a tree hidden by the tree. What mapper.js makes of the film is then measured against the truth.
//
// It imports nothing, so that in TEST MODE (temporary: see testmode.py) the server can hand this one file to the
// mobile view as its pretend camera (/pretend-camera.js).

export function dice(seed) {                                      // the same numbers every time for the same seed
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next.bell = () => { let u = 0; while (!u) { u = next(); } return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next()); };
  next.between = (lo, hi) => lo + (hi - lo) * next();
  return next;
}

// ---------- scenes ----------

function along(path, count) {                                     // `count` points evenly along a line through the given corners
  const legs = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) { const d = Math.hypot(...path[i].map((v, k) => v - path[i - 1][k])); legs.push(d); total += d; }
  const out = [];
  for (let n = 0; n < count; n++) {
    let s = total * (n + 0.5) / count, i = 0;
    while (i < legs.length - 1 && s > legs[i]) { s -= legs[i]; i++; }
    const m = s / legs[i];
    out.push(path[i].map((v, k) => v + (path[i + 1][k] - v) * m));
  }
  return out;
}
function shared(count, parts) {                                    // which part each LED belongs to, as a light shares a frame out
  const part = new Int32Array(count);
  for (let k = 0; k < parts; k++) { for (let j = Math.floor(k * count / parts); j < Math.floor((k + 1) * count / parts); j++) { part[j] = k; } }
  return part;
}
const scene = (name, leds, parts, more = {}) => ({ name, leds, parts, part: shared(leds.length, parts), out: null, hides: 0, flat: false, ...more });

export const SCENES = {
  // a strip round a window, on a wall
  strip: (r, parts = 20) => scene('strip round a window', along([[-1.5, 0.2, 0], [-1.5, 1.7, 0], [1.5, 1.7, 0], [1.5, 0.2, 0]], parts * 12), parts, { flat: true }),
  // permanent lights along the eaves, up and over a gable
  eaves: (r, parts = 18) => scene('lights along the eaves', along([[-4, 2.5, 0], [-1.6, 2.5, 0], [0, 4, 0], [1.6, 2.5, 0], [4, 2.5, 0]], parts * 4), parts, { flat: true }),
  // a curtain of 20 drops of 26, wired down one drop and up the next
  curtain: (r, parts = 20) => {
    const leds = [];
    for (let c = 0; c < 20; c++) { for (let j = 0; j < 26; j++) { const row = c % 2 ? 25 - j : j; leds.push([-0.75 + c * 0.079, 2.2 - row * 0.08, 0]); } }
    return scene('curtain of 520', leds, parts, { flat: true });
  },
  // a string of bulbs zig-zagging over a patio, sagging between its hooks: not flat, and seen from below
  bulbs: (r, parts = 15) => {
    const hooks = [[-3, 2.6, -2], [3, 2.7, -1.2], [-3, 2.6, -0.2], [3, 2.7, 0.8], [-3, 2.6, 1.8]];
    const leds = along(hooks, parts * 2).map((p, i, all) => { const m = (i % (all.length / 4)) / (all.length / 4); return [p[0], p[1] - 0.35 * Math.sin(Math.PI * m), p[2]]; });
    return scene('bulbs over a patio', leds, parts);
  },
  // a net of 160 over a round shrub: strands from a hub on top, zig-zag; the shrub hides its far side
  dome: (r, parts = 80) => {
    const leds = [], out = [];
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 10; j++) {
        const k = i % 2 ? j : 9 - j, a = (150 * Math.PI / 180) * (k + 0.5 + 0.5 * (i % 2)) / 10.5, turn = 2 * Math.PI * i / 16;
        const n = [Math.sin(a) * Math.cos(turn), Math.cos(a), Math.sin(a) * Math.sin(turn)];
        leds.push([0.45 * n[0], 0.55 + 0.45 * n[1], 0.45 * n[2]]); out.push(n);
      }
    }
    return scene('net over a shrub', leds, parts, { out, hides: 1 });
  },
  // a string wound up a Christmas tree; the tree hides most of its far side
  tree: (r, parts = 100) => {
    const leds = [], out = [], count = parts * 2, turns = 9;
    for (let n = 0; n < count; n++) {
      const m = (n + 0.5) / count, a = 2 * Math.PI * turns * m + r.bell() * 0.05, high = 0.15 + 1.75 * m, reach = 0.62 * (1 - 0.88 * m) + r.bell() * 0.02;
      leds.push([reach * Math.cos(a), high, reach * Math.sin(a)]); out.push([Math.cos(a) * 0.95, 0.3, Math.sin(a) * 0.95]);
    }
    return scene('string up a tree', leds, parts, { out, hides: 0.9 });
  },
  // a cone tree of wire: strands from the top to the ground and a star; you see straight through it
  cone: (r, parts = 100) => {
    const leds = [];
    for (let i = 0; i < 18; i++) { for (let k = 0; k < 17; k++) { const down = (k + 0.5) / 17, turn = 2 * Math.PI * i / 18; leds.push([0.4 * down * Math.cos(turn), 1.65 * (1 - down), 0.4 * down * Math.sin(turn)]); } }
    for (let j = 0; j < 10; j++) { const reach = 0.11 * (j % 2 ? 0.45 : 1), a = Math.PI / 2 - 2 * Math.PI * j / 10; leds.push([reach * Math.cos(a), 1.76 + reach * Math.sin(a), 0]); }
    return scene('cone tree of wire', leds, parts);
  },
  // a string wound loosely round a bush, any old way
  bush: (r, parts = 40) => {
    const leds = [], out = [];
    let a = r.between(0, 6.28), b = 0.3;
    for (let n = 0; n < parts * 3; n++) {
      a += 0.16 + r.bell() * 0.05; b = Math.min(2.6, Math.max(0.25, b + 0.016 + r.bell() * 0.03));
      const d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
      leds.push([0.7 * d[0], 0.6 + 0.5 * d[1], 0.55 * d[2]]); out.push(d);
    }
    return scene('string round a bush', leds, parts, { out, hides: 0.95 });
  },
  // a short strip of few sections
  short: (r, parts = 8) => scene('short strip', along([[-0.6, 1, 0], [0.6, 1.1, 0]], parts * 6), parts, { flat: true }),
};

export function middleOf(sc) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of sc.leds) { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } }
  return { middle: lo.map((v, i) => (v + hi[i]) / 2), size: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), lo, hi };
}
export function partPlaces(sc) {                                    // the truth: the middle of each part
  const sum = Array.from({ length: sc.parts }, () => [0, 0, 0, 0]);
  sc.leds.forEach((p, i) => { const s = sum[sc.part[i]]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; });
  return sum.map((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]]);
}

// ---------- the camera ----------

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a) || 1; return a.map((v) => v / n); };

// A camera standing at `place`, looking at `target`. fov: how wide its longer side sees, in degrees. roll: tilted
// sideways by this many degrees (nobody holds a phone dead level).
export function camera(place, target, options = {}) {
  const width = options.width || 480, height = options.height || 270, fov = options.fov || 66;
  const f = unit(target.map((v, i) => v - place[i]));
  let right = unit(cross(f, [0, 1, 0])), up = cross(right, f);
  const roll = (options.roll || 0) * Math.PI / 180;
  if (roll) { const c = Math.cos(roll), s = Math.sin(roll), r2 = right.map((v, i) => c * v + s * up[i]); up = up.map((v, i) => c * v - s * right[i]); right = r2; }
  return { place, right, up, forward: f, width, height, lens: Math.max(width, height) / 2 / Math.tan(fov * Math.PI / 360) };
}
export function seen(cam, p) {                                      // where a point lands in the picture: [x, y, how far away]
  const d = p.map((v, i) => v - cam.place[i]), z = dot(d, cam.forward);
  return [cam.width / 2 + cam.lens * dot(d, cam.right) / z, cam.height / 2 - cam.lens * dot(d, cam.up) / z, z];
}
// The places a person films from, walking round the light. turn: degrees between one and the next; way: 1 to their
// right. loose: how carelessly (0 exact; 1 is angles off by 15 degrees or so, nearer and further, higher and lower).
export function walkRound(sc, views, r, options = {}) {
  const { middle, size, lo, hi } = middleOf(sc), turn = options.turn || 90, way = options.way || 1, loose = options.loose === undefined ? 1 : options.loose;
  const fov = options.fov || 66, far = (options.far || 1) * (size / 2) / Math.tan(fov * Math.PI / 360) * (options.portrait ? 1.4 : 2.2);
  const out = [];
  for (let v = 0; v < views; v++) {
    const a = (options.from || 0) + way * turn * v + loose * r.bell() * 12, d = far * (1 + loose * r.bell() * 0.12);
    const place = [middle[0] + d * Math.sin(a * Math.PI / 180), Math.max(0.5, (options.eye || 1.45) + loose * r.bell() * 0.12), middle[2] + d * Math.cos(a * Math.PI / 180)];
    const aim = middle.map((m, i) => m + loose * r.bell() * 0.06 * size);
    out.push(camera(place, aim, { fov, roll: loose * r.bell() * 3, width: options.portrait ? 270 : 480, height: options.portrait ? 480 : 270 }));
  }
  return out;
}
// One place to film a flat light from: in front of it, a little to one side and looking up or down, as people stand.
export function standBefore(sc, r, options = {}) {
  const { middle, size } = middleOf(sc), fov = options.fov || 66, loose = options.loose === undefined ? 1 : options.loose;
  const far = (options.far || 1) * (size / 2) / Math.tan(fov * Math.PI / 360) * 1.35;
  const side = loose * r.bell() * 0.35, place = [middle[0] + far * Math.sin(side), options.eye || 1.5, middle[2] + far * Math.cos(side)];
  return camera(place, middle.map((m, i) => m + loose * r.bell() * 0.05 * size), { fov, roll: loose * r.bell() * 3, width: options.width, height: options.height });
}

// ---------- the film ----------

export const EASY = { fps: 30, blob: 1.3, glare: 0.04, gain: 300, noise: 1.5, room: 8, shake: 0, breathe: 0, late: 0.08, jitter: 0.01, hiccup: 0, drop: 0, mirror: 0, lamp: 0, telly: 0, car: 0, exposure: 0.6, fade: 0 };
export const PHONE = { ...EASY, noise: 3, room: 14, shake: 1.2, breathe: 0.25, late: 0.1, jitter: 0.03, hiccup: 0.05, drop: 0.02, lamp: 1, exposure: 0.9 };
// A lit room, as the owner's real passes were filmed in (9 December 2026): the room's lamps are on, so the picture is
// bright all over (about 90 of 255, the lights adding a tenth to that) and full of things with hard edges, which a
// moving hand makes swing as much as a light flashing does; the walls take up the lights' glow; the hand wanders
// further and sinks; and the lights begin about 0.18 s after they are told to.
export const LIT = { ...PHONE, room: 80, texture: 1, bounce: 22, shake: 2.2, drift: 0.5, breathe: 0.3, late: 0.18, jitter: 0.04, noise: 3.5 };
export const ROUGH = { ...PHONE, noise: 5, room: 26, shake: 2.6, breathe: 0.4, jitter: 0.05, hiccup: 0.12, drop: 0.05, mirror: 0.45, telly: 1, car: 1, glare: 0.08, fps: 24 };

// Films the scene flashing `plan` from `cam`. Returns { frames, width, height, truth: [{ x, y, glow } per part] }.
export function film(sc, cam, plan, r, options = {}) {
  const o = { ...PHONE, ...options }, W = cam.width, H = cam.height, N = W * H;
  // -- each part's own light in the picture (and where its middle truly is) --
  const light = Array.from({ length: sc.parts }, () => new Map());
  const truth = Array.from({ length: sc.parts }, () => ({ x: 0, y: 0, glow: 0, leds: [] }));
  const { middle, size } = middleOf(sc), usual = Math.hypot(...cam.place.map((v, i) => v - middle[i]));
  const splash = (map, x, y, peak, sigma) => {
    const reach = Math.ceil(3 * sigma), x0 = Math.round(x), y0 = Math.round(y);
    for (let yy = y0 - reach; yy <= y0 + reach; yy++) {
      if (yy < 0 || yy >= H) { continue; }
      for (let xx = x0 - reach; xx <= x0 + reach; xx++) {
        if (xx < 0 || xx >= W) { continue; }
        const v = peak * Math.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sigma * sigma));
        if (v > 0.05) { map.set(yy * W + xx, (map.get(yy * W + xx) || 0) + v); }
      }
    }
  };
  sc.leds.forEach((p, i) => {
    const [x, y, z] = seen(cam, p);
    if (z <= 0.1) { return; }
    let shows = 1;
    if (sc.out && sc.hides) {                                       // on the far side of something solid: hidden, or nearly
      const facing = dot(sc.out[i], unit(cam.place.map((v, k) => v - p[k])));
      shows = facing > 0.1 ? 1 : facing < -0.15 ? 1 - sc.hides : 1 - sc.hides * (0.1 - facing) / 0.25;
    }
    const peak = o.gain * shows * (usual / z) ** 2 * (0.85 + 0.3 * r());
    if (peak < 0.5) { return; }
    const part = sc.part[i];
    splash(light[part], x, y, peak, o.blob);
    if (o.glare) { splash(light[part], x, y, peak * o.glare, o.blob * 5); }
    if (o.mirror) {                                                // wet ground, or a window: the light again, fainter and smeared
      const [mx, my, mz] = seen(cam, [p[0], -p[1] - 0.02, p[2]]);
      if (mz > 0.1) { splash(light[part], mx, my, peak * o.mirror * 0.6, o.blob * 1.8); }
    }
    if (x >= 0 && x < W && y >= 0 && y < H) { truth[part].x += x * peak; truth[part].y += y * peak; truth[part].glow += peak; truth[part].leds.push([x, y, peak]); }
  });
  truth.forEach((t) => {
    if (!t.glow) { return; }
    t.x /= t.glow; t.y /= t.glow;
    // A part whose LEDs are in two places (the end of one strand and the start of the next) has no one middle: the
    // middle of each cluster of its LEDs counts as right too.
    const gaps = t.leds.slice(1).map((l, i) => Math.hypot(l[0] - t.leds[i][0], l[1] - t.leds[i][1])).sort((a, b) => a - b);
    const wide = Math.max(8, 3 * (gaps[0] || 0));
    t.also = [];
    let group = [];
    t.leds.forEach((l, i) => {
      if (i && Math.hypot(l[0] - t.leds[i - 1][0], l[1] - t.leds[i - 1][1]) > wide) { t.also.push(group); group = []; }
      group.push(l);
    });
    t.also.push(group);
    t.also = t.also.map((g) => { const w = g.reduce((s, l) => s + l[2], 0); return [g.reduce((s, l) => s + l[0] * l[2], 0) / w, g.reduce((s, l) => s + l[1] * l[2], 0) / w]; });
  });
  const most = Math.max(...truth.map((t) => t.glow));
  truth.forEach((t) => { t.visible = t.glow > 0.12 * most; });
  // -- the room: a dim gradient, perhaps a street lamp, a television, a passing car --
  const room = new Float32Array(N);
  for (let p = 0; p < N; p++) { room[p] = o.room * (0.6 + 0.8 * (p / W | 0) / H) + 3 * Math.sin((p % W) / 37) * Math.cos((p / W | 0) / 23); }
  if (o.texture) {
    // things in a lit room: lighter and darker than the wall behind them, with hard edges, some of them striped
    // (shelves, blinds, a radiator). A hand that moves makes every edge of them swing.
    for (let k = 0; k < Math.round(34 * o.texture); k++) {
      const x0 = Math.round(r.between(-0.1, 1) * W), y0 = Math.round(r.between(-0.1, 1) * H), w = Math.round(r.between(0.03, 0.3) * W), h = Math.round(r.between(0.03, 0.3) * H);
      const v = r.between(-0.75, 1.1) * o.room, stripes = r() < 0.3 ? Math.round(r.between(3, 9)) : 0, upright = r() < 0.5;
      for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) {
        for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) {
          if (stripes && Math.floor((upright ? x : y) / stripes) % 2) { continue; }
          room[y * W + x] = Math.max(3, room[y * W + x] + v);
        }
      }
    }
  }
  // (the walls and the ceiling take up the lights' glow: more near the middle of the picture, where the lights are)
  const wall = o.bounce ? Float32Array.from({ length: N }, (_, p) => 0.45 + 0.55 * Math.exp(-(((p % W) / W - 0.5) ** 2 + ((p / W | 0) / H - 0.5) ** 2) / 0.18)) : null;
  if (o.lamp) { const m = new Map(); splash(m, W * r.between(0.05, 0.95), H * r.between(0.05, 0.3), 400, 4); splash(m, W * 0.5, H * 0.5, 30, 60); for (const [p, v] of m) { room[p] += v; } }
  const telly = o.telly ? { x: W * r.between(0.05, 0.75) | 0, y: H * r.between(0.55, 0.85) | 0, w: 46, h: 26, level: 120, until: 0 } : null;
  const car = o.car ? { at: r.between(0.2, 0.7) * (plan.seconds + 2), y: H * r.between(0.6, 0.9) } : null;
  // -- when the light really shows each step: it answers a little late, never by the same amount twice --
  const lead = options.lead === undefined ? r.between(0.6, 1.4) : options.lead;
  const shown = plan.steps.map((s) => lead + s.at + o.late + Math.abs(r.bell()) * o.jitter + (r() < o.hiccup ? r.between(0.08, 0.16) : 0));
  for (let i = 1; i < shown.length; i++) { shown[i] = Math.max(shown[i], shown[i - 1] + 0.02); }
  const stepAt = (t) => { let i = -1; while (i + 1 < shown.length && shown[i + 1] <= t) { i++; } return i < 0 || t > lead + plan.seconds + o.late ? -1 : i; };
  // (a plan in colors is filmed in colors: each of red, green and blue as a picture of its own, the camera seeing a
  // little of each color in the others, `cross`, and every one burning out at full white as a real one does)
  const colors = plan.color ? 3 : 1, level = o.level === undefined ? 1 : o.level, cross = o.cross === undefined ? 0.12 : o.cross;
  const stepLight = new Map();
  const lightOf = (i, c = 0) => {
    const key = i * 3 + c;
    if (!stepLight.has(key)) {
      const a = new Float32Array(N);
      if (i >= 0) { plan.steps[i].lit.forEach((on, k) => { if (plan.color ? (plan.steps[i].rgb[k] >> c) & 1 : on) { for (const [p, v] of light[k]) { a[p] += v * level; } } }); }
      stepLight.set(key, a);
      if (stepLight.size > 24 * colors) { stepLight.delete(stepLight.keys().next().value); }
    }
    return stepLight.get(key);
  };
  // -- frame by frame --
  const frames = [], end = lead + plan.seconds + r.between(0.5, 1.0), gap = 1 / o.fps, open = gap * o.exposure;
  let sx = 0, sy = 0, eye = 1, share = 0;
  // how much of the picture's brightness is the light's, when all of it is lit: a light that fills the picture makes
  // the exposure breathe a lot, a small one in a lit street hardly at all
  const roomLevel = room.reduce((s, v) => s + v, 0) / N, allLit = light.reduce((s, m) => { let v = 0; for (const x of m.values()) { v += x; } return s + v; }, 0) / N;
  const sway = allLit / (roomLevel + allLit);
  // grain: bell-shaped numbers drawn once and then picked at random, which is far cheaper than making one a pixel
  const bells = new Float32Array(65536);
  for (let i = 0; i < bells.length; i++) { bells[i] = r.bell(); }
  let pick = (r() * 4294967296) >>> 0 || 1;
  const fast = () => { pick ^= pick << 13; pick ^= pick >>> 17; pick ^= pick << 5; return bells[pick & 65535]; };
  const blend = new Float32Array(N), blends = plan.color ? [blend, new Float32Array(N), new Float32Array(N)] : [blend];
  for (let t = 0; t < end; t += gap) {
    // the hand wanders, pulled back towards where it was
    sx += -sx * gap / 0.6 + r.bell() * o.shake * Math.sqrt(2 * gap / 0.6); sy += -sy * gap / 0.6 + r.bell() * o.shake * Math.sqrt(2 * gap / 0.6);
    // what the light showed while the shutter was open: often one step, sometimes parts of two. (A light that fades
    // from one step to the next, taking `fade` seconds over it, shows a mixture for that long.)
    const b = stepAt(t), began = b >= 0 ? shown[b] : lead + plan.seconds + o.late;
    const a = o.fade && t - open / 2 < began + o.fade ? (b >= 0 ? b - 1 : shown.length - 1) : stepAt(t - open);
    for (let c = 0; c < colors; c++) { blends[c].set(lightOf(b, c)); }
    let lit = b >= 0 ? plan.steps[b].share : 0;
    if (a !== b) {
      const part = o.fade ? Math.min(1, Math.max(0, (began + o.fade - (t - open / 2)) / o.fade)) : Math.min(1, Math.max(0, (began - (t - open)) / open));
      for (let c = 0; c < colors; c++) { const old = lightOf(a, c), mix = blends[c]; for (let p = 0; p < N; p++) { mix[p] = mix[p] * (1 - part) + old[p] * part; } }
      lit = lit * (1 - part) + (a >= 0 ? plan.steps[a].share : 0) * part;
    }
    share += (lit - share) * Math.min(1, gap / 0.25);              // the exposure follows the brightness, a little behind
    eye = 1 - o.breathe * (share - 0.5) * 1.6 * sway;
    if (r() < o.drop && frames.length > 3) { continue; }
    if (telly && t > telly.until) { telly.level = r.between(30, 230); telly.until = t + r.between(0.15, 0.7); }
    // (drift: besides wandering, the hand sinks or swings steadily one way, so many pixels a second, as a tiring arm does)
    const hx = sx + (o.drift || 0) * t * 0.5, hy = sy + (o.drift || 0) * t * 0.866;
    const lum = new Uint8Array(N), rgb = plan.color ? new Uint8Array(3 * N) : null, fx = Math.floor(hx), fy = Math.floor(hy), ax = hx - fx, ay = hy - fy;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const x0 = Math.min(W - 1, Math.max(0, x + fx)), y0 = Math.min(H - 1, Math.max(0, y + fy)), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
        const p00 = y0 * W + x0, p01 = y0 * W + x1, p10 = y1 * W + x0, p11 = y1 * W + x1;
        let v = (blend[p00] + room[p00]) * (1 - ax) * (1 - ay) + (blend[p01] + room[p01]) * ax * (1 - ay) + (blend[p10] + room[p10]) * (1 - ax) * ay + (blend[p11] + room[p11]) * ax * ay;
        if (wall) { v += o.bounce * lit * level * wall[p00]; }
        if (telly && x0 >= telly.x && x0 < telly.x + telly.w && y0 >= telly.y && y0 < telly.y + telly.h) { v += telly.level; }
        if (car) { const cx = W * (1.4 - (t - car.at) * 1.1), d2 = (x0 - cx) ** 2 + (y0 - car.y) ** 2; if (d2 < 400) { v += 260 * Math.exp(-d2 / 50); } }
        if (rgb) {
          // the same again for green and blue (v so far is red's), then what the camera makes of the three
          const one = (mix) => mix[p00] * (1 - ax) * (1 - ay) + mix[p01] * ax * (1 - ay) + mix[p10] * (1 - ax) * ay + mix[p11] * ax * ay;
          const red = one(blends[0]), green = one(blends[1]), blue = one(blends[2]), rest = v - red, q = 3 * (y * W + x);
          let sum = 0;
          [red + cross * (green + blue), green + cross * (red + blue), blue + cross * (red + green)].forEach((own, c) => {
            const w = (own + rest) * eye + fast() * (o.noise + 0.12 * Math.sqrt(Math.max(0, own + rest))), kept = w < 0 ? 0 : w > 255 ? 255 : w;
            rgb[q + c] = kept; sum += kept * [77, 150, 29][c];
          });
          lum[y * W + x] = sum >> 8;
          continue;
        }
        v = v * eye + fast() * (o.noise + 0.12 * Math.sqrt(Math.max(0, v)));
        lum[y * W + x] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    frames.push(rgb ? { t, lum, rgb, hand: [hx, hy], step: b } : { t, lum, hand: [hx, hy], step: b });
  }
  // the truth, as the steadied film has it: mapper.js steadies every frame onto the first all-on picture, which the
  // hand had already moved by then; that is not an error of the map, so it is left out of the reckoning
  return { frames, width: W, height: H, truth, lead };
}

// ---------- how good was the answer ----------

// (the same sum as mapper.js's, kept here too so that this file needs no other)
function eigen(a) {                                              // a symmetric table -> values, smallest first, and their vectors
  const n = a.length, A = a.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) { for (let j = i + 1; j < n; j++) { off += A[i][j] * A[i][j]; } }
    if (off < 1e-24) { break; }
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) { continue; }
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
      }
    }
  }
  const order = A.map((_, i) => i).sort((i, j) => A[i][i] - A[j][j]);
  return { values: order.map((i) => A[i][i]), vectors: order.map((i) => V.map((row) => row[i])) };
}

// One viewpoint: which parts were found, and how far from where they truly are (in pixels, after allowing for the
// whole picture having been slid by the hand: the middle miss is taken off).
export function grade2d(view, truth) {
  const miss = [], dx = [], dy = [], long = [];
  let found = 0, visible = 0, ghosts = 0;
  truth.forEach((t, k) => {
    const p = view.parts[k];
    if (t.visible) { visible++; }
    if (p && t.visible) {
      found++;
      let best = [t.x, t.y];                                       // the nearest of the places that count as right
      for (const a of t.also || []) { if (Math.hypot(p.x - a[0], p.y - a[1]) < Math.hypot(p.x - best[0], p.y - best[1])) { best = a; } }
      dx.push(p.x - best[0]); dy.push(p.y - best[1]);
      let reach = 0;                                               // how long the part is in the picture, end to end
      for (const a of t.leds) { for (const b of t.leds) { reach = Math.max(reach, Math.hypot(a[0] - b[0], a[1] - b[1])); } }
      long.push(reach);
    } else if (p && !t.glow) { ghosts++; }
  });
  const mid = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
  const ox = mid(dx), oy = mid(dy);
  let bad = 0;                                                    // out by more than 5 pixels and an eighth of its own length
  const fair = [];                                                // the miss, against how long the part is (a long part's middle is a looser thing)
  dx.forEach((d, i) => { const m = Math.hypot(d - ox, dy[i] - oy); miss.push(m); fair.push(m / Math.max(1, long[i] / 40)); if (m > Math.max(5, 0.125 * long[i])) { bad++; } });
  miss.sort((a, b) => a - b); fair.sort((a, b) => a - b);
  return { visible, found, ghosts, share: visible ? found / visible : 0, middle: miss.length ? miss[miss.length >> 1] : 0,
    fair: fair.length ? fair[fair.length >> 1] : 0, worst: miss.length ? miss[miss.length - 1] : 0, bad };
}

// Fits one cloud of points onto another: the turn, size and shift that bring `from` nearest `to`. (Horn's way.)
function fit(from, to, mirrored) {
  const n = from.length, ca = [0, 0, 0], cb = [0, 0, 0];
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { ca[k] += from[i][k] / n; cb[k] += to[i][k] / n; } }
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let sa = 0;
  for (let i = 0; i < n; i++) {
    const a = from[i].map((v, k) => (v - ca[k]) * (mirrored && k === 0 ? -1 : 1)), b = to[i].map((v, k) => v - cb[k]);
    sa += dot(a, a);
    for (let j = 0; j < 3; j++) { for (let k = 0; k < 3; k++) { S[j][k] += a[j] * b[k]; } }
  }
  const Nq = [[S[0][0] + S[1][1] + S[2][2], S[1][2] - S[2][1], S[2][0] - S[0][2], S[0][1] - S[1][0]],
    [S[1][2] - S[2][1], S[0][0] - S[1][1] - S[2][2], S[0][1] + S[1][0], S[2][0] + S[0][2]],
    [S[2][0] - S[0][2], S[0][1] + S[1][0], -S[0][0] + S[1][1] - S[2][2], S[1][2] + S[2][1]],
    [S[0][1] - S[1][0], S[2][0] + S[0][2], S[1][2] + S[2][1], -S[0][0] - S[1][1] + S[2][2]]];
  const e = eigen(Nq), q = e.vectors[3], [w, x, y, z] = q;
  const R = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
  let sab = 0;
  const turned = from.map((p) => { const a = p.map((v, k) => (v - ca[k]) * (mirrored && k === 0 ? -1 : 1)); return [dot(R[0], a), dot(R[1], a), dot(R[2], a)]; });
  for (let i = 0; i < n; i++) { sab += dot(turned[i], to[i].map((v, k) => v - cb[k])); }
  const size = sab / sa;
  let sum = 0;
  const miss = turned.map((p, i) => { const d = Math.hypot(...p.map((v, k) => v * size + cb[k] - to[i][k])); sum += d * d; return d; });
  return { R, size, rms: Math.sqrt(sum / n), miss };
}
// A 3D answer against the truth. Returns how far out it is as a share of the light's size (middling and worst
// part), how many parts are within a twentieth of its size, whether it came out mirrored, and how far its "up" leans.
export function grade3d(answer, sc) {
  const truth = partPlaces(sc), { size } = middleOf(sc), a = [], b = [];
  answer.points.forEach((p, k) => { if (p) { a.push(p); b.push(truth[k]); } });
  if (a.length < 4) { return { placed: a.length, middle: 1, worst: 1, near: 0, mirrored: false, lean: 180 }; }
  // (fitted on the three quarters of the parts that fit best, so that a few parts far out do not drag the rest out
  // with them; then every part is measured)
  const pick = (mirrored) => {
    const rough = fit(a, b, mirrored), order = rough.miss.map((m, i) => [m, i]).sort((x, y) => x[0] - y[0]).slice(0, Math.max(4, Math.ceil(0.75 * a.length))).map((x) => x[1]);
    const fine = fit(order.map((i) => a[i]), order.map((i) => b[i]), mirrored);
    const ca = [0, 0, 0], cb = [0, 0, 0];
    for (const i of order) { for (let k = 0; k < 3; k++) { ca[k] += a[i][k] / order.length; cb[k] += b[i][k] / order.length; } }
    let sum = 0;
    const miss = a.map((p, i) => { const q = p.map((v, k) => (v - ca[k]) * (mirrored && k === 0 ? -1 : 1)); const d = Math.hypot(...[0, 1, 2].map((k) => fine.size * dot(fine.R[k], q) + cb[k] - b[i][k])); sum += d * d; return d; });
    return { R: fine.R, miss, rms: Math.sqrt(sum / a.length) };
  };
  const right = pick(false), wrong = pick(true), miss = right.miss.slice().sort((x, y) => x - y);
  return { placed: a.length, middle: miss[miss.length >> 1] / size, worst: miss[miss.length - 1] / size, rms: right.rms / size,
    near: miss.filter((m) => m < 0.05 * size).length / sc.parts, mirrored: wrong.rms < 0.6 * right.rms,
    lean: Math.acos(Math.min(1, Math.max(-1, right.R[1][1]))) * 180 / Math.PI };
}
