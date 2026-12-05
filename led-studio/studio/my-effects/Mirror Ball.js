// Mirror Ball
// Party time: bright spots of light sweep round the tree as if thrown by a mirror ball, a second fainter layer
// drifts the other way, and the star glitters like the ball itself. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 6, maxValue: 40 },
  { paramName: "spots", title: "Spots round the tree", type: "slider", defaultValue: 8, minValue: 4, maxValue: 14 },
  { paramName: "speed", title: "Turns per loop", type: "slider", defaultValue: 1, minValue: 1, maxValue: 4 },
  { paramName: "colors", title: "Spots and room light", type: "color-well", defaultValue: 0,
    options: [["0xFFFFFF", "0x3A20FF"], ["0xFFF0C8", "0xFF1E5A"], ["0xE0FFFF", "0x00A070"], ["0xFFE6FF", "0xFF7A00"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4404;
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
  animation.title = "Mirror Ball";
  var spot = hex(p.colors[0]), wash = hex(p.colors[1]);
  var cols = Math.round(p.spots), rows = Math.max(3, Math.round(cols * 0.9)), turns = Math.round(p.speed);
  function hash(a, b) { return frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453); }
  var cell = [0, 0];
  function layer(th, h, nc, nr, shift, size) {              // a brick pattern of round spots; returns brightness and the spot's own random number
    var v = h * nr, cy = Math.floor(v), uu = frac(th - shift) * nc + (cy % 2) * 0.5, fx = Math.floor(uu);
    var hsh = hash(fx % nc, cy), dx = uu - fx - 0.5, dy = v - cy - 0.5;
    cell[1] = hsh;
    cell[0] = hsh < 0.14 ? 0 : 1 - smooth(size * 0.55, size, Math.sqrt(dx * dx + dy * dy));
    return cell;
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.22 + 0.9 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 5))))), 5);   // glittering facets
        r = spot[0] * a + wash[0] * 0.15; g = spot[1] * a + wash[1] * 0.15; b = spot[2] * a + wash[2] * 0.15;
      } else {
        var w = 0.11 + 0.07 * Math.sin(TAU * (H[i] * 1.5 + t)) + 0.04 * Math.sin(TAU * (TH[i] + t * 2));          // the coloured room light
        r = wash[0] * w; g = wash[1] * w; b = wash[2] * w;
        layer(TH[i], H[i], cols, rows, t * turns, 0.36);
        a = cell[0] * (0.8 + 0.2 * Math.sin(TAU * (cell[1] + t * 3)));
        var tint = cell[1] > 0.72 ? 0.55 : 0;                                    // some spots pick up the room colour
        r += (spot[0] + (wash[0] * 1.6 - spot[0]) * tint) * a; g += (spot[1] + (wash[1] * 1.6 - spot[1]) * tint) * a; b += (spot[2] + (wash[2] * 1.6 - spot[2]) * tint) * a;
        layer(TH[i], H[i] + 0.37, cols * 2, rows * 2, -t * turns, 0.24);
        a = cell[0] * 0.3;
        r += spot[0] * a; g += spot[1] * a; b += spot[2] * a;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
