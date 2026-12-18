// The Effect Wizard: making an effect without writing a script.
//
// An effect is built from layers, like tracks in a video editor. Each layer is one kind of color or movement
// (stripes, sparkle, comets, snow, or one of your saved effects), with its own colors and settings. The timeline
// along the bottom says when in the loop each layer shows; the panel on the right changes the one that is
// selected. The drawing itself is done by runtime/Compose.js, which the saved effect also uses, so what is seen
// here is what plays on the lights and on the mobile view.
//
// A saved wizard effect is an ordinary entry in My effects: a few lines of script holding the layers.
//
// An effect can also be made for the whole scene: every set of lights, standing where the Scene Builder has them
// (comp.room). It is drawn over all of them at once, so a sweep crosses the room from one set to the next. Each
// layer can then go on everything or only on chosen sets (L.only), and can be one picture across the room or its
// own copy on each set (L.per), with each set starting a little after the one before (L.gap).

import { TreeViewer } from './viewer.js';
import { loadRoom, partsFor, sliceOf, deviceData, showRoom } from './room.js';
import { okToLoad } from './builder.js';
import { ask, tell } from './dialogs.js';
import { thumbFit } from './shape.js';
import { createSolids } from './solid.js';
import { drawLEDs, cleanGuide, guidePlayer } from './drawing.js';
import { projectionControl } from './projection.js';
import { fitControl, cleanFits } from './flat-fit.js';

const Compose = window.Compose;
const { LEDPaint, Projection } = window;

// Use the same validation for shared files, saved effects and restored drafts. An empty
// selection is meaningful: it must never turn into an unrestricted layer on import.
function targeting(L, out) {
  cleanFits(L, out);
  const plane = Projection.clean(L.plane);
  if (plane && Projection.supported(L.type)) { out.plane = plane; } else { delete out.plane; }
  if (Array.isArray(L.only) && L.only.length) {
    out.only = L.only.filter(id => typeof id === 'string' && id && id.length <= 128).slice(0, 128);
    if (!out.only.length) { out.leds = []; return; }
  } else { delete out.only; }
  if (L.leds !== undefined || L.type === 'paint2d') { out.leds = LEDPaint.clean(L.leds, L.type === 'paint2d'); }
  const guide = cleanGuide(L.guide);
  if (out.leds && guide) { out.guide = guide; } else { delete out.guide; }
}
const DRAFT = 'led-wizard-draft';
const SWATCHES = ['#ff0014', '#ff7a00', '#ffc21a', '#fff4ec', '#ffffff', '#00c040', '#00d0c8', '#0a5cff', '#7a2cff', '#ff2aa0', '#000000'];
// White is chosen by its color temperature, on a scale in kelvin (the "W" beside the swatches): see kelvin in
// runtime/Compose.js, which also says what lights with a white LED of their own do with it.
const MIN_LENGTH = 0.02;
const HEX = /^#[0-9a-f]{6}$/i;
const tooLarge = script => new TextEncoder().encode(script).length > 280 * 1024;
const SIZE_NOTE = 'Effect too large. Use fewer layers or separate strokes.';
const ICON = {
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l3 6.2 6.8 1-4.9 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-4.9-4.8 6.8-1z"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M10 5.7a9.4 9.4 0 0 1 2-.2c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.6M6.4 7.5A16.5 16.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 3.4-.7"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 5.5v-1a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h1"/></svg>',
  bin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>'
};

function layer(type, colors, p, more) {
  const l = Compose.newLayer(type);
  Object.assign(l.colors, colors || {});
  Object.assign(l.p, p || {});
  return Object.assign(l, more || {});
}

// Places to start from. Each is a finished effect that can be taken apart and changed.
const STARTERS = [
  { name: 'Blank', about: 'Nothing yet. Add your own layers.', comp: { shape: 'cone', seconds: 12, base: '#000000', layers: [] } },
  { name: 'Candy stripes', about: 'Red and white stripes with a sparkle.', comp: { shape: 'cone', seconds: 12, base: '#000000', layers: [
    layer('stripes', { a: '#ff0014', b: '#fff4ec' }, { count: 4, twist: 1, soft: 3, speed: 4 }),
    layer('sparkle', { a: '#ffffff', b: '#ffe9b0' }, { amount: 3, speed: 5, sharp: 6 })] } },
  { name: 'Night sky', about: 'Deep blue, twinkling stars and a comet.', comp: { shape: 'cone', seconds: 16, base: '#020a2e', layers: [
    layer('gradient', { a: '#020a2e', b: '#0b2a7a' }, { way: 0, repeat: 1, speed: 0 }),
    layer('sparkle', { a: '#ffffff', b: '#ffe9b0' }, { amount: 5, speed: 4, sharp: 7 }),
    layer('comets', { a: '#ffffff', b: '#7ab8ff' }, { count: 2, path: 0, turns: 2, tail: 6, speed: 4 })] } },
  { name: 'Fireside', about: 'Flames with embers drifting up.', comp: { shape: 'cone', seconds: 10, base: '#1a0500', layers: [
    layer('fire', {}, { height: 7, speed: 5 }),
    layer('snow', { a: '#ffb347' }, { amount: 3, speed: 3, tail: 2, dir: 1 }, { opacity: 0.8 })] } },
  { name: 'Rainbow swirl', about: 'Every color, with a bar of light passing through.', comp: { shape: 'cone', seconds: 12, base: '#000000', layers: [
    layer('rainbow', {}, { spread: 1, tilt: 1.5, speed: 4, rich: 10 }),
    layer('sweep', { a: '#ffffff' }, { way: 0, width: 3, speed: 4 }, { opacity: 0.7 })] } },
  { name: 'Icy window', about: 'Made for a window frame: ice blue with runners.', comp: { shape: 'window', seconds: 14, base: '#00081c', layers: [
    layer('gradient', { a: '#0a3cff', b: '#7af0ff' }, { way: 0, repeat: 1, speed: 3 }),
    layer('chase', { a: '#ffffff', b: '#000000' }, { count: 6, fill: 3, speed: 4, clear: true }),
    layer('sparkle', { a: '#ffffff', b: '#bfe9ff' }, { amount: 3, speed: 6, sharp: 8 })] } },
  { name: 'Northern lights', about: 'Slow green and violet curtains.', comp: { shape: 'cone', seconds: 20, base: '#000510', layers: [
    layer('bands', { a: '#00ff9a', b: '#001a2e' }, { count: 2, way: 1, soft: 10, speed: 2 }),
    layer('gradient', { a: '#7a2cff', b: '#00d0c8' }, { way: 0, repeat: 1, speed: 2 }, { opacity: 0.35 }),
    layer('sparkle', { a: '#ffffff', b: '#aaffe0' }, { amount: 2, speed: 3, sharp: 8 }, { opacity: 0.7 })] } },
  { name: 'Three acts', about: 'Shows the timeline: three scenes, one after another.', comp: { shape: 'cone', seconds: 24, base: '#000000', layers: [
    layer('stripes', { a: '#ff0014', b: '#00a030' }, { count: 3, twist: 1, soft: 4, speed: 4 }, { start: 0, end: 0.36, fade: 0.05 }),
    layer('gradient', { a: '#041040', b: '#0a3cff' }, { way: 0, repeat: 1, speed: 0 }, { start: 0.31, end: 0.69, fade: 0.05 }),
    layer('snow', { a: '#ffffff' }, { amount: 7, speed: 4, tail: 3, dir: 0 }, { start: 0.31, end: 0.69, fade: 0.05 }),
    layer('rainbow', {}, { spread: 1, tilt: 1, speed: 5, rich: 10 }, { start: 0.64, end: 1, fade: 0.05 }),
    layer('sparkle', { a: '#ffffff', b: '#ffe9b0' }, { amount: 3, speed: 5, sharp: 7 })] } }
];

