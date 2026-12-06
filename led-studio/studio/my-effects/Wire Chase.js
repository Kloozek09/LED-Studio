// Wire Chase
// This one follows the actual wiring rather than the tree's shape: coloured lights race along every strand
// from its controller out to its tip, one after another with glowing tails, so you can watch the strings
// themselves. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 30 },
  { paramName: "runners", title: "Lights per strand", type: "slider", defaultValue: 5, minValue: 1, maxValue: 12 },
  { paramName: "tail", title: "Tail length", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Light colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1420", "0x10D038", "0xFFB820", "0x2868FF"], ["0xFFFFFF", "0xFFD070", "0xFFFFFF", "0xFFD070"], ["0x30E0E0", "0xFF30B0", "0x8050FF", "0xF0F6FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1212;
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

  var cols = p.colors.map(hex), P = cols.length, RUNNERS = p.runners;
  var tail = 0.1 + p.tail * 0.09;
  // On this tree each controller feeds two strands from the middle. Elsewhere, treat it as one long strand.
  var strands = n === 1674 ? [[0, 300], [300, 300], [600, 200], [800, 200], [1000, 300], [1300, 300]] : [[0, starStart]];
  var along = new Array(n);                                      // 0 at the controller end of a strand, 1 at its tip
  for (i = 0; i < n; i++) { along[i] = -1; }
  strands.forEach(function (s, si) { for (var j = 0; j < s[1]; j++) { along[s[0] + j] = j / s[1] + si * 0.37; } });

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Wire Chase";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart || along[i] < 0) {
        var sg = 0.55 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * P * 2 - (starD[i] || 0))), 2);
        r = 1.0 * sg; g = 0.82 * sg; b = 0.4 * sg;
      } else {
        // a whole number of lights passes every point each loop, and that number is a multiple of the colours,
        // so the pattern joins up perfectly at the loop point
        var v = along[i] * RUNNERS - t * P;
        var which = Math.floor(v), back = 1 - (v - which);
        var c = cols[((which % P) + P) % P];
        var trail = back < tail ? Math.pow(1 - back / tail, 2) : 0;
        var head = Math.exp(-(back * back) / 0.002);
        r = c[0] * (0.035 + trail) + head; g = c[1] * (0.035 + trail) + head; b = c[2] * (0.035 + trail) + head;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
