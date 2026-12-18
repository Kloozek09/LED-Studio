// Camera angles are only a drawing aid. A stroke always addresses physical LED numbers.
const faces = {
  front: [0, 0], back: [180, 0], side: [90, 0], left: [-90, 0],
  top: [0, 90], bottom: [0, -90], iso: [45, 35.264]
};
const guideOnly = view => ['window', 'door', 'row'].includes(view);

function rotatePoints(dots, [yaw, pitch], reverse) {
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  for (const p of dots) {
    const t = p.wx * sa + p.wz * ca;
    p.x = (p.wx * ca - p.wz * sa) * (reverse ? -1 : 1);
    p.y = t * sb - p.wy * cb;
    p.depth = t * cb + p.wy * sb;
  }
}

// Window starts bottom left and closes along the sill. Doorway leaves that edge open.
export function drawingPoints(coords, parts, view, ratio, reverse, yScale, angles) {
  const dots = [], spatial = !guideOnly(view);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const length = 2 + ratio * (view === 'window' ? 2 : 1);
    for (let k = 0; k < p.count; k++) {
      const index = p.first + k, i = 3 * index;
      const dot = {index, part: p, number: k + 1};
      if (spatial) {
        // Even a single visible part keeps its bends and rotation in the scene.
        // Only a standalone map uses positive Z away from the viewer.
        const xyz = [coords[i], coords[i + 1] * yScale, coords[i + 2] * (p.id ? 1 : -(p.depthScale || 1))];
        for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], xyz[j]); hi[j] = Math.max(hi[j], xyz[j]); }
        [dot.wx, dot.wy, dot.wz] = xyz;
      } else if (view === 'row') {
        dot.x = reverse ? -k : k; dot.y = 0;
      } else {
        const dist = k * length / Math.max(1, p.count - (view === 'door' ? 1 : 0));
        dot.x = Math.max(0, Math.min(ratio, dist - 1, view === 'window' ? length - dist : ratio)) * (reverse ? -1 : 1);
        dot.y = -Math.min(1, dist, Math.max(0, 2 + ratio - dist));
      }
      dots.push(dot);
    }
  }
  if (spatial) {
    const center = lo.map((v, j) => (v + hi[j]) / 2);
    for (const p of dots) { p.wx -= center[0]; p.wy -= center[1]; p.wz -= center[2]; }
    rotatePoints(dots, faces[view] || angles || faces.front, reverse);
  }
  return dots;
}

// Use the entire segment between pointer samples so fast strokes leave no gaps.
export function hitStroke(dots, a, b, radius, box) {
  const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
  const hits = [];
  for (const p of dots) {
    if (box) {
      if ((p.sx - a.x) * (p.sx - b.x) <= 0 && (p.sy - a.y) * (p.sy - b.y) <= 0) { hits.push({p, t: 0}); }
    } else {
      const t = Math.max(0, Math.min(1, ((p.sx - a.x) * dx + (p.sy - a.y) * dy) / (d2 || 1)));
      if ((p.sx - a.x - dx * t) ** 2 + (p.sy - a.y - dy * t) ** 2 <= radius * radius) { hits.push({p, t}); }
    }
  }
  return hits.sort((a, b) => a.t - b.t).map(h => h.p);
}

export function cleanGuide(guide) {
  if (!guide || typeof guide.view !== 'string') { return null; }
  const orbit = guide.view === 'orbit';
  if (orbit) {
    if (!Number.isFinite(guide.yaw) || !Number.isFinite(guide.pitch)) { return null; }
  } else if (!Object.hasOwn(faces, guide.view) && !guideOnly(guide.view)) { return null; }
  const hidden = Array.isArray(guide.hidden) ? [...new Set(guide.hidden.filter(id =>
    typeof id === 'string' && id && id !== '*' && id.length <= 128))].slice(0, 128) : [];
  return {view: guide.view, ratio: Number.isInteger(guide.ratio) ? Math.min(300, Math.max(25, guide.ratio)) : 100,
    ...(orbit ? { yaw: guide.yaw % 360, pitch: Math.max(-90, Math.min(90, guide.pitch)) } : {}),
    ...(hidden.length && guide.part === '*' ? { hidden } : {}),
    flip: guide.flip === true, part: typeof guide.part === 'string' ? guide.part.slice(0, 128) : ''};
}

