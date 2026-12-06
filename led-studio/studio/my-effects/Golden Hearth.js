// Golden Hearth
// The calm one: every light is a warm candle with its own gentle flicker, slow waves of firelight breathe
// up the tree, and a few embers drift upward. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 15, minValue: 8, maxValue: 30 },
  { paramName: "flicker", title: "Candle flicker", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "embers", title: "Embers", type: "slider", defaultValue: 4, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Candle colours", type: "color-well", defaultValue: 0,
    options: [["0xFFB24A", "0xFF6A10"], ["0xFFD9A0", "0xFFA030"], ["0xFFB24A", "0xFF3A2A"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4242;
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

  var warm = hex(p.colors[0]), deep = hex(p.colors[1]);
  // each LED is its own candle: a tint between the two colours and two flicker rhythms
  var tint = new Array(n), r1 = new Array(n), r2 = new Array(n), p1 = new Array(n), p2 = new Array(n);
  for (i = 0; i < n; i++) { tint[i] = rnd(); r1[i] = 3 + Math.floor(rnd() * 6); r2[i] = 9 + Math.floor(rnd() * 9); p1[i] = rnd(); p2[i] = rnd(); }
  var depth = p.flicker * 0.035;

  var embers = [], emberCount = p.embers * 4;
  for (k = 0; k < emberCount; k++) { embers.push({ angle: rnd(), phase: rnd(), rises: 1 + Math.floor(rnd() * 2), sway: 0.02 + rnd() * 0.05, depth: 0.8 + rnd() * 0.25 }); }
  var EMBER = 0.085, ex = new Array(emberCount), ey = new Array(emberCount), ez = new Array(emberCount), eb = new Array(emberCount);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Golden Hearth";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < emberCount; k++) {
      var em = embers[k], climb = frac(t * em.rises + em.phase);
      var eh = -0.06 + climb * 1.12;                                  // rising from below the tree to above it
      var ea = (em.angle + em.sway * Math.sin(TAU * (t * 3 + em.phase)) + climb * 0.25) * TAU;
      var er = widthAt(Math.max(0, Math.min(1, eh))) * em.depth;
      ex[k] = cx + Math.cos(ea) * er; ez[k] = cz + Math.sin(ea) * er; ey[k] = yLo + eh * (yHi - yLo);
      eb[k] = Math.sin(Math.PI * climb);                              // fades in at the bottom and out at the top
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var breathe = 0.7 + 0.2 * Math.sin(TAU * (t * 2 - starD[i] * 0.5));
        r = 1.0 * breathe; g = 0.74 * breathe; b = 0.22 * breathe;
      } else {
        var h = H[i];
        var flick = 1 - depth * (2 + Math.sin(TAU * (t * r1[i] + p1[i])) + Math.sin(TAU * (t * r2[i] + p2[i])));
        var wave = 0.5 + 0.5 * Math.sin(TAU * (h * 1.1 - t * 2 + 0.15 * Math.sin(TAU * (TH[i] + t))));
        var level = (0.42 + 0.46 * wave) * flick;
        r = (warm[0] + (deep[0] - warm[0]) * tint[i]) * level;
        g = (warm[1] + (deep[1] - warm[1]) * tint[i]) * level;
        b = (warm[2] + (deep[2] - warm[2]) * tint[i]) * level;
        if (emberCount) {
          var spark = 0;
          for (k = 0; k < emberCount; k++) {
            var dy = Y[i] - ey[k];
            if (dy > EMBER * 2 || dy < -EMBER * 2) { continue; }
            var dx = X[i] - ex[k], dz = Z[i] - ez[k], d2 = (dx * dx + dy * dy + dz * dz) / (EMBER * EMBER);
            if (d2 < 6) { spark = Math.max(spark, Math.exp(-d2) * eb[k]); }
          }
          r += spark; g += spark * 0.78; b += spark * 0.3;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
