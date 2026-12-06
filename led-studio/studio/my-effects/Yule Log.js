// Yule Log
// The tree as a fireplace: flames lick up from the bottom, white-hot at the base and cooling through yellow
// and orange to deep red embers higher up, with sparks drifting off the top. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 24 },
  { paramName: "height", title: "Flame height", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "sparks", title: "Sparks", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6060;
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

  var reach = 0.28 + p.height * 0.06;
  var fRate = new Array(n), fPhase = new Array(n);
  for (i = 0; i < n; i++) { fRate[i] = 4 + Math.floor(rnd() * 8); fPhase[i] = rnd(); }
  var sparks = [], count = p.sparks * 3;
  for (k = 0; k < count; k++) { sparks.push({ angle: rnd(), phase: rnd(), rises: 1 + Math.floor(rnd() * 3), drift: (rnd() - 0.5) * 0.3, depth: 0.75 + rnd() * 0.3 }); }
  var SPARK = 0.07, spx = new Array(count), spy = new Array(count), spz = new Array(count), spb = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Yule Log";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var sp = sparks[k], climb = frac(t * sp.rises + sp.phase);
      var sh = reach * 0.7 + climb * (1.1 - reach * 0.7);                   // sparks leave the flame tips and rise
      var sa = (sp.angle + sp.drift * climb) * TAU, sr = widthAt(Math.max(0, Math.min(1, sh))) * sp.depth;
      spx[k] = cx + Math.cos(sa) * sr; spz[k] = cz + Math.sin(sa) * sr; spy[k] = yLo + sh * (yHi - yLo);
      spb[k] = Math.pow(1 - climb, 1.5);                                     // they cool as they go
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var em = 0.55 + 0.25 * Math.sin(TAU * (t * 5 + starD[i])) + 0.12 * Math.sin(TAU * (t * 11 - starD[i] * 2));
        r = 1.0 * em; g = 0.45 * em; b = 0.05 * em;
      } else {
        var th = TH[i], h = H[i];
        // the ragged top edge of the flames, different all the way round and always moving
        var top = reach * (1 + 0.38 * Math.sin(TAU * (th * 3 + t * 3)) + 0.26 * Math.sin(TAU * (th * 5 - t * 5 + 0.3)) + 0.16 * Math.sin(TAU * (th * 9 + t * 8 + 0.6)));
        var heat = (top - h) / reach * 0.75 + 0.14 * Math.sin(TAU * (t * fRate[i] + fPhase[i]));
        heat = Math.max(0, Math.min(1.1, heat + 0.12));
        r = Math.min(1, heat * 2.4) * (0.2 + 0.8 * smooth(0, 0.3, heat));
        g = Math.max(0, Math.min(1, (heat - 0.32) * 1.8));
        b = Math.max(0, Math.min(1, (heat - 0.85) * 2.2)) * 0.55;
        if (count) {
          var spark = 0;
          for (k = 0; k < count; k++) {
            var dy = Y[i] - spy[k];
            if (dy > SPARK * 2 || dy < -SPARK * 2) { continue; }
            var dx = X[i] - spx[k], dz = Z[i] - spz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SPARK * SPARK);
            if (d2 < 6) { spark = Math.max(spark, Math.exp(-d2) * spb[k]); }
          }
          r += spark; g += spark * 0.62; b += spark * 0.15;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