// Match by device ID so moving or reordering devices never changes which ones are hidden.
export function guideParts(parts, guide) {
  if (!guide) { return parts; }
  if (guide.part !== '*') { return parts.filter(p => p.id === guide.part); }
  const hidden = new Set(guide.hidden);
  return parts.filter(p => !hidden.has(p.id));
}

// Cancel discards strokes. Keep the last viewpoint only while this layer is open.
const viewpoints = new WeakMap();

// Show the same rendered frames as the 3D view, rearranged only on the screen. This lets a
// strand be choreographed around a door even if the controller still has its original cone map.
export function guidePlayer(canvas, coords, room, guide, scale) {
  const parts = room || [{first: 0, count: coords.length / 3}];
  const chosen = room ? guideParts(parts, guide) : parts;
  if (!chosen.length || (chosen.length > 1 && ['window','door','row'].includes(guide.view))) { return null; }
  const dots = drawingPoints(coords, chosen, guide.view, guide.ratio / 100, guide.flip, scale, [guide.yaw, guide.pitch]);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const p of dots) {
    left = Math.min(left, p.x); right = Math.max(right, p.x);
    top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
  }
  const ctx = canvas.getContext('2d');
  let width, height, frame, animation;
  return (rgb, anim, f) => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!rgb || !w || !h || rgb.length !== coords.length || (animation === anim && frame === f && w === width && h === height)) { return; }
    if (width !== w || height !== h) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = w; height = h;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const factor = Math.min((w - 54) / (right - left || 1e-9), (h - 100) / (bottom - top || 1e-9));
      for (const p of dots) {
        p.sx = w / 2 + (p.x - (left + right) / 2) * factor;
        p.sy = h / 2 + 6 + (p.y - (top + bottom) / 2) * factor;
      }
    }
    animation = anim; frame = f;
    ctx.clearRect(0, 0, w, h);
    const radius = Math.max(1.5, Math.min(7, 55 / Math.sqrt(dots.length)));
    for (const p of dots) {
      const i = p.index * 3;
      const lit = rgb[i] || rgb[i+1] || rgb[i+2];
      ctx.fillStyle = lit ? 'rgb(' + rgb[i] + ',' + rgb[i+1] + ',' + rgb[i+2] + ')' : '#37445a';
      if (lit) {
        ctx.globalAlpha = .16;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, radius * 2.2, 0, 2 * Math.PI); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath(); ctx.arc(p.sx, p.sy, lit ? radius : radius * .6, 0, 2 * Math.PI); ctx.fill();
    }
  };
}

export function drawLEDs(options) {
  return openPad(options, options.layer, new Map());
}

