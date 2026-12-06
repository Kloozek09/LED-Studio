// Candy Cane
// Bold peppermint stripes wound round the tree like a barber's pole, turning slowly, with sugar-crystal
// sparkles and a star that pulses in the same two colours. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 30 },
  { paramName: "stripes", title: "Stripes", type: "slider", defaultValue: 4, minValue: 2, maxValue: 6 },
  { paramName: "twist", title: "Twist", type: "slider", defaultValue: 1, minValue: 1, maxValue: 4 },
  { paramName: "sparkle", title: "Sparkle", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Stripe colours", type: "color-well", defaultValue: 0,
    options: [["0xFF0014", "0xFFF4EC"], ["0x00B43C", "0xFFF4EC"], ["0xFF0014", "0x00B43C"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1225;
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

  var colA = hex(p.colors[0]), colB = hex(p.colors[1]);
  var spOn = new Array(n), spPhase = new Array(n), spRate = new Array(n);
  for (i = 0; i < n; i++) { spOn[i] = rnd() < p.sparkle * 0.022; spPhase[i] = rnd(); spRate[i] = 2 + Math.floor(rnd() * 4); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Candy Cane";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e;
      if (i >= starStart) {
        // the star: rings of the two colours travelling out from its middle
        e = smooth(0.3, 0.7, 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 1.2 - t * 4)));
        r = colA[0] + (colB[0] - colA[0]) * e; g = colA[1] + (colB[1] - colA[1]) * e; b = colA[2] + (colB[2] - colA[2]) * e;
      } else {
        // which stripe this LED is on: position round the trunk plus a twist with height, turning over time
        var s = frac(p.stripes * (TH[i] + p.twist * H[i]) - t * 2);
        e = smooth(0.38, 0.62, 0.5 + 0.5 * Math.sin(TAU * s));           // crisp but not jagged edges
        var shade = 0.82 + 0.18 * Math.sin(TAU * (H[i] * 2 - t));         // a soft sheen sliding up the tree
        r = (colA[0] + (colB[0] - colA[0]) * e) * shade;
        g = (colA[1] + (colB[1] - colA[1]) * e) * shade;
        b = (colA[2] + (colB[2] - colA[2]) * e) * shade;
        if (spOn[i]) {
          var sp = Math.pow(Math.max(0, Math.sin(TAU * (t * spRate[i] + spPhase[i]))), 14);
          r += sp; g += sp; b += sp;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
