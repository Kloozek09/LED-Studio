import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { worker } from './effect-test-worker.mjs';

const studio = worker('studio/js/effect-worker.js'), mobile = worker('effect-worker.js');
const { Compose, draw } = studio;
const groups = ['2D Outline effects (Windows, doorways, etc)', '2D Light curtains'];
// The shapeable line starts solid. Its optional motion is covered in test-path.
const effects = Compose.TYPES.filter(ty => groups.includes(ty.group) && ty.id !== 'outline-line');
const signatures = new Set();
const hash = data => createHash('sha256').update(Uint8Array.from(data)).digest('hex');
for (const group of groups) {
  const layers = effects.filter(ty => ty.group === group);
  assert.equal(layers.length, 30, group);
  assert.ok(layers.filter(ty => ty.christmas).length >= 12);
}
assert.equal(new Set(effects.map(ty => ty.name)).size, 60);

// Use real window and serpentine curtain stand-ins. Disable fades so an otherwise
// static design cannot pass the motion check just by appearing on the timeline.
const models = { window: Compose.model('window').coords, wall: Compose.model('wall').coords };
const door = Array.from({length: 61}, (_, i) => [Math.max(0, Math.min(1, i / 20 - 1)), Math.min(1, i / 20, 3 - i / 20), 0]).flat();
for (const ty of effects) {
  const layer = { ...Compose.newLayer(ty.id), fade: 0 };
  const coords = models[ty.previewShape], stride = coords.length / 3 * 4;
  const bytes = draw([layer], coords);
  assert.equal(bytes.length, 60 * stride);
  assert.ok(bytes.some((v, i) => i >= stride && v !== bytes[i % stride]), ty.name + ' should move');
  assert.ok(bytes.some(v => v > 140), ty.name + ' should be visible');
  const digest = hash(bytes);
  assert.ok(!signatures.has(digest), ty.name + ' duplicates another animation');
  signatures.add(digest);
  assert.equal(hash(mobile.draw([layer], coords)), digest, ty.name + ' mobile parity');
  const reverse = { ...layer, p: {...layer.p, reverse:true} };
  const reversed = draw([reverse], coords);
  assert.equal(hash(reversed.slice(15 * stride, 16 * stride)), hash(bytes.slice(45 * stride, 46 * stride)), ty.name + ' reverse');
  if (ty.previewShape === 'window') {
    const onDoor = draw([layer], door), step = door.length / 3 * 4;
    assert.ok(onDoor.some((v, i) => v !== onDoor[i % step]), ty.name + ' doorway');
  }
}

// A flat map facing sideways should match a front-facing map. An unmapped
// strand can instead follow a doorway or the same grid using its wiring.
const row = n => Array.from({length:n}, (_, i) => [i,0,0]).flat();
for (const [type, coords, layout] of [['outline-peppermint',door,2], ['curtain-tree',models.wall,1]]) {
  const layer = Compose.newLayer(type);
  const mapped = hash(draw([layer],coords));
  const sideways = Array.from(coords, (v, i) => i % 3 === 0 ? 0 : i % 3 === 2 ? coords[i - 2] : v);
  assert.equal(hash(draw([layer],sideways)),mapped, type + ' on side wall');
  const wired = { ...layer, p:{...layer.p,layout} };
  assert.equal(hash(draw([wired],row(coords.length / 3))),mapped, type + ' wire order');
}

// Only selected LEDs in targeted objects can change, even when the layer is repeated.
for (const ty of effects) {
  const own = models[ty.previewShape], n = own.length / 3, last = Math.floor(n * 0.8);
  const parts = ['porch', 'window'].map((id, i) => ({id, first:i * n, count:n, own, lay:'flat', rank:i}));
  const layer = { ...Compose.newLayer(ty.id), only:['window'], per:true,
    leds:[{ id:'window', n, runs:[[1,last]] }] };
  const data = draw([layer], own.concat(own), parts);
  assert.ok(data.some(v => v > 80), ty.name);
  for (let i = 0; i < data.length; i += 4) {
    const led = i / 4 % (n * 2);
    if (led < n || led >= n + last) {
      assert.ok(data[i] === 0 && data[i+1] === 0 && data[i+2] === 51 && data[i+3] === 0, ty.name + ' mask');
    }
  }
}
console.log('60 distinct animated layers, 24 Christmas designs, doorway paths, mobile parity, reverse and scene masks passed.');
