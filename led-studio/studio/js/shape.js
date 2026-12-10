// Is this map a tree, or something that is not tall as a tree is?
//
// The map the lights give has no proportions: across, up and deep are each stretched to fill a box of their own,
// whatever the real shape. A tree is far taller than that box, so LED Studio draws a map about two and a half
// times as tall as it comes. That is right for a tree and wrong for a garland along a mantelpiece, which comes
// out tall and narrow.
//
// The lights themselves can tell the two apart. They sit evenly along their string, so every step from one light
// to the next is really the same length, whichever way the string runs. Stretched upwards, a tree's steps stay
// about as equal as they were; a garland's become plainly unequal, because the steps that go up and down grow and
// the ones that go across do not. So the steps are measured both ways, and a map that is clearly worse for the
// stretch is drawn as it comes.
//
// It cannot say how tall a thing really is, only that it is not a tree: the lights do not hold enough for more
// (measuring a height this way was tried, and on rough maps it is off by several times). So such a map is drawn
// as it comes, and the Height setting is there for the rest.

const cache = new WeakMap();
const TREE_TALL = 2.6, REACH = 4, STEP = 5;      // lights either side that steady each light; lights apart for a step

// { tall, deep } when the map is clearly not a tree, or null when it may be one, or
// when there is too little to go on (few lights, or lights that are not strings).
export function proportions(coords, strings) {
  if (!coords || coords.length < 36) { return null; }
  if (cache.has(coords)) { return cache.get(coords); }
  const n = coords.length / 3, steps = [];
  const middle = (list) => list.sort((p, q) => p - q)[list.length >> 1];
  for (const [a, len] of strings && strings.length ? strings : [[0, n]]) {
    if (len < 12 || a + len > n) { continue; }
    // Each light is steadied first: the middle of itself and its neighbours, so one flung far out is ignored.
    const calm = new Float64Array(len * 3);
    for (let i = 0; i < len; i++) {
      const lo = Math.max(0, i - REACH), hi = Math.min(len - 1, i + REACH);
      for (let c = 0; c < 3; c++) {
        const near = [];
        for (let j = lo; j <= hi; j++) { near.push(coords[3 * (a + j) + c]); }
        calm[3 * i + c] = middle(near);
      }
    }
    for (let i = 0; i + STEP < len; i++) {
      const dx = calm[3 * (i + STEP)] - calm[3 * i], dy = calm[3 * (i + STEP) + 1] - calm[3 * i + 1], dz = calm[3 * (i + STEP) + 2] - calm[3 * i + 2];
      steps.push(dx * dx, dy * dy, dz * dz);
    }
  }
  const count = steps.length / 3;
  let found = null;
  if (count >= 40) {
    // How unequal the steps are at a given height: the middle distance of their lengths from the middle length.
    const unequal = (tall) => {
      const lens = [];
      for (let k = 0; k < count; k++) { lens.push(0.5 * Math.log(steps[3 * k] + tall * tall * steps[3 * k + 1] + steps[3 * k + 2] + 1e-12)); }
      const mid = middle(lens);
      return middle(lens.map((v) => Math.abs(v - mid)));
    };
    if (unequal(1) < 0.85 * unequal(TREE_TALL)) { found = { tall: 1, deep: 1 }; }
  }
  cache.set(coords, found);
  return found;
}

// ---------- the one shape of a scene ----------
// Every picture of a scene's lights is drawn from this: the setup wizard, the 3D views, the Scene Builder, the
// cards in LED Studio and the cards on the mobile view. So a scene has the same proportions wherever it is seen.
//
// A map holds each light's place across (-1 to 1), up (0 to 1) and deep (-1 to 1). "tall" is how far up a whole
// unit of height reaches, in the units across is measured in: the map's own height if it has one (layout.tall: a
// map made with a camera, a light with a shape of its own, or the Height chosen for the scene), else 1 for lights
// whose even spacing says they are not a tree (above), else a tree's 2.6.

