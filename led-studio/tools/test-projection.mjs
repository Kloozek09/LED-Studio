import assert from 'node:assert/strict';
import { worker } from './effect-test-worker.mjs';
import { planeTarget } from '../studio/js/projection-view.js';

const studio = worker('studio/js/effect-worker.js'), mobile = worker('effect-worker.js');
const { Projection, Compose, draw } = studio;
const right = { yaw: 0, pitch: 0 }, left = { yaw: 180, pitch: 0 };
const away = { yaw: 90, pitch: 0 }, up = { yaw: 0, pitch: 90 };
const diagonal = { yaw: 0, pitch: 45 };
const sweep = { ...Compose.newLayer('sweep'), plane: right };
const gradient = { ...Compose.newLayer('gradient'), colors: { a: '#ff0000', b: '#00ff00' }, plane: right };
const red = [255, 0, 0, 0], green = [0, 255, 0, 0], base = [0, 0, 51, 0];
const rgba = (buf, i) => buf.slice(i * 4, i * 4 + 4);
const line = [-1, 0, 0, 0, 0, 0, 1, 0, 0], depth = [0, 0, -1, 0, 0, 0, 0, 0, 1];
const vertical = [0, 0, 0, 0, 0.5, 0, 0, 1, 0];
const across = draw([sweep], line);
assert.deepEqual(draw([{ ...sweep, plane: away }], depth), across);
assert.deepEqual(draw([{ ...sweep, plane: up }], vertical), across);
assert.deepEqual(draw([{ ...sweep, p: { ...sweep.p, way: 3 } }], line), across);
assert.deepEqual(mobile.draw([sweep], line), across);
assert.equal(Projection.clean({ yaw: NaN, pitch: 5 }), null);
assert.equal(Projection.clean({ yaw: '0', pitch: 5 }), null);
assert.equal(Projection.clean({ yaw: -200, pitch: 5 }).yaw, -180);
assert.equal(Projection.clean({ yaw: 0, pitch: 140 }).pitch, 90);
assert.equal(Projection.clean({ ...up, height: 1.5 }).height, 1.5);
assert.equal(Projection.clean({ ...up, height: -1 }).height, undefined);
assert.equal(Projection.supported('paint2d'), false);
assert.equal(Projection.replaces(sweep, 'way'), true);
assert.equal(Projection.replaces(sweep, 'speed'), false);
const reversed = draw([{ ...sweep, plane: left }], line);
const peaks = [0, 1, 2].map((i) => {
  const brightness = Array.from({ length: 60 }, (_, f) => across[4 * (3 * f + i)]);
  return brightness.indexOf(Math.max(...brightness));
});
assert.ok(peaks[0] < peaks[1] && peaks[1] < peaks[2], 'Sweep crosses from left to right');
for (let f = 0; f < 60; f++) {
  for (let i = 0; i < 3; i++) { assert.deepEqual(rgba(reversed, f * 3 + i), rgba(across, f * 3 + 2 - i)); }
}
const flat = draw([{ ...gradient, plane: away }], line);
assert.deepEqual(rgba(flat, 0), rgba(flat, 2), 'A flat map has zero travel in depth');
assert.deepEqual(rgba(draw([gradient], [0, 0, 0]), 0), [127, 127, 0, 0], 'A single LED uses the midpoint');

