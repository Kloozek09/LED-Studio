// The mobile view's "Map the lights with this phone's camera".
//
// The chosen device or scene flashes a short code; the phone films it; from the film it is worked out where every
// part of every light is (studio/js/mapper.js, which the server also hands out as /mapper.js). One film ("pass")
// makes a flat map, enough for lights on a wall or along the eaves. Further passes add to it: each keeps every
// light already found where it is and adds only those not found yet, so a light of an odd shape, or one partly
// behind something, is filmed from wherever shows the rest. Passes from three or more places round the lights
// also make a map in 3D. A device pass replaces just its part of the scene's map. LED Studio keeps the old map.
//
// The film is taken by the phone itself, as a recording (MediaRecorder: the phone's own encoder, at the camera's
// own rate, with nothing done to each frame by this page while it runs). Only when the flashing is over is the
// recording played back, frame by frame at whatever pace the phone manages, and its frames read. (Taking each
// frame out of the live camera through a canvas, as this did at first, holds a camera that films sixty frames a
// second down to five when the phone is warm: that is the fallback now, for a browser that cannot record.)
//
// The film itself is never kept. The recording is held in the phone's memory until it has been read, which is the
// moment the flashing stops, and then let go: what is kept of a pass is where each light was found, in numbers.
// No picture of it is kept or sent anywhere (keepPass); the one shown after a pass is gone with the next screen.
//
// A browser lets a page use the camera only over a secure connection, so this needs the server's secure port
// (server.py, secure.py); from the ordinary address it says where to go instead.
//
// (Fetched afresh with this file every time the mapping screen is opened, by the mark the page puts on this file's
// address: a phone's mobile view stays open for days, and would otherwise go on mapping with whatever it loaded
// when it was first opened, whatever has been put right since.)
const FRESH = new URL(import.meta.url).search;
const { flashPlan, readFilm, packFrame, stackViews, checkViews, solve3d, toLayout, fillGaps } = await import('./mapper.js' + FRESH);
// Which mapper this is: sent with every pass's data, so that nobody has to guess which one a phone was running.
const BUILD = '12 Dec, algorithm 2d, playback retry';

const el = (tag, props, ...kids) => {
  const node = document.createElement(tag);
  Object.assign(node, props || {});
  for (const k of kids) { if (k !== null && k !== undefined && k !== false) { node.append(k); } }
  return node;
};
const STYLE = `
  #map-sheet { position: fixed; inset: 0; z-index: 30; background: var(--scrim); display: flex; align-items: flex-end; justify-content: center; }
  #map-sheet header { display: flex; align-items: center; gap: 10px; }
  #map-sheet header h2 { flex: 1; white-space: normal; overflow-wrap: anywhere; }
  #map-sheet .tabs { grid-template-columns: 1fr 1fr; }
  #map-sheet .map-choice { display: flex; align-items: center; gap: 12px; width: 100%; padding: 15px 16px; margin-top: 9px; border-radius: 16px; background: var(--panel); border: 1px solid var(--line); text-align: left; }
  #map-sheet .map-choice:active { background: var(--accent-soft); }
  #map-sheet .map-choice span { flex: 1; font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
  #map-sheet .map-choice small { display: block; margin-top: 4px; color: var(--muted); font-size: 13px; font-weight: 400; }
  #map-sheet .map-choice::after { content: ''; width: 8px; height: 8px; border: solid var(--accent-text); border-width: 2px 2px 0 0; transform: rotate(45deg); }
  #map-sheet p { margin: 10px 4px; font-size: 14.5px; line-height: 1.45; overflow-wrap: anywhere; }
  #map-sheet p.map-kept { font-weight: 700; }
  #map-sheet p.map-said { color: #fbbf24; }
  :root[data-theme="light"] #map-sheet p.map-said { color: #a16207; }
  #map-sheet .map-stage { position: relative; background: #05070d; border-radius: 18px; overflow: hidden; margin: 12px 0; }
  #map-sheet .map-stage[hidden], #map-sheet .map-over[hidden], #map-sheet .map-bar[hidden] { display: none; }
  #map-sheet .sheet { max-height: 100dvh; height: 100dvh; max-width: 760px; border-radius: 0; padding-top: max(10px, env(safe-area-inset-top)); }
  #map-sheet .map-stage video, #map-sheet .map-stage canvas { display: block; width: 100%; height: auto; max-height: 66dvh; object-fit: contain; touch-action: none; }
  #map-sheet .sheet.map-filming .map-stage video, #map-sheet .sheet.map-filming .map-stage canvas { max-height: 84dvh; }
  #map-sheet .map-count { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-size: min(46vw, 260px); font-weight: 800; line-height: 1; text-shadow: 0 4px 28px rgba(0, 0, 0, .75); pointer-events: none; }
  #map-sheet .map-count[hidden] { display: none; }
  #map-sheet .sheet.map-start { display: flex; flex-direction: column; }
  #map-sheet .sheet.map-start > div:last-child { margin: auto 0; }
  #map-sheet .map-level { display: flex; align-items: center; gap: 14px; margin: 4px 4px 12px; font-size: 15px; font-weight: 600; }
  #map-sheet .map-level input { flex: 1; height: 34px; }
  #map-sheet .map-level span { min-width: 3.2em; text-align: right; }
  #map-sheet .map-clip { width: 46%; margin: 12px auto; }
  #map-sheet .map-clip video { max-height: 40dvh; }
  #map-sheet .map-over { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 14px; background: rgba(5, 7, 13, .72); color: #fff; font-size: 14.5px; font-weight: 600; }
  #map-sheet .map-bar { height: 4px; background: rgba(255, 255, 255, .25); border-radius: 2px; margin-top: 8px; overflow: hidden; }
  #map-sheet .map-bar i { display: block; height: 100%; width: 0; background: #34d399; }
  #map-sheet .map-bad { color: var(--bad, #f87171); }
  #map-sheet .map-warn { color: var(--warn, #fbbf24); font-size: 13px; }
  #map-sheet .ghost + .primary, #map-sheet .primary + .ghost, #map-sheet .primary + .primary { margin-top: 8px; }
  #map-sheet .map-wire { display: block; width: 100%; height: 14px; border-radius: 7px; margin: 10px 0 6px; }
  #map-sheet .map-key { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0 4px 8px; font-size: 13px; }
  #map-sheet .map-key i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; }
  #map-sheet a.primary { text-align: center; text-decoration: none; box-sizing: border-box; }
`;

let open = null;                // the mapper that is showing, if any

