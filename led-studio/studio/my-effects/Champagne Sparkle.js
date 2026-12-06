// Champagne Sparkle
// The elegant one: a soft champagne glow over the whole tree, alive with pin-sharp white glitter, and a band
// of extra sparkle that sweeps slowly upward. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "glitter", title: "Glitter", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "glow", title: "Background glow", type: "slider", defaultValue: 4, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Glow, glitter", type: "color-well", defaultValue: 0,
    options: [["0xFFC878", "0xFFFFFF"], ["0xFF9A8A", "0xFFF0E6"], ["0x9CC8FF", "0xFFFFFF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 7777;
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

  var glowCol = hex(p.colors[0]), pop = hex(p.colors[1]);
  // every LED gets its own moments to flash
  var on = new Array(n), rate = new Array(n), phase = new Array(n), on2 = new Array(n), rate2 = new Array(n), phase2 = new Array(n);
  for (i = 0; i < n; i++) {
    on[i] = rnd() < 0.25 + p.glitter * 0.07; rate[i] = 2 + Math.floor(rnd() * 6); phase[i] = rnd();
    on2[i] = rnd() < p.glitter * 0.06; rate2[i] = 5 + Math.floor(rnd() * 8); phase2[i] = rnd();
  }
  var level = 0.16 + p.glow * 0.065;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Champagne Sparkle";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, s;
      if (i >= starStart) {
        s = 0.7 + 0.25 * Math.sin(TAU * (t * 4 - starD[i]));
        var glint = Math.pow(Math.max(0, Math.sin(TAU * (t * rate2[i] + phase2[i]))), 8);
        r = glowCol[0] * s + glint; g = glowCol[1] * s + glint; b = glowCol[2] * s + glint;
      } else {
        var h = H[i];
        var shimmer = level * (0.8 + 0.2 * Math.sin(TAU * (t * 2 + h * 2 + TH[i])));
        // the sweep: a wide band climbing the tree, inside which the glitter is stronger
        var d = frac(h - t + 0.5) - 0.5, sweep = 0.45 + 0.75 * Math.exp(-(d * d) / 0.02);
        var sparkle = 0;
        if (on[i]) { sparkle = Math.pow(Math.max(0, Math.sin(TAU * (t * rate[i] + phase[i]))), 24); }
        if (on2[i]) { sparkle = Math.max(sparkle, Math.pow(Math.max(0, Math.sin(TAU * (t * rate2[i] + phase2[i]))), 30)); }
        sparkle *= sweep;
        r = glowCol[0] * shimmer + pop[0] * sparkle; g = glowCol[1] * shimmer + pop[1] * sparkle; b = glowCol[2] * shimmer + pop[2] * sparkle;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
