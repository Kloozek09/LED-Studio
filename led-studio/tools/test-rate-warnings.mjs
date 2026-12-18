// Exercise both device pickers with simulated polling and saves. No lights or network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const message = 'Frame timing issues detected. Try lowering FPS for this device.';
const failed = 'Could not send frames to this device.';
const rates = [9, 12, 15, 20, 25, 30, 40];
const labels = ['9 fps', '12 fps', '15 fps', '20 fps (Recommended)', '25 fps', '30 fps', '40 fps'];
const studio = readFileSync(new URL('../studio/js/app.js', import.meta.url), 'utf8');
const phone = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function section(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.classList = { add() {}, remove() {} };
    this.textContent = '';
  }
  append(...items) { this.children.push(...items); }
  add(option) { this.append(option); if (option.selected) { this.value = option.value; } }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(type, fn) { this[type] = fn; }
  contains(elem) { return elem === this || this.children.some(item => item.contains?.(elem)); }
  querySelector(query) {
    if (query === '.device') { return this.children.find(el => el.className === 'device'); }
    if (query.includes(':focus')) { return this.contains(document.activeElement); }
    return null;
  }
}
const document = {createElement: tag => new Element(tag), activeElement: null};
const base = { document, AbortController, setTimeout, clearTimeout,
  Option: class { constructor(label, value, unused, selected) { Object.assign(this, { label, value, selected }); } } };
const devices = [{index: 0, name: 'Roof', target: 'a', fps: 20, leds: 20},
                 {index: 1, name: 'Tree', target: 'b', fps: 25, leds: 30, timingWarning: true}];
const writes = [];
function save(path, options) {
  const body = JSON.parse(options.body);
  writes.push([path, options.headers['X-Scene'], body.target, body.fps]);
  return {ok: true, json: () => ({ devices: [body] })};
}

// Studio should update the right device without replacing a focused select.
const scene = { id: 'yard', frameRates: { devices: structuredClone(devices) } };
const scenes = { list: [scene] };
const app = runInNewContext([
  section(studio, 'function el(tag', '// If a PIN'),
  section(studio, 'let connectionSeen =', '// Sends one change'),
  section(studio, 'const rateWarningId =', '// The Devices page'),
  'let rateWrite = 0; connectionSeen = connectionKey(scenes.list); ({ frameRatePicker, watchConnection })'
].join('\n'), { ...base, scenes, fetch: save, $: () => ({}), refreshRates() {}, loadScenes() {},
  readScenes: () => ({scenes: scenes.list}), drawDevices() { assert.fail('Rebuilt the focused device list'); } });
const rows = scene.frameRates.devices.map(d => app.frameRatePicker(scene, d));
document.getElementById = id => rows.map(row => row[1]).find(note => note.id === id);
const picker = document.activeElement = rows[0][0].children[1];
assert.deepEqual(picker.children.map(o => o.value), rates);
assert.deepEqual(picker.children.map(o => o.label), labels);
assert.equal(app.frameRatePicker(scene, {...devices[1], fps:9})[1].textContent, 'Frame timing issues detected.');
assert.equal(picker.value, 20);
assert.equal(rows[1][1].textContent, message);
scene.frameRates.devices[0].timingWarning = true;
scene.frameRates.devices[1].timingWarning = false;
await app.watchConnection();
assert.equal(rows[0][1].textContent, message);
assert.equal(rows[1][1].textContent, '');
scene.frameRates.devices[0].streamError = failed;
await app.watchConnection();
assert.equal(rows[0][1].textContent, failed);
assert.equal(picker.value, 20);
picker.value = '25';
await picker.change();
assert.equal(rows[0][1].textContent, '');

// Phone: switch warnings while the menu stays open, then check a non-selected scene.
const state = { scene: 'yard', devices: structuredClone(devices), effects: [] };
const panel = new Element('div');
let reads = 0, release;
const remote = runInNewContext([
  section(phone, 'const unfolded =', 'function openScenes()'),
  'let latest = 0; ({ unfolded, drawSceneDetails, refreshOtherRates })'
].join('\n'), { ...base, state, $: () => new Element('div'), refresh() {}, redo: {pending: new Set()}, fetch(path, options) {
  if (options.method === 'POST') { return save(path, options); }
  assert.equal(options.headers['X-Scene'], 'yard');
  reads++;
  return new Promise(resolve => { release = (response = {ok:true, json: () => ({devices})}) => resolve(response); });
} });
Object.assign(remote.unfolded, { id: 'yard', panel });
remote.drawSceneDetails(panel, state, 'yard');
const row = panel.querySelector('.device'), select = document.activeElement = row.children[2].children[0];
const warning = row.children[3];
assert.deepEqual(select.children.map(o => o.value), rates);
assert.deepEqual(select.children.map(o => o.label), labels);
assert.equal(select.value, 20);
assert.equal(warning.textContent, '');
const next = structuredClone(state);
next.devices[0].timingWarning = true;
remote.drawSceneDetails(panel, next, 'yard');
assert.equal(warning.textContent, message);
next.devices[0].streamError = failed;
remote.drawSceneDetails(panel, next, 'yard');
assert.equal(warning.textContent, failed);
next.devices[0].streamError = '';
assert.equal(select.value, 20);
await remote.refreshOtherRates();
assert.equal(reads, 0);
next.devices[0].fps = 9;
remote.drawSceneDetails(panel, next, 'yard');
assert.equal(warning.textContent, 'Frame timing issues detected.');
state.scene = 'elsewhere';
const pending = remote.refreshOtherRates();
await remote.refreshOtherRates();
assert.equal(reads, 1);
release();
await pending;
assert.equal(warning.textContent, '');
devices[0].timingWarning = true;
const late = remote.refreshOtherRates();
const openDevice = state.devices[0];
state.devices = [{name:'Current scene', target:'c', fps:12}];
select.value = '25';
await select.change();
release();
await late;
assert.equal(warning.textContent, '');
assert.equal(openDevice.fps, 25);
assert.equal(state.devices[0].fps, 12);
assert.deepEqual(writes, Array(2).fill(['api/frame-rate', 'yard', 'a', 25]));
// A removed scene or replaced controller should leave no stale picker or warning in the menu.
for (const response of [{ok:false, status:409}, {ok:true, json: () => ({devices:[devices[0], {target:'new'}]})}]) {
  Object.assign(remote.unfolded, { id: 'yard', panel });
  const read = remote.refreshOtherRates();
  release(response);
  await read;
  assert.equal(remote.unfolded.panel, null);
}
console.log('Studio and mobile FPS pickers, per-device timing notices and open gear polls passed.');