export async function openMapper(resume = '') {
  if (open || document.getElementById('map-sheet')) { return; }
  // (this file's own styles, in place of any an earlier copy of it left)
  const old = document.getElementById('map-style');
  if (old) { old.remove(); }
  document.head.append(el('style', { id: 'map-style', textContent: STYLE }));
  const m = open = { about: null, secure: null, takes: [], stream: null, video: null, alive: true, long: 480,
    memo: new Map(), stamps: 0, session: Math.random().toString(36).slice(2, 10) };
  // The camera's picture has a place of its own in the sheet, shown or hidden but never taken out of the page: a
  // phone stops a video that leaves the page, and it stays stopped (frozen on its last picture) when put back.
  m.top = el('div'); m.body = el('div');
  m.noteText = el('span'); m.bar = el('i'); m.barBox = el('div', { className: 'map-bar' }, m.bar);
  m.note = el('div', { className: 'map-over', hidden: true }, m.noteText, m.barBox);
  m.count = el('div', { className: 'map-count', hidden: true });     // the 3, 2, 1 before a pass, large over the picture
  m.cam = el('div', { className: 'map-stage', hidden: true }, m.count, m.note);
  m.title = el('h2', { id: 'map-title', textContent: 'Map lights', tabIndex: -1 });
  const closer = el('button', { type: 'button', className: 'closer' });
  closer.setAttribute('aria-label', 'Close');
  closer.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  closer.addEventListener('click', () => close(m));
  m.root = el('div', { id: 'map-sheet' }, el('div', { className: 'sheet' }, el('header', {}, m.title, closer), m.top, m.cam, m.body));
  m.root.setAttribute('role', 'dialog');
  m.root.setAttribute('aria-modal', 'true');
  m.root.setAttribute('aria-labelledby', 'map-title');
  document.body.append(m.root);
  document.body.style.overflow = 'hidden';
  show(m, [el('p', { className: 'hint', textContent: 'Asking the server about the lights…' })]);
  try {
    const asked = await fetch('api/map/targets');
    if (asked.status === 401) { location.reload(); return; }       // the PIN is wanted again: the reload shows the keypad
    if (!asked.ok) { throw new Error(); }
    const [targets, secure] = await Promise.all([asked.json(), fetch('api/secure').then((r) => r.json()).catch(() => ({ port: 0 }))]);
    m.secure = secure;
    m.scenes = targets.scenes.filter((s) => s.devices.length > 1);
    // Device passes number their parts from zero, even for the last device in a scene.
    m.devices = targets.scenes.flatMap((s) => s.devices.map((d, i) => ({
      ...d, scene: s.scene, revision: s.revision, group: s.name, partial: s.devices.length > 1, devices: [{ ...d, first: 0 }],
      name: s.devices.some((other, j) => j !== i && other.name === d.name) ? d.name + ' (' + (i + 1) + ')' : d.name
    })));
  } catch (err) {
    show(m, [el('p', { className: 'map-bad', textContent: 'The server did not answer. Close this and try again.' })]);
    return;
  }
  if (!m.alive) { return; }
  const choice = resume && [...m.devices, ...m.scenes].find((a) => a.target === resume);
  if (choice) { choose(m, choice); } else { picker(m, !!resume); }
}

function picker(m, changed = false) {
  m.title.textContent = 'Map lights';
  const tabs = el('div', { className: 'tabs' }), list = el('div', { id: 'map-options' });
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'What to map');
  list.setAttribute('role', 'tabpanel');
  function select(index) {
    m.tab = index;
    for (const [i, tab] of Array.from(tabs.children).entries()) {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    }
    list.setAttribute('aria-labelledby', tabs.children[index].id);
    list.textContent = '';
    const options = index ? m.scenes : m.devices;
    if (!options.length) {
      list.append(el('p', { className: 'hint', textContent: index ? 'Scenes with two or more devices appear here.' : 'Set up your lights in LED Studio first.' }));
    }
    for (const [position, a] of options.entries()) {
      const detail = index ? a.devices.length + ' devices' : a.group;
      const label = el('span', { textContent: a.name }, el('small', { textContent: detail + ' · ' + a.leds + (a.leds === 1 ? ' light' : ' lights') }));
      const row = el('button', { type: 'button', id: 'map-choice-' + index + '-' + position, className: 'map-choice' }, label);
      row.addEventListener('click', () => choose(m, a));
      list.append(row);
    }
  }
  for (const [i, name] of ['Devices', 'Scenes'].entries()) {
    const tab = el('button', { type: 'button', id: 'map-tab-' + i, textContent: name });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', list.id);
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', (ev) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) { return; }
      ev.preventDefault();
      select(ev.key === 'Home' ? 0 : ev.key === 'End' ? 1 : 1 - i);
      tabs.children[m.tab].focus();
    });
    tabs.append(tab);
  }
  select(m.tab || 0);
  show(m, [tabs, changed && el('p', { className: 'map-warn', textContent: 'The setup changed. Choose the lights again.' }), list]);
  tabs.children[m.tab].focus();
}

function choose(m, choice) {
  m.about = choice;
  m.tab = choice.devices.length > 1 ? 1 : 0;
  m.title.textContent = 'Map ' + choice.name;
  start(m);
  m.root.firstChild.scrollTop = 0;
  m.title.focus();
}

function close(m) {
  m.alive = false;
  m.opening?.abort();
  if (m.capture) { m.capture.abort(); }
  stopCamera(m);
  // (the lights are given back: now, and once more in a moment in case something was still on its way to them)
  if (m.touched) {
    giveBack(m);
    setTimeout(() => { if (!document.getElementById('map-sheet')) { giveBack(m); } }, 2000);
  }
  m.root.remove();
  document.body.style.overflow = '';
  open = null;
}

// Replaces what the sheet shows. parts: what to show, in order, CAM standing for the camera's picture (left out,
// the picture is hidden). buttons: [label, handler, 'primary' | 'ghost', disabled]
const CAM = { camera: true };
function show(m, parts, buttons = []) {
  const at = parts.indexOf(CAM);
  m.top.textContent = ''; m.body.textContent = '';
  m.top.append(...(at < 0 ? parts : parts.slice(0, at)).filter(Boolean));
  m.body.append(...(at < 0 ? [] : parts.slice(at + 1)).filter(Boolean));
  m.cam.hidden = at < 0;
  m.count.hidden = true;
  m.root.firstChild.classList.toggle('map-filming', false);
  m.root.firstChild.classList.remove('map-start');
  camNote(m, '');
  if (at >= 0 && m.video && m.video.paused) { m.video.play().catch(() => {}); }
  // One tap, one action. A button takes a single tap (the screen it leads to has its own buttons), and none in
  // the first moment it is on the screen: the second tap of a quick double would otherwise land on whichever
  // button the first tap put where the old one was.
  const shownAt = performance.now(), made = [];
  for (const [label, handler, kind, disabled] of buttons.filter(Boolean)) {
    const b = el('button', { type: 'button', textContent: label, className: kind || 'ghost', disabled: !!disabled });
    b.addEventListener('click', () => {
      if (performance.now() - shownAt < 350 || made.some((other) => other.dataset.taken)) { return; }
      b.dataset.taken = '1';
      handler();
    });
    made.push(b);
    m.body.append(b);
  }
}
// Words over the bottom of the camera's picture ('' for none), with a bar that fills if asked for.
function camNote(m, text, bar) {
  m.note.hidden = !text;
  m.noteText.textContent = text || '';
  m.barBox.hidden = !bar;
  m.bar.style.width = '0';
}
const giveBack = (m) => post(m, 'api/map/flash', { stop: true }).catch(() => {});
const post = async (m, path, body) => {
  if (!m.alive && !body.stop) { throw new Error('Mapping closed.'); }
  const lighting = path === 'api/map/show' || path === 'api/map/flash';
  if (lighting) { m.touched = true; }
  const headers = { 'Content-Type': 'application/json', 'X-Scene': m.about.scene, 'X-Map-Target': m.about.target };
  if (path === 'api/map/save') { headers['X-Map-Mark'] = m.about.revision; }
  const controller = new AbortController();
  const signal = lighting && !body.stop && m.capture ? m.capture.signal : null;
  const request = async () => {
    const res = await fetch(path, { method: 'POST', headers, signal: controller.signal,
      body: JSON.stringify(lighting ? { ...body, session: m.session } : body) });
    if (res.status === 401) { location.reload(); }
    const said = await res.json();
    if (!res.ok) { throw new Error(said.error || 'The server did not answer.'); }
    return said;
  };
  // Bound the whole lighting command, including a response body that stops arriving.
  // Never retry a flash automatically. It might already have started on the server.
  if (!lighting) { return request(); }
  let timer, cancel;
  const limit = new Promise((_, reject) => {
    const fail = (message) => { reject(new Error(message)); controller.abort(); };
    cancel = () => fail('Mapping closed.');
    timer = setTimeout(() => fail('The lights did not answer in time. Check the connection and retry.'), 20000);
    if (signal) { signal.addEventListener('abort', cancel, { once: true }); }
  });
  try {
    if (signal && signal.aborted) { throw new Error('Mapping closed.'); }
    return await Promise.race([limit, request()]);
  } finally {
    clearTimeout(timer);
    if (signal) { signal.removeEventListener('abort', cancel); }
  }
};
const wait = (seconds) => new Promise((ok) => setTimeout(ok, seconds * 1000));

