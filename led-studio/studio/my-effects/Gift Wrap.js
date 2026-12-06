// Gift Wrap
// The tree as a wrapped present: one rich colour all over, shimmering ribbons running from top to bottom and
// one tied round the middle, turning slowly, with the star as the bow. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "ribbons", title: "Ribbons", type: "slider", defaultValue: 4, minValue: 2, maxValue: 8 },
  { paramName: "shimmer", title: "Shimmer", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Paper, ribbon", type: "color-well", defaultValue: 0,
    options: [["0xD80018", "0xFFC238"], ["0x008A2E", "0xFF2030"], ["0x1040D0", "0xE8F2FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 2412;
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

  var paper = hex(p.colors[0]), ribbon = hex(p.colors[1]), RIBBONS = p.ribbons;
  var spOn = new Array(n), spPhase = new Array(n), spRate = new Array(n);
  for (i = 0; i < n; i++) { spOn[i] = rnd() < 0.5; spPhase[i] = rnd(); spRate[i] = 3 + Math.floor(rnd() * 6); }
  var W = Math.min(0.04, 0.2 / RIBBONS), amount = p.shimmer / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Gift Wrap";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var bow = 0.75 + 0.25 * Math.sin(TAU * (t * 4 - starD[i]));
        r = ribbon[0] * bow; g = ribbon[1] * bow; b = ribbon[2] * bow;
      } else {
        var h = H[i];
        // the paper: one colour with a soft sheen sliding across it
        var sheen = 0.62 + 0.2 * Math.sin(TAU * (TH[i] + h * 0.8 - t));
        r = paper[0] * sheen; g = paper[1] * sheen; b = paper[2] * sheen;
        // ribbons from top to bottom, turning slowly, and one round the middle
        var side = frac(RIBBONS * (TH[i] - t / RIBBONS) + 0.5) - 0.5;
        var along = Math.exp(-(side * side) / (W * W * RIBBONS * RIBBONS));
        var around = Math.exp(-Math.pow((h - 0.42) / 0.045, 2));
        var on = Math.max(along, around);
        if (on > 0.02) {
          var glint = spOn[i] ? Math.pow(Math.max(0, Math.sin(TAU * (t * spRate[i] + spPhase[i]))), 8) * amount : 0;
          var lit = 0.78 + 0.22 * Math.sin(TAU * (h * 3 - t * 3));
          r = r * (1 - on) + (ribbon[0] * lit + glint) * on;
          g = g * (1 - on) + (ribbon[1] * lit + glint) * on;
          b = b * (1 - on) + (ribbon[2] * lit + glint) * on;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
