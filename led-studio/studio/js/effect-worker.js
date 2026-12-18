// Runs one effect script against the lights' coordinates and returns every frame.
// Scripts are written against Color, Frame and Led (LED Studio's own files in runtime/, with the names scripts of
// this kind use). This file supplies the rest of what such a script expects: Animation and defaultStrip. Frames are stored as raw RGBW bytes (no gamma),
// which is what the on-screen preview wants; gamma is only for the real LEDs.
// The server sends this file with the script library already joined on in front of it, so that nothing has to be
// loaded from here (and its Content-Security-Policy can forbid loading anything at all). Served plain, as a file,
// it fetches the library itself.
if (typeof Compose === 'undefined') { importScripts('../runtime/Color.js', '../runtime/Frame.js', '../runtime/Led.js', '../runtime/Projection.js', '../runtime/Compose.js', '../runtime/LEDPaint.js', '../runtime/FlatEffects.js', '../runtime/Presets.js'); }

// An effect script only needs to do sums and hand back frames. So before any script runs, everything that
// reaches outside this worker is taken away: the network, loading more code, other workers, storage. A script
// that came from someone else then cannot call this server, the lights or the internet; the most it can do is
// draw something ugly. The server also sends this file with a Content-Security-Policy that forbids connections,
// so the browser refuses them even if something here were missed.
(function lockDown() {
  var gone = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'RTCDataChannel',
    'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel', 'MessageChannel', 'indexedDB', 'caches', 'CacheStorage',
    'navigator', 'Request', 'Response', 'FileReaderSync', 'createImageBitmap'];
  var owners = [], o = self;
  while (o && o !== Object.prototype) { owners.push(o); o = Object.getPrototypeOf(o); }
  gone.forEach(function (name) {
    owners.forEach(function (owner) { try { delete owner[name]; } catch (e) { /* tried below as well */ } });
    try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false, enumerable: false }); } catch (e) { /* already gone */ }
  });
})();

var MAX_FRAMES = 20000;
var WRAPPER_LINES = 2; // lines new Function() adds before the script body

function byteOf(v) {
  v = v * 255;
  return v > 255 ? 255 : v > 0 ? v | 0 : 0; // NaN falls through to 0
}