// ---------- before filming ----------

function start(m) {
  const a = m.about;
  const dark = a.devices.find((d) => d.slots && !d.parts);
  if (dark) {
    show(m, [el('p', { textContent: 'All LEDs on ' + dark.name + ' are excluded. Restore some LEDs or choose another device.' })],
      [['Choose lights', () => picker(m), 'primary']]);
    return;
  }
  if (!a.parts) {
    show(m, [el('p', { textContent: 'The lights have not been set up yet. Set them up in LED Studio on a computer first.' })]);
    return;
  }
  // The lights flash in colors (three bits of each light's number to a step: a third the length of white, and that
  // much less time for a hand to drift). How bright is the person's to set, on a screen of its own (brightness).
  m.color = true;
  if (m.level === undefined) { let kept = 0; try { kept = Number(localStorage.getItem('led-map-level')) || 0; } catch (err) { /* private browsing */ } m.level = kept >= 0.05 && kept <= 1 ? kept : 1; }
  m.plan = flashPlan(a.parts, { color: true });
  const seconds = Math.ceil(m.plan.seconds + 2);
  m.word = a.parts === a.leds ? 'lights' : 'groups of lights';      // what one part is, in words
  const canFilm = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  const what = a.devices.length === 1 ? a.group : `${a.devices.length} devices`;
  const intro = [
    el('p', { textContent: `${what} · ${a.parts} ${m.word}. About ${seconds} seconds a pass.` })
  ];
  if (a.partial) { intro.push(el('p', { className: 'hint', textContent: 'Only this device will be remapped. The other devices will stay in place.' })); }
  const change = ['Change selection', () => picker(m), 'ghost'];
  const bright = ['Mapping brightness', () => brightness(m), 'ghost'];
  if (canFilm) {
    intro.push(el('p', { className: 'map-kept', textContent: 'No footage is shared or saved. Once a map is complete the program processes the data and the footage is deleted, everything is processed locally on your own phone and server.' }));
    show(m, intro, [['Begin mapping', () => camera(m), 'primary'], bright, change]);
    m.root.firstChild.classList.add('map-start');                    // (its buttons in the middle of the screen, in reach of a thumb)
    return;
  }
  // Not a secure page: the browser will not hand over the camera here. Say so, and offer the way to where it will:
  // Only a choice still present on the secure page can be resumed.
  const port = m.secure && m.secure.port, there = port ? `https://${location.hostname}:${port}${location.pathname}#map=${a.target}` : '';
  if (m.secure && m.secure.secure) {                              // (already on the secure address: it is the browser that has no camera to give)
    show(m, [el('p', { className: 'map-bad', textContent: 'This browser does not give pages the camera. Open this address in the phone\'s own browser.' })], [change]);
  } else if (!there) {
    show(m, [el('p', { className: 'map-bad', textContent: 'No secure port is open on this server, so the camera cannot be used.' })], [change]);
  } else {
    show(m, [el('p', { className: 'map-said', textContent: 'Mapping requires the camera and the camera requires a secure https connection. This address is only required for mapping. A message will appear on your browser stating the connection is insecure and you must manually advance past that point.' })],
      [['Ok', () => { location.href = there; }, 'primary'], change]);
  }
  m.root.firstChild.classList.add('map-start');
}

// Some browsers leave play() pending when the page is backgrounded. A playing promise
// alone isn't enough either. Wait for an actual picture before starting the flash.
export function cameraFrame(video, signal) {
  return new Promise((resolve, reject) => {
    let ended = false;
    const finish = (error) => {
      if (ended) { return; }
      ended = true;
      clearTimeout(timer); clearInterval(check);
      signal?.removeEventListener('abort', cancel);
      video.removeEventListener('error', fail);
      if (error) { reject(error); } else { resolve(); }
    };
    const fail = () => finish(Object.assign(new Error('The camera did not give a picture. Try again.'), { camera: true }));
    const cancel = () => finish(new Error('Mapping closed.'));
    const ready = () => { if (!video.paused && video.readyState >= 2 && video.videoWidth && video.videoHeight) { finish(); } };
    const timer = setTimeout(fail, 8000), check = setInterval(ready, 100);
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort', cancel);
    video.addEventListener('error', fail);
    try {
      if (video.paused) { Promise.resolve(video.play()).then(ready, fail); }
      ready();
    } catch (err) { fail(); }
  });
}

export function openCamera(signal) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err, stream) => {
      // A permission prompt cannot be dismissed by the page. Release a late grant too.
      if (done) { stream?.getTracks().forEach(t => t.stop()); return; }
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (err) { reject(err); } else { resolve(stream); }
    };
    const cancel = () => finish(new Error('Camera request closed.'));
    const timer = setTimeout(cancel, 45000);
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener('abort', cancel);
    try {
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        .then(stream => finish(null, stream), err => finish(err));
    } catch (err) { finish(err); }
  });
}

// Starts the camera, if it is not started. Says so on the screen if it cannot be. Returns whether it is running.
async function startCamera(m) {
  if (m.video) { return true; }
  show(m, [el('p', { className: 'hint', textContent: 'Starting the camera…' })]);
  m.opening = new AbortController();
  try {
    m.stream = await openCamera(m.opening.signal);
    if (!m.alive) { stopCamera(m); return false; }
    m.video = el('video', { autoplay: true, muted: true, playsInline: true, srcObject: m.stream });
    m.video.setAttribute('playsinline', '');
    m.cam.prepend(m.video);
    m.cam.hidden = false;
    await cameraFrame(m.video, m.opening.signal);
    return m.alive;
  } catch (err) {
    stopCamera(m);
    if (!m.alive) { return false; }
    show(m, [el('p', { className: 'map-bad', textContent: 'The camera could not be started' + (err && err.name === 'NotAllowedError' ? ': it was not allowed. Allow the camera for this page in the browser\'s settings, then try again.' : '.') })],
      [['Try again', () => camera(m), 'primary'], ['Back', () => start(m)]]);
    return false;
  } finally {
    m.opening = null;
  }
}

async function camera(m) {
  if (await startCamera(m)) { ready(m); }
}

// How bright the lights are to be while they are mapped: a slider over the camera's picture, with every light lit
// white at that brightness as it moves, so that it can be set by what the camera makes of it.
async function brightness(m) {
  const canFilm = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  if (canFilm && !(await startCamera(m))) { return; }
  const all = bitsOf(m.plan.parts, () => true), slider = el('input', { type: 'range', min: '5', max: '100', step: '5', value: String(Math.round(100 * m.level)) });
  const says = el('span', { textContent: `${Math.round(100 * m.level)}%` });
  // (the page draws a slider's bar as far as its own --fill says: kept in step with the handle)
  const fill = () => slider.style.setProperty('--fill', ((slider.value - slider.min) / (slider.max - slider.min) * 100) + '%');
  fill();
  let waiting = 0;
  const light = () => {
    m.shown = '';
    post(m, 'api/map/show', { r: all, g: all, b: all, level: m.level, seconds: 120 }).catch((err) => {
      if (m.alive && slider.isConnected) { camNote(m, err.message); }
    });
  };
  slider.addEventListener('input', () => {
    m.level = Number(slider.value) / 100;
    says.textContent = `${slider.value}%`;
    fill();
    try { localStorage.setItem('led-map-level', String(m.level)); } catch (err) { /* private browsing: for this time only */ }
    clearTimeout(waiting);
    waiting = setTimeout(light, 150);                              // (the lights follow the slider, a moment behind)
  });
  show(m, [el('div', { className: 'map-level' }, slider, says), m.video ? CAM : null], [['Done', () => {
    clearTimeout(waiting);
    if (m.takes.length) { ready(m); return; }                      // (the lights go back to showing how far the mapping has got)
    giveBack(m);
    if (m.video) { ready(m); } else { start(m); }
  }, 'primary']]);
  light();
}

