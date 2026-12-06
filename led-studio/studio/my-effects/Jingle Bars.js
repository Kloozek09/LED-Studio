// Jingle Bars
// A party piece: the tree becomes a ring of sound-level bars that jump to a steady beat, green at the bottom
// through yellow to red at the top, each with a bright cap, and the star flashing on the beat. It follows its
// own built-in rhythm rather than real sound. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 8, minValue: 4, maxValue: 16 },
  { paramName: "bars", title: "Bars", type: "slider", defaultValue: 10, minValue: 4, maxValue: 16 },
  { paramName: "beats", title: "Beats per loop", type: "slider", defaultValue: 16, minValue: 4, maxValue: 32 },
  { paramName: "colors", title: "Low, middle, high", type: "color-well", defaultValue: 0,
    options: [["0x10D030", "0xFFD020", "0xFF1810"], ["0xFF1420", "0xFFC030", "0xF4F8FF"], ["0x2060FF", "0x30E0E0", "0xF4F8FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1984;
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

  var low = hex(p.colors[0]), mid = hex(p.colors[1]), high = hex(p.colors[2]);
  var BARS = p.bars, BEATS = p.beats;
  var bars = [];
  for (k = 0; k < BARS; k++) { bars.push({ r1: 1 + Math.floor(rnd() * 4), p1: rnd(), r2: 3 + Math.floor(rnd() * 6), p2: rnd() }); }
  var levels = new Array(BARS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Jingle Bars";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var kick = Math.pow(1 - frac(t * BEATS), 2.5);                 // 1 on the beat, falling away after it
    for (k = 0; k < BARS; k++) {
      var bar = bars[k];
      var tune = (0.5 + 0.5 * Math.sin(TAU * (t * bar.r1 + bar.p1))) * (0.55 + 0.45 * Math.sin(TAU * (t * bar.r2 + bar.p2)));
      levels[k] = 0.2 + 0.78 * Math.pow(Math.max(0, tune), 0.55) * (0.6 + 0.4 * kick);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        r = 0.25 + kick * 0.85; g = 0.22 + kick * 0.8; b = 0.15 + kick * 0.7;
      } else {
        var across = frac(TH[i]) * BARS, which = Math.min(BARS - 1, Math.floor(across));
        var gap = Math.pow(Math.sin(Math.PI * (across - which)), 0.6);         // dark lines between the bars
        var h = H[i], top = levels[which];
        if (h <= top) {
          var c = h < 0.5 ? [low[0] + (mid[0] - low[0]) * smooth(0.3, 0.5, h), low[1] + (mid[1] - low[1]) * smooth(0.3, 0.5, h), low[2] + (mid[2] - low[2]) * smooth(0.3, 0.5, h)]
                          : [mid[0] + (high[0] - mid[0]) * smooth(0.55, 0.78, h), mid[1] + (high[1] - mid[1]) * smooth(0.55, 0.78, h), mid[2] + (high[2] - mid[2]) * smooth(0.55, 0.78, h)];
          var cap = Math.exp(-Math.pow((top - h) / 0.03, 2));                   // the bright cap on top of each bar
          r = (c[0] * 0.85 + cap) * gap; g = (c[1] * 0.85 + cap) * gap; b = (c[2] * 0.85 + cap) * gap;
        } else { r = 0.012; g = 0.015; b = 0.03; }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
