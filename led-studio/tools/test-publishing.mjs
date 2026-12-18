// Run the page functions against simulated workers and HTTP responses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { publishDesign } from '../studio/js/publish.js';

const script = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const app = script('studio/js/app.js'), mobile = script('index.html');
function section(file, start, end) {
  const a = file.indexOf(start), b = file.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return file.slice(a, b);
}

const layout = { revision: 'one', ledCount: 1, devices: [{ offset: 0, leds: 1 }], coords: [0, 1, 0] };
const room = { revision: 'both', parts: [{ id: 'A', layout }, { id: 'B', layout }] };
const rendered = [];
const page = {
  compositionOf: () => ({ room: true }), publishing: {},
  loadRoom: async () => room,
  drawScript: async (name, _, settings, target) => {
    assert.equal(target, room);
    rendered.push(name);
    if (rendered.length === 2) { throw new Error('worker failed'); }
    return { anim: name, settings };
  },
  sliceOf: (_, anim, id) => id + anim
};
const draw = runInNewContext(section(app, 'async function drawFor(', 'async function uploadDesign(') + 'drawFor', page);
const job = {};
assert.equal((await draw('X', layout, null, 'A', job)).anim, 'AX');
await assert.rejects(draw('Y', layout, null, 'A', job), /failed/);
assert.equal((await draw('Y', layout, null, 'B', job)).anim, 'BY');
assert.equal((await draw('Y', layout, null, 'A', job)).anim, 'AY');
assert.deepEqual(rendered, ['X', 'Y', 'Y']);
assert.equal(await draw('Y', layout, null, 'removed', job), null);
await assert.rejects(draw('Y', { revision: 'two' }, null, 'B', job), /map changed/);
page.loadRoom = async () => { throw new Error('unavailable'); };
await assert.rejects(draw('Y', layout, null, 'B', {}), /unavailable/);
assert.equal(rendered.length, 3);

const animation = { fps: 12, frames: 1, data: Uint8Array.from([128, 128, 128, 0]) };
const preview = { fps: 12, frames: 1, xy: [0, 0], bytes: animation.data.slice(0, 3), count: 1 };
const design = { id: 'ABCDEF01', name: 'Garden', script: 'var test = 1;', settings: [] };
const reply = (value, status = 200) => ({ ok: status === 200, status, json: async () => value });
let requests = 0;
globalThis.fetch = async (path, { headers, body }) => {
  requests++;
  assert.equal(path, 'api/remote/publish');
  assert.deepEqual(headers, { 'X-Scene': 'A', 'X-Map-Mark': 'one', 'X-Room-Mark': 'both', 'X-Redraw-By': 'test' });
  const raw = await body.arrayBuffer(), end = 4 + new DataView(raw).getUint32(0);
  const meta = JSON.parse(new TextDecoder().decode(raw.slice(4, end)));
  assert.equal(meta.script, design.script);
  assert.equal(meta.preview.rgb, 'gICA');
  assert.deepEqual(new Uint8Array(raw.slice(end)), animation.data);
  return reply({ id: design.id });
};
await publishDesign('api/remote/publish', 'A', layout, design, animation, preview, 'both', 'test');
assert.equal(requests, 1);
await assert.rejects(publishDesign('api/publish', 'B', {}, design, animation, preview), /map/);

const effects = Array.from({ length: 10 }, (_, i) => ({ id: 'A' + i, old: true, editable: true }));
const status = { effects, map: layout.revision };
const redo = { pending: new Set(['B']), by: 'phone' };
let fail = 'network', claimed = 0, posted = 0;
const phone = {
  redo, state: { scene: 'A' }, mapping: () => false, refresh() {}, show() {}, shapeLib: {},
  toRedo: s => s.effects, readLayout: async () => layout,
  drawAgain: async () => animation, buildPreview: () => preview,
  publishDesign: async (path, scene, map, data, a, p, mark, by) => {
    assert.equal(scene, 'B'); assert.equal(by, 'phone');
    if (fail === 'upload') { throw new Error('connection lost'); }
    posted++;
  },
  fetch: async (path, options) => {
    assert.equal(options.headers['X-Scene'], 'B');
    if (fail === 'network') { throw new Error('offline'); }
    if (path.startsWith('api/design/')) { return reply(design); }
    if (!options.method) { return reply(status, fail === 'removed' ? 409 : 200); }
    claimed++;
    return reply({ ok: fail !== 'busy' });
  }
};
const source = section(mobile, 'async function redrawOld()', '// (a map kept on this phone')
  .replace("const { publishDesign } = await import('./publish.js');", '');
const redraw = runInNewContext(source + 'redrawOld', phone);
for (fail of ['network', 'busy', 'upload', 'success']) {
  await redraw();
  assert.equal(redo.busy, false);
  assert.ok(redo.pending.has('B'));
  if (fail === 'busy') { assert.equal(claimed, 4); }
}
assert.equal(posted, 10);
status.effects = [];
await redraw();
assert.equal(redo.pending.size, 0);
redo.pending.add('B');
fail = 'removed';
await redraw();
assert.equal(redo.pending.size, 0);
console.log('Room targeting, render failures, complete uploads and mobile retry queue passed.');