function stopCamera(m) {
  if (m.stream) { for (const t of m.stream.getTracks()) { t.stop(); } }
  if (m.video) { m.video.remove(); }
  m.stream = null; m.video = null;
}

// ---------- filming ----------

// What the passes kept so far come to, put together: { parts, seen, added, loose } (mapper.js's stackViews).
const stacked = (m, more) => (m.takes.length || more ? stackViews(more ? [...m.takes, more] : m.takes) : { parts: [], seen: 0, added: [], loose: [] });

// How sure each part is, going by the passes kept so far (and one more, if given): 0 no pass found it (red), 1
// found, but two passes do not yet agree where it is (yellow), 2 two passes from different places agree (green).
// (mapper.js's checkViews: { state, counts: [red, yellow, green], marks, pairs })
const RED = '#ef4444', YELLOW = '#facc15', GREEN = '#22c55e', SHADES = [RED, YELLOW, GREEN];
const sureness = (m, more) => checkViews(more ? [...m.takes, more] : m.takes, { memo: m.memo });
// The wire from its first light to its last as a bar, each stretch in its color: where along the string the gaps are.
function wireBar(check) {
  const n = check.state.length, canvas = el('canvas', { width: Math.max(300, Math.min(1200, 2 * n)), height: 14, className: 'map-wire' }), c = canvas.getContext('2d');
  for (let k = 0; k < n; k++) { c.fillStyle = SHADES[check.state[k]]; c.fillRect(Math.floor(k * canvas.width / n), 0, Math.ceil(canvas.width / n), 14); }
  return canvas;
}
function wireKey(check) {
  const item = (shade, text) => el('span', {}, el('i', { style: `background:${shade}` }), text);
  return el('div', { className: 'map-key' }, item(GREEN, `${check.counts[2]} good`), item(YELLOW, `${check.counts[1]} need another look`), item(RED, `${check.counts[0]} not found`));
}

// Which parts any of the passes kept so far has found (and one more pass, if given): a true or false for each.
const foundBy = (m, more) => Array.from({ length: m.plan.parts }, (_, k) => (more ? [...m.takes, more] : m.takes).some((view) => !!view.parts[k]));

function ready(m, problem, offerLive = false) {
  const n = m.takes.length, total = m.plan.parts, check = sureness(m), left = check.counts[0] + check.counts[1];
  const most = 12;
  if (n) { showOnLights(m, check); }
  show(m, [
    n === 0 ? el('p', { textContent: 'Fit the lights in the picture and hold the phone still.' })
      : el('p', { textContent: left ? `${check.counts[2]} of ${total} ${m.word} good to go.` : `All ${total} ${m.word} good to go.` }),
    n ? wireBar(check) : null,
    n ? wireKey(check) : null,
    CAM,
    problem ? el('p', { className: 'map-bad', textContent: problem }) : null,
    el('p', { className: 'hint', textContent: `About ${Math.ceil(m.plan.seconds + 2)} seconds. Hold still until the flashing stops.` })
  ], [
    n < most ? [offerLive ? 'Try recording again' : n ? 'Next pass' : 'Begin', () => film(m), offerLive || !n || left ? 'primary' : 'ghost'] : null,
    offerLive ? ['Try frame by frame', () => film(m, true), 'ghost'] : null,
    n >= 2 && check.counts[2] >= 6 ? ['Generate 3D map', () => finish(m, true), left ? 'ghost' : 'primary'] : null,
    n ? ['Generate flat map', () => finish(m, false), 'ghost'] : null,
    n ? ['Restart', () => restart(m), 'ghost'] : null
  ]);
}

// Starting again: the passes are thrown away, and the lights stop showing how far those had got.
function restart(m) {
  m.takes = [];
  m.shown = '';
  giveBack(m);
  ready(m);
}

async function film(m, live = false) {
  show(m, [CAM]);
  m.root.firstChild.classList.toggle('map-filming', true);
  // Three seconds to get the lights in the picture and the phone still, counted down large over the picture.
  for (const n of [3, 2, 1]) {
    m.count.hidden = false; m.count.textContent = String(n);
    camNote(m, 'Hold the phone still. Filming starts in…');
    await wait(1);
    if (!m.alive) { return; }
  }
  m.count.hidden = true;
  camNote(m, 'Filming. Keep still…', true);
  let shot;
  m.over = false;
  m.capture = new AbortController();
  try {
    shot = await realFilm(m, live);
  } catch (err) {
    if (m.alive) {
      reportFailure(m, err.message, null, { how: err.recorder ? 'recorded' : live ? 'frame by frame' : '' });
      if (err.camera) {
        stopCamera(m);
        giveBack(m);
        show(m, [el('p', { className: 'map-bad', textContent: err.message })], [['Try again', () => camera(m), 'primary']]);
        return;
      }
      ready(m, err.message, live || !!err.recorder);
    }
    return;
  } finally {
    m.capture = null;
  }
  if (!m.alive) { return; }
  if (!shot.frames.length) {                                       // (nothing to read, and no picture to show what was found on)
    reportFailure(m, 'no frames', null, { how: shot.how || '' });
    ready(m, 'The camera gave no pictures of the flashing. Film again.');
    return;
  }
  filmed(m);
  m.reading.textContent = 'Reading the film…';
  await wait(0.05);                                               // (lets the words show before the sums start)
  if (!m.alive) { return; }
  const told = typeof shot.expect === 'number' ? { expect: shot.expect } : {};
  let view;
  try {
    view = readFilm(shot.frames, shot.width, shot.height, m.plan, told);
    // Where the first reading looks to have gone astray, try without following the hand. Keep the better one.
    if (!view.ok || view.shake > 0.04 * Math.max(shot.width, shot.height)) {
      const other = readFilm(shot.frames, shot.width, shot.height, m.plan, { ...told, follow: false });
      if (other.ok && (!view.ok || other.seen > view.seen)) { other.trace.instead = `not following (first: ${view.ok ? view.seen + ' found, steadied by ' + view.shake : view.problem.slice(0, 40)})`; view = other; }
    }
  } catch (err) {
    // A problem on the optional second reading need not cost the first one.
    if (!view || !view.ok) {
      reportFailure(m, 'Film reader failed (' + (err?.name || 'Error') + ')', null, { how: shot.how, frames: shot.frames.length });
      ready(m, 'The film could not be read. Film again.');
      return;
    }
  }
  view.stamp = ++m.stamps;
  if (!view.ok) {
    // (what a film that could not be read looked like, in numbers: how bright each frame was, and when)
    const curve = shot.frames.map((f) => { let sum = 0, n = 0; for (let q = 0; q < f.lum.length; q += 211) { sum += f.lum[q]; n++; } return [+(f.t - shot.frames[0].t).toFixed(3), +(sum / n).toFixed(1)]; });
    reportFailure(m, view.problem, view, { width: shot.width, height: shot.height, curve, how: shot.how || '' });
  }
  // One picture is kept of the film, its brightest frame (the lights all on), to show what was found on. Then the
  // film is let go, at once: nothing holds it after this, on the phone or anywhere.
  let best = shot.frames[0], most = -1;
  for (let j = 0; j < shot.frames.length; j += 2) { let sum = 0; const a = shot.frames[j].lum; for (let q = 0; q < a.length; q += 37) { sum += a[q]; } if (sum > most) { most = sum; best = shot.frames[j]; } }
  const picture = { width: shot.width, height: shot.height, lum: best.lum, count: shot.frames.length };
  view.frames = shot.frames.length; view.how = shot.how || '';
  shot.frames.length = 0;
  shot = null;
  if (m.alive) { result(m, picture, view); }
}

