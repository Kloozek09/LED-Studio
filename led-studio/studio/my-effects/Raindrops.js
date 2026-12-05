// Raindrops
// The tree becomes a still pond. Drops land at random and rings of light spread out from each one through the
// branches in true 3D, crossing and fading. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 15, minValue: 8, maxValue: 40 },
  { paramName: "drops", title: "Drops", type: "slider", defaultValue: 10, minValue: 3, maxValue: 20 },
  { paramName: "reach", title: "How far the rings travel", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Rings and water", type: "color-well", defaultValue: 0,
    options: [["0x7AF0FF", "0x0030A0"], ["0xFFD890", "0x7A1800"], ["0xD0FF90", "0x005A40"], ["0xFFC0F0", "0x40107A"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4606;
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
  animation.title = "Raindrops";
  var ringC = hex(p.colors[0]), water = hex(p.colors[1]);
  var nd = Math.round(p.drops), drops = [], speed = 0.36, life = 1.4 + p.reach * 0.3;
  for (k = 0; k < nd; k++) { var at = Math.floor(rnd() * (starStart || n)); drops.push({ x: PX[at], y: PY[at], z: PZ[at], T: (k + rnd() * 0.85) / nd }); }
  var rad = new Array(nd), amp = new Array(nd), age = new Array(nd);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nd; k++) {
      age[k] = frac(t - drops[k].T) * secs;
      rad[k] = speed * age[k];
      amp[k] = age[k] < life ? Math.pow(1 - age[k] / life, 1.4) : 0;
    }
    for (i = 0; i < n; i++) {
      // deep water with slow light playing through it
      var w = 0.10 + 0.05 * Math.sin(TAU * (PX[i] * 2.3 + t)) * Math.sin(TAU * (PZ[i] * 2.3 - t) + H[i] * 5);
      var r = water[0] * w, g = water[1] * w, b = water[2] * w;
      for (k = 0; k < nd; k++) {
        if (!amp[k]) { continue; }
        var dx = PX[i] - drops[k].x, dy = PY[i] - drops[k].y, dz = PZ[i] - drops[k].z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var e = d - rad[k];
        if (e > 0.15 || e < -0.38) { continue; }
        var a = (Math.exp(-(e * e) / 0.0022) + 0.55 * Math.exp(-Math.pow(e + 0.11, 2) / 0.0022) + 0.3 * Math.exp(-Math.pow(e + 0.22, 2) / 0.0022)) * amp[k] * 1.7;
        var splash = age[k] < 0.35 ? Math.exp(-(d * d) / 0.01) * (1 - age[k] / 0.35) * 1.3 : 0;
        r += ringC[0] * a + splash; g += ringC[1] * a + splash; b += ringC[2] * a + splash;
      }
      if (i >= starStart) { r += ringC[0] * 0.12; g += ringC[1] * 0.12; b += ringC[2] * 0.12; }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
