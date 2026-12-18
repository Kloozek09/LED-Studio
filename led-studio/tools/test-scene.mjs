// Run with node tools/test-scene.mjs. No network, WebGL, camera or recordings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeFor, sceneTall } from '../studio/js/builder.js';
import * as builder from '../studio/js/builder.js';
import { deviceData, loadRoom, partsFor, sliceOf } from '../studio/js/room.js';
import { flashPlan, toLayout } from '../studio/js/mapper.js';
import { worker } from './effect-test-worker.mjs';

const json = data => ({ ok: true, json: async () => data });
const layout = { ...toLayout([[0, 0, 0], [40, 0, 0], [40, 1, 0], [0, 1, 0]]),
  revision: 'first', ledCount: 4, from: 'studio', devices: [{ leds: 4, offset: 0 }] };
const tall = sceneTall('a', layout.coords, [], layout.tall);
assert.equal(tall, 0.05);
const initial = placeFor(null, { tall }, 0, 1);
assert.equal(initial.tall, tall);
assert.equal(placeFor({ ...initial, tall: 2.6 }, { tall }, 0, 1).tall, tall);
const saved = { objects: { a: initial } };
const oldFetch = globalThis.fetch;
globalThis.fetch = async () => json({ revision: 'room', builder: saved, layouts: { a: layout },
  scenes: [{ id: 'a', setup: true, leds: 4, devices: layout.devices }] });
const room = await loadRoom();
globalThis.fetch = oldFetch;
assert.equal(room.parts[0].height, tall);
assert.equal((room.coords[3] - room.coords[0]) / (room.coords[7] - room.coords[1]), 40);
const { Compose, draw } = worker('studio/js/effect-worker.js');
const line = Compose.newLayer('outline-line');
line.colors.a = '#ff0000';
line.fit = { path: { points: [[0, 0], [1, 0]] } };
const picture = draw([line], room.coords, partsFor(room));
assert.deepEqual([0, 1, 2, 3].map(i => picture[4 * i]), [0, 0, 255, 255]);

// Run the panel's event handlers without the WebGL view, stubbing only the external calls.
const source = readFileSync(new URL('../studio/js/builder.js', import.meta.url), 'utf8');
const code = (a, b) => {
  const start = source.indexOf(a), end = source.indexOf(b, start);
  assert(start >= 0 && end > start);
  return source.slice(start, end);
};
const o = { id: 'a', place: { ...initial }, kept: JSON.stringify(initial), keptBend: 'null',
  out: false, keptOut: false, map: 'first', coords: layout.coords, lights: 4 };
const B = { visible: true, all: [o], objects: [o], grid: 0.5, snap: true };
const writes = [], draws = [];
let failSave = false, failFetch = true, failWorker = false, reloaded = 0, holdSave;
const state = { on: true, current: 'test', playingRevision: 'one', map: 'first' };
const design = { script: '// original', fps: 15, settings: [{ value: 'red' }] };
const panel = new Function('B', 'fetch', 'Worker', 'load', 'loadRoom', 'deviceData', 'partsFor', 'sliceOf', [
  'let saveTimer = 0; const $ = () => ({ classList: { contains(){}, add(){}, remove(){} } });',
  'const refresh = () => {}, showList = refresh, showFields = refresh, redraw = refresh, drawFloor = refresh, setMode = refresh;',
  code('const MOVE_KEYS =', '// 3x3 turns'),
  code('const playing =', '// Lays the colors'),
  code('function changed()', 'function select(id)'),
  code('async function setOut(', '// ---------- saved scenes'),
  'return { changed, setOut, flush, playing, watchPlaying, invalidatePlaying };'
].join('\n'))(B, async (path, options) => {
  if (path === 'api/builder') {
    writes.push(JSON.parse(options.body));
    if (holdSave) { await holdSave; }
    return { ok: !failSave, text: async () => 'temporary failure' };
  }
  assert.equal(options.headers['X-Scene'], 'a');
  if (path === '../api/state') { return json(state); }
  assert.equal(path, '../api/design/test');
  return failFetch ? { ok: false } : json(design);
}, class {
  postMessage(cfg) {
    draws.push(cfg);
    this.onmessage({ data: failWorker ? { type: 'error' } : { fps: 15, ledCount: 4, frameCount: 1, data: new Uint8Array(16) } });
  }
  terminate() {}
}, async () => { reloaded++; o.map = state.map; panel.invalidatePlaying(); }, async () => room, deviceData, partsFor, sliceOf);