// The film is over: said and felt at once, so that the phone can be lowered. The camera's picture is put away as
// well: what is on the screen from here on is not being filmed.
function filmed(m) {
  if (m.over) { return; }
  m.over = true;
  if (navigator.vibrate) { try { navigator.vibrate(120); } catch (err) { /* not allowed: the words say it */ } }
  m.reading = el('p', { className: 'hint', textContent: 'Reading the film…' });
  m.replay = el('div', { className: 'map-stage map-clip' });
  show(m, [el('p', { textContent: 'Done filming: you can lower the phone.' }), m.reading, m.replay]);
}

// Which parts, a bit each, as the server takes them.
function bitsOf(parts, which) {
  const bits = new Uint8Array(Math.ceil(parts / 8));
  for (let k = 0; k < parts; k++) { if (which(k)) { bits[k >> 3] |= 1 << (k & 7); } }
  return btoa(String.fromCharCode(...bits));
}

// The lights themselves show how far the mapping has got, until the next pass: red where no pass has found a
// light, yellow where one has but two do not yet agree, green where they do. A progress bar to walk along, and
// to point the camera by. (The server holds it for four minutes at most, and puts back what was playing when the
// mapping screen is closed.)
function showOnLights(m, check) {
  const now = Array.from(check.state).join('');
  if (now === m.shown) { return; }
  m.shown = now;
  const body = { r: bitsOf(check.state.length, (k) => check.state[k] < 2), g: bitsOf(check.state.length, (k) => check.state[k] > 0), level: 0.5, seconds: 240 };
  const send = (again) => post(m, 'api/map/show', body).catch(() => { if (again && m.alive && m.shown === now) { setTimeout(() => send(false), 1300); } });
  send(true);                                                      // (once more if the lights were still busy with the code)
}

// Asks the server to flash the plan, and waits out the flashing with the bar filling: for as long as the lights
// flash the code and no longer, so that a hand lowered once they are out is not in the film. (The dark step at
// the code's end is not needed in the film: plan.filmed.) Returns how long that was.
async function flashAndWait(m) {
  const colors = m.plan.color, mask = (which) => bitsOf(m.plan.parts, which);
  m.shown = '';                                                    // (the lights stop showing how far the mapping has got)
  const steps = m.plan.steps.map((s) => (colors
    ? { seconds: s.seconds, r: mask((k) => s.rgb[k] & 1), g: mask((k) => s.rgb[k] & 2), b: mask((k) => s.rgb[k] & 4) }
    : { seconds: s.seconds, lit: mask((k) => s.lit[k]) }));
  let said;
  try {
    said = await post(m, 'api/map/flash', { steps, level: m.level, lead: 1 });
    if (said.away && said.away.length) { throw new Error(said.away.join(' ') + ' Reconnect or map one device.'); }
    if (!Number.isFinite(said.seconds) || said.seconds <= 0 || said.seconds > 48) { throw new Error('Invalid flash timing. Retry this pass.'); }
  } catch (err) {
    if (m.alive) { giveBack(m); }
    throw err;
  }
  // (when the first step is due, by this page's clock: the lights have been taken and stay dark this long first)
  m.lead = said.seconds - m.plan.seconds;
  m.codeAt = performance.now() / 1000 + m.lead;
  const total = said.seconds - (m.plan.seconds - m.plan.filmed) + 0.3, began = performance.now();
  while (m.alive && (performance.now() - began) / 1000 < total) {
    m.bar.style.width = Math.min(100, (performance.now() - began) / 10 / total) + '%';
    await wait(0.1);
  }
  return total;
}

// ---------- the film as a recording, read afterwards ----------

// The kinds of recording to ask for, best first: the phone's own hardware encoder where the browser offers it.
const KINDS = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=h264', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'];
export function canRecord() {
  return typeof MediaRecorder === 'function' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype && KINDS.some((k) => MediaRecorder.isTypeSupported(k));
}

// A phone can give neither the event we need nor an error. Limit just that wait, never the time spent
// flashing the lights or reading a film that is still making progress.
function mediaEvent(target, event, begin, problem, signal) {
  return new Promise((resolve, reject) => {
    const finish = (err) => {
      clearTimeout(timer);
      target.removeEventListener(event, done);
      target.removeEventListener('error', failed);
      signal?.removeEventListener('abort', cancel);
      if (err) { reject(err); } else { resolve(); }
    };
    const done = () => finish();
    const failed = () => finish(new Error(problem));
    const cancel = () => finish(new Error('Mapping closed.'));
    const timer = setTimeout(() => finish(Object.assign(new Error(problem), { stalled: true })), 8000);
    if (signal?.aborted) { cancel(); return; }
    target.addEventListener(event, done);
    target.addEventListener('error', failed);
    signal?.addEventListener('abort', cancel);
    try { begin(); } catch (err) { failed(); }
  });
}

// Records the camera for as long as `during` takes (it flashes the lights). Returns the recording, held in memory.
export async function recordClip(stream, during, signal) {
  const kind = KINDS.find((k) => MediaRecorder.isTypeSupported(k));
  // (what goes wrong with the recorder itself is marked as its own, `recorder`: whoever asked can then film the
  // other way. What goes wrong in `during`, such as the server refusing to flash, is passed on as it is.)
  const own = (text) => Object.assign(new Error(text), { recorder: true });
  let recorder;
  try { recorder = new MediaRecorder(stream, { mimeType: kind, videoBitsPerSecond: 20e6 }); } catch (err) { throw own('The camera could not be recorded.'); }
  const pieces = [];
  recorder.addEventListener('dataavailable', (e) => { if (e.data && e.data.size) { pieces.push(e.data); } });
  let began, broken = false;
  recorder.addEventListener('error', () => { broken = true; });
  try {
    await mediaEvent(recorder, 'start', () => recorder.start(), 'Recording did not start.', signal).catch((err) => { throw own(err.message); });
    began = performance.now() / 1000;
    await during();
    if (broken || recorder.state === 'inactive') { throw own('Recording stopped too soon.'); }
    await mediaEvent(recorder, 'stop', () => recorder.stop(), 'Recording did not finish.', signal).catch((err) => { throw own(err.message); });
  } finally {
    // A missing start event or a failed flash must not leave the camera recording on the next pass.
    if (recorder.state !== 'inactive') { try { recorder.stop(); } catch (err) { /* already stopped */ } }
  }
  const clip = new Blob(pieces, { type: recorder.mimeType || kind });
  if (clip.size < 2000) { throw own('The camera gave nothing to record.'); }
  clip.began = began;                                             // (when it began, by the page's clock)
  return clip;
}

