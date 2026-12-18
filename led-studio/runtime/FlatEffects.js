// Flat layers share the same preparation and playback in Studio and on mobile.
// x runs left to right, y top to bottom. s follows the perimeter from the lower left.
var FlatFit = (function () {
  'use strict';
  const { abs, min, max, sin, cos, PI, floor, hypot, atan2, pow, round } = Math;
  const tau = PI * 2;
  const frac = n => n - floor(n);
  const clamp = n => min(1, max(0, n));
  const wave = n => 0.5 + 0.5 * cos(tau * n);
  const dist = n => abs(n - round(n));
  const peak = (n, width) => clamp(1 - abs(n) / width);
  const pulse = (n, width) => peak(dist(n), width);
  const trail = (n, width) => clamp(1 - frac(n) / width);
  const hash = n => frac(sin(n * 127.1 + 53.7) * 43758.5453);
  function light(o, color, strength = 1) {
    const v = clamp(strength);
    o[0] = color[0] * v; o[1] = color[1] * v; o[2] = color[2] * v;
  }
  function mix(o, a, b, f, strength = 1) {
    const v = clamp(strength), k = clamp(f) * v, j = v - k;
    o[0] = a[0] * j + b[0] * k;
    o[1] = a[1] * j + b[1] * k;
    o[2] = a[2] * j + b[2] * k;
  }
  function ribbon(o, a, b, c, f, strength = 1) {
    const k = 3 * frac(f);
    if (k < 1) { mix(o, a, b, k, strength); }
    else if (k < 2) { mix(o, b, c, k - 1, strength); }
    else { mix(o, c, a, k - 2, strength); }
  }

  const outlines = '2D Outline effects (Windows, doorways, etc)';
  const curtains = '2D Light curtains';
  const maxBorder = 8, maxPoints = 64;
  function cleanPath(path) {
    const points = path?.points;
    if (!Array.isArray(points) || points.length < 2 || points.length > maxPoints) { return null; }
    const copy = [];
    for (const p of points) {
      if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) { return null; }
      copy.push([clamp(p[0]), clamp(p[1])]);
    }
    return { points: copy, closed: points.length > 2 && path.closed === true, smooth: path.smooth === true };
  }
  function pathFor(fit, type) {
    return fit?.path || (type === 'outline-line' ? { points: [[0, 0.5], [1, 0.5]] } : null);
  }
  // A fit belongs to the artwork, never to the device map. Store only deviations
  // from the original fit, keyed by stable device id when a layer repeats.
  const fields = {
    width: [5, 400, 100], height: [5, 400, 100], x: [-200, 200, 0], y: [-200, 200, 0],
    rotation: [-180, 180, 0], skewX: [-60, 60, 0], skewY: [-60, 60, 0]
  };
  function clean(raw, outline) {
    if (!raw || typeof raw !== 'object') { return null; }
    const fit = {};
    for (const [key, [lo, hi, def]] of Object.entries(fields)) {
      if (!Number.isFinite(raw[key])) { continue; }
      const v = round(max(lo, min(hi, raw[key])) * 10) / 10;
      if (v !== def) { fit[key] = v; }
    }
    // Retain the proportions used for angles even on a phone with a different display scale.
    if ((fit.rotation || fit.skewX || fit.skewY) && Number.isFinite(raw.aspect) && raw.aspect > 0) {
      fit.aspect = max(0.02, min(50, raw.aspect));
    }
    if (typeof raw.clip === 'boolean' && raw.clip === outline) { fit.clip = raw.clip; }
    if (outline && Number.isFinite(raw.border) && round(raw.border) > 1) {
      fit.border = min(maxBorder, round(raw.border));
    }
    const path = outline && cleanPath(raw.path);
    if (path) { fit.path = path; }
    return Object.keys(fit).length ? fit : null;
  }
  function read(layer, partId, outline) {
    return clean(partId ? Array.isArray(layer.fits) && layer.fits.find(f => f?.id === partId) : layer.fit, outline);
  }
  // The frame uses the forward transform. Sample each fixed LED with its inverse.
  // Successive shears stay invertible even when both angles are 45 degrees.
  function matrix(fit, mirror = false) {
    const rad = PI / 180, angle = (fit.rotation || 0) * rad, co = cos(angle), si = sin(angle);
    const sx = Math.tan((fit.skewX || 0) * rad), sy = Math.tan((fit.skewY || 0) * rad);
    const ratio = fit.aspect || 1, w = (fit.width || 100) / (mirror ? -100 : 100), h = (fit.height || 100) / 100;
    const a = w * (co - si * sy), b = w * (si + co * sy) * ratio;
    const c = h * (co * sx - si * (1 + sy * sx)) / ratio, d = h * (si * sx + co * (1 + sy * sx));
    const cx = 0.5 + (fit.x || 0) / 100, cy = 0.5 + (fit.y || 0) / 100;
    return {
      point(u, v) { return [cx + a * (u - 0.5) + c * (v - 0.5), cy + b * (u - 0.5) + d * (v - 0.5)]; },
      sample(x, y) {
        return [0.5 + (d * (x - cx) - c * (y - cy)) / (w * h),
          0.5 + (a * (y - cy) - b * (x - cx)) / (w * h)];
      }
    };
  }

  // On a measured grid the gaps between rows dwarf the spread within a row.
  // Check the resulting spacing against every LED so an irregular map stays as drawn.
  function gridSteps(points, axis) {
    const values = points.map(p => p[axis]).sort((a, b) => a - b);
    let gap = 0;
    for (let i = 1; i < values.length; i++) { gap = max(gap, values[i] - values[i - 1]); }
    const starts = [0];
    for (let i = 1; i < values.length; i++) {
      if (values[i] - values[i - 1] > gap / 2) { starts.push(i); }
    }
    // Normalizing by the outermost LEDs can double a camera error at the
    // edges. Check the spread within each row and its position separately.
    const steps = starts.length - 1;
    for (let i = 0; i <= steps; i++) {
      const lo = values[starts[i]] * steps;
      const hi = values[(starts[i + 1] || values.length) - 1] * steps;
      if (hi - lo > 0.45 || round(lo) !== i || round(hi) !== i) { return 0; }
    }
    return steps;
  }

  // A strand already tracing a window or doorway has no interior. Keep following
  // that strand, including small imperfections in camera maps. On a surface we
  // need the LED spacing in each direction to draw a hollow, one-LED-wide frame.
  function surfacePitch(points, path) {
    const interior = points.some(p => min(p.x, 1 - p.x, p.y, 1 - p.y) > 0.05);
    if (!interior && !path) { return null; }
    const xs = new Set(), ys = new Set();
    for (const p of points) {
      xs.add(round(p.x * 100000)); ys.add(round(p.y * 100000));
    }
    if (xs.size * ys.size > points.length) {
      const x = gridSteps(points, 'x'), y = gridSteps(points, 'y');
      const cells = (x + 1) * (y + 1);
      if (x && y && cells < xs.size * ys.size && cells >= points.length && (cells <= points.length * 2 || !interior) &&
          new Set(points.map(p => round(p.y * y) * (x + 1) + round(p.x * x))).size === points.length) {
        // A line halfway between rows must pick the same row across its length.
        // Only these temporary samples move, never the device's map.
        for (const p of points) {
          p.x = round(p.x * x) / x;
          p.y = round(p.y * y) / y;
        }
        return [1 / x, 1 / y];
      }
    }
    if (min(xs.size, ys.size) > 1 && (xs.size * ys.size <= points.length * 2 ||
        (path && !interior && xs.size + ys.size <= points.length + 1))) {
      return [1 / (xs.size - 1), 1 / (ys.size - 1)];
    }
    if (!interior) { return null; }
    // Camera maps rarely have two samples at exactly the same X or Y.
    const step = 1 / max(2, Math.sqrt(points.length) - 1);
    return [step, step];
  }

  // Distances to the four sides in LED spacings. Measuring the inverse
  // transform once keeps the stroke width stable under resize, skew and rotation.
  function borderStroke(pitch, transform, fit) {
    const [dx, dy] = pitch, { sample } = transform || matrix({});
    const [u, v] = sample(0, 0), [ux, vx] = sample(dx, 0), [uy, vy] = sample(0, dy);
    const stepU = hypot(ux - u, uy - u), stepV = hypot(vx - v, vy - v);
    const width = fit?.border || 1;
    // Snap to the nearest row unless clipping explicitly requires an inside stroke.
    const offset = fit?.clip ? 0 : 0.5;
    return p => {
      const x = min(p.x, 1 - p.x) / stepU, y = min(p.y, 1 - p.y) / stepV;
      const row = Math.floor(min(x, y) + offset + 1e-7);
      if (row < 0 || row >= width) { p.outside = true; return; }
      // Sample the nearest edge so a wider border carries one continuous pattern.
      p.x = x <= y ? round(clamp(p.x)) : clamp(p.x);
      p.y = y <= x ? round(clamp(p.y)) : clamp(p.y);
    };
  }

  // Interpolate through the handles, including the join of a closed curve.
  // The editor uses these same segments for drawing and for inserting points.
  function pathSegments({ points, closed, smooth }, point) {
    const n = points.length, segments = [];
    const at = i => points[closed ? (i + n) % n : min(n - 1, max(0, i))];
    const steps = smooth && n > 2 ? 16 : 1;
    let [x, y] = point(...points[0]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      for (let j = 1; j <= steps; j++) {
        const t = j / steps;
        const curve = k => clamp(b[k] + 0.5 * t * (c[k] - a[k] +
          t * (2*a[k] - 5*b[k] + 4*c[k] - d[k] + t * (3*(b[k] - c[k]) + d[k] - a[k]))));
        const [u, v] = j === steps ? point(...c) : point(curve(0), curve(1));
        const dx = u - x, dy = v - y, len2 = dx*dx + dy*dy;
        if (len2 > 0) { segments.push({ i, x, y, dx, dy, len2 }); }
        x = u; y = v;
      }
    }
    return segments;
  }

  // Measure both width and travel in LED spacings after transforming the path.
  // Keep distances to the original knots so a curve doesn't gain extra corners.
  function pathStroke(path, pitch, transform, width) {
    const [sx, sy] = pitch, radius = width / 2;
    const segments = pathSegments(path, (u, v) => {
      const [x, y] = transform ? transform.point(u, v) : [u, v];
      return [x / sx, y / sy];
    });
    const knots = [];
    let total = 0;
    for (const s of segments) {
      s.start = total;
      s.length = Math.sqrt(s.len2);
      knots[s.i] ??= { start: total };
      total += s.length;
      knots[s.i].end = total;
      s.left = s.x + min(0, s.dx) - radius;
      s.right = s.x + max(0, s.dx) + radius;
      s.top = s.y + min(0, s.dy) - radius;
      s.bottom = s.y + max(0, s.dy) + radius;
    }
    return (p, x, y) => {
      x /= sx; y /= sy;
      let best = Infinity, nearest, along;
      for (const s of segments) {
        if (x < s.left - 1e-5 || x > s.right + 1e-5 || y < s.top - 1e-5 || y > s.bottom + 1e-5) { continue; }
        const u = x - s.x, v = y - s.y;
        const t = clamp((u*s.dx + v*s.dy) / s.len2);
        const dx = u - t*s.dx, dy = v - t*s.dy;
        const d = dx*dx + dy*dy;
        // A stroke exactly between two rows should pick just one of them.
        const delta = d - radius*radius;
        if (d >= best || delta > 1e-5) { continue; }
        if (abs(delta) <= 1e-5 && (abs(dy) > 1e-5 ? dy : dx) > 0 &&
            x - 2*dx >= -1e-5 && x - 2*dx <= 1/sx + 1e-5 &&
            y - 2*dy >= -1e-5 && y - 2*dy <= 1/sy + 1e-5) { continue; }
        best = d; nearest = s; along = s.start + t*s.length;
      }
      if (!nearest) { p.outside = true; return; }
      const knot = knots[nearest.i];
      p.s = along / total;
      p.corner = dist((along - knot.start) / (knot.end - knot.start));
    };
  }

  // The fit editor and both workers must use exactly the same LED positions,
  // including the gaps in a selection and the reversal of alternate columns.
  function grid(c, layer, tall = 1, depth = 1) {
    const outline = layer.ty.group === outlines;
    const { layout = 0, rows } = layer.p;
    const first = layer.first || 0, dots = new Array(c.n), active = [];
    const projected = !!Projection.clean(layer.L.plane);
    // Wire positions and spacing belong to the complete strand, including
    // gaps in a drawing. A device filter still defines which strands to use.
    const wiredSelection = !projected && layout && layer.selection;
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    let near = Infinity, far = -Infinity;
    for (let i = 0; i < c.n; i++) {
      if ((layer.mask && !layer.mask[i]) || (!wiredSelection && layer.selection && !layer.selection[first + i])) { continue; }
      const led = c.strip.ledAtIndex(i);
      const x = led.x || 0, y = led.y || 0, z = led.z || 0;
      left = min(left, x); right = max(right, x); bottom = min(bottom, y); top = max(top, y);
      near = min(near, z); far = max(far, z);
      dots[i] = { x, y, z, index: first + i };
      active.push(dots[i]);
    }
    // On a side wall, depth is the horizontal axis. An explicit projection always wins.
    const side = !projected && far - near > right - left;
    const w = side ? far - near : right - left, h = top - bottom;
    const fit = read(layer.L, layer.partId, outline);
    const path = outline && pathFor(fit, layer.L.type);
    const straight = path && !layout && min(w, h) < 1e-7;
    const wire = !projected && (layout || (!straight && min(w, h) < 1e-7));
    const frameWire = wire && outline && layout < 3;
    const height = max(1, round(rows || 20)), columns = Math.ceil(active.length / height);
    let sill = false;
    for (let k = 0; k < active.length; k++) {
      const p = active[k];
      if (straight && max(w, h) < 1e-7) {
        p.x = k / max(1, active.length - 1); p.y = 0.5;
      } else if (frameWire) {
        const door = layout === 2;
        const d = k * (door ? 3 : 4) / max(1, active.length - (door ? 1 : 0));
        p.x = clamp(min(d - 1, 4 - d)); p.y = 1 - clamp(min(d, 3 - d));
      } else if (wire) {
        const col = floor(k / height);
        p.x = col / max(1, columns - 1);
        p.y = (k % height) / max(1, height - 1);
        if (layout !== (outline ? 4 : 2) && col % 2) { p.y = 1 - p.y; }
      } else {
        p.x = w > 1e-7 ? (side ? p.z - near : p.x - left) / w : 0.5;
        p.y = h > 1e-7 ? (top - p.y) / h : 0.5;
      }
      if (p.y > 0.92 && p.x > 0.15 && p.x < 0.85) { sill = true; }
    }
    const aspect = wire ? (frameWire ? 1 : columns / height) :
      c.projectedAspect || (h > 1e-7 && w > 1e-7 ? w * (side ? depth : 1) / (h * tall) : 1);
    let pitch = outline && !frameWire && !straight && surfacePitch(active, path);
    if (path && !pitch) {
      // A bare string or a physical window has no interior rows to measure.
      const step = min(1, straight ? 1 / max(1, active.length - 1) :
        layout === 2 ? 3 / max(1, active.length - 1) : 4 / max(1, active.length));
      pitch = [step, step];
    }
    const visible = wiredSelection ? active.filter(p => wiredSelection[p.index]) : active;
    return { dots, active: visible, pitch, fit, path, sill: sill || !!pitch, aspect: max(0.02, min(50, aspect)) };
  }
  function prepare(c, layer) {
    const outline = layer.ty.group === outlines;
    const { dots, active, sill, pitch, fit, path } = grid(c, layer);
    const transform = fit && Object.keys(fields).some(key => key in fit) && matrix(fit);
    const stroke = path ? pathStroke(path, pitch, layer.p.mirror ? matrix(fit || {}, true) : transform, fit?.border || 1) :
      pitch && borderStroke(pitch, transform, fit);
    const edgeValue = n => abs(n) < 1e-7 ? 0 : abs(n - 1) < 1e-7 ? 1 : n;
    for (const p of active) {
      const x = p.x, y = p.y;
      if (transform) {
        const [u, v] = transform.sample(p.x, p.y);
        if ((fit.clip ?? !outline) && (u < -1e-7 || v < -1e-7 || u > 1 + 1e-7 || v > 1 + 1e-7)) {
          p.outside = true;
          continue;
        }
        p.x = edgeValue(u); p.y = edgeValue(v);
      }
      if (stroke) {
        stroke(p, x, y);
        if (p.outside) { continue; }
      }
      if (layer.p.mirror) { p.x = 1 - p.x; }
      const dx = p.x - 0.5, dy = p.y - 0.5;
      p.r = hypot(dx, dy);
      p.angle = atan2(dy, dx) / tau;
      p.seed = hash(round(p.x * 1000) * 1031 + round(p.y * 1000));
      if (!outline) { continue; }
      if (path) { continue; }
      // Project out to the nearest side, including slightly uneven hand-mapped edges.
      const scale = 2 * max(abs(dx), abs(dy), 1e-8);
      // Normalising a resized frame back to its edge would cancel the user's scale.
      const u = transform ? clamp(p.x) : 0.5 + dx / scale;
      const v = transform ? clamp(p.y) : 0.5 + dy / scale;
      const edge = abs(dx) > abs(dy) ? (dx < 0 ? 1 - v : 2 + v) : (dy < 0 ? 1 + u : 4 - u);
      p.s = sill ? frac(edge / 4) : (edge > 3.5 ? 0 : min(edge / 3, 1));
      p.corner = dist(edge);
    }
    return {dots};
  }

  // Each design has an independent drawing function. Compute time only once per frame.
  function register(group, key, name, about, palette, draw, christmas) {
    const outline = group === outlines;
    const line = outline && key === 'line';
    const colors = palette.split(' ').map((hex, i) => ({
      key: 'abc'[i], label: ['Primary', 'Secondary', 'Accent'][i], def: '#' + hex
    }));
    Compose.add({
      id: (outline ? 'outline-' : 'curtain-') + key, name, about, group, colors,
      previewShape: outline ? 'window' : 'wall', christmas,
      params: [
        ...(line ? [{kind:'select', key:'motion', label:'Style', def:0, options:['Solid', 'Chase', 'Stripes', 'Gradient']}] : []),
        {kind:'slider', key:'loops', label:'Cycles per loop', min:1, max:8, step:1, def:1},
        {kind:'slider', key:'offset', label:'Phase (%)', min:0, max:100, step:1, def:0},
        {kind:'toggle', key:'reverse', label:'Reverse motion', def:false},
        {kind:'toggle', key:'mirror', label:'Mirror horizontally', def:false},
        {kind:'toggle', key:'overlay', label:'Transparent shadows', def:false},
        {kind:'select', key:'layout', label:'Layout', def:0, options: outline ?
          ['Mapped LEDs', 'Window in wire order', 'Doorway in wire order', 'Zigzag columns', 'Straight columns'] :
          ['Mapped LEDs', 'Zigzag columns', 'Straight columns']},
        {kind:'slider', key:'rows', label:'LEDs per column', min:1, max:256, step:1, def:20, studioOnly: outline}
      ],
      prep: prepare,
      frame(c, x, t) {
        const time = (t - x.s0) / (x.s1 - x.s0);
        x.st.phase = frac((x.p.reverse ? -1 : 1) * x.p.loops * time + x.p.offset / 100);
      },
      led(c, x, t, i, o) {
        const dot = x.st.dots[i];
        if (dot.outside) { o[3] = 0; return; }
        draw(o, dot, x.st.phase, x.c.a, x.c.b, x.c.c, x.p);
        o[3] = x.p.overlay ? clamp(max(o[0], o[1], o[2]) * 2.5) : 1;
      }
    });
  }
  const outline = (...args) => register(outlines, ...args);
  const curtain = (...args) => register(curtains, ...args);
  const festive = (add, ...args) => add(...args, true);

  outline('line', 'Shapeable line', 'Drag points to draw a line, arch or closed shape.', '47ffdc 0060ff ff4099',
    (o, p, t, a, b, c, params) => {
      const q = p.s - t;
      if (params.motion === 1) { mix(o, b, a, trail(-q, 0.32), 0.2 + 0.8 * trail(-q, 0.42)); }
      else if (params.motion === 2) {
        const stripe = floor(3 * frac(4 * p.s - t));
        light(o, stripe === 0 ? a : stripe === 1 ? b : c);
      }
      else if (params.motion === 3) { ribbon(o, a, b, c, q); }
      else { light(o, a); }
    });

  // Christmas outlines
  festive(outline, 'peppermint', 'Peppermint Twist', 'Red and ivory stripes with a narrow mint thread.', 'e30922 fff5de 15bc70',
    (o, p, t, a, b, c) => {
      const q = frac(9 * p.s - 3 * t);
      light(o, q < 0.38 ? a : q > 0.64 && q < 0.74 ? c : b, 0.65 + 0.35 * wave(q));
    });
  festive(outline, 'holly', 'Holly & Berries', 'Clusters of bright berries nestle in pulsing evergreen leaves.', '00964d ff112d ffd779',
    (o, p, t, a, b, c) => {
      const q = p.s * 8, berry = dist(q) < 0.14;
      mix(o, berry ? b : a, c, berry ? pulse(q - 0.04, 0.05) : 0, 0.25 + 0.75 * wave(q * 3 - t) + 0.4 * berry);
    });
  festive(outline, 'icicles', 'Dripping Icicles', 'Frost gathers overhead and drops race down the sides.', '1651e6 5fdfff ffffff',
    (o, p, t, a, b, c) => {
      const drop = trail(3 * t - p.y + (p.x > 0.5 ? 0.43 : 0), 0.34);
      const ice = p.y < 0.05 ? wave(p.x * 11 + t) : drop;
      mix(o, p.y < 0.05 ? b : a, c, ice, 0.16 + 0.84 * ice);
    });
  festive(outline, 'sleigh', 'Sleigh Team', 'A red lead light pulls pairs of gold bells and a glowing sleigh.', 'ff182c ffc543 fff7d6',
    (o, p, t, a, b, c) => {
      const q = frac(t - p.s);
      const bell = q < 0.28 && q > 0.025 ? pulse(q * 30, 0.32) : 0;
      const sled = peak(q - 0.33, 0.052);
      mix(o, a, q > 0.3 ? c : b, bell + sled * 0.45, max(pulse(q, 0.025), bell, sled, 0.04));
    });
  festive(outline, 'advent', 'Advent Candles', 'Four pools of candlelight kindle at the corners in turn.', 'ff3811 ffa719 fff1bd',
    (o, p, t, a, b, c) => {
      const on = wave(t - p.s + p.corner * 0.15);
      const v = peak(p.corner, 0.24 + 0.14 * on) * (0.65 + 0.35 * wave(t * 13 + p.s * 5));
      ribbon(o, a, b, c, 0.66 * v, 0.05 + v * (0.4 + on));
    });
  festive(outline, 'garland', 'Tinsel Garland', 'A gold glint runs through alternating red and green bows.', 'dd0728 00b666 ffce42',
    (o, p, t, a, b, c) => {
      const glint = pulse(2 * p.s + 2 * t, 0.09);
      mix(o, frac(p.s * 6) < 0.5 ? a : b, c, glint, 0.28 + 0.65 * wave(12 * p.s) + glint);
    });
  festive(outline, 'north-star', 'North Star Frame', 'A bright star at the crown sends rays down both sides.', '2338ba 71aaff ffe693',
    (o, p, t, a, b, c) => {
      const d = abs(p.x - 0.5) + p.y;
      const ray = trail(t * 2 - d * 0.8, 0.3);
      mix(o, ray > 0.1 ? b : a, c, peak(d, 0.17), 0.16 + ray + peak(d, 0.25) * wave(t * 4));
    });
  festive(outline, 'wreath', 'Wreath Lights', 'Gently rocking boughs with a red ribbon at the top.', '009651 e4072b ffea9a',
    (o, p, t, a, b, c) => {
      const bow = p.y < 0.12 && abs(p.x - 0.5) < 0.2;
      const leaf = wave(15 * p.s + 0.32 * sin(tau * t));
      mix(o, bow ? b : a, c, pow(leaf, 7), 0.28 + 0.72 * leaf + 0.35 * bow);
    });
  festive(outline, 'workshop', 'Elf Workshop', 'Toy lights march around the frame in short, bouncy steps.', 'ed132a 00cd74 ffe153',
    (o, p, t, a, b, c) => {
      const step = t * 12, q = p.s * 12 - floor(step) - pow(frac(step), 4);
      const index = floor(frac(q / 3) * 3);
      light(o, index === 0 ? a : index === 1 ? b : c, 0.08 + 0.92 * peak(dist(q), 0.39));
    });
  festive(outline, 'snowdrift', 'Snow on the Sill', 'Falling flakes collect in a snowbank that slowly melts.', '102480 69baf9 f2ffff',
    (o, p, t, a, b, c) => {
      const bank = clamp(28 * (p.y - 1.03 + 0.38 * wave(t) + 0.05 * wave(4 * p.x)));
      const flake = pow(wave(p.seed + 3 * t), 22) * pulse(p.y * 4 - t * 5, 0.34);
      mix(o, a, bank ? c : b, max(bank, flake), 0.17 + bank + flake);
    });
  festive(outline, 'sugarplum', 'Sugarplum Ballet', 'Ornaments swing in opposite directions and flash at each meeting.', 'ce25b6 8050ff ffce94',
    (o, p, t, a, b, c) => {
      const swing = 0.42 * sin(t * tau), q = 5 * p.s;
      const l = pulse(q + swing, 0.22), r = pulse(q - swing, 0.22);
      mix(o, l > r ? a : b, c, min(l, r) * 2, 0.09 + l + r);
    });
  festive(outline, 'midnight', 'Christmas Midnight', 'A moving clock hand lights twelve gold markers against midnight blue.', '101e8e ffbf38 ffffff',
    (o, p, t, a, b, c) => {
      const hand = trail(t - p.s, 0.16), mark = pulse(12 * p.s, 0.15);
      mix(o, mark ? b : a, c, hand, 0.26 + 0.65 * mark + hand);
    });

  // Architectural and abstract outlines
  outline('marquee', 'Theater Marquee', 'Three banks of bulbs chase each other around the opening.', 'ffae19 ff4000 fff4ce',
    (o, p, t, a, b, c) => {
      const n = floor(36 * p.s), bank = n % 3;
      light(o, bank === 0 ? a : bank === 1 ? b : c, 0.08 + 0.92 * pow(wave(4 * t - bank / 3), 2));
    });
  outline('neon', 'Neon Sign', 'A colored tube draws itself, flickers and switches off in sections.', 'ff0c86 3724ff 9dfbff',
    (o, p, t, a, b, c) => {
      const fill = clamp(t * 2.5) - clamp((t - 0.7) / 0.3);
      mix(o, p.y > 0.5 ? b : a, c, peak(fill - p.s, 0.05), clamp((fill - p.s) * 100) * (0.75 + 0.25 * wave(t * 17)));
    });
  outline('parallel', 'Parallel Elevators', 'Two light bars slide up and down opposite jambs.', '0fe1fd ff2878 ffffff',
    (o, p, t, a, b, c) => {
      const d = abs(p.y - wave(t + (p.x < 0.5 ? 0 : 0.5)));
      mix(o, p.x < 0.5 ? a : b, c, peak(d, 0.04), 0.045 + peak(d, 0.25));
    });
  outline('radar', 'Edge Radar', 'A rotating beam traces a long afterglow around each corner.', '063640 0af768 b2ffc5',
    (o, p, t, a, b, c) => {
      const v = trail(t - p.angle, 0.56);
      ribbon(o, a, b, c, v * v * 0.66, 0.32 + v);
    });
  outline('pulse', 'Pulse Circuit', 'A double heartbeat travels through a quiet blue circuit.', '122aba ff204b ffffff',
    (o, p, t, a, b, c) => {
      const q = p.s - t, v = pulse(q, 0.035) + 0.64 * pulse(q + 0.08, 0.026);
      mix(o, v ? b : a, c, v * v, 0.14 + v);
    });
  outline('portals', 'Portal Corners', 'Each corner opens into an expanding band of violet light.', '771eff 27afff ff84ed',
    (o, p, t, a, b, c) => {
      const q = 2 * p.corner - 2 * t;
      ribbon(o, a, b, c, q, 0.13 + 0.87 * wave(q));
    });
  outline('zipper', 'Light Zipper', 'Two rows of teeth close together from the floor to the header.', 'fde821 3275ff ffffff',
    (o, p, t, a, b, c) => {
      const level = wave(t) - p.y, tooth = frac(p.y * 13 + (p.x < 0.5 ? 0 : 0.5));
      mix(o, level > 0 ? a : b, c, peak(level, 0.12), level < 0 ? 0.8 : tooth < 0.6 ? 0.55 : 0.08);
    });
  outline('tides', 'High Tide', 'A rolling surf line washes up the sides and drains away.', '032db2 00bfc5 c7ffff',
    (o, p, t, a, b, c) => {
      const d = p.y - 0.08 - 0.78 * wave(t) + 0.08 * sin(tau * (2 * p.x - t * 4));
      mix(o, d > 0 ? b : a, c, peak(d, 0.09), d > 0 ? 0.55 + 0.45 * wave(4 * d - 2 * t) : 0.08 + peak(d, 0.12));
    });
  outline('relay', 'Corner Relay', 'A baton accelerates along each edge and pauses at the next corner.', 'ff5100 ffca25 fff9cb',
    (o, p, t, a, b, c) => {
      const u = frac(4 * t), q = (floor(4 * t) + u * u * (3 - 2 * u)) / 4;
      const h = trail(q - p.s, 0.13);
      mix(o, p.corner < 0.09 ? a : b, c, h * h, 0.03 + h + 0.46 * peak(p.corner, 0.13));
    });
  outline('braid', 'Electric Braid', 'Two fine strands weave past each other at different speeds.', '008dff ff00aa ffffff',
    (o, p, t, a, b, c) => {
      const x = pulse(7 * p.s - t * 2, 0.24), y = pulse(5 * p.s + t, 0.18);
      mix(o, x > y ? a : b, c, min(x, y), 0.08 + x + y);
    });
  outline('prism', 'Prism Bevel', 'Facets shift color as a bright reflection crosses the glass.', 'ff306a 13eaba 4f23ff',
    (o, p, t, a, b, c) => {
      const q = p.x * 0.65 + p.y * 0.35;
      ribbon(o, a, b, c, floor(q * 10) / 10 + t, 0.32 + 0.68 * pulse(q - t, 0.21));
    });
  outline('embers', 'Ember Trail', 'Sparks shed from a fading coal racing around the frame.', 'ff2600 ff9a00 fff58c',
    (o, p, t, a, b, c) => {
      const v = trail(t - p.s, 0.7), spark = pow(wave(t * 7 + p.seed), 6);
      mix(o, v < 0.7 ? a : b, c, spark, 0.05 + v * (spark + v * v));
    });
  outline('curtain-call', 'Curtain Call', 'Two pools of light part down the middle and meet at the edges.', 'd42162 5e1883 ffe59d',
    (o, p, t, a, b, c) => {
      const d = abs(2 * p.x - 1) - wave(t + p.y * 0.14);
      mix(o, d < 0 ? b : a, c, peak(d, 0.14), d < 0 ? 0.15 + peak(d, 0.2) : 0.8);
    });
  outline('scan', 'Security Scan', 'A narrow diagonal scanner reverses at opposite corners.', '003447 00f9af 98ffff',
    (o, p, t, a, b, c) => {
      const d = p.x * 0.56 + p.y * 0.44 - wave(t);
      mix(o, d > 0 ? a : b, c, peak(d, 0.026), 0.16 + peak(d, 0.19));
    });
  outline('lanterns', 'Paper Lanterns', 'Soft lanterns breathe out of step along the frame.', 'ff6428 ff3179 ffce42',
    (o, p, t, a, b, c) => {
      const n = p.s * 10, glow = wave(t * 2 + hash(round(n)));
      mix(o, round(n) % 2 ? a : b, c, glow, peak(dist(n), 0.22 + 0.29 * glow));
    });
  outline('morse', 'Signal Train', 'A train of dots and dashes winds around the border.', '00b4ff ff44ac ffffbd',
    (o, p, t, a, b, c) => {
      const q = frac(2 * p.s - 2 * t);
      const dash = q > 0.32 && q < 0.75;
      light(o, q > 0.8 ? c : dash ? a : b, dash ? 0.9 : pulse(10 * q, 0.24));
    });
  outline('eclipse', 'Rim Eclipse', 'A dark arc passes between two bright edges on a copper rim.', 'ff4008 ffbe44 fff4ea',
    (o, p, t, a, b, c) => {
      const d = dist(p.angle - t) - 0.2 - 0.1 * sin(t * tau);
      mix(o, p.y < 0.5 ? a : b, c, peak(d, 0.065), clamp(0.65 + 10 * d));
    });
  outline('strings', 'Vibrating Strings', 'Standing waves on each side of the frame shift between harmonics.', '2b50ff 14dfda e35bfa',
    (o, p, t, a, b, c) => {
      const q = abs(sin(tau * 4 * p.s) * cos(tau * t) + sin(tau * 10 * p.s) * sin(tau * t));
      ribbon(o, a, b, c, t + p.s, 0.05 + q * 0.83);
    });

  // Small original pixel illustrations stay legible on a 16 by 16 curtain.
  // A period leaves room for the moving backdrop. A star twinkles between two colors.
  function picture(rows) {
    const w = rows[0].length;
    if (!rows.every(row => row.length === w)) { throw new Error('Uneven curtain illustration'); }
    return (o, p, t, a, b, c, x, y) => {
      const pixel = rows[floor(y * rows.length)]?.[floor(x * w)];
      if (pixel === 'a') { light(o, a, 0.68 + 0.32 * wave(x - y + t)); }
      else if (pixel === 'b') { light(o, b, 0.8 + 0.2 * wave(y + t * 2)); }
      else if (pixel === 'c') { light(o, c); }
      else if (pixel === '*') { mix(o, b, c, wave(t * 3 + y), 0.35 + 0.65 * wave(t * 4 - x)); }
      else { return false; }
      return true;
    };
  }

  const fir = picture([
    '.......c.......',
    '......c*c......',
    '.......c.......',
    '......aaa......',
    '.....aa*aa.....',
    '....abaaaaa....',
    '.....aaa*a.....',
    '....aaabaaa....',
    '...a*aaabaa*...',
    '....baaaaaa....',
    '...aaba*aaaa...',
    '..aaaaabaa*aa..',
    '.a*aa*aaaabaaa.',
    '......bbb......',
    '.....bbbbb.....'
  ]);
  festive(curtain, 'tree', 'Christmas Tree', 'A lit fir with a shimmering star and garlands of ornaments.', '00c45e ff1630 ffd65b',
    (o, p, t, a, b, c) => {
      if (!fir(o, p, t, a, b, c, p.x * 0.98 + 0.01, p.y * 0.98 + 0.01)) {
        light(o, c, pow(wave(p.seed + t), 22) * 0.38);
      }
    });
  const snowman = picture([
    '.....bbbbb.....',
    '.....bbbbb.....',
    '....bbbbbbb....',
    '.....aaaaa.....',
    '....aa.a.aa....',
    '....aaacccc....',
    '.....aaaaa.....',
    '....bbbbbbb....',
    '...aaabbaaab...',
    '..aaaaa.aaaab..',
    '..aaaaaaaaaab..',
    '..aaaaa.aaaaa..',
    '...aaaaaaaaa...',
    '....aaaaaaa....'
  ]);
  festive(curtain, 'snowman', 'Frosty Scarf', 'A snowman bobs in the snow with a bright red scarf.', 'cceeff f51b40 ff901a',
    (o, p, t, a, b, c) => {
      const y = p.y - 0.055 * wave(t * 2);
      if (!snowman(o, p, t, a, b, c, p.x, y)) {
        light(o, a, 0.08 + 0.5 * pulse(p.y - t + hash(round(p.x * 16)), 0.046));
      }
    });
  const deer = picture([
    '.a..a.....a..a.',
    '.a..a.....a..a.',
    '.aaaa.....aaaa.',
    '...a.......a...',
    'aa..a.....a..aa',
    '.aaaaaaaaaaaaa.',
    '..aaaaaaaaaaa..',
    '...acaaaaaca...',
    '...a.aaaaa.a...',
    '...aaaaaaaaa...',
    '....aacccaa....',
    '....acbbbac....',
    '.....cbbbc.....',
    '......ccc......'
  ]);
  festive(curtain, 'reindeer', 'Red Nose Reindeer', 'A little reindeer peeks up with a glowing nose and gold antlers.', 'd9792c ff0218 fff4cc',
    (o, p, t, a, b, c) => {
      const y = p.y - 0.05 - 0.52 * pow(wave(t), 4);
      if (!deer(o, p, t, a, b, c, p.x, y)) { light(o, c, 0.035); }
      else if (y > 0.75 && abs(p.x - 0.5) < 0.1) { light(o, b, 0.33 + 0.67 * wave(t * 5)); }
    });
  const hat = picture([
    '.....aaaa......',
    '....aaaaaaa....',
    '...aaaaaaaaa...',
    '...aaaaaaa.aa..',
    '..aaaaaaaa..aa.',
    '..aaaaaaaa..bb.',
    '.aaaaaaaaa.b*bb',
    '.aaaaaaaaaa.bb.',
    'bbbbbbbbbbbb...',
    'b*bbbbbb*bbb...',
    '.bbbbbbbbbb....'
  ]);
  festive(curtain, 'hat', 'Santa Hat', 'A velvet hat sways while its white trim sparkles.', 'ff0827 fff5e1 32da90',
    (o, p, t, a, b, c) => {
      const x = p.x - 0.1 * sin(tau * t) * (1 - p.y);
      if (!hat(o, p, t, a, b, c, x, (p.y - 0.11) * 1.28)) {
        light(o, c, 0.04 + 0.3 * pulse(p.r - t, 0.06));
      }
    });
  const cookie = picture([
    '.....aaaaa.....',
    '....aaaaaaa....',
    '....acaaaca....',
    '....aabbbaa....',
    '.....aaaaa.....',
    '.aaaaaaaaaaaaa.',
    'acaaaaabaaaaaca',
    '.aaaaaacaaaaaa.',
    '....aaabaaa....',
    '....ccccccc....',
    '...aaaaaaaaa...',
    '...aaaa.aaaa...',
    '..acaa...aaca..',
    '..aaa.....aaa..'
  ]);
  festive(curtain, 'gingerbread', 'Gingerbread Dance', 'An iced gingerbread cookie takes little skipping steps.', 'd76b1b ff1234 fff2cb',
    (o, p, t, a, b, c) => {
      const x = p.x + 0.085 * sin(tau * t), y = p.y + 0.06 * wave(t * 2);
      if (!cookie(o, p, t, a, b, c, x * 1.18 - 0.09, y * 1.12 - 0.12)) {
        light(o, b, 0.05 + 0.16 * wave(6 * x + 4 * y));
      }
    });
  festive(curtain, 'parcel', 'Christmas Parcel', 'A ribboned gift opens to release a fountain of golden sparks.', 'ff1239 08b459 ffd03a',
    (o, p, t, a, b, c) => {
      const d = abs(p.x - 0.5), open = pow(wave(t), 2), lid = p.y + 0.24 * open;
      if (d < 0.39 && lid > 0.34 && lid < 0.48) { light(o, d < 0.08 ? c : b); }
      else if (abs(hypot(d - 0.11, lid - 0.27) - 0.094) < 0.038) { light(o, c); }
      else if (d < 0.345 && p.y >= 0.48 && p.y < 0.94) { light(o, d < 0.08 ? c : a, 1 - 0.4 * d); }
      else { light(o, c, open * pow(wave(2 * t + p.seed), 7)); }
    });
  festive(curtain, 'bell', 'Christmas Bell', 'A golden bell swings with a bright moving clapper.', 'ffa50b fff0b4 e80727',
    (o, p, t, a, b, c) => {
      const swing = sin(tau * t), x = abs(p.x - 0.5 - 0.21 * swing * p.y);
      if (hypot(x, p.y - 0.18) < 0.105) { light(o, c); }
      else if (p.y > 0.2 && p.y < 0.74 && x < 0.1 + 0.35 * p.y ** 2) {
        mix(o, a, b, peak(x - 0.08, 0.06) + (p.y > 0.65 ? 0.5 : 0));
      } else if (hypot(p.x - 0.5 - 0.26 * swing, p.y - 0.79) < 0.085) { light(o, b); }
      else { light(o, c, 0.12 * wave(p.angle * 8 + t)); }
    });
  const sock = picture([
    '....bbbbbbb..',
    '....bb*bbbb..',
    '....bbbbbbb..',
    '.....aaaaa...',
    '.....aacaa...',
    '.....accca...',
    '.....aacaa...',
    '.....aaaaa...',
    '....aaaaab...',
    '...aaaaabb...',
    '..bbaaaaab...',
    '.bbbaaaaa....',
    '..bbbaaa.....'
  ]);
  festive(curtain, 'stocking', 'Stocking Surprise', 'A stocking with a blinking star catches falling sweets.', 'ed0e32 fff4cd 00c95d',
    (o, p, t, a, b, c) => {
      if (sock(o, p, t, a, b, c, p.x + 0.06 * p.y * sin(tau * t), (p.y - 0.19) * 1.29)) { return; }
      const fall = frac(2 * t);
      light(o, c, peak(hypot(p.x - 0.56, p.y - 0.24 * fall), 0.11) + 0.06);
    });
  festive(curtain, 'blizzard', 'Christmas Snowfall', 'Snowflakes drift at two speeds over a sparkling bank of snow.', '03165e 55bbff efffff',
    (o, p, t, a, b, c) => {
      const col = round(17 * p.x), drift = 0.35 * sin(tau * (p.y + t));
      const snow = pulse(p.y - t + hash(col), 0.064) * pulse(17 * p.x + drift, 0.5);
      const fine = pulse(p.y * 2 - 3 * t + hash(col + 17), 0.07);
      const bank = clamp((p.y - 0.89 - 0.05 * sin(tau * (p.x + t))) * 22);
      mix(o, a, fine > snow && !bank ? b : c, max(bank, snow * 1.8, fine));
    });
  festive(curtain, 'bethlehem', 'Star of Bethlehem', 'Eight long rays breathe around a warm Christmas star.', '0b1075 ffae23 ffffe2',
    (o, p, t, a, b, c) => {
      const x = abs(p.x - 0.5), y = abs(p.y - 0.5), size = 0.9 + 0.1 * wave(t * 2);
      const axes = max(peak(x, 0.07) * peak(y, 0.56 * size), peak(y, 0.07) * peak(x, 0.46 * size));
      const diagonal = peak(x - y, 0.083) * peak(p.r, 0.45 * size);
      const glow = clamp(2.5 * max(axes, diagonal, peak(p.r, 0.24 * size)));
      mix(o, a, p.r < 0.125 ? c : b, glow + 0.15 * pulse(p.r * 2 - 2 * t, 0.21));
    });
  festive(curtain, 'cane', 'Candy Cane Lane', 'Striped candy canes parade across a green background.', 'ff0b30 fff5e1 007845',
    (o, p, t, a, b, c) => {
      const x = frac(p.x * 2 - t) - 0.5, y = p.y - 0.32;
      const d = y < 0 ? abs(hypot(x, y * 1.5) - 0.27) : min(abs(x + 0.27), y < 0.14 ? abs(x - 0.27) : 1);
      if (d < 0.105 && y < 0.6) { light(o, frac(5 * y + 2 * x + 2 * t) < 0.5 ? a : b); }
      else { light(o, c, 0.19 + 0.25 * wave(2 * p.y + t)); }
    });
  festive(curtain, 'village', 'Christmas Village', 'Light fills tiny windows under snowy roofs and a twinkling sky.', '14237c ffc44a ecffff',
    (o, p, t, a, b, c) => {
      const n = floor(3 * p.x + 0.03), x = dist(3 * p.x - 0.48);
      const roof = p.y - 0.38 - 0.42 * x - 0.09 * sin(n * 4);
      if (p.y > 0.91 || abs(roof) < 0.05) { light(o, c); }
      else if (roof > 0 && x < 0.42) {
        const lit = abs(x - 0.21) < 0.096 && abs(p.y - 0.75) < 0.08;
        light(o, lit ? b : a, lit ? 0.22 + 0.78 * wave(n * 0.38 + t) : 0.37);
      } else { mix(o, a, c, pow(wave(p.seed + 2 * t), 26)); }
    });

  // Curtain fields use the entire grid, including the spaces inside the outline.
  curtain('aurora', 'Polar Veil', 'Silky folds of green and violet light drift across the night.', '060a41 00fb98 9b48ff',
    (o, p, t, a, b, c) => {
      const q = p.x + 0.15 * p.y - t;
      const y = 0.5 + 0.16 * sin(tau * q) + 0.11 * sin(tau * (3 * q + 2 * t));
      const v = peak(p.y - y, 0.4) * (0.45 + 0.55 * wave(q * 9));
      mix(o, a, p.y > y ? c : b, v);
    });
  curtain('scope', 'Pulse Monitor', 'A rolling heartbeat leaves a fine phosphor trace across the grid.', '021e2a 00ff97 d1fff0',
    (o, p, t, a, b, c) => {
      const x = frac(p.x * 2 + t * 2);
      const y = 0.54 - 0.37 * peak(x - 0.45, 0.11) + 0.21 * peak(x - 0.57, 0.1) - 0.09 * peak(x - 0.82, 0.1);
      const v = peak(p.y - y, 0.088);
      mix(o, a, dist(t - p.x) < 0.07 ? c : b, v * (0.44 + 0.56 * trail(t - p.x, 0.72)));
    });
  curtain('falls', 'Waterfall Mist', 'Vertical ribbons break into spray over a pool of blue light.', '0043d1 16dafa ebffff',
    (o, p, t, a, b, c) => {
      const q = 4 * p.y - 5 * t + hash(floor(11 * p.x));
      const foam = clamp(9 * (p.y - 0.81) + 0.55 * sin(40 * p.x + tau * t));
      mix(o, wave(q) > 0.45 ? b : a, c, foam, 0.25 + 0.69 * wave(q) + foam * 0.29);
    });
  curtain('wax', 'Liquid Wax', 'Warm bubbles rise, stretch, and merge into one another.', '430b58 ff1750 ff9e24',
    (o, p, t, a, b, c) => {
      let f = 0;
      for (let k = 0; k < 4; k++) {
        const x = 0.5 + 0.36 * sin(tau * (t + 0.27 * k));
        const y = 1.3 - 1.6 * frac(t + k * 0.25);
        f += 0.024 / (0.004 + (p.x - x) ** 2 + (p.y - y) ** 2);
      }
      mix(o, a, f > 1.5 ? c : b, (f - 0.43) * 1.4);
    });
  curtain('burst', 'Chrysanthemum Sky', 'Two showers of sparks bloom and fall in gentle arcs.', 'ff4318 ffbd1e 45cbff',
    (o, p, t, a, b, c) => {
      const side = t < 0.5, age = frac(2 * t);
      const dx = p.x - (side ? 0.35 : 0.65), dy = p.y - 0.32 - 0.44 * age * age;
      const r = hypot(dx, dy), spokes = wave(atan2(dy, dx) * 12 / tau);
      const spark = peak(r - 0.47 * Math.sqrt(age), 0.092) * (1 - age);
      mix(o, side ? a : c, b, spokes, spark * (0.45 + spokes * 1.6));
    });
  curtain('dunes', 'Desert Dunes', 'Warm, overlapping layers of sand slide at different speeds.', '421672 ff5043 ffbc4a',
    (o, p, t, a, b, c) => {
      const ridge = p.y + 0.12 * sin(tau * (p.x + t)) + 0.065 * sin(tau * (2 * p.x - 3 * t));
      const q = floor(ridge * 6);
      ribbon(o, a, b, c, q / 8 - 0.03, 0.56 + 0.44 * frac(ridge * 6));
    });
  curtain('data', 'Data Streams', 'Short luminous packets cascade at independent speeds.', '06152b 00e486 b6ffda',
    (o, p, t, a, b, c) => {
      const col = floor(p.x * 18.99), speed = 1 + floor(3 * hash(col));
      const v = trail(speed * t + hash(col + 7) - p.y, 0.43);
      mix(o, a, v > 0.88 ? c : b, v * v * (0.68 + 0.32 * wave(p.seed + 5 * t)));
    });
  curtain('sunset', 'Synthwave Sunset', 'A striped sun sinks into a rippling reflection.', '2c0978 ff2062 ffc151',
    (o, p, t, a, b, c) => {
      const y = 0.4 + 0.17 * cos(tau * t), h = abs(p.y - 0.65);
      const water = p.y > 0.65;
      const dx = p.x - 0.5 + (water ? 0.09 * sin(tau * (9 * h - 3 * t)) : 0);
      if (hypot(dx, 0.65 - h - y) < 0.29 && frac(h * 9 - t) > 0.22) {
        mix(o, b, c, h * 2, water ? 0.56 : 1);
      } else { mix(o, a, b, 0.46 * peak(h, 0.32)); }
    });
  curtain('tiles', 'Flipping Tiles', 'A diagonal wave flips a checkerboard of colored tiles.', '0ee7d7 521ed8 ff5db4',
    (o, p, t, a, b, c) => {
      const u = p.x * 5.99, v = p.y * 5.99, i = floor(u), j = floor(v);
      const turn = cos(tau * (t - (i + j) / 12));
      const front = (turn > 0) === ((i + j) % 2 === 0);
      const edge = abs(turn) - 2 * dist(u - 0.5);
      light(o, edge < 0 ? c : front ? a : b, edge < 0 ? 0.13 : 0.55 + 0.45 * abs(turn));
    });
  curtain('interference', 'Crossing Waves', 'Two ripples overlap and form moving islands of light.', '061554 00baff f5dfff',
    (o, p, t, a, b, c) => {
      const u = wave(4 * hypot(p.x - 0.17, p.y - 0.33) - 2 * t);
      const v = wave(5 * hypot(p.x - 0.85, p.y - 0.69) - 3 * t);
      mix(o, a, u * v > 0.54 ? c : b, (u + v) * 0.5);
    });
  curtain('pinwheel', 'Paper Pinwheel', 'Curved blades spin around a gold center cap.', 'e70c42 26c6e8 ffd444',
    (o, p, t, a, b, c) => {
      const blade = frac(p.angle * 6 + 1.25 * p.r - 3 * t);
      if (p.r < 0.085) { light(o, c); }
      else { light(o, blade > 0.5 ? a : b, 0.33 + 0.67 * frac(2 * blade)); }
    });
  curtain('rain', 'Rain on Glass', 'Droplets stretch into long diagonal reflections on dark glass.', '182457 2b93ff ffa7da',
    (o, p, t, a, b, c) => {
      const col = round((p.x + p.y * 0.38) * 14);
      const v = trail(3 * t - 1.45 * p.y + hash(col), 0.31) * pulse((p.x + p.y * 0.38) * 14, 0.47);
      mix(o, a, col % 4 ? b : c, v);
    });
  curtain('diamonds', 'Diamond Tunnel', 'Nested diamonds travel out of a moving vanishing point.', '6013ea fc358c fff3a3',
    (o, p, t, a, b, c) => {
      const r = abs(p.x - 0.5 - 0.14 * cos(tau * t)) + abs(p.y - 0.5 - 0.14 * sin(tau * t));
      ribbon(o, a, b, c, 2 * r - t, 0.12 + 0.88 * pulse(4 * r - 2 * t, 0.34));
    });
  curtain('floor', 'Disco Floor', 'Color blocks light up in a changing dance sequence.', 'ff208c 18e6cd ffc421',
    (o, p, t, a, b, c) => {
      const id = floor(p.x * 4.99) + 5 * floor(p.y * 4.99);
      const q = 3 * t + hash(id);
      ribbon(o, a, b, c, hash(id + 107) + floor(q) / 3, 0.1 + 0.9 * wave(q - 0.5));
    });
  curtain('laser', 'Laser Fan', 'Three colored beams sweep out from a point on the floor.', '28fada ff16ab 6e5aff',
    (o, p, t, a, b, c) => {
      const x = p.x - 0.5, h = 1 - p.y;
      const sweep = sin(tau * t);
      const l = peak(x - h * (0.25 * sweep - 0.41), 0.066);
      const m = peak(x + h * 0.18 * sweep, 0.066);
      const r = peak(x - h * (0.25 * sweep + 0.41), 0.066);
      light(o, l > m && l > r ? a : m > r ? b : c, 0.02 + max(l, m, r));
    });
  curtain('sonar', 'Sonar Rings', 'A rotating sector uncovers targets on a circular range display.', '003333 00ed8c ffde78',
    (o, p, t, a, b, c) => {
      const q = trail(t - p.angle, 0.44), ring = pulse(7 * p.r, 0.12);
      const target = p.seed > 0.96 && p.r < 0.48;
      mix(o, a, target ? c : b, target ? q : 0.38 * ring + 0.56 * q * q);
    });
  curtain('wings', 'Butterfly Wings', 'A pair of mirrored wings opens and closes around a slender body.', '4e1eb4 16e1fa ff8827',
    (o, p, t, a, b, c) => {
      const x = abs(p.x - 0.5) / (0.44 + 0.56 * wave(t * 2));
      const upper = hypot(x - 0.23, p.y - 0.31) / 0.235;
      const lower = hypot(x - 0.17, p.y - 0.7) / 0.18;
      const d = min(upper, lower);
      if (x < 0.055 && p.y > 0.25 && p.y < 0.8) { light(o, c); }
      else { ribbon(o, a, b, c, 1.2 * d - t, d < 1 ? 1 : 0.025); }
    });
  curtain('equalizer', 'Graphic Equalizer', 'Animated columns dance below floating peak markers.', '00ba89 ffd622 ff1556',
    (o, p, t, a, b, c) => {
      const col = floor(12.99 * p.x), phase = hash(col), speed = 1 + col % 3;
      const level = 0.15 + 0.65 * wave(speed * t + phase) * (0.6 + 0.4 * wave(t + 0.34 * col));
      const h = 1 - p.y;
      if (abs(h - level - 0.095) < 0.035) { light(o, c); }
      else { mix(o, a, b, h * 1.4, h <= level ? 1 : 0.025); }
    });
  return { fields, clean, read, matrix, grid, maxBorder, pathFor, pathSegments, maxPoints };
})();
