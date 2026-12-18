// Exercise the phone's worker requests, saved choices and redraw queue without a device.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { worker } from './effect-test-worker.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b).replace("const { publishDesign } = await import('./publish.js');", '')
    .replace("const { publishDesign } = await saveStep(() => import('./publish.js'));", '');
}

const requests = [], published = [], claimed = [];
const settings = [{ paramName: 'speed', type: 'slider', defaultValue: 4, was: '[5,null]' }];
const device = { offset: 0, leds: 1, profile: 'RGBW' };
const map = { coords: [0, 1, 0], devices: [device], ledCount: 1, memberKeys: ['lamp'] };
const layouts = { main: { ...map, revision: 'new', playbackFps: 20 },
  other: { ...map, revision: 'second', playbackFps: 15 },
  hue: { ...map, revision: 'hue' } };
const design = { name: 'Stripe', id: 'ABCDEF01', fps: 12, settings, script: '// synthetic' };
const scenes = Object.keys(layouts).map(id => ({ id, group: 1, devices: 1 }));
const ed = { design, settings, scene: 'main', player: { p: {} }, anim: { fps: 12 },
  layout: { ...map, revision: 'old', playbackFps: 12 } };
const redo = { pending: new Set(['other']), by: 'phone' };
const entry = { editable: true, old: true };
const effects = [{ ...entry, id: 'room', room: true }, { ...entry, id: 'second' },
  { ...entry, id: 'playing', generation: 'old-generation' }, { ...entry, id: 'failed', skip: true }];
const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const messages = [];
const phone = {
  ed, redo, state: { scene: 'main', scenes }, setTimeout, clearTimeout, performance,
  mapping: () => false, refresh() {}, show() {}, shapeLib: {}, buildPreview: () => ({}),
  savingDesign() {}, closeEditor() {}, edStatus: text => messages.push(text),
  Worker: class {
    postMessage(m) {
      requests.push(m);
      this.onmessage({ data: { fps: m.maxFrameRate, frameCount: 10, ledCount: 1, data: new ArrayBuffer(40) } });
    }
    terminate() {}
  },
  fetch: async (path, options) => {
    const scene = options.headers['X-Scene'];
    if (path.startsWith('layout.json')) { return reply(layouts[scene]); }
    if (path.startsWith('api/design/')) {
      if (scene === 'hue') { return reply({}, 404); }
      return reply({ ...design, liveSeconds: 8 });
    }
    assert.equal(path, 'api/redraw');
    assert.equal(scene, 'other');
    if (!options.method) { return reply({ map: 'second', effects, current: 'playing' }); }
    claimed.push(JSON.parse(options.body));
    return reply({ ok: true });
  },
  publishDesign: async (_, scene, layout, meta, anim) => {
    if (layout.revision !== layouts[scene].revision) { throw Object.assign(new Error('stale'), { status: 409 }); }
    assert.deepEqual(JSON.parse(JSON.stringify(meta.settings)), settings);
    published.push([scene, anim.fps]);
  }
};
const page = runInNewContext([
  section('async function saveStep(', 'async function openEditor('),
  section('const profileFor =', 'function newId()'),
  section('async function saveDesign(', '// ---- designs made'),
  section('const toRedo =', 'const mapping ='),
  section('function drawAgain(', '// (a map kept on this phone'),
  '({ redrawOld, saveDesign })'
].join('\n'), Object.assign(phone, { AbortController }));

await page.redrawOld();
assert.deepEqual(claimed.map(m => m.id), ['playing', 'second']);
assert.equal(claimed[0].generation, 'old-generation');
assert.deepEqual(published, [['other', 15], ['other', 15]]);
assert.ok(requests.every(m => m.liveFps === 15 && m.liveSeconds === 8 && m.overrides === settings));

// Studio changed only the frame rate while the phone editor was open. Keep these
// settings but redraw for each destination independently, including the Hue fallback.
requests.length = published.length = 0;
await page.saveDesign(false);
assert.deepEqual(published, [['main', 20], ['other', 15], ['hue', 12]]);
assert.deepEqual(requests.map(m => m.liveFps), [20, 15, undefined]);
assert.ok(requests.every(m => m.liveSeconds === undefined));
assert.equal(ed.layout.revision, 'new');
assert.equal(ed.anim.fps, 20);

// A different controller or map must never inherit the old editor session.
for (const change of [{ memberKeys: ['new-lamp'] }, { coords: [1, 1, 0] }]) {
  requests.length = published.length = 0;
  layouts.main = { ...map, ...change, revision: 'changed', playbackFps: 15 };
  await page.saveDesign(false);
  assert.equal(requests.length, 0);
  assert.equal(published.length, 0);
  assert.match(messages.at(-1), /stale/);
}
// Run the real worker through the editor. A four-second recording was made
// from a twelve-second script. Saving a color change must preserve that loop,
// even after a 409 retry and when redrawing for a second device.
const { render } = worker('effect-worker.js');
const script = 'var composition = {"seconds":12,"layers":[{"type":"solid"}]};\n' +
  'var settings=Compose.settings(composition);function createAnimation(s){return Compose.animation(composition,s);}';
const editor = {run:0}, saved = [];
layouts.main = {...map,revision:'before',playbackFps:20};
const adjust = runInNewContext([
  section('async function saveStep(', 'function closeEditor('),
  section('function generate(', 'function regenerateSoon('),
  section('const profileFor =', 'function newId()'),
  section('async function saveDesign(', '// ---- designs made'),
  section('function drawAgain(', 'async function redrawOld('),
  '({openEditor,generate,saveDesign})'
].join('\n'), {
  ...phone, ed:editor, players:new Set(), $:()=>({}), document:{body:{style:{}}},
  drawControls(){}, edSig:()=>'same', window:{reportProblem:assert.fail},
  state:{scene:'main',scenes:scenes.slice(0,2)},
  Worker:class { postMessage(m){this.onmessage({data:render(m)});} terminate(){} },
  fetch: async (path,opts) => path.startsWith('api/design/') ?
    reply({...design,settings:null,script,liveSeconds:4}) : phone.fetch(path,opts),
  publishDesign: async (_,id,layout,meta,animation) => {
    if (layout.revision !== layouts[id].revision) { throw Object.assign(new Error('stale'),{status:409}); }
    saved.push([id,animation.frames,animation.fps]);
  }
});
await adjust.openEditor(design);
assert.equal(editor.anim.frames,80);
await adjust.saveDesign(false);
assert.deepEqual(saved,[['main',80,20],['other',60,15]]);
editor.settings.find(s=>s.type==='color-well').options[0][0]='0x00FF00';
adjust.generate(editor.settings);
assert.equal(editor.anim.frames,80);
layouts.main = {...map,revision:'after',playbackFps:12};
await adjust.saveDesign(false);
assert.deepEqual(saved.slice(-2),[['main',48,12],['other',60,15]]);
editor.settings[0].defaultValue=10;
adjust.generate(editor.settings);
assert.equal(editor.anim.frames,36); // An explicit speed change uses the authored duration.
editor.settings[0].defaultValue=5;
adjust.generate(editor.settings);
assert.equal(editor.anim.frames,48);
// A second rate change keeps the same four-second loop across mixed-rate lights.
layouts.main = {...map,revision:'fast',playbackFps:25};
await adjust.saveDesign(false);
assert.deepEqual(saved.slice(-2),[['main',100,25],['other',60,15]]);
editor.settings[0].defaultValue=10;
adjust.generate(editor.settings);
assert.equal(editor.anim.frames,75);
console.log('Phone redraw priority, timing, saved settings, mixed sync and stale editor checks passed.');