// Plays a recording back and takes its frames as the reader wants them: one every `every` seconds of film, each
// with its own time in the film, as large as the phone's memory can hold a film of. The recording is stopped
// while each frame is being taken, so it does not matter how long that takes: no frame is missed for it.
// options: { colors, every, seconds: about how long the film is, holder: an element on the screen to play it in
// (a browser only hands out the frames of a video it is showing), progress(share), speed: how fast to play it,
// from: seconds into the recording before which no frame is wanted }.
export async function clipFrames(clip, options) {
  const url = URL.createObjectURL(clip), video = el('video', { muted: true, playsInline: true, preload: 'auto' });
  video.setAttribute('playsinline', '');
  options.holder.append(video);
  const frames = [];
  let W = 0, H = 0, zero = null;                                   // (zero: the recording's own time at its first frame)
  try {
    // Only the size is needed to prepare the canvas. Some phones wait for play() before loading a frame.
    await mediaEvent(video, 'loadedmetadata', () => { video.src = url; }, 'The recording did not load.', options.signal);
    const vw = video.videoWidth, vh = video.videoHeight, memory = navigator.deviceMemory || 4;
    if (!vw || !vh) { throw new Error('The recording has no picture.'); }
    const room = (memory >= 8 ? 420 : memory >= 4 ? 300 : 160) * 1048576, count = (options.seconds + 1) / options.every;
    const scale = Math.min(1, Math.sqrt(room / (count * (options.colors ? 1.5 : 1) * vw * vh)));
    W = Math.round(vw * scale / 2) * 2; H = Math.round(vh * scale / 2) * 2;
    const canvas = el('canvas', { width: W, height: H }), c = canvas.getContext('2d', { willReadFrequently: true });
    await new Promise((done, fail) => {
      let last = performance.now(), latest = -Infinity, over = false, pending;
      const finish = (err) => {
        if (over) { return; }
        over = true;
        clearInterval(watch);
        video.removeEventListener('ended', end);
        video.removeEventListener('error', failed);
        options.signal?.removeEventListener('abort', cancel);
        if (pending !== undefined) { video.cancelVideoFrameCallback?.(pending); }
        if (err) { fail(err); } else { done(); }
      };
      const end = () => finish();
      const failed = () => finish(new Error('The recording could not be played back.'));
      const cancel = () => finish(new Error('Mapping closed.'));
      const watch = setInterval(() => {
        if (performance.now() - last <= (frames.length ? 2500 : 8000)) { return; }
        // Some phones omit "ended". Accept that only if we saw the whole code, never a stalled fragment.
        if (frames.length && latest - zero >= options.seconds) { end(); }
        else { finish(Object.assign(new Error('Playback stopped before the film was read.'), { stalled: true })); }
      }, 500);
      const next = () => {
        pending = video.requestVideoFrameCallback(each);
        if (video.paused && !video.ended) { video.play().catch(failed); }
      };
      const take = (t) => {
        if (t > latest) { last = performance.now(); latest = t; }
        if (zero === null) { zero = t; }
        if (t - zero < (options.from || 0)) { /* before the dark that leads up to the code: not wanted */ }
        else if (!frames.length || t - frames[frames.length - 1].t >= options.every - 0.004) {
          video.pause();                                         // (held on this frame while it is taken)
          c.drawImage(video, 0, 0, W, H);
          frames.push({ t, ...packFrame(c.getImageData(0, 0, W, H).data, W, H, options.colors) });
          if (options.progress) { options.progress(Math.min(1, t / options.seconds)); }
          if (frames.length >= 500) { end(); return; }
        }
        next();
      };
      const each = (now, about) => {
        if (over) { return; }
        pending = undefined;
        try { take(about.mediaTime); } catch (err) { finish(new Error('A frame could not be read.')); }
      };
      if (options.signal?.aborted) { cancel(); return; }
      options.signal?.addEventListener('abort', cancel);
      video.addEventListener('ended', end);
      video.addEventListener('error', failed);
      try {
        video.playbackRate = options.speed || 3;                    // (the frames between those taken go by faster)
        next();
      } catch (err) { failed(); }
    });
  } finally {
    video.pause(); video.removeAttribute('src'); video.load(); video.remove();
    URL.revokeObjectURL(url);                                     // the recording is let go here: nothing else holds it
  }
  return { frames, width: W, height: H, zero: zero || 0 };
}

// Keep recording at the camera's own rate unless the browser cannot record or this pass was explicitly
// requested frame by frame. A single failed recording should not lower the quality of later passes.
async function realFilm(m, live) {
  if (live || !canRecord()) { return liveFilm(m); }
  // The recorder reads the stream directly. A paused preview must not hold up its start.
  if (m.video.paused) { m.video.play().catch(() => {}); }
  const clip = await recordClip(m.stream, () => flashAndWait(m), m.capture.signal);
  if (!m.alive) { return { frames: [], width: 0, height: 0 }; }
  filmed(m);
  try {
    // When the code is due, by the recording's own clock (which starts when the recording began), and from when
    // the film is wanted: the lights go dark `lead` seconds before the code, having perhaps shown how far the
    // mapping has got until then. Whatever is before that dark would only mislead the reader, so it is left out.
    const due = m.codeAt - clip.began, from = Math.max(0, due - Math.max(0.2, m.lead - 0.4));
    const replay = () => clipFrames(clip, { colors: m.plan.color, every: 1 / 20, speed: 2, seconds: m.plan.filmed + due, from,
      holder: m.replay, signal: m.capture.signal, progress: (share) => { m.reading.textContent = `Reading the film… ${Math.round(100 * share)}%`; } });
    // Try the same film once in a fresh video element. No second flash, and no need to hold still again.
    let retried = false;
    const shot = await replay().catch((err) => {
      if (!err.stalled || !m.alive) { throw err; }
      retried = true;
      m.reading.textContent = 'Trying playback again…';
      return replay();
    });
    shot.how = 'recorded, ' + (clip.type || '?') + ', ' + (clip.size / 1048576).toFixed(1) + ' MB' + (retried ? ', playback retried' : '');
    // (where in the recording the code is due: the recording's own clock starts when it began)
    shot.expect = shot.zero + due;
    if (shot.frames.length < 3 * (m.plan.filmed + 0.6)) { throw new Error(`The recording gave too few pictures to read (${shot.frames.length}).`); }
    return shot;
  } catch (err) {
    throw Object.assign(new Error(err.message), { recorder: true });
  }
}

// Films while the lights flash the code: frames from the camera, drawn small and kept as brightness only.
async function liveFilm(m) {
  const video = m.video;
  await cameraFrame(video, m.capture.signal);
  const vw = video.videoWidth, vh = video.videoHeight;
  // The film is taken as large as the camera gives it, as far as the phone can hold a film that size in its memory
  // until it is read: a dozen frames a second are all the code needs, a frame in colors is packed to one and a half
  // values a pixel (packFrame), and what still would not fit is filmed a little smaller.
  const colors = m.plan.color, every = 1 / 13, memory = navigator.deviceMemory || 4;
  const room = (memory >= 8 ? 420 : memory >= 4 ? 300 : 160) * 1048576, long = (m.plan.seconds + 3.2) / every;
  const scale = Math.min(1, Math.sqrt(room / (long * (colors ? 1.5 : 1) * vw * vh))), W = Math.round(vw * scale / 2) * 2, H = Math.round(vh * scale / 2) * 2;
  const canvas = el('canvas', { width: W, height: H }), c = canvas.getContext('2d', { willReadFrequently: true });
  // W and H are even: packFrame keeps one byte per pixel plus two quarter-size planes for color.
  const frames = [], limit = Math.min(400, Math.floor(room / (W * H * (colors ? 1.5 : 1))));
  // Keep the previous frame spacing where it fits. Reserve enough slots through the last flash,
  // including 0.6 seconds of darkness and the 0.3 seconds at the end of flashAndWait.
  const spacing = Math.max(every - 0.012, (m.plan.filmed + 1) / (limit - 1));
  let on = true, next = 0;
  m.codeAt = null;   // a previous pass may have used this same camera
  const trim = (t) => {
    // While waiting for the controller, retain only a short lead-in. Once it answers, start at the dark.
    const wanted = m.codeAt === null ? t - 0.5 : m.codeAt - Math.max(0.2, (m.lead || 0.6) - 0.4);
    while (frames.length && frames[0].t < wanted) { frames.shift(); }
    return wanted;
  };
  const grab = () => {
    const t = performance.now() / 1000;
    if (!on || t < next || t < trim(t) || frames.length >= limit) { return; }
    next = Math.max(t + every - 0.012, next + spacing);
    c.drawImage(video, 0, 0, W, H);
    frames.push({ t, ...packFrame(c.getImageData(0, 0, W, H).data, W, H, colors) });
  };
  // every frame the camera gives, where the browser says when there is one; else twenty-five times a second
  const each = video.requestVideoFrameCallback ? () => { grab(); if (on) { video.requestVideoFrameCallback(each); } } : null;
  const timer = each ? (video.requestVideoFrameCallback(each), 0) : setInterval(grab, 40);
  try {
    const total = await flashAndWait(m);
    trim(performance.now() / 1000);
    // (a camera that stopped giving pictures part way must not pass for a film that shows nothing)
    if (m.alive && frames.length < 4 * total) {
      throw new Error(`The camera gave too few pictures to read (${frames.length} in ${Math.round(total)} seconds). Check that nothing else is using the camera, and film again.`);
    }
  } finally {
    on = false;
    clearInterval(timer);
  }
  return { frames, width: W, height: H, how: 'frame by frame', expect: m.codeAt };
}

