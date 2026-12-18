// Drive the setup requests out of order without a browser or a network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const pending = [];
const ask = (path, body, scene) => new Promise(resolve => pending.push({path, body, scene, resolve}));
function element() {
  return {
    append(...nodes) { this.lastElementChild = nodes.at(-1); },
    focus() {}, setAttribute() {}, remove() {},
    addEventListener(type, listener) { this[type] = listener; }
  };
}
const setup = readFileSync(new URL('../studio/js/setup.js', import.meta.url), 'utf8');
const api = { document: {createElement: element}, cancelAnimationFrame() {} };
runInNewContext(setup.replace(/^import .*$/gm, '').replace('export function', 'function'), api);
api.ask = ask;
api.check = w => { w.preview = w.read; };
const wizard = () => ({
  alive: true, status: {scene: 'main'}, stepOwner: 'first', body: element(), steps: element(), root: element(),
  found: {devices: []}, choice: {ips: ['string']},
  hue: {bridge: {ip: 'bridge', paired: true}, area: {id: 'area', address: 'lights'}},
  govee: {device: {ip: 'strip', known: true}, sections: 2}
});

for (const [earlier, later] of [['read', 'hueRead'], ['read', 'read'], ['hueRead', 'goveeRead'], ['goveeRead', 'goveeRead']]) {
  const w = wizard();
  const first = api[earlier](w), second = api[later](w);
  assert.equal(pending.length, 2);
  const [old, current] = pending.splice(0);
  current.resolve({name: 'current'});
  await second;
  old.resolve({name: 'old'});
  await first;
  assert.equal(w.preview.name, 'current');
  assert.equal(w.read, w.preview);
}

// Escape while a color change is still in flight must release after that change.
const strip = wizard();
await api.goveeLast(strip);
const change = pending.shift();
assert.equal(change.path, 'govee/step');
api.close(strip);
assert.equal(pending.length, 0);
change.resolve({showing: true});
await new Promise(resolve => setImmediate(resolve));
const release = pending.shift();
assert.equal(release.body.done, true);
assert.equal(release.scene, 'main');
assert.equal(change.scene, release.scene);
assert.equal(change.body.owner, 'first');
assert.equal(change.body.owner, release.body.owner);
release.resolve({released: true});
await strip.stepPending;

// An earlier search or a slow release must not reopen the old setup after choosing other lights.
api.fetchScenes = () => {};
for (const find of ['find', 'goveeFind', 'hueFind']) {
  const w = wizard();
  const search = api[find](w);
  const stale = pending.shift();
  const newer = api.hueRead(w);
  pending.shift().resolve({name: 'new'});
  await newer;
  stale.resolve({devices: [{ip: 'old'}], bridges: [{ip: 'old'}]});
  await search;
  assert.equal(w.found.devices[0].ip, 'lights');
  assert.equal(w.hue.bridges, undefined);
  assert.equal(w.govee.devices, undefined);
}
const leaving = wizard();
await api.goveeLast(leaving);
pending.shift().resolve({showing: true});
await leaving.stepPending;
const finish = leaving.body.lastElementChild.lastElementChild.click();
await new Promise(resolve => setImmediate(resolve));
const delayed = pending.shift();
assert.equal(delayed.body.done, true);
const next = api.hueRead(leaving);
pending.shift().resolve({name: 'area'});
await next;
delayed.resolve({released: true});
await finish;
assert.equal(leaving.read.name, 'area');
assert.equal(pending.length, 0);

const hue = wizard();
const areas = api.hueAreas(hue);
pending.shift().resolve({reauthorize: true});
await areas;
const button = hue.body.lastElementChild.lastElementChild;
assert.equal(button.textContent, 'Pair again');
const retry = button.click();
const pairing = pending.shift();
assert.equal(pairing.path, 'hue/pair');
assert.equal(pairing.body.replace, true);
pairing.resolve({paired: true});
await retry;
const refreshed = pending.shift();
assert.equal(refreshed.path, 'hue/areas');
refreshed.resolve({areas: []});
assert.equal(hue.hue.bridge.paired, true);
assert.equal(pending.length, 0);
console.log('Setup read, wiring test release and Hue re-pairing passed.');
