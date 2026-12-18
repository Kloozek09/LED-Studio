// Exercise the real mobile save handler with short deadlines and no external requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { publishDesign } from '../studio/js/publish.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
const run = [
  source('async function saveStep(', 'async function openEditor('),
  source('function savingDesign(', '// ---- designs made').replace(
    "const { publishDesign } = await saveStep(() => import('./publish.js'));", ''),
  'saveDesign'
].join('\n');
const layout = { revision: 'ready', memberKeys: ['member'], devices: [], ledCount: 1, coords: [0, 0, 0] };
const preview = { bytes: new Uint8Array(3), frames: 1, count: 1 };
const anim = { fps: 20, frames: 1, data: new Uint8Array(4) };
const fields = {};
const $ = id => fields[id] ||= {};
const main = { id: 'main', group: 1, devices: 1, syncMark: 'first' };
const other = { id: 'other', name: 'Window', group: 1, devices: 1, syncMark: 'second' };
const state = { scene: 'main', scenes: [main], effects: [] };
const ed = { scene: main.id, design: { id: 'original', name: 'Original', script: 'test' },
  layout, anim, player: { p: preview }, settings: [] };
const payloads = [], notices = [], signals = [];
let block = '', copies = 0, closed = 0, readCopy = 0, storedChoices = [];
const stall = signal => {
  signals.push(signal);
  return new Promise(() => {});  // hold the connection even after abort
};
const request = async (path, options) => {
  const id = options.headers['X-Scene'];
  if (path === 'api/publish') {
    const bytes = await options.body.arrayBuffer(), end = new DataView(bytes).getUint32(0) + 4;
    payloads.push(JSON.parse(new TextDecoder().decode(bytes.slice(4, end))));
    if (block === id) { return stall(options.signal); }
    return { ok: true, json: async () => ({}) };
  }
  if (path.startsWith('layout.json')) {
    if (block === 'map') { return stall(options.signal); }
    return { ok: true, json: async () => layout };
  }
  if (path === 'api/design/copy1') {
    readCopy++;
    return { ok: true, json: async () => ({ id: 'copy1', name: 'Copy', script: 'test', settings: storedChoices }) };
  }
  if (block === 'body') { return { ok: true, json: () => stall(options.signal) }; }
  return { ok: false, status: 404 };
};
const save = runInNewContext(run, { ed, state, $, publishDesign, AbortController,
  setTimeout: (fn, ms) => setTimeout(fn, ms / 3000), clearTimeout,
  fetch: request, newId: () => 'copy' + ++copies, drawAgain: async () => anim, buildPreview: () => preview,
  refresh() {}, closeEditor() { assert.equal(ed.saving, false); closed++; },
  edStatus: msg => notices.push(msg), window: { reportProblem() {} } });
const previous = globalThis.fetch;
try {
  globalThis.fetch = request;
  for (block of ['main', 'map', 'body', 'other']) {
    state.scenes = block === 'main' ? [main] : [main, other];
    await save(false);
    assert.equal(ed.saving, false);
    assert.equal($('ed-save').disabled, false);
    assert.equal($('ed-controls').inert, false);
    assert.equal(closed, 0);
    assert.ok(signals.at(-1)?.aborted);
    assert.match(notices.at(-1), block === 'main' ? /took too long/ : /Window/);
  }
  assert.equal(signals.length, 4);
  assert.deepEqual(payloads.at(-1).sync, { from: 'main', group: 1, source: 'first', target: 'second' });
  assert.equal(payloads[0].sync, undefined);
  // The primary accepted a copy, but the response was lost. A repeated tap
  // should use the same UUID even after the copy appears in the next poll.
  state.scenes = [main];
  $('as-new-name').value = 'Copy';
  block = 'main';
  await save(true);
  state.effects.push({ name: 'Copy', id: 'copy1' });
  block = '';
  storedChoices = [{ color: 'green' }];
  const beforeRetry = payloads.length;
  await save(true);
  assert.match(notices.at(-1), /copy changed/);
  assert.equal(payloads.length, beforeRetry);
  storedChoices = [];
  await save(true);
  assert.equal(closed, 1);
  assert.equal(readCopy, 2);
  assert.equal(copies, 1);
  assert.deepEqual(payloads.slice(-2).map(row => row.id), ['copy1', 'copy1']);
} finally {
  globalThis.fetch = previous;
}
console.log('Stalled phone uploads, map and design reads, sync identity and copy retry passed.');