function run(cfg) {
  var started = Date.now();
  var coords = cfg.coords;
  var n = coords.length / 3;
  var profile = cfg.profile || 'rgb';
  // A live show never occupies a controller's movie storage. Keep the upload
  // within the server's RGBW byte budget, including previews of an entire yard.
  var liveFps = [9, 12, 15, 20, 25, 30, 40].includes(cfg.liveFps) ? cfg.liveFps : 0;
  var capacity = liveFps ? Math.min(MAX_FRAMES, Math.floor(64 * 1024 * 1024 / (4 * n))) : cfg.movieCapacity;
  if (liveFps && capacity < 2) { throw new Error('Too many lights for a live effect.'); }
  var chunks = [];
  var logs = [];

  function Anim(dt) {
    this.frameInterval = typeof dt === 'number' && dt > 0 ? dt : 1 / 30;
    this.fps = 1 / this.frameInterval;
    this.loopingStyle = 0;
    this.presetID = -1;
  }
  Anim.prototype.addFrame = function (frame) {
    if (liveFps && chunks.length >= capacity) { throw new Error('This effect is too large to stream.'); }
    if (chunks.length >= MAX_FRAMES) { throw new Error('More than ' + MAX_FRAMES + ' frames added - stopping.'); }
    var colors = frame.colors, bytes = new Uint8Array(n * 4);
    var count = Math.min(colors.length, n);
    for (var i = 0, o = 0; i < count; i++, o += 4) {
      var c = colors[i];
      if (!c) { continue; }
      bytes[o] = byteOf(c.r); bytes[o + 1] = byteOf(c.g); bytes[o + 2] = byteOf(c.b); bytes[o + 3] = byteOf(c.white);
    }
    chunks.push(bytes);
  };
  Anim.prototype.addFrames = function (frames) {
    for (var i = 0; i < frames.length; i++) { this.addFrame(frames[i]); }
  };
  var lastAnim = null;
  self.Animation = { animationWithFrameInterval: function (dt) { return (lastAnim = new Anim(dt)); } };

  var strip = {
    ledCount: n,
    maxFrameRate: liveFps || cfg.maxFrameRate,
    movieCapacity: capacity,
    liveFps: liveFps,
    liveSeconds: liveFps && Number.isFinite(cfg.liveSeconds) && cfg.liveSeconds > 0 ? cfg.liveSeconds : 0,
    ledProfileName: profile,
    memberKeys: cfg.memberKeys, devices: cfg.devices,
    parts: cfg.parts || null,       // a whole-scene effect: which lights belong to which set (see Compose.animation)
    ledAtIndex: function (i) {
      var led = new Led(i);
      led.x = coords[3 * i]; led.y = coords[3 * i + 1]; led.z = coords[3 * i + 2];
      return led;
    },
    log: function () {
      if (logs.length < 200) { logs.push(Array.prototype.map.call(arguments, String).join(' ')); }
    }
  };
  self.defaultStrip = strip;
  self.Strip = strip;

  var effect = new Function(cfg.script +
    '\n;return { settings: typeof settings !== "undefined" ? settings : [], createAnimation: createAnimation };')();
  if (typeof effect.createAnimation !== 'function') { throw new Error('The script must define createAnimation(settings).'); }

  // The app hands a script only the settings for the current LED type (a script may declare one palette per type).
  var declared = Array.isArray(effect.settings) ? effect.settings : [];
  var used = declared.filter(function (s) { return !s || !s.space || String(s.space).toLowerCase() === profile; });
  // What the effect itself has for each setting is noted with the setting as it is handed back ("was"). A kept
  // setting that is still what the effect had when it was kept was never chosen by anyone: it follows the effect,
  // so that a change made to the effect in the Effect Wizard shows. One that was chosen stays as it was chosen.
  var asMade = function (s) { return JSON.stringify([s.defaultValue, s.options === undefined ? null : s.options]); };
  var made = used.map(function (s) { return s ? asMade(s) : null; });
  var ov = cfg.overrides;
  if (ov) {
    used.forEach(function (s, i) {
      var o = ov[i];
      if (!o || !s || o.paramName !== s.paramName || o.type !== s.type) { return; }
      if (typeof o.was === 'string') {
        if (asMade(o) === o.was) { return; }
      } else if (cfg.edited === true) {
        // Kept before that note was made, and the effect has been changed since: nothing says which were chosen,
        // so the effect as it is now is shown. (Speed and Brightness of an effect made of layers are not the
        // effect's to change, so those two are known to have been chosen.)
        var whole = i < 2 && s.type === 'slider' && s.minValue === 1 && s.maxValue === 10 && !s.group &&
          ((s.paramName === 'speed' && s.defaultValue === 5) || (s.paramName === 'brightness' && s.defaultValue === 10));
        if (!whole) { return; }
      }
      s.defaultValue = o.defaultValue;
      if (Array.isArray(o.options) && Array.isArray(s.options) && o.options.length === s.options.length) { s.options = o.options; }
    });
  }
  var settingsOut = JSON.parse(JSON.stringify(used));
  settingsOut.forEach(function (s, i) { if (s) { s.was = made[i]; } });

  var result = effect.createAnimation(used);
  var anim = (result && typeof result.fps === 'number') ? result : lastAnim;
  if (!chunks.length) { throw new Error('The effect produced no frames (animation.addFrame was never called).'); }
  // Imported scripts may always return the same number of frames. The saved
  // duration, not their choice of frame interval, governs a rate-only redraw.
  var fps = anim ? anim.fps : 30;
  if (liveFps && Number.isFinite(cfg.liveSeconds) && cfg.liveSeconds > 0) {
    fps = chunks.length / cfg.liveSeconds;
    if (fps < 1 || fps > 60) { throw new Error('This effect cannot keep its saved loop length.'); }
  }

  var data = new Uint8Array(chunks.length * n * 4);
  for (var k = 0; k < chunks.length; k++) { data.set(chunks[k], k * n * 4); }
  self.postMessage({
    type: 'done', fps: fps, frameCount: chunks.length, ledCount: n, data: data.buffer,
    settings: settingsOut, logs: logs, ms: Date.now() - started
  }, [data.buffer]);
}

self.onmessage = function (e) {
  try {
    run(e.data);
  } catch (err) {
    var line = null;
    var m = /<anonymous>:(\d+):\d+/.exec(String(err && err.stack));
    if (m) { line = Math.max(1, parseInt(m[1], 10) - WRAPPER_LINES); }
    self.postMessage({ type: 'error', message: String(err && err.message ? err.message : err), line: line });
  }
};
