import { planeGrid, planeTarget } from './projection-view.js';

const Projection = window.Projection;
const directions = [
  ['Left to right', 0, 0], ['Right to left', 180, 0],
  ['Front to back', 90, 0], ['Back to front', -90, 0],
  ['Bottom to top', 0, 90], ['Top to bottom', 0, -90],
  ['Up and right', 0, 45], ['Up and left', 180, 45]
];
function element(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function projectionControl(layer, { coords, room, selection, height, depth, viewer, changed, renderSoon, redraw, editing }) {
  if (!Projection.supported(layer.type)) { return null; }
  const on = !!Projection.clean(layer.plane);
  const enabled = element('input', { type: 'checkbox', checked: on });
  const section = element('section', { className: 'wz-plane' },
    element('label', { className: 'wz-plane-head' }, enabled, 'Projection plane'));
  enabled.onchange = () => {
    // Keep the map's height with a single-device layer, so phones and published effects use
    // the same angle even when the user's chosen display height differs from the default.
    if (enabled.checked) { layer.plane = Projection.clean({ yaw: 0, pitch: 0, height: room ? undefined : height }); }
    else { delete layer.plane; }
    changed(true);
    redraw(enabled.checked);
    const next = document.querySelector('.wz-plane-head input');
    if (next) { next.focus({ preventScroll: true }); next.closest('section').scrollIntoView({ block: 'nearest' }); }
  };
  if (!coords) { return { section }; }
  if (!on) {
    const enable = element('button', { type: 'button', className: 'wz-plane-start', textContent: 'Enable plane' });
    enable.title = 'Enable and edit the projection plane for this layer';
    enable.onclick = () => enabled.click();
    viewer.canvas.parentElement.append(enable);
    return { section, dispose() { enable.remove(); } };
  }

  const parts = room?.parts;
  const presets = directions.map(([name, yaw, pitch]) => [name, room && !layer.per && Math.abs(yaw) === 90 ? -yaw : yaw, pitch]);
  const button = (textContent) => element('button', { type: 'button', textContent });
  const edit = button('Edit in preview');
  edit.className = 'wz-plane-edit';
  section.append(edit);
  const warning = element('p', { className: 'wz-plane-note' });
  const direction = element('select', {});
  direction.setAttribute('aria-label', 'Plane direction');
  presets.forEach(([name], index) => direction.add(new Option(name, String(index))));
  const custom = new Option('Custom angle', 'custom'); custom.disabled = true; direction.add(custom);
  const reverse = element('button', { type: 'button', textContent: 'Reverse' });
  section.append(element('div', { className: 'wz-plane-actions' }, direction, reverse));

  const targetFor = (part) => planeTarget(layer, coords, room, selection, part, height, depth);
  let target;
  const selected = (p) => !layer.only?.length || layer.only.includes(p.id);
  if (parts && layer.per) {
    const targets = parts.filter(selected);
    const picker = element('select', {});
    picker.setAttribute('aria-label', 'Preview object');
    targets.forEach((p, i) => picker.add(new Option(p.name, String(i))));
    if (targets.length > 1) { section.append(element('label', { className: 'wz-plane-target' }, 'Preview', picker)); }
    const load = () => { target = targetFor(targets[picker.selectedIndex]); };
    load();
    picker.onchange = () => { load(); paint(); open(); };
  } else { target = targetFor(); }
  section.append(warning);

  const view = viewer.canvas;
  const canvas = element('canvas', { className: 'wz-plane-grid', hidden: true });
  canvas.setAttribute('aria-hidden', 'true');
  const drawGrid = planeGrid(canvas, viewer);
  const start = button('Edit plane'), plane = button('Plane'), camera = button('Camera'), done = button('Done');
  start.className = 'wz-plane-start';
  const angles = element('span', { className: 'wz-plane-readout' });
  const bar = element('div', { className: 'wz-plane-bar', hidden: true }, plane, camera, angles, done);
  const hint = element('div', { className: 'wz-plane-hint', hidden: true });
  view.parentElement.append(canvas, start, bar, hint);
  const events = new AbortController();
  let active = false, orbit = false, drag;
  function mode(moveCamera) {
    orbit = moveCamera;
    plane.setAttribute('aria-pressed', String(!orbit));
    camera.setAttribute('aria-pressed', String(orbit));
    view.classList.toggle('wz-aim', active && !orbit);
    hint.textContent = orbit ? 'Drag to orbit · Scroll to zoom' : 'Drag to rotate and tilt · Shift snaps to 15°';
  }
  function toggle(show) {
    finish();
    active = show;
    start.hidden = show;
    canvas.hidden = bar.hidden = hint.hidden = !show;
    edit.textContent = show ? 'Done editing plane' : 'Edit in preview';
    edit.setAttribute('aria-expanded', String(show));
    mode(false);
    editing(show);
  }
  function open() { toggle(true); }
  function close() { toggle(false); start.focus({ preventScroll: true }); }
  start.onclick = () => { open(); plane.focus({ preventScroll: true }); };
  edit.onclick = () => toggle(!active);
  done.onclick = close;
  plane.onclick = () => mode(false);
  camera.onclick = () => mode(true);
  const controls = {};
  for (const [key, label, limit] of [['yaw', 'Rotation', 180], ['pitch', 'Tilt', 90]]) {
    const range = element('input', { type: 'range', min: -limit, max: limit, step: 1 });
    const number = element('input', { type: 'number', min: -limit, max: limit, step: 1 });
    range.setAttribute('aria-label', label); number.setAttribute('aria-label', label + ' in degrees');
    const inline = number.cloneNode();
    inline.setAttribute('aria-label', 'Preview ' + label.toLowerCase() + ' in degrees');
    angles.append(element('label', {}, label, inline, '°'));
    controls[key] = { range, number, inline };
    range.oninput = () => set({ ...layer.plane, [key]: range.valueAsNumber });
    for (const field of [number, inline]) {
      field.onfocus = () => field.select();
      field.onchange = () => {
        if (Number.isFinite(field.valueAsNumber)) { set({ [key]: field.valueAsNumber }, true); }
        else { paint(); }
      };
      field.onkeydown = e => {
        if (e.key === 'Escape') { e.stopPropagation(); field.value = layer.plane[key]; }
        if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); field.blur(); }
      };
    }
    section.append(element('div', { className: 'wz-plane-angle' }, label, range, number, '°'));
  }
  function paint() {
    const { yaw, pitch } = layer.plane;
    for (const [key, pair] of Object.entries(controls)) { pair.range.value = pair.number.value = pair.inline.value = layer.plane[key]; }
    const match = presets.findIndex(([, a, b]) => pitch === b && (yaw === a || (yaw === -180 && a === 180)));
    direction.value = match < 0 ? 'custom' : String(match);
    warning.textContent = !target ? 'No selected LEDs on this map.' :
      target.spans(Projection.axes(layer.plane).up) ? '' : 'All selected LEDs line up at this angle.';
  }
  function set(plane, now = false) {
    layer.plane = Projection.clean({ ...layer.plane, ...plane });
    paint(); changed(now);
  }
  direction.onchange = () => {
    const [, yaw, pitch] = presets[direction.selectedIndex]; set({ yaw, pitch }, true);
  };
  reverse.onclick = () => {
    const { yaw, pitch } = layer.plane;
    set({ yaw: Math.abs(pitch) === 90 ? yaw : yaw > 0 ? yaw - 180 : yaw + 180, pitch: -pitch }, true);
  };

  // Capture just the plane gesture. Camera mode, middle-button pan and the
  // wheel continue to use TreeViewer. Commit a drag as a single undo step.
  const listen = (type, handler) => view.addEventListener(type, handler, { capture: true, signal: events.signal });
  listen('pointerdown', e => {
    if (!active || orbit || e.button !== 0) { return; }
    e.stopImmediatePropagation(); e.preventDefault();
    if (drag) { return; }
    view.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ...layer.plane };
  });
  listen('pointermove', e => {
    if (e.pointerId !== drag?.id) { return; }
    const snap = v => e.shiftKey ? Math.round(v / 15) * 15 : v;
    const yaw = snap(drag.yaw + 300 * (e.clientX - drag.x) / view.clientWidth);
    const pitch = snap(drag.pitch - 150 * (e.clientY - drag.y) / view.clientHeight);
    const next = Projection.clean({ ...layer.plane, yaw: ((yaw + 540) % 360 + 360) % 360 - 180, pitch });
    if (next.yaw === layer.plane.yaw && next.pitch === layer.plane.pitch) { return; }
    layer.plane = next;
    paint();
    renderSoon();
  });
  function finish(e) {
    if (!drag || (e && e.pointerId !== drag.id)) { return; }
    const start = drag;
    drag = null;
    if (view.hasPointerCapture(start.id)) { view.releasePointerCapture(start.id); }
    if (start.yaw !== layer.plane?.yaw || start.pitch !== layer.plane?.pitch) { changed(true); }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) { listen(type, finish); }
  listen('dblclick', e => { if (active && !orbit) { e.stopImmediatePropagation(); } });
  paint();
  return {
    section, layer, open, close, get active() { return active; },
    draw() { drawGrid(target, layer.plane); },
    dispose() {
      events.abort();
      view.classList.remove('wz-aim');
      for (const item of [canvas, start, bar, hint]) { item.remove(); }
    }
  };
}