o.place.x = 3;
o.place.tall = 0.0759;
o.bend = [[0, 0, 0], [1, 0, 0]];
panel.changed();
await panel.setOut(o, true);
assert.equal(writes.length, 1);
assert.equal(writes[0].objects.a.x, 3);
assert.equal(writes[0].objects.a.tall, 0.0759);
assert.deepEqual(writes[0].bends.a, o.bend);
assert.deepEqual(writes[0].out, { a: true });
failSave = true;
assert.equal(await panel.setOut(o, false), false);
failSave = false;
assert(await panel.flush());
assert.deepEqual(writes[2].out, { a: false });
assert.deepEqual(writes[2].objects, {});
assert.deepEqual(writes[2].bends, {});

// Put it back and edit the path before the removal has finished saving.
let release;
holdSave = new Promise(resolve => { release = resolve; });
const removing = panel.setOut(o, true);
await Promise.resolve();
assert.deepEqual(writes[3].out, { a: true });
const adding = panel.setOut(o, false);
o.bend[1][1] = 1;
release();
await Promise.all([removing, adding]);
assert.deepEqual(writes[4].out, { a: false });
assert.deepEqual(writes[4].bends.a, o.bend);

await panel.watchPlaying();
assert(!panel.playing.a);
failFetch = false;
failWorker = true;
await panel.watchPlaying();
assert(!panel.playing.a);
failWorker = false;
await panel.watchPlaying();
assert(panel.playing.a);
await panel.watchPlaying();
assert.equal(draws.length, 2);
assert.deepEqual(draws.at(-1).overrides, design.settings);
assert.equal(draws.at(-1).maxFrameRate, design.fps);
state.playingRevision = 'two';
design.settings = [{ value: 'blue' }];
await panel.watchPlaying();
assert.deepEqual(draws.at(-1).overrides, design.settings);
state.playingRevision = 'three';
design.script = 'var composition = {"room":true};';
await panel.watchPlaying();
assert.equal(draws.at(-1).script, design.script);
assert(panel.playing.a.whole);
state.map = 'remapped';
await panel.watchPlaying();
assert.equal(reloaded, 1);
assert(!panel.playing.a);
await panel.watchPlaying();
assert(panel.playing.a);
state.on = false;
await panel.watchPlaying();
assert(!panel.playing.a);

