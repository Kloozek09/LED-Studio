// Lava Lamp
// Slow glowing blobs drift up and down inside the tree in real 3D, swelling, merging and splitting like a lava
// lamp. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 10, maxValue: 60 },
  { paramName: "blobs", title: "Blobs", type: "slider", defaultValue: 9, minValue: 3, maxValue: 14 },
  { paramName: "size", title: "Blob size", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Blob core and glow", type: "color-well", defaultValue: 0,
    options: [["0xFFC400", "0xFF2A00"], ["0xFF7AD0", "0x7A1BFF"], ["0xB8FF5A", "0x00A0FF"], ["0xFFFFFF", "0xFF2060"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4202;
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
  animation.title = "Lava Lamp";
  var hot = hex(p.colors[0]), rim = hex(p.colors[1]);
  var nb = Math.round(p.blobs), size = 0.07 + p.size * 0.01, blobs = [];
  for (k = 0; k < nb; k++) {
    blobs.push({ ph: rnd(), ny: 1 + (k % 2), nx: k % 3 - 1, a0: rnd(), rad: 0.55 + 0.45 * rnd(), s: size * (0.75 + 0.55 * rnd()), wob: rnd() });
  }
  var bx = new Array(nb), by = new Array(nb), bz = new Array(nb), bs = new Array(nb);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nb; k++) {
      var q = blobs[k], yb = 0.5 - 0.5 * Math.cos(TAU * (q.ny * t + q.ph));      // rises and sinks, lingering at each end
      var rr = q.rad * widthAt(yb) / S3, ang = TAU * (q.a0 + q.nx * t);
      bx[k] = rr * Math.cos(ang); bz[k] = rr * Math.sin(ang); by[k] = 0.04 + 0.95 * yb;
      bs[k] = q.s * (1 + 0.2 * Math.sin(TAU * (2 * t + q.wob))) * (0.75 + 0.85 * (1 - yb)); bs[k] *= bs[k];   // bigger low down, where the tree is wide
    }
    for (i = 0; i < n; i++) {
      var field = 0;
      for (k = 0; k < nb; k++) {
        var dx = PX[i] - bx[k], dy = PY[i] - by[k], dz = PZ[i] - bz[k];
        field += bs[k] / (dx * dx + dy * dy + dz * dz + 0.0006);
      }
      var glow = smooth(0.8, 1.9, field), core = smooth(1.9, 4.5, field);
      if (i >= starStart) { glow = Math.max(glow, 0.45 + 0.15 * Math.sin(TAU * (t * 2 - starD[i]))); }
      var breathe = 0.07 + 0.025 * Math.sin(TAU * (t + H[i]));                     // the liquid the blobs float in
      var r = (rim[0] * breathe + 0.012) * (1 - glow) + (rim[0] + (hot[0] - rim[0]) * core) * glow;
      var g = (rim[1] * breathe) * (1 - glow) + (rim[1] + (hot[1] - rim[1]) * core) * glow;
      var b = (rim[2] * breathe + 0.03) * (1 - glow) + (rim[2] + (hot[2] - rim[2]) * core) * glow;
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
