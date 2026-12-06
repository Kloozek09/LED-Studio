// Color Wash
// Colour after colour washes up the tree from the bottom, each new one arriving behind a wavy, glittering
// edge and covering the last. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 8, maxValue: 40 },
  { paramName: "wave", title: "Wavy edge", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "glitter", title: "Glitter on the edge", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Colors, in order", type: "color-well", defaultValue: 0,
    options: [["0xE80018", "0xFFB820", "0x00A838", "0xF4F8FF"], ["0x2050FF", "0x30D8D0", "0xF4F8FF", "0x9040FF"], ["0xFF3090", "0xFFB820", "0xFF5A10", "0xFFE8C0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 9090;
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

  var cols = p.colors.map(hex), K = cols.length, SPREAD = 0.8;
  var gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) { gPhase[i] = rnd(); gRate[i] = 6 + Math.floor(rnd() * 10); }
  var wavy = p.wave * 0.012, glitter = p.glitter / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Color Wash";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      // how far this LED is "up the tree" for the purposes of the wash; the star is the very top
      var q = i >= starStart ? 1.06 : H[i] + wavy * Math.sin(TAU * (TH[i] * 2 + t * 2)) + wavy * 0.6 * Math.sin(TAU * (TH[i] * 5 - t * 3));
      var v = t * K - q * SPREAD + K;                              // goes up by one each time a new colour arrives here
      var idx = Math.floor(v) % K, since = v - Math.floor(v);     // which colour, and how long since it arrived
      var now = cols[idx], before = cols[(idx + K - 1) % K];
      var m = smooth(0, 0.07, since);
      var edge = Math.exp(-(since * since) / 0.004);              // the bright leading edge
      var spark = edge * glitter * (0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3));
      var shade = i >= starStart ? 1 : 0.8 + 0.2 * Math.sin(TAU * (H[i] * 2 - t * 2));
      put(frame, i, (before[0] + (now[0] - before[0]) * m) * shade + spark, (before[1] + (now[1] - before[1]) * m) * shade + spark, (before[2] + (now[2] - before[2]) * m) * shade + spark);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
