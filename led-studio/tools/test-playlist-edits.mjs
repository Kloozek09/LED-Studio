// Exercise real page functions without timers, a browser, or a network connection.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = readFileSync(new URL('../studio/js/playlist-edits.js', import.meta.url), 'utf8');
let expire;
const queue = runInNewContext(source.replace('export function', 'function') + '\nplaylistQueue()', {
  AbortController, setTimeout: fn => { expire = fn; }, clearTimeout() {}
});
const p = { revision: 'old', ids: ['first'] }, sent = [];
let release;
const slow = new Promise(resolve => { release = resolve; });
const send = async body => {
  sent.push([body.revision, body.ids.join()]);
  if (body.ids.length === 1) { await slow; }
  return { committed: 'edit' + sent.length, playlists: [{ revision: 'another-page' }] };
};
const first = queue(p, JSON.stringify(p), send);
p.ids.push('next');
const second = queue(p, JSON.stringify(p), send);
await Promise.resolve();
assert.equal(sent.length, 1);
release();
await Promise.all([first, second]);
assert.deepEqual(sent, [['old', 'first'], ['edit1', 'first,next']]);
assert.equal(p.revision, 'edit2');
const rejected = queue(p, '{}', async () => { throw Error('Conflict'); });
const obsolete = queue(p, JSON.stringify(p), send);
const independent = queue({ revision: 'other-list' }, JSON.stringify(p), send);
await assert.rejects(rejected, /Conflict/);
assert.equal(await obsolete, null);
await independent;
assert.equal(sent[2][0], 'other-list');
await queue({revision: 'reloaded'}, JSON.stringify(p), send);
assert.equal(sent[3][0], 'reloaded');
const lost = queue({}, '{}', (_, signal) => new Promise((resolve, reject) => {
  signal.addEventListener('abort', () => reject(Error('Aborted')));
}));
await Promise.resolve();
expire();
await assert.rejects(lost, /timed out/);
await queue(null, JSON.stringify(p), send);
assert.equal(sent.length, 5);

function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}
const tabs = [], effect = { id: 1, name: 'Test', library: true, preview: 1 };
const switchTo = runInNewContext(`
  let listKey = '', listStructure = '', cat = '', tab = 'all';
  const redo = { busy: true, built: Date.now() };
  function build() { tabs.push(tab); }
  function select(next) {
    tab = next;
    ${section('// Only rebuild the cards', 'for (const [id, c] of cards)')}
  }
  select`, { tabs, visible: () => [effect], s: {} });
switchTo('all');
effect.preview++;
switchTo('all');
switchTo('list');
switchTo('all');
assert.deepEqual(tabs, ['all', 'list', 'all']);

const reads = [], shown = [];
let timeout;
const refresh = runInNewContext(section('let latest =', '// Small changes') + '\nrefresh', {
  state: null, document: { hidden: false }, busy: false, plEpoch: 0, note: {}, AbortController,
  setTimeout: fn => { timeout = fn; }, clearTimeout() {},
  fetch: (path, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(Error('Timeout')));
    reads.push(id => resolve({ ok: true, json: async () => ({ id }) }));
  }),
  show: s => shown.push(s.id)
});
const waiting = refresh();
await refresh();
await refresh();
assert.equal(reads.length, 1);
reads[0](1);
await waiting;
assert.deepEqual(shown, [1]);
assert.equal(reads.length, 2);
timeout();
await new Promise(resolve => setImmediate(resolve));
const retry = refresh();
assert.equal(reads.length, 3);
reads[2](3);
await retry;
assert.deepEqual(shown, [1, 3]);
console.log('Playlist edits, redraw tabs and slow phone polling passed.');
