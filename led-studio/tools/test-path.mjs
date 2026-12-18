import assert from 'node:assert/strict';
import { worker } from './effect-test-worker.mjs';

const { Compose, FlatFit, draw } = worker('studio/js/effect-worker.js');
const mobile = worker('effect-worker.js');
globalThis.window = { Compose, FlatFit };
const { cleanFits } = await import('../studio/js/flat-fit.js');

const line = Compose.newLayer('outline-line');
assert.equal(line.type, 'outline-line');
assert.equal(line.p.motion, 0);
line.colors.a = '#ff0000';
const under = { ...Compose.newLayer('solid'), colors: { a: '#00ff00' } };
const panel = (w, h) => Array.from({ length: w*h }, (_, i) => [i % w / (w-1), 1 - Math.floor(i/w) / (h-1), 0]).flat();
const grid = panel(9, 9);
const path = (points, closed = false, smooth = false) => ({ points, closed, smooth });
const square = path([[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]], true);
const upright = path([[0.25, 0.25], [0.25, 0.75]]);
const arch = path([[0.125, 0.875], [0.5, 0.125], [0.875, 0.875]], false, true);

// A draft, an imported effect and the worker should all retain the same path.
const many = Array.from({ length: 64 }, (_, i) => [i / 63, i % 2]);
for (const points of [[], [[0, 0]], [[0, 0], null], [[0, 0], [1, NaN]],
  [[Infinity, 0], [1, 1]], [[0, '1'], [1, 1]], [...many, [1, 0]]]) {
  assert.deepEqual({ ...FlatFit.clean({ x: 25, path: path(points) }, true) }, { x: 25 });
}
assert.equal(FlatFit.clean({ path: path(many) }, true).path.points.length, 64);
assert.equal(FlatFit.clean({ path: square }, false), null);
for (const type of ['outline-line', 'outline-peppermint']) {
  const saved = { type, fit: { path: arch }, fits: [{ id: 'door', path: square }, { id: 'roof', path: upright }] };
  const restored = { type };
  cleanFits(saved, restored);
  assert.equal(restored.fit.path.smooth, true);
  assert.equal(restored.fits[0].path.closed, true);
  for (const [actual, expected] of [[restored.fit, arch], [restored.fits[0], square], [restored.fits[1], upright]]) {
    assert.deepEqual(Array.from(actual.path.points, p => [...p]), expected.points);
  }
}

function render(layer, coords = grid, parts) {
  const layers = [under, layer], pixels = draw(layers, coords, parts);
  assert.deepEqual(mobile.draw(layers, coords, parts), pixels, layer.type + ' mobile parity');
  return pixels;
}
const pixel = (pixels, i) => pixels.slice(4*i, 4*i + 4);
const green = [0, 255, 0, 0], red = [255, 0, 0, 0];
const moves = (pixels, n) => pixels.some((v, i) => v !== pixels[i % (4*n)]);
const at = (x, y) => y*9 + x;
function check(pixels, n, covered) {
  assert.ok(!moves(pixels, n), 'Solid line should hold still');
  for (let i = 0; i < n; i++) {
    assert.deepEqual(pixel(pixels, i), covered(i) ? red : green, 'LED ' + (i + 1));
  }
}
function shape(fit, covered) {
  check(render({ ...line, fit }), 81, i => covered(i % 9, Math.floor(i / 9)));
}

