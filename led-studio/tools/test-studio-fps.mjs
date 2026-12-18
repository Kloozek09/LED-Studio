// Exercise Studio publication and its actual effect worker without opening a port.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext, runInNewContext } from 'node:vm';
import { deviceData, loadRoom, partsFor, sliceOf } from '../studio/js/room.js';
import { worker as makeWorker } from './effect-test-worker.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const app = read('studio/js/app.js');
const section = (start, end) => {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert(a >= 0 && b > a);
  return app.slice(a, b);
};
const response = body => ({ ok: true, json: async () => body, text: async () => body });
const scenes = ['a', 'b', 'c', 'd'].map((id, i) => ({
  id, setup: true, leds: 2, devices: [{ type: i === 3 ? 'hue' : 'twinkly', leds: 2, offset: 0, movieCapacity: 40 }]
}));
const layouts = Object.fromEntries(scenes.map(({id, devices}, i) => [id, {
  devices, revision: 'map' + id, ledCount: 2, strings: [[0, 2]], coords: [-1, 0, 0, 1, 0, 0],
  playbackFps: [12, 15, 20, null][i]
}]));
const old = globalThis.fetch;
globalThis.fetch = async () => response({ revision: 'room', builder: { objects: {}, out: ['c'] }, layouts, scenes });
const room = await loadRoom();
globalThis.fetch = async () => response({ revision: 'fast', builder: { objects: {} }, scenes,
  layouts: { ...layouts, c: { ...layouts.c, playbackFps: 25 } } });
const fastRoom = await loadRoom();
globalThis.fetch = old;
assert.equal(room.playbackFps, 15); // The 20 fps device is not in this room.
assert.deepEqual(room.parts.map(p => p.playbackFps), [12, 15, null]);
assert.equal(fastRoom.playbackFps, 25);

