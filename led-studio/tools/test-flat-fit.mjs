import assert from 'node:assert/strict';
import { worker } from './effect-test-worker.mjs';

const { Compose, FlatFit, Projection, draw } = worker('studio/js/effect-worker.js');
globalThis.window = { Compose, FlatFit, Projection };
const { cleanFits, fitControl } = await import('../studio/js/flat-fit.js');
const mobile = worker('effect-worker.js');
const green = [0, 255, 0, 0];
const under = { ...Compose.newLayer('solid'), colors: { a: '#00ff00' } };
const curtain = Compose.newLayer('curtain-floor');
const outline = Compose.newLayer('outline-peppermint');
const identity = { width: 100, height: 100, x: 0, y: 0, rotation: 0, skewX: 0, skewY: 0 };
const fit = { width: 84, height: 112, x: 9, y: -6, rotation: 19, skewX: 11, skewY: -7 };

// On a screen twice as wide as it is high, a quarter of the width rotates
// into half the height. The displayed handles must invert to the same samples.
assert.deepEqual([...FlatFit.matrix({ aspect: 2, rotation: 90 }).point(0.75, 0.5)], [0.5, 1]);
for (const transform of [fit, { ...fit, aspect: 0.45, skewX: 45, skewY: 45 }]) {
  const matrix = FlatFit.matrix(transform);
  for (const [x, y] of [[0, 0], [1, 1], [0.5, 0.5], [0.72, 0.16]]) {
    const [u, v] = matrix.sample(...matrix.point(x, y));
    assert.ok(Math.hypot(u - x, v - y) < 1e-10);
  }
}
assert.equal(FlatFit.clean({ ...identity, clip: true }, false), null);
assert.equal(FlatFit.clean({ ...identity, clip: false }, true), null);
assert.equal(FlatFit.clean({ x: Infinity, rotation: '90', height: NaN }, false), null);
assert.ok(FlatFit.clean({ width: 0 }, false).width > 0);

// Import and draft restoration share this validation. Never silently transfer
// an invalid device override to the rest of the yard.
const imported = { type: curtain.type, fit: { width: 0, height: Infinity, skewX: 95, clip: false, extra: 1 },
  fits: [null, { height: 25 }, { id: '', height: 25 }, { id: 'window', ...fit }, { id: 'window', x: 37 }] };
cleanFits(imported, imported);
assert.deepEqual({ ...imported.fit }, { width: 5, skewX: 60, clip: false });
assert.deepEqual(imported.fits, [{ id: 'window', ...fit }]);
const plain = { type: 'solid', fit, fits: imported.fits };
cleanFits(plain, plain);
assert.deepEqual(plain, { type: 'solid' });

// The floor has one colored tile per sample. Moving an image one cell to the
// right should put the original left column on the second column of LEDs.
const grid = Array.from({length: 25}, (_, k) => [k % 5 / 4, 1 - Math.floor(k / 5) / 4, 0]).flat();
const frame = Array.from({length: 16}, (_, k) => {
  const d = k / 4;
  return [Math.max(0, Math.min(1, d - 1, 4 - d)), Math.max(0, Math.min(1, d, 3 - d)), 0];
}).flat();
const render = (layer, coords) => draw([under, layer], coords);
const original = render(curtain, grid);
// A window effect on a filled grid must leave the center transparent, including
// when it is resized onto an inner rectangle. Use an opaque animation to check
// the exact set of covered LEDs and a different color on the layer below.
const panel = (w, h) => Array.from({length:w*h}, (_, i) => [i % w / (w-1), 1 - Math.floor(i/w) / (h-1), 0]).flat();
const edge = (l, t, r, b, width = 1) => (x, y) => {
  const distance = Math.min(x - l, r - x, y - t, b - y);
  return distance >= 0 && distance < width;
};
function border(w, h, fit, expected) {
  const coords = panel(w, h), layer = { ...outline, fit };
  const result = render(layer, coords);
  assert.deepEqual(mobile.draw([under, layer], coords), result);
  for (let i = 0; i < w*h; i++) {
    const x = i % w, y = Math.floor(i / w);
    assert.equal(result[4*i] !== 0, expected(x, y), JSON.stringify(fit) + ' at ' + x + ',' + y);
  }
}
border(24, 18, {}, edge(0, 0, 23, 17));
border(24, 18, { border: 2 }, edge(0, 0, 23, 17, 2));
border(5, 5, { width: 50, height: 50 }, edge(1, 1, 3, 3));
border(9, 9, { width: 50, height: 50, x: 12.5 }, edge(3, 2, 7, 6));
border(9, 9, { width: 50, height: 25, rotation: 90 }, edge(3, 2, 5, 6));
border(9, 9, { width: 50, height: 50, skewX: 45 }, (x, y) => edge(2, 2, 6, 6)(x - (y - 4), y));
assert.equal(FlatFit.clean({ border: 3 }, false), null);
assert.equal(FlatFit.clean({ border: 100 }, true).border, FlatFit.maxBorder);
assert.equal(FlatFit.clean({ border: 0 }, true), null);
assert.ok(!Compose.settings({ layers: [outline, curtain] }).some(s => s.paramName === 'L0:outline-peppermint.rows'));

