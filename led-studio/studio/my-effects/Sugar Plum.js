// Sugar Plum
// Dreamy and slow: soft clouds of pink, violet, teal and gold drift round and up and down inside the tree,
// blending where they meet, like a lava lamp in sweet-shop colours. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 60 },
  { paramName: "clouds", title: "Clouds", type: "slider", defaultValue: 6, minValue: 3, maxValue: 10 },
  { paramName: "size", title: "Cloud size", type: "slider", defaultValue: 5, minValue: 2, maxValue: 9 },
  { paramName: "colors", title: "Cloud colours", type: "color-well", defaultValue: 0,
    options: [["0xFF4FA8", "0x9A48FF", "0x30D8D0", "0xFFC050", "0xFF7AD0"],
              ["0xFF2020", "0x20C040", "0xFFC030", "0xFF2020", "0x20C040"],
              ["0x3080FF", "0x30E0E0", "0xF0F8FF", "0x8050FF", "0x30E0A0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1892;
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

  var cols = p.colors.map(hex), CLOUDS = p.clouds, SIZE = 0.2 + p.size * 0.04;
  var clouds = [];
  for (k = 0; k < CLOUDS; k++) {
    clouds.push({ colour: cols[k % cols.length], angle: rnd(), turns: (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * 2)), mid: 0.25 + rnd() * 0.5, swing: 0.15 + rnd() * 0.25, bob: 1 + Math.floor(rnd() * 2), phase: rnd(), depth: 0.45 + rnd() * 0.4 });
  }
  var px = new Array(CLOUDS), py = new Array(CLOUDS), pz = new Array(CLOUDS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Sugar Plum";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < CLOUDS; k++) {
      var c = clouds[k];
      var ch = Math.max(0.03, Math.min(0.97, c.mid + c.swing * Math.sin(TAU * (t * c.bob + c.phase))));
      var ca = (c.angle + t * c.turns) * TAU, cr = widthAt(ch) * c.depth;
      px[k] = cx + Math.cos(ca) * cr; pz[k] = cz + Math.sin(ca) * cr; py[k] = yLo + ch * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sc = Color.colorWithHueSaturationValue(frac(0.85 + 0.12 * Math.sin(TAU * t)), 0.35, 0.8 + 0.2 * Math.sin(TAU * (t * 3 - starD[i])));
        put(frame, i, sc.r, sc.g, sc.b);
        continue;
      }
      // every cloud adds its colour, weighted by how close it is
      var r = 0, g = 0, b = 0, total = 0;
      for (k = 0; k < CLOUDS; k++) {
        var dx = X[i] - px[k], dy = Y[i] - py[k], dz = Z[i] - pz[k];
        var w = Math.exp(-(dx * dx + dy * dy + dz * dz) / (SIZE * SIZE));
        var col = clouds[k].colour;
        r += col[0] * w; g += col[1] * w; b += col[2] * w; total += w;
      }
      var norm = Math.min(1, total * 1.3) / Math.max(total, 0.0001);      // full brightness inside a cloud, fading away from them
      put(frame, i, r * norm + 0.03, g * norm + 0.005, b * norm + 0.05);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
