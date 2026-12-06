// Tartan
// Christmas plaid: broad bands running up the tree cross broad bands running round it, darker where they
// overlap and threaded with fine bright lines, the whole cloth sliding slowly round and upward. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "upright", title: "Bands round the tree", type: "slider", defaultValue: 5, minValue: 2, maxValue: 9 },
  { paramName: "level", title: "Bands up the tree", type: "slider", defaultValue: 4, minValue: 2, maxValue: 8 },
  { paramName: "colors", title: "Cloth, bands, thread", type: "color-well", defaultValue: 0,
    options: [["0xD00016", "0x006A24", "0xFFC83A"], ["0x0C2A9A", "0x0A6A60", "0xF0F6FF"], ["0x7A0A14", "0x10103A", "0xFF4A30"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1707;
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

  var cloth = hex(p.colors[0]), bandCol = hex(p.colors[1]), thread = hex(p.colors[2]);
  var UP = p.upright, LV = p.level;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Tartan";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.75 + 0.25 * Math.sin(TAU * (t * 2 - starD[i]));
        r = thread[0] * sg; g = thread[1] * sg; b = thread[2] * sg;
      } else {
        var a = frac(UP * TH[i] - t), c = frac(LV * H[i] - t);       // position across one upright band, and one level band
        var up = smooth(0.06, 0.12, a) * (1 - smooth(0.5, 0.56, a));
        var lv = smooth(0.06, 0.12, c) * (1 - smooth(0.5, 0.56, c));
        var cover = up + lv - up * lv;                               // inside either band
        var both = up * lv;                                          // where they cross, the weave is darker
        r = (cloth[0] * (1 - cover) + bandCol[0] * cover) * (1 - both * 0.45);
        g = (cloth[1] * (1 - cover) + bandCol[1] * cover) * (1 - both * 0.45);
        b = (cloth[2] * (1 - cover) + bandCol[2] * cover) * (1 - both * 0.45);
        // fine threads through the middle of the plain stripes
        var line = Math.max(Math.exp(-Math.pow((a - 0.78) / 0.035, 2)), Math.exp(-Math.pow((c - 0.78) / 0.035, 2)));
        r = r * (1 - line) + thread[0] * line; g = g * (1 - line) + thread[1] * line; b = b * (1 - line) + thread[2] * line;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
