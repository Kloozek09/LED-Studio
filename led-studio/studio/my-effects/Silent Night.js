// Silent Night
// The calmest of the set: a deep blue tree breathing slowly, a few distant stars, one soft beam of moonlight
// gliding round once per loop, and a warm star keeping watch on top. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 60 },
  { paramName: "stars", title: "Stars", type: "slider", defaultValue: 4, minValue: 0, maxValue: 9 },
  { paramName: "beam", title: "Moonbeam", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Night, moonlight, star", type: "color-well", defaultValue: 0,
    options: [["0x06184A", "0xD8E6FF", "0xFFD890"], ["0x1A0A40", "0xF0D8FF", "0xFFFFFF"], ["0x04281E", "0xE0FFF0", "0xFFE0A0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1818;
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

  var night = hex(p.colors[0]), moon = hex(p.colors[1]), starCol = hex(p.colors[2]);
  var on = new Array(n), phase = new Array(n), rate = new Array(n);
  for (i = 0; i < n; i++) { on[i] = rnd() < p.stars * 0.03; phase[i] = rnd(); rate[i] = 1 + Math.floor(rnd() * 3); }
  var beamAmount = p.beam * 0.09;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Silent Night";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var glow = 0.8 + 0.15 * Math.sin(TAU * (t * 2 - starD[i] * 0.4));
        r = starCol[0] * glow; g = starCol[1] * glow; b = starCol[2] * glow;
      } else {
        var breathe = 0.9 + 0.35 * Math.sin(TAU * (t * 2 - H[i] * 0.6));
        r = night[0] * breathe; g = night[1] * breathe; b = night[2] * breathe;
        // moonlight: a soft vertical beam that travels once round the tree, a little ahead at the top
        var side = frac(TH[i] - t - H[i] * 0.15 + 0.5) - 0.5;
        var beam = Math.exp(-(side * side) / 0.012) * beamAmount;
        r += moon[0] * beam; g += moon[1] * beam; b += moon[2] * beam;
        if (on[i]) {
          var tw = Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * rate[i] + phase[i])), 6) * 0.7;
          r += tw; g += tw; b += tw;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
