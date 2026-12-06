// Starry Night
// After the painting: a night sky in restless blues that flows round the tree in long streaks, and big
// yellow stars each wrapped in turning rings of light. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 48 },
  { paramName: "stars", title: "Stars", type: "slider", defaultValue: 9, minValue: 3, maxValue: 16 },
  { paramName: "swirl", title: "Swirl in the sky", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Deep sky, light sky, stars", type: "color-well", defaultValue: 0,
    options: [["0x061060", "0x2A7AE0", "0xFFD840"], ["0x200A50", "0x8050E0", "0xFFF0C0"], ["0x04283A", "0x20B0A0", "0xFFFFFF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1889;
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

  var deep = hex(p.colors[0]), light = hex(p.colors[1]), gold = hex(p.colors[2]), STARS = p.stars, HALO = 0.26;
  var stars = [];
  for (k = 0; k < STARS; k++) {
    var sh = 0.12 + 0.74 * (k + 0.5) / STARS + (rnd() - 0.5) * 0.05, sa = (k * 0.61803 + rnd() * 0.1) % 1;
    stars.push({ h: sh, angle: sa, y: yLo + sh * (yHi - yLo), radius: widthAt(sh) * 0.95, spin: rnd() < 0.5 ? -1 : 1, phase: rnd() });
  }
  // for each LED: its nearest star, how far away it is, and the direction round that star
  var starOf = new Array(n), dist = new Array(n), turn = new Array(n);
  for (i = 0; i < n; i++) {
    starOf[i] = -1; dist[i] = 9;
    for (k = 0; k < STARS; k++) {
      var st = stars[k];
      var across = (frac(TH[i] - st.angle + 0.5) - 0.5) * TAU * st.radius, up = (Y[i] - st.y) * 1.5;
      var d = Math.sqrt(across * across + up * up);
      if (d < dist[i]) { dist[i] = d; starOf[i] = k; turn[i] = Math.atan2(up, across) / TAU; }
    }
  }
  var wind = p.swirl * 0.035;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Starry Night";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sg = 0.75 + 0.25 * Math.sin(TAU * (starD[i] * 1.5 - t * 4));
        put(frame, i, gold[0] * sg, gold[1] * sg, gold[2] * sg);
        continue;
      }
      var h = H[i], th = TH[i];
      // the sky: long streaks that bend and slide past each other
      var bend = wind * Math.sin(TAU * (h * 2 - t * 2)) + wind * 0.6 * Math.sin(TAU * (th * 2 + h * 3 + t));
      var streak = 0.5 + 0.5 * Math.sin(TAU * (th * 3 + h * 2.5 + bend * 4 - t * 2));
      var streak2 = 0.5 + 0.5 * Math.sin(TAU * (th * 5 - h * 4 + bend * 6 + t * 3));
      var m = streak * 0.7 + streak2 * 0.3;
      var r = deep[0] + (light[0] - deep[0]) * m, g = deep[1] + (light[1] - deep[1]) * m, b = deep[2] + (light[2] - deep[2]) * m;
      var k2 = starOf[i];
      if (k2 >= 0 && dist[i] < HALO * 1.6) {
        var st2 = stars[k2], d2 = dist[i];
        var core = Math.exp(-(d2 * d2) / 0.004);                                 // the star itself
        var rings = 0.5 + 0.5 * Math.sin(TAU * (d2 / 0.085 - t * 3 + turn[i] * st2.spin + st2.phase));   // rings that spiral as they turn
        var halo = Math.exp(-(d2 * d2) / (HALO * HALO)) * (0.3 + 0.7 * rings);
        var w = Math.min(1, core + halo * 0.85);
        r = r * (1 - w) + (gold[0] + core * 0.3) * w; g = g * (1 - w) + (gold[1] + core * 0.3) * w; b = b * (1 - w) + (gold[2] + core * 0.3) * w;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
