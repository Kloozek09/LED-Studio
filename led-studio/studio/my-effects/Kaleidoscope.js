// Kaleidoscope
// Mirrored jewel patterns bloom and fold round the tree like the view down a kaleidoscope, with fine bright
// lines where the colours meet. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 18, minValue: 8, maxValue: 40 },
  { paramName: "mirrors", title: "Mirrors", type: "slider", defaultValue: 5, minValue: 3, maxValue: 10 },
  { paramName: "detail", title: "Detail", type: "slider", defaultValue: 2, minValue: 1, maxValue: 7 },
  { paramName: "lines", title: "Bright lines", type: "slider", defaultValue: 3, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Jewel colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1E6E", "0x18D6FF"], ["0xFFB400", "0x7A1BFF"], ["0x16E06A", "0xFF2A1A"], ["0xFFFFFF", "0x2040FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4808;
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
  animation.title = "Kaleidoscope";
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var P = [A, B, [A[0] * 0.10 + B[0] * 0.06, A[1] * 0.06 + B[1] * 0.10, A[2] * 0.10 + B[2] * 0.10], [B[0] * 0.7 + A[2] * 0.3, B[1] * 0.5 + A[0] * 0.4, B[2] * 0.6 + A[1] * 0.4]];
  var sym = Math.round(p.mirrors), det = p.detail, out = [0, 0, 0];
  function pal(v) {                                          // a loop of colour: first, second, deep shadow, a blend, and round again
    v = frac(v) * 4;
    var q = Math.floor(v), m = v - q, c0 = P[q % 4], c1 = P[(q + 1) % 4];
    m = m * m * (3 - 2 * m);
    out[0] = c0[0] + (c1[0] - c0[0]) * m; out[1] = c0[1] + (c1[1] - c0[1]) * m; out[2] = c0[2] + (c1[2] - c0[2]) * m;
    return out;
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var c, line;
      if (i >= starStart) {
        c = Math.sin(TAU * (starD[i] * 1.2 - t * 3));
        pal(c * 0.3 + t * 2 + 0.1);
        line = Math.pow(1 - starD[i], 3) * 0.6;
      } else {
        var u = Math.abs(frac((TH[i] + t / sym) * sym) - 0.5) * 2;               // fold the tree into mirrored wedges
        var hh = H[i] - 0.5;
        var v1 = Math.sin(TAU * (u * det * 0.5 + 0.35 * Math.sin(TAU * (H[i] * 2 - t))));
        var v2 = Math.sin(TAU * (H[i] * det * 0.7 - t * 2 + u * u * 0.8));
        var v3 = Math.sin(TAU * (Math.sqrt(u * u + hh * hh * 4) * det * 0.5 - t * 3));
        c = (v1 + v2 + v3) / 3;
        pal(c * 0.7 + t + H[i] * 0.25);
        line = Math.exp(-Math.pow(c / 0.045, 2)) * p.lines * 0.11;
      }
      put(frame, i, out[0] + line, out[1] + line, out[2] + line);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