// ---------- what a pass came to, sent to the server ----------

// A pass that could not be read says so to the server too, in numbers and no pictures: what the reader went by
// (its trace) and how bright each frame was. Enough to tell a film that missed the code from one that shook too
// much from one in which the lights never flashed, which the words on the screen alone do not.
function reportFailure(m, problem, view, more) {
  const body = { version: 1, build: BUILD, failed: true, session: m.session, take: m.takes.length + 1, parts: m.plan.parts, found: [], problem,
    trace: view ? view.trace : null, sync: view ? view.sync : null, code: (m.plan.color ? 'colors' : 'white') + (m.plan.mixed ? ', mixed' : ''), level: m.level || 1,
    seconds: m.plan.seconds, browser: navigator.userAgent, camera: m.video ? [m.video.videoWidth, m.video.videoHeight] : null, ...(more || {}) };
  post(m, 'api/map/pass', body).catch(() => {});
}

// The film is read here on the phone, goes nowhere, and is gone by now. What it came to is sent: where in the
// picture each part was found and how surely. Numbers only, a few tens of kilobytes, kept by the server beside the
// scene's other files, so that the map can be worked out again there (tools/mapper/passes.mjs) and a map that
// came out wrong can be looked into. (There is no film to look into, and no picture: none is ever kept.)
function keepPass(m, view) {
  const found = view.parts.filter(Boolean).map((p) => [p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.weight.toFixed(1), p.pixels]);
  const body = { version: 1, build: BUILD, session: m.session, take: m.takes.length, width: view.width, height: view.height, parts: m.plan.parts, found,
    read: { seen: view.seen, shake: view.shake, noise: view.noise, sync: view.sync, frames: view.frames, how: view.how }, trace: view.trace, code: (m.plan.color ? 'colors' : 'white') + (m.plan.mixed ? ', mixed' : ''), level: m.level || 1,
    devices: m.about.devices.map((d) => ({ kind: d.kind, leds: d.leds, parts: d.parts })), browser: navigator.userAgent };
  post(m, 'api/map/pass', body).catch(() => {});
}

// ---------- what a film showed ----------

function result(m, shot, view) {
  // the film's brightest frame (the lights all on), with a dot where each part was found, in the color of how sure
  // it now is, and a red ring where a part nobody has found yet ought to be: between its neighbors along the wire
  const best = shot;
  const canvas = el('canvas', { width: shot.width, height: shot.height }), c = canvas.getContext('2d');
  const image = c.createImageData(shot.width, shot.height);
  for (let i = 0, p = 0; i < best.lum.length; i++, p += 4) { const v = Math.min(255, best.lum[i] * 0.6); image.data[p] = image.data[p + 1] = image.data[p + 2] = v; image.data[p + 3] = 255; }
  c.putImageData(image, 0, 0);
  const total = m.plan.parts, n = m.takes.length, before = foundBy(m), check = view.ok ? sureness(m, view) : sureness(m);
  let fresh = 0;
  if (view.ok) {
    const size = Math.max(2.2, shot.width / 150);
    // not found by any pass, but its neighbors along the wire are in this picture: about here
    c.strokeStyle = RED; c.lineWidth = Math.max(1, size / 2.5);
    for (let a = 0; a < total; a++) {
      if (!view.parts[a]) { continue; }
      let b = a + 1;
      while (b < total && !view.parts[b]) { b++; }
      if (b >= total || b - a > 16) { continue; }
      for (let k = a + 1; k < b; k++) {
        if (check.state[k]) { continue; }
        const t = (k - a) / (b - a), x = view.parts[a].x + t * (view.parts[b].x - view.parts[a].x), y = view.parts[a].y + t * (view.parts[b].y - view.parts[a].y);
        c.beginPath(); c.arc(x, y, size * 1.2, 0, 6.2832); c.stroke();
      }
    }
    for (const sure of [1, 2]) {                                     // green over yellow
      view.parts.forEach((part, k) => {
        if (!part || check.state[k] !== sure) { return; }
        c.fillStyle = SHADES[sure];
        c.beginPath(); c.arc(part.x, part.y, size, 0, 6.2832); c.fill();
      });
    }
    view.parts.forEach((part, k) => { if (part && !before[k]) { fresh++; } });
    showOnLights(m, check);                                          // (as it stands with this pass counted in)
  }
  const share = view.ok ? view.seen / total : 0;
  show(m, [
    el('p', { textContent: !view.ok ? 'This pass could not be read.'
      : n === 0 ? `Found ${view.seen} of ${total} ${m.word}.`
        : `Found ${view.seen} ${m.word}, ${fresh} new. ${check.counts[2]} of ${total} good to go.` }),
    el('div', { className: 'map-stage' }, canvas),
    view.ok ? wireBar(check) : null,
    view.ok ? wireKey(check) : null,
    !view.ok ? el('p', { className: 'map-bad', textContent: view.problem })
      : n > 0 && check.pairs.filter((p) => p.b === n).every((p) => p.shared < 6) ? el('p', { className: 'map-warn', textContent: 'This pass shares too few lights with the others to be fitted to them.' })
        : n > 0 && check.pairs.filter((p) => p.b === n).every((p) => !p.sound && p.shared >= 16) ? el('p', { className: 'map-warn', textContent: 'This pass disagrees with the others: the phone may have moved. Film it again.' })
        : view.shake >= 6 * Math.max(1, Math.round(Math.max(shot.width, shot.height) / 640)) ? el('p', { className: 'map-warn', textContent: 'The phone moved a lot during this pass.' })
          : n === 0 && share < 0.5 ? el('p', { className: 'map-warn', textContent: 'Under half found.' }) : null
  ], [
    view.ok ? ['Keep pass', () => { m.takes.push(view); keepPass(m, view); ready(m); }, 'primary'] : null,
    ['Retry', () => film(m), view.ok ? 'ghost' : 'primary'],
    n ? ['Discard', () => ready(m), 'ghost'] : null
  ]);
}

// ---------- the map ----------

