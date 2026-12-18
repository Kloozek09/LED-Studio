// Keep the device from an open editing row while addresses and display order change.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function section(file, start, end) {
  const source = readFileSync(new URL('../studio/js/' + file + '.js', import.meta.url), 'utf8');
  const at = source.indexOf(start), next = source.indexOf(end, at);
  assert.ok(at >= 0 && next > at);
  return source.slice(at, next);
}

const original = { name: 'Arch', ip: '127.0.0.2', target: 'arch' };
const other = { name: 'Path', ip: '127.0.0.3', target: 'path' };
const scene = { id: 'yard', devices: [original, other] };
const updated = { ...scene, devices: [{ ...original, ip: other.ip }, { ...other, ip: original.ip }] };
const layout = { memberKeys: ['path', 'arch'], devices: [{ ...other }, { ...original }] };
const writes = [], notices = [], note = {};
let status = 200;
function fetch(path, options) {
  writes.push([path, options.headers['X-Scene'], JSON.parse(options.body)]);
  return { status, ok: status === 200 };
}

const app = runInNewContext([
  section('app', 'const connectionKey =', 'async function watchConnection'),
  section('app', 'async function renameDevice', '// ---------- the mobile view'),
  '({ connectionKey, renameDevice })'
].join('\n'), {
  scenes: { current: scene.id }, state: { layout }, fetch, loadScenes() {},
  $: id => id === '#device-note' ? note : { parentElement: {} }
});
assert.notEqual(app.connectionKey([scene]), app.connectionKey([updated]));
await app.renameDevice(scene, original, 'Porch');
assert.deepEqual(layout.devices.map(d => d.name), ['Path', 'Porch']);

const wantGap = runInNewContext(
  section('builder', 'let askingGap =', '// ---------- changing things') + '\nwantGap',
  { fetch, load() {}, B: { mode: 'bend' }, chosen: () => ({ id: scene.id, needsGap: original }),
    askText: () => '10', tell: message => notices.push(message) }
);
await wantGap();
assert.deepEqual(writes, [
  ['api/device/rename', scene.id, { target: 'arch', name: 'Porch' }],
  ['api/device/spacing', scene.id, { target: 'arch', spacing: 10 }]
]);

status = 409;
await app.renameDevice(scene, original, 'Stale');
await wantGap();
assert.deepEqual(layout.devices.map(d => d.name), ['Path', 'Porch']);
assert.match(note.textContent, /Reload/);
assert.match(notices[0], /Reload/);
console.log('Device polling, rename and spacing keep the correct selection across an address change.');
