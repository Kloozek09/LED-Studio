// A layer's travel axis is the normal to a plane. Studio uses the same axes as the worker so the
// arrow on the map agrees with playback. Positive map Z goes away from the viewer, into the scene.
var Projection = (function () {
  // Uniform colors, random flicker, radial bursts and scripts that only read wire order have
  // no direction to turn. A saved effect under "One of my effects" runs on its own map.
  const noAxis = new Set(['solid', 'sparkle', 'bulbs', 'shimmer', 'confetti', 'heartbeat',
    'ripples', 'fireworks', 'preset-wire-chase', 'preset-fairy-lights', 'effect', 'paint2d']);
  const supported = (type) => !noAxis.has(type);
  function clean(plane) {
    if (!plane || !Number.isFinite(plane.yaw) || !Number.isFinite(plane.pitch)) { return null; }
    const limit = (angle, max) => Math.max(-max, Math.min(max, Math.round(angle))) || 0;
    const result = { yaw: limit(plane.yaw, 180), pitch: limit(plane.pitch, 90) };
    if (Number.isFinite(plane.height) && plane.height > 0) { result.height = Math.min(100, plane.height); }
    return result;
  }
  // The layer's own setting stays in the file. Switching projection off restores that direction.
  function replaces(layer, key) {
    return (key === 'way' || (key === 'path' && layer.type === 'comets')) &&
      supported(layer.type) && !!clean(layer.plane);
  }
  function axes(plane) {
    const a = plane.yaw * Math.PI / 180, b = plane.pitch * Math.PI / 180;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return { across: [ca * sb, -cb, sa * sb], up: [ca * cb, sb, sa * cb], depth: [-sa, 0, ca] };
  }

  // Transform once per layer before its first frame. Measure only the selected lights, so moving
  // an unrelated object cannot move the start or finish of the sweep. Preserve each LED's index.
  function space(c, plane, mask, selection, first, partHeight) {
    const { across, up, depth } = axes(plane), n = c.n;
    const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
    // Individual maps have compressed height. The Scene Builder already uses equal world units.
    const height = c.shape === 'room' ? 1 : partHeight || plane.height || 2.6;
    let xmin = Infinity, ymin = Infinity, zmin = Infinity, xmax = -Infinity, ymax = -Infinity, zmax = -Infinity;
    for (let i = 0; i < n; i++) {
      if ((mask && !mask[i]) || (selection && !selection[first + i])) { continue; }
      const led = c.strip.ledAtIndex(i), x = led.x || 0, y = (led.y || 0) * height, z = led.z || 0;
      X[i] = x * across[0] + y * across[1] + z * across[2];
      Y[i] = x * up[0] + y * up[1] + z * up[2];
      Z[i] = x * depth[0] + z * depth[2];
      xmin = Math.min(xmin, X[i]); xmax = Math.max(xmax, X[i]);
      ymin = Math.min(ymin, Y[i]); ymax = Math.max(ymax, Y[i]);
      zmin = Math.min(zmin, Z[i]); zmax = Math.max(zmax, Z[i]);
    }
    if (xmin === Infinity) { return c; }
    const dx = xmax - xmin, dy = ymax - ymin, dz = zmax - zmin, span = Math.max(dx, dy, dz, 1e-8);
    const out = { n, shape: 'room', seconds: c.seconds, frames: c.frames, fps: c.fps, wide: 0.5 };
    // The flat editor needs the physical proportions before V is stretched to 0..1.
    out.projectedAspect = dx > span * 1e-7 && dy > span * 1e-7 ? dx / dy : 1;
    for (const key of ['U', 'V', 'R', 'PX', 'PY', 'PZ']) { out[key] = new Float32Array(n); }
    out.S = out.V;                 // a projected chase follows the plane rather than the wire
    let far = 1e-8;
    for (let i = 0; i < n; i++) {
      if ((mask && !mask[i]) || (selection && !selection[first + i])) {
        out.U[i] = out.V[i] = 0.5;
        out.PY[i] = dy * 0.5 / span;
        continue;
      }
      // A plane exactly parallel to a flat wall reaches all of its lights together. Don't amplify
      // floating-point noise into a false sweep when the projected extent vanishes.
      out.U[i] = dx > span * 1e-7 ? (X[i] - xmin) / dx : 0.5;
      out.V[i] = dy > span * 1e-7 ? (Y[i] - ymin) / dy : 0.5;
      out.PX[i] = (X[i] - 0.5 * (xmin + xmax)) / span;
      out.PY[i] = (Y[i] - ymin) / span;
      out.PZ[i] = (Z[i] - 0.5 * (zmin + zmax)) / span;
      out.R[i] = Math.hypot(out.PX[i], out.PY[i] - dy * 0.5 / span, out.PZ[i]);
      far = Math.max(far, out.R[i]);
    }
    for (let i = 0; i < n; i++) { out.R[i] /= far; }
    // The original presets read LED positions from the strip directly.
    out.strip = { ledCount: n, ledAtIndex(i) {
      return { index: i, x: 2 * out.PX[i], y: out.V[i], z: 2 * out.PZ[i] };
    } };
    return out;
  }
  return { clean, supported, replaces, axes, space };
})();