const behind = draw([under], grid);
for (const ty of Compose.TYPES.filter(ty => ty.previewShape === 'window' && ty.id !== 'outline-line')) {
  const layer = Compose.newLayer(ty.id);
  const pixels = render(layer, grid);
  assert.deepEqual(mobile.draw([under, layer], grid), pixels);
  for (let j = 0; j < pixels.length; j += 4) {
    const i = j / 4 % 25;
    if (!edge(0, 0, 4, 4)(i % 5, Math.floor(i / 5))) {
      assert.deepEqual(pixels.slice(j, j + 4), behind.slice(j, j + 4), ty.id + ' center');
    }
  }
}
function checkFit(transform, source) {
  const data = render({ ...curtain, fit: transform }, grid);
  for (let i = 0; i < data.length / 4; i++) {
    const [x, y] = source(i % 5, Math.floor(i / 5) % 5);
    const j = 4 * (Math.floor(i / 25) * 25 + y * 5 + x);
    const expected = x < 0 || y < 0 || x > 4 || y > 4 ? green : original.slice(j, j + 4);
    assert.deepEqual(data.slice(4 * i, 4 * i + 4), expected, JSON.stringify(transform) + ' at LED ' + (i % 25 + 1));
  }
}
checkFit({ x: 25, y: 25 }, (x, y) => [x - 1, y - 1]);
checkFit({ width: 50 }, (x, y) => [2 * x - 2, y]);
checkFit({ height: 50 }, (x, y) => [x, 2 * y - 2]);
checkFit({ rotation: 90 }, (x, y) => [y, 4 - x]);
checkFit({ skewX: 45 }, (x, y) => [x - (y - 2), y]);
checkFit({ skewY: 45 }, (x, y) => [x, y - (x - 2)]);
const uncut = render({ ...curtain, fit: { width: 50, clip: false } }, grid);
assert.notDeepEqual(uncut.slice(0, 4), green, 'Disabling clipping covers the outer column again');

// Uniform scaling must change perimeter animations too. Projecting all LEDs
// radially onto the nearest edge would otherwise cancel the scale entirely.
const enlarged = render({ ...outline, fit: { width: 150, height: 150 } }, frame);
assert.deepEqual(render({ ...outline, fit: { clip: true } }, grid), render(outline, grid));
assert.notDeepEqual(enlarged, render(outline, frame));
const small = { width: 50, height: 50 };
assert.notDeepEqual(render({ ...outline, fit: small }, frame), draw([under], frame));
assert.deepEqual(render({ ...outline, fit: { ...small, clip: true } }, frame), draw([under], frame));

// Resetting fit must match layers saved before fitting existed. Both workers
// must give the same answer for every effect with a nontrivial transform.
for (const ty of Compose.TYPES.filter(ty => ty.previewShape)) {
  const layer = Compose.newLayer(ty.id), wall = ty.previewShape === 'wall';
  const coords = wall ? grid : frame;
  assert.deepEqual(render({ ...layer, fit: { ...identity, clip: wall } }, coords), render(layer, coords), ty.id);
  const fitted = { ...layer, fit };
  assert.deepEqual(mobile.draw([under, fitted], coords), render(fitted, coords), ty.id);
}