// The wizard and pill load arrangements while Builder is hidden. Reuse the
// actual Builder load and Undo handlers to verify what would be autosaved.
{
  const B = { current:'', all:[], objects:[], loaded:false, undo:[] };
  const button = {classList:{contains(){},add(){},remove(){}}};
  const arrangement = {current:'First', objects:{a:{...initial,x:1}}, bends:{}, grid:0.5, snap:true};
  const map = structuredClone(layout), savedMoves = [];
  let delay;
  const api = async (path, options) => {
    if (path === 'api/scenes') { return json({scenes:[{id:'a',setup:true,leds:4,devices:map.devices}]}); }
    if (path === 'api/builder') {
      if (options) {
        const body = JSON.parse(options.body);
        savedMoves.push(body.objects.a.x);
        Object.assign(arrangement.objects, body.objects);
      }
      return json(structuredClone(arrangement));
    }
    assert.ok(path.startsWith('data/layout.json'));
    if (delay) { await delay; }
    return json(map);
  };
  const controls = new Function('B', 'fetch', '$', 'builder', 'deviceData', [
    'let saveTimer=0; const MODELS={}, document={dispatchEvent(){}}, CustomEvent=class {};',
    'const {shapeOf, placeFor, sceneDeep, sceneTall, canBend, stringGap, perOf, stringShape, fitPath} = builder;',
    'const refresh=()=>{}, showFields=refresh, redraw=refresh, drawFloor=refresh, showList=refresh, lookFrom=refresh, setMode=refresh, invalidatePlaying=refresh;',
    code('const MOVE_KEYS =', '// 3x3 turns'),
    code('const REACH =', '// A few words under the buttons'),
    code('const places =', 'function select(id)'),
    code('async function load()', 'function shown()'),
    'return {load, remember, undo, changed, flush};'
  ].join('\n'))(B,api,()=>button,builder,deviceData);
  const move = async x => {
    controls.remember();
    B.objects[0].place.x = x;
    controls.changed();
    assert.ok(await controls.flush());
  };
  const undo = async () => { controls.undo(); assert.ok(await controls.flush()); };
  await controls.load();
  await move(2);
  await move(3);
  await controls.load();
  await undo();
  await undo();
  assert.deepEqual(savedMoves,[2,3,2,1]);
  await move(4);
  arrangement.current='Second';
  arrangement.objects.a.x=9;
  let release;
  delay=new Promise(resolve=>{release=resolve;});
  const loading=controls.load();
  await undo();
  release();
  await loading;
  await undo();
  assert.equal(button.disabled,true);
  assert.equal(B.objects[0].place.x,9);
  await move(8);
  arrangement.objects.a.x=7; // Reloading the same name can still change its contents.
  await controls.load();
  await undo();
  assert.equal(B.objects[0].place.x,7);
  await move(6);
  map.revision='new';
  await controls.load();
  await undo();
  assert.deepEqual(savedMoves,[2,3,2,1,4,8,6]);
}
console.log('Thin layouts, removal with pending edits, retries, saved choices, remapping and Undo scope passed.');

// A delayed flash reply must not fill the sampler before the code starts. Track frame sizes, never pictures.
const page = readFileSync(new URL('../mapview.js', import.meta.url), 'utf8');
const live = page.slice(page.indexOf('async function liveFilm('), page.indexOf('// ---------- what a pass came to'));
async function capture(delay, color, memory, stopped = false) {
  let t = 0, each, peak = 0;
  const plan = flashPlan(600, { color }), budget = (memory === 4 ? 300 : 160) * 1048576;
  const video = { videoWidth: 1920, videoHeight: 1080, requestVideoFrameCallback(fn) { each = fn; } };
  const tick = seconds => { for (let i = 0; i < 30 * seconds; i++) { t += 1 / 30; each(); } };
  const trace = [];
  trace.push = function (frame) {
    const n = Array.prototype.push.call(this, frame);
    peak = Math.max(peak, n * frame.bytes);
    return n;
  };
  const run = new Function('trace', 'performance', 'navigator', 'cameraFrame', 'el', 'packFrame', 'flashAndWait',
    live.replace('const frames = []', 'const frames = trace') + '\nreturn liveFilm;')(
    trace, { now: () => t * 1000 }, { deviceMemory: memory }, async () => {},
    () => ({ getContext: () => ({ drawImage() {}, getImageData() { return {}; } }) }),
    (_, w, h, colors) => ({ bytes: w * h * (colors ? 1.5 : 1) }),
    async m => {
      tick(delay);
      assert(trace.length <= 8);
      m.codeAt = t + 1;
      m.lead = 1;
      const total = plan.filmed + 1.3;
      if (!stopped) { tick(total); }
      return total;
    });
  const result = await run({ plan, video, capture: {}, alive: true, codeAt: -20 });
  assert(peak > 0 && peak <= budget);
  assert(result.frames.length >= Math.floor(15 * plan.filmed));
  assert(result.frames[0].t >= delay + 0.39);
  assert(result.frames.at(-1).t >= result.expect + plan.filmed);
  return [result.width, result.height];
}
for (const [color, memory] of [[true, 4], [false, 2]]) {
  const baseline = await capture(0, color, memory);
  for (const delay of [5, 15]) { assert.deepEqual(await capture(delay, color, memory), baseline); }
}
await assert.rejects(capture(15, true, 4, true), /too few pictures/);
console.log('Delayed flash starts, camera stalls, packed frame budgets and unchanged resolution passed.');