const requests = [], uploads = [];
const worker = createContext({});
worker.self = worker;
for (const name of ['Color', 'Frame', 'Led', 'Projection', 'Compose', 'LEDPaint', 'FlatEffects', 'Presets']) {
  runInContext(read('runtime/' + name + '.js'), worker);
}
runInContext(read('studio/js/effect-worker.js'), worker);
const script = read('studio/my-effects/Comet Chase.js');
const saved = [{ type: 'slider', paramName: 'seconds', defaultValue: 10 }];
// Independent controllers at different rates must complete the same number of
// loops after ten minutes, even with a fractional speed-adjusted duration.
for (const entry of ['effect-worker.js', 'studio/js/effect-worker.js']) {
  const { render, Compose, draw } = makeWorker(entry);
  for (const liveSeconds of [undefined, 4, 6.51]) {
    const seconds = liveSeconds || 15 * 2 ** ((5 - 8) / 2.5);
    for (const liveFps of [9, 12, 15, 20, 25, 30, 40]) {
      const output = render({ script: read('studio/my-effects/Rainbow Carousel.js'), coords: layouts.a.coords,
        liveSeconds, liveFps, overrides: [{ type: 'slider', paramName: 'speed', defaultValue: 8 }] });
      assert.equal(output.frameCount, Math.round(seconds * liveFps));
      assert.ok(Math.abs(600 * output.fps / output.frameCount - 600 / seconds) < 1e-10);
    }
  }
  // A high live rate can exceed Compose's frame budget. Keep the full loop.
  const capped = render({ script, coords: layouts.a.coords, liveFps: 40, liveSeconds: 600, movieCapacity: 40 });
  assert.equal(capped.frameCount, 12000);
  assert.equal(capped.frameCount / capped.fps, 600);

  // A child used to lose everything after frame 4000, including its entire red ending.
  const red = { ...Compose.newLayer('solid'), start: 0.9, fade: 0, colors: {a: '#ff0000'} };
  const child = { seconds: 120, base: '#000000', layers: [red] };
  const src = 'var comp=' + JSON.stringify(child) +
    '; var settings=Compose.settings(comp); function createAnimation(s){ return Compose.animation(comp,s); }';
  const nested = { ...Compose.newLayer('effect'), src };
  const options = { seconds: 120, base: '#000000', liveFps: 40 };
  const direct = draw([red], [0, 0, 0], null, options);
  assert.equal(direct.filter(v => v === 255).length, 480);
  assert.deepEqual(draw([nested], [0, 0, 0], null, options), direct, entry);

  // A script can emit more frames than the capture budget. Even when sampled,
  // its forty-second period should repeat three times, ending in red each time.
  const many = `function createAnimation(){
    var anim = Animation.animationWithFrameInterval(1 / 400);
    for (var i = 0; i < 16000; i++) {
      anim.addFrame({ colors: [{ r: i >= 14400 ? 1 : 0, g: 0, b: 0 }] });
    }
    return anim;
  }`;
  const sampled = draw([{ ...nested, src: many }], [0, 0, 0], null, options);
  assert.equal(sampled.length, 4800 * 4);
  for (let i = 0; i < 4800; i++) {
    assert.equal(sampled[i * 4], i % 1600 >= 1440 ? 255 : 0, entry + ' frame ' + i);
  }
}
const mobile = { state: 'changed', mobile: true, id: '12345678', name: 'Phone copy', settings: saved, liveSeconds: 9, fps: 12 };
const published = { state: 'changed', id: 'ABCDEF01', name: 'Studio', liveSeconds: 7 };
const studio = {
  publishing: { by: 'desktop' }, scenes: { list: scenes }, state: { fps: 12 }, fetchScenes: async () => {},
  sendShape: async () => {}, previewOf: () => ({}), profileFor: () => 'rgb',
  partsFor, sliceOf, deviceData, compositionOf: () => null, RUN_TIMEOUT_MS: 20000, setTimeout() {}, clearTimeout() {},
  publishNote(message, kind) { assert.notEqual(kind, 'bad', message); },
  Worker: class {
    postMessage(m) {
      requests.push(m);
      worker.postMessage = data => this.onmessage({ data });
      worker.onmessage({ data: m });
    }
    terminate() {}
  },
  fetch: async (path, { headers = {} } = {}) => {
    const target = headers['X-Scene'];
    if (path === 'api/remote/layout') { return response(layouts[target]); }
    if (path === 'api/remote/status') {
      if (!studio.changed) { return response([{ ...published, state: 'ok' }]); }
      if (target === 'a' || target === 'b') { return response([published, { ...mobile, playing: target === 'b' }]); }
      return response([{ ...published, edited: true }]);
    }
    if (path === 'my-effects/Studio.js' || path.startsWith('my-effects/Studio.js?')) { return response(script); }
    assert.equal(headers['X-Map-Mark'], 'map' + target);
    if (path === 'api/remote/claim') { return response({ ok: true }); }
    assert.equal(path, 'api/remote/copy/12345678');
    return response({ script: script + '\n// ' + target });
  },
  publishDesign: async (path, scene, layout, design, anim, preview, mark, by) => {
    assert.equal(by, 'desktop');
    assert.equal(layout, layouts[scene]);
    uploads.push([path, scene, design.id, anim.fps, anim.frameCount]);
  }
};
const api = runInNewContext(section('function drawScript(', 'async function publishCurrent(') + '({ publishAll, drawScript })', studio);
await api.publishAll(true); // An old map-edit trigger cannot force unrelated effects to redraw.
assert.equal(uploads.length, 0);
studio.changed = true;
await api.publishAll();
assert.deepEqual(uploads, [
  ['api/remote/copy', 'b', mobile.id, 15, 135],
  ['api/remote/publish', 'a', undefined, 12, 84],
  ['api/remote/publish', 'b', undefined, 15, 105],
  ['api/remote/copy', 'a', mobile.id, 12, 108],
  ['api/remote/publish', 'c', undefined, 20, 240], // Edited script gets its own 12-second duration.
  ['api/remote/publish', 'd', undefined, 12, 40]   // Other devices keep their original limits.
]);
assert.equal(requests[0].overrides, saved);
assert.ok(requests[0].script.endsWith('// b') && requests[3].script.endsWith('// a'));
const result = await api.drawScript(script, null, null, room);
assert.equal(result.anim.fps, 15);
assert.equal(result.anim.frameCount, 180);
const fast = await api.drawScript(script, null, null, fastRoom);
assert.equal(fast.anim.fps, 25);
assert.equal(fast.anim.frameCount, 300);

