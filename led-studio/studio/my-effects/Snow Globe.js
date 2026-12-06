// Snow Globe
// Someone has just shaken it: snow whirls round the tree in a blizzard, slows, drifts and settles, then the
// whirl picks up again. The tree itself glows a watery blue-green. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "snow", title: "How much snow", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "swirl", title: "Swirl", type: "slider", defaultValue: 1, minValue: 1, maxValue: 4 },
  { paramName: "colors", title: "Snow, water", type: "color-well", defaultValue: 0,
    options: [["0xF4FAFF", "0x0A5A6A"], ["0xFFFFFF", "0x1A2A8A"], ["0xFFE8C0", "0x5A0A1A"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1889;
  var TAU = Math.PI * 2;
  var n = defaultStrip.ledCount, fps = defaultStrip.maxFrameRate;
  var frames = Math.max(2, Math.min(Math.round(p.seconds * fps), defaultStrip.movieCapacity));
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }   // repeatable random numbers
  function frac(v) { return v - Math.floor(v); }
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
  var H = new Array(n), TH = new Array(n), R = new Array(n);   // height 0..1, angle round the trunk in turns, distance from trunk
  for (i = 0; i < n; i++) {
    H[i] = yHi > yLo ? Math.max(0, Math.min(1, (Y[i] - yLo) / (yHi - yLo))) : 0.5;   // lights all at one height count as half way up
    TH[i] = Math.atan2(Z[i] - cz, X[i] - cx) / TAU;
    R[i] = Math.sqrt((X[i] - cx) * (X[i] - cx) + (Z[i] - cz) * (Z[i] - cz));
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
  if (starCount) { sx /= starCount; sy /= starCount; sz /= starCount; }
  for (i = starStart; i < n; i++) {
    starD[i] = Math.sqrt((X[i] - sx) * (X[i] - sx) + (Y[i] - sy) * (Y[i] - sy) + (Z[i] - sz) * (Z[i] - sz));
    sMax = Math.max(sMax, starD[i]);
  }
  for (i = starStart; i < n; i++) { starD[i] = sMax ? starD[i] / sMax : 0; }

  var snowCol = hex(p.colors[0]), water = hex(p.colors[1]);
  var flakes = [], count = p.snow * 12;
  for (k = 0; k < count; k++) {
    flakes.push({ angle: rnd(), turns: p.swirl + Math.floor(rnd() * 2), mid: 0.15 + rnd() * 0.7, lift: 0.08 + rnd() * 0.22, bob: 1 + Math.floor(rnd() * 2), phase: rnd(), depth: 0.7 + rnd() * 0.35 });
  }
  var FLAKE = 0.09, fx = new Array(count), fy = new Array(count), fz = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Snow Globe";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // how far round everything has swirled: slow at the ends of the loop, a blizzard in the middle
    var whirl = t - 0.8 * Math.sin(TAU * t) / TAU;
    var storm = 0.5 - 0.5 * Math.cos(TAU * t);                  // 0 when calm, 1 at the height of the storm
    for (k = 0; k < count; k++) {
      var fl = flakes[k];
      var fh = Math.max(0.01, Math.min(1.02, fl.mid + fl.lift * storm * Math.sin(TAU * (t * fl.bob + fl.phase)) + 0.12 * storm));
      var fa = (fl.angle + fl.turns * whirl) * TAU, fr = widthAt(Math.min(1, fh)) * fl.depth;
      fx[k] = cx + Math.cos(fa) * fr; fz[k] = cz + Math.sin(fa) * fr; fy[k] = yLo + fh * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.6 + 0.3 * Math.sin(TAU * (t * 2 - starD[i]));
        r = snowCol[0] * sg; g = snowCol[1] * sg; b = snowCol[2] * sg;
      } else {
        var glow = 0.55 + 0.25 * Math.sin(TAU * (H[i] * 1.2 + TH[i] - t * 2)) + 0.2 * H[i];
        r = water[0] * glow; g = water[1] * glow; b = water[2] * glow;
        var snow = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - fy[k];
          if (dy > FLAKE * 2 || dy < -FLAKE * 2) { continue; }
          var dx = X[i] - fx[k], dz = Z[i] - fz[k], d2 = (dx * dx + dy * dy + dz * dz) / (FLAKE * FLAKE);
          if (d2 < 6) { snow = Math.max(snow, Math.exp(-d2)); }
        }
        r += snowCol[0] * snow; g += snowCol[1] * snow; b += snowCol[2] * snow;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
