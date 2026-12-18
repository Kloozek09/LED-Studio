// Exercise the page's actual publishing loop with simulated workers and HTTP requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../studio/js/app.js', import.meta.url), 'utf8');
function part(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return app.slice(a, b);
}
const list = Array.from({ length: 18 }, (_, i) => ({ setup: true, id: 's' + i }));
const layout = { revision: 'map' };
const parts = list.map(({ id }) => ({ id, layout }));
const designs = ['Snow', 'Pines', 'Stars'].map(id => ({ name: id, id, state: 'changed', generation: 'v1' }));
let renders = 0, loads = 0, claims = 0, uploads = [], distinct = false;
const studio = {
  publishing: { by: 'desktop' }, scenes: { list }, setTimeout() {},
  fetchScenes: async () => {}, sceneLayout: async () => layout, sendShape: async () => {},
  publishNote(message, kind) { assert.notEqual(kind, 'bad', message); },
  compositionOf: () => ({ room: true }), loadRoom: async () => ({ parts, revision: 'room' }),
  drawScript: async (script, scene, settings) => { renders++; return { anim: script, settings }; },
  sliceOf: (room, anim, id) => id + anim,
  uploadDesign: async (name, anim, map, source, settings, id, room, by) => {
    assert.equal(anim, id + name);
    assert.equal(room, 'room');
    assert.equal(map.revision, 'map');
    assert.equal(by, 'desktop');
    uploads.push(anim);
  },
  fetch: async (path, options) => {
    if (path === 'api/remote/status') {
      const other = distinct && options.headers['X-Scene'] === 's3';
      return { json: () => designs.map((d, i) => other && i === 0 ? { ...d, settings: [12] } : d) };
    }
    if (path === 'api/remote/claim') {
      const body = JSON.parse(options.body);
      assert.equal(body.generation, 'v1');
      assert.equal(options.headers['X-Map-Mark'], 'map');
      claims++;
      return { ok: true, json: () => ({ ok: !(distinct && options.headers['X-Scene'] === 's4') }) };
    }
    assert.ok(path.startsWith('my-effects/'));
    loads++;
    return { ok: true, text: () => path.split('/')[1].split('.')[0] };
  }
};
const publish = runInNewContext(part('async function drawFor(', 'async function uploadDesign(') +
  part('async function publishAll(', 'async function publishCurrent(') + 'publishAll', studio);
await publish();
assert.deepEqual([renders, loads, claims, new Set(uploads).size], [3, 3, 54, 54]);
distinct = true;
renders = loads = claims = 0;
uploads = [];
await publish();
assert.deepEqual([renders, loads, claims, new Set(uploads).size], [4, 4, 54, 51]);

const cats = { categories: ['A', 'B'], effects: { Snow: ['A'] }, revision: 0 };
const writes = [];
let fail = false;
const save = runInNewContext(part('let categorySave =', '// The row of categories') + 'saveCats', {
  cats, loadCats: async () => {},
  fetch: async (_, options) => {
    const data = JSON.parse(options.body);
    writes.push(data);
    if (fail) { return { ok: false, text: () => 'Changed' }; }
    return { ok: true, json: () => ({ ...data, revision: data.revision + 1 }) };
  }
});
const first = save();
cats.effects.Snow.push('B');
assert.deepEqual(await Promise.all([first, save()]), ['', '']);
assert.deepEqual(writes.map(x => x.revision), [0, 1]);
assert.deepEqual(writes.map(x => x.effects.Snow), [['A'], ['A', 'B']]);
assert.equal(cats.revision, 2);
fail = true;
const rejected = await Promise.all([save(), save()]);
assert.ok(rejected.every(Boolean));
assert.equal(writes.length, 3);
console.log('18 devices, 54 uploads, 3 room renders. Distinct settings and queued category changes passed.');