export const isFlat = (coords) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < coords.length; i += 3) { if (coords[i] < lo) { lo = coords[i]; } if (coords[i] > hi) { hi = coords[i]; } }
  return !(hi - lo > 1e-4);
};

// The height that is known for a map, or undefined when there is nothing to tell it by.
export function knownTall(coords, strings, kept) {
  if (typeof kept === 'number' && kept > 0) { return kept; }
  const worked = proportions(coords, strings);
  return worked ? worked.tall : undefined;
}

// { flat, tall, deep }: a map with no depth, how tall it is drawn for its width, how deep for its width.
export function sceneShape(coords, strings, kept) {
  const flat = isFlat(coords), known = knownTall(coords, strings, kept), worked = flat ? null : proportions(coords, strings);
  return { flat, tall: known === undefined ? TREE_TALL : known, deep: worked ? worked.deep : 1 };
}

// ---------- small pictures (cards) ----------
// The lights of a small picture, seen from the front in the scene's own proportions: which lights are drawn (a few
// stray ones far outside are left out, the rest thinned to about 600), where each is (xy: across and up in the
// same unit, the middle of the picture at 0, 0 and its longer side reaching from -1 to 1), and how much each is
// dimmed for being on the far side of something round (seen: 1 = not at all).
export function thumbDots(coords, count, shape) {
  const c = coords, n = count, keep = [];
  for (let i = 0; i < n; i++) { if (Math.abs(c[3 * i]) <= 1.15 && Math.abs(c[3 * i + 2]) <= 1.15) { keep.push(i); } }
  const step = Math.max(1, Math.ceil(keep.length / 600)), leds = keep.filter((_, k) => k % step === 0);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const i of leds) {
    const x = c[3 * i], y = c[3 * i + 1] * shape.tall;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const half = Math.max(x1 - x0, y1 - y0) / 2 || 1, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, xy = [];
  for (const i of leds) { xy.push(+((c[3 * i] - mx) / half).toFixed(3), +((c[3 * i + 1] * shape.tall - my) / half).toFixed(3)); }
  // Seen from the front, branches hide most of the far side of a real tree, so those lights are dimmed here too.
  const xs = [], zs = [];
  for (let i = 0; i < n; i++) { xs.push(c[3 * i]); zs.push(c[3 * i + 2]); }
  xs.sort((p, q) => p - q); zs.sort((p, q) => p - q);
  const tx = xs[n >> 1], tz = zs[n >> 1];
  const seen = leds.map((i) => {
    const dx = c[3 * i] - tx, dz = c[3 * i + 2] - tz, away = Math.hypot(dx, dz);
    if (shape.flat || away < 0.15) { return 1; }
    const s = Math.max(0, Math.min(1, (-dz / away + 0.45) / 0.8));
    const dim = 0.12 + 0.88 * s * s * (3 - 2 * s), edge = Math.max(0, Math.min(1, (away - 0.15) / 0.25));
    return 1 + (dim - 1) * edge;
  });
  return { leds, xy, seen };
}

// Where a small picture's lights go on a canvas of any shape: as large as fits with a margin, in the middle, a
// unit across worth exactly a unit up. Gives [k, x, y]: a light at (u, v) is drawn at (x + k * u, y - k * v).
const boxes = new WeakMap();
export function thumbFit(xy, wide, high) {
  let b = boxes.get(xy);
  if (!b) {
    b = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i + 1 < xy.length; i += 2) { b[0] = Math.min(b[0], xy[i]); b[1] = Math.max(b[1], xy[i]); b[2] = Math.min(b[2], xy[i + 1]); b[3] = Math.max(b[3], xy[i + 1]); }
    if (!(b[1] >= b[0])) { b = [0, 0, 0, 0]; }
    boxes.set(xy, b);
  }
  const k = Math.min(wide * 0.84 / Math.max(b[1] - b[0], 1e-6), high * 0.84 / Math.max(b[3] - b[2], 1e-6), Math.max(wide, high) * 4);
  return [k, wide / 2 - k * (b[0] + b[1]) / 2, high / 2 + k * (b[2] + b[3]) / 2];
}