// Halfway between two rows should pick exactly one of them.
for (const [w, h] of [[9, 9], [24, 18], [8, 2], [2, 8], [2, 2]]) {
  const pixels = render(line, panel(w, h));
  const middle = Math.floor(pixels.findIndex((v, i) => i % 4 === 0 && v === 255) / (4*w));
  assert.ok(Math.abs(middle - (h-1)/2) <= 0.5);
  check(pixels, w*h, i => Math.floor(i / w) === middle);
}
// Small camera errors must not change which row or column a stroke picks, or
// turn a one-LED frame into two. Check both directions and both renderers.
const vertical = { ...line, fit: {path: path([[0.5, 0], [0.5, 1]])} };
const peppermint = Compose.newLayer('outline-peppermint');
for (const [w, h] of [[60, 10], [12, 50], [8, 2], [2, 8], [100, 6], [6, 100]]) {
  const exact = panel(w, h);
  const options = { base: '#000000', movieCapacity: 2 };
  for (const [layer, count] of [[line, w], [vertical, h], [peppermint, 2 * (w + h) - 4]]) {
    const expected = draw([layer], exact, null, options);
    const lit = pixels => Array.from({length: w * h}, (_, i) => pixel(pixels, i).some(Boolean));
    const mask = lit(expected);
    assert.equal(mask.filter(Boolean).length, count, layer.type);
    for (const amplitude of [0.0001, 0.002]) {
      const noisy = exact.map((v, i) => i % 3 === 2 ? v : v + amplitude * Math.sin(i * 2.75));
      for (const render of [draw, mobile.draw]) {
        const actual = lit(render([layer], noisy, null, options));
        assert.deepEqual(actual, mask, layer.type + ' measured ' + w + ' x ' + h + ' at ' + amplitude);
      }
    }
  }
}
const column = Array.from({ length: 9 }, (_, i) => [0, i / 8, 0]).flat();
check(render({ ...line, fit: { path: path([[0.5, 0], [0.5, 1]]) } }, column), 9, () => true);
check(render(line, column), 9, i => i === 4);
check(render(line, Array(27).fill(0)), 9, () => true);
const frame = [];
for (let y = 0; y < 10; y++) {
  for (let x = 0; x < 20; x++) {
    if (!x || !y || x === 19 || y === 9) { frame.push(x / 19, 1 - y / 9, 0); }
  }
}
check(render(line, frame), 56, i => i === 26 || i === 27);
check(render({ ...line, p: { ...line.p, layout: 2 } }, Array(30).fill(0)), 10, i => i === 2 || i === 7);
for (const layout of [1, 2, 3, 4]) {
  const wired = { ...line, p: { ...line.p, layout, rows: 5 } }, coords = panel(5, 5);
  const full = render(wired, coords);
  if (layout >= 3) { check(full, 25, i => i % 5 === 2); }
  const mask = { id: '', n: 25, runs: [[2, 12], [14, 25]] };
  const masked = render({ ...wired, leds: [mask] }, coords);
  const parts = ['a', 'b'].map((id, i) => ({ id, first: i * 25, count: 25, own: coords }));
  const per = render({ ...wired, per: true, leds: [{ ...mask, id: 'b' }] }, [...coords, ...coords], parts);
  for (let i = 0; i < 25; i++) {
    const expected = i === 0 || i === 12 ? green : pixel(full, i);
    assert.deepEqual(pixel(masked, i), expected);
    assert.deepEqual(pixel(per, i + 25), expected);
  }
}
const reflected = { ...line, p: { ...line.p, mirror: true }, fit: { path: upright } };
check(render(reflected), 81, i => i % 9 === 6 && i >= 18 && i < 63);
const asymmetric = path([[0.25, 1], [0.375, 0.125], [0.625, 0.75]], false, true);
for (const reverse of [false, true]) {
  const fit = { rotation: 30, skewX: 20, path: asymmetric };
  const p = { ...line.p, motion: 1, reverse };
  const manual = { ...fit, path: { ...asymmetric, points: asymmetric.points.map(([u, v]) => [1-u, v]) } };
  assert.deepEqual(render({ ...line, fit: manual, p }), render({ ...line, fit, p: { ...p, mirror: true } }));
  const handles = FlatFit.matrix(fit, true);
  for (const [u, v] of asymmetric.points) {
    const at = handles.point(u, v);
    assert.deepEqual(at, FlatFit.matrix(fit).point(1-u, v));
    const [x, y] = handles.sample(...at);
    assert.ok(Math.hypot(x-u, y-v) < 1e-8);
  }
}
shape({ path: path([[0, 0], [1, 0], [1, 1], [0, 1]], true), border: 2 },
  (x, y) => Math.max(Math.abs(x-4), Math.abs(y-4)) >= 3);
