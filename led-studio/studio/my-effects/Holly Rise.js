// Holly Rise
// Wide bands of holly green and berry red climb the tree in gentle waves, each edged with a thread of gold,
// with the odd white berry glinting. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "bands", title: "Bands", type: "slider", defaultValue: 3, minValue: 1, maxValue: 6 },
  { paramName: "wave", title: "Waviness", type: "slider", defaultValue: 4, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Band 1, band 2, edging", type: "color-well", defaultValue: 0,
    options: [["0xE00018", "0x00A030", "0xFFC040"], ["0x1848FF", "0xE8F4FF", "0x80E8FF"], ["0xFF2A8A", "0x00B8A8", "0xFFFFFF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 5150;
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

  var colA = hex(p.colors[0]), colB = hex(p.colors[1]), edge = hex(p.colors[2]);
  var bOn = new Array(n), bPhase = new Array(n), bRate = new Array(n);
  for (i = 0; i < n; i++) { bOn[i] = rnd() < 0.07; bPhase[i] = rnd(); bRate[i] = 2 + Math.floor(rnd() * 4); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Holly Rise";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.7 + 0.25 * Math.sin(TAU * (t * 2 - starD[i] * 0.6));
        r = edge[0] * sg; g = edge[1] * sg; b = edge[2] * sg;
      } else {
        // the bands bend as they go round the trunk, so they read as waves rather than flat rings
        var bend = p.wave * 0.012 * Math.sin(TAU * (TH[i] * 2 + t * 2));
        var v = 0.5 + 0.5 * Math.sin(TAU * (H[i] * p.bands - t * 2 + bend * p.bands));
        var e = smooth(0.4, 0.6, v);
        var line = Math.exp(-((v - 0.5) * (v - 0.5)) / 0.006);          // gold where one colour meets the other
        r = (colA[0] + (colB[0] - colA[0]) * e) * (1 - line * 0.8) + edge[0] * line;
        g = (colA[1] + (colB[1] - colA[1]) * e) * (1 - line * 0.8) + edge[1] * line;
        b = (colA[2] + (colB[2] - colA[2]) * e) * (1 - line * 0.8) + edge[2] * line;
        if (bOn[i]) {
          var berry = Math.pow(Math.max(0, Math.sin(TAU * (t * bRate[i] + bPhase[i]))), 12);
          r += berry; g += berry; b += berry;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
