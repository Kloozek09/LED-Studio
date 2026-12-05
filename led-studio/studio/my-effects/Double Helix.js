// Double Helix
// Two glowing ribbons wind up the tree like a strand of DNA, turning together, with rungs of light climbing
// between them and pulses of energy racing along each ribbon. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 14, minValue: 6, maxValue: 40 },
  { paramName: "turns", title: "Twists", type: "slider", defaultValue: 2, minValue: 1, maxValue: 4 },
  { paramName: "rungs", title: "Rungs", type: "slider", defaultValue: 10, minValue: 0, maxValue: 20 },
  { paramName: "colors", title: "The two ribbons", type: "color-well", defaultValue: 0,
    options: [["0x00C8FF", "0xFF2DA0"], ["0xFFC400", "0xFF2000"], ["0x30FF70", "0xF4F4FF"], ["0x9A5BFF", "0x00FFD0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4505;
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
  animation.title = "Double Helix";
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var turns = Math.round(p.turns), rungs = Math.round(p.rungs);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e;
      if (i >= starStart) {
        e = 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 0.9 - t * 4));               // the two colours chasing out through the star
        var core = Math.pow(1 - starD[i], 3) * 0.5;
        r = A[0] + (B[0] - A[0]) * e + core; g = A[1] + (B[1] - A[1]) * e + core; b = A[2] + (B[2] - A[2]) * e + core;
      } else {
        var phi = turns * H[i] + t * 2;
        var w = 0.034 * (1 + 1.7 * H[i]);                                        // keeps the ribbons the same thickness all the way up
        var d1 = wrap(TH[i] - phi), d2 = wrap(TH[i] - phi - 0.5);
        var s1 = Math.exp(-(d1 * d1) / (w * w)), s2 = Math.exp(-(d2 * d2) / (w * w));
        var p1 = 0.6 + 0.4 * Math.sin(TAU * (H[i] * 3 - t * 5)), p2 = 0.6 + 0.4 * Math.sin(TAU * (H[i] * 3 - t * 5 + 0.5));
        var white = (Math.pow(s1, 5) * p1 + Math.pow(s2, 5) * p2) * 0.45;        // a hot thread down the middle of each ribbon
        r = 0.006 + A[0] * s1 * p1 + B[0] * s2 * p2 + white;
        g = 0.008 + A[1] * s1 * p1 + B[1] * s2 * p2 + white;
        b = 0.035 + A[2] * s1 * p1 + B[2] * s2 * p2 + white;
        if (rungs > 0) {
          var band = Math.exp(-Math.pow((frac(H[i] * rungs - t * 3) - 0.5) / 0.14, 2)) * 0.38 * (1 - Math.max(s1, s2));
          e = 1 - Math.abs(frac(TH[i] - phi) * 2 - 1);                           // 0 at one ribbon, 1 at the other
          r += (A[0] + (B[0] - A[0]) * e) * band; g += (A[1] + (B[1] - A[1]) * e) * band; b += (A[2] + (B[2] - A[2]) * e) * band;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
