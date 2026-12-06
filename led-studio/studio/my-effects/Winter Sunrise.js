// Winter Sunrise
// A slow, soft gradient: the colours of a winter dawn drift up through the tree, deep indigo giving way to
// violet, rose, orange and gold and round again, with a faint ripple across it. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 60 },
  { paramName: "spread", title: "Colours on the tree at once", type: "slider", defaultValue: 4, minValue: 1, maxValue: 9 },
  { paramName: "ripple", title: "Ripple", type: "slider", defaultValue: 4, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Dawn colours", type: "color-well", defaultValue: 0,
    options: [["0x10106A", "0x7A20C8", "0xFF2A78", "0xFF8A18", "0xFFD860"],
              ["0x041848", "0x0A6AC8", "0x20D8C8", "0xA8FFE0", "0xF0FFFF"],
              ["0x3A0A00", "0xC81800", "0xFF7A00", "0xFFC840", "0xFFF2C0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6600;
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

  var pal = p.colors.map(hex), N = pal.length;
  function palette(v, out) {                       // a smooth ring through all the colours
    var x = frac(v) * N, a = Math.floor(x) % N, c = (a + 1) % N, m = x - Math.floor(x);
    m = m * m * (3 - 2 * m);
    out[0] = pal[a][0] + (pal[c][0] - pal[a][0]) * m; out[1] = pal[a][1] + (pal[c][1] - pal[a][1]) * m; out[2] = pal[a][2] + (pal[c][2] - pal[a][2]) * m;
  }
  var span = p.spread * 0.09, rip = p.ripple * 0.012, col = [0, 0, 0];

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Winter Sunrise";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        palette(span * 1.08 - t + 0.5 / N, col);
        var sg = 0.85 + 0.15 * Math.sin(TAU * (t * 3 - starD[i]));
        put(frame, i, col[0] * sg + 0.12, col[1] * sg + 0.12, col[2] * sg + 0.12);
      } else {
        palette(H[i] * span - t + rip * Math.sin(TAU * (TH[i] * 2 + t * 2)) + rip * 0.5 * Math.sin(TAU * (TH[i] * 3 - H[i] * 2 - t * 3)), col);
        var level = 0.72 + 0.28 * Math.sin(TAU * (H[i] * 1.3 - t * 2 + TH[i]));
        put(frame, i, col[0] * level, col[1] * level, col[2] * level);
      }
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
