// Colour Tide
// The whole tree is repainted again and again, each time from a new direction: a glowing edge sweeps straight
// through the branches, bursts out from a point, pours down from the star or winds round like a ribbon,
// leaving a new colour behind it. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 10, maxValue: 60 },
  { paramName: "sweeps", title: "Colours in the loop", type: "slider", defaultValue: 6, minValue: 3, maxValue: 9 },
  { paramName: "glow", title: "Edge glow", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "palette", title: "Palette (1 jewel, 2 Christmas, 3 ice, 4 sunset)", type: "slider", defaultValue: 1, minValue: 1, maxValue: 4 }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4909;
  var TAU = Math.PI * 2;
  var n = defaultStrip.ledCount, fps = defaultStrip.maxFrameRate;
  var frames = Math.max(2, Math.min(Math.round(p.seconds * fps), defaultStrip.movieCapacity));
  var secs = frames / fps;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }   // repeatable random numbers
  function frac(v) { return v - Math.floor(v); }
  function wrap(v) { return v - Math.round(v); }                                              // signed distance round a loop
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function hex(h) { var c = Color.colorWithHexString(h); return [c.r, c.g, c.b]; }
  function smooth(a, b, v) { var s = Math.max(0, Math.min(1, (v - a) / (b - a))); return s * s * (3 - 2 * s); }
  function put(frame, i, r, g, b) {
    frame.setColorForLedAtIndex(Color.colorWithRedGreenBlue(Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, b))), i);
  }

  // ---- learn the tree's shape from the layout ----
  var X = [], Y = [], Z = [], i, f, k;
  for (i = 0; i < n; i++) { var led = defaultStrip.ledAtIndex(i); X.push(led.x); Y.push(led.y); Z.push(led.z); }
  var starStart = n === 1674 ? 1600 : n;                 // on this tree the last 74 LEDs are the star topper
  function percentile(values, q) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
  }
  var cx = percentile(X.slice(0, starStart), 0.5), cz = percentile(Z.slice(0, starStart), 0.5);   // trunk position
  var yLo = percentile(Y.slice(0, starStart), 0.01), yHi = percentile(Y.slice(0, starStart), 0.99);
  var S = (yHi - yLo) || 1;                                    // the tree's height in the layout's own numbers
  var S3 = S * 2.6;                                            // the layout squashes height: the real tree is about 2.6 times taller than its numbers say
  var H = new Array(n), TH = new Array(n), R = new Array(n);   // height 0..1, angle round the trunk in turns, distance from trunk
  var PX = new Array(n), PY = new Array(n), PZ = new Array(n); // true-to-life position measured in tree heights, trunk foot at 0,0,0
  for (i = 0; i < n; i++) {
    H[i] = Math.max(0, Math.min(1, (Y[i] - yLo) / S));
    TH[i] = Math.atan2(Z[i] - cz, X[i] - cx) / TAU;
    R[i] = Math.sqrt((X[i] - cx) * (X[i] - cx) + (Z[i] - cz) * (Z[i] - cz));
    PX[i] = (X[i] - cx) / S3; PY[i] = (Y[i] - yLo) / S; PZ[i] = (Z[i] - cz) / S3;
  }
  var BANDS = 8, width = [];                             // how wide the tree is at each height
  for (var band = 0; band < BANDS; band++) {
    var inBand = [];
    for (i = 0; i < starStart; i++) { if (Math.min(BANDS - 1, Math.floor(H[i] * BANDS)) === band) { inBand.push(R[i]); } }
    width.push(inBand.length ? percentile(inBand, 0.8) : (band ? width[band - 1] : 1));
  }
  function widthAt(h) {
    var v = Math.max(0, Math.min(BANDS - 1, h * BANDS - 0.5)), lo = Math.floor(v), hi = Math.min(BANDS - 1, lo + 1);
    return width[lo] + (width[hi] - width[lo]) * (v - lo);
  }
  var starD = new Array(n), sx = 0, sy = 0, sz = 0, sMax = 0, starCount = n - starStart;   // star: 0 at its middle, 1 at its tips
  for (i = starStart; i < n; i++) { sx += X[i]; sy += Y[i]; sz += Z[i]; }
  if (starCount) { sx /= starCount; sy /= starCount; sz /= starCount; } else { sx = cx; sy = yHi; sz = cz; }
  for (i = starStart; i < n; i++) {
    starD[i] = Math.sqrt((X[i] - sx) * (X[i] - sx) + (Y[i] - sy) * (Y[i] - sy) + (Z[i] - sz) * (Z[i] - sz));
    sMax = Math.max(sMax, starD[i]);
  }
  for (i = starStart; i < n; i++) { starD[i] = sMax ? starD[i] / sMax : 0; }
  var SX = (sx - cx) / S3, SY = (sy - yLo) / S, SZ = (sz - cz) / S3;      // the star's middle, in tree heights
  var RA = new Array(n), RB = new Array(n);                             // two random numbers per LED
  for (i = 0; i < n; i++) { RA[i] = rnd(); RB[i] = rnd(); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Colour Tide";
  var PALETTES = [
    ["0xFF1744", "0xFF8A00", "0xFFD400", "0x00E070", "0x00B0FF", "0x6A2BFF", "0xF500A0", "0x00E5D0", "0xFF5A30"],
    ["0xE8001C", "0x00A838", "0xFFC21A", "0xFFF1DC", "0xB00020", "0x00C87A", "0xFF7A00", "0xD8F0FF", "0x7A0C2E"],
    ["0x2A6BFF", "0x7AE8FF", "0xE8F8FF", "0x7A5BFF", "0x00C8E0", "0xB8C8FF", "0x1840C0", "0xC0FFF4", "0x9A7BFF"],
    ["0xFF3A20", "0xFF8A00", "0xFFD060", "0xFF4A90", "0x9A2BD0", "0xFF6A40", "0x5A1BB0", "0xFFB040", "0xE0206A"]];
  var names = PALETTES[Math.max(0, Math.min(3, Math.round(p.palette) - 1))];
  var N = Math.round(p.sweeps), C = [], Q = [];
  for (k = 0; k < N; k++) { C.push(hex(names[k % names.length])); }
  for (k = 0; k < N; k++) {                                  // for each repaint, every LED's place in the queue, 0 first to 1 last
    var q = new Array(n), kind = k % 5, lo = 1e9, hi = -1e9, off = rnd();
    var az = TAU * rnd(), el = (rnd() - 0.5) * 1.6, ux = Math.cos(az) * Math.cos(el), uy = Math.sin(el), uz = Math.sin(az) * Math.cos(el);
    var at = Math.floor(rnd() * (starStart || n));
    for (i = 0; i < n; i++) {
      if (kind === 0 || kind === 3) { q[i] = PX[i] * ux + PY[i] * uy + PZ[i] * uz; }                                             // a flat sheet from a random direction
      else if (kind === 1) { q[i] = Math.sqrt(Math.pow(PX[i] - PX[at], 2) + Math.pow(PY[i] - PY[at], 2) + Math.pow(PZ[i] - PZ[at], 2)); }   // a ball growing from a point
      else if (kind === 2) { q[i] = Math.sqrt(Math.pow(PX[i] - SX, 2) + Math.pow(PY[i] - SY, 2) + Math.pow(PZ[i] - SZ, 2)); }               // pouring down from the star
      else { q[i] = H[i] * 2 + frac(TH[i] + off + H[i] * 1.5); }                                                                 // a ribbon winding up
      if (q[i] < lo) { lo = q[i]; }
      if (q[i] > hi) { hi = q[i]; }
    }
    for (i = 0; i < n; i++) { q[i] = (q[i] - lo) / ((hi - lo) || 1); }
    Q.push(q);
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames, slot = Math.min(N - 1, Math.floor(t * N)), sp = t * N - slot;
    var front = sp * 1.55 - 0.12;                             // the repaint finishes early, so each colour is held for a moment
    var now = C[slot], was = C[(slot + N - 1) % N], qs = Q[slot];
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var e = front - qs[i], m = smooth(-0.015, 0.015, e);
      var shade = 0.84 + 0.16 * Math.sin(TAU * (H[i] * 3 + TH[i] * 2 + t * 2));
      if (i >= starStart) { shade = 1; }
      var edge = Math.exp(-(e * e) / 0.0014) * p.glow * 0.16;
      var trail = e > 0 && e < 0.22 ? (1 - e / 0.22) * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (6 + Math.floor(RB[i] * 8))))), 8) * p.glow * 0.1 : 0;
      var r = (was[0] + (now[0] - was[0]) * m) * shade + edge + trail;
      var g = (was[1] + (now[1] - was[1]) * m) * shade + edge + trail;
      var b = (was[2] + (now[2] - was[2]) * m) * shade + edge + trail;
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
