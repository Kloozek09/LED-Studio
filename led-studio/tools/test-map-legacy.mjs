// Run the actual Studio map selection and restore handlers with offline requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../studio/js/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert(a >= 0 && b > a);
  return app.slice(a, b);
}

const review = { names: ['Example strip'], tag: 'camera' };
const scene = { id: 'one', maps: { from: 'controller', revision: 'current',
  maps: [{ from: 'controller' }, { from: 'studio', review }], reviewOriginal: { ...review, tag: 'original' } } };
const questions = [], requests = [];
let answer = false;
const { pickMap, restoreLayout } = runInNewContext([
  section('function reviewMap(', 'async function changeMap('),
  section('const editHeaders =', '// ---------- 3D map editor'),
  section('async function restoreLayout(', 'function runStrays('),
  '({ pickMap, restoreLayout })'
].join('\n'), {
  scenes: { list: [scene] }, state: { sceneId: scene.id, layout: { revision: 'current' } },
  ask: async text => { questions.push(text); return answer; },
  changeMap: async (target, path, body) => { requests.push({ target, path, body: JSON.stringify(body) }); },
  fetch: async (path, options) => {
    requests.push({ path, ...options });
    return { ok: false, json: async () => ({ error: 'Test response' }) };
  },
  setStatus: text => assert.equal(text, 'Test response')
});

const pick = { value: 'studio' };
await pickMap(scene, pick);
assert.equal(pick.value, 'controller');
assert.equal(pick.disabled, false);
await restoreLayout();
assert.equal(requests.length, 0);
assert(questions.every(text => text.includes('Example strip') && text.includes('unchanged')));

answer = true;
pick.value = 'studio';
await pickMap(scene, pick);
assert.deepEqual(JSON.parse(requests[0].body), { from: 'studio', reconnect: 'camera' });
await restoreLayout();
assert.equal(requests[1].path, 'api/layout/restore');
assert.equal(requests[1].headers['X-Reconnect-Map'], 'original');
assert.equal(requests[1].headers['X-Map-Mark'], 'current');
assert.equal(requests[1].headers['X-Scene'], scene.id);

delete scene.maps.maps[1].review;
delete scene.maps.reviewOriginal;
await pickMap(scene, pick);
assert.equal(questions.length, 4);
assert.deepEqual(JSON.parse(requests[2].body), { from: 'studio' });
await restoreLayout();
assert.equal(requests[3].headers['X-Reconnect-Map'], undefined);
assert.match(questions.at(-1), /Bring back the map/);

const note = {};
const change = runInNewContext(section('async function changeMap(', '// "Show map"') + '\nchangeMap', {
  fetch: async () => ({ ok: false, status: 409, json: async () => ({ error: 'Map changed.' }) }),
  loadScenes: async () => {}, $: () => note
});
await change(scene, 'api/maps/use', { from: 'studio' });
assert.equal(note.textContent, 'Map changed.');
assert.equal(note.className, 'note bad');
console.log('Studio map recovery checks passed.');
