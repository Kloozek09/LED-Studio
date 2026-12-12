// Run with node tools/mapper/recording.mjs. A phone can omit a recorder or video event without firing
// an error. Exercise those waits with a pretend clock, no camera, no files of film and no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Resolve the same alias that the server supplies, and expose the pass to this test only.
const reader = new URL('../../studio/js/mapper.js', import.meta.url);
const page = readFileSync(new URL('../../mapview.js', import.meta.url), 'utf8')
  .replace("'./mapper.js'", JSON.stringify(reader.href)) + '\nexport { realFilm };\n//# sourceURL=mapview.js';
const { realFilm, recordClip, clipFrames } = await import('data:text/javascript;base64,' + Buffer.from(page).toString('base64'));
if (!globalThis.navigator) { globalThis.navigator = {}; }
let now = 0, flashes = 0, recordings = 0, stops = 0, missing, videos = [], current;
const timers = new Set(), urls = new Set();
globalThis.performance = { now: () => now };
globalThis.setTimeout = (fn, delay) => {
  const id = setImmediate(() => { timers.delete(id); now += delay; fn(); });
  timers.add(id);
  return id;
};
globalThis.setInterval = (fn, delay) => {
  const id = {};
  const tick = () => {
    if (!timers.has(id)) { return; }
    now += delay;
    fn();
    if (timers.has(id)) { setImmediate(tick); }
  };
  timers.add(id);
  setImmediate(tick);
  return id;
};
globalThis.clearTimeout = (id) => { clearImmediate(id); timers.delete(id); };
globalThis.clearInterval = (id) => { timers.delete(id); };
URL.createObjectURL = (clip) => { urls.add(clip); return clip; };
URL.revokeObjectURL = (clip) => { assert(urls.delete(clip)); };
globalThis.fetch = async (path) => {
  assert.equal(path, 'api/map/flash');
  flashes++;
  return { ok: true, json: async () => ({ seconds: 2 }) };
};

globalThis.MediaRecorder = class extends EventTarget {
  static isTypeSupported() { return true; }
  constructor(stream, options) {
    super();
    recordings++;
    assert.equal(options.videoBitsPerSecond, 20e6);
  }
  start() {
    this.state = 'recording';
    if (missing !== 'start') { this.dispatchEvent(new Event('start')); }
  }
  stop() {
    stops++;
    this.state = 'inactive';
    this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob([new Uint8Array(3000)]) }));
    if (missing !== 'stop') { this.dispatchEvent(new Event('stop')); }
  }
};
class Video extends EventTarget {
  videoWidth = 16;
  videoHeight = 12;
  paused = true;
  index = 0;
  mode = videos.shift();
  set src(clip) {
    assert(urls.has(clip));
    if (this.mode !== 'load') { this.dispatchEvent(new Event('loadedmetadata')); } // no loadeddata
  }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  requestVideoFrameCallback(fn) {
    return setImmediate(() => {
      if (this.mode === 'error') { this.dispatchEvent(new Event('error')); }
      else if (this.mode === 'frozen' && this.index >= 20) { fn(now, { mediaTime: 0.95 }); }
      else if (this.index < 46) { fn(now, { mediaTime: this.index++ / 20 }); }
      else { this.dispatchEvent(new Event('ended')); }
    });
  }
  cancelVideoFrameCallback(id) { clearImmediate(id); }
  setAttribute() {}
  removeAttribute() {}
  load() {}
  remove() { this.removed = true; }
}
globalThis.HTMLVideoElement = Video;
const canvas = { getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8Array(16 * 12 * 4) }) }) };
globalThis.document = { createElement: (tag) => tag === 'video' ? new Video() : canvas };
const holder = { append(video) { current = video; } };
const options = { holder, every: 1 / 20, seconds: 2, colors: true };
const m = { alive: true, capture: new AbortController(), video: { paused: false }, about: {}, bar: { style: {} }, over: true,
  replay: holder, reading: {}, plan: { seconds: 2, filmed: 2, steps: [], color: true } };
function clean() {
  assert.equal(timers.size, 0);
  assert.equal(urls.size, 0);
  assert.equal(recordings, stops);
  if (current) { assert(current.removed); }
}
for (missing of ['start', 'stop']) {
  await assert.rejects(recordClip({}, async () => {}), (err) => err.recorder && /Recording did not/.test(err.message));
  clean();
}
missing = null;
const refused = new Error('Lights busy');
await assert.rejects(recordClip({}, async () => { throw refused; }), (err) => err === refused);
clean();
for (const mode of ['load', 'frozen', 'error']) {
  videos = [mode];
  await assert.rejects(clipFrames({}, options), mode === 'error' ? /played back/ : { stalled: true });
  clean();
}
const cancel = new AbortController();
videos = ['load'];
const pending = clipFrames({}, { ...options, signal: cancel.signal });
cancel.abort();
await assert.rejects(pending, /closed/);
clean();
for (const attempts of [['ok'], ['load', 'ok'], ['frozen', 'ok'], ['load', 'load'], ['ok']]) {
  const before = recordings;
  flashes = 0;
  videos = attempts.slice();
  if (attempts.at(-1) === 'load') {
    await assert.rejects(realFilm(m), { recorder: true });
  } else {
    const shot = await realFilm(m);
    assert.match(shot.how, /^recorded/);
    assert.equal(shot.how.includes('playback retried'), attempts.length === 2);
    assert.deepEqual([shot.width, shot.height, shot.frames.length], [16, 12, 46]);
  }
  assert.equal(recordings, before + 1);
  assert.equal(flashes, 1);
  assert.equal(videos.length, 0);
  clean();
}
console.log('Recording, playback, stalls, same-film retry and cleanup passed.');
