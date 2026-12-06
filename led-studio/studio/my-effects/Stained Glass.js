// Stained Glass
// The tree as a church window: panes of jewel colours with dark leading between them, each pane shimmering
// a little, while a shaft of sunlight moves slowly round and sets the glass it touches ablaze. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "panes", title: "Panes", type: "slider", defaultValue: 38, minValue: 14, maxValue: 70 },
  { paramName: "lead", title: "Leading between panes", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Glass colours", type: "color-well", defaultValue: 0,
    options: [["0xD01020", "0x1040D0", "0x10A040", "0xF0A010", "0x8020C0", "0x10A0B0"],
              ["0xD01020", "0x10A040", "0xF0A010", "0xD01020", "0x10A040", "0xF4F0E0"],
              ["0x1040D0", "0x10A0B0", "0x8020C0", "0xE0F0FF", "0x2070E0", "0x40D0C0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1163;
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

  var cols = p.colors.map(hex), PANES = p.panes;
  var panes = [];
  for (k = 0; k < PANES; k++) {
    var ph = 0.02 + 0.94 * (k + 0.5) / PANES + (rnd() - 0.5) * 0.03, pa = (k * 0.61803 + rnd() * 0.06) * TAU, pr = widthAt(ph) * 0.9;
    panes.push({ x: cx + Math.cos(pa) * pr, y: yLo + ph * (yHi - yLo), z: cz + Math.sin(pa) * pr, colour: cols[Math.floor(rnd() * cols.length)], phase: rnd(), rate: 1 + Math.floor(rnd() * 3) });
  }
  // each LED belongs to its nearest pane; where two panes are almost equally near, that is the leading
  var paneOf = new Array(n), glass = new Array(n), leadWidth = 0.008 + p.lead * 0.007;
  for (i = 0; i < n; i++) {
    var best = 1e9, second = 1e9, which = 0;
    for (k = 0; k < PANES; k++) {
      var d = Math.sqrt(Math.pow(X[i] - panes[k].x, 2) + Math.pow((Y[i] - panes[k].y) * 1.6, 2) + Math.pow(Z[i] - panes[k].z, 2));
      if (d < best) { second = best; best = d; which = k; } else if (d < second) { second = d; }
    }
    paneOf[i] = which; glass[i] = p.lead ? smooth(leadWidth * 0.5, leadWidth * 1.6, second - best) : 1;
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Stained Glass";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sg = 0.75 + 0.2 * Math.sin(TAU * (t * 2 - starD[i]));
        put(frame, i, 1.0 * sg, 0.85 * sg, 0.45 * sg);
        continue;
      }
      var pane = panes[paneOf[i]];
      var side = frac(TH[i] - t + 0.5) - 0.5;
      var sun = Math.exp(-(side * side) / 0.03);                          // the shaft of sunlight
      var level = (0.46 + 0.12 * Math.sin(TAU * (t * pane.rate + pane.phase)) + 0.65 * sun) * (0.04 + 0.96 * glass[i]);
      put(frame, i, pane.colour[0] * level + sun * 0.08 * glass[i], pane.colour[1] * level + sun * 0.08 * glass[i], pane.colour[2] * level + sun * 0.06 * glass[i]);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
