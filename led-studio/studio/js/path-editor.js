// A path lives in the layer's own frame. Resizing and rotating the frame never
// rewrites the handles. Hit testing happens in pixels, even on a skewed fit.
const { FlatFit } = window;
const clamp = v => Math.max(0, Math.min(1, v));

function template(shape, aspect) {
  if (shape === 'Line') { return FlatFit.pathFor(null, 'outline-line'); }
  if (shape === 'Arch') {
    return { points: [[0, 1], [0.06, 0.32], [0.5, 0], [0.94, 0.32], [1, 1]], smooth: true };
  }
  const rx = 0.5 / Math.max(1, aspect), ry = 0.5 * Math.min(1, aspect);
  if (shape === 'Circle') {
    const points = Array.from({ length: 8 }, (_, i) => {
      const a = i * Math.PI / 4;
      return [0.5 + rx * Math.sin(a), 0.5 - ry * Math.cos(a)];
    });
    return { points, closed: true, smooth: true };
  }
  return { points: [[0.5-rx, 0.5+ry], [0.5-rx, 0.5-ry], [0.5+rx, 0.5-ry], [0.5+rx, 0.5+ry]], closed: true };
}

export function pathEditor(el, button, type, change) {
  const panel = el('div', { className: 'wz-path', hidden: true });
  const shapes = el('div', { className: 'wz-path-shapes' });
  let path, aspect, selected = -1;
  for (const [name, d] of Object.entries({
    Line: 'M2 10 H22', Arch: 'M3 18 V11 A9 9 0 0 1 21 11 V18',
    Square: 'M4 2 H20 V18 H4 Z', Circle: 'M12 2 a8 8 0 1 0 0 16 a8 8 0 1 0 0 -16'
  })) {
    const pick = button(name);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 20');
    svg.setAttribute('aria-hidden', 'true');
    const icon = document.createElementNS(svg.namespaceURI, 'path');
    icon.setAttribute('d', d);
    svg.append(icon);
    pick.prepend(svg);
    pick.onclick = () => { selected = -1; change(template(name, aspect)); };
    shapes.append(pick);
  }
  const smooth = el('input', { type: 'checkbox' }), closed = el('input', { type: 'checkbox' });
  const remove = button('Remove point'), reset = button(type === 'outline-line' ? 'Reset line' : 'Use border');
  const count = el('span');
  smooth.onchange = () => change({ ...path, smooth: smooth.checked });
  closed.onchange = () => change({ ...path, closed: closed.checked });
  reset.onclick = () => { selected = -1; change(null); };
  remove.onclick = () => {
    if (selected < 0 || path.points.length <= 2) { return; }
    const points = path.points.filter((_, i) => i !== selected);
    selected = -1;
    change({ ...path, points });
  };
  panel.append(shapes,
    el('div', { className: 'wz-fit-pair' },
      el('label', { className: 'wz-fit-clip' }, smooth, 'Smooth curve'),
      el('label', { className: 'wz-fit-clip' }, closed, 'Close path')),
    el('div', { className: 'wz-path-points' }, count, remove, reset));

  function sync(fit, map) {
    aspect = map.aspect * fit.width / fit.height;
    // Offer handles on the original outline without changing it on entry.
    path = FlatFit.pathFor(fit, type) || { points: [[0, 1], [0, 0], [1, 0], [1, 1]], closed: map.sill };
    smooth.checked = !!path.smooth;
    closed.checked = !!path.closed;
    closed.disabled = path.points.length < 3;
    reset.disabled = !fit.path;
    select(selected);
  }
  function select(i) {
    selected = i < path.points.length ? i : -1;
    remove.disabled = selected < 0 || path.points.length <= 2;
    count.textContent = path.points.length + ' / ' + FlatFit.maxPoints + ' points';
  }
  function draw(ctx, point) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...point(...path.points[0]));
    for (const s of FlatFit.pathSegments(path, point)) { ctx.lineTo(s.x + s.dx, s.y + s.dy); }
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#041124aa'; ctx.stroke();
    ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#c3fff8'; ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < path.points.length; i++) {
      const [x, y] = point(...path.points[i]);
      const r = i === selected ? 8 : 6;
      ctx.fillStyle = '#0b172b';
      ctx.fillRect(x - r - 2, y - r - 2, 2*r + 4, 2*r + 4);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = i === selected ? '#ffc764' : '#fff';
      ctx.strokeRect(x - r, y - r, 2*r, 2*r);
      ctx.fillStyle = i === selected ? '#ffc764' : '#8affee';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
    ctx.restore();
  }
  function hit(e, view) {
    const x = e.offsetX, y = e.offsetY, radius = e.pointerType === 'touch' ? 22 : 12;
    let index = -1, best = radius;
    for (let i = 0; i < path.points.length; i++) {
      const [u, v] = view.point(...path.points[i]);
      const d = Math.hypot(x - u, y - v);
      if (d < best) { best = d; index = i; }
    }
    if (index >= 0) { return { index, cursor: 'grab' }; }
    if (path.points.length >= FlatFit.maxPoints) { return null; }
    // Insert in the nearest segment, including the closing segment of a loop.
    for (const s of FlatFit.pathSegments(path, view.point)) {
      const u = x - s.x, v = y - s.y;
      const t = clamp((u*s.dx + v*s.dy) / s.len2);
      const d = Math.hypot(u - t*s.dx, v - t*s.dy);
      if (d < best) { best = d; index = s.i + 1; }
    }
    const [u, v] = view.matrix.sample((x - view.left) / view.w, (y - view.top) / view.h);
    if (index < 0 && (path.closed || u < 0 || u > 1 || v < 0 || v > 1)) { return null; }
    return { index: index < 0 ? path.points.length : index, insert: [clamp(u), clamp(v)], cursor: 'crosshair' };
  }
  function begin({ index, insert }) {
    if (insert) {
      const points = path.points.slice();
      points.splice(index, 0, insert);
      change({ ...path, points }, false);
    }
    select(index);
    return path.points[index];
  }
  function move(drag, dx, dy) {
    const [x, y] = drag.matrix.point(...drag.anchor);
    const points = path.points.slice();
    points[drag.index] = drag.matrix.sample(x + dx, y + dy).map(clamp);
    change({ ...path, points }, false);
  }
  return { panel, sync, draw, hit, begin, move, deselect() { selected = -1; } };
}