// An imported animation can always emit exactly 120 frames even at 20 fps.
// Resending a fixed frame is preferable to speeding up the saved animation.
let fixed;
worker.postMessage = data => { fixed = data; };
worker.onmessage({ data: {
  coords: layouts.a.coords, maxFrameRate: 12, movieCapacity: 10, liveFps: 20, liveSeconds: 10,
  script: `function createAnimation() {
    var a = Animation.animationWithFrameInterval(1 / defaultStrip.maxFrameRate);
    for (var i = 0; i < 120; i++) a.addFrame(Frame.frameWithLedCount(defaultStrip.ledCount));
    return a;
  }`
} });
assert.equal(fixed.type, 'done', fixed.message);
assert.equal(fixed.frameCount / fixed.fps, 10);
for (const liveFps of [9, 20, 25, 30, 40]) {
  worker.onmessage({ data: { coords: { length: 3 * 9000000 }, liveFps, script: 'throw Error("Capacity check skipped");' } });
  assert.match(fixed.message, /Too many lights/);
}

// The controller list may arrive before an old layout or a phone may change the
// rate while a script's settings are being drawn. Neither should drop an edit.
let layoutReads = 0, publishes = 0, edits = 0, nextLayout;
const workers = [], state = { sceneId: 'a', editSession: {}, current: { mine: true }, settings: saved, fps: 12 };
const session = runInNewContext([
  section('async function refreshRates(', 'function frameRatePicker('),
  section('function run(keepSettings', '// ---------- settings ----------'),
  'let cardRoom, rerunTimer, runTimer, worker, runId = 0;',
  '({ refreshRates, run, rerunSoon })'
].join('\n'), {
  publishing: {}, ui: { page: 'work' }, state, deviceData, designCache: new Map(), tree: {}, wizard: { mapChanged() {} },
  RUN_TIMEOUT_MS: 20000, setTimeout, clearTimeout, $: () => ({}), renderSettings() {}, setStatus() {},
  publishAll() { publishes++; }, publishSoon() { edits++; }, onRoom: () => false,
  sceneLayout() { layoutReads++; return nextLayout; },
  Worker: class {
    postMessage(m) { workers.push({ message: m, finish: () => this.onmessage({ data: { ...m, fps: m.liveFps, settings: saved, frameCount: 1, logs: [] } }) }); }
    terminate() {}
  }
});
const notice = fps => session.refreshRates([{ id: 'a', frameRates: { fps } }]);
await notice(20);
state.layout = layouts.a;
let resolve;
nextLayout = new Promise(done => { resolve = done; });
const refresh = notice(20);
await notice(20);
assert.equal(layoutReads, 1);
resolve({ ...layouts.a, playbackFps: 20, revision: 'new' });
await refresh;
workers.at(-1).finish();
assert.equal(state.layout.playbackFps, 20);
assert.equal(edits, 0);
session.rerunSoon();
nextLayout = { ...layouts.a, playbackFps: 15 };
await notice(15);
assert.equal(workers.at(-1).message.overrides, saved);
workers.at(-1).finish();
assert.equal(edits, 1);
session.run(true);
const previousWorker = workers.at(-1);
nextLayout = layouts.a;
await notice(12);
previousWorker.finish();
workers.at(-1).finish();
assert.equal(edits, 2);
assert.equal(publishes, 2);
assert.equal(state.anim.fps, 12);
console.log('Studio FPS, room membership, phone copies, duration, startup and pending slider edits passed.');
