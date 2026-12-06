// Retro Bulbs
// Old-fashioned big coloured bulbs. Neighbouring LEDs are grouped into "bulbs" of one colour, and the set runs
// through four classic routines in turn: all on, colour chase, a wave up the tree, and random twinkling,
// melting from one into the next. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 40 },
  { paramName: "size", title: "Bulb size", type: "slider", defaultValue: 4, minValue: 2, maxValue: 7 },
  { paramName: "gaps", title: "Dark gaps between bulbs", type: "slider", defaultValue: 3, minValue: 0, maxValue: 6 },
  { paramName: "colors", title: "Bulb colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1206", "0x00D828", "0x1038FF", "0xFF8A00", "0xFF18B4"],
              ["0xFF1206", "0x00D828", "0xFFD000", "0xFF1206", "0x00D828"],
              ["0xFF8FB0", "0x8FE8FF", "0xFFE48F", "0xA8FF9A", "0xC9A0FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1957;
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

  var cols = p.colors.map(hex), COLOURS = cols.length;
  // Cut space into small boxes; every LED in a box belongs to the same bulb.
  var cell = 0.05 + p.size * 0.028, bulbs = {}, bulbOf = new Array(n);
  for (i = 0; i < starStart; i++) {
    var key = Math.floor(X[i] / cell) + "," + Math.floor(Y[i] / (cell * 0.55)) + "," + Math.floor(Z[i] / cell);
    if (!bulbs[key]) { bulbs[key] = { colour: Math.floor(rnd() * COLOURS), lit: rnd() >= p.gaps * 0.07, phase: rnd(), rate: 3 + Math.floor(rnd() * 5) }; }
    bulbOf[i] = bulbs[key];
  }

  // The four routines take turns; each fades in and out around its own quarter of the loop.
  function share(t, centre) { return Math.max(0, Math.cos(TAU * (t - centre))); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Retro Bulbs";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var wOn = share(t, 0.125), wChase = share(t, 0.375), wWave = share(t, 0.625), wTwinkle = share(t, 0.875);
    var wSum = wOn + wChase + wWave + wTwinkle;
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var beat = 0.72 + 0.22 * Math.sin(TAU * (t * 8 - starD[i]));
        r = 1.0 * beat; g = 0.78 * beat; b = 0.2 * beat;
      } else {
        var bulb = bulbOf[i];
        if (!bulb.lit) { r = 0; g = 0.05; b = 0.012; }               // unlit gaps: a hint of green so the tree shape stays
        else {
          var c = cols[bulb.colour];
          var chase = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.cos(TAU * (bulb.colour / COLOURS - t * 12)), 3);
          var wave = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(TAU * (H[i] * 1.5 - t * 8)));
          var twinkle = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * bulb.rate + bulb.phase)), 2);
          var level = (wOn * 0.95 + wChase * chase + wWave * wave + wTwinkle * twinkle) / wSum;
          r = c[0] * level; g = c[1] * level; b = c[2] * level;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