// The same points reached through wire order or a projection still use the
// same image coordinates. The horizontal projection takes across = -Y, up = X.
const wire = n => Array.from({length: n}, (_, i) => [i, 0, 0]).flat();
for (const layout of [1, 2]) {
  const columns = Array.from({length: 25}, (_, i) => {
    const col = Math.floor(i / 5), row = i % 5;
    return [col / 4, layout === 1 && col % 2 ? row / 4 : 1 - row / 4, 0];
  }).flat();
  const wired = { ...curtain, fit, p: { ...curtain.p, layout, rows: 5 } };
  assert.deepEqual(render(wired, wire(25)), render({ ...curtain, fit }, columns));
  const framed = { ...outline, p: { ...outline.p, layout: layout + 2, rows: 5 } };
  assert.deepEqual(render(framed, wire(25)), render(outline, columns));
}
const wiredFrame = { ...outline, fit, p: { ...outline.p, layout: 1 } };
assert.deepEqual(render(wiredFrame, wire(16)), render({ ...outline, fit }, frame));
const sideways = grid.map((v, i) => i % 3 === 0 ? grid[i + 1] : i % 3 === 1 ? 1 - grid[i - 1] : v);
const projected = { ...curtain, fit, plane: { yaw: 0, pitch: 0, height: 1 } };
assert.deepEqual(render(projected, sideways), render({ ...curtain, fit }, grid));
assert.deepEqual(mobile.draw([under, projected], sideways), render(projected, sideways));

// A fit follows the object's id, even when another object now comes first.
// In per-object mode a missing fit means identity, regardless of the room fit.
const room = grid.concat(grid.map((v, i) => i % 3 === 0 ? v + 100 : v));
const scoped = { ...curtain, per: true, fit: { x: -25 }, fits: [{ id: 'window', ...fit }] };
const expected = render({ ...curtain, fit }, grid);
for (const order of [['porch', 'window'], ['window', 'porch']]) {
  const parts = order.map((id, k) => ({ id, first: k * 25, count: 25, rank: k, own: grid, lay: 'flat' }));
  const checkRoom = (layer, window, porch) => {
    const layers = [under, layer], data = draw(layers, room, parts);
    assert.deepEqual(mobile.draw(layers, room, parts), data);
    for (const { id, first } of parts) {
      const pixels = id === 'window' ? window : porch;
      for (let j = 0; j < pixels.length; j += 100) {
        const i = 2 * j + 4 * first;
        assert.deepEqual(data.slice(i, i + 100), pixels.slice(j, j + 100), id + ' frame ' + j / 100);
      }
    }
  };
  checkRoom(scoped, expected, original);
  const inner = { width: 50, height: 50 };
  checkRoom({ ...outline, per: true, fits: [{ id: 'window', ...inner }] },
    render({ ...outline, fit: inner }, grid), render(outline, grid));
  const untouched = draw([under], grid);
  checkRoom({ ...scoped, per: false, only: ['window'] }, render({ ...curtain, fit: scoped.fit }, grid), untouched);
  const mask = { id: 'window', n: 25, runs: [[1, 10], [16, 25]] };
  const isolated = render({ ...curtain, fit, leds: [{ ...mask, id: '' }] }, grid);
  assert.deepEqual(isolated.slice(40, 60), untouched.slice(40, 60));
  assert.notDeepEqual(isolated, expected);
  checkRoom({ ...scoped, leds: [mask] }, isolated, untouched);
  checkRoom({ ...scoped, only: ['porch'], leds: [mask] }, untouched, untouched);
}
// Record the preview's actual canvas dots. A paint mask keeps wire columns
// from the first device, an explicit device filter removes those columns.
const noop = () => {};
const fills = [];
const ctx = new Proxy({fill() { fills.push(this.fillStyle); }}, {get: (o,k) => o[k] || noop});
const el = (tag, attrs) => ({...attrs, clientWidth:600, clientHeight:400, getContext:()=>ctx,
  append:noop, prepend:noop, setAttribute:noop, remove:noop });
const parts = ['A','B'].map((id,i)=>({id,first:i*4,count:4,own:wire(4),lay:'line'}));
const tree = Compose.newLayer('curtain-tree');
for (const only of [[], ['B']]) {
  const layer = {...tree, only, p:{...tree.p,layout:2,rows:2}, fit:{x:-50}, leds:[{id:'B',n:4,runs:[[1,4]]}]};
  const control = fitControl(layer, {el,room:{parts},viewer:{canvas:{parentElement:el()}},coords:wire(8),
    selection:new Uint8Array(8).fill(1,4),start:noop,editing:noop});
  control.open();
  fills.length=0;
  control.draw(0);
  const frame = draw([layer],wire(8),parts,{base:'#000000'}).slice(16,32);
  const lit = Array.from({length:4},(_,i)=>Math.max(...frame.slice(i*4,i*4+3))>20);
  assert.equal(lit.some(Boolean), !!only.length);
  assert.deepEqual(fills.map(color=>color!=='#29354c'),lit);
  control.dispose();
}
console.log('Flat layer transforms, clipping, wire layouts, projection, per-object fits and mobile parity passed.');
