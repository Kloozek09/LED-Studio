// Frozen Aurora
// A winter night: curtains of northern lights ripple round the tree and drift upward through icy colours,
// with glints of frost and a cold white star. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "flow", title: "Flow", type: "slider", defaultValue: 2, minValue: 1, maxValue: 4 },
  { paramName: "frost", title: "Frost glints", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Aurora colours", type: "color-well", defaultValue: 0,
    options: [["0x00FFB0", "0x1E6BFF", "0x9A3CFF"], ["0x3CFF5A", "0x00D8C8", "0xFF4FB0"], ["0xBFE9FF", "0x4B8DFF", "0x0A2A8A"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 9007;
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

  var pal = [hex(p.colors[0]), hex(p.colors[1]), hex(p.colors[2])];
  function palette(v, out) {                      // a smooth ring through the three colours
    var x = frac(v) * 3, a = Math.floor(x) % 3, bIdx = (a + 1) % 3, m = x - Math.floor(x);
    m = m * m * (3 - 2 * m);
    out[0] = pal[a][0] + (pal[bIdx][0] - pal[a][0]) * m; out[1] = pal[a][1] + (pal[bIdx][1] - pal[a][1]) * m; out[2] = pal[a][2] + (pal[bIdx][2] - pal[a][2]) * m;
  }
  var glOn = new Array(n), glPhase = new Array(n), glRate = new Array(n);
  for (i = 0; i < n; i++) { glOn[i] = rnd() < p.frost * 0.014; glPhase[i] = rnd(); glRate[i] = 2 + Math.floor(rnd() * 4); }

  var col = [0, 0, 0];
  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Frozen Aurora";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        // the star: cold white, shimmering from the middle out
        var sh = 0.62 + 0.3 * Math.sin(TAU * (t * 3 - starD[i] * 0.9));
        r = 0.72 * sh; g = 0.88 * sh; b = 1.0 * sh;
      } else {
        var h = H[i], th = TH[i];
        // curtains: vertical folds that sway sideways as they hang
        var sway = 0.3 * Math.sin(TAU * (h * 1.3 + t * p.flow)) + 0.12 * Math.sin(TAU * (h * 3.1 - t * 3));
        var curtain = Math.pow(0.5 + 0.5 * Math.sin(TAU * (th * 4 + sway + t)), 2);
        // slow bands of brightness climbing the tree
        var rise = 0.5 + 0.5 * Math.sin(TAU * (h * 1.2 - t * p.flow + 0.5 * th));
        var glow = (0.16 + 0.84 * curtain) * (0.38 + 0.62 * rise) * 1.3;
        palette(h * 0.7 + 0.22 * Math.sin(TAU * (th + t)) + t, col);
        r = col[0] * glow; g = col[1] * glow; b = col[2] * glow + 0.05;   // a trace of deep blue everywhere
        if (glOn[i]) {
          var gl = Math.pow(Math.max(0, Math.sin(TAU * (t * glRate[i] + glPhase[i]))), 18);
          r += gl * 0.85; g += gl * 0.95; b += gl;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