// At 45°, rising by one world unit is equivalent to moving right by one. A distant, unselected
// roofline must not consume part of the travel or lose its original color.
const yard = [0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 100, 1, 0, 101, 1, 0];
const parts = ['a', 'b', 'roof'].map((id, k) => ({
  id, first: k * 2, count: 2, rank: k, own: [-1, 0, 0, 1, 0, 0], lay: 'line'
}));
const group = { ...gradient, only: ['a', 'b'] };
// The editor centers on the same subset as the worker, even on a rotated
// object. Positions come from the normalized view, angles from the map.
const room = { parts, view: yard.map((n, i) => i % 3 === 2 ? -0.125 : n / 2) };
const target = planeTarget(group, yard, room);
assert.deepEqual(target.center, [0.25, 0.25, 0.125]);
assert.equal(target.spans([0, 0, 1]), false);
assert.equal(target.spans([1, 0, 0]), true);
assert.deepEqual(planeTarget(group, yard, room, [0, 1, 0, 1]).center, [0.25, 0.5, 0.125]);
assert.equal(planeTarget(group, yard, room, [0, 0, 0, 0, 1, 1]), null);
const rotated = { ...parts[1], height: 1, depthScale: 2, turn: [0, 0, 1, 0, 1, 0, -1, 0, 0] };
const local = planeTarget({ ...group, per: true }, yard, { ...room, parts: [rotated] }, null, rotated);
assert.deepEqual(local.vector([1, 0, 0]), [0, 0, -1]);
assert.deepEqual(local.vector([0, 0, 1]), [-2, 0, 0]);
assert.equal(local.spans([1, 0, 0]), true);
const single = planeTarget({ plane: { ...away, height: 2 } }, line, null, null, null, 3, 1.5);
assert.deepEqual(single.vector([0, 1, 1]), [0, 1.5, -1.5]);
const angle = draw([{ ...group, plane: diagonal }], yard, parts);
assert.deepEqual(rgba(angle, 0), red);
assert.deepEqual(rgba(angle, 1), rgba(angle, 2));
assert.deepEqual(rgba(angle, 3), green);
assert.deepEqual(rgba(angle, 4), base);
const calibrated = draw([{ ...gradient, plane: { ...diagonal, height: 1 } }], yard.slice(0, 12));
assert.deepEqual(calibrated.slice(0, 16), angle.slice(0, 16), 'A calibrated wall uses equal units on both axes');
const ownWall = [{ id: 'wall', first: 0, count: 4, height: 1, own: yard.slice(0, 12) }];
const perWall = draw([{ ...gradient, per: true, plane: diagonal }], yard.slice(0, 12), ownWall);
assert.deepEqual(perWall, calibrated, 'Each scene object retains its height');
assert.deepEqual(mobile.draw([{ ...group, plane: diagonal }], yard, parts), angle);
const separate = draw([{ ...group, per: true }], yard, parts);
assert.deepEqual(separate.slice(0, 24), [...red, ...green, ...red, ...green, ...base, ...base]);
const combined = draw([group], yard, parts);
assert.deepEqual(combined.slice(0, 24), [...red, ...red, ...green, ...green, ...base, ...base]);
const absent = draw([{ ...group, only: ['gone'] }], yard, parts);
assert.ok(absent.every((value, i) => value === base[i % 4]));
const marked = draw([{ ...gradient, leds: [{ id: '', n: 3, runs: [[1, 2]] }] }], line);
assert.deepEqual(marked.slice(0, 12), [...red, ...green, ...base]);
const scoped = { ...group, per: true, leds: [{ id: 'b', n: 2, runs: [[1, 2]] }] };
assert.deepEqual(draw([scoped], yard, parts).slice(0, 24), [...base, ...base, ...red, ...green, ...base, ...base]);
const background = { ...Compose.newLayer('solid'), colors: { a: '#00ff00' } };
const over = draw([background, { ...sweep, only: ['a', 'b'] }], yard, parts);
for (let f = 0; f < 60; f++) { assert.deepEqual(rgba(over, f * 6 + 4), green, 'Other objects keep their underlying layer'); }
// Every layer that supports projection should respond to a change of angle.
// Use a non-symmetric point cloud so a spatial rotation is observable.
const cloud = Array.from({length: 72}, (_, i) => Math.sin(7 * i + 0.38) * 0.8 + i / 90);
const scene = [{id: 'house', first: 0, count: 24, rank: 0, own: cloud, lay: 'cone', height: 1}];
const spatial = Compose.TYPES.filter(ty => Projection.supported(ty.id));
for (const ty of spatial) {
  const layer = Compose.newLayer(ty.id);
  // A color cycle with zero spread changes all LEDs together.
  if (ty.id === 'colorcycle') { layer.p.spread = 2; }
  const render = plane => draw([{ ...layer, plane }], cloud, scene);
  if (ty.id === 'pulse') {
    assert.deepEqual(render(right), render(undefined), 'Uniform pulse has no direction');
    layer.p.wave = 2;
    assert.deepEqual(render(right), mobile.draw([{ ...layer, plane: right }], cloud, scene));
  }
  const baseline = render(right), turned = render({ yaw: 55, pitch: 30 });
  assert.ok(baseline.some((v, i) => v !== turned[i]), ty.name + ' should respond to rotation');
}
console.log('Projection angles, ' + spatial.length + ' spatial layers, scene targeting, LED masks and both workers passed.');
