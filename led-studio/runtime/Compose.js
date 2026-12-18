// Compose: the engine behind LED Studio's Effect Wizard.
//
// An effect made in the wizard is a "composition": a loop length, a base color, a shape, and a stack of layers.
// Each layer is one kind of movement (stripes, sparkle, comets, snow...) with its own colors and settings, a
// place on the timeline (when in the loop it is showing, and how it fades in and out) and a way of mixing with
// what is underneath. This file turns a composition into frames for whatever lights it is given, and describes
// the kinds of layer and shape so the wizard can offer them.
//
// It is loaded by the effect runner (so a saved wizard effect is only a few lines: its composition and a call
// to Compose.animation) and by the wizard's page (for the lists below). It uses Color, Frame and
// Animation only inside animation().
var Compose = (function () {
  var TAU = Math.PI * 2;
  function frac(v) { return v - Math.floor(v); }
  function wrap(v) { return v - Math.round(v); }                       // signed distance round a loop: -0.5..0.5
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(a, b, v) { var s = clamp((v - a) / (b - a)); return s * s * (3 - 2 * s); }
  function tri(v) { return 1 - Math.abs(2 * frac(v) - 1); }            // 0 up to 1 and back, once per whole number
  function lcg(seed) { return function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
  function rgb(hex) {
    var h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) { h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; }
    var v = parseInt(h, 16);
    if (isNaN(v)) { v = 0; }
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }
  // White, by its color temperature. A color of a layer can be a white chosen on a scale in kelvin (the "W" in the
  // Effect Wizard): 2000 K is candle-warm, 6500 K daylight-cool. It is kept as the color that white has (kelvin
  // gives it, kelvinOf knows it again), so everything that handles colors handles it.
  // On lights with a white LED of their own (RGBW) such a layer uses that LED, which is taken to be a warm white
  // of 3000 K: the LED shows what of the layer's light is that white, and red, green and blue add the rest (a
  // little blue and green for a cooler white, red for a warmer one). On other lights it is the color and no more.
  var KELVIN_MIN = 2000, KELVIN_MAX = 6500, KELVIN_STEP = 100, KELVINS = {};
  function kelvin(k) {
    var t = Math.max(1000, Math.min(12000, Number(k) || 3000)) / 100, r, g, b;
    r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    var two = function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); };
    return '#' + two(r) + two(g) + two(b);
  }
  for (var kk = KELVIN_MIN; kk <= KELVIN_MAX; kk += KELVIN_STEP) { KELVINS[kelvin(kk)] = kk; }
  function kelvinOf(hex) { return KELVINS[String(hex || '').toLowerCase()] || 0; }      // the temperature a color is the white of, or 0
  var WARM = rgb(kelvin(3000));                                                          // the white LED's own color
  function isWarm(hex) { return kelvinOf(hex) > 0; }
  function hsv(h, s, v, o) {
    var i = Math.floor(frac(h) * 6), f = frac(h) * 6 - i, p = v * (1 - s), q = v * (1 - f * s), u = v * (1 - (1 - f) * s);
    var c = [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
  }
  function percentile(values, q) {
    var s = Array.prototype.slice.call(values).sort(function (a, b) { return a - b; });
    return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
  }
  // How many times something goes round in one loop: a whole number, so the loop joins up. speed 0 means still.
  function cycles(c, speed, secondsEach) {
    return speed <= 0 ? 0 : Math.max(1, Math.round(c.seconds * speed / (5 * secondsEach)));
  }

  // ---------- shapes: what the lights are on ----------
  // Picking a shape does two things. It decides how patterns are laid onto the lights ("lay": round a cone,
  // across a flat area, along a line, or round a ring). And it gives the Effect Wizard a stand-in set of lights
  // in that shape to design on (model), for when the real ones are not set up yet.
  var SHAPES = [
    { id: 'cone', name: 'Tree or cone', lay: 'cone', lights: 420, about: 'Lights wound round something upright: a tree, a bush, a column.' },
    { id: 'cane', name: 'Candy cane', lay: 'line', lights: 140, about: 'A cane or any hooked outline: patterns run along it from end to end.' },
    { id: 'window', name: 'Window frame', lay: 'flat', lights: 220, about: 'Lights round the edge of a window or a door.' },
    { id: 'wall', name: 'Wall, curtain or net', lay: 'flat', lights: 400, about: 'Lights spread over a flat area.' },
    { id: 'line', name: 'Garland or roofline', lay: 'line', lights: 160, about: 'One long run of lights.' },
    { id: 'ring', name: 'Wreath or ring', lay: 'ring', lights: 150, about: 'Lights going round a center.' },
    { id: 'star', name: 'Star', lay: 'ring', lights: 120, about: 'A star outline: patterns go round it and out from its middle.' }
  ];
  var SHAPE_BY_ID = Object.create(null);         // no inherited names: "constructor" is not a shape
  SHAPES.forEach(function (s) { SHAPE_BY_ID[s.id] = s; });

  // A point a fraction s (0..1) of the way along a path of straight pieces.
  function along(points, s) {
    var total = 0, lens = [], k;
    for (k = 1; k < points.length; k++) { lens.push(Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1])); total += lens[k - 1]; }
    var want = s * total;
    for (k = 0; k < lens.length; k++) {
      if (want <= lens[k] || k === lens.length - 1) { var f = lens[k] ? want / lens[k] : 0; return [points[k][0] + (points[k + 1][0] - points[k][0]) * f, points[k][1] + (points[k + 1][1] - points[k][1]) * f]; }
      want -= lens[k];
    }
    return points[0];
  }

  // The stand-in lights for a shape, in the same form as a map read from real lights: x and z from -1 to 1,
  // y from 0 (bottom) to 1 (top), where the full height is drawn about 2.6 units tall.
  function model(id) {
    var sh = SHAPE_BY_ID[id] || SHAPES[0], n = sh.lights, coords = [], i, s, p, path = [], k, TALL = 2.6;
    if (sh.id === 'cane') {
      path.push([0.32, 0.08], [0.32, 1.85]);
      for (k = 1; k <= 24; k++) { path.push([-0.1 + 0.42 * Math.cos(Math.PI * k / 24), 1.85 + 0.42 * Math.sin(Math.PI * k / 24)]); }
      path.push([-0.52, 1.55]);
    } else if (sh.id === 'window') {
      path.push([-0.8, 0.2], [-0.8, 2.4], [0.8, 2.4], [0.8, 0.2], [-0.8, 0.2]);
    } else if (sh.id === 'line') {
      for (k = 0; k <= 90; k++) { path.push([-1 + 2 * k / 90, 1.55 - 0.24 * Math.abs(Math.sin(Math.PI * 3 * k / 90))]); }
    } else if (sh.id === 'star') {
      for (k = 0; k <= 10; k++) { var rad = k % 2 ? 0.42 : 1, an = Math.PI / 2 + Math.PI * k / 5; path.push([rad * 0.95 * Math.cos(an), 1.3 + rad * 0.95 * Math.sin(an)]); }
    }
    for (i = 0; i < n; i++) {
      s = n > 1 ? i / (n - 1) : 0;
      if (path.length) { p = along(path, s); coords.push(p[0], p[1] / TALL, 0); }
      else if (sh.id === 'wall') {
        var col = Math.floor(i / 20), row = i % 20, up = col % 2 ? row : 19 - row;
        coords.push(-0.9 + 1.8 * col / 19, (0.15 + 2.3 * up / 19) / TALL, 0);
      } else if (sh.id === 'ring') {
        var rr = 0.85 + 0.07 * Math.sin(i * 2.4), aa = TAU * s * (n - 1) / n;
        coords.push(rr * Math.cos(aa), (1.3 + rr * Math.sin(aa)) / TALL, 0);
      } else {
        var y = 1 - Math.sqrt(1 - s * 0.995), r = 0.04 + 0.92 * (1 - y), a = TAU * 15 * y;
        coords.push(r * Math.cos(a), y, r * Math.sin(a));
      }
    }
    return { coords: coords, strings: [[0, n]], ledCount: n };
  }

  // Works out, for every light, where it sits on the shape:
  //   U  across or round (0..1; on a cone or ring it joins up with itself)
  //   V  up (0 at the bottom, 1 at the top)
  //   R  out from the middle (0..1)
  //   S  along the string, by the order the lights are wired in (0..1)
  //   PX, PY, PZ  true-ish position for things that live in space (blobs, ripples), about one unit tall
  function measure(strip, lay) {
    var n = strip.ledCount, i, X = new Array(n), Y = new Array(n), Z = new Array(n);
    for (i = 0; i < n; i++) { var led = strip.ledAtIndex(i); X[i] = led.x || 0; Y[i] = led.y || 0; Z[i] = led.z || 0; }
    var c = { n: n, U: new Float32Array(n), V: new Float32Array(n), R: new Float32Array(n), S: new Float32Array(n),
      PX: new Float32Array(n), PY: new Float32Array(n), PZ: new Float32Array(n), shape: lay, strip: strip };       // (strip: the lights as they were given)
    var xLo = percentile(X, 0.01), xHi = percentile(X, 0.99), yLo = percentile(Y, 0.01), yHi = percentile(Y, 0.99), zLo = percentile(Z, 0.01), zHi = percentile(Z, 0.99);
    var ex = (xHi - xLo) || 1e-6, ey = (yHi - yLo) || 1e-6, ez = (zHi - zLo) || 1e-6;
    var mx = percentile(X, 0.5), mz = percentile(Z, 0.5), my = (yLo + yHi) / 2;
    for (i = 0; i < n; i++) { c.S[i] = n > 1 ? i / (n - 1) : 0; c.V[i] = clamp((Y[i] - yLo) / ey); }
    // Lights in one straight run have no "round" and no "up" to speak of, so a cone or wall pattern would give
    // them all the same color. They are laid out as a line instead: across is along the run.
    var big3 = Math.max(ex, ey, ez), thin = (ex < big3 * 0.02 ? 1 : 0) + (ey < big3 * 0.02 ? 1 : 0) + (ez < big3 * 0.02 ? 1 : 0);
    if (lay !== 'room' && lay !== 'line' && lay !== 'ring' && n > 2 && thin >= 2) { lay = 'line'; c.shape = 'line'; }
    if (lay === 'room') {
      // A whole scene: several sets of lights standing in a room. Across is the level direction they spread
      // furthest in (left to right as the Scene Builder shows it), up is up, and depth is kept, so things that
      // live in space travel through the room.
      var rxx = 0, rzz = 0, rxz = 0;
      for (i = 0; i < n; i++) { rxx += (X[i] - mx) * (X[i] - mx); rzz += (Z[i] - mz) * (Z[i] - mz); rxz += (X[i] - mx) * (Z[i] - mz); }
      var rt = 0.5 * Math.atan2(2 * rxz, rxx - rzz), rc = Math.cos(rt), rs = Math.sin(rt), RH = new Array(n), RD = new Array(n);
      if (rc < 0) { rc = -rc; rs = -rs; }
      for (i = 0; i < n; i++) { RH[i] = (X[i] - mx) * rc + (Z[i] - mz) * rs; RD[i] = (Z[i] - mz) * rc - (X[i] - mx) * rs; }
      var rhLo = percentile(RH, 0.01), rhHi = percentile(RH, 0.99), rdLo = percentile(RD, 0.01), rdHi = percentile(RD, 0.99);
      var reh = (rhHi - rhLo) || 1e-6, rbig = Math.max(reh, ey, rdHi - rdLo), rfar = 1e-6;
      for (i = 0; i < n; i++) {
        c.U[i] = clamp((RH[i] - rhLo) / reh);
        c.PX[i] = (RH[i] - (rhLo + rhHi) / 2) / rbig; c.PY[i] = (Y[i] - yLo) / rbig; c.PZ[i] = (RD[i] - (rdLo + rdHi) / 2) / rbig;
        var ry = c.PY[i] - ey / rbig / 2;
        c.R[i] = Math.sqrt(c.PX[i] * c.PX[i] + ry * ry + c.PZ[i] * c.PZ[i]);
        if (c.R[i] > rfar) { rfar = c.R[i]; }
      }
      for (i = 0; i < n; i++) { c.R[i] = clamp(c.R[i] / rfar); }
      c.wide = 0.5;
    } else if (lay === 'flat') {
      // Across is the level direction the lights spread furthest in, whichever way the wall faces.
      var sxx = 0, szz = 0, sxz = 0;
      for (i = 0; i < n; i++) { sxx += (X[i] - mx) * (X[i] - mx); szz += (Z[i] - mz) * (Z[i] - mz); sxz += (X[i] - mx) * (Z[i] - mz); }
      var turn = 0.5 * Math.atan2(2 * sxz, sxx - szz), ca = Math.cos(turn), sa = Math.sin(turn), H = new Array(n);
      for (i = 0; i < n; i++) { H[i] = (X[i] - mx) * ca + (Z[i] - mz) * sa; }
      var hLo = percentile(H, 0.01), hHi = percentile(H, 0.99), eh = (hHi - hLo) || 1e-6, big = Math.max(eh, ey);
      for (i = 0; i < n; i++) {
        c.U[i] = clamp((H[i] - hLo) / eh);
        c.R[i] = clamp(Math.sqrt((c.U[i] - 0.5) * (c.U[i] - 0.5) + (c.V[i] - 0.5) * (c.V[i] - 0.5)) * 1.414);
        c.PX[i] = (H[i] - (hLo + hHi) / 2) / big; c.PY[i] = (Y[i] - yLo) / big; c.PZ[i] = 0;
      }
    } else if (lay === 'line' || lay === 'ring') {
      var most = Math.max(ex, ey, ez), cxm = (xLo + xHi) / 2, czm = (zLo + zHi) / 2;
      // A ring is looked at face on: drop whichever direction it is thinnest in.
      var A = ex >= ez ? X : Z, am = ex >= ez ? cxm : czm, B = Y, bm = my;
      if (ey < Math.min(ex, ez)) { A = X; am = cxm; B = Z; bm = czm; }
      var far = 1e-6;
      for (i = 0; i < n; i++) { far = Math.max(far, Math.sqrt((A[i] - am) * (A[i] - am) + (B[i] - bm) * (B[i] - bm))); }
      for (i = 0; i < n; i++) {
        var out = Math.sqrt((A[i] - am) * (A[i] - am) + (B[i] - bm) * (B[i] - bm)) / far;
        if (lay === 'ring') { c.U[i] = frac(Math.atan2(B[i] - bm, A[i] - am) / TAU); c.R[i] = clamp(out); c.V[i] = clamp(out); }
        else { c.U[i] = c.S[i]; c.R[i] = Math.abs(c.S[i] - 0.5) * 2; }
        c.PX[i] = (X[i] - cxm) / most; c.PY[i] = (Y[i] - yLo) / most; c.PZ[i] = (Z[i] - czm) / most;
      }
    } else {
      // A cone: round the trunk, and up. Its real height is about 2.6 times what the numbers say (Twinkly's
      // maps squash height), which matters for anything measured in space.
      var wide = 1e-6, tall = ey * 2.6, D = new Array(n);
      for (i = 0; i < n; i++) { D[i] = Math.sqrt((X[i] - mx) * (X[i] - mx) + (Z[i] - mz) * (Z[i] - mz)); }
      wide = percentile(D, 0.98) || 1e-6;
      for (i = 0; i < n; i++) {
        c.U[i] = frac(Math.atan2(Z[i] - mz, X[i] - mx) / TAU);
        c.R[i] = clamp(D[i] / wide);
        c.PX[i] = (X[i] - mx) / tall; c.PY[i] = (Y[i] - yLo) / ey; c.PZ[i] = (Z[i] - mz) / tall;
      }
      c.wide = wide / tall;                             // how far out the lights reach, in the same units as PX
    }
    return c;
  }

  // ---------- the kinds of layer ----------
  // Each has: what to call it, its colors and settings (with their starting values), and how it is drawn:
  //   prep(c, x)        once, to work out anything that stays the same (x.st keeps it)
  //   frame(c, x, t)    once a frame, for things that move as a whole
  //   led(c, x, t, i, o)  for light i at time t (0..1 through the loop): sets o to red, green, blue, cover
  // "cover" is how much of that light the layer takes over, from 0 (leaves it alone) to 1.
  var S = function (key, label, min, max, def, step) { return { key: key, label: label, kind: 'slider', min: min, max: max, def: def, step: step || 1 }; };
  var O = function (key, label, options, def) { return { key: key, label: label, kind: 'select', options: options, def: def || 0 }; };
  var T = function (key, label, def) { return { key: key, label: label, kind: 'toggle', def: !!def }; };
  // A color can be for one choice of a setting only (when: the setting's key and the choice): the wizard shows it then.
  var C = function (key, label, def, when) { var k = { key: key, label: label, def: def }; if (when) { k.when = when; } return k; };
  function mix(o, a, b, m, cover) { o[0] = a[0] + (b[0] - a[0]) * m; o[1] = a[1] + (b[1] - a[1]) * m; o[2] = a[2] + (b[2] - a[2]) * m; o[3] = cover; }
  function mix3(o, a, b, c3, m, cover) { if (m < 0.5) { mix(o, a, b, m * 2, cover); } else { mix(o, b, c3, m * 2 - 1, cover); } }
  function coord(c, which, i) { return which === 1 ? c.U[i] : which === 2 ? c.R[i] : which === 3 ? c.S[i] : c.V[i]; }
  var WAYS = ['Bottom to top', 'Across or round', 'Center outwards', 'Along the string'];

  var TYPES = [
    { id: 'solid', name: 'Solid color', about: 'One color over everything.', group: 'Color',
      colors: [C('a', 'Color', '#ff2a1a')], params: [],
      led: function (c, x, t, i, o) { o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = 1; } },

    { id: 'gradient', name: 'Gradient', about: 'One color melting into another, still or drifting.', group: 'Color',
      colors: [C('a', 'From', '#0a2cff'), C('b', 'To', '#ff2aa0')],
      params: [O('way', 'Direction', WAYS, 0), S('repeat', 'Repeats', 1, 6, 1), S('speed', 'Drift', 0, 10, 0)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), half: x.p.way === 1 && (c.shape === 'cone' || c.shape === 'ring') ? 1 : 0.5 }; },
      led: function (c, x, t, i, o) { var m = tri(coord(c, x.p.way, i) * x.p.repeat * x.st.half - t * x.st.cyc); mix(o, x.c.a, x.c.b, m * m * (3 - 2 * m), 1); } },

    { id: 'rainbow', name: 'Rainbow', about: 'Every color, sliding round and up.', group: 'Color',
      colors: [], params: [S('spread', 'Rainbows round', 0, 4, 1), S('tilt', 'Slant', 0, 4, 1, 0.5), S('speed', 'Speed', 0, 10, 4), S('rich', 'Richness', 0, 10, 10)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 8) }; },
      led: function (c, x, t, i, o) { hsv(c.U[i] * x.p.spread + c.V[i] * x.p.tilt - t * x.st.cyc, x.p.rich / 10, 1, o); o[3] = 1; } },

    { id: 'stripes', name: 'Stripes', about: 'Bands winding round like a candy cane or a barber\'s pole.', group: 'Pattern',
      colors: [C('a', 'Stripe', '#ff0014'), C('b', 'Between', '#fff4ec')],
      params: [S('count', 'Stripes', 1, 12, 4), S('twist', 'Twist', 0, 6, 1, 0.5), S('soft', 'Soft edges', 0, 10, 3), S('speed', 'Speed', 0, 10, 4),
        O('dir', 'Turns', ['One way', 'The other way'], 0), T('clear', 'Only draw the stripes (see through between)', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 5) * (x.p.dir ? -1 : 1), w: 0.02 + x.p.soft * 0.045 }; },
      led: function (c, x, t, i, o) {
        var e = smooth(0.5 - x.st.w, 0.5 + x.st.w, 0.5 + 0.5 * Math.sin(TAU * (x.p.count * (c.U[i] + x.p.twist * c.V[i]) - t * x.st.cyc)));
        mix(o, x.c.b, x.c.a, e, x.p.clear ? e : 1);
      } },

    { id: 'bands', name: 'Bands', about: 'Level bands of color moving up, down or outwards.', group: 'Pattern',
      colors: [C('a', 'Band', '#ffc21a'), C('b', 'Between', '#7a0c2e')],
      params: [S('count', 'Bands', 1, 12, 3), O('way', 'Run', WAYS, 0), S('soft', 'Soft edges', 0, 10, 4), S('speed', 'Speed', 0, 10, 4),
        O('dir', 'Moves', ['Forwards', 'Backwards'], 0), T('clear', 'Only draw the bands (see through between)', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 5) * (x.p.dir ? -1 : 1), w: 0.02 + x.p.soft * 0.045 }; },
      led: function (c, x, t, i, o) {
        var e = smooth(0.5 - x.st.w, 0.5 + x.st.w, 0.5 + 0.5 * Math.sin(TAU * (x.p.count * coord(c, x.p.way, i) - t * x.st.cyc)));
        mix(o, x.c.b, x.c.a, e, x.p.clear ? e : 1);
      } },

    { id: 'chase', name: 'Chase', about: 'Runs of light chasing each other along the string.', group: 'Pattern',
      colors: [C('a', 'Runner', '#ffffff'), C('b', 'Between', '#101040')],
      params: [S('count', 'Runners', 1, 40, 8), S('fill', 'Length', 1, 9, 4), S('speed', 'Speed', 0, 10, 5), O('dir', 'Moves', ['Forwards', 'Backwards'], 0),
        T('clear', 'Only draw the runners (see through between)', true)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 4) * (x.p.dir ? -1 : 1) }; },
      led: function (c, x, t, i, o) {
        var s = frac(c.S[i] * x.p.count - t * x.st.cyc), len = x.p.fill / 10;
        var e = s < len ? smooth(0, 0.12, s) * (1 - smooth(len - 0.12, len, s)) : 0;        // brightest in the middle of each runner
        mix(o, x.c.b, x.c.a, e, x.p.clear ? e : 1);
      } },

    { id: 'spots', name: 'Spots', about: 'Round spots of light sweeping round, like a mirror ball.', group: 'Pattern',
      colors: [C('a', 'Spots', '#ffffff')],
      params: [S('count', 'Spots round', 3, 14, 8), S('size', 'Size', 1, 10, 5), S('speed', 'Speed', 0, 10, 3), O('dir', 'Turns', ['One way', 'The other way'], 0)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 12) * (x.p.dir ? -1 : 1), rows: Math.max(2, Math.round(x.p.count * 0.9)), r: 0.16 + x.p.size * 0.03 }; },
      led: function (c, x, t, i, o) {
        var v = c.V[i] * x.st.rows, row = Math.floor(v), u = frac(c.U[i] - t * x.st.cyc / x.p.count) * x.p.count + (row % 2) * 0.5, col = Math.floor(u);
        var dx = u - col - 0.5, dy = v - row - 0.5;
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = 1 - smooth(x.st.r * 0.55, x.st.r, Math.sqrt(dx * dx + dy * dy));
      } },

    { id: 'sparkle', name: 'Sparkle', about: 'Lights twinkling on and off at random.', group: 'Movement',
      colors: [C('a', 'Sparkle', '#ffffff'), C('b', 'Also', '#ffe9b0')],
      params: [S('amount', 'How many', 1, 10, 4), S('speed', 'Speed', 1, 10, 5), S('sharp', 'Sharpness', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(900 + x.k * 77), on = new Uint8Array(c.n), ph = new Float32Array(c.n), rate = new Float32Array(c.n), which = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) {
          on[i] = r() < x.p.amount * 0.085 ? 1 : 0; ph[i] = r(); which[i] = r();
          rate[i] = Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (1.2 + 2.6 * r()))));
        }
        return { on: on, ph: ph, rate: rate, which: which, pw: 2 + x.p.sharp * 1.6 };
      },
      led: function (c, x, t, i, o) {
        if (!x.st.on[i]) { o[3] = 0; return; }
        var v = Math.pow(Math.max(0, Math.sin(TAU * (t * x.st.rate[i] + x.st.ph[i]))), x.st.pw);
        mix(o, x.c.a, x.c.b, x.st.which[i] < 0.5 ? 0 : 1, v);
      } },

    { id: 'snow', name: 'Snowfall', about: 'Flakes drifting down (or bubbles rising).', group: 'Movement',
      colors: [C('a', 'Flakes', '#ffffff')],
      params: [S('amount', 'How many', 1, 10, 6), S('speed', 'Speed', 1, 10, 4), S('tail', 'Streak', 1, 10, 3), O('dir', 'Goes', ['Down', 'Up'], 0)],
      prep: function (c, x) {
        var r = lcg(400 + x.k * 31), K = 32, sp = [], off = [], on = [];
        for (var k = 0; k < K; k++) { sp.push(Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (2.2 + 2.4 * r()))))); off.push(r()); on.push(r() < 0.3 + x.p.amount * 0.07 ? 1 : 0); }
        return { K: K, sp: sp, off: off, on: on, pw: 4 + (10 - x.p.tail) * 2.2 };
      },
      led: function (c, x, t, i, o) {
        var k = Math.floor(frac(c.U[i]) * x.st.K) % x.st.K;
        if (!x.st.on[k]) { o[3] = 0; return; }
        var ph = x.p.dir ? frac(x.st.off[k] + c.V[i] * 2.2 - t * x.st.sp[k]) : frac(x.st.off[k] - c.V[i] * 2.2 - t * x.st.sp[k]);
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = Math.pow(ph, x.st.pw);
      } },

    { id: 'comets', name: 'Comets', about: 'Bright heads with glittering tails, spiralling up or running along the string.', group: 'Movement',
      colors: [C('a', 'Head', '#fff6d8'), C('b', 'Tail', '#ff7a00')],
      params: [S('count', 'Comets', 1, 8, 3), O('path', 'Path', ['Spiral up', 'Along the string'], 0), S('turns', 'Turns round', 0, 6, 2, 0.5), S('tail', 'Tail', 1, 10, 5), S('speed', 'Speed', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(700 + x.k * 53), dust = new Float32Array(c.n), rate = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) { dust[i] = r(); rate[i] = 6 + Math.floor(r() * 8); }
        var tail = 0.12 + x.p.tail * 0.05;
        return { laps: Math.max(1, Math.round(c.seconds * x.p.speed / 30)), tail: tail, range: 1.2 + tail * 2, dust: dust, rate: rate, div: Math.max(1, x.p.turns) };
      },
      led: function (c, x, t, i, o) {
        var st = x.st, best = 0, hot = 0, k, a;
        for (k = 0; k < x.p.count; k++) {
          var u = frac(t * st.laps + k / x.p.count), behind, lat;
          if (x.p.path === 1) { behind = frac(u - c.S[i]); lat = 0; if (behind > st.tail * 1.6) { continue; } }
          else {
            behind = u * st.range - 0.1 - c.V[i];
            if (behind < -0.07 || behind > st.tail * 2.2) { continue; }
            lat = Math.abs(wrap(c.U[i] - x.p.turns * c.V[i] - k / x.p.count)) / st.div;
            if (lat > 0.25) { continue; }
          }
          if (behind < 0) { a = Math.exp(-Math.pow(behind / 0.04, 2)) * Math.exp(-Math.pow(lat / 0.07, 2)); hot = Math.max(hot, a); best = Math.max(best, a); }
          else {
            var w = 0.055 + behind * 0.1;
            a = Math.exp(-behind / (st.tail / 2.2)) * Math.exp(-(lat * lat) / (w * w));
            a *= Math.sin(TAU * (st.dust[i] + t * st.rate[i])) > 0.2 ? 1 : 0.55;              // glittering dust
            hot = Math.max(hot, Math.exp(-behind / 0.07) * Math.exp(-Math.pow(lat / 0.06, 2)));
            best = Math.max(best, a);
          }
        }
        mix(o, x.c.b, x.c.a, clamp(hot), clamp(best));
      } },

    { id: 'sweep', name: 'Sweep', about: 'A bar of light passing through, again and again.', group: 'Movement',
      colors: [C('a', 'Light', '#ffffff')],
      params: [O('way', 'Direction', ['Upwards', 'Downwards', 'Round', 'Outwards'], 0), S('width', 'Width', 1, 10, 4), S('speed', 'Speed', 1, 10, 4)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), w: 0.03 + x.p.width * 0.025 }; },
      led: function (c, x, t, i, o) {
        var d, clear = 3 * x.st.w, pos = frac(t * x.st.cyc) * (1 + 2 * clear) - clear;      // starts and ends fully off the lights, so the loop joins up
        if (x.p.way === 2) { d = wrap(c.U[i] - t * x.st.cyc); }
        else if (x.p.way === 3) { d = c.R[i] - pos; }
        else { d = (x.p.way === 1 ? 1 - c.V[i] : c.V[i]) - pos; }
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = Math.exp(-(d * d) / (x.st.w * x.st.w));
      } },

    { id: 'pulse', name: 'Pulse', about: 'A color breathing in and out, all together or as a wave.', group: 'Movement',
      colors: [C('a', 'Bright', '#ff2a6a'), C('b', 'Dim', '#40001c')],
      params: [S('speed', 'Speed', 1, 10, 4), S('wave', 'Travels up', 0, 4, 0, 0.5), S('low', 'How dim it gets', 0, 10, 3)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 3) }; },
      led: function (c, x, t, i, o) {
        var m = 0.5 - 0.5 * Math.cos(TAU * (t * x.st.cyc - c.V[i] * x.p.wave));
        mix(o, x.c.b, x.c.a, m, 1 - x.p.low / 10 + (x.p.low / 10) * m);
      } },

    { id: 'fire', name: 'Fire', about: 'Flames flickering upwards, hottest at the bottom.', group: 'Nature',
      colors: [C('a', 'Hot center', '#ffe9a0'), C('b', 'Flame', '#ff4a00')],
      params: [S('height', 'Flame height', 1, 10, 6), S('speed', 'Flicker', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(300 + x.k * 19), a = new Float32Array(c.n), b = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) { a[i] = r(); b[i] = r(); }
        return { a: a, b: b, rate: Math.max(1, Math.round(c.seconds * x.p.speed / 12)), reach: 1.5 - x.p.height * 0.11 };
      },
      led: function (c, x, t, i, o) {
        var f1 = 0.5 + 0.5 * Math.sin(TAU * (c.V[i] * 2.5 - t * x.st.rate * 2 + x.st.a[i]));
        var f2 = 0.5 + 0.5 * Math.sin(TAU * (c.U[i] * 5 + c.V[i] * 4 - t * x.st.rate * 3 + x.st.b[i] * 0.5));
        var heat = clamp((1.08 - c.V[i] * 0.72 * x.st.reach) * (0.4 + 0.42 * f1 + 0.32 * f2));
        mix(o, x.c.b, x.c.a, Math.pow(heat, 3), clamp(heat * heat * 1.5));
        o[0] *= Math.min(1, heat * 1.7); o[1] *= heat; o[2] *= heat;
      } },

    // Water at the foot of the lights, with balls dropping into it. The water is a row of columns round the lights
    // (or across them), each with a height and a speed and pulled on by its neighbors: a ball that lands pushes
    // the water down where it hits, and the push runs out both ways as waves. What a ball does when it lands is
    // one of five things, chosen for each ball when it is made: a plain plop, a crown of spray, a jet that shoots
    // up a moment after, a skip along the surface before it goes in, or sinking with a trail of bubbles.
    // All of it is worked out from the same numbers every time, and run through two loops before the first frame,
    // so that the loop's end meets its start.
    { id: 'splash', name: 'Water drops', about: 'Balls dropping into water at the bottom: splashes, spray and waves.', group: 'Nature',
      colors: [C('a', 'Water', '#0a5cff'), C('b', 'Balls', '#ffffff'), C('c', 'Foam and spray', '#bfe9ff')],
      params: [S('level', 'Water level', 1, 10, 4), S('drops', 'Balls dropping', 1, 10, 4), S('splash', 'Splash', 1, 10, 5)],
      prep: function (c, x) {
        var M = 64, secs = Math.max(1, c.seconds), round = c.shape === 'cone' || c.shape === 'ring', G = 1.5;
        var level = 0.06 + x.p.level * 0.05;                  // how high the water stands: 0.11 to 0.56 of the height
        var power = 0.35 + x.p.splash * 0.13;                 // how hard everything hits: 0.48 to 1.65
        var pick = lcg(7001 + x.k * 53), count = Math.max(1, Math.round(secs * (0.15 + x.p.drops * 0.17))), balls = [], k;
        for (k = 0; k < count; k++) {
          var roll = pick(), heavy = Math.min(0.2, (power - 0.5) * 0.12);       // a harder splash: more crowns and jets
          balls.push({ T: (k + 0.15 + pick() * 0.7) / count * secs, u0: pick(), size: 0.75 + pick() * 0.6, seed: 900 + k * 17 + x.k,
            kind: roll < 0.22 - heavy ? 0 : roll < 0.52 ? 1 : roll < 0.70 + heavy * 0.5 ? 2 : roll < 0.85 + heavy * 0.25 ? 3 : 4,
            drift: (pick() < 0.5 ? -1 : 1) * (0.16 + pick() * 0.14), on: 0, y: 0, vy: 0, u: 0, vu: 0, hit: 0, age: 0, puff: 0, r: null });
        }
        var st = { M: M, round: round, level: level, h: new Float32Array(M), v: new Float32Array(M), foam: new Float32Array(M),
          bits: [], later: [], balls: balls, time: 0, last: -1, shown: new Float32Array(0), count: 0 };
        function col(u) { var q = Math.floor(u * M); return round ? ((q % M) + M) % M : q < 0 ? 0 : q >= M ? M - 1 : q; }
        function surface(u) { return level + st.h[col(u)]; }
        // A push on the water at u: down (amount > 0) or up, over a width (both as shares of the way round).
        function push(u, amount, width) {
          var reach = Math.ceil(width * M * 2.5), at = Math.floor(u * M);
          for (var d = -reach; d <= reach; d++) {
            var q = at + d;
            if (round) { q = ((q % M) + M) % M; } else if (q < 0 || q >= M) { continue; }
            var far = d / (width * M);
            st.v[q] -= amount * Math.exp(-far * far);
          }
        }
        function froth(u, amount) { var q = col(u); st.foam[q] = Math.min(1.6, st.foam[q] + amount); }
        // Spray: drops of water thrown up from u. spread: how far sideways they go; lift: how fast up.
        function spray(r, u, y, n, spread, lift, size) {
          for (var s = 0; s < n; s++) {
            var side = (s % 2 ? 1 : -1) * (0.25 + r() * 0.75);
            st.bits.push({ u: u + side * 0.012, y: y + 0.01, vu: side * spread, vy: lift * (0.6 + r() * 0.55), rad: size * (0.8 + r() * 0.5), air: 1, age: 0 });
          }
        }
        function land(b, y) {
          var r = b.r, amount = 0.62 * b.size * power, width = 0.026 + 0.012 * b.size, lift = 1.2 * Math.sqrt(power);
          st.bits.push({ u: b.u, y: y, vu: 0, vy: 0, rad: 0.03, air: 2, age: 0, big: 0.05 + 0.05 * b.size * Math.min(1.3, power) });      // the flash where it lands
          if (b.kind === 3 && !b.hit) {                     // a skip: it touches, throws a little spray, and is off again
            b.hit = 1; b.y = y + 0.005; b.vy = 0.5 + 0.2 * power; b.vu = b.drift;
            push(b.u, amount * 0.5, width); froth(b.u, 0.35); spray(r, b.u, y, 3, 0.08, 0.45 * lift, 0.028);
            return;
          }
          b.on = 0;
          if (b.kind === 1) {                               // a crown: spray thrown out to both sides
            push(b.u, amount * 1.3, width); froth(b.u, 0.9 * b.size);
            spray(r, b.u, y, 8 + Math.floor(4 * power), 0.06 + 0.16 * lift, 0.75 * lift, 0.03);
          } else if (b.kind === 2) {                        // a jet: a deep push, and a column shooting up as it closes
            push(b.u, amount * 1.8, width * 1.4); froth(b.u, 0.7 * b.size); spray(r, b.u, y, 4, 0.2 * lift, 0.4 * lift, 0.028);
            st.later.push({ at: st.time + 0.22, u: b.u, size: b.size, r: r });
          } else if (b.kind === 4) {                        // it sinks, slowing, and lets bubbles go
            push(b.u, amount * 0.9, width); froth(b.u, 0.5); spray(r, b.u, y, 3, 0.07, 0.4 * lift, 0.026);
            b.on = 2; b.vy = -0.2; b.age = 0; b.puff = 0.12;
          } else {                                          // a plop (and the end of a skip)
            push(b.u, amount * (b.hit ? 0.7 : 1), width); froth(b.u, 0.5 * b.size); spray(r, b.u, y, 4, 0.07, 0.45 * lift, 0.026);
          }
        }
        st.step = function (dt) {
          var before = st.time % secs, now, b, p, q, s;
          st.time += dt; now = st.time % secs;
          for (q = 0; q < balls.length; q++) {
            b = balls[q];
            // let go of from above the top when its moment in the loop comes round
            if (now >= before ? (b.T > before && b.T <= now) : (b.T > before || b.T <= now)) {
              b.on = 1; b.y = 1.12; b.vy = -0.15; b.u = b.u0; b.vu = 0; b.hit = 0; b.r = lcg(b.seed);
            }
            if (b.on === 1) {
              b.vy -= G * dt; b.y += b.vy * dt; b.u += b.vu * dt;
              if (!round) { b.u = clamp(b.u); }
              s = surface(b.u);
              if (b.y <= s && b.vy < 0) { land(b, s); }
            } else if (b.on === 2) {                        // under the water
              b.age += dt; b.vy *= Math.exp(-1.4 * dt); b.y += b.vy * dt; b.puff -= dt;
              if (b.puff <= 0 && b.age < 1.3) { b.puff = 0.2; st.bits.push({ u: b.u + (b.r() - 0.5) * 0.02, y: b.y, vu: (b.r() - 0.5) * 0.03, vy: 0.2 + b.r() * 0.08, rad: 0.016 + b.r() * 0.008, air: 0, age: 0 }); }
              if (b.age > 1.7 || b.y < 0.01) { b.on = 0; }
            }
          }
          for (q = st.later.length - 1; q >= 0; q--) {     // the jets that are due
            p = st.later[q];
            if (st.time >= p.at) {
              st.later.splice(q, 1);
              push(p.u, -0.22 * p.size * power, 0.02); froth(p.u, 0.8);
              for (s = 0; s < 5; s++) { st.bits.push({ u: p.u + (p.r() - 0.5) * 0.01, y: surface(p.u) + 0.01 + s * 0.012, vu: (p.r() - 0.5) * 0.04, vy: (0.8 + s * 0.12) * Math.sqrt(power), rad: 0.034 - s * 0.003, air: 1, age: 0 }); }
            }
          }
          for (q = st.bits.length - 1; q >= 0; q--) {      // spray falls back in; bubbles rise and burst
            p = st.bits[q]; p.age += dt; p.u += p.vu * dt;
            if (!round) { p.u = clamp(p.u); }
            if (p.air === 2) { if (p.age > 0.32) { st.bits.splice(q, 1); } continue; }      // a flash: it only fades
            if (p.air) {
              p.vy -= G * dt; p.y += p.vy * dt;
              if (p.vy < 0 && p.y <= surface(p.u)) { push(p.u, 2.2 * p.rad * power, 0.016); froth(p.u, 0.18); st.bits.splice(q, 1); }
            } else {
              p.y += p.vy * dt;
              if (p.y >= surface(p.u)) { push(p.u, -1.6 * p.rad, 0.014); froth(p.u, 0.25); st.bits.splice(q, 1); }
            }
          }
          // the water itself: each column pulled level, and towards its neighbors
          var half = dt / 2, wave = 0.33 * 0.33 * M * M, ease = Math.exp(-(1.1 - 0.05 * x.p.splash) * half), h = st.h, v = st.v;
          for (s = 0; s < 2; s++) {
            for (q = 0; q < M; q++) {
              var left = q ? h[q - 1] : round ? h[M - 1] : h[0], right = q < M - 1 ? h[q + 1] : round ? h[0] : h[M - 1];
              v[q] = (v[q] + (wave * (left + right - 2 * h[q]) - 5 * h[q]) * half) * ease;
            }
            for (q = 0; q < M; q++) { h[q] += v[q] * half; if (h[q] < -level * 0.8) { h[q] = -level * 0.8; } else if (h[q] > 0.35) { h[q] = 0.35; } }
          }
          var fade = Math.exp(-1.8 * dt);
          for (q = 0; q < M; q++) { st.foam[q] = Math.min(1.6, st.foam[q] * fade + Math.abs(v[q]) * 1.2 * dt); }
        };
        st.run = function (seconds) { while (seconds > 1e-9) { var d = Math.min(seconds, 1 / 24); st.step(d); seconds -= d; } };
        st.run(secs * 2);
        return st;
      },
      frame: function (c, x, t) {
        var st = x.st, secs = Math.max(1, c.seconds), q, b, p, n = 0;
        if (st.last >= 0) { st.run(frac(t - st.last + 1) * secs); }
        st.last = t;
        // what is to be drawn besides the water: where, how big, how strong, and which color (0 ball, 1 foam)
        var want = (st.balls.length * 3 + st.bits.length) * 5;
        if (st.shown.length < want) { st.shown = new Float32Array(want + 50); }
        var S = st.shown;
        for (q = 0; q < st.balls.length; q++) {
          b = st.balls[q];
          if (!b.on) { continue; }
          var rad = 0.05 * b.size, dim = b.on === 2 ? Math.max(0, 1 - b.age / 1.7) * 0.7 : 1;
          S[n++] = b.u; S[n++] = b.y; S[n++] = rad; S[n++] = dim; S[n++] = 0;
          if (b.on === 1 && b.vy < 0) {                     // a short streak behind it as it falls
            S[n++] = b.u; S[n++] = b.y - b.vy * 0.05; S[n++] = rad * 0.8; S[n++] = 0.45; S[n++] = 0;
            S[n++] = b.u; S[n++] = b.y - b.vy * 0.1; S[n++] = rad * 0.6; S[n++] = 0.2; S[n++] = 0;
          }
        }
        for (q = 0; q < st.bits.length; q++) {
          p = st.bits[q];
          if (p.air === 2) { var grown = p.age / 0.32; S[n++] = p.u; S[n++] = p.y + 0.01; S[n++] = p.rad + (p.big - p.rad) * grown; S[n++] = 1 - grown; S[n++] = 1; continue; }
          S[n++] = p.u; S[n++] = p.y; S[n++] = p.rad; S[n++] = p.air ? 0.95 : Math.min(0.75, p.age * 4); S[n++] = 1;
        }
        st.count = n;
      },
      led: function (c, x, t, i, o) {
        var st = x.st, M = st.M, u = c.U[i], y = c.V[i], pos = u * M - 0.5, k0 = Math.floor(pos), f = pos - k0, k1 = k0 + 1;
        if (st.round) { k0 = ((k0 % M) + M) % M; k1 = ((k1 % M) + M) % M; } else { k0 = k0 < 0 ? 0 : k0 >= M ? M - 1 : k0; k1 = k1 < 0 ? 0 : k1 >= M ? M - 1 : k1; }
        var top = st.level + st.h[k0] + (st.h[k1] - st.h[k0]) * f, foam = st.foam[k0] + (st.foam[k1] - st.foam[k0]) * f;
        var r = 0, g = 0, b = 0, cover = 0, wet = y <= top, w = x.c.a, fo = x.c.c, S = st.shown, q;
        if (wet) {
          var deep = top - y, body = 1 - 0.74 * clamp(deep / Math.max(0.06, st.level));      // darker further down
          var skin = Math.exp(-deep * deep / 0.0022) * Math.min(1, 0.38 + foam * 1.2);            // the bright line of the surface, brighter where it froths
          r = w[0] * body; g = w[1] * body; b = w[2] * body;
          r += (fo[0] - r) * skin; g += (fo[1] - g) * skin; b += (fo[2] - b) * skin;
          cover = 1;
        }
        // balls, spray and bubbles. (wide: a step round the lights, measured in heights: less near the top of a cone)
        var wide = st.round ? TAU * Math.max(0.18, c.R[i]) * (c.wide || 0.36) : 0.9;
        for (q = 0; q < st.count; q += 5) {
          var dy = y - S[q + 1], rad = S[q + 2];
          if (dy > rad * 2.2 || dy < -rad * 2.2) { continue; }
          var du = u - S[q];
          if (st.round) { du = wrap(du); }
          var dx = du * wide, e = Math.exp(-(dx * dx + dy * dy) / (rad * rad)) * S[q + 3];
          if (e < 0.03) { continue; }
          var ink = S[q + 4] ? fo : x.c.b;
          if (wet) { r += (ink[0] - r) * e; g += (ink[1] - g) * e; b += (ink[2] - b) * e; }
          else if (e > cover) { r = ink[0]; g = ink[1]; b = ink[2]; cover = e; }
        }
        o[0] = r; o[1] = g; o[2] = b; o[3] = cover > 1 ? 1 : cover;
      } },

    { id: 'ripples', name: 'Ripples', about: 'Rings spreading out from drops landing at random.', group: 'Nature',
      colors: [C('a', 'Rings', '#7af0ff')],
      params: [S('count', 'Drops', 2, 16, 7), S('reach', 'How far they travel', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(500 + x.k * 41), drops = [];
        for (var k = 0; k < x.p.count; k++) { var at = Math.floor(r() * c.n); drops.push({ x: c.PX[at], y: c.PY[at], z: c.PZ[at], T: (k + r() * 0.85) / x.p.count }); }
        return { drops: drops, life: Math.min(1.4 + x.p.reach * 0.3, c.seconds), rad: new Float32Array(x.p.count), amp: new Float32Array(x.p.count) };
      },
      frame: function (c, x, t) {
        for (var k = 0; k < x.st.drops.length; k++) {
          var age = frac(t - x.st.drops[k].T) * c.seconds;
          x.st.rad[k] = 0.36 * age; x.st.amp[k] = age < x.st.life ? Math.pow(1 - age / x.st.life, 1.4) : 0;
        }
      },
      led: function (c, x, t, i, o) {
        var sum = 0;
        for (var k = 0; k < x.st.drops.length; k++) {
          if (!x.st.amp[k]) { continue; }
          var d = x.st.drops[k], dx = c.PX[i] - d.x, dy = c.PY[i] - d.y, dz = c.PZ[i] - d.z, e = Math.sqrt(dx * dx + dy * dy + dz * dz) - x.st.rad[k];
          if (e > 0.15 || e < -0.3) { continue; }
          sum += (Math.exp(-(e * e) / 0.0022) + 0.5 * Math.exp(-Math.pow(e + 0.11, 2) / 0.0022)) * x.st.amp[k] * 1.6;
        }
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = clamp(sum);
      } },

    { id: 'blobs', name: 'Lava blobs', about: 'Slow glowing blobs drifting about, like a lava lamp.', group: 'Nature',
      colors: [C('a', 'Core', '#ffc400'), C('b', 'Glow', '#ff2a00')],
      params: [S('count', 'Blobs', 2, 12, 7), S('size', 'Size', 1, 10, 5), S('speed', 'Speed', 1, 10, 4)],
      prep: function (c, x) {
        var r = lcg(600 + x.k * 67), b = [], n = x.p.count, base = 0.07 + x.p.size * 0.01, slow = Math.max(1, Math.round(c.seconds * x.p.speed / 60));
        for (var k = 0; k < n; k++) { b.push({ ph: r(), q: r(), w: r(), ny: slow * (1 + (k % 2)), nx: slow * ((k % 3) - 1), a0: r(), rad: 0.55 + 0.45 * r(), s: base * (0.75 + 0.55 * r()) }); }
        return { b: b, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), s: new Float32Array(n) };
      },
      frame: function (c, x, t) {
        for (var k = 0; k < x.st.b.length; k++) {
          var q = x.st.b[k], up = 0.5 - 0.5 * Math.cos(TAU * (q.ny * t + q.ph)), size = q.s * (1 + 0.2 * Math.sin(TAU * (2 * t + q.w)));
          if (c.shape === 'cone') {
            var out = q.rad * (c.wide || 0.4) * (1.05 - 0.55 * up), ang = TAU * (q.a0 + q.nx * t);
            x.st.x[k] = out * Math.cos(ang); x.st.z[k] = out * Math.sin(ang); x.st.y[k] = 0.04 + 0.95 * up; size *= 0.75 + 0.85 * (1 - up);
          } else {
            x.st.x[k] = 0.42 * Math.sin(TAU * ((q.nx || 1) * t + q.a0)); x.st.y[k] = 0.05 + 0.9 * up; x.st.z[k] = 0.3 * Math.sin(TAU * (q.ny * t + q.q));
          }
          x.st.s[k] = size * size;
        }
      },
      led: function (c, x, t, i, o) {
        var field = 0;
        for (var k = 0; k < x.st.b.length; k++) { var dx = c.PX[i] - x.st.x[k], dy = c.PY[i] - x.st.y[k], dz = c.PZ[i] - x.st.z[k]; field += x.st.s[k] / (dx * dx + dy * dy + dz * dz + 0.0006); }
        mix(o, x.c.b, x.c.a, smooth(1.9, 4.5, field), smooth(0.8, 1.9, field));
      } },

    // ---------- twenty more kinds (added 5 Dec 2026) ----------

    { id: 'plasma', name: 'Plasma', about: 'Two colors flowing into each other in soft, shifting shapes.', group: 'Color',
      colors: [C('a', 'First', '#ff2aa0'), C('b', 'Second', '#2a5cff')],
      params: [S('scale', 'Detail', 1, 8, 3), S('speed', 'Speed', 0, 10, 4), S('contrast', 'Contrast', 0, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 8), k: Math.max(1, Math.round(x.p.scale)), edge: 0.45 - x.p.contrast * 0.04 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, v = Math.sin(TAU * (c.U[i] * s.k + t * s.cyc)) + Math.sin(TAU * (c.V[i] * s.k * 0.8 - t * s.cyc)) + Math.sin(TAU * (c.U[i] * s.k + c.V[i] * s.k * 0.6 + t * s.cyc * 2));
        mix(o, x.c.a, x.c.b, smooth(s.edge, 1 - s.edge, 0.5 + v / 6), 1);
      } },

    { id: 'tricolor', name: 'Three colors', about: 'Three bands of color, like a flag, still or moving.', group: 'Color',
      colors: [C('a', 'First', '#0a3cff'), C('b', 'Second', '#ffffff'), C('c', 'Third', '#ff0014')],
      params: [O('way', 'Direction', WAYS, 0), S('repeat', 'Repeats', 1, 4, 1), S('soft', 'Soft edges', 0, 10, 2), S('speed', 'Speed', 0, 10, 0)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), w: 0.02 + x.p.soft * 0.04, list: [x.c.a, x.c.b, x.c.c] }; },
      led: function (c, x, t, i, o) {
        var p = frac(coord(c, x.p.way, i) * 0.9999 * x.p.repeat - t * x.st.cyc) * 3, k = Math.floor(p), f = p - k;
        var still = x.st.cyc === 0 && x.p.repeat === 1 && k === 2 && x.p.way !== 1;         // the last band has no next one to melt into
        mix(o, x.st.list[k], x.st.list[(k + 1) % 3], still ? 0 : smooth(1 - x.st.w, 1, f), 1);
      } },

    { id: 'colorcycle', name: 'Color cycle', about: 'Everything changes color together, slowly or quickly.', group: 'Color',
      colors: [C('a', 'From', '#ff0014'), C('b', 'To', '#00c040')],
      params: [O('mode', 'Goes', ['Between the two colors', 'Through the whole rainbow'], 0), S('speed', 'Speed', 1, 10, 4), S('spread', 'Differs up the lights', 0, 4, 0, 0.5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6) }; },
      led: function (c, x, t, i, o) {
        var ph = t * x.st.cyc + c.V[i] * x.p.spread * 0.25;
        if (x.p.mode === 1) { hsv(ph, 1, 1, o); o[3] = 1; } else { mix(o, x.c.a, x.c.b, 0.5 - 0.5 * Math.cos(TAU * ph), 1); }
      } },

    { id: 'checker', name: 'Checkerboard', about: 'Squares of two colors, drifting round.', group: 'Pattern',
      colors: [C('a', 'Squares', '#ffffff'), C('b', 'Between', '#101010')],
      params: [S('count', 'Squares round', 2, 16, 8), S('rows', 'Rows', 2, 14, 6), S('speed', 'Speed', 0, 10, 2), T('clear', 'Only draw the squares (see through between)', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 10), n: 2 * Math.max(1, Math.round(x.p.count / 2)) }; },
      led: function (c, x, t, i, o) {
        var on = (Math.floor(c.U[i] * x.st.n - t * x.st.cyc * 2) + Math.floor(c.V[i] * 0.9999 * x.p.rows)) % 2 !== 0;
        mix(o, x.c.b, x.c.a, on ? 1 : 0, on || !x.p.clear ? 1 : 0);
      } },

    { id: 'diamonds', name: 'Diamonds', about: 'A harlequin pattern of diamonds.', group: 'Pattern',
      colors: [C('a', 'Diamonds', '#ffc21a'), C('b', 'Between', '#7a0c2e')],
      params: [S('count', 'Diamonds round', 2, 14, 6), S('rows', 'Rows', 2, 12, 5), S('soft', 'Soft edges', 0, 10, 2), S('speed', 'Speed', 0, 10, 2), T('clear', 'Only draw the diamonds (see through between)', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 10), n: Math.max(1, Math.round(x.p.count)), w: 0.01 + x.p.soft * 0.02 }; },
      led: function (c, x, t, i, o) {
        var d = Math.abs(frac(c.U[i] * x.st.n - t * x.st.cyc) - 0.5) + Math.abs(frac(c.V[i] * x.p.rows) - 0.5);
        var e = 1 - smooth(0.42 - x.st.w, 0.42 + x.st.w, d);
        mix(o, x.c.b, x.c.a, e, x.p.clear ? e : 1);
      } },

    { id: 'zigzag', name: 'Zigzag', about: 'Chevron bands, like a knitted jumper, climbing or still.', group: 'Pattern',
      colors: [C('a', 'Band', '#ff0014'), C('b', 'Between', '#fff4ec')],
      params: [S('count', 'Bands', 1, 10, 4), S('teeth', 'Points round', 2, 14, 6), S('depth', 'How pointed', 1, 10, 5), S('speed', 'Speed', 0, 10, 3), T('clear', 'Only draw the bands (see through between)', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 5), n: Math.max(1, Math.round(x.p.teeth)) }; },
      led: function (c, x, t, i, o) {
        var e = smooth(0.42, 0.58, 0.5 + 0.5 * Math.sin(TAU * (c.V[i] * x.p.count + x.p.depth * 0.08 * tri(c.U[i] * x.st.n) - t * x.st.cyc)));
        mix(o, x.c.b, x.c.a, e, x.p.clear ? e : 1);
      } },

    { id: 'rings', name: 'Rings', about: 'Thin rings of light travelling through, one after another.', group: 'Pattern',
      colors: [C('a', 'Rings', '#ffffff')],
      params: [S('count', 'Rings', 1, 12, 4), S('thick', 'Thickness', 1, 10, 3), O('way', 'Travel', WAYS, 0), S('speed', 'Speed', 0, 10, 4), O('dir', 'Moves', ['Forwards', 'Backwards'], 0)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 5) * (x.p.dir ? -1 : 1), w: 0.03 + x.p.thick * 0.03 }; },
      led: function (c, x, t, i, o) {
        var d = Math.abs(frac(coord(c, x.p.way, i) * x.p.count - t * x.st.cyc) - 0.5);
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = 1 - smooth(x.st.w * 0.4, x.st.w, d);
      } },

    { id: 'helix', name: 'Helix', about: 'Two strands winding round each other.', group: 'Pattern',
      colors: [C('a', 'One strand', '#00e0ff'), C('b', 'The other', '#ff2aa0')],
      params: [S('turns', 'Turns', 1, 6, 2), S('width', 'Thickness', 1, 10, 4), S('speed', 'Speed', 0, 10, 4), T('cross', 'The strands cross each other', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), w: 0.02 + x.p.width * 0.012, k: Math.round(x.p.turns) }; },
      led: function (c, x, t, i, o) {
        var s = x.st, d1 = wrap(c.U[i] - s.k * c.V[i] - t * s.cyc) / s.w, d2 = (x.p.cross ? wrap(c.U[i] + s.k * c.V[i] + t * s.cyc) : wrap(c.U[i] - s.k * c.V[i] - t * s.cyc - 0.5)) / s.w;
        var e1 = Math.exp(-d1 * d1), e2 = Math.exp(-d2 * d2);
        mix(o, x.c.b, x.c.a, e1 / (e1 + e2 + 1e-6), Math.max(e1, e2));
      } },

    { id: 'plaid', name: 'Tartan', about: 'Bands crossing each other, like a tartan rug.', group: 'Pattern',
      colors: [C('a', 'Upright bands', '#00a030'), C('b', 'Level bands', '#ff0014')],
      params: [S('count', 'Bands', 2, 10, 4), S('width', 'Width', 1, 10, 5), S('speed', 'Speed', 0, 10, 0)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 8), w: 0.06 + x.p.width * 0.03, n: Math.round(x.p.count) }; },
      led: function (c, x, t, i, o) {
        var w = x.st.w, eu = 1 - smooth(w, w + 0.07, Math.abs(frac(c.U[i] * x.st.n) - 0.5)), ev = 1 - smooth(w, w + 0.07, Math.abs(frac(c.V[i] * x.st.n - t * x.st.cyc) - 0.5));
        o[0] = clamp(x.c.a[0] * eu + x.c.b[0] * ev); o[1] = clamp(x.c.a[1] * eu + x.c.b[1] * ev); o[2] = clamp(x.c.a[2] * eu + x.c.b[2] * ev); o[3] = Math.max(eu, ev);
      } },

    { id: 'bulbs', name: 'Colored bulbs', about: 'Old-fashioned bulbs in four colors along the string.', group: 'Pattern',
      colors: [C('a', 'First', '#ff1a1a'), C('b', 'Second', '#12c43a'), C('c', 'Third', '#ffc21a'), C('d', 'Fourth', '#1a5cff')],
      params: [S('every', 'A bulb every', 1, 8, 1), S('twinkle', 'Twinkle', 0, 10, 3), S('speed', 'Speed', 1, 10, 4), T('march', 'The colors march along', false)],
      prep: function (c, x) {
        var r = lcg(1200 + x.k * 13), ph = new Float32Array(c.n), rate = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) { ph[i] = r(); rate[i] = Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (1 + 2 * r())))); }
        return { ph: ph, rate: rate, steps: 4 * cycles(c, x.p.speed, 6), list: [x.c.a, x.c.b, x.c.c, x.c.d], every: Math.round(x.p.every) };
      },
      led: function (c, x, t, i, o) {
        var s = x.st;
        if (i % s.every) { o[3] = 0; return; }
        var col = s.list[(Math.floor(i / s.every) + (x.p.march ? Math.floor(t * s.steps) : 0)) % 4];
        o[0] = col[0]; o[1] = col[1]; o[2] = col[2];
        o[3] = 1 - x.p.twinkle * 0.08 * (0.5 + 0.5 * Math.sin(TAU * (t * s.rate[i] + s.ph[i])));
      } },

    { id: 'shimmer', name: 'Shimmer', about: 'Every light wavering a little on its own, like candle flames.', group: 'Movement',
      colors: [C('a', 'Color', '#ffb060')],
      params: [S('depth', 'How much', 1, 10, 5), S('speed', 'Speed', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(1300 + x.k * 29), ph = new Float32Array(c.n), q = new Float32Array(c.n), rate = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) { ph[i] = r(); q[i] = r(); rate[i] = Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (0.5 + r())))); }
        return { ph: ph, q: q, rate: rate };
      },
      led: function (c, x, t, i, o) {
        var s = x.st, v = 0.5 + 0.3 * Math.sin(TAU * (t * s.rate[i] + s.ph[i])) + 0.2 * Math.sin(TAU * (t * s.rate[i] * 3 + s.q[i]));
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = 1 - x.p.depth * 0.09 * v;
      } },

    { id: 'confetti', name: 'Confetti', about: 'Lights popping on in four colors, here and there.', group: 'Movement',
      colors: [C('a', 'First', '#ff2aa0'), C('b', 'Second', '#ffd21a'), C('c', 'Third', '#1ad0ff'), C('d', 'Fourth', '#5cff3a')],
      params: [S('amount', 'How many', 1, 10, 5), S('speed', 'Speed', 1, 10, 5), S('sharp', 'How briefly', 1, 10, 4)],
      prep: function (c, x) {
        var r = lcg(1400 + x.k * 37), on = new Uint8Array(c.n), ph = new Float32Array(c.n), rate = new Float32Array(c.n);
        for (var i = 0; i < c.n; i++) { on[i] = r() < x.p.amount * 0.09 ? 1 + Math.floor(r() * 4) : 0; ph[i] = r(); rate[i] = Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (1.5 + 3 * r())))); }
        return { on: on, ph: ph, rate: rate, list: [x.c.a, x.c.b, x.c.c, x.c.d], pw: 1 + x.p.sharp * 1.5 };
      },
      led: function (c, x, t, i, o) {
        var s = x.st;
        if (!s.on[i]) { o[3] = 0; return; }
        var col = s.list[s.on[i] - 1];
        o[0] = col[0]; o[1] = col[1]; o[2] = col[2]; o[3] = Math.pow(Math.max(0, Math.sin(TAU * (t * s.rate[i] + s.ph[i]))), s.pw);
      } },

    { id: 'wave', name: 'Wave', about: 'A rolling wave line, or a sea that rises and falls.', group: 'Movement',
      colors: [C('a', 'Wave', '#2ad4ff')],
      params: [S('waves', 'Crests', 1, 6, 2), S('height', 'Height', 1, 10, 5), S('level', 'How high up', 0, 10, 5), S('thick', 'Thickness', 1, 10, 4), S('speed', 'Speed', 0, 10, 4), T('fill', 'Fill everything below the line', false)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), n: Math.round(x.p.waves), amp: x.p.height * 0.03, w: 0.02 + x.p.thick * 0.012 }; },
      led: function (c, x, t, i, o) {
        var d = c.V[i] - (x.p.level * 0.1 + x.st.amp * Math.sin(TAU * (c.U[i] * x.st.n - t * x.st.cyc)));
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2];
        o[3] = x.p.fill ? 1 - smooth(-x.st.w, x.st.w, d) : Math.exp(-(d * d) / (x.st.w * x.st.w));
      } },

    { id: 'scanner', name: 'Scanner', about: 'A bar of light going back and forth.', group: 'Movement',
      colors: [C('a', 'Light', '#ff1a1a')],
      params: [O('way', 'Goes', ['Up and down', 'Side to side', 'Along the string'], 0), S('width', 'Width', 1, 10, 4), S('speed', 'Speed', 1, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 4), w: 0.02 + x.p.width * 0.02 }; },
      led: function (c, x, t, i, o) {
        var d = (x.p.way === 1 ? c.U[i] : x.p.way === 2 ? c.S[i] : c.V[i]) - (0.5 - 0.5 * Math.cos(TAU * t * x.st.cyc));
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = Math.exp(-(d * d) / (x.st.w * x.st.w));
      } },

    { id: 'heartbeat', name: 'Heartbeat', about: 'Two quick beats and a rest, over and over.', group: 'Movement',
      colors: [C('a', 'Color', '#ff1a3c')],
      params: [S('rate', 'How fast', 1, 10, 5), S('low', 'Glow between beats', 0, 10, 2), S('spread', 'Spreads from the middle', 0, 10, 3)],
      prep: function (c, x) { return { beats: Math.max(1, Math.round(c.seconds * (0.5 + x.p.rate * 0.12))) }; },
      led: function (c, x, t, i, o) {
        var p = frac(t * x.st.beats - c.R[i] * x.p.spread * 0.02), a = (p - 0.1) / 0.05, b = (p - 0.32) / 0.07;
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2];
        o[3] = x.p.low * 0.1 + (1 - x.p.low * 0.1) * clamp(Math.exp(-a * a) + 0.7 * Math.exp(-b * b));
      } },

    { id: 'fill', name: 'Fill and drain', about: 'Color rising to fill the lights, holding, then draining away.', group: 'Movement',
      colors: [C('a', 'Color', '#ffb000')],
      params: [O('way', 'Fills', ['From the bottom', 'From the top', 'From the middle', 'Along the string'], 0), S('times', 'Times per loop', 1, 6, 1), S('soft', 'Soft edge', 0, 10, 4)],
      prep: function (c, x) { return { w: 0.01 + x.p.soft * 0.02, n: Math.round(x.p.times) }; },
      led: function (c, x, t, i, o) {
        var p = frac(t * x.st.n), level = Math.min(smooth(0, 0.4, p), 1 - smooth(0.6, 1, p)) * (1 + 2 * x.st.w) - x.st.w;
        var at = x.p.way === 1 ? 1 - c.V[i] : x.p.way === 2 ? c.R[i] : x.p.way === 3 ? c.S[i] : c.V[i];
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = 1 - smooth(level - x.st.w, level + x.st.w, at);
      } },

    { id: 'orbit', name: 'Orbiting lights', about: 'Balls of light circling round at different heights.', group: 'Movement',
      colors: [C('a', 'Some', '#ffffff'), C('b', 'The others', '#ffc21a')],
      params: [S('count', 'How many', 1, 10, 5), S('size', 'Size', 1, 10, 5), S('speed', 'Speed', 1, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 6), n: Math.round(x.p.count), r: 0.035 + x.p.size * 0.012, u: new Float32Array(10), v: new Float32Array(10) }; },
      frame: function (c, x, t) {
        for (var k = 0; k < x.st.n; k++) {
          x.st.u[k] = frac(k * 0.37 + t * x.st.cyc * (k % 2 ? -1 : 1) * (1 + (k % 3)));
          x.st.v[k] = (k + 0.5) / x.st.n + 0.04 * Math.sin(TAU * (t * 2 + k * 0.3));
        }
      },
      led: function (c, x, t, i, o) {
        var best = 0, which = 0, s = x.st;
        for (var k = 0; k < s.n; k++) {
          var du = wrap(c.U[i] - s.u[k]) * (0.35 + 0.65 * (1 - c.V[i])), dv = c.V[i] - s.v[k], e = Math.exp(-(du * du + dv * dv) / (s.r * s.r));
          if (e > best) { best = e; which = k; }
        }
        mix(o, x.c.a, x.c.b, which % 2, best);
      } },

    { id: 'rain', name: 'Rain', about: 'Fast streaks falling, like a downpour.', group: 'Nature',
      colors: [C('a', 'Drops', '#7ab8ff')],
      params: [S('amount', 'How heavy', 1, 10, 6), S('speed', 'Speed', 1, 10, 6), S('length', 'Streak length', 1, 10, 5)],
      prep: function (c, x) {
        var r = lcg(1500 + x.k * 43), K = 48, sp = [], off = [], on = [];
        for (var k = 0; k < K; k++) { sp.push(Math.max(1, Math.round(c.seconds * x.p.speed / (5 * (0.6 + 0.8 * r()))))); off.push(r()); on.push(r() < 0.2 + x.p.amount * 0.08 ? 1 : 0); }
        return { K: K, sp: sp, off: off, on: on, pw: 2 + (10 - x.p.length) * 1.4 };
      },
      led: function (c, x, t, i, o) {
        var k = Math.floor(frac(c.U[i]) * x.st.K) % x.st.K;
        if (!x.st.on[k]) { o[3] = 0; return; }
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = Math.pow(frac(x.st.off[k] - c.V[i] * 1.6 - t * x.st.sp[k]), x.st.pw);
      } },

    { id: 'lightning', name: 'Lightning', about: 'Sudden flashes of a storm, a few each loop.', group: 'Nature',
      colors: [C('a', 'Flash', '#dfe8ff')],
      params: [S('strikes', 'Strikes per loop', 1, 8, 3), S('reach', 'How much lights up', 1, 10, 6)],
      prep: function (c, x) {
        var r = lcg(1600 + x.k * 47), list = [], n = Math.round(x.p.strikes);
        for (var k = 0; k < n; k++) { list.push({ at: (k + 0.15 + 0.7 * r()) / n, u: r(), second: 0.09 + 0.08 * r(), third: r() < 0.5 ? 0.24 + 0.1 * r() : 9 }); }
        return { list: list, power: 0, u: 0, wide: 0.08 + x.p.reach * 0.05 };
      },
      frame: function (c, x, t) {
        var s = x.st, flash = function (age, when, strength) { var d = age - when; return d < 0 ? 0 : strength * Math.exp(-d / 0.05); };
        s.power = 0;
        for (var k = 0; k < s.list.length; k++) {
          var q = s.list[k], age = frac(t - q.at) * c.seconds;              // seconds since this strike
          if (age > 1.2) { continue; }
          var p = Math.max(flash(age, 0, 1), flash(age, q.second, 0.75), flash(age, q.third, 0.5));
          if (p > s.power) { s.power = p; s.u = q.u; }
        }
      },
      led: function (c, x, t, i, o) {
        if (x.st.power < 0.01) { o[3] = 0; return; }
        var d = wrap(c.U[i] - x.st.u) / x.st.wide;
        o[0] = x.c.a[0]; o[1] = x.c.a[1]; o[2] = x.c.a[2]; o[3] = clamp(x.st.power * (0.25 + 0.75 * Math.exp(-d * d)));
      } },

    { id: 'fireworks', name: 'Fireworks', about: 'Bursts opening out and fading, in two colors.', group: 'Nature',
      colors: [C('a', 'Some bursts', '#ffd21a'), C('b', 'The others', '#ff2aa0')],
      params: [S('bursts', 'Bursts per loop', 1, 12, 6), S('size', 'Size', 1, 10, 5), S('glitter', 'Glitter', 0, 10, 5)],
      prep: function (c, x) {
        var r = lcg(1700 + x.k * 53), list = [], n = Math.round(x.p.bursts), dust = new Float32Array(c.n);
        for (var k = 0; k < n; k++) { var at = Math.floor(r() * c.n); list.push({ x: c.PX[at], y: c.PY[at], z: c.PZ[at], T: (k + 0.8 * r()) / n, col: k % 2 }); }
        for (var i = 0; i < c.n; i++) { dust[i] = r(); }
        return { list: list, rad: new Float32Array(n), amp: new Float32Array(n), dust: dust, big: 0.12 + x.p.size * 0.035 };
      },
      frame: function (c, x, t) {
        for (var k = 0; k < x.st.list.length; k++) {
          var age = frac(t - x.st.list[k].T) * c.seconds;
          x.st.rad[k] = x.st.big * (1 - Math.exp(-age * 2.5));
          x.st.amp[k] = age < 2.2 ? Math.pow(1 - age / 2.2, 1.3) : 0;
        }
      },
      led: function (c, x, t, i, o) {
        var s = x.st, best = 0, which = 0;
        for (var k = 0; k < s.list.length; k++) {
          if (!s.amp[k]) { continue; }
          var q = s.list[k], dx = c.PX[i] - q.x, dy = c.PY[i] - q.y, dz = c.PZ[i] - q.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > s.rad[k] + 0.08) { continue; }
          var e = (0.35 + 0.65 * Math.exp(-Math.pow((d - s.rad[k]) / 0.05, 2))) * s.amp[k];
          if (e > best) { best = e; which = q.col; }
        }
        if (x.p.glitter > 0 && best > 0) { best *= 1 - x.p.glitter * 0.07 * (Math.sin(TAU * (s.dust[i] + t * Math.round(20 + 30 * s.dust[i]))) > 0 ? 1 : 0); }
        mix(o, x.c.a, x.c.b, which, clamp(best));
      } },

    // ---------- eight flowing kinds (added December 2026) ----------
    // Slow, steady movement with no hard edges. Everything that moves goes round a whole number of times in a
    // loop, so each one joins up with itself however long the loop is.

    { id: 'aurora', name: 'Aurora', about: 'Curtains of light hanging and swaying, like the northern lights.', group: 'Nature',
      colors: [C('a', 'Low', '#2aff8a'), C('b', 'Middle', '#2ad4ff'), C('c', 'High', '#a04aff')],
      params: [S('curtains', 'Curtains', 1, 6, 3), S('reach', 'How high', 1, 10, 7), S('speed', 'Speed', 0, 10, 3), S('rays', 'Rays', 0, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 10), k: Math.max(1, Math.round(x.p.curtains)), top: 0.25 + x.p.reach * 0.075, rays: x.p.rays * 0.06 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, u = c.U[i], v = c.V[i], a = TAU * s.cyc * t;
        var fold = 0.5 * Math.sin(TAU * u * s.k + a) + 0.3 * Math.sin(TAU * u * (s.k + 1) - 2 * a + 1.9) + 0.2 * Math.sin(TAU * u * (2 * s.k + 1) + 3 * a + 4.4);
        var lift = 0.5 * Math.sin(TAU * u * s.k - a + 2.6) + 0.5 * Math.sin(TAU * u * (s.k + 2) + 2 * a + 0.7);
        var lo = 0.12 + 0.1 * fold, hi = s.top + 0.16 * lift;
        var body = smooth(lo - 0.08, lo + 0.1, v) * (1 - smooth(hi - 0.3, hi + 0.04, v));
        var ray = 1 - s.rays + s.rays * (0.5 + 0.5 * Math.sin(TAU * u * s.k * 7 + fold * 1.4 + a));      // the upright streaks in a curtain
        mix3(o, x.c.a, x.c.b, x.c.c, clamp((v - lo) / Math.max(0.05, hi - lo)), body * ray);
      } },

    { id: 'silk', name: 'Silk', about: 'Soft folds of two colors sliding over each other, with a sheen.', group: 'Color',
      colors: [C('a', 'First', '#b3001e'), C('b', 'Second', '#ff7a1a'), C('c', 'Sheen', '#ffe9c2')],
      params: [S('folds', 'Folds', 1, 6, 2), S('speed', 'Speed', 0, 10, 3), S('sheen', 'Sheen', 0, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 10), k: Math.max(1, Math.round(x.p.folds)), sh: x.p.sheen * 0.09 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, u = c.U[i], v = c.V[i], a = TAU * s.cyc * t;
        var w1 = Math.sin(TAU * u * s.k + 2.2 * Math.sin(TAU * v * 0.9 + a) + a);
        var w2 = Math.sin(TAU * (v * s.k * 0.8 + u * s.k) - 1.6 * Math.sin(TAU * u * s.k - a) - a + 1.3);
        mix(o, x.c.a, x.c.b, smooth(0.15, 0.85, 0.5 + 0.25 * (w1 + w2)), 1);
        var g = Math.sin(TAU * (u * s.k + v * 0.6) + 1.2 * w1 - 2 * a);                   // where a fold catches the light
        if (g > 0) { g = Math.pow(g, 8) * s.sh; o[0] += (x.c.c[0] - o[0]) * g; o[1] += (x.c.c[1] - o[1]) * g; o[2] += (x.c.c[2] - o[2]) * g; }
      } },

    { id: 'mist', name: 'Mist', about: 'Soft clouds of color drifting through, thick or thin.', group: 'Nature',
      colors: [C('a', 'Cloud', '#9ad0ff'), C('b', 'Shadow', '#3a4ab0')],
      params: [S('size', 'Size', 1, 10, 5), S('amount', 'How much', 1, 10, 6), S('speed', 'Speed', 0, 10, 3)],
      prep: function (c, x) {
        // Six waves crossing the space at different angles; each goes through a whole number of times in a loop.
        var r = lcg(900 + x.k * 53), w = [], f = 2.6 - x.p.size * 0.2, cyc = cycles(c, x.p.speed, 12), tot = 0, tot2 = 0;
        for (var k = 0; k < 6; k++) {
          var an = TAU * r(), lean = (r() - 0.5) * 1.6, fr = f * (0.7 + 0.5 * k), amp = 1 / (1 + 0.6 * k);
          w.push({ x: Math.cos(an) * Math.cos(lean) * fr, y: Math.sin(lean) * fr, z: Math.sin(an) * Math.cos(lean) * fr, n: cyc * (1 + (k % 3)) * (k % 2 ? -1 : 1), ph: r(), amp: amp });
          tot += amp; if (k >= 2) { tot2 += amp; }
        }
        return { w: w, tot: tot, tot2: tot2, thr: 0.78 - x.p.amount * 0.055 };
      },
      led: function (c, x, t, i, o) {
        var s = x.st, v = 0, v2 = 0;
        for (var k = 0; k < 6; k++) {
          var q = s.w[k], ph = TAU * (q.x * c.PX[i] + q.y * c.PY[i] + q.z * c.PZ[i] + q.n * t + q.ph);
          v += q.amp * Math.sin(ph);
          if (k >= 2) { v2 += q.amp * Math.sin(ph + 2.1); }
        }
        mix(o, x.c.b, x.c.a, smooth(0.3, 0.7, 0.5 + 0.5 * v2 / s.tot2), smooth(s.thr - 0.18, s.thr + 0.2, 0.5 + 0.5 * v / s.tot));
      } },

    { id: 'swirl', name: 'Swirl', about: 'Three colors stirred round and round, like paint in water.', group: 'Color',
      colors: [C('a', 'First', '#ff2aa0'), C('b', 'Second', '#2ad4ff'), C('c', 'Third', '#ffd21a')],
      params: [S('arms', 'Arms', 1, 6, 2), S('twist', 'Twist', 0, 10, 5), S('speed', 'Speed', 0, 10, 3), S('soft', 'Softness', 1, 10, 7)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 10), k: Math.max(1, Math.round(x.p.arms)), tw: x.p.twist * 0.22, edge: 0.5 - x.p.soft * 0.045 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, a = TAU * s.cyc * t, u = c.U[i], v = c.V[i];
        var p = frac(u * s.k + v * s.tw + 0.07 * Math.sin(TAU * v * 2 + a) + 0.05 * Math.sin(TAU * u * s.k * 2 - 2 * a) - s.cyc * t) * 3;
        var n = Math.floor(p), m = smooth(s.edge, 1 - s.edge, p - n);
        mix(o, n === 0 ? x.c.a : n === 1 ? x.c.b : x.c.c, n === 0 ? x.c.b : n === 1 ? x.c.c : x.c.a, m, 1);
      } },

    { id: 'caustics', name: 'Water light', about: 'The rippling net of light at the bottom of a pool.', group: 'Nature',
      colors: [C('a', 'Light', '#bff6ff'), C('b', 'Water', '#06507a')],
      params: [S('scale', 'Detail', 1, 8, 3), S('speed', 'Speed', 0, 10, 4), S('sharp', 'Sharpness', 1, 10, 5)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 8), k: Math.max(1, Math.round(x.p.scale)), pw: 1 + x.p.sharp * 0.7 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, u = c.U[i], v = c.V[i], a = TAU * s.cyc * t, k = s.k;
        var wx = 0.35 * Math.sin(TAU * v * k * 0.7 + a), wy = 0.35 * Math.sin(TAU * u * k - a + 1.1);
        var f = Math.sin(TAU * u * k + 3 * wx + a) + Math.sin(TAU * v * k * 1.3 + 3 * wy - a + 2.0) + Math.sin(TAU * (u * k + v * k * 0.9) + 2 * (wx - wy) + 2 * a + 4.1);
        mix(o, x.c.b, x.c.a, Math.pow(1 - Math.min(1, Math.abs(f) / 1.7), s.pw), 1);      // bright where the three waves cancel: thin moving lines
      } },

    { id: 'ribbons', name: 'Ribbons', about: 'Glowing ribbons winding their way through, one after another.', group: 'Movement',
      colors: [C('a', 'First', '#ff4ad4'), C('b', 'Last', '#6a5cff')],
      params: [S('count', 'Ribbons', 1, 6, 3), S('waves', 'Bends', 1, 5, 2), S('width', 'Width', 1, 10, 4), S('speed', 'Speed', 0, 10, 3), O('way', 'Which way', ['Upwards', 'Downwards'], 0)],
      prep: function (c, x) {
        var n = Math.max(1, Math.round(x.p.count));
        return { cyc: cycles(c, x.p.speed, 10) * (x.p.way ? -1 : 1), n: n, k: Math.max(1, Math.round(x.p.waves)), w: 0.012 + x.p.width * 0.009, amp: 0.26 / n };
      },
      led: function (c, x, t, i, o) {
        // Height is squeezed into the middle of the loop a ribbon travels, so a ribbon comes in and goes out off the ends.
        var s = x.st, u = c.U[i], v = 0.1 + 0.8 * c.V[i], best = 0, which = 0;
        for (var j = 0; j < s.n; j++) {
          var d = wrap(v - j / s.n - s.cyc * t - s.amp * Math.sin(TAU * (u * s.k + j * 0.37 + s.cyc * t)));
          var g = Math.exp(-(d * d) / (s.w * s.w));
          if (g > best) { best = g; which = s.n > 1 ? j / (s.n - 1) : 0; }
        }
        mix(o, x.c.a, x.c.b, which, best);
      } },

    { id: 'glows', name: 'Soft glows', about: 'Pools of light that swell and fade in their own time, like breathing.', group: 'Movement',
      colors: [C('a', 'First', '#ffb347'), C('b', 'Second', '#ff5a7a')],
      params: [S('count', 'Glows', 2, 14, 7), S('size', 'Size', 1, 10, 5), S('speed', 'Speed', 1, 10, 3)],
      prep: function (c, x) {
        var r = lcg(1200 + x.k * 71), g = [], n = Math.max(1, Math.round(x.p.count)), cyc = cycles(c, x.p.speed, 12), size = 0.1 + x.p.size * 0.028;
        for (var k = 0; k < n; k++) {
          var up = (k + r()) / n, ang = TAU * r(), px, pz;                       // one to each slice of the height, so they are spread out
          if (c.shape === 'cone') { var out = (0.45 + 0.55 * r()) * (c.wide || 0.4) * (1.05 - 0.55 * up); px = out * Math.cos(ang); pz = out * Math.sin(ang); }
          else { px = (r() - 0.5) * 0.9; pz = (r() - 0.5) * 0.5; }
          var sz = size * (0.75 + 0.5 * r());
          g.push({ x: px, y: 0.04 + 0.92 * up, z: pz, n: cyc * (1 + (k % 2)), ph: r(), s2: sz * sz, col: k % 2 });
        }
        return { g: g, lit: new Float32Array(n) };
      },
      frame: function (c, x, t) {
        for (var k = 0; k < x.st.g.length; k++) { var q = x.st.g[k], b = 0.5 - 0.5 * Math.cos(TAU * (q.n * t + q.ph)); x.st.lit[k] = b * b; }
      },
      led: function (c, x, t, i, o) {
        var s = x.st, wa = 0, wb = 0;
        for (var k = 0; k < s.g.length; k++) {
          if (s.lit[k] < 0.004) { continue; }
          var q = s.g[k], dx = c.PX[i] - q.x, dy = c.PY[i] - q.y, dz = c.PZ[i] - q.z, w = s.lit[k] * Math.exp(-(dx * dx + dy * dy + dz * dz) / q.s2);
          if (q.col) { wb += w; } else { wa += w; }
        }
        var tot = wa + wb;
        if (tot > 0.002) { mix(o, x.c.a, x.c.b, wb / tot, clamp(tot)); }
      } },

    { id: 'prism', name: 'Liquid rainbow', about: 'Every color, flowing and folding into the next like oil on water.', group: 'Color',
      colors: [C('a', 'First', '#ff2aa0', { key: 'palette', is: 1 }), C('b', 'Second', '#2a5cff', { key: 'palette', is: 1 }), C('c', 'Third', '#2affc8', { key: 'palette', is: 1 })],
      params: [O('palette', 'Colors', ['Every color', 'My three colors'], 0), S('spread', 'Rainbows round', 1, 4, 1), S('flow', 'Folding', 0, 10, 6), S('speed', 'Speed', 0, 10, 3), S('pastel', 'Pastel', 0, 10, 2)],
      prep: function (c, x) { return { cyc: cycles(c, x.p.speed, 12), k: Math.max(1, Math.round(x.p.spread)), fl: x.p.flow * 0.1, sat: 1 - x.p.pastel * 0.07, mine: x.p.palette === 1 }; },
      led: function (c, x, t, i, o) {
        var s = x.st, u = c.U[i], v = c.V[i], a = TAU * s.cyc * t;
        var h = u * s.k + v * 0.6 + s.fl * (0.16 * Math.sin(TAU * v * 1.4 + a) + 0.12 * Math.sin(TAU * u * s.k * 2 - a + 1.7)) - s.cyc * t;
        if (s.mine) {                                     // round the three chosen colors and back to the first
          var m = frac(h) * 3, w = 1 - s.sat;
          if (m < 1) { mix(o, x.c.a, x.c.b, m, 1); } else if (m < 2) { mix(o, x.c.b, x.c.c, m - 1, 1); } else { mix(o, x.c.c, x.c.a, m - 2, 1); }
          o[0] += (1 - o[0]) * w; o[1] += (1 - o[1]) * w; o[2] += (1 - o[2]) * w;
        } else { hsv(h, s.sat, 1, o); }
        o[3] = 1;
      } },

    // Any saved effect, used as a layer. The wizard keeps a copy of that effect's script in the layer (src), so
    // the finished effect needs nothing else. Here the script is run once and its frames kept.
    { id: 'effect', name: 'One of my effects', about: 'Any effect you already have, used as a layer under or over the others.', group: 'My effects',
      colors: [], params: [T('clear', 'Its dark parts are see-through', true), S('repeat', 'Times through per loop (0 = its own pace)', 0, 8, 0)],
      prep: function (c, x) {
        var got = capture(x.L.src, x.L.name, c.n, c.captureLimit);
        got.reps = x.p.repeat > 0 ? x.p.repeat : Math.max(1, Math.round(c.seconds / got.seconds));
        got.cur = got.frames[0];
        return got;
      },
      frame: function (c, x, t) {
        // A whole frame can round just below its boundary when a loop repeats.
        var at = Math.floor(frac(t * x.st.reps + 1e-12) * x.st.samples);
        x.st.cur = x.st.frames[Math.min(x.st.frames.length - 1, at)];
      },
      led: function (c, x, t, i, o) {
        var f = x.st.cur;
        o[0] = f[4 * i] / 255; o[1] = f[4 * i + 1] / 255; o[2] = f[4 * i + 2] / 255;
        o[4] = f[4 * i + 3] / 255;  // o[3] is opacity, o[4] is the separate white LED.
        if (x.p.clear) {
          var m = Math.max(o[0], o[1], o[2], o[4]);
          if (m > 0) { o[0] /= m; o[1] /= m; o[2] /= m; o[4] /= m; }
          o[3] = m;
        } else { o[3] = 1; }
      } }
  ];
  var BY_ID = Object.create(null);
  TYPES.forEach(function (ty) { BY_ID[ty.id] = ty; });
  // Another kind of layer, from outside this file (runtime/Presets.js adds the ones that were effect scripts).
  function add(ty) {
    if (!ty || !ty.id || BY_ID[ty.id]) { return; }
    TYPES.splice(TYPES.length - 1, 0, ty);                // (before "One of my effects", which stays last)
    BY_ID[ty.id] = ty;
  }
  // A composition that is one layer of a kind that was an effect script (ty.own says so, and keeps the script's
  // own list of settings) is that effect and nothing else: it offers the settings the script offered, under the
  // same names and in the same order, so that what was chosen for it on a phone still holds. Returns its kind.
  function ownKind(comp) {
    var Ls = comp && comp.layers;
    if (!Ls || Ls.length !== 1 || !Ls[0] || Ls[0].hidden) { return null; }
    var ty = BY_ID[Ls[0].type];
    return ty && ty.own ? ty : null;
  }
  function hex0x(hex) { return '0x' + String(hex || '#000000').replace('#', '').toUpperCase(); }
  function hexHash(text) { return '#' + String(text).replace('#', '').replace('0x', '').toLowerCase().slice(0, 6); }
  var BLENDS = [{ id: 'normal', name: 'Covers what is underneath' }, { id: 'add', name: 'Adds its light on top' }, { id: 'multiply', name: 'Tints what is underneath' }];
  var ROOT = typeof self !== 'undefined' ? self : this;

  // Keep the child effect's four channels, just as the worker would store them.
  function capture(src, name, n, limit) {
    var real = ROOT.Animation, frames = [], dt = 1 / 12;
    var total = 0, stride = 1;
    if (limit < 2) { throw new Error('Too many lights or nested effects to draw this loop.'); }
    var keep = function (frame) {
      // A script need not announce its length. When the buffer fills, halve
      // the sample rate in both the saved frames and the rest of the loop.
      var index = total++;
      if (index % stride) { return; }
      if (frames.length >= limit) {
        frames = frames.filter(function (_, k) { return k % 2 === 0; });
        stride *= 2;
        if (index % stride) { return; }
      }
      var colors = frame.colors, bytes = new Uint8Array(n * 4), count = Math.min(colors.length, n);
      for (var i = 0; i < count; i++) {
        var q = colors[i];
        if (!q) { continue; }
        bytes[4 * i] = clamp(q.r) * 255; bytes[4 * i + 1] = clamp(q.g) * 255;
        bytes[4 * i + 2] = clamp(q.b) * 255; bytes[4 * i + 3] = clamp(q.white || 0) * 255;
      }
      frames.push(bytes);
    };
    ROOT.Animation = { animationWithFrameInterval: function (d) {
      if (d > 0) { dt = d; }
      return { fps: 1 / dt, frameInterval: dt, loopingStyle: 0, addFrame: keep, addFrames: function (list) { for (var k = 0; k < list.length; k++) { keep(list[k]); } } };
    } };
    try {
      if (!src) { throw new Error('its script is missing'); }
      var made = new Function(src + '\n;return { settings: typeof settings !== "undefined" ? settings : [], createAnimation: createAnimation };')();
      var profile = String(defaultStrip.ledProfileName || 'rgb').toLowerCase();
      var used = (Array.isArray(made.settings) ? made.settings : []).filter(function (s) { return !s || !s.space || String(s.space).toLowerCase() === profile; });
      made.createAnimation(used);
      if (!frames.length) { throw new Error('it drew nothing'); }
    } catch (err) {
      throw new Error('The layer "' + (name || 'One of my effects') + '" could not be drawn: ' + (err && err.message ? err.message : err));
    } finally { ROOT.Animation = real; }
    return { frames: frames, seconds: total * dt, samples: total / stride };
  }

  // How strongly a layer shows at time t: nothing outside its stretch of the loop, easing in and out at the ends.
  // A layer that fills the whole loop is simply on, so the loop joins up.
  function envelope(t, s0, s1, fade) {
    if (s0 <= 0.0005 && s1 >= 0.9995) { return 1; }
    if (t < s0 || t > s1) { return 0; }
    if (fade <= 0) { return 1; }
    var f = Math.min(fade, (s1 - s0) / 2);
    return Math.min(smooth(0, 1, (t - s0) / f), smooth(0, 1, (s1 - t) / f));
  }

  // A new layer of a kind, with that kind's starting colors and settings.
  function newLayer(id) {
    var ty = BY_ID[id] || TYPES[0], L = { type: ty.id, start: 0, end: 1, fade: 0.04, opacity: 1, blend: 'normal', colors: {}, p: {} };
    ty.colors.forEach(function (k) { L.colors[k.key] = k.def; });
    ty.params.forEach(function (k) { L.p[k.key] = k.def; });
    return L;
  }

  // What a wizard effect offers on the mobile view's "Adjust". (Not the loop length: a setting chosen on a phone
  // is kept when the effect is changed in the wizard, so it would stop the wizard's own length taking effect.)
  function settings(comp) {
    var ty = ownKind(comp);
    if (ty) {
      // The script's own settings, starting where the composition has them: its length, the layer's numbers, and
      // the layer's colors (as the palette they are, if they are one of the script's; else in place of its first).
      var L = comp.layers[0];
      return ty.own.settings.map(function (s) {
        var out = JSON.parse(JSON.stringify(s));
        if (s.paramName === 'seconds') {
          var secs = Number(comp.seconds);
          if (secs > 0) { out.defaultValue = secs; out.minValue = Math.min(s.minValue, secs); out.maxValue = Math.max(s.maxValue, secs); }
        } else if (s.type === 'color-well') {
          var keys = ty.own.wells[s.paramName], mine = keys.map(function (k) { return hex0x((L.colors || {})[k.key] || k.def); });
          var at = -1;
          out.options.forEach(function (opt, k) { if (at < 0 && opt.length === mine.length && opt.every(function (h, j) { return hex0x(hexHash(h)) === mine[j]; })) { at = k; } });
          if (at < 0) { at = s.defaultValue; out.options[at] = mine; }
          out.defaultValue = at;
        } else {
          var v = (L.p || {})[s.paramName];
          if (typeof v === 'number' && isFinite(v)) { out.defaultValue = v; }
        }
        return out;
      });
    }
    var out = [
      { paramName: 'speed', title: 'Speed', type: 'slider', defaultValue: 5, minValue: 1, maxValue: 10 },
      { paramName: 'brightness', title: 'Brightness', type: 'slider', defaultValue: 10, minValue: 1, maxValue: 10 }
    ];
    // Then each layer's own: its colors (one set, each color of it changeable) and its sliders, starting where the
    // effect has them. They come after the two above and keep to the layers' order, so what was chosen for Speed
    // and Brightness before these were offered still holds. "group" is the layer's name, for a heading over its own.
    // Each is named by the layer's place and its kind, so what was chosen for one kind of layer is never given to another.
    // (An effect for a whole scene is not changed this way: its layers are too many, and each is on its own lights.)
    if (comp && !comp.room) {
      var met = {};
      (comp.layers || []).forEach(function (L, k) {
        var kind = L && BY_ID[L.type];
        if (!kind || L.hidden || kind.id === 'effect') { return; }
        met[kind.id] = (met[kind.id] || 0) + 1;
        var group = kind.name + (met[kind.id] > 1 ? ' ' + met[kind.id] : '');
        if (kind.colors.length) {
          out.push({ paramName: 'L' + k + ':' + kind.id + '.colors', title: kind.colors.length > 1 ? 'Colors' : 'Color', group: group, type: 'color-well', defaultValue: 0,
            options: [kind.colors.map(function (c) { return (L.colors || {})[c.key] || c.def; })] });
        }
        kind.params.forEach(function (q) {
          // Studio-only layout controls must not shift saved phone settings on later layers.
          if (q.kind !== 'slider' || q.studioOnly) { return; }
          var v = (L.p || {})[q.key];
          var at = typeof v === 'number' && isFinite(v) ? v : q.def, step = q.step || 1;
          out.push({ paramName: 'L' + k + ':' + kind.id + '.' + q.key, title: q.label, group: group, type: 'slider', defaultValue: at,
            minValue: q.min, maxValue: q.max, step: at === Math.round(at / step) * step ? step : Math.min(step, 0.1) });      // (a value between the steps: shown as it is)
        });
      });
    }
    return out;
  }

  // The composition with what was chosen for its layers (see settings) in place of what it was made with.
  function chosenFor(comp, chosen) {
    var layers = null;
    (chosen || []).forEach(function (s) {
      var m = s && /^L(\d+):([^.]+)\.(.+)$/.exec(String(s.paramName)), L = m && (comp.layers || [])[Number(m[1])], kind = L && BY_ID[L.type];
      if (!kind || kind.id !== m[2]) { return; }
      layers = layers || comp.layers.slice();
      var k = Number(m[1]), mine = layers[k] === L ? (layers[k] = JSON.parse(JSON.stringify(L))) : layers[k];
      if (m[3] === 'colors') {
        var palette = s.type === 'color-well' && Array.isArray(s.options) ? s.options[s.defaultValue] : null;
        if (!Array.isArray(palette)) { return; }
        mine.colors = mine.colors || {};
        kind.colors.forEach(function (c, j) { if (typeof palette[j] === 'string' && /^(#|0x)?[0-9a-f]{6}/i.test(palette[j])) { mine.colors[c.key] = hexHash(palette[j]); } });
      } else {
        var q = kind.params.filter(function (x) { return x.key === m[3] && x.kind === 'slider'; })[0], v = Number(s.defaultValue);
        if (q && s.type === 'slider' && isFinite(v)) { mine.p = mine.p || {}; mine.p[q.key] = Math.max(q.min, Math.min(q.max, v)); }
      }
    });
    if (!layers) { return comp; }
    var made = {};
    for (var key in comp) { made[key] = comp[key]; }
    made.layers = layers;
    return made;
  }

  // Draws the composition for the lights it is being run on.
  function animation(comp, chosen) {
    var strip = defaultStrip, n = strip.ledCount, fps = strip.maxFrameRate || 12, opts = {};
    (chosen || []).forEach(function (s) { if (s) { opts[s.paramName] = s.defaultValue; } });
    var own = ownKind(comp);
    if (own) {
      // An effect that was a script: what is chosen for it comes under the script's own names (see settings).
      var mine = JSON.parse(JSON.stringify(comp.layers[0]));
      mine.p = mine.p || {}; mine.colors = mine.colors || {};
      (chosen || []).forEach(function (s) {
        if (!s || s.paramName === 'seconds') { return; }
        if (s.type === 'color-well') {
          var palette = (s.options || [])[s.defaultValue] || [], keys = own.own.wells[s.paramName] || [];
          keys.forEach(function (k, j) { if (palette[j] !== undefined) { mine.colors[k.key] = hexHash(palette[j]); } });
        } else if (own.params.some(function (q) { return q.key === s.paramName; }) && isFinite(Number(s.defaultValue))) { mine.p[s.paramName] = Number(s.defaultValue); }
      });
      comp = { name: comp.name, shape: comp.shape, base: comp.base, room: comp.room, layers: [mine], seconds: opts.seconds !== undefined && Number(opts.seconds) > 0 ? Number(opts.seconds) : comp.seconds };
      opts = {};                                          // (a setting of its own called "speed" or "brightness" is the layer's, not the loop's)
    } else if (!comp.room) {
      comp = chosenFor(comp, chosen);
    }
    var designed = Math.max(1, Math.min(600, Number(comp.seconds) || 12));
    var speed = opts.speed === undefined ? 5 : Number(opts.speed);
    var seconds = designed * Math.pow(2, (5 - speed) / 2.5);              // 10 plays it four times as fast, 1 about three times slower
    // A rate-only redraw keeps the exact saved loop length, including a length
    // previously limited by movie storage. A nested effect has its own duration.
    var savedSeconds = strip.liveSeconds;
    if (savedSeconds) { seconds = savedSeconds; strip.liveSeconds = 0; }
    var wanted = Math.round(seconds * fps);
    var frames = Math.max(2, Math.min(wanted, strip.movieCapacity || 100000, 12000));
    if (strip.liveFps) {
      // Rounding to whole frames (or hitting the frame budget) must not change
      // the loop length between synced scenes. Output still uses the selected FPS.
      fps = frames / seconds;
      if (fps < 1 || fps > 60) { throw new Error('This loop is too long or short to stream.'); }
    }
    var bright = (opts.brightness === undefined ? 10 : Number(opts.brightness)) / 10;
    // A whole-scene effect is drawn for every set of lights in the scene at once. The page says where each set's
    // lights are in the list (strip.parts: id, first, count, own coordinates and shape). Drawn without that, on
    // one set of lights alone, it is an ordinary effect.
    var room = comp.room && strip.parts && strip.parts.length ? strip.parts : null;
    var c = measure(strip, room ? 'room' : (SHAPE_BY_ID[comp.shape] || SHAPES[0]).lay);
    c.seconds = designed; c.frames = frames; c.fps = fps;
    // Together, the captured child layers get one live movie's worth of pixel storage.
    var children = (comp.layers || []).filter(function (L) { return L.type === 'effect' && !L.hidden; }).length;
    if (children) { c.captureLimit = Math.min(12000, Math.floor(64 * 1024 * 1024 / (4 * n * children))); }
    var partC = [];
    function ownC(k) {                                   // one set of lights measured by itself, as its own shape
      if (!partC[k]) {
        var own = room[k].own || [];
        partC[k] = measure({ ledCount: room[k].count, ledAtIndex: function (i) { return { x: own[3 * i] || 0, y: own[3 * i + 1] || 0, z: own[3 * i + 2] || 0 }; } }, room[k].lay || 'cone');
        partC[k].seconds = designed; partC[k].frames = frames; partC[k].fps = fps;
      }
      return partC[k];
    }
    var base = rgb(comp.base), stack = [];
    var white = typeof lightsHaveWhite === 'function' && lightsHaveWhite();       // do these lights have a white LED of their own?
    (comp.layers || []).forEach(function (L, k) {
      var ty = BY_ID[L.type];
      if (!ty || L.hidden) { return; }
      var x = { k: k, L: L, ty: ty, c: {}, p: {}, s0: clamp(Number(L.start) || 0), s1: clamp(L.end === undefined ? 1 : Number(L.end)), fade: clamp(Number(L.fade) || 0),
        op: clamp(L.opacity === undefined ? 1 : Number(L.opacity)), blend: L.blend || 'normal' };
      ty.colors.forEach(function (k2) {
        var hex = (L.colors || {})[k2.key] || k2.def;
        x.c[k2.key] = rgb(hex);
        if (white && isWarm(hex)) { x.warm = true; }
      });
      ty.params.forEach(function (k2) {
        var v = (L.p || {})[k2.key];
        x.p[k2.key] = v === undefined || v === null ? k2.def : k2.kind === 'toggle' ? !!v : Number(v);
      });
      if (!(x.s1 > x.s0 && x.op > 0)) { return; }
      var plane = L.plane && Projection.supported(L.type) && Projection.clean(L.plane);
      if (plane) {
        if (Projection.replaces(L, 'way')) { x.p.way = 0; }
        if (Projection.replaces(L, 'path')) { x.p.path = 0; }
      }
      // A selection uses the original LED numbers even when a layer changes the coordinate system.
      if (L.leds !== undefined || ty.id === 'paint2d') {
        x.drawing = LEDPaint.resolve(L.leds, room || LEDPaint.single(strip, n), n, ty.id === 'paint2d');
        x.selection = x.drawing.mask;
        if (!x.drawing.size) { return; }
        if (ty.id === 'paint2d') {
          x.visible = function (u) {
            return u >= -1e-10 && u < 1 - 1e-10 && envelope(u, x.s0, x.s1, x.fade) * x.op > 0.002;
          };
        }
      }
      if (room) {
        // Where this layer goes: every set of lights, or only the ones it names.
        var ids = Array.isArray(L.only) && L.only.length ? L.only : null, on = [];
        room.forEach(function (p, k2) { if (!ids || ids.indexOf(p.id) >= 0) { on.push(k2); } });
        if (!on.length) { return; }  // Never expand a missing target to the entire yard.
        if (L.per && ty.id !== 'effect') {
          // Its own copy on each set, laid out for that set's shape; each can start a little after the one before.
          var gap = clamp(Number(L.gap) || 0);
          on.sort(function (a, b) { return (room[a].rank || 0) - (room[b].rank || 0); });
          x.parts = on.map(function (k2, order) {
            var pc = ownC(k2), y = Object.create(x);
            y.first = room[k2].first;
            y.partId = room[k2].id;
            if (plane) { pc = Projection.space(pc, plane, null, x.selection, room[k2].first, room[k2].height); }
            y.st = ty.prep ? ty.prep(pc, y) : null;
            return { c: pc, x: y, first: room[k2].first, n: room[k2].count, shift: frac(gap * order) };
          });
          stack.push(x);
          return;
        }
        if (ids) {
          x.mask = new Uint8Array(n);
          on.forEach(function (k2) { for (var q = room[k2].first, end = q + room[k2].count; q < end && q < n; q++) { x.mask[q] = 1; } });
        }
      }
      x.space = plane ? Projection.space(c, plane, x.mask, x.selection, 0) : c;
      x.st = ty.prep ? ty.prep(x.space, x) : null;
      stack.push(x);
    });
    // A nested effect may supply its own white channel even without a color picker.
    var baseWarm = white && isWarm(comp.base), W = baseWarm || stack.some(function (x) { return x.warm || x.ty.id === 'effect'; }) ? new Float32Array(n) : null;
    function whiteShare(r, g, b) {
      return Math.max(0, Math.min(r / WARM[0], g / WARM[1], b / WARM[2]));
    }
    function put(at, o, a, blend, warm) {
      if (a > 1) { a = 1; }
      if (!W) {
        if (blend === 'add') { R[at] += o[0] * a; G[at] += o[1] * a; B[at] += o[2] * a; }
        else if (blend === 'multiply') { R[at] *= 1 + (o[0] - 1) * a; G[at] *= 1 + (o[1] - 1) * a; B[at] *= 1 + (o[2] - 1) * a; }
        else { R[at] += (o[0] - R[at]) * a; G[at] += (o[1] - G[at]) * a; B[at] += (o[2] - B[at]) * a; }
        return;
      }
      var r = o[0], g = o[1], b = o[2], w = o[4];
      if (warm) {                                          // what of this light is warm white is the white LED's to show
        w = whiteShare(r, g, b);
        r -= w * WARM[0]; g -= w * WARM[1]; b -= w * WARM[2];
      }
      if (blend === 'add') { R[at] += r * a; G[at] += g * a; B[at] += b * a; W[at] += w * a; }
      else if (blend === 'multiply') {                     // a tint: the white underneath is dimmed as far as the tint is dark
        // A white tint keeps the underlying colors at their current strength.
        if (o[4]) { for (var k = 0; k < 3; k++) { o[k] = Math.min(1, o[k] + o[4]); } }
        R[at] *= 1 + (o[0] - 1) * a; G[at] *= 1 + (o[1] - 1) * a; B[at] *= 1 + (o[2] - 1) * a; W[at] *= 1 + ((o[0] + o[1] + o[2]) / 3 - 1) * a;
      } else { R[at] += (r - R[at]) * a; G[at] += (g - G[at]) * a; B[at] += (b - B[at]) * a; W[at] += (w - W[at]) * a; }
    }
    var anim = Animation.animationWithFrameInterval(1 / fps);
    anim.title = comp.name || 'Effect';
    // (an effect that was a script gives its colors to the last place, as it did: kept as it gives them)
    var Kept = stack.some(function (x) { return x.ty.own; }) ? Float64Array : Float32Array;
    var R = new Kept(n), G = new Kept(n), B = new Kept(n), o = [0, 0, 0, 0, 0], i, j, f;
    var baseW = baseWarm ? whiteShare(base[0], base[1], base[2]) : 0;
    var base0 = baseWarm ? base.map(function (value, k) { return value - baseW * WARM[k]; }) : base;
    for (f = 0; f < frames; f++) {
      var t = f / frames, frame = Frame.frameWithLedCount(n);
      for (i = 0; i < n; i++) { R[i] = base0[0]; G[i] = base0[1]; B[i] = base0[2]; }
      if (W) { for (i = 0; i < n; i++) { W[i] = baseW; } }
      for (j = 0; j < stack.length; j++) {
        var x = stack[j], e;
        o[4] = 0;
        if (x.parts) {
          for (var pk = 0; pk < x.parts.length; pk++) {
            var pp = x.parts[pk], tt = pp.shift ? frac(t - pp.shift + 1) : t, pe = envelope(tt, x.s0, x.s1, x.fade) * x.op;
            if (pe <= 0.002) { continue; }
            if (x.ty.frame) { x.ty.frame(pp.c, pp.x, tt); }
            for (i = 0; i < pp.n && pp.first + i < n; i++) {
              if (x.selection && !x.selection[pp.first + i]) { continue; }
              o[3] = 0;
              x.ty.led(pp.c, pp.x, tt, i, o);
              if (o[3] * pe > 0.002) { put(pp.first + i, o, o[3] * pe, x.blend, x.warm); }
            }
          }
          continue;
        }
        e = envelope(t, x.s0, x.s1, x.fade) * x.op;
        if (e <= 0.002) { continue; }
        if (x.ty.frame) { x.ty.frame(x.space, x, t); }
        for (i = 0; i < n; i++) {
          if ((x.mask && !x.mask[i]) || (x.selection && !x.selection[i])) { continue; }
          o[3] = 0;
          x.ty.led(x.space, x, t, i, o);
          var a = o[3] * e;
          if (!(a > 0.002)) { continue; }
          if (W) { put(i, o, a, x.blend, x.warm); continue; }
          if (a > 1) { a = 1; }
          if (x.blend === 'add') { R[i] += o[0] * a; G[i] += o[1] * a; B[i] += o[2] * a; }
          else if (x.blend === 'multiply') { R[i] *= 1 + (o[0] - 1) * a; G[i] *= 1 + (o[1] - 1) * a; B[i] *= 1 + (o[2] - 1) * a; }
          else { R[i] += (o[0] - R[i]) * a; G[i] += (o[1] - G[i]) * a; B[i] += (o[2] - B[i]) * a; }
        }
      }
      if (W) {
        for (i = 0; i < n; i++) { frame.setColorForLedAtIndex(Color.colorWithRedGreenBlueWhite(clamp(R[i] * bright), clamp(G[i] * bright), clamp(B[i] * bright), clamp(W[i] * bright)), i); }
      } else {
        for (i = 0; i < n; i++) { frame.setColorForLedAtIndex(Color.colorWithRedGreenBlue(clamp(R[i] * bright), clamp(G[i] * bright), clamp(B[i] * bright)), i); }
      }
      anim.addFrame(frame);
    }
    anim.loopingStyle = 0;
    return anim;
  }

  return { SHAPES: SHAPES, TYPES: TYPES, BLENDS: BLENDS, type: function (id) { return BY_ID[id]; }, shape: function (id) { return SHAPE_BY_ID[id] || SHAPES[0]; },
    model: model, newLayer: newLayer, settings: settings, animation: animation, add: add,
    kelvin: kelvin, kelvinOf: kelvinOf, KELVIN: { min: KELVIN_MIN, max: KELVIN_MAX, step: KELVIN_STEP } };
})();