// A place for every LED, from a place for every part. A light that is sent fewer colors than it has LEDs has a run
// of LEDs to each part: they are spread along the line from one part's place to the next, as the wire runs.
export function ledPlaces(devices, parts) {
  const out = [];
  for (const d of devices) {
    const seen = parts.slice(d.first, d.first + d.parts);
    const first = seen.find(Boolean);
    if (!first || (d.parts > 1 && !seen.some((p) => p && p.some((v, i) => v !== first[i])))) { return null; }
    // Expand intentionally dark slots before estimating gaps. Never borrow a neighbor from another device.
    const slots = d.indices ? Array(d.slots).fill(null) : seen;
    if (d.indices) { d.indices.forEach((at, i) => { slots[at] = seen[i]; }); }
    const mine = fillGaps(slots, slots.length);
    if (mine.length === d.leds) { out.push(...mine); continue; }
    const gaps = [];
    for (let k = 1; k < mine.length; k++) { if (mine[k] && mine[k - 1]) { gaps.push(Math.hypot(...mine[k].map((v, i) => v - mine[k - 1][i]))); } }
    gaps.sort((a, b) => a - b);
    const usual = gaps[gaps.length >> 1] || 0;
    for (let j = 0; j < d.leds; j++) {
      const f = Math.min(mine.length - 1, Math.max(0, (j + 0.5) * mine.length / d.leds - 0.5)), k = Math.min(mine.length - 1, Math.floor(f)), a = mine[k], b = mine[Math.min(mine.length - 1, k + 1)];
      if (!a || !b) { out.push(a || b || null); continue; }
      const apart = Math.hypot(...b.map((v, i) => v - a[i]));
      // (where the wire jumps, from the end of one strand to the start of the next, an LED stays with its own part)
      out.push(apart > 3 * usual ? (f - k < 0.5 ? a : b) : a.map((v, i) => v + (b[i] - v) * (f - k)));
    }
  }
  return toLayout(out);
}

async function finish(m, round) {
  show(m, [el('p', { className: 'hint', textContent: 'Working out the map…' })]);
  await wait(0.05);
  let layout, words;
  if (round) {
    // (the lens this phone's camera turned out to have the last time, if it is known: two passes alone hardly say,
    // and a map from few passes is far steadier for being told)
    let lensHint = 0;
    try { lensHint = Number(localStorage.getItem('led-map-lens')) || 0; } catch (err) { /* private browsing */ }
    const answer = solve3d(m.takes, { way: 1, memo: m.memo, ...(lensHint > 0.3 && lensHint < 2.3 ? { lensHint } : {}) });
    if (!answer.ok) { ready(m, answer.problem); return; }
    layout = ledPlaces(m.about.devices, answer.points);
    const rest = answer.parts - answer.found - answer.once;
    const left = answer.left || [], used = m.takes.length - left.length;
    // (how far round the lights the passes were filmed from, at the widest: with all of them from about one place
    // there is nothing to tell depth by, and the map's depth is then a guess that changes with every pass)
    const stood = answer.bearings.filter((b) => !isNaN(b));
    let spread = 0;
    for (const a of stood) { for (const b of stood) { spread = Math.max(spread, Math.abs(((a - b + 540) % 360) - 180)); } }
    words = [`${answer.found + answer.once} of ${answer.parts} ${m.word} mapped`, rest ? `${rest} ${m.word} estimated placement` : '',
      left.length ? `Pass ${left.map((v) => v + 1).join(', ')} left out: did not fit the others` : '',
      stood.length >= 2 && spread < 12 ? ['Every pass was filmed from about the same place, so depth is a guess. Move round the lights between passes.', 'map-warn'] : ''];
    // (a lens found from four passes or more that fit well is worth remembering for the next map)
    if (answer.built && used >= 4 && answer.miss < 4 * Math.max(1, Math.max(m.takes[0].width, m.takes[0].height) / 640)) { try { localStorage.setItem('led-map-lens', answer.lens.toFixed(3)); } catch (err) { /* private browsing */ } }
  } else {
    const so = stacked(m), n = m.takes.length, left = m.plan.parts - so.seen;
    layout = ledPlaces(m.about.devices, Array.from({ length: m.plan.parts }, (_, k) => (so.parts[k] ? [so.parts[k].x, -so.parts[k].y, 0] : null)));
    words = [`${so.seen} of ${m.plan.parts} ${m.word} mapped`, left ? `${left} ${m.word} estimated placement` : '',
      so.loose.length ? `Pass ${so.loose.map((v) => v + 1).join(', ')} left out: did not line up with the others` : ''];
  }
  if (!m.alive) { return; }
  if (!layout) { ready(m, 'Too few points were visible on one device. Film it again or map one device at a time.'); return; }
  preview(m, layout, words);
}

async function thumbnail(layout) {
  const lib = await import('./shape.js' + FRESH), coords = Float64Array.from(layout.coords);
  const dots = lib.thumbDots(coords, coords.length / 3, lib.sceneShape(coords, layout.strings || null, layout.tall));
  return { count: dots.leds.length, xy: dots.xy };
}

// The map, seen at first from where the first pass was filmed (LED Studio's own first view of it): drag to turn it.
function preview(m, layout, words, failed) {
  const canvas = el('canvas', { width: 600, height: 420 }), c = canvas.getContext('2d'), n = layout.coords.length / 3;
  let turn = 0, drag = null;
  const draw = () => {
    c.fillStyle = '#05070d'; c.fillRect(0, 0, 600, 420);
    const tall = layout.tall, size = Math.min(240, 320 / Math.max(tall, 0.2)), points = [];
    for (let i = 0; i < n; i++) {
      const x = layout.coords[3 * i], y = layout.coords[3 * i + 1] * tall, z = -layout.coords[3 * i + 2];       // (z: towards the front; a map's own depth grows away)
      const depth = z * Math.cos(turn) - x * Math.sin(turn);     // towards the eye, which looks from a little above
      points.push([300 + size * (x * Math.cos(turn) + z * Math.sin(turn)), 370 - size * y + 0.16 * size * depth, depth, i]);
    }
    points.sort((a, b) => a[2] - b[2]);
    for (const [px, py, depth, i] of points) {
      c.globalAlpha = 0.55 + 0.45 * Math.min(1, Math.max(0, (depth + 1) / 2));
      c.fillStyle = `hsl(${205 + 125 * i / Math.max(1, n - 1)} 95% 64%)`;
      c.beginPath(); c.arc(px, py, n > 600 ? 2 : 3.25, 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;
  };
  canvas.addEventListener('pointerdown', (e) => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (drag !== null) { turn += (e.clientX - drag) * 0.012; drag = e.clientX; draw(); } });
  canvas.addEventListener('pointerup', () => { drag = null; });
  draw();
  show(m, [
    ...words.filter(Boolean).map((line) => (Array.isArray(line) ? el('p', { textContent: line[0], className: line[1] }) : el('p', { textContent: line }))),
    el('div', { className: 'map-stage' }, canvas),
    failed ? el('p', { className: 'map-bad', textContent: failed }) : null
  ], [
    ['Use this map', async () => {                                 // (kept, and that is the end of it: the screen closes)
      try {
        const shape = m.about.partial ? undefined : await thumbnail(layout).catch(() => undefined);
        const { merged } = await post(m, 'api/map/save', { coords: layout.coords, tall: layout.tall, shape });
        // For a single device in a scene only the server knows the final positions of all the lights.
        if (merged) {
          try { await post(m, 'api/map/shape', { mark: merged.mark, ...await thumbnail(merged) }); }
          catch (err) { /* LED Studio will refresh the pictures when next opened. */ }
        }
      } catch (err) {
        preview(m, layout, words, err.message);
        return;
      }
      if (m.alive) { close(m); }
      // (the page behind draws the designs again for the new map: see index.html)
      window.dispatchEvent(new CustomEvent('led-map-kept', { detail: { scene: m.about.scene } }));
    }, 'primary'],
    ['Next pass', () => ready(m), 'ghost'],
    ['Restart', () => restart(m), 'ghost']
  ]);
}
