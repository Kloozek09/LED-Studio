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
