// Golden Fountain
// The star becomes a firework fountain: a constant shower of sparks pours out of it and tumbles down the
// outside of the tree, white-hot at the top, cooling through gold to red as they fall and fade. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "sparks", title: "Sparks", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "reach", title: "How far they fall", type: "slider", defaultValue: 7, minValue: 2, maxValue: 9 },
  { paramName: "colors", title: "Hot, falling, dying", type: "color-well", defaultValue: 0,
    options: [["0xFFFFFF", "0xFFB020", "0xFF2800"], ["0xFFFFFF", "0x40C0FF", "0x2030FF"], ["0xFFFFFF", "0x40FF80", "0x00A030"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 5112;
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

  var hot = hex(p.colors[0]), mid = hex(p.colors[1]), cold = hex(p.colors[2]);
  var sparks = [], count = p.sparks * 26, fall = 0.35 + p.reach * 0.085;
  for (k = 0; k < count; k++) {
    sparks.push({ angle: rnd(), drift: (rnd() - 0.5) * 0.35, lives: 2 + Math.floor(rnd() * 3), phase: rnd(), depth: 0.8 + rnd() * 0.3, fl: 7 + Math.floor(rnd() * 9) });
  }
  var SPARK = 0.085, px = new Array(count), py = new Array(count), pz = new Array(count), pb = new Array(count), pa = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Golden Fountain";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var sp = sparks[k], age = frac(t * sp.lives + sp.phase);              // 0 as it leaves the star
      var sh = 1.02 - fall * (0.25 * age + 0.75 * age * age) / 1;           // slow at first, then falling faster
      var sa = (sp.angle + sp.drift * age) * TAU, sr = widthAt(Math.max(0, Math.min(1, sh))) * sp.depth * (0.6 + 0.4 * Math.min(1, age * 3));
      px[k] = cx + Math.cos(sa) * sr; pz[k] = cz + Math.sin(sa) * sr; py[k] = yLo + sh * (yHi - yLo);
      pa[k] = age;
      pb[k] = Math.pow(1 - age, 0.9) * smooth(0, 0.04, age) * (0.7 + 0.3 * Math.sin(TAU * (t * sp.fl + sp.phase)));
    }
    for (i = 0; i < n; i++) {
      var r = 0.03, g = 0.012, b = 0.004;
      if (i >= starStart) {
        var burn = 0.8 + 0.2 * Math.sin(TAU * (t * 9 + starD[i] * 2)) * Math.sin(TAU * (t * 4 - starD[i]));
        r = hot[0] * burn; g = hot[1] * burn; b = hot[2] * burn * 0.9;
      } else {
        var best = 0, age2 = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - py[k];
          if (dy > SPARK * 2 || dy < -SPARK * 2) { continue; }
          var dx = X[i] - px[k], dz = Z[i] - pz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SPARK * SPARK);
          if (d2 < 6) { var w = Math.exp(-d2) * pb[k]; if (w > best) { best = w; age2 = pa[k]; } }
        }
        if (best > 0) {
          // colour by how long the spark has been falling
          var m1 = smooth(0, 0.3, age2), m2 = smooth(0.4, 0.95, age2);
          var cr = hot[0] + (mid[0] - hot[0]) * m1, cg = hot[1] + (mid[1] - hot[1]) * m1, cb = hot[2] + (mid[2] - hot[2]) * m1;
          cr += (cold[0] - cr) * m2; cg += (cold[1] - cg) * m2; cb += (cold[2] - cb) * m2;
          r += cr * best * 1.9; g += cg * best * 1.9; b += cb * best * 1.9;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
