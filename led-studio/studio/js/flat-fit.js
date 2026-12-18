// Fit a single flat layer face-on. Use the same normalised grid and the same
// effect as the worker, so other objects and layers never obscure the handles.
import { pathEditor } from './path-editor.js';
const { Compose, FlatFit, Projection } = window;

export function cleanFits(source, dest) {
  const shape = Compose.type(source.type)?.previewShape;
  const outline = shape === 'window';
  const fit = shape && FlatFit.clean(source.fit, outline);
  if (fit) { dest.fit = fit; } else { delete dest.fit; }
  const fits = [], ids = new Set();
  if (shape && Array.isArray(source.fits)) {
    for (const item of source.fits) {
      const id = item?.id;
      if (typeof id !== 'string' || !id || id.length > 128 || ids.has(id)) { continue; }
      const value = FlatFit.clean(item, outline);
      if (value) { fits.push({ id, ...value }); ids.add(id); }
      if (fits.length === 128) { break; }
    }
  }
  if (fits.length) { dest.fits = fits; } else { delete dest.fits; }
}

function mapFor(layer, { coords, room, selection, height, depth }, parts, part) {
  const data = part ? part.own : coords, n = data.length / 3, first = part?.first || 0;
  const local = part || !room;
  const mask = room && !part ? new Uint8Array(n) : null;
  if (mask) { for (const p of parts) { mask.fill(1, p.first, p.first + p.count); } }
  let space = { n, shape: local ? 'flat' : 'room', strip: {
    ledAtIndex(i) { return { x: data[3*i], y: data[3*i+1], z: data[3*i+2] }; }
  } };
  const plane = Projection.clean(layer.plane);
  if (plane) { space = Projection.space(space, plane, mask, selection, first, part?.height); }
  const ty = Compose.type(layer.type);
  const x = { L: layer, ty, p: layer.p, first, partId: part?.id, mask, selection, c: {}, s0: 0, s1: 1 };
  const grid = FlatFit.grid(space, x, part?.height || (room ? 1 : height), part?.depthScale || (room ? 1 : depth));
  return { ...grid, space, x };
}

const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
const edges = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
const degrees = 180 / Math.PI;
const limit = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// Anchor the opposite edge/corner during a resize, even on a skewed frame.
function resize(drag, dx, dy) {
  const { fit, u, v, matrix, w, h } = drag;
  const [ax, ay] = matrix.point(1 - u, 1 - v);
  const [bx, by] = matrix.point(u, v);
  const [du, dv] = matrix.sample(bx + dx, by + dy);
  let width = fit.width, height = fit.height;
  if (u !== 0.5 && v !== 0.5) {
    const x = (bx - ax) * w, y = (by - ay) * h;
    const scale = limit(1 + (x * dx * w + y * dy * h) / (x*x + y*y),
      5 / Math.min(width, height), 400 / Math.max(width, height));
    width *= scale; height *= scale;
  } else if (u !== 0.5) { width = limit(width * (u ? du : 1 - du), 5, 400); }
  else { height = limit(height * (v ? dv : 1 - dv), 5, 400); }
  const [nx, ny] = FlatFit.matrix({ ...fit, width, height }).point(1 - u, 1 - v);
  return { ...fit, width, height, x: fit.x + 100 * (ax - nx), y: fit.y + 100 * (ay - ny) };
}

function skew(drag, dx, dy) {
  const { fit, u, v, w, h } = drag;
  const angle = fit.rotation / degrees, co = Math.cos(angle), si = Math.sin(angle);
  if (u === 0.5) {
    const shift = (dx * w * co + dy * h * si) / (h * fit.height / 100 * (v - 0.5));
    return { ...fit, skewX: degrees * Math.atan(Math.tan(fit.skewX / degrees) + shift) };
  }
  const shift = (dy * h * co - dx * w * si) / (w * fit.width / 100 * (u - 0.5));
  return { ...fit, skewY: degrees * Math.atan(Math.tan(fit.skewY / degrees) + shift) };
}

