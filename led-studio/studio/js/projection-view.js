// The worker measures angles on the layer's map. The grid must follow the same
// lights through the scene's placement and the preview camera's projection.
export function planeTarget(layer, coords, room, selection, part, height, depth) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const points = [];
  const include = (i) => {
    if (selection && !selection[i]) { return; }
    const j = 3 * i, k = part ? 3 * (i - part.first) : j;
    const own = part ? part.own : coords;
    points.push(own[k], own[k + 1] * (part ? part.height : room ? 1 : layer.plane.height || 2.6), own[k + 2]);
    const p = room ? [room.view[j], room.view[j + 1], -room.view[j + 2]] :
      [coords[j], coords[j + 1] * height, -coords[j + 2] * depth];
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]);
    }
  };
  if (room) {
    for (const p of room.parts) {
      if ((layer.only?.length && !layer.only.includes(p.id)) || (layer.per && p !== part)) { continue; }
      for (let i = p.first; i < p.first + p.count; i++) { include(i); }
    }
  } else {
    for (let i = 0; i < coords.length / 3; i++) { include(i); }
  }
  if (!points.length) { return null; }
  const center = lo.map((v, a) => (v + hi[a]) / 2);
  const radius = Math.max(0.04, ...hi.map((v, a) => v - center[a]));
  function vector([x, y, z]) {
    if (!room) { return [x, y * height / (layer.plane.height || 2.6), -z * depth]; }
    if (!part) { return [x, y, z]; }
    // Individual maps face into the screen. The room uses world Z towards the camera.
    const m = part.turn;
    return [0, 3, 6].map(i => m[i] * x + m[i + 1] * y - m[i + 2] * z * part.depthScale);
  }
  function spans([x, y, z]) {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const d = points[i] * x + points[i + 1] * y + points[i + 2] * z;
      low = Math.min(low, d); high = Math.max(high, d);
      if (high - low > 1e-7) { return true; }
    }
    return false;
  }
  return { center, radius, vector, spans };
}

// Project through TreeViewer's current matrix, including its pan and zoom.
// Only recompute when the camera, target, preview size or layer angle changes.
export function planeGrid(canvas, viewer) {
  const ctx = canvas.getContext('2d');
  let last, previousTarget, previousPlane;
  return (target, plane) => {
    const m = viewer.mvp, view = viewer.canvas, w = view.clientWidth, h = view.clientHeight;
    if (!m || !w || !h) { return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const key = [w, h, dpr, ...m];
    if (target === previousTarget && plane === previousPlane && last && key.every((v, i) => v === last[i])) { return; }
    last = key; previousTarget = target; previousPlane = plane;
    if (canvas.width !== view.width || canvas.height !== view.height) {
      canvas.width = view.width; canvas.height = view.height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!target) { return; }
    const { center, radius, vector } = target;
    const axes = window.Projection.axes(plane);
    const a = vector(axes.across), b = vector(axes.depth), up = vector(axes.up);
    const distance = ([x, y, z]) => m[3] * x + m[7] * y + m[11] * z;
    const eye = distance(center) + m[15];
    if (eye <= 0.1) { return; }
    const project = (p) => {
      const [x, y, z] = p, iw = 0.5 / (distance(p) + m[15]);
      return [w * (0.5 + (m[0] * x + m[4] * y + m[8] * z + m[12]) * iw),
        h * (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * iw)];
    };
    // Keep the grid in front of the eye even when the user zooms through the yard.
    const unit = eye / (h * Math.hypot(m[1], m[5], m[9]));
    const size = Math.min(Math.max(radius * 0.76, unit * 85), unit * Math.min(w, h) * 0.51,
      eye * 0.8 / (Math.abs(distance(a)) + Math.abs(distance(b)) || 1));
    const grid = (u, v) => project(center.map((x, i) => x + size * (u * a[i] + v * b[i])));
    const line = (p, q, color, width) => {
      ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q);
      ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
    };
    ctx.beginPath(); ctx.moveTo(...grid(-1, -1)); ctx.lineTo(...grid(1, -1));
    ctx.lineTo(...grid(1, 1)); ctx.lineTo(...grid(-1, 1)); ctx.closePath();
    ctx.fillStyle = 'rgba(30,211,203,.13)'; ctx.fill();
    ctx.strokeStyle = '#5cf5e3'; ctx.lineWidth = 1.7; ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      const t = i / 4, color = i ? 'rgba(124,255,238,.35)' : 'rgba(124,255,238,.8)';
      line(grid(-1, t), grid(1, t), color, 1); line(grid(t, -1), grid(t, 1), color, 1);
    }
    const origin = project(center), step = Math.min(radius, eye * 0.6 / (Math.abs(distance(up)) || 1));
    const end = project(center.map((x, i) => x + step * up[i]));
    const dx = end[0] - origin[0], dy = end[1] - origin[1], length = Math.hypot(dx, dy);
    const gold = '#ffbf55', ink = '#122033';
    ctx.lineCap = 'round';
    if (length > 3) {
      const angle = Math.atan2(dy, dx), len = Math.max(42, Math.min(length, h * 0.29, w * 0.28));
      const tip = [origin[0] + len * dx / length, origin[1] + len * dy / length];
      for (const [color, width] of [[ink, 8], [gold, 4]]) {
        line(origin, tip, color, width);
        for (const d of [-0.55, 0.55]) {
          line(tip, [tip[0] - 13 * Math.cos(angle + d), tip[1] - 13 * Math.sin(angle + d)], color, width);
        }
      }
    }
    ctx.beginPath(); ctx.arc(...origin, 7, 0, 2 * Math.PI);
    ctx.fillStyle = ink; ctx.fill(); ctx.strokeStyle = gold; ctx.lineWidth = 3; ctx.stroke();
    if (length <= 3) {
      ctx.fillStyle = gold; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(distance(up) > 0 ? '×' : '•', origin[0], origin[1] + 4);
    }
  };
}
