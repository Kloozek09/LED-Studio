// Delayed uploads and page changes against the actual Studio preview code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../studio/js/app.js', import.meta.url), 'utf8');
const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const ui = { page: 'wizard' }, state = { sceneId: 'front', layout: { revision: 'one' }, anim: { data: 'tool' } };
const calls = [], noop = () => {}, controls = { classList: { toggle: noop } };
const animation = data => ({ fps: 12, mapMark: 'one', data });
let live = animation('initial'), timer, beat, hold;
const page = {
  ui, state, crypto, $: () => controls,
  wizard: { liveAnim: () => live, shown: noop }, document: { querySelectorAll: () => [] },
  shows: { hidden: noop }, builder: { hidden: async () => {}, takeMoved: () => false },
  setTimeout(fn) { timer = fn; return fn; }, clearTimeout(fn) { if (timer === fn) { timer = null; } },
  setInterval(fn) { beat = fn; return fn; }, clearInterval(fn) { if (beat === fn) { beat = null; } },
  async fetch(path, {headers, body, keepalive}) {
    calls.push({path, headers, body, keepalive});
    if (hold && path.includes('preview?')) { await hold; }
    return {ok:true, text: async () => JSON.stringify({running:true, controllers:1})};
  }
};
const api = runInNewContext([
  section('const editHeaders =', 'async function saveLayout'),
  section('function showPage(page)', '// ---------- My effects'),
  section('const tree = {', '// A small moving picture'),
  '({showPage,startTreePreview,stopTreePreview,treeFollow,tree})'
].join('\n'),page);
await api.startTreePreview();
await beat();
live = animation('edit');
api.treeFollow();
const oldTimer = timer, oldBeat = beat;
state.sceneId = 'side';
api.showPage('tools');
await api.tree.stopping;
assert.equal(timer, null);
assert.equal(beat, null);
assert.equal(api.tree.previewing, false);
assert.equal(calls[2].keepalive, true);
assert.ok(calls.every(c => c.headers['X-Scene'] === 'front'));
assert.ok(calls.every(c => c.headers['X-Preview-Session'] === calls[0].headers['X-Preview-Session']));
await oldTimer();
await oldBeat();
assert.deepEqual(calls.map(c => c.path), ['api/tree/preview?fps=12','api/tree/beat','api/tree/stop']);

// An old animation stays off the lights until a new map has been rendered.
api.showPage('wizard');
state.layout.revision = 'two';
await api.startTreePreview();
assert.equal(calls.length, 3);
state.layout.revision = 'one';
let finish;
hold = new Promise(resolve => { finish = resolve; });
const uploading = api.startTreePreview();
live = animation('latest');
api.treeFollow();
assert.equal(timer, null);
finish();
await uploading;
await timer();
assert.equal(calls.at(-1).body, 'latest');
assert.ok(calls.at(-1).path.endsWith('&update=1'));
assert.notEqual(calls.at(-1).headers['X-Preview-Session'], calls[0].headers['X-Preview-Session']);
await api.stopTreePreview();

// Ignore the initial response if navigation and a new start overtook it.
hold = new Promise(resolve => { finish = resolve; });
const pending = api.startTreePreview();
api.showPage('work');
await api.tree.stopping;
hold = null;
state.anim = animation('new tool');
await api.startTreePreview();
finish();
await pending;
assert.equal(api.tree.session.sent.data, 'new tool');
assert.equal(timer, null);
console.log('Preview page changes, map revisions, delayed sends, edits and restarts passed.');