// The script a composition is saved as.
export function scriptOf(comp) {
  const name = String(comp.name || 'Effect').replace(/[^A-Za-z0-9 _\-()']/g, '');
  return `// ${name}\n// Made with the Effect Wizard in LED Studio. Open it there to change it.\n`
    + `var composition = ${JSON.stringify(comp)};\n`
    + 'var settings = Compose.settings(composition);\n'
    + 'var createAnimation = function (settings) { return Compose.animation(composition, settings); };\n';
}

// The composition inside a saved script, or null if the script was not made here.
export function compositionOf(script) {
  if (!script || !script.includes('Compose.animation(')) { return null; }
  const m = /^var composition = (\{[^\n]*\});\s*$/m.exec(script);
  if (!m) { return null; }
  try {
    const comp = JSON.parse(m[1]);
    return comp && Array.isArray(comp.layers) ? comp : null;
  } catch (err) { return null; }
}

export function createWizard(host) {
  const { $, el } = host;
  const wz = {
    comp: null, sel: -1, entry: null, clean: '', cats: [], show: 'mine', session: 0, saving: null,
    anim: null, shownAnim: null, shownFrame: -1, t: 0, playing: true,
    viewer: null, rgb: null, viewKey: '', needCam: false, rotate: null,      // rotate: the Auto-rotate box once it has been clicked

    worker: null, runId: 0, timer: 0,
    room: null, live: null,                 // the whole scene, and the current scene's own part of what was drawn
    history: [], at: -1, histTimer: 0, timing: null,
    cards: [], startJob: 0, thumbClock: 0, bound: false
  };
  const json = () => JSON.stringify(wz.comp);
  const dirty = () => !!wz.comp && json() !== wz.clean;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const icon = (svg, title, onClick) => {
    const b = el('button', { type: 'button', className: 'wz-ico', title });
    b.innerHTML = svg;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  };
  const layerName = (L) => (L.type === 'effect' ? (L.name || 'One of my effects') : (Compose.type(L.type) || { name: L.type }).name);
  const seconds = (v) => +(v * wz.comp.seconds).toFixed(1);

  // ---------- keeping unsaved work ----------

  function saveDraft() {
    try {
      if (dirty()) { localStorage.setItem(DRAFT, JSON.stringify({ comp: wz.comp, entry: wz.entry ? wz.entry.name : '', cats: wz.cats })); }
      else { localStorage.removeItem(DRAFT); }
    } catch (err) { /* no room or private browsing: the work is still on screen */ }
  }
  function readDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      return d && d.comp && Array.isArray(d.comp.layers) ? d : null;
    } catch (err) { return null; }
  }

  // ---------- drawing ----------

  // The line beside the name. A message (saved, or something wrong) stays for a few seconds before the usual
  // summary of the effect comes back.
  function setStatus(text, kind) {
    const s = $('#wz-status');
    s.textContent = text;
    s.className = kind || '';
    clearTimeout(wz.noteTimer);
    wz.held = !!kind;
    if (kind === 'good') { wz.noteTimer = setTimeout(() => { wz.held = false; summary(); }, 5000); }
  }
  // The line beside the name is for messages only (a fault, "Saved"); once the effect draws again it is cleared.
  function summary() {
    if (!wz.comp || !wz.anim || wz.held) { return; }
    const s = $('#wz-status');
    s.textContent = '';
    s.className = '';
  }

  function renderSoon() {
    clearTimeout(wz.timer);
    wz.timer = setTimeout(render, 110);
  }

  function discardPreview(stopLights = true) {
    if (stopLights && host.treeOn()) { host.treeStop(); }
    clearTimeout(wz.timer);
    wz.runId++;
    wz.worker?.terminate();
    wz.worker = wz.anim = wz.live = null;
  }

  function render() {
    clearTimeout(wz.timer);
    if (!wz.comp) { return; }
    if (wz.worker) { wz.worker.terminate(); }
    if (wz.comp.room && !wz.room) {
      // The whole scene is fetched first: every scene's lights, and where the Scene Builder has them.
      const waiting = ++wz.runId;
      loadRoom().then((got) => {
        if (waiting !== wz.runId || !wz.comp) { return; }
        if (!got.count) { setStatus('No lights are set up yet, so there is no scene to draw on.', 'error'); return; }
        wz.room = got;
        drawTimeline(); drawInspector();
        render();
      }).catch(() => { if (waiting === wz.runId) { setStatus('Your scene could not be loaded. Try again in a moment.', 'error'); } });
      return;
    }
    const room = wz.comp.room ? wz.room : null;
    const id = ++wz.runId, model = !room && wz.show === 'shape' ? Compose.model(wz.comp.shape) : null;
    const layout = host.layout(), mapMark = layout.revision;
    const key = room ? 'room:' + room.key : model ? 'shape:' + wz.comp.shape : 'mine:' + mapMark + ':' + Compose.shape(wz.comp.shape).lay;
    const coords = room ? room.coords : model ? Float64Array.from(model.coords) : host.coords();
    const w = wz.worker = new Worker('js/effect-worker.js');
    const giveUp = setTimeout(() => { if (id === wz.runId) { w.terminate(); setStatus('This is taking too long to draw. Try a shorter loop or fewer layers.', 'error'); } }, 20000);
    w.onmessage = (e) => {
      clearTimeout(giveUp);
      if (id !== wz.runId) { return; }
      const m = e.data;
      if (m.type === 'error') { setStatus(m.message, 'error'); if (window.reportProblem) { window.reportProblem('effect', m.message, 'Effect Wizard: ' + wz.comp.layers.map((l) => l.type).join(', ')); } return; }
      const a = { fps: m.fps, frameCount: m.frameCount, ledCount: m.ledCount, data: new Uint8Array(m.data), real: !model && !room, mapMark };
      if (key !== wz.viewKey) {
        const keepCamera = room && wz.viewKey.startsWith('room:');
        wz.viewKey = key;
        const round = !room && Compose.shape(wz.comp.shape).lay === 'cone' && (!!model || !host.flat()), main = host.viewOpts();      // flat lights are never shown as something round
        if (room) {
          Object.assign(wz.viewer.opts, { zScale: 1, yScale: 1, size: 0.3, halo: 0.5, closest: 0.25, exposure: 1, hideFar: false, autoRotate: wz.rotate === null ? false : wz.rotate, showOff: true, showWire: false });
          if (!wz.solids && room.parts.some(p => p.solid)) { wz.solids = createSolids(wz.viewer.gl); }
          showRoom(wz.viewer, room, wz.solids, () => wz.rgb);
        } else {
          Object.assign(wz.viewer.opts, { zScale: model ? 1 : main.zScale || 1, yScale: model ? 2.6 : main.yScale, size: main.size * (model ? 2.2 : 1), halo: 0.5, closest: 0, exposure: main.exposure, hideFar: round, autoRotate: wz.rotate === null ? round : wz.rotate, showOff: true, showWire: !!model && !round });
          wz.viewer.solids = null;
          wz.viewer.setLayout(coords, model ? model.strings : layout.strings);
        }
        wz.rgb = new Uint8Array(a.ledCount * 3);
        if (!keepCamera) { wz.needCam = true; }
        $('#wz-rotate').checked = wz.viewer.opts.autoRotate;
      }
      wz.anim = a;
      // "Preview on lights" shows the scene LED Studio is on: for a whole-scene effect, that scene's own part.
      wz.live = room ? sliceOf(room, a, room.current) : null;
      if (wz.live) { wz.live.real = true; }
      if ($('#wz-status').className === 'error') { wz.held = false; }       // it draws again, so the fault is gone
      summary();
      if (a.real || wz.live) {
        host.treeFollow();
      }
    };
    w.onerror = (e) => { clearTimeout(giveUp); if (id === wz.runId) { setStatus(e.message || 'The effect could not be drawn.', 'error'); } };
    const liveFps = (room || layout).playbackFps;
    w.postMessage({ script: scriptOf(wz.comp), coords, maxFrameRate: liveFps || host.fps(), movieCapacity: room ? room.capacity : host.capacity(), liveFps,
      profile: room ? room.profile : host.profile(), overrides: null, parts: room ? partsFor(room) : null, ...deviceData(room || model || layout) });
  }

  function showFrame(f) {
    const a = wz.anim, n = a.ledCount, d = a.data, rgb = wz.rgb;
    if (!rgb || rgb.length !== n * 3) { return; }
    for (let i = 0, o = f * n * 4, p = 0; i < n; i++, o += 4, p += 3) {
      const w = d[o + 3];
      rgb[p] = Math.min(255, d[o] + w); rgb[p + 1] = Math.min(255, d[o + 1] + (w * 178 >> 8)); rgb[p + 2] = Math.min(255, d[o + 2] + (w * 111 >> 8));       // (the white LED is a warm white)
    }
    wz.viewer.setColors(rgb);
    wz.shownFrame = f; wz.shownAnim = a;
  }

  // Called for every screen refresh while the wizard is showing.
  function tick(dt) {
    if (!wz.comp) { paintCards(); return; }
    const a = wz.anim;
    if (a) {
      const dur = a.frameCount / a.fps;
      if (wz.playing) { wz.t += dt; }
      if (wz.t >= dur) { wz.t %= dur; }
      const f = Math.min(a.frameCount - 1, Math.floor(wz.t * a.fps + 1e-6));
      if (f !== wz.shownFrame || a !== wz.shownAnim) { showFrame(f); }
      const head = $('#wz-playhead');
      if (head) { head.style.setProperty('--t', (wz.t / dur).toFixed(4)); }
      $('#wz-time').textContent = `${wz.t.toFixed(1)} / ${dur.toFixed(1)} s`;
    }
    const canvas = $('#wz-view');
    if (wz.needCam && canvas.clientWidth) {
      wz.needCam = false;
      wz.viewer.resetCamera();
      if (wz.comp.room) { wz.viewer.yaw = 0.3; wz.viewer.pitch = 0.3; wz.viewer.pan = [0, (wz.room ? wz.room.high : 1) / 2 - 0.5, 0]; }                          // a room is seen from a little above
      else if (wz.viewer.opts.hideFar === false) { wz.viewer.yaw = 0; wz.viewer.pitch = 0.03; }  // flat shapes are seen from the front
    }
    if (wz.fitUI?.active) {
      wz.fitUI.draw(a ? wz.t * a.fps / a.frameCount : 0);
    } else if (wz.planeUI?.active) {
      wz.viewer.render(0); // Pause automatic camera rotation while aiming, keep playback running.
      wz.planeUI.draw();
    } else if (wz.guidePlayer && wz.flat) { wz.guidePlayer(wz.rgb, wz.shownAnim, wz.shownFrame); }
    else { wz.viewer.render(dt); }
  }

  function setPlaying(on) {
    wz.playing = on;
    $('#wz-play').textContent = on ? 'Pause' : 'Play';
  }

  // ---------- changes, undo and redo ----------

  function remember() {
    clearTimeout(wz.histTimer);
    const now = json();
    if (now === wz.history[wz.at]) { return; }
    wz.history = wz.history.slice(0, wz.at + 1).concat(now).slice(-80);
    wz.at = wz.history.length - 1;
    undoButtons();
  }
  function undoButtons() {
    $('#wz-undo').disabled = wz.at <= 0;
    $('#wz-redo').disabled = wz.at >= wz.history.length - 1;
  }
  function step(by) {
    remember();
    const to = wz.at + by;
    if (to < 0 || to >= wz.history.length) { return; }
    const aiming = wz.planeUI?.active && wz.comp.layers[wz.sel];
    const fitting = wz.fitUI?.active && wz.fitUI;
    wz.at = to;
    const next = JSON.parse(wz.history[to]);
    if (!!next.room !== !!wz.comp.room) { discardPreview(); wz.room = null; }
    wz.comp = next;
    if (wz.sel >= wz.comp.layers.length) { wz.sel = wz.comp.layers.length - 1; }
    fillBar(); drawTimeline(); drawInspector(); undoButtons(); saveDraft(); render();
    if (aiming && aiming.type === wz.comp.layers[wz.sel]?.type) { wz.planeUI?.open?.(); }
    if (fitting && fitting.layer.type === wz.comp.layers[wz.sel]?.type) { wz.fitUI?.open(fitting.target, fitting.tool); }
  }

  // Something in the effect changed. now: it was a whole step (a layer added, moved, removed), not a slider on its way.
  function changed(now) {
    clearTimeout(wz.histTimer);
    if (now) { remember(); } else { wz.histTimer = setTimeout(remember, 500); }
    saveDraft();
    renderSoon();
  }

  // ---------- the timeline ----------

  function barPaint(L) {
    if (L.type === 'paint2d') {
      const colors = [...new Set(L.leds.flatMap(part => part.runs.map(run => run[2])))].slice(0, 8);
      return colors.length > 1 ? 'linear-gradient(90deg,' + colors.join(',') + ')' : colors[0] || '#586580';
    }
    if (L.type === 'rainbow' || (L.type === 'prism' && Number((L.p || {}).palette || 0) !== 1)) { return 'linear-gradient(90deg, #ff2a2a, #ffd42a, #3ddc5a, #2ad4ff, #5a5aff, #ff2ad4)'; }
    if (L.type === 'effect') { return 'repeating-linear-gradient(135deg, #5a6170 0 8px, #474d59 8px 16px)'; }
    const ty = Compose.type(L.type), keys = ty ? colorsShown(ty, L).map((c) => (L.colors || {})[c.key] || c.def) : ['#888888'];
    return keys.length > 1 ? `linear-gradient(90deg, ${keys[0]}, ${keys[1]})` : keys[0];
  }
  function placeBar(bar, L) {
    const len = Math.max(MIN_LENGTH, L.end - L.start), whole = L.start <= 0.0005 && L.end >= 0.9995;
    bar.style.left = (L.start * 100) + '%';
    bar.style.width = (len * 100) + '%';
    const fill = bar.firstElementChild, ramp = whole ? 0 : Math.min(50, (L.fade || 0) / len * 100);
    fill.style.background = barPaint(L);
    fill.style.maskImage = fill.style.webkitMaskImage = ramp > 0.5 ? `linear-gradient(90deg, rgba(0,0,0,.18), #000 ${ramp}%, #000 ${100 - ramp}%, rgba(0,0,0,.18))` : '';
  }
  function repaintBars() {
    for (const bar of document.querySelectorAll('#wz-rows .wz-clip[data-k]')) {
      const L = wz.comp.layers[Number(bar.dataset.k)];
      if (L) { placeBar(bar, L); }
    }
    const bg = $('#wz-bg-fill');
    if (bg) { bg.style.background = wz.comp.base; }
  }
  function markSelected() {
    for (const row of document.querySelectorAll('#wz-rows .wz-row[data-k]')) { row.classList.toggle('on', Number(row.dataset.k) === wz.sel); }
  }
  function select(k) {
    if (wz.sel === k) { return; }
    wz.sel = k;
    markSelected();
    drawInspector();
  }

  function startDrag(e, k, bar, track) {
    if (e.button) { return; }
    e.preventDefault();
    const L = wz.comp.layers[k], cls = e.target.classList, mode = cls.contains('l') ? 'l' : cls.contains('r') ? 'r' : 'move';
    const width = track.getBoundingClientRect().width || 1, x0 = e.clientX, s0 = L.start, e0 = L.end, secs = wz.comp.seconds;
    const snap = (v) => Math.min(1, Math.max(0, Math.round(v * secs * 10) / (secs * 10)));       // to a tenth of a second
    select(k);
    bar.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (ev) => {
      const d = (ev.clientX - x0) / width;
      if (Math.abs(ev.clientX - x0) < 3 && !moved) { return; }
      moved = true;
      if (mode === 'move') { const len = e0 - s0, s = Math.min(1 - len, Math.max(0, snap(s0 + d))); L.start = s; L.end = Math.min(1, s + len); }
      else if (mode === 'l') { L.start = Math.max(0, Math.min(snap(s0 + d), L.end - MIN_LENGTH)); }
      else { L.end = Math.min(1, Math.max(snap(e0 + d), L.start + MIN_LENGTH)); }
      L.start = +L.start.toFixed(4); L.end = +L.end.toFixed(4);
      placeBar(bar, L);
      if (wz.timing) { wz.timing(); }
      renderSoon();
    };
    const done = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', done);
      bar.removeEventListener('pointercancel', done);
      if (moved) { changed(true); }
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', done);
    bar.addEventListener('pointercancel', done);
  }

  function moveLayer(k, by) {
    const list = wz.comp.layers, to = k + by;
    if (to < 0 || to >= list.length) { return; }
    [list[k], list[to]] = [list[to], list[k]];
    wz.sel = to;
    drawTimeline(); drawInspector(); changed(true);
  }
  function copyLayer(k) {
    if (!fits(wz.comp.layers.concat(wz.comp.layers[k]))) { return; }
    wz.comp.layers.splice(k + 1, 0, clone(wz.comp.layers[k]));
    wz.sel = k + 1;
    drawTimeline(); drawInspector(); changed(true);
  }
  function dropLayer(k) {
    wz.comp.layers.splice(k, 1);
    wz.sel = Math.min(k, wz.comp.layers.length - 1);
    drawTimeline(); drawInspector(); changed(true);
  }

  // In a whole-scene effect: which sets of lights a layer is on, when it is not all of them.
  function whereNote(L) {
    if (!wz.comp.room || !wz.room) { return ''; }
    const ids = Array.isArray(L.only) ? L.only.filter((id) => wz.room.parts.some((p) => p.id === id)) : [];
    if (L.only?.length && !ids.length) { return ' · Missing devices'; }
    const names = ids.length && ids.length < wz.room.parts.length ? wz.room.parts.filter((p) => ids.includes(p.id)).map((p) => p.name) : [];
    return names.length ? ' · ' + (names.length > 2 ? names.length + ' sets' : names.join(', ')) : '';
  }

  function drawTimeline() {
    const comp = wz.comp, box = $('#wz-rows');
    box.textContent = '';
    const open = document.querySelector('.wz-pop');
    if (open) { open.remove(); }
    $('#page-wizard').classList.toggle('wz-whole', !!comp.room);        // room for the Apply To buttons
    const inner = el('div', { className: 'wz-rows-in' });

    // the ruler: seconds through the loop. Click or drag on it to move to that moment.
    const ruler = el('div', { className: 'wz-ruler' });
    const each = [0.5, 1, 2, 5, 10, 15, 30].find((s) => comp.seconds / s <= 12) || 60;
    inner.style.setProperty('--wz-tick', (each / comp.seconds * 100) + '%');
    for (let s = 0; s <= comp.seconds + 1e-6; s += each) {
      const tk = el('span', { className: 'wz-tick' + (s >= comp.seconds - 1e-6 ? ' end' : ''), textContent: (Number.isInteger(s) ? s : s.toFixed(1)) + ' s' });
      tk.style.left = (s / comp.seconds * 100) + '%';
      ruler.append(tk);
    }
    const seek = (ev) => {
      if (!wz.anim) { return; }
      const r = ruler.getBoundingClientRect(), dur = wz.anim.frameCount / wz.anim.fps;
      wz.t = Math.min(0.9999, Math.max(0, (ev.clientX - r.left) / (r.width || 1))) * dur;
    };
    ruler.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ruler.setPointerCapture(ev.pointerId);
      setPlaying(false);
      seek(ev);
      const stop = () => { ruler.removeEventListener('pointermove', seek); ruler.removeEventListener('pointerup', stop); ruler.removeEventListener('pointercancel', stop); };
      ruler.addEventListener('pointermove', seek);
      ruler.addEventListener('pointerup', stop);
      ruler.addEventListener('pointercancel', stop);
    });
    inner.append(el('div', { className: 'wz-row wz-ruler-row' }, el('div', { className: 'wz-label wz-hint', textContent: comp.layers.length ? 'The top layer is in front' : '' }), ruler));

    for (let k = comp.layers.length - 1; k >= 0; k--) {
      const L = comp.layers[k], name = layerName(L) + whereNote(L);
      const eye = icon(L.hidden ? ICON.eyeOff : ICON.eye, L.hidden ? 'Show this layer' : 'Hide this layer', () => {
        if (L.hidden) { delete L.hidden; } else { L.hidden = true; }
        drawTimeline(); changed(true);
      });
      const title = el('span', { className: 'wz-name', textContent: name, title: name });
      const acts = el('span', { className: 'wz-acts' },
        icon(ICON.up, 'Move in front', () => moveLayer(k, 1)), icon(ICON.down, 'Move behind', () => moveLayer(k, -1)),
        icon(ICON.copy, 'Make a copy of this layer', () => copyLayer(k)), icon(ICON.bin, 'Remove this layer', () => dropLayer(k)));
      const bar = el('div', { className: 'wz-clip' }, el('i', { className: 'wz-fill' }), el('i', { className: 'wz-grip l' }), el('span', { className: 'wz-clip-name', textContent: name }), el('i', { className: 'wz-grip r' }));
      bar.dataset.k = k;
      placeBar(bar, L);
      const track = el('div', { className: 'wz-track' }, bar);
      const label = el('div', { className: 'wz-label' }, eye, title);
      if (comp.room) {
        const apply = el('button', { type: 'button', className: 'wz-apply', textContent: 'Apply To', title: 'Choose which sets of lights this layer goes on.' });
        apply.dataset.k = k;
        apply.addEventListener('click', (ev) => { ev.stopPropagation(); select(k); applyTo(L, apply); });
        label.append(apply);
      }
      label.append(acts);
      const row = el('div', { className: 'wz-row' + (wz.sel === k ? ' on' : '') + (L.hidden ? ' off' : '') }, label, track);
      row.dataset.k = k;
      label.addEventListener('click', () => select(k));
      track.addEventListener('pointerdown', (ev) => { if (ev.target === track) { select(k); } });
      bar.addEventListener('pointerdown', (ev) => startDrag(ev, k, bar, track));
      inner.append(row);
    }

    // the background: the color under every layer, for the whole loop
    const sw = el('i', { className: 'wz-fill', id: 'wz-bg-fill' });
    sw.style.background = comp.base;
    const bgRow = el('div', { className: 'wz-row wz-bg' + (wz.sel === -1 ? ' on' : '') },
      el('div', { className: 'wz-label' }, el('span', { className: 'wz-name', textContent: 'Background' })),
      el('div', { className: 'wz-track' }, el('div', { className: 'wz-clip whole' }, sw, el('span', { className: 'wz-clip-name', textContent: 'Base color' }))));
    bgRow.dataset.k = -1;
    bgRow.addEventListener('click', () => select(-1));
    inner.append(bgRow);
    if (!comp.layers.length) { inner.append(el('p', { className: 'wz-empty', textContent: 'No layers yet. Press "Add layer" to put color and movement on your lights.' })); }

    inner.append(el('div', { id: 'wz-playhead' }));
    box.append(inner);
  }

  // ---------- the panel on the right: the selected layer ----------

  function section(title, ...kids) {
    const s = el('section', null, el('h3', { textContent: title }));
    for (const k of kids) { if (k) { s.append(k); } }
    return s;
  }
  function colorField(label, value, onChange) {
    const input = el('input', { type: 'color', value });
    input.setAttribute('aria-label', label);
    const row = el('div', { className: 'wz-swatches' });
    for (const c of SWATCHES) {
      const b = el('button', { type: 'button', title: c });
      b.style.background = c;
      b.setAttribute('aria-label', label + ' ' + c);
      b.addEventListener('click', () => { input.value = c; onChange(c, true); });
      row.append(b);
    }
    // White, on a scale of its own: "W" brings the scale up (at the white the color already is, or at 3000 K).
    const K = Compose.KELVIN;
    const scale = el('input', { type: 'range', min: K.min, max: K.max, step: K.step, className: 'wz-kelvin' });
    scale.setAttribute('aria-label', label + ', white in kelvin');
    const said = el('output');
    const whiteRow = el('div', { className: 'wz-white', hidden: true }, scale, said);
    const white = el('button', { type: 'button', className: 'warm', title: 'White', textContent: 'W' });
    white.setAttribute('aria-label', label + ' white');
    const showWhite = (k) => {
      whiteRow.hidden = !k;
      white.classList.toggle('on', !!k);
      if (k) { scale.value = k; said.textContent = `${k} K`; }
    };
    const setWhite = (k, done) => { const c = Compose.kelvin(k); input.value = c; said.textContent = `${k} K`; onChange(c, done); };
    white.addEventListener('click', () => {
      const k = Compose.kelvinOf(input.value) || 3000;
      showWhite(k);
      setWhite(k, true);
      scale.focus();
    });
    scale.addEventListener('input', () => setWhite(Number(scale.value), false));
    scale.addEventListener('change', () => setWhite(Number(scale.value), true));
    row.append(white);
    for (const b of row.querySelectorAll('button:not(.warm)')) { b.addEventListener('click', () => showWhite(0)); }
    input.addEventListener('input', () => showWhite(0));
    showWhite(Compose.kelvinOf(value));
    input.addEventListener('input', () => onChange(input.value, false));
    return el('div', { className: 'wz-field' }, el('div', { className: 'setting-head' }, el('span', { textContent: label }), input), row, whiteRow);
  }
  function sliderField(label, min, max, stepBy, value, show, onChange) {
    const out = el('output', { textContent: show(value) });
    const input = el('input', { type: 'range', min, max, step: stepBy, value });
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { out.textContent = show(Number(input.value)); onChange(Number(input.value)); });
    return el('div', { className: 'wz-field setting' }, el('div', { className: 'setting-head' }, el('span', { textContent: label }), out), input);
  }
  function selectField(label, options, value, onChange) {
    const sel = el('select');
    sel.setAttribute('aria-label', label);
    options.forEach((o) => sel.append(el('option', { value: o.value, textContent: o.label, selected: o.value === value })));
    sel.addEventListener('change', () => onChange(sel.value));
    return el('div', { className: 'wz-field' }, el('div', { className: 'setting-head' }, el('span', { textContent: label }), sel));
  }
  function toggleField(label, value, onChange) {
    const input = el('input', { type: 'checkbox', checked: !!value });
    input.addEventListener('change', () => onChange(input.checked));
    return el('label', { className: 'wz-field check' }, input, el('span', { textContent: label }));
  }

  // Refreshing an embedded effect on open and changing "Which one" both
  // replace the same script. A later choice must win, independently per layer.
  const sourceReads = new WeakMap();
  async function loadSource(L, name, refresh = false) {
    if (refresh && sourceReads.has(L)) { return false; }
    const job = {}, comp = wz.comp;
    sourceReads.set(L, job);
    const current = () => sourceReads.get(L) === job && wz.comp === comp && comp.layers.includes(L);
    try {
      const res = await fetch('my-effects/' + encodeURIComponent(name) + '.js?t=' + Date.now());
      if (!res.ok) { throw new Error('Could not load ' + name + '.'); }
      const src = await res.text();
      if (!current() || (L.name === name && L.src === src)) { return false; }
      L.src = src; L.name = name;
      return true;
    } catch (err) {
      if (!refresh && current() && comp.layers[wz.sel] === L) {
        drawInspector();                              // show the choice that is still in use
        setStatus(err.message, 'error');
      }
      return false;                                  // keep the copy it was saved with
    }
  }
  const usable = () => host.mine().map((e) => e.name).filter((n) => !wz.entry || n !== wz.entry.name);

  // A whole-scene effect: how a layer is laid over the sets it is on. (Which sets is chosen on the timeline,
  // with "Apply To" beside the layer's name.)
  function layoutSection(L) {
    if (L.type === 'effect') { return null; }
    const r = wz.room, all = r ? r.parts.map((p) => p.id) : [];
    const on = Array.isArray(L.only) ? L.only.filter((id) => all.includes(id)) : [], count = on.length || all.length;
    const kids = [selectField('Layout Style', [{ value: 'room', label: 'Entire scene as one object' }, { value: 'per', label: 'Scaled per object' }], L.per ? 'per' : 'room', (x) => {
      if (x === 'per') { L.per = true; } else { delete L.per; delete L.gap; }
      drawInspector(); changed(true);
    })];
    if (L.per && count > 1) {
      const most = +(wz.comp.seconds / 2).toFixed(1);
      kids.push(sliderField('Each set starts after the one before by', 0, most, 0.1, Math.min(most, +((L.gap || 0) * wz.comp.seconds).toFixed(1)), (x) => x.toFixed(1) + ' s', (x) => { L.gap = +(x / wz.comp.seconds).toFixed(4); changed(); }));
    }
    return section('Layout', ...kids);
  }

  // "Apply To": a small window of tick boxes by the button, one for every set of lights in the scene.
  function applyTo(L, button) {
    const old = document.querySelector('.wz-pop');
    if (old) { old.remove(); if (old.dataset.k === button.dataset.k) { return; } }       // a second click on the same button closes it
    const r = wz.room;
    if (!r) { return; }
    const all = r.parts.map((p) => p.id);
    const chosen = () => L.only?.length ? L.only.filter(id => all.includes(id)) : all.slice();
    const pop = el('div', { className: 'wz-pop' });
    pop.dataset.k = button.dataset.k;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Apply To');
    const boxes = [];
    const every = el('input', { type: 'checkbox' });
    const sync = () => { const now = chosen(); every.checked = now.length === all.length; boxes.forEach((b) => { b.input.checked = now.includes(b.id); }); };
    const set = (next) => {
      next = all.filter((id) => next.includes(id));
      if (!next.length) { sync(); return; }                 // a layer has to be on something
      if (next.length === all.length) { delete L.only; } else { L.only = next; }
      sync();
      for (const row of document.querySelectorAll('#wz-rows .wz-row[data-k]')) {      // the names beside the bars say where each layer is
        const layer = wz.comp.layers[Number(row.dataset.k)], name = row.querySelector('.wz-name'), clip = row.querySelector('.wz-clip-name');
        if (layer && name) { name.textContent = name.title = layerName(layer) + whereNote(layer); if (clip) { clip.textContent = name.textContent; } }
      }
      drawInspector();
      changed(true);
    };
    every.addEventListener('change', () => set(all));
    pop.append(el('label', { className: 'wz-pop-row all' }, every, el('span', { textContent: 'Everything' })));
    for (const p of r.parts) {
      const input = el('input', { type: 'checkbox' });
      boxes.push({ id: p.id, input });
      input.addEventListener('change', () => set(input.checked ? chosen().concat(p.id) : chosen().filter((id) => id !== p.id)));
      pop.append(el('label', { className: 'wz-pop-row' }, input, el('span', { textContent: p.name }), el('small', { textContent: p.count.toLocaleString() })));
    }
    sync();
    document.body.append(pop);
    const at = button.getBoundingClientRect(), high = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, at.left)) + 'px';
    pop.style.top = (at.top - high - 6 > 8 ? at.top - high - 6 : Math.min(window.innerHeight - high - 8, at.bottom + 6)) + 'px';
    const away = (e) => { if (!pop.contains(e.target) && e.target !== button) { shut(); } };
    const onKey = (e) => { if (e.key === 'Escape') { shut(); button.focus(); } };
    const shut = () => { pop.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', onKey); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', onKey);
    every.focus();
  }

  // "Category": a small window of tick boxes by the button, one for every category the effect can be in. They are
  // kept with the effect once it is saved.
  function catMenu(button) {
    const old = document.querySelector('.wz-pop');
    if (old) { old.remove(); if (old.dataset.k === 'cats') { return; } }
    const pop = el('div', { className: 'wz-pop' });
    pop.dataset.k = 'cats';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Category');
    for (const c of host.cats.categories) {
      const input = el('input', { type: 'checkbox', checked: wz.cats.includes(c) });
      input.addEventListener('change', () => {
        wz.cats = input.checked ? wz.cats.filter((x) => x !== c).concat(c) : wz.cats.filter((x) => x !== c);
        if (wz.entry) { host.setCats(wz.entry.name, wz.cats); } else { saveDraft(); }
      });
      pop.append(el('label', { className: 'wz-pop-row' }, input, el('span', { textContent: c })));
    }
    if (!host.cats.categories.length) { pop.append(el('p', { className: 'empty-note', textContent: 'No categories yet. Make one on the My effects page.' })); }
    document.body.append(pop);
    const at = button.getBoundingClientRect(), high = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, at.left)) + 'px';
    pop.style.top = (at.top - high - 6 > 8 ? at.top - high - 6 : Math.min(window.innerHeight - high - 8, at.bottom + 6)) + 'px';
    const away = (e) => { if (!pop.contains(e.target) && e.target !== button) { shut(); } };
    const onKey = (e) => { if (e.key === 'Escape') { shut(); button.focus(); } };
    const shut = () => { pop.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', onKey); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', onKey);
    const first = pop.querySelector('input');
    if (first) { first.focus(); }
  }

  // The colors of a layer that are in use: some belong to one choice of a setting (c.when) and show only with it.
  function colorsShown(ty, L) {
    if (ty.id === 'outline-line') { return ty.colors.slice(0, !L.p.motion ? 1 : L.p.motion === 1 ? 2 : 3); }
    return ty.colors.filter((c) => !c.when || Number((L.p || {})[c.when.key] || 0) === c.when.is);
  }

  function drawing(L) {
    const comp = wz.comp, room = comp.room ? wz.room : null;
    if (comp.room && !room) { setStatus('Wait for the scene to load.', 'error'); return; }
    const current = !L && comp.layers[wz.sel];
    const target = current && current.type !== 'paint2d' &&
      (!room || !current.only?.length || room.parts.some(p => current.only.includes(p.id))) ? current : null;
    // Always address the physical LED count, never the illustration in the preset shape menu.
    const opened = drawLEDs({
      layer: L || Compose.newLayer('paint2d'), target, name: (L || target) && layerName(L || target),
      coords: room ? room.coords : host.coords(), room: room?.parts, layout: host.layout(),
      scale: room ? 1 : host.viewOpts().yScale || 2.6, swatches: SWATCHES,
      apply(leds, guide, layer) {
        const next = { ...layer, leds, guide };
        const layers = comp.layers.includes(layer) ? comp.layers.map(item => item === layer ? next : item) : comp.layers.concat(next);
        if (tooLarge(scriptOf({...comp, layers}))) { return false; }
        remember();
        comp.layers = layers;
        wz.sel = layers.indexOf(next);
        wz.show = 'mine';
        wz.flat = layer.type === 'paint2d' && !room;
        fillBar(); drawTimeline(); drawInspector(); changed(true);
        return true;
      }
    });
    if (!opened) { setStatus('Choose an available device under Apply To first.', 'error'); }
  }

  function drawingControls(L, room, paint, selected, bound) {
    const edit = el('button', {type: 'button', textContent: paint ? 'Edit drawing' : 'Edit selection'});
    edit.onclick = () => drawing(L);
    const row = el('div', {className: 'draw-pair'}, edit);
    if (bound) {
      // A legacy drawing cannot tell us the old controller order. Let the user
      // explicitly choose the current order, with Undo available before saving.
      const bind = el('button', {type: 'button', textContent: 'Use current LED order'});
      bind.onclick = () => {
        if (!fits(wz.comp.layers.map(layer => layer === L ? {...L, leds: bound} : layer))) { return; }
        L.leds = bound;
        drawInspector(); changed(true);
      };
      row.append(bind);
    }
    if (selected && !paint) {
      const reset = el('button', {type: 'button', textContent: 'Use all LEDs'});
      reset.onclick = () => { delete L.leds; delete L.guide; drawInspector(); changed(true); };
      row.append(reset);
    }
    const note = selected ? el('p', {className: 'draw-summary'}) : null;
    if (note) {
      const count = L.leds.reduce((sum, g) => sum + g.runs.reduce((s, r) => s + Math.abs(r[0] - r[1]) + 1, 0), 0);
      const active = room && L.only ? room.parts.filter(p => L.only.includes(p.id)).reduce((sum, p) =>
        sum + selected.mask.subarray(p.first, p.first + p.count).reduce((s, value) => s + value, 0), 0) : selected.size;
      note.textContent = bound ? 'Older drawing. Check the controller order before using it.' :
        !active ? 'No matching LEDs. Check the device and LED count.' :
        active + (active === 1 ? ' LED' : ' LEDs') + (active < count ? ' · ' + (count - active) + ' unavailable' : '');
    }
    return section(paint ? 'Painted LEDs' : '2D drawing', row, note);
  }

  function layerTargets(L) {
    const room = wz.comp.room ? wz.room : null, paint = L.type === 'paint2d';
    const coords = room ? room.coords : host.coords(), n = coords.length / 3;
    const parts = room?.parts || LEDPaint.single(host.layout(), n);
    const selected = L.leds && LEDPaint.resolve(L.leds, parts, n, paint);
    const controls = [];
    const model = !room && wz.show === 'shape' ? Compose.model(wz.comp.shape) : null;
    const preview = model && L.leds ? LEDPaint.resolve(L.leds, LEDPaint.single(model, model.ledCount), model.ledCount, paint) : selected;
    const options = {
      el, coords: model?.coords || coords, room, selection: preview?.mask, viewer: wz.viewer, changed, renderSoon, remember,
      height: model ? 2.6 : host.viewOpts().yScale || 2.6,
      depth: model ? 1 : host.viewOpts().zScale || 1,
      editing(on) {
        $('#wz-guide').hidden = on || !wz.guidePlayer;
        $('#wz-flat').hidden = on || !wz.flat || !wz.guidePlayer;
        $('#wz-rotate').disabled = on || !$('#wz-flat').hidden;
      }
    };
    if (Compose.type(L.type).previewShape) {
      wz.fitUI = fitControl(L, { ...options, start() { if (wz.planeUI?.active) { wz.planeUI.close(); } } });
      controls.push(wz.fitUI.section);
      if (room) { controls.push(layoutSection(L)); }
    }
    if (paint || selected) { controls.push(drawingControls(L, room, paint, selected, LEDPaint.bindLegacy(L.leds || [], parts, n, paint))); }
    wz.planeUI = projectionControl(L, {
      ...options,
      redraw(open) { drawInspector(); if (open) { wz.planeUI?.open?.(); } },
      editing(on) {
        if (on) { wz.fitUI?.close(); }
        options.editing(on);
      }
    });
    if (wz.planeUI) { controls.push(wz.planeUI.section); }
    return controls;
  }

  function previewGuide(guide) {
    const room = wz.comp.room ? wz.room : null;
    wz.guidePlayer = guide && (!wz.comp.room || room) && (room || wz.show === 'mine') ?
      guidePlayer($('#wz-flat'), room ? room.coords : host.coords(), room?.parts, guide, room ? 1 : host.viewOpts().yScale || 2.6) : null;
    const button = $('#wz-guide'), show = !!(wz.flat && wz.guidePlayer);
    button.hidden = !wz.guidePlayer;
    button.textContent = show ? 'View on map' : '2D preview';
    $('#wz-flat').hidden = !show;
    $('#wz-rotate').disabled = show;
  }

  function drawInspector() {
    const box = $('#wz-inspector'), comp = wz.comp, L = comp.layers[wz.sel];
    if (L !== wz.inspected) { box.scrollTop = 0; }
    wz.inspected = L;
    const resume = wz.planeUI?.active && wz.planeUI.layer === L;
    const fitting = wz.fitUI?.active && wz.fitUI.layer === L && wz.fitUI;
    wz.fitUI?.dispose();
    wz.fitUI = null;
    wz.planeUI?.dispose?.();
    wz.planeUI = null;
    previewGuide(L?.guide);
    $('#wz-dup').disabled = !L;
    $('#wz-draw').disabled = !!(comp.room && !wz.room);
    box.textContent = '';
    wz.timing = null;
    if (!L) {
      box.append(el('section', { className: 'wz-what' }, el('h2', { textContent: 'Background' }),
        el('p', { textContent: 'The color under every layer. Black means the lights are off wherever no layer is showing.' })));
      box.append(section('Base color', colorField('Color', comp.base, (c) => { comp.base = c; repaintBars(); changed(); })));
      if (comp.room) {
        const r = wz.room;
        box.append(section('Whole scene', el('p', { className: 'empty-note', textContent: r
          ? `This effect is drawn over ${r.parts.length === 1 ? 'your one set of lights' : 'all ' + r.parts.length + ' sets of lights'} (${r.parts.map((p) => p.name).join(', ')}), standing where the Scene Builder has them. Use Apply To beside a layer's name to choose which sets it goes on.`
          : 'Loading your scene…' })));
      }
    } else {
      const ty = Compose.type(L.type);
      const about = el('section', { className: 'wz-what' }, el('h2', { textContent: ty.name }), el('p', { textContent: ty.about }));
      box.append(about);
      const style = ty.id === 'outline-line' && ty.params.find(p => p.key === 'motion');
      if (style) {
        about.append(selectField(style.label, style.options.map((label, i) => ({ value: String(i), label })),
          String(L.p.motion || 0), v => { L.p.motion = Number(v); changed(true); repaintBars(); drawInspector(); }));
      }
      if (!comp.room || wz.room) { box.append(...layerTargets(L)); }
      if (resume) { wz.planeUI?.open?.(); }
      if (fitting) { wz.fitUI?.open(fitting.target, fitting.tool); }

      if (L.type === 'effect') {
        const names = usable();
        if (L.name && !names.includes(L.name)) { names.unshift(L.name); }
        box.append(section('Effect', selectField('Which one', names.map((n) => ({ value: n, label: n })), L.name, async (name) => {
          if (await loadSource(L, name)) { drawTimeline(); changed(true); }
        })));
      }
      if (colorsShown(ty, L).length) {
        box.append(section('Colors', ...colorsShown(ty, L).map((c) => colorField(c.label, L.colors[c.key] || c.def, (v) => { L.colors[c.key] = v; repaintBars(); changed(); }))));
      }
      const options = ty.params.filter(p => p !== style && !Projection.replaces(L, p.key) &&
        !(style && !L.p.motion && ['loops', 'offset', 'reverse', 'mirror'].includes(p.key)) &&
        !(ty.previewShape && ((p.key === 'layout' && L.plane) ||
          (p.key === 'rows' && (L.plane || !L.p.layout || (ty.previewShape === 'window' && L.p.layout < 3))))) &&
        (L.type !== 'paint2d' ||
        p.key === 'motion' || (p.key === 'cycles' && L.p.motion) || (p.key === 'trail' && L.p.motion === 1) ||
        (p.key === 'reverse' && [1,2].includes(L.p.motion))));
      if (options.length) {
        box.append(section('Settings', ...options.map((p) => {
          const v = L.p[p.key] === undefined ? p.def : L.p[p.key];
          if (p.kind === 'select') { return selectField(p.label, p.options.map((o, i) => ({ value: String(i), label: o })), String(v), (x) => { L.p[p.key] = Number(x); changed(true); if (L.type === 'paint2d' || ty.previewShape || ty.colors.some((c) => c.when && c.when.key === p.key)) { repaintBars(); drawInspector(); } }); }
          if (p.kind === 'toggle') { return toggleField(p.label, v, (x) => { L.p[p.key] = x; changed(true); }); }
          return sliderField(p.label, p.min, p.max, p.step, v, String, (x) => { L.p[p.key] = x; changed(); });
        })));
      }
      if (comp.room && !ty.previewShape) { const lay = layoutSection(L); if (lay) { box.append(lay); } }
      box.append(section('Opacity', sliderField('Opacity', 0, 100, 1, Math.round((L.opacity === undefined ? 1 : L.opacity) * 100), (x) => x + '%', (x) => { L.opacity = x / 100; changed(); })));

      // A layer shortened on the timeline can fade in and out; when it starts and ends is set there, on its bar.
      const fadeBox = el('section');
      const drawFade = () => {
        fadeBox.textContent = '';
        fadeBox.hidden = L.start <= 0.0005 && L.end >= 0.9995;
        if (fadeBox.hidden) { return; }
        fadeBox.append(el('h3', { textContent: 'Fade' }));
        const most = Math.max(0.1, Math.min(5, (L.end - L.start) * comp.seconds / 2));
        fadeBox.append(sliderField('Fades in and out over', 0, +most.toFixed(1), 0.1, Math.min(most, +(L.fade * comp.seconds).toFixed(1)), (x) => x.toFixed(1) + ' s', (x) => { L.fade = +(x / comp.seconds).toFixed(4); repaintBars(); changed(); }));
      };
      let wasWhole = null;
      wz.timing = () => {
        const whole = L.start <= 0.0005 && L.end >= 0.9995;
        if (whole !== wasWhole) { wasWhole = whole; drawFade(); }
      };
      wz.timing();
      box.append(fadeBox);
    }
  }

  // ---------- adding a layer ----------

  // A small moving picture of a kind of layer, for the list to choose from: the kind by itself, as it starts out,
  // on the lights the effect is being made for. Each is drawn once and kept (kindPics: lights and kind -> picture).
  const kindPics = new Map();
  // Favorites are a browser preference shared across scenes, separate from the composition.
  const favoriteKey = 'led-wizard-favorites';
  let favorites = new Set();
  function paintKind(canvas, t, f) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, base = f * t.count * 3, step = Math.max(1, Math.floor(t.count / 600));
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    const [k, x0, y0] = thumbFit(t.xy, W, H);
    const size = t.previewShape === 'wall' ? 4 : t.previewShape === 'window' ? 3 : 2.5;
    for (let i = 0; i < t.count; i += step) {
      const r = t.bytes[base + 3 * i], g = t.bytes[base + 3 * i + 1], b = t.bytes[base + 3 * i + 2];
      if (r + g + b < 30) { continue; }
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x0 + k * t.xy[2 * i] - size / 2, y0 - k * t.xy[2 * i + 1] - size / 2, size, size);
    }
  }

  function fits(layers) {
    if (!tooLarge(scriptOf({...wz.comp, layers}))) { return true; }
    setStatus(SIZE_NOTE, 'error');
    return false;
  }

  function addLayer() {
    const card = el('div', { className: 'dialog-card wz-picker' }, el('h2', { textContent: 'Add a layer', tabIndex: -1 }),
      el('p', { textContent: 'Choose an effect to add it, or click its star to save it to Favorites.' }));
    const root = el('div', { className: 'dialog' }, card);
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    const tiles = [];
    let open = true, clock = 0;
    const close = () => { open = false; root.remove(); document.removeEventListener('keydown', onKey); };
    const where = (wz.comp.shape || 'cone') + ':' + host.coords().length;
    // The pictures play while the list is open, a dozen times a second.
    const play = (now) => {
      if (!open) { return; }
      if (now - clock > 80) {
        clock = now;
        for (const k of tiles) { if (k.visible && k.t) { paintKind(k.canvas, k.t, Math.floor(now / 1000 * k.t.fps) % k.t.frames); } }
      }
      requestAnimationFrame(play);
    };
    // They are drawn three at a time, in the order they are listed, and stop being drawn when the list is closed.
    // (only for the groups that are open: a group folded away has its pictures drawn when it is opened)
    let workers = 0;
    const fill = () => {
      const next = async () => {
        workers++;
        for (;;) {
          const k = open ? tiles.find(t => t.visible && !t.t && !t.busy && !t.failed) : null;
          if (!k) { break; }
          k.busy = true;
          try {
            const model = k.previewShape && Compose.model(k.previewShape);
            const a = await drawOne({ name: '', shape: k.previewShape || wz.comp.shape, seconds: 6, base: '#000000', layers: [Compose.newLayer(k.id)] }, model);
            k.t = host.previewOf(a, model?.coords, undefined, model);
            k.t.previewShape = k.previewShape;
            kindPics.set(k.cacheKey, k.t);
          } catch (err) { k.failed = true; }              // its tile simply stays dark
          k.busy = false;
        }
        workers--;
      };
      for (let more = 3 - workers; more > 0; more--) { next(); }
    };
    const onKey = (e) => { if (e.key === 'Escape') { close(); } };
    const search = el('input', {type: 'search', placeholder: 'Search layers, e.g. Sweep or Christmas'});
    search.setAttribute('aria-label', 'Search layers');
    try {
      const stored = JSON.parse(localStorage.getItem(favoriteKey) || '[]');
      if (Array.isArray(stored)) { favorites = new Set(stored.filter(id => typeof id === 'string')); }
    } catch (err) { /* Keep the current session's favorites when storage is unavailable. */ }
    let favoritesOnly = false;
    const favoriteFilter = el('button', {type: 'button', className: 'wz-favorites'});
    favoriteFilter.innerHTML = ICON.star;
    favoriteFilter.append('Favorites');
    favoriteFilter.setAttribute('aria-pressed', 'false');
    favoriteFilter.onclick = () => {
      favoritesOnly = !favoritesOnly;
      favoriteFilter.setAttribute('aria-pressed', String(favoritesOnly));
      filter();
    };
    const results = el('div', {className: 'wz-results'});
    const empty = el('p', {role: 'status'});
    const sections = [];
    card.append(el('div', {className: 'wz-filters'}, search, favoriteFilter), results);
    const offered = Compose.TYPES.filter((ty) => ty.id !== 'effect' && ty.id !== 'paint2d');
    const flatGroups = [...new Set(offered.filter(ty => ty.previewShape).map(ty => ty.group))];
    const groups = flatGroups.slice();
    for (const ty of offered) { if (!groups.includes(ty.group)) { groups.push(ty.group); } }
    // Start folded on every open. Search and Favorites temporarily reveal matching groups.
    const expanded = new Set();
    for (const g of groups) {
      const grid = el('div', { className: 'wz-kinds' });
      const kinds = offered.filter((x) => x.group === g);
      const head = el('button', { type: 'button', className: 'wz-group' });
      head.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
      head.append(el('span', { textContent: g }), el('span', { className: 'wz-group-n', textContent: String(kinds.length) }));
      const heading = el('h3', {}, head);
      const items = [];
      const fold = closed => {
        grid.hidden = closed;
        head.setAttribute('aria-expanded', String(!closed));
        for (const item of items) { item.visible = !closed && !item.tile.hidden; }
      };
      head.addEventListener('click', () => {
        const closed = !grid.hidden;
        fold(closed);
        if (!search.value.trim() && !favoritesOnly) {
          if (closed) { expanded.delete(g); } else { expanded.add(g); }
        }
        if (!closed) { fill(); }
      });
      for (const ty of kinds) {
        const pic = el('canvas', { width: 120, height: 112 });
        pic.setAttribute('aria-hidden', 'true');
        const title = el('strong', {textContent: ty.name});
        if (!Projection.supported(ty.id)) {
          title.append(' ', el('span', {className: 'wz-no-plane', textContent: 'No plane support'}));
        }
        const b = el('button', { type: 'button', className: 'wz-kind' }, pic,
          el('span', { className: 'wz-kind-text' }, title, el('span', { textContent: ty.about })));
        const star = icon(ICON.star, 'Favorite ' + ty.name, () => {
          if (favorites.has(ty.id)) { favorites.delete(ty.id); } else { favorites.add(ty.id); }
          try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites])); } catch (err) { /* session only */ }
          updateStar();
          if (favoritesOnly) {
            filter(false);
            favoriteFilter.focus({preventScroll: true});
          }
        });
        star.classList.add('wz-star');
        function updateStar() {
          const saved = favorites.has(ty.id);
          star.setAttribute('aria-pressed', String(saved));
          star.title = saved ? 'Remove ' + ty.name + ' from Favorites' : 'Add ' + ty.name + ' to Favorites';
        }
        updateStar();
        const tile = el('div', {className: 'wz-kind-tile'}, b, star);
        const previewShape = ty.id === 'outline-line' ? 'wall' : ty.previewShape;
        const cacheKey = (previewShape || where) + ':' + ty.id;
        const terms = [ty.name, ty.previewShape && ty.group, ty.christmas && 'Christmas'].filter(Boolean);
        if (ty.id === 'outline-line') { terms.push('path arch square circle border'); }
        const item = { canvas: pic, id: ty.id, tile, name: terms.join(' ').toLowerCase(),
          previewShape, cacheKey, t: kindPics.get(cacheKey) || null };
        tiles.push(item);
        items.push(item);
        b.addEventListener('click', () => {
          const L = Compose.newLayer(ty.id);
          if (wz.comp.room && ty.previewShape) { L.per = true; }
          close();
          if (!fits(wz.comp.layers.concat(L))) { return; }
          wz.comp.layers.push(L);
          wz.sel = wz.comp.layers.length - 1;
          drawTimeline(); drawInspector(); changed(true);
          if (ty.id === 'outline-line') { wz.fitUI?.open(undefined, 'path'); }
        });
        grid.append(tile);
      }
      results.append(heading, grid);
      sections.push({g, heading, items, fold, count: head.querySelector('.wz-group-n')});
    }
    results.append(empty);
    function filter(resetScroll = true) {
      const query = search.value.trim().toLowerCase();
      const words = query.split(/\s+/);
      let total = 0;
      for (const {g, heading, items, fold, count} of sections) {
        let matches = 0;
        for (const item of items) {
          item.tile.hidden = (favoritesOnly && !favorites.has(item.id)) || !words.every(word => item.name.includes(word));
          if (!item.tile.hidden) { matches++; }
        }
        count.textContent = String(matches);
        heading.hidden = !matches;
        fold(!matches || (!query && !favoritesOnly && !expanded.has(g)));
        total += matches;
      }
      empty.hidden = !!total;
      if (!total) {
        empty.textContent = favoritesOnly && !tiles.some(item => favorites.has(item.id))
          ? 'No favorites yet. Turn off Favorites and click the star beside an effect.'
          : 'No matching effects. Try another name or clear the filter.';
      }
      if (resetScroll) { results.scrollTop = 0; }
      fill();
    }
    search.oninput = () => filter();
    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    cancel.addEventListener('click', close);
    card.append(el('div', { className: 'dialog-buttons' }, cancel));
    root.addEventListener('click', (e) => { if (e.target === root) { close(); } });
    document.addEventListener('keydown', onKey);
    document.body.append(root);
    search.focus();
    requestAnimationFrame(play);
    filter();
  }

  // ---------- the bar along the top ----------

  function fillBar() {
    const comp = wz.comp;
    $('#wz-name').value = comp.name || '';
    $('#wz-seconds').value = comp.seconds;
    $('#wz-delete').hidden = !wz.entry;
    $('#wz-shape').classList.toggle('on', !comp.room && wz.show === 'shape');
    $('#wz-scene').classList.toggle('on', !!comp.room);
  }

  // "Preset Shape or Scene": what the effect is laid out for. A preset shape (a tree, a window, a wall...), or
  // the whole scene, every set of lights at once where the Scene Builder has them.
  // A small window of choices under a button of the bar. Returns it (with shut() and place()), or null when the
  // click was to close the one already open.
  function barMenu(button, key, label) {
    const old = document.querySelector('.wz-pop');
    if (old) { old.remove(); if (old.dataset.k === key) { return null; } }
    const pop = el('div', { className: 'wz-pop sb-pop' });
    pop.dataset.k = key;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', label);
    const away = (e) => { if (!pop.contains(e.target) && e.target !== button) { pop.shut(); } };
    const onKey = (e) => { if (e.key === 'Escape') { pop.shut(); button.focus(); } };
    pop.shut = () => { pop.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', onKey); };
    pop.row = (text, on, go) => {
      const b = el('button', { type: 'button', className: 'sb-pop-open' + (on ? ' on' : ''), textContent: text });
      b.addEventListener('click', () => { pop.shut(); go(); });
      pop.append(b);
    };
    pop.place = () => {
      document.body.append(pop);
      const at = button.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, at.left)) + 'px';
      pop.style.top = (at.bottom + 6) + 'px';
      document.addEventListener('pointerdown', away, true);
      document.addEventListener('keydown', onKey);
      const first = pop.querySelector('button');
      if (first) { first.focus(); }
    };
    return pop;
  }

  // An import or a scene choice can finish after the user has made another
  // choice, opened a new effect, or gone back to the start page.
  let loadJob = 0;
  function startLoad() {
    const job = ++loadJob, session = wz.session, comp = wz.comp;
    return () => job === loadJob && session === wz.session && comp === wz.comp;
  }

  // "Preset shape": the things lights go on. Choosing one builds the effect on that shape, shown as a ready-made
  // model of it; "My lights" goes back to this scene's own lights. Either takes the effect off the whole scene.
  function shapeMenu(button) {
    const pop = barMenu(button, 'shape', 'Preset shape');
    if (!pop) { return; }
    const room = !!wz.comp.room;
    const use = (show, id) => {
      loadJob++;
      discardPreview();
      if (room) { switchDrawingScope(false); }
      delete wz.comp.room;
      if (id) { wz.comp.shape = id; }
      wz.show = show;
      fillBar(); drawTimeline(); drawInspector(); changed(true); render();
    };
    pop.row('My lights', !room && wz.show !== 'shape', () => use('mine'));
    for (const s of Compose.SHAPES) { pop.row(s.name, !room && wz.show === 'shape' && wz.comp.shape === s.id, () => use('shape', s.id)); }
    pop.place();
  }

  // A drawing started on "My lights" needs a concrete target when the rest of the yard is added.
  // Preserve other devices' records when switching back, but never apply them to this device.
  function switchDrawingScope(whole, room = wz.room) {
    const id = host.currentDevice() || room?.current;
    const owners = new Map();
    if (whole) {
      // The pill can change while a drawing is open. Match each stroke to its
      // controller in the new arrangement, leaving ambiguous keys unassigned.
      for (const part of room.parts) {
        for (const m of LEDPaint.members(part)) {
          if (m.member) { owners.set(m.member, owners.has(m.member) ? null : m); }
        }
      }
    }
    const from = whole ? '' : id, to = whole ? id : '';
    for (const L of wz.comp.layers) {
      if (!L.leds) { continue; }
      const targets = new Set();
      for (const group of L.leds) {
        if (group.id !== from) { continue; }
        if (whole && group.member) {
          const owner = owners.get(group.member);
          if (owner?.count !== group.n) { continue; }
          group.id = owner.id;
        } else if (to !== undefined) { group.id = to; }
        targets.add(group.id);
      }
      if (L.guide && L.guide.part === from) {
        if (targets.size) { L.guide.part = targets.has(to) ? to : targets.values().next().value; }
        else if (!L.leds.length && to !== undefined) { L.guide.part = to; }
      }
    }
  }

  // "Load scene": the scenes kept in the Scene Builder, and the arrangement as it stands now. Choosing one builds
  // the effect on every set of lights at once, standing where that scene has them. A kept scene is loaded just as
  // the Scene Builder loads it, so it becomes the arrangement in use there too.
  async function loadScene(name) {
    const current = startLoad();
    if (name) {
      if (!await okToLoad(name) || !current()) { return; }
      try {
        const res = await fetch('api/builder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ load: name }) });
        if (!res.ok) { throw new Error(await res.text()); }
      } catch (err) {
        if (current()) { setStatus('That scene could not be loaded: ' + (err.message || 'the server did not answer.'), 'error'); }
        return;
      }
      host.rearranged();                                  // effects made for the whole scene are drawn again for it
      if (!current()) { return; }
    }
    if (!wz.comp) { beginRoom(); return; }                // from the wizard's first page: a new effect on that scene
    const was = !!wz.comp.room;
    let room = null;
    if (!was && wz.comp.layers.some(L => L.leds)) {
      try { room = await loadRoom(); } catch (err) {
        if (current()) { setStatus('Your scene could not be loaded. Try again in a moment.', 'error'); }
        return;
      }
      if (!current()) { return; }
      if (!room.count) { setStatus('No lights are set up yet, so there is no scene to draw on.', 'error'); return; }
      switchDrawingScope(true, room);
    }
    discardPreview();
    wz.comp.room = true;
    wz.room = room;
    fillBar(); drawTimeline(); drawInspector(); changed(!was); render();
  }

  async function sceneMenu(button) {
    const pop = barMenu(button, 'scene', 'Load scene');
    if (!pop) { return; }
    const comp = wz.comp, job = loadJob;
    let built = null;
    try { built = await (await fetch('api/builder')).json(); } catch (err) { built = null; }
    if (!comp || comp !== wz.comp || job !== loadJob) { return; }
    const use = loadScene;
    const kept = built && Array.isArray(built.saved) ? built.saved : [];
    pop.row('Current scene', !!wz.comp.room && !(built && built.current), () => use(''));
    for (const name of kept) { pop.row(name, !!wz.comp.room && built.current === name, () => use(name)); }
    pop.place();
  }

  async function save() {
    const session = wz.session;
    while (wz.saving) {
      await wz.saving;
      if (wz.session !== session || !dirty()) { return; }
    }
    $('#wz-save').disabled = $('#wz-delete').disabled = true;
    try {
      wz.saving = submit(session);
      await wz.saving;
    } finally {
      wz.saving = null;
      $('#wz-save').disabled = $('#wz-delete').disabled = false;
    }
  }

  async function submit(session) {
    const here = () => wz.session === session && !!wz.comp;
    const first = $('#wz-name').value.trim();
    if (!host.NAME_RE.test(first)) {
      setStatus('Give it a name first, using letters, numbers, spaces, - _ ( ).', 'error');
      $('#wz-name').focus();
      return;
    }
    // Names differing only in capitals are one effect, so save over the one that is there, under its own spelling.
    const typed = $('#wz-name').value.trim(), hit = host.mine().find((e) => e.name.toLowerCase() === typed.toLowerCase());
    const name = hit ? hit.name : typed;
    const same = !!hit && !!wz.entry && wz.entry.name === hit.name;
    if (hit && !same && !await ask('Replace your existing effect "' + name + '"?')) { return; }
    if (!here() || $('#wz-name').value.trim() !== typed) { return; }
    wz.comp.name = name;
    if (wz.comp.room) {                      // whole-scene effects have a category of their own
      if (!host.cats.categories.includes('Whole scene')) { host.cats.categories.push('Whole scene'); }
      if (!wz.cats.includes('Whole scene')) { wz.cats.push('Whole scene'); }
    }
    const script = scriptOf(wz.comp), submitted = json(), categories = wz.cats.slice();
    if (tooLarge(script)) { setStatus(SIZE_NOTE, 'error'); return; }
    const copyOf = wz.entry && !same ? wz.entry.name : '';
    try {
      const res = await fetch('api/my-effects/' + encodeURIComponent(name), { method: 'PUT', body: script });
      if (!res.ok) { throw new Error(await res.text()); }
    } catch (err) {
      if (here()) { setStatus('Could not save: ' + (err.message || 'the server did not answer.'), 'error'); }
      return;
    }
    let entry;
    try { entry = await host.saved(name, categories); }
    catch (err) {
      if (here()) { setStatus('Saved. Could not refresh My effects. Try again.', 'error'); }
      return;
    }
    // Undo can replace the entire composition while a request is pending.
    // A new editor session owns its own draft, even when it has the same name.
    if (!here()) { return; }
    wz.entry = entry;
    if (JSON.stringify(categories) !== JSON.stringify(wz.cats)) { host.setCats(name, wz.cats); }
    wz.clean = submitted;
    saveDraft();
    $('#wz-delete').hidden = false;
    if (dirty()) { setStatus('Saved. Newer edits are still unsaved.', 'good'); return; }
    $('#wz-name').value = name;
    const apart = wz.comp.room && wz.room && !wz.room.together;
    setStatus(copyOf ? `Saved as a new effect, "${name}". "${copyOf}" is still there too.`
      : apart ? `Saved as "${name}". Each scene has its own part of it: give them the same group on the Sync page and it plays on all of them together.`
        : `Saved to My effects as "${name}".`, 'good');
  }

  async function remove() {
    if (!wz.entry) { return; }
    const session = wz.session, entry = wz.entry, name = entry.name;
    const here = () => wz.session === session && wz.entry === entry && !!wz.comp;
    const sure = await host.confirmDelete(`the effect "${name}"`, 'It is removed from My effects and from the mobile view of every scene.');
    if (!sure || !here()) { return; }
    const submitted = json();
    const res = await fetch('api/my-effects/' + encodeURIComponent(name), { method: 'DELETE', headers: host.withPin(sure) });
    if (!res.ok) {
      const why = await res.text();
      if (here()) { setStatus('Not deleted. ' + (why || ''), 'error'); }
      return;
    }
    if (!await host.removed(entry) || !here()) { return; }
    if (json() !== submitted) {
      wz.entry = null; wz.clean = '';
      $('#wz-delete').hidden = true;
      saveDraft();
      setStatus('Deleted. Newer edits are still unsaved.', 'good');
      return;
    }
    discardPreview(host.showing());
    wz.comp = null; wz.entry = null;
    saveDraft();
    if (host.showing()) { host.showEffects(); }
  }

  // ---------- starting ----------


  const beginRoom = () => begin({ name: '', shape: 'cone', seconds: 12, base: '#000000', layers: [], room: true }, null, []);

  function begin(comp, entry, cats) {
    const unsupported = comp.layers.findIndex(L => !L || !L.type || Compose.type(L.type)?.id !== L.type);
    if (unsupported >= 0) {
      tell('This version cannot edit layer ' + (unsupported + 1) + '. The effect was left unchanged.');
      return false;
    }
    discardPreview();
    wz.mapDirty = false;
    wz.session++;
    wz.comp = clone(comp);
    if (!Compose.SHAPES.some((s) => s.id === wz.comp.shape)) { wz.comp.shape = 'cone'; }
    wz.comp.seconds = Math.max(2, Math.min(120, Number(wz.comp.seconds) || 12));
    wz.comp.base = /^#[0-9a-f]{6}$/i.test(wz.comp.base || '') ? wz.comp.base : '#000000';
    if (!entry && host.flat() && wz.comp.shape === 'cone' && !wz.comp.room) { wz.comp.shape = 'wall'; }       // a new effect for flat lights is laid out for a flat thing
    if (wz.comp.room) { wz.comp.room = true; } else { delete wz.comp.room; }
    for (const L of wz.comp.layers) {
      targeting(L, L);
      if (L.per) { L.per = true; L.gap = Math.max(0, Math.min(0.5, Number(L.gap) || 0)); } else { delete L.per; delete L.gap; }
    }
    wz.room = null; wz.live = null;
    wz.entry = entry || null;
    wz.cats = (cats || []).slice();
    wz.clean = json();
    wz.sel = wz.comp.layers.length - 1;
    wz.flat = !wz.comp.room && wz.comp.layers[wz.sel]?.type === 'paint2d';
    wz.show = 'mine';                       // the picture is always of the lights themselves
    wz.history = [wz.clean]; wz.at = 0;
    wz.anim = null; wz.t = 0; wz.viewKey = '';
    if (!wz.viewer) { wz.viewer = new TreeViewer($('#wz-view')); }
    $('#wz-start').hidden = true;
    $('#wz-edit').hidden = false;
    setPlaying(true);
    fillBar(); drawTimeline(); drawInspector(); undoButtons();
    if (!host.treeOn()) { $('#wz-tree-status').textContent = ''; }
    wz.held = false;
    $('#wz-status').textContent = 'Drawing…';
    $('#wz-status').className = '';
    render();
    return true;
  }

  // A saved effect that was made here, opened to be changed. Any "One of my effects" layers pick up the latest
  // version of the effect they use.
  async function open(entry, comp) {
    if (!begin(comp, entry, host.cats.effects[entry.name] || [])) { return; }
    wz.comp.name = entry.name;
    wz.clean = json(); wz.history = [wz.clean];
    fillBar();
    const names = host.mine().map((e) => e.name), opened = wz.comp;
    let fresh = false;
    for (const L of opened.layers) {
      if (wz.comp !== opened || wz.entry !== entry) { return; }
      if (L.type !== 'effect' || !names.includes(L.name) || L.name === entry.name) { continue; }
      if (await loadSource(L, L.name, true)) { fresh = true; }
    }
    if (fresh && wz.comp === opened && wz.entry === entry) { render(); }
  }

  function paintCards() {
    const now = performance.now();
    if (now - wz.thumbClock < 70) { return; }
    wz.thumbClock = now;
    for (const c of wz.cards) { if (c.t) { host.paintThumb(c.canvas, c.t, Math.floor(now / 1000 * c.t.fps) % c.t.frames); } }
  }

  function drawOne(comp, model, room) {
    return new Promise((resolve, reject) => {
      const w = new Worker('js/effect-worker.js');
      const giveUp = setTimeout(() => { w.terminate(); reject(new Error('too slow')); }, 20000);
      w.onmessage = (e) => {
        clearTimeout(giveUp); w.terminate();
        if (e.data.type === 'error') { reject(new Error(e.data.message)); return; }
        resolve({ fps: e.data.fps, frameCount: e.data.frameCount, ledCount: e.data.ledCount, data: new Uint8Array(e.data.data) });
      };
      w.onerror = (e) => { clearTimeout(giveUp); w.terminate(); reject(new Error(e.message)); };
      const source = room || model || host.layout(), coords = room?.coords || model?.coords || host.coords();
      w.postMessage({ script: scriptOf(comp), coords, maxFrameRate: source.playbackFps || 12, movieCapacity: room ? room.capacity : host.capacity(), liveFps: source.playbackFps,
        profile: room ? room.profile : model ? 'rgb' : host.profile(), overrides: null,
        parts: room ? partsFor(room) : null, ...deviceData(source) });
    });
  }

  // The first screen: choose what to start from.
  async function showStart() {
    wz.fitUI?.dispose();
    wz.fitUI = null;
    wz.planeUI?.dispose?.();
    wz.planeUI = null;
    wz.inspected = null;
    discardPreview();
    wz.comp = null; wz.entry = null;
    $('#wz-start').hidden = false;
    $('#wz-edit').hidden = true;
    $('#wz-import-note').textContent = '';
    const grid = $('#wz-starters'), job = ++wz.startJob, draft = readDraft();
    grid.textContent = '';
    wz.cards = [];
    const list = STARTERS.map((s) => ({ name: s.name, about: s.about, comp: s.comp, go: () => begin(Object.assign({ name: '' }, s.comp), null, [], Compose.shape(s.comp.shape).lay === 'cone' ? 'mine' : 'shape') }));
    if (draft) {
      const entry = draft.entry ? host.mine().find((e) => e.name === draft.entry) : null;
      list.unshift({ name: draft.comp.name || 'Unsaved effect', about: 'Carry on where you left off.', comp: draft.comp, tag: 'Not saved yet', go: () => {
        if (!begin(draft.comp, entry, draft.cats || [])) { return; }
        wz.clean = '';                                    // still unsaved work
        saveDraft();
      } });
    }
    for (const s of list) {
      const canvas = el('canvas', { width: 220, height: 206 });
      const card = el('button', { type: 'button', className: 'card wz-start-card' }, canvas,
        el('span', { className: 'card-body' }, el('span', { className: 'card-name' }, el('span', { textContent: s.name })), el('span', { className: 'card-meta', textContent: s.about, title: s.about })));
      if (s.tag) { card.append(el('span', { className: 'wz-tag', textContent: s.tag })); }
      card.addEventListener('click', s.go);
      grid.append(card);
      wz.cards.push({ canvas, comp: s.comp, t: null });
    }
    for (const c of wz.cards.slice()) {
      if (job !== wz.startJob || wz.comp) { return; }
      if (!c.comp.layers.length && /^#0{6}$/.test(c.comp.base)) { continue; }
      try {
        const room = c.comp.room ? await loadRoom() : null;
        if (job !== wz.startJob || wz.comp) { return; }
        if (room && !room.count) { continue; }
        const coords = room ? room.coords : host.coords();
        const a = await drawOne(c.comp, null, room);
        c.t = host.previewOf(a, coords);
      } catch (err) { /* the card simply stays dark */ }
    }
  }

  // ---------- sharing: an effect as a file ----------
  // Export writes the effect on screen to a small file; Import (on the start screen) opens such a file as a new,
  // unsaved effect. Nothing in a file is trusted: tidy() rebuilds the effect from the kinds of layer, colors and
  // settings this version knows, and drops everything else. Script layers cannot be checked that way, so the
  // import asks about them; whatever is let in still runs locked down (see effect-worker.js).

  function tidy(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.layers)) { return null; }
    const num = (v, lo, hi, def) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def; };
    const plain = (v, def) => String(v || '').replace(/[^A-Za-z0-9 _\-()']/g, '').trim().slice(0, 60) || def;
    const comp = {
      name: plain(raw.name, ''),
      shape: Compose.SHAPES.some((s) => s.id === raw.shape) ? raw.shape : 'cone',
      seconds: Math.round(num(raw.seconds, 2, 120, 12)),
      base: HEX.test(raw.base || '') ? String(raw.base).toLowerCase() : '#000000',
      layers: []
    };
    if (raw.room) { comp.room = true; }
    let bytes = 0;
    for (const L of raw.layers) {
      const ty = L && typeof L === 'object' ? Compose.type(L.type) : null;
      if (!ty || ty.id !== L.type) { throw new Error('Unsupported layer ' + (comp.layers.length + 1) + '. Import cancelled.'); }
      const out = Compose.newLayer(ty.id);
      targeting(L, out);
      out.start = +num(L.start, 0, 1 - MIN_LENGTH, 0).toFixed(4);
      out.end = +Math.max(out.start + MIN_LENGTH, num(L.end, 0, 1, 1)).toFixed(4);
      out.fade = +num(L.fade, 0, 0.5, 0.04).toFixed(4);
      out.opacity = +num(L.opacity, 0, 1, 1).toFixed(2);
      out.blend = Compose.BLENDS.some((b) => b.id === L.blend) ? L.blend : 'normal';
      if (L.hidden) { out.hidden = true; }
      if (L.per && ty.id !== 'effect') { out.per = true; out.gap = +num(L.gap, 0, 0.5, 0).toFixed(4); }
      for (const c of ty.colors) {
        const v = (L.colors || {})[c.key];
        if (typeof v === 'string' && HEX.test(v)) { out.colors[c.key] = v.toLowerCase(); }
      }
      for (const p of ty.params) {
        const v = (L.p || {})[p.key];
        if (v === undefined || v === null) { continue; }
        out.p[p.key] = p.kind === 'toggle' ? !!v : p.kind === 'select' ? Math.round(num(v, 0, p.options.length - 1, p.def)) : num(v, p.min, p.max, p.def);
      }
      if (ty.id === 'effect') {
        if (typeof L.src !== 'string' || !L.src.trim()) { throw new Error('Missing effect script. Import cancelled.'); }
        out.src = L.src;
        out.name = plain(L.name, 'Effect');
      }
      // Bound expansion of abbreviated input as each layer gains its defaults.
      bytes += JSON.stringify(out).length;
      if (bytes > 280 * 1024) { throw new Error(SIZE_NOTE); }
      comp.layers.push(out);
    }
    if (tooLarge(scriptOf(comp))) { throw new Error(SIZE_NOTE); }
    return comp;
  }

  function exportEffect() {
    const name = ($('#wz-name').value.trim().replace(/[^A-Za-z0-9 _\-()']/g, '') || 'My effect').slice(0, 60);
    const file = { app: 'LED Studio', kind: 'effect', version: 1, name, composition: Object.assign({}, wz.comp, { name }) };
    if (tooLarge(scriptOf(file.composition))) { setStatus(SIZE_NOTE, 'error'); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
    const a = el('a', { href: url, download: name + '.effect.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus(`Exported as "${name}.effect.json". Send that file to share this effect.`, 'good');
  }

  // A file may carry "One of my effects" layers, which are script. Asks what to do with them:
  // resolves 'all', 'without' (leave those layers out), or null (do not import).
  function askAboutScript(names) {
    return new Promise((resolve) => {
      const cancel = el('button', { type: 'button', textContent: 'Cancel' });
      const without = el('button', { type: 'button', textContent: names.length === 1 ? 'Leave that layer out' : 'Leave those layers out' });
      const all = el('button', { type: 'button', className: 'primary', textContent: 'Import everything' });
      const card = el('div', { className: 'dialog-card wz-ask' }, el('h2', { textContent: 'This effect includes script', tabIndex: -1 }),
        el('p', { textContent: `${names.length === 1 ? 'One of its layers is' : names.length + ' of its layers are'} made from another effect (${names.join(', ')}), which is a script. Scripts are run shut away from everything else: they can draw on your lights, but cannot reach this server, your network or the internet. Leave ${names.length === 1 ? 'it' : 'them'} out if you would rather not run someone else's script at all.` }),
        el('div', { className: 'dialog-buttons' }, cancel, without, all));
      const root = el('div', { className: 'dialog' }, card);
      root.setAttribute('role', 'alertdialog');
      root.setAttribute('aria-modal', 'true');
      const done = (answer) => { root.remove(); document.removeEventListener('keydown', onKey); resolve(answer); };
      const onKey = (e) => { if (e.key === 'Escape') { done(null); } };
      cancel.addEventListener('click', () => done(null));
      without.addEventListener('click', () => done('without'));
      all.addEventListener('click', () => done('all'));
      root.addEventListener('click', (e) => { if (e.target === root) { done(null); } });
      document.addEventListener('keydown', onKey);
      document.body.append(root);
      cancel.focus();
    });
  }

  async function importEffect(file) {
    const current = startLoad();
    const note = $('#wz-import-note');
    const say = (text, bad) => { note.textContent = text; note.className = bad ? 'bad' : ''; };
    say('');
    if (!file) { return; }
    if (file.size > 2 * 1024 * 1024) { say(`"${file.name}" is too large to be an effect.`, true); return; }
    let raw = null;
    try {
      const text = await file.text();
      if (!current()) { return; }
      try {
        const data = JSON.parse(text);
        raw = data && data.composition ? Object.assign({ name: data.name }, data.composition) : data;
      } catch (err) { raw = compositionOf(text); }                // a saved wizard effect's own .js file works too
    } catch (err) {
      if (current()) { say(`"${file.name}" could not be read.`, true); }
      return;
    }
    let comp;
    try { comp = tidy(raw); }
    catch (err) { say(err.message, true); return; }
    if (!comp) { say(`"${file.name}" is not an effect exported from the Effect Wizard.`, true); return; }
    const scripts = comp.layers.filter((L) => L.type === 'effect');
    if (scripts.length) {
      const answer = await askAboutScript(scripts.map((L) => L.name));
      if (!answer || !current()) { return; }
      if (answer === 'without') { comp.layers = comp.layers.filter((L) => L.type !== 'effect'); }
    }
    if (!begin(comp, null, [])) { return; }
    wz.clean = '';                                                // it is not in My effects until it is saved
    saveDraft();
    setStatus(`Imported${comp.name ? ' "' + comp.name + '"' : ''}. Press Save to keep it in My effects.`, 'good');
  }

  async function leaveToStart() {
    if (dirty() && !await ask('Leave this effect? It has changes that are not saved.', { save: async () => { await save(); return !dirty(); } })) { return; }
    wz.comp = null;
    saveDraft();
    showStart();
  }

  function bind() {
    if (wz.bound) { return; }
    wz.bound = true;
    $('#wz-shape').addEventListener('click', (e) => shapeMenu(e.currentTarget));
    $('#wz-scene').addEventListener('click', (e) => sceneMenu(e.currentTarget));
    $('#wz-room').addEventListener('click', beginRoom);
    $('#wz-draw-start').addEventListener('click', () => {
      begin({name: '', shape: 'wall', seconds: 12, base: '#000000', layers: []}, null, []);
      drawing();
    });
    $('#wz-draw').addEventListener('click', () => drawing());
    $('#wz-guide').addEventListener('click', () => {
      wz.flat = !wz.flat;
      previewGuide(wz.comp.layers[wz.sel]?.guide);
    });
    $('#wz-name').addEventListener('input', () => { wz.comp.name = $('#wz-name').value.trim(); changed(); });
    $('#wz-seconds').addEventListener('change', () => {
      const v = Math.max(2, Math.min(120, Math.round(Number($('#wz-seconds').value) || 12)));
      $('#wz-seconds').value = v;
      wz.comp.seconds = v;
      drawTimeline(); drawInspector(); changed(true);
    });
    $('#wz-play').addEventListener('click', () => setPlaying(!wz.playing));
    $('#wz-rotate').addEventListener('change', () => {
      wz.rotate = $('#wz-rotate').checked;
      if (wz.viewer) { wz.viewer.setOption('autoRotate', wz.rotate); }
    });
    $('#wz-add').addEventListener('click', addLayer);
    $('#wz-dup').addEventListener('click', () => { if (wz.comp.layers[wz.sel]) { copyLayer(wz.sel); } });
    $('#wz-cat').addEventListener('click', (e) => catMenu(e.currentTarget));

    // The bar along the top of the timeline is dragged to make the timeline taller (more layers in view) or
    // shorter (more room for the picture). The height is remembered on this device.
    const grip = $('#wz-grip'), tl = $('#wz-timeline');
    const setHeight = (px, keep) => {
      if (!px) { tl.style.height = ''; tl.classList.remove('sized'); }
      else {
        const most = Math.max(170, $('#wz-body').clientHeight - 150);        // always leave some of the picture
        tl.style.height = Math.round(Math.max(150, Math.min(most, px))) + 'px';
        tl.classList.add('sized');
      }
      if (keep) { try { if (px) { localStorage.setItem('led-wizard-timeline', tl.style.height); } else { localStorage.removeItem('led-wizard-timeline'); } } catch (err) { /* it still works for this visit */ } }
    };
    try { setHeight(parseInt(localStorage.getItem('led-wizard-timeline'), 10) || 0, false); } catch (err) { /* the usual height */ }
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) { return; }
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('on');
      const y0 = e.clientY, h0 = tl.getBoundingClientRect().height;
      const move = (ev) => setHeight(h0 + (y0 - ev.clientY), false);
      const done = () => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', done); grip.removeEventListener('pointercancel', done);
        grip.classList.remove('on');
        setHeight(tl.getBoundingClientRect().height, true);
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', done); grip.addEventListener('pointercancel', done);
    });
    grip.addEventListener('dblclick', () => setHeight(0, true));
    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') { return; }
      e.preventDefault();
      setHeight(tl.getBoundingClientRect().height + (e.key === 'ArrowUp' ? 30 : -30), true);
    });
    window.addEventListener('resize', () => { if (tl.classList.contains('sized')) { setHeight(parseInt(tl.style.height, 10), false); } });
    $('#wz-undo').addEventListener('click', () => step(-1));
    $('#wz-redo').addEventListener('click', () => step(1));
    $('#wz-new').addEventListener('click', leaveToStart);
    $('#wz-save').addEventListener('click', save);
    $('#wz-delete').addEventListener('click', remove);
    $('#wz-export').addEventListener('click', exportEffect);
    $('#wz-import').addEventListener('click', () => $('#wz-import-file').click());
    $('#wz-import-file').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; importEffect(file).catch(() => { const n = $('#wz-import-note'); n.textContent = 'That file could not be imported.'; n.className = 'bad'; }); });
    // a file dropped on the start screen is imported too
    $('#wz-start').addEventListener('dragover', (e) => { e.preventDefault(); });
    $('#wz-start').addEventListener('drop', (e) => { e.preventDefault(); importEffect(e.dataTransfer.files[0]).catch(() => { const n = $('#wz-import-note'); n.textContent = 'That file could not be imported.'; n.className = 'bad'; }); });
    $('#wz-tree').addEventListener('click', () => {
      if (host.treeOn()) { host.treeStop(); return; }
      if (wz.comp && wz.comp.room && wz.room && wz.anim && !wz.live) {
        host.treeSay('These lights are not part of this scene, so there is nothing of it to show on them.');
        return;
      }
      host.treeStart();
    });
    document.addEventListener('keydown', (e) => {
      if (!host.showing() || !wz.comp || document.querySelector('.dialog, .draw-pad')) { return; }
      if (e.key === 'Escape' && document.querySelector('.wz-pop')) { return; }
      if (e.key === 'Escape' && wz.planeUI?.active) { wz.planeUI.close(); return; }
      if (e.key === 'Escape' && wz.fitUI?.active) { wz.fitUI.close(); return; }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !['range', 'checkbox', 'color'].includes(document.activeElement.type);
      if ((e.ctrlKey || e.metaKey) && !typing && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
        e.preventDefault();
        step(e.key === 'y' || e.shiftKey ? 1 : -1);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    });
  }

  return {
    // The sidebar's "Effect Wizard": carry on with what is open, or choose where to start.
    shown() {
      bind();
      if (!wz.comp) { showStart(); }
      else if (wz.comp.room) {
        // The Scene Builder may have moved things since the editor was open.
        wz.room = wz.anim = wz.live = null;
        render();
      } else if (wz.mapDirty) {
        wz.mapDirty = false;
        drawTimeline(); drawInspector(); render();
      }
    },
    roomChanged() {
      if (wz.comp?.room) { this.mapChanged(); }
      else if (!wz.comp && readDraft()?.comp.room) { showStart(); }
    },
    mapChanged() {
      if (!wz.comp) { return; }
      discardPreview();
      wz.fitUI?.dispose();
      wz.fitUI = null;
      wz.planeUI?.dispose?.();
      wz.planeUI = null;
      wz.viewKey = '';
      wz.room = null;
      wz.mapDirty = true;
      if (host.showing()) { this.shown(); }
    },
    open(entry, comp) { bind(); return open(entry, comp); },
    tick,
    dirty,
    togglePlay() { if (wz.comp) { setPlaying(!wz.playing); } },
    liveAnim: () => (!wz.comp || !wz.anim ? null : wz.comp.room ? wz.live : wz.anim.real ? wz.anim : null),      // what to show on the real lights
    current: () => wz.entry,
    save: async () => { await save(); return !dirty(); },         // for a question elsewhere about leaving this effect unsaved
    // Changing the scene to work on loads the page again. hold() is the effect being edited, to be handed back
    // to resume() afterwards so the work carries on where it was.
    loadScene,
    hold: () => (wz.comp ? { comp: wz.comp, entry: wz.entry ? wz.entry.name : '', cats: wz.cats, dirty: dirty() } : null),
    resume(held) {
      bind();
      const entry = held.entry ? host.mine().find((e) => e.name === held.entry) : null;
      if (!held.dirty && entry) { return open(entry, held.comp); }
      if (!begin(held.comp, entry, held.cats || [])) { return null; }
      if (held.dirty) { wz.clean = ''; saveDraft(); }          // still unsaved work
      return null;
    }
  };
}
