// Gingerbread
// The tree as a gingerbread house: warm baked brown all over, white icing poured over the top that drips
// slowly down in runs, a piped icing zigzag lower down, and bright gumdrops stuck on. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 18, minValue: 10, maxValue: 36 },
  { paramName: "drips", title: "Icing drips", type: "slider", defaultValue: 8, minValue: 4, maxValue: 14 },
  { paramName: "gumdrops", title: "Gumdrops", type: "slider", defaultValue: 16, minValue: 0, maxValue: 30 },
  { paramName: "colors", title: "Gumdrop colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1830", "0x20D040", "0xFFD020", "0x3070FF", "0xFF40C0"], ["0xFF1830", "0x20D040", "0xFF1830", "0x20D040", "0xF4F8FF"], ["0xFF80B0", "0x80E0FF", "0xFFE080", "0xA0FF90", "0xD0A0FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 2512;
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

  var cols = p.colors.map(hex), DRIPS = p.drips, DROPS = p.gumdrops, BALL = 0.085;
  var drips = [];
  for (k = 0; k < DRIPS; k++) { drips.push({ angle: (k + rnd() * 0.6) / DRIPS, rate: 1 + Math.floor(rnd() * 2), phase: rnd(), reach: 0.06 + rnd() * 0.1 }); }
  var drops = [];
  for (k = 0; k < DROPS; k++) {
    var dh = 0.05 + 0.5 * (k + 0.5) / DROPS + (rnd() - 0.5) * 0.03, da = (k * 0.61803 + rnd() * 0.08) * TAU, dr = widthAt(dh) * 0.95;
    drops.push({ x: cx + Math.cos(da) * dr, y: yLo + dh * (yHi - yLo), z: cz + Math.sin(da) * dr, colour: cols[k % cols.length], phase: rnd() });
  }
  var dropOf = new Array(n), dropAmt = new Array(n);
  for (i = 0; i < n; i++) {
    dropOf[i] = -1; dropAmt[i] = 0;
    for (k = 0; k < DROPS; k++) {
      var e2 = (Math.pow(X[i] - drops[k].x, 2) + Math.pow(Y[i] - drops[k].y, 2) + Math.pow(Z[i] - drops[k].z, 2)) / (BALL * BALL), a = Math.exp(-e2 * e2);
      if (a > dropAmt[i]) { dropAmt[i] = a; dropOf[i] = k; }
    }
    if (dropAmt[i] < 0.05) { dropOf[i] = -1; }
  }
  var sugar = new Array(n), sRate = new Array(n);
  for (i = 0; i < n; i++) { sugar[i] = rnd(); sRate[i] = 3 + Math.floor(rnd() * 6); }
  var edgeAt = new Array(DRIPS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Gingerbread";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < DRIPS; k++) { edgeAt[k] = drips[k].reach * (0.6 + 0.4 * Math.sin(TAU * (t * drips[k].rate + drips[k].phase))); }   // each run lengthens and draws back
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.7 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * sRate[i] + sugar[i])), 3);
        r = sg; g = sg; b = sg * 0.95;
      } else {
        var h = H[i], th = TH[i];
        var bake = 0.5 + 0.1 * Math.sin(TAU * (h * 2 + th - t));
        r = 0.62 * bake; g = 0.24 * bake; b = 0.035 * bake;                 // gingerbread
        // where the icing ends at this point round the tree: a scalloped edge, lower wherever a drip runs
        var edge = 0.7 - 0.035 * (0.5 + 0.5 * Math.cos(TAU * th * DRIPS));
        for (k = 0; k < DRIPS; k++) { var side = frac(th - drips[k].angle + 0.5) - 0.5; edge -= edgeAt[k] * Math.exp(-(side * side) / 0.0006); }
        var icing = smooth(edge - 0.012, edge + 0.012, h);
        var piped = Math.exp(-Math.pow((h - (0.3 + 0.03 * Math.sin(TAU * th * 9))) / 0.013, 2));    // a zigzag line of piped icing
        icing = Math.max(icing, piped);
        if (icing > 0) {
          var glint = 0.82 + 0.18 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * sRate[i] + sugar[i])), 4);
          r = r * (1 - icing) + glint * icing; g = g * (1 - icing) + glint * icing; b = b * (1 - icing) + glint * 0.94 * icing;
        }
        if (dropOf[i] >= 0) {
          var drop = drops[dropOf[i]], w = dropAmt[i], shine = 0.8 + 0.2 * Math.sin(TAU * (t * 2 + drop.phase));
          r = r * (1 - w) + drop.colour[0] * shine * w; g = g * (1 - w) + drop.colour[1] * shine * w; b = b * (1 - w) + drop.colour[2] * shine * w;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