export function fitControl(layer, options) {
  const { el, room, viewer, selection, start, editing, changed, remember } = options;
  const outline = Compose.type(layer.type).previewShape === 'window';
  // Whole-scene wire positions include gaps before the first painted device.
  // Only the per-device picker can skip devices with no painted LEDs.
  const targets = (room?.parts || []).filter(p => !layer.only?.length || layer.only.includes(p.id));
  const parts = targets.filter(p => !selection || selection.subarray(p.first, p.first + p.count).some(Boolean));
  const per = room && layer.per;
  const button = (textContent, title = '') => el('button', { type: 'button', textContent, title });
  const edit = button('Fit to LEDs');
  edit.className = 'wz-fit-edit';
  edit.setAttribute('aria-expanded', 'false');
  const panel = el('div', { className: 'wz-fit-panel', hidden: true });
  const actions = el('div', { className: 'wz-fit-actions' }, edit);
  const section = el('section', { className: 'wz-fit' }, actions, panel);
  if (room && !parts.length || !room && selection && !selection.some(Boolean)) {
    edit.disabled = true;
    section.append(el('p', { className: 'wz-plane-note', textContent: 'No matching LEDs on this map.' }));
    return { layer, section, open() {}, close() {}, dispose() {} };
  }

  const stage = viewer.canvas.parentElement;
  const canvas = el('canvas', { className: 'wz-fit-canvas' });
  canvas.setAttribute('aria-label', 'Layer fit preview');
  const ctx = canvas.getContext('2d');
  const size = button('Resize'), shear = button('Skew'), done = button('Done');
  const minus = button('−', 'Zoom out'), plus = button('+', 'Zoom in'), home = button('100%', 'Reset zoom');
  const bar = el('div', { className: 'wz-fit-bar' }, size, shear, minus, home, plus, done);
  home.className = 'wz-fit-home';
  const route = button('Path'), editPath = button('Edit path');
  const editor = outline && pathEditor(el, button, layer.type, (path, commit) => set({ ...fit, path }, commit));
  if (editor) {
    editPath.className = 'wz-fit-edit';
    editPath.onclick = () => open(undefined, 'path');
    actions.append(editPath);
    route.onclick = () => mode('path');
    shear.after(route);
  }
  const hint = el('div', { className: 'wz-fit-hint' });
  const overlay = el('div', { className: 'wz-fit-stage' }, canvas, bar, hint);
  const picker = el('select');
  picker.setAttribute('aria-label', 'Fit device');
  let part = per ? parts.find(p => p.id === room.current) || parts[0] : null;
  if (per && parts.length > 1) {
    for (const p of parts) { picker.add(new Option(p.name, p.id)); }
    panel.append(el('label', {className: 'wz-fit-device'}, 'Device', picker));
    picker.onchange = () => load(picker.value);
  } else {
    panel.append(el('strong', { textContent: room ? (parts.length === 1 ? parts[0].name : 'Across selected devices') : 'Selected lights' }));
  }
  const reset = button('Reset fit'), square = button('Square (1:1)', 'Fit a square inside these lights');
  if (editor) { panel.append(editor.panel); }
  const sizing = el('div', { className: 'wz-fit-pair' }, reset, square);
  panel.append(sizing);
  const inputs = {}, values = el('div', { className: 'wz-fit-values' });
  const defaults = { clip: !outline };
  const labels = { width: 'Width', height: 'Height', x: 'Move X', y: 'Move Y', rotation: 'Rotation', skewX: 'Skew X', skewY: 'Skew Y' };
  const rotate = el('input', { type: 'range', min: -180, max: 180, step: 1 });
  rotate.setAttribute('aria-label', 'Rotate layer');
  for (const key of ['width', 'height', 'x', 'y', 'skewX', 'skewY', 'rotation']) {
    const [min, max, def] = FlatFit.fields[key];
    defaults[key] = def;
    const field = inputs[key] = el('input', { type: 'number', min, max, step: 0.1 });
    field.setAttribute('aria-label', labels[key]);
    field.onfocus = () => field.select();
    field.onchange = () => {
      if (Number.isFinite(field.valueAsNumber)) { set({ ...fit, [key]: field.valueAsNumber }); }
      else { sync(); }
    };
    field.onkeydown = e => {
      if (e.key === 'Escape') { e.stopPropagation(); field.value = fit[key]; }
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); field.blur(); }
    };
    const angle = key.startsWith('skew') || key === 'rotation';
    const label = el('label', {}, labels[key], field, angle ? '°' : '%');
    if (key === 'rotation') { label.prepend(rotate); }
    values.append(label);
  }
  const clip = el('input', { type: 'checkbox' });
  panel.append(values);
  let border, borderLabel, borderValue;
  if (outline) {
    defaults.border = 1;
    border = el('input', { type: 'range', min: 1, max: FlatFit.maxBorder, step: 1 });
    border.setAttribute('aria-label', 'Border width');
    borderValue = el('output');
    borderLabel = el('label', {className: 'wz-fit-border'}, 'Border width', border, borderValue);
    border.oninput = () => set({ ...fit, border: border.valueAsNumber }, false);
    border.onchange = () => changed(true);
    panel.append(borderLabel);
  }
  panel.append(el('label', {className: 'wz-fit-clip'}, clip, 'Clip outside frame'));
  let active = false, skewing = false, shaping = false, drag, fit, map, layoutKey, last, view, handles;
  let zoom = 1;
  function sync() {
    for (const [k, input] of Object.entries(inputs)) { input.value = fit[k]; }
    rotate.value = fit.rotation;
    clip.checked = fit.clip;
    if (border) {
      borderLabel.hidden = !map.pitch && !shaping;
      border.value = fit.border;
      borderValue.textContent = fit.border === 1 ? '1 LED' : fit.border + ' LEDs';
      editor.sync(fit, map);
    }
    last = null;
  }
  function set(next, commit = true) {
    const saved = FlatFit.clean({ aspect: map.aspect, ...next }, outline);
    if (part) {
      const list = (layer.fits || []).filter(f => f.id !== part.id);
      if (saved) { list.push({ id: part.id, ...saved }); }
      if (list.length) { layer.fits = list; } else { delete layer.fits; }
    } else if (saved) { layer.fit = saved; } else { delete layer.fit; }
    fit = { ...defaults, ...saved };
    // Switching a legacy frame to a path can change the wire layout. Refresh
    // the grid without losing the zoom or the point currently being dragged.
    if (layoutKey !== layout()) { rebuildMap(); }
    sync();
    if (commit) { changed(true); }
  }
  reset.onclick = () => { set({ ...defaults, path: fit.path }); zoomBy(0); };
  square.onclick = () => {
    set({ ...fit, width: 100 / Math.max(map.aspect, 1), height: 100 * Math.min(map.aspect, 1) });
    zoomBy(0);
  };
  clip.onchange = () => set({ ...fit, clip: clip.checked });
  rotate.oninput = () => set({ ...fit, rotation: rotate.valueAsNumber }, false);
  rotate.onchange = () => changed(true);
  function zoomBy(factor) {
    zoom = factor ? limit(zoom * factor, 0.15, 4) : 1;
    home.textContent = Math.round(zoom * 100) + '%';
    last = null;
  }
  minus.onclick = () => zoomBy(0.8);
  plus.onclick = () => zoomBy(1.25);
  home.onclick = () => zoomBy(0);
  canvas.onwheel = e => { e.preventDefault(); if (!drag) { zoomBy(e.deltaY > 0 ? 0.8 : 1.25); } };
  function mode(name) {
    skewing = name === 'skew';
    shaping = outline && name === 'path';
    size.setAttribute('aria-pressed', String(!skewing && !shaping));
    shear.setAttribute('aria-pressed', String(skewing));
    route.setAttribute('aria-pressed', String(shaping));
    values.hidden = sizing.hidden = shaping;
    if (editor) { editor.panel.hidden = !shaping; }
    hint.textContent = shaping ? 'Drag points · Click a line to split it · Click away to extend an open path' :
      skewing ? 'Drag a diamond to skew · Drag inside to move' :
      'Drag inside to move · Corners scale · Edges stretch';
    sync();
  }
  size.onclick = () => mode('size');
  shear.onclick = () => mode('skew');
  function layout() {
    return JSON.stringify([layer.plane, layer.p.layout, layer.p.rows, layer.type === 'outline-line' || !!fit.path]);
  }
  function rebuildMap() {
    map = mapFor(layer, options, targets, part);
    layoutKey = layout();
  }
  function load(id) {
    if (per) { part = parts.find(p => p.id === id) || part; picker.value = part.id; }
    fit = { ...defaults, ...FlatFit.read(layer, part?.id, outline) };
    rebuildMap();
    if (editor) { editor.deselect(); }
    zoomBy(0);
    sync();
  }
  function open(id, tool) {
    start();
    active = true;
    load(id);
    mode(tool);
    stage.append(overlay);
    edit.textContent = 'Done fitting';
    editPath.hidden = true;
    edit.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    editing(true);
  }
  function close() {
    if (!active) { return; }
    finish();
    active = false;
    overlay.remove();
    edit.textContent = 'Fit to LEDs';
    editPath.hidden = false;
    edit.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    editing(false);
  }
  edit.onclick = () => active ? close() : open();
  done.onclick = close;

  // Show this layer by itself and keep it visible even outside its timeline
  // range. During a drag only this one frame has to be redrawn.
  function draw(t) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) { return; }
    if (layoutKey !== layout()) { load(part?.id); }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = JSON.stringify([width, height, dpr, layer.colors, layer.p]);
    const frame = Math.floor(t * 600);
    const { space, x, aspect, active: dots } = map;
    if (last?.key !== key) {
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const color of x.ty.colors) {
        const rgb = parseInt((layer.colors[color.key] || color.def).slice(1), 16);
        x.c[color.key] = [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255];
      }
      x.st = x.ty.prep(space, x);
      const h = Math.max(1, Math.min((width - 60) / aspect, height - (height < 260 ? 90 : 146))) * zoom;
      const w = h * aspect, left = (width - w) / 2, top = (height - h) / 2 + (height < 260 ? 17 : 8);
      // Mirror the path inside its frame, including the inverse used by drags.
      const matrix = FlatFit.matrix(fit, shaping && layer.p.mirror);
      const point = (u, v) => {
        const [a, b] = matrix.point(u, v);
        return [left + w * a, top + h * b];
      };
      view = { w, h, left, top, matrix, point };
      handles = (skewing ? edges : [...corners, ...edges]).map(([u,v]) => {
        const [x, y] = point(u, v);
        const cursor = u === 0.5 ? (skewing ? 'ew-resize' : 'ns-resize') :
          v === 0.5 ? (skewing ? 'ns-resize' : 'ew-resize') : u === v ? 'nwse-resize' : 'nesw-resize';
        return { x, y, u, v, cursor };
      });
    } else if (last.frame === frame) { return; }
    last = { key, frame };
    const { w, h, left, top, point } = view;
    ctx.clearRect(0, 0, width, height);
    const spacing = map.pitch && Math.min(w * map.pitch[0], h * map.pitch[1]);
    const r = limit(outline && !map.pitch ? 0.64 * (w+h) / dots.length :
      Math.min(spacing ? 0.36 * spacing : Infinity, 0.3 * Math.sqrt(w*h / dots.length)), 1, 8);
    ctx.strokeStyle = '#8399bd80'; ctx.lineWidth = 1; ctx.setLineDash([4,4]);
    ctx.strokeRect(left, top, w, h);
    ctx.setLineDash([]);
    const o = [0, 0, 0, 0];
    const byte = v => Math.max(0, Math.min(255, Math.round(v * 255 * o[3])));
    x.ty.frame(space, x, t);
    for (const p of dots) {
      x.ty.led(space, x, t, p.index - x.first, o);
      const px = left + w * p.x, py = top + h * p.y;
      ctx.fillStyle = Math.max(o[0], o[1], o[2]) * o[3] > 0.08 ?
        'rgb(' + byte(o[0]) + ',' + byte(o[1]) + ',' + byte(o[2]) + ')' : '#29354c';
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    }
    if (shaping) { editor.draw(ctx, point); return; }
    const ink = skewing ? '#ffc764' : '#78f6df';
    ctx.beginPath();
    for (const q of corners) { ctx.lineTo(...point(...q)); }
    ctx.closePath();
    ctx.strokeStyle = map.pitch ? ink + '88' : ink; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = ink + '52'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const k of [1/3, 2/3]) {
      ctx.moveTo(...point(k, 0)); ctx.lineTo(...point(k, 1));
      ctx.moveTo(...point(0, k)); ctx.lineTo(...point(1, k));
    }
    ctx.stroke();
    ctx.strokeStyle = '#0b172b'; ctx.lineWidth = 2; ctx.fillStyle = ink;
    for (const handle of handles) {
      ctx.save(); ctx.translate(handle.x, handle.y);
      if (skewing) { ctx.rotate(Math.PI / 4); }
      ctx.fillRect(-5, -5, 10, 10); ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }
  }

  function hit(e) {
    if (!view) { return null; }
    if (shaping) { return editor.hit(e, view); }
    let nearest, distance = e.pointerType === 'touch' ? 22 : 13;
    for (const item of handles || []) {
      const d = Math.hypot(e.offsetX - item.x, e.offsetY - item.y);
      if (d < distance) { distance = d; nearest = item; }
    }
    if (nearest) { return nearest; }
    const [u, v] = view.matrix.sample((e.offsetX - view.left) / view.w, (e.offsetY - view.top) / view.h);
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { cursor: 'grab' } : null;
  }
  canvas.onpointerdown = e => {
    if (!view || drag || e.button !== 0) { return; }
    const handle = hit(e);
    if (!handle) { return; }
    e.preventDefault();
    remember();
    canvas.setPointerCapture(e.pointerId);
    drag = { ...view, ...handle, fit, id: e.pointerId, startX: e.clientX, startY: e.clientY };
    if (shaping) { drag.anchor = editor.begin(handle); last = null; }
    canvas.style.cursor = drag.u === undefined ? 'grabbing' : drag.cursor;
  };
  canvas.onpointermove = e => {
    if (!drag) { canvas.style.cursor = hit(e)?.cursor || 'default'; return; }
    if (drag.id !== e.pointerId) { return; }
    const dx = (e.clientX - drag.startX) / drag.w, dy = (e.clientY - drag.startY) / drag.h;
    if (drag.anchor) { editor.move(drag, dx, dy); }
    else if (drag.u === undefined) { set({ ...drag.fit, x: drag.fit.x + 100*dx, y: drag.fit.y + 100*dy }, false); }
    else { set(skewing ? skew(drag, dx, dy) : resize(drag, dx, dy), false); }
  };
  function finish(e) {
    if (!drag || (e && drag.id !== e.pointerId)) { return; }
    const { id, fit: before } = drag;
    drag = null;
    if (canvas.hasPointerCapture(id)) { canvas.releasePointerCapture(id); }
    canvas.style.cursor = 'grab';
    if (fit !== before) { changed(true); }
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;
  return {
    section, layer, open, close, draw, get active() { return active; }, get target() { return part?.id; },
    get tool() { return shaping ? 'path' : skewing ? 'skew' : 'size'; },
    dispose() { overlay.remove(); }
  };
}