const rim = (x, y) => Math.max(Math.abs(x - 4), Math.abs(y - 4)) === 2;
shape({ path: square }, rim);
shape({ path: { ...square, closed: false } }, (x, y) => rim(x, y) && (x !== 2 || y === 2 || y === 6));
shape({ path: square, width: 50, height: 50, x: 25 }, (x, y) => Math.max(Math.abs(x - 6), Math.abs(y - 4)) === 1);
shape({ path: upright, rotation: 90 }, (x, y) => y === 2 && x >= 2 && x <= 6);
shape({ border: 3 }, (x, y) => Math.abs(y - 4) <= 1);

const canvas = panel(25, 25);
const curved = render({ ...line, fit: { path: arch } }, canvas);
assert.notDeepEqual(curved, render({ ...line, fit: { path: { ...arch, smooth: false } } }, canvas));
for (const x of [3, 21]) { assert.deepEqual(pixel(curved, 21*25 + x), red); }
assert.deepEqual(pixel(curved, 21*25 + 12), green, 'Open arch has no sill');

// The chase and the animated outlines must leave other layers visible off the path.
const chase = { ...line, p: { ...line.p, motion: 1 } };
const stripes = Compose.newLayer('outline-peppermint');
for (const layer of [chase, ...[2, 3].map(motion => ({ ...line, p: { ...line.p, motion } })), stripes]) {
  const pixels = render({ ...layer, fit: { path: square } });
  assert.ok(moves(pixels, 81), layer.type + ' should move');
  for (let i = 0; i < pixels.length / 4; i++) {
    if (!rim(i % 9, Math.floor(i / 9) % 9)) { assert.deepEqual(pixel(pixels, i), green); }
  }
}
// Stripes should travel the same distance in the same time around a bend.
const elbow = render({ ...stripes, fit: { path: path(square.points.slice(0, 3)) } });
const straight = render({ ...stripes, fit: { path: path([[0, 0.5], [1, 0.5]]) } });
for (let first = 0; first < elbow.length / 4; first += 81) {
  for (let d = 0; d <= 8; d++) {
    const bent = d <= 4 ? at(2 + d, 2) : at(6, 2 + d - 4);
    assert.deepEqual(pixel(elbow, first + bent), pixel(straight, first + at(d, 4)));
  }
}

// Reordering objects must not move the vertical line or the gap at LED 39.
const room = grid.concat(grid.map((v, i) => i % 3 === 0 ? v + 2 : v));
const scoped = { ...line, per: true, fit: { path: square }, fits: [{ id: 'door', path: upright }] };
for (const order of [['door', 'roof'], ['roof', 'door']]) {
  const parts = order.map((id, rank) => ({ id, rank, first: rank*81, count: 81, own: grid, lay: 'flat' }));
  const door = i => order[Math.floor(i / 81)] === 'door';
  const vertical = i => i % 9 === 2 && i % 81 >= at(2, 2) && i % 81 <= at(2, 6);
  check(render(scoped, room, parts), 162, i => door(i) ? vertical(i) : Math.floor(i / 9) % 9 === 4);
  const leds = [{ id: 'door', n: 81, runs: [[1, 38], [40, 81]] }];
  check(render({ ...scoped, leds }, room, parts), 162, i => door(i) && vertical(i) && i % 81 !== 38);
  check(render({ ...scoped, leds, only: ['roof'] }, room, parts), 162, () => false);
}

for (const type of ['curtain-floor', 'solid']) {
  const layer = Compose.newLayer(type);
  assert.deepEqual(render({ ...layer, fit: { path: square } }), render(layer), type + ' ignores paths');
}
assert.deepEqual(render({ ...stripes, fit: { path: path([]) } }), render(stripes));
for (const ty of Compose.TYPES.filter(ty => ty.previewShape === 'window')) {
  const pixels = render({ ...Compose.newLayer(ty.id), fit: { path: square } });
  for (let i = 0; i < 81; i++) {
    if (!rim(i % 9, Math.floor(i / 9))) { assert.deepEqual(pixel(pixels, i), green, ty.id); }
  }
}
console.log('Shapeable lines, hollow paths, curves, motion, device masks and worker parity passed.');
