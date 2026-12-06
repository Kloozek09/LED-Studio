// Merry-Go-Round
// The tree is sliced into rings, and round each ring runs a pair of bright lights with glowing tails. Every
// ring turns the opposite way to the ones above and below it, each in its own colour. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 24 },
  { paramName: "rings", title: "Rings", type: "slider", defaultValue: 7, minValue: 3, maxValue: 12 },
  { paramName: "tail", title: "Tail length", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Ring colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1420", "0x10C838", "0xFFB820", "0xF0F6FF"], ["0x2868FF", "0x30E0E0", "0xF0F6FF", "0x9050FF"], ["0xFFB820", "0xFF6A10", "0xFFE0A0", "0xFF2A10"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3600;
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

  var cols = p.colors.map(hex), RINGS = p.rings, RUNNERS = 2;
  var tail = 0.12 + p.tail * 0.085;
  var offsets = [];
  for (k = 0; k < RINGS; k++) { offsets.push(rnd()); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Merry-Go-Round";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var spin = 0.5 + 0.5 * Math.sin(TAU * (t * 4 - starD[i] * 1.5));
        r = 1.0 * (0.5 + 0.5 * spin); g = 0.8 * (0.5 + 0.5 * spin); b = 0.3 * (0.4 + 0.6 * spin);
      } else {
        var level = H[i] * RINGS, ring = Math.min(RINGS - 1, Math.floor(level));
        var band = yHi > yLo ? Math.pow(Math.sin(Math.PI * (level - ring)), 0.7) : 1;   // dark seams between the rings (none when the lights are all at one height)
        var dir = ring % 2 ? -1 : 1, col = cols[ring % cols.length];
        // 0 at a runner's head, rising to 1 just in front of it; so the tail is where this is small
        var back = dir > 0 ? 1 - frac(RUNNERS * (TH[i] + offsets[ring]) - t * 2) : frac(RUNNERS * (TH[i] + offsets[ring]) + t * 2);
        var trail = back < tail ? Math.pow(1 - back / tail, 2) : 0;
        var head = Math.exp(-(back * back) / 0.0012);
        var lit = (0.06 + trail * 0.94) * band;
        r = col[0] * lit + head * band; g = col[1] * lit + head * band; b = col[2] * lit + head * band;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