function openPad(options, layer, drafts) {
  const {target, name, coords, room, scale, swatches, apply} = options;
  const draft = drafts.get(layer);
  const paint = layer.type === 'paint2d', n = coords.length / 3;
  const all = room || LEDPaint.single(options.layout, n);
  const allowed = all.filter(p => LEDPaint.members(p).length && (!room || !layer.only?.length || layer.only.includes(p.id)));
  if (!allowed.length || !n) { return false; }
  const address = LEDPaint.addresses(all, n);
  const unavailable = (layer.leds || []).filter(g => !address(g));
  let points = draft ? new Map(draft.history[draft.at]) : LEDPaint.unpack(layer.leds, all, n, paint);
  const dialog = document.createElement('dialog');
  dialog.className = 'draw-pad';
  dialog.setAttribute('aria-labelledby', 'draw-title');
  dialog.innerHTML = `
    <header><div><h2 id="draw-title"></h2><p class="draw-note"></p></div>
      <button type="button" data-act="undo">Undo</button><button type="button" data-act="redo">Redo</button>
    </header>
    <div class="draw-body">
      <div class="draw-map">
        <div class="draw-views">
          <details class="draw-devices">
            <summary data-id="device"></summary>
            <div class="draw-menu">
              <div><strong>Visible devices</strong><button data-act="show">Show all</button></div>
              <p>Hidden lights keep their edits.</p>
              <div data-id="devices"></div>
            </div>
          </details>
          <select aria-label="Drawing guide" data-id="view">
            <option value="front">Front</option><option value="back">Back</option>
            <option value="left">Left</option><option value="side">Right</option>
            <option value="top">Top</option><option value="bottom">Bottom</option>
            <option value="iso">Isometric</option><option value="orbit" disabled>Custom view</option>
            <option value="window">Window</option><option value="door">Doorway</option><option value="row">LED order</option>
          </select>
          <button data-mode="rotate" title="Drag to rotate the map, or hold Alt while using another tool">Rotate 3D</button>
          <label><input type="checkbox" data-id="flip"> Mirror</label>
        </div>
        <div class="draw-field">
          <canvas tabindex="0" aria-label="LED drawing area. Use the numbered range to edit without a pointer."></canvas>
          <output data-id="hover"></output>
          <div class="draw-axes" role="group" aria-label="Snap to view">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <path stroke="#fb8393" d="M16 30L84 70"/>
              <path stroke="#68e6bc" d="M50 10V90"/>
              <path stroke="#80baff" d="M16 70L84 30"/>
            </svg>
            <button data-face="side" title="Right (+X)">X</button>
            <button data-face="left" title="Left (−X)">−X</button>
            <button data-face="top" title="Top (+Y)">Y</button>
            <button data-face="bottom" title="Bottom (−Y)">−Y</button>
            <button data-face="front" title="Front (+Z)">Z</button>
            <button data-face="back" title="Back (−Z)">−Z</button>
            <button data-face="iso" title="Isometric">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#b9dcff" d="M12 1L23 7 12 13 1 7Z"/>
                <path fill="#6699e4" d="M1 7L12 13V24L1 18Z"/><path fill="#4275c4" d="M12 13L23 7V18L12 24Z"/></svg>
            </button>
          </div>
        </div>
        <div class="draw-guide"><span data-id="hint">Scroll to zoom · Drag with Pan to move</span>
          <label hidden data-id="aspect">Width <input aria-label="Guide width" type="range" min="25" max="300" value="100" data-id="ratio"></label>
          <div class="draw-zoom"><button data-act="out" aria-label="Zoom out">−</button><button data-act="fit">Fit</button><button data-act="in" aria-label="Zoom in">+</button></div>
        </div>
      </div>
      <div class="draw-side">
        <h3>Tools</h3>
        <div class="draw-tools">
          <button data-mode="brush">Brush</button><button data-mode="erase">Eraser</button>
          <button data-mode="line">Line</button><button data-mode="box">Rectangle</button>
          <button data-mode="dot">Single LED</button><button data-mode="pan">Pan</button>
        </div>
        <div class="draw-size">
          <label for="draw-size">Brush size</label>
          <input id="draw-size" type="range" data-id="size" min="2" max="200" value="32">
          <input type="number" aria-label="Brush diameter in pixels" data-id="diameter" min="2" max="200" value="32"> px
        </div>
        <section data-id="palette"><h3>Color</h3>
          <label class="draw-color"><input type="color" aria-label="Paint color" value="#ff7a00" data-id="color"><output data-id="hex"></output></label>
          <div class="draw-swatches"></div>
        </section>
        <section><h3>LED range</h3>
          <div class="draw-range"><input type="number" aria-label="First LED" required min="1" value="1" data-id="first"><span>to</span>
            <input type="number" aria-label="Last LED" required min="1" value="1" data-id="last"></div>
          <div class="draw-pair"><button data-act="range">Paint</button><button data-act="remove">Erase</button></div>
        </section>
        <section class="draw-pair"><button data-act="all">Fill all</button><button data-act="clear">Clear</button></section>
      </div>
    </div>
    <footer><output aria-live="polite" data-id="count"></output>
      <button data-act="cancel">Cancel</button><button class="primary" data-act="apply"></button>
    </footer>`;
  const q = s => dialog.querySelector(s), get = id => q('[data-id="' + id + '"]');
  const action = key => q('[data-act="' + key + '"]');
  const device = get('device'), view = get('view'), color = get('color'), canvas = q('canvas'), ctx = canvas.getContext('2d');
  q('h2').textContent = paint || target ? 'Draw in 2D' : 'Select LEDs · ' + name;
  if (target) {
    const choice = document.createElement('select');
    choice.setAttribute('aria-label', 'Drawing mode');
    choice.add(new Option('New drawing', 'paint'));
    choice.add(new Option('Select LEDs for ' + name, 'select'));
    choice.value = paint ? 'paint' : 'select';
    choice.onchange = () => dialog.close('switch');
    q('h2').after(choice);
  }
  q('.draw-note').textContent = paint ? 'Drag to paint. Right-drag to erase. Set motion after applying.' : 'Only highlighted LEDs will show this layer.';
  action('apply').textContent = paint ? 'Apply drawing' : 'Apply selection';
  if (!paint) { get('palette').hidden = true; action('range').textContent = 'Select'; action('all').textContent = 'Select all'; }
  const saved = cleanGuide(viewpoints.get(layer) || layer.guide);
  const menu = q('.draw-devices'), cube = q('.draw-axes');
  menu.hidden = !room;
  const previous = guideParts(allowed, saved);
  // A device may have been removed or Apply To may have changed since the last edit.
  const shown = new Set((previous.length ? previous : allowed).map(p => p.id));
  function solo(id) { shown.clear(); shown.add(id); }
  if (saved) {
    view.value = saved.view;
    get('ratio').value = saved.ratio;
    get('flip').checked = saved.flip;
  }
  let angles = saved?.view === 'orbit' ? [saved.yaw, saved.pitch] : faces[view.value] || faces.front;
  let zoom = 1, ox = 0, oy = 0, w = 0, h = 0, dots = [], visible = [], mode = 'brush', drag = null, hover = null;
  let history = draft?.history || [new Map(points)], at = draft?.at || 0;
  const size = get('size'), diameter = get('diameter');
  if (draft) {
    color.value = draft.color;
    size.value = diameter.value = draft.size;
  }
  const radius = () => Number(size.value) / 2;
  // Filtering changes only which LEDs can be hit. All painted devices stay in the undo history.
  const checks = allowed.map(p => {
    const check = document.createElement('input'), label = document.createElement('label');
    const row = document.createElement('div'), only = document.createElement('button');
    check.type = 'checkbox';
    check.onchange = () => {
      if (check.checked) { shown.add(p.id); } else { shown.delete(p.id); }
      layout();
    };
    label.append(check, p.name);
    only.textContent = 'Only';
    only.setAttribute('aria-label', 'Show only ' + p.name);
    only.onclick = () => { solo(p.id); menu.open = false; layout(); };
    row.append(label, only);
    get('devices').append(row);
    return check;
  });
  action('show').onclick = () => { for (const p of allowed) { shown.add(p.id); } layout(); };
  dialog.addEventListener('pointerdown', e => {
    if (menu.open && !menu.contains(e.target)) { menu.open = false; e.preventDefault(); e.stopPropagation(); }
  }, true);
  dialog.oncancel = e => { if (menu.open) { e.preventDefault(); menu.open = false; } };
  const status = () => {
    const selected = dots.reduce((s, p) => s + Number(points.has(p.index)), 0);
    get('count').textContent = selected + ' of ' + dots.length + ' LEDs' + (selected !== points.size ? ' · ' + points.size + ' total' : '');
    action('undo').disabled = at === 0; action('redo').disabled = at === history.length - 1;
    action('apply').disabled = !points.size;
    action('clear').disabled = !selected;
  };
  function remember() {
    const previous = history[at];
    if (points.size === previous.size && [...points].every(([i, v]) => previous.get(i) === v)) { redraw(); return; }
    history = history.slice(0, at + 1);
    history.push(new Map(points));
    if (history.length > 40) { history.shift(); }
    at = history.length - 1;
    redraw();
  }
  function step(by) {
    if (drag || !history[at + by]) { return; }
    at += by; points = new Map(history[at]); redraw();
  }
  function choose(key) {
    mode = key;
    for (const button of dialog.querySelectorAll('[data-mode]')) { button.setAttribute('aria-pressed', String(button.dataset.mode === mode)); }
    canvas.style.cursor = ['pan','rotate'].includes(mode) ? 'grab' : 'crosshair';
    size.disabled = diameter.disabled = !['brush', 'line', 'erase'].includes(mode);
    get('hint').textContent = mode === 'rotate' ? 'Drag to rotate · Choose Brush to paint' :
      guideOnly(view.value) ? 'Guide only · Your saved map stays unchanged' : 'Scroll to zoom · Alt + drag to rotate · [ ] to resize brush · Middle mouse drag to pan';
  }
  function pickColor() {
    get('hex').textContent = color.value.toUpperCase();
    for (const b of q('.draw-swatches').children) { b.setAttribute('aria-pressed', String(b.title === color.value)); }
    if (['erase', 'pan', 'rotate'].includes(mode)) { choose('brush'); }
  }
  for (const value of swatches) {
    const b = document.createElement('button');
    b.title = value; b.setAttribute('aria-label', 'Paint ' + value); b.style.background = value;
    b.onclick = () => { color.value = value; pickColor(); };
    q('.draw-swatches').append(b);
  }
  for (const b of dialog.querySelectorAll('[data-mode]')) {
    b.onclick = () => {
      const key = b.dataset.mode;
      if (key === 'rotate' && guideOnly(view.value)) { view.value = 'front'; layout(); }
      choose(key === 'rotate' && mode === key ? 'brush' : key);
      redraw();
    };
  }
  color.oninput = pickColor;
  pickColor();
  function changeSize(value, showRing) {
    size.value = value;
    diameter.value = size.value;
    if (showRing) { hover = { x: w / 2, y: h / 2 }; }
    redraw();
  }
  size.oninput = () => changeSize(size.value, true);
  size.onblur = () => { hover = null; redraw(); };
  diameter.onchange = () => changeSize(diameter.value || size.value, true);
  diameter.onkeydown = e => { if (e.key === 'Enter') { diameter.blur(); } };

  let bounds, byDepth = [], unit = 1, centerX = 0;
  function measure() {
    bounds = {left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity};
    for (const p of dots) {
      bounds.left = Math.min(bounds.left, p.x); bounds.right = Math.max(bounds.right, p.x);
      bounds.top = Math.min(bounds.top, p.y); bounds.bottom = Math.max(bounds.bottom, p.y);
    }
    frame();
  }
  // Keep the corner controls clear of the fitted drawing. Only shift the
  // center when the map would actually reach into the lower-left corner.
  function frame() {
    const dx = bounds.right - bounds.left, dy = bounds.bottom - bounds.top;
    const scaleFor = width => Math.max(dx, dy) < 1e-8 ? 1 :
      Math.min(Math.max(1, width - 68) / (dx || 1e-9), Math.max(1, h - 68) / (dy || 1e-9));
    unit = scaleFor(w);
    centerX = w / 2;
    if (!cube.hidden) {
      const corner = cube.getBoundingClientRect().width + 18;
      if ((w - dx * unit) / 2 < corner && (h - dy * unit) / 2 < corner) {
        unit = scaleFor(w - corner + 34);
        centerX = Math.max(centerX, corner + dx * unit / 2);
      }
    }
  }
  function fit() { measure(); zoom = 1; ox = oy = 0; hover = null; redraw(); }
  function updateAxes() {
    for (const button of cube.children) {
      if (button.dataset.face) { button.setAttribute('aria-pressed', String(button.dataset.face === view.value)); }
    }
  }
  for (const button of cube.querySelectorAll('button')) {
    button.setAttribute('aria-label', 'Snap to ' + button.title);
    button.onclick = () => { view.value = button.dataset.face; layout(); };
  }
  function layout() {
    visible = allowed.filter(p => shown.has(p.id));
    const single = visible.length === 1;
    device.textContent = single ? visible[0].name : 'Devices · ' + visible.length + '/' + allowed.length;
    checks.forEach((check, i) => {
      check.checked = shown.has(allowed[i].id);
      check.disabled = single && check.checked;
    });
    action('show').disabled = visible.length === allowed.length;
    const filtered = visible.length !== all.length;
    action('all').textContent = (paint ? 'Fill ' : 'Select ') + (filtered ? 'visible' : 'all');
    action('clear').textContent = filtered ? 'Clear visible' : 'Clear';
    for (const opt of view.options) {
      if (guideOnly(opt.value)) { opt.disabled = !single; }
    }
    if (!single && guideOnly(view.value)) { view.value = 'front'; }
    const flat = guideOnly(view.value);
    get('aspect').hidden = !['window', 'door'].includes(view.value);
    cube.hidden = flat;
    angles = faces[view.value] || angles;
    updateAxes();
    dots = drawingPoints(coords, visible, view.value, get('ratio').value / 100, get('flip').checked, scale, angles);
    byDepth = flat ? dots : dots.slice().sort((a, b) => a.depth - b.depth);
    for (const field of [get('first'), get('last')]) {
      field.disabled = !single; field.max = dots.length; field.value = Math.min(dots.length, Number(field.value) || 1);
    }
    for (const key of ['range','remove']) { action(key).disabled = !single; }
    q('.draw-range').parentNode.querySelector('h3').textContent = single ? 'LED range' : 'Choose a device for ranges';
    fit();
    choose(flat && mode === 'rotate' ? 'brush' : mode);
  }
  function redraw() {
    status();
    const factor = zoom * unit;
    ctx.clearRect(0, 0, w, h);
    const r = Math.min(7, Math.max(2, 44 / Math.sqrt(dots.length))) * Math.min(1.8, Math.sqrt(zoom));
    const rect = drag && (drag.tool === 'line' || drag.tool === 'box');
    const preview = rect ? new Set(hitStroke(dots, drag.start, drag.end, radius(), drag.tool === 'box')) : null;
    for (const p of byDepth) {
      p.sx = centerX + ox + (p.x - (bounds.left + bounds.right) / 2) * factor;
      p.sy = h / 2 + oy + (p.y - (bounds.top + bounds.bottom) / 2) * factor;
      if (p.sx < -20 || p.sx > w + 20 || p.sy < -20 || p.sy > h + 20) { continue; }
      const value = preview && preview.has(p) ? color.value : points.get(p.index);
      ctx.fillStyle = value ? (paint ? value : '#4ee6d4') : '#607494';
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, 2 * Math.PI); ctx.fill();
      if (value || (hover && hover.near === p)) {
        ctx.strokeStyle = value ? '#ffffffbd' : '#fff'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    if (rect) {
      const {start:a, end:b} = drag;
      ctx.strokeStyle = '#bcd8ff'; ctx.lineWidth = 1;
      if (drag.tool === 'box') {
        ctx.fillStyle = '#71a9ff25'; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else { ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke(); }
    }
    const tool = drag?.tool || mode;
    if (hover && !['pan', 'rotate', 'box'].includes(tool)) {
      const snap = tool === 'dot' && hover.near;
      ctx.beginPath(); ctx.arc(snap ? snap.sx : hover.x, snap ? snap.sy : hover.y, tool === 'dot' ? r + 4 : radius(), 0, 2 * Math.PI);
      ctx.fillStyle = tool === 'erase' ? '#ff888822' : (paint ? color.value : '#4ee6d4') + '28';
      ctx.fill();
      ctx.strokeStyle = tool === 'erase' ? '#ff8888' : '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    get('hover').textContent = drag?.tool === 'rotate' ? 'Rotation ' + Math.round(angles[0]) + '° · Tilt ' + Math.round(angles[1]) + '°' :
      hover?.near ? hover.near.part.name + ' · LED ' + hover.near.number : '';
  }
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); frame(); redraw();
  }
  function zoomBy(multiplier, x = w / 2, y = h / 2) {
    const next = Math.min(64, Math.max(1, zoom * multiplier)), factor = next / zoom;
    if (next === 1) { fit(); return; }
    ox = (ox - x + centerX) * factor + x - centerX;
    oy = (oy - y + h / 2) * factor + y - h / 2;
    zoom = next; hover = null; redraw();
  }
  function locate(e) {
    const rect = canvas.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
    let distance = 16 * 16, near = null;
    for (const p of byDepth) {
      const d = (x - p.sx) ** 2 + (y - p.sy) ** 2;
      if (d <= distance) { distance = d; near = p; }
    }
    return {x, y, near};
  }
  function mark(list, erase) {
    for (const p of list) {
      if (erase) { points.delete(p.index); } else { points.set(p.index, paint ? color.value : true); }
    }
  }
  canvas.onpointerdown = e => {
    if (drag || e.button > 2) { return; }
    canvas.setPointerCapture(e.pointerId);
    const start = hover = locate(e);
    const tool = e.button === 1 ? 'pan' : e.button === 2 ? 'erase' : e.altKey && !guideOnly(view.value) ? 'rotate' : mode;
    drag = {start, end: start, id: e.pointerId, tool};
    if (tool === 'dot' && start.near) {
      const p = start.near;
      mark([p], points.get(p.index) === (paint ? color.value : true));
      get('first').value = get('last').value = p.number;
    } else if (tool === 'brush' || tool === 'erase') { mark(hitStroke(dots, start, start, radius()), tool === 'erase'); }
    redraw();
  };
  canvas.onpointermove = e => {
    if (drag && drag.id !== e.pointerId) { return; }
    hover = locate(e);
    if (drag) {
      const old = drag.end; drag.end = hover;
      if (drag.tool === 'pan') { ox += hover.x - old.x; oy += hover.y - old.y; }
      if (drag.tool === 'rotate' && (hover.x !== old.x || hover.y !== old.y)) {
        const yaw = angles[0] - (hover.x - old.x) * 0.5;
        angles = [((yaw + 540) % 360 + 360) % 360 - 180, Math.min(90, Math.max(-90, angles[1] + (hover.y - old.y) * 0.4))];
        view.value = 'orbit';
        updateAxes();
        rotatePoints(dots, angles, get('flip').checked);
        byDepth.sort((a, b) => a.depth - b.depth);
      }
      if (drag.tool === 'brush' || drag.tool === 'erase') { mark(hitStroke(dots, old, hover, radius()), drag.tool === 'erase'); }
    }
    redraw();
  };
  canvas.onpointerup = e => {
    if (drag?.id !== e.pointerId) { return; }
    canvas.onpointermove(e);
    const {tool, start, end} = drag;
    if (tool === 'line' || tool === 'box') { mark(hitStroke(dots, start, end, radius(), tool === 'box')); }
    drag = null;
    if (tool === 'rotate' && zoom === 1 && !ox && !oy) { fit(); }
    else if (tool === 'pan' || tool === 'rotate') { redraw(); } else { remember(); }
  };
  canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (drag?.id === e.pointerId) { drag = null; points = new Map(history[at]); redraw(); }
  };
  canvas.onpointerleave = () => { hover = null; redraw(); };
  canvas.oncontextmenu = e => e.preventDefault();
  canvas.onwheel = e => { e.preventDefault(); if (!drag) { zoomBy(e.deltaY > 0 ? 0.8 : 1.25, e.offsetX, e.offsetY); } };
  get('flip').onchange = layout;
  view.onchange = () => { get('ratio').value = view.value === 'door' ? 50 : 120; layout(); };
  get('ratio').oninput = layout;
  action('in').onclick = () => zoomBy(1.5); action('out').onclick = () => zoomBy(1 / 1.5);
  action('fit').onclick = fit;
  action('clear').onclick = () => { mark(dots, true); remember(); };
  action('all').onclick = () => { mark(dots, false); remember(); };
  for (const key of ['range','remove']) {
    action(key).onclick = () => {
      const a = get('first'), b = get('last');
      if (!a.reportValidity() || !b.reportValidity() || !a.value || !b.value) { return; }
      const start = Number(a.value), end = Number(b.value);
      const list = dots.slice(Math.min(start,end) - 1, Math.max(start,end));
      mark(start > end ? list.reverse() : list, key === 'remove'); remember();
    };
  }
  action('undo').onclick = () => step(-1); action('redo').onclick = () => step(1);
  dialog.onkeydown = e => {
    if (['[', ']'].includes(e.key) && !size.disabled && e.target !== diameter) {
      e.preventDefault();
      changeSize(Number(size.value) + (e.key === ']' ? 4 : -4), !hover);
    }
    if ((e.ctrlKey || e.metaKey) && ['z','y'].includes(e.key.toLowerCase())) {
      e.preventDefault(); step(e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1);
    }
    e.stopPropagation();
  };
  const observer = new ResizeObserver(resize);
  function currentGuide() {
    const guide = {view: view.value, part: visible.length === 1 ? visible[0].id : '*',
      ratio: Number(get('ratio').value), flip: get('flip').checked};
    if (view.value === 'orbit') { [guide.yaw, guide.pitch] = angles; }
    if (guide.part === '*' && visible.length < allowed.length) {
      guide.hidden = allowed.filter(p => !shown.has(p.id)).map(p => p.id);
    }
    return guide;
  }
  dialog.onclose = () => {
    if (dialog.returnValue !== 'apply') { viewpoints.set(layer, currentGuide()); }
    observer.disconnect(); dialog.remove();
    // Keep each mode's edits and undo stack separate until Apply or Cancel.
    if (dialog.returnValue === 'switch') {
      drafts.set(layer, {history, at, color: color.value, size: size.value});
      openPad(options, paint ? target : options.layer, drafts);
    }
  };
  action('cancel').onclick = () => dialog.close();
  action('apply').onclick = () => {
    const groups = LEDPaint.pack(points, all, n, paint);
    // Keep missing devices when editing the remaining lights. Repainting a resized strand
    // replaces the previous drawing for that strand instead of stacking two versions.
    const identity = g => JSON.stringify([g.id, g.member]);
    const edited = new Set(groups.map(identity));
    for (const g of unavailable) { if (!edited.has(identity(g))) { groups.push(g); } }
    if (apply(groups, currentGuide(), layer) !== false) { viewpoints.delete(layer); dialog.close('apply'); }
    else { get('count').textContent = 'Drawing too large. Use fewer separate strokes.'; }
  };
  document.body.append(dialog);
  dialog.showModal();
  layout(); resize(); observer.observe(canvas);
  return true;
}
