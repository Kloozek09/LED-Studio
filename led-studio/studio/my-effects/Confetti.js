// Confetti
// A party on a dark tree: scraps of bright colour tumble down through it, flickering as they turn, with
// little pops of gold going off among them. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 14, minValue: 8, maxValue: 30 },
  { paramName: "amount", title: "How much confetti", type: "slider", defaultValue: 7, minValue: 1, maxValue: 9 },
  { paramName: "pops", title: "Gold pops", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Confetti colours", type: "color-well", defaultValue: 0,
    options: [["0xFF2040", "0x20D0FF", "0xFFD020", "0x40FF60", "0xFF40E0"], ["0xFF1420", "0x10C838", "0xFFC030", "0xF4F8FF", "0xFF1420"], ["0xFFD070", "0xF4F8FF", "0xC0C8D8", "0xFFD070", "0xF4F8FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3112;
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

  var cols = p.colors.map(hex);
  var bits = [], count = p.amount * 18;
  for (k = 0; k < count; k++) {
    bits.push({ angle: rnd(), phase: rnd(), falls: 2 + Math.floor(rnd() * 3), sway: 0.02 + rnd() * 0.05, swayRate: 2 + Math.floor(rnd() * 4), depth: 0.65 + rnd() * 0.4, colour: cols[Math.floor(rnd() * cols.length)], turn: 6 + Math.floor(rnd() * 10) });
  }
  var BIT = 0.085, bx = new Array(count), by = new Array(count), bz = new Array(count), bb = new Array(count);
  var popOn = new Array(n), popPhase = new Array(n), popRate = new Array(n);
  for (i = 0; i < n; i++) { popOn[i] = rnd() < p.pops * 0.012; popPhase[i] = rnd(); popRate[i] = 2 + Math.floor(rnd() * 5); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Confetti";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var c = bits[k], fh = 1.08 - frac(t * c.falls + c.phase) * 1.16;
      var fa = (c.angle + c.sway * Math.sin(TAU * (t * c.swayRate + c.phase))) * TAU, fr = widthAt(Math.max(0, Math.min(1, fh))) * c.depth;
      bx[k] = cx + Math.cos(fa) * fr; bz[k] = cz + Math.sin(fa) * fr; by[k] = yLo + fh * (yHi - yLo);
      bb[k] = 0.6 + 0.4 * Math.abs(Math.sin(TAU * (t * c.turn + c.phase)));        // catching the light as it turns
    }
    for (i = 0; i < n; i++) {
      var r = 0.02, g = 0.012, b = 0.05;
      if (i >= starStart) {
        var sg = 0.6 + 0.4 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * 6 - starD[i] * 2)), 2);
        r = 1.0 * sg; g = 0.8 * sg; b = 0.3 * sg;
      } else {
        var best = 0, bestK = -1;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - by[k];
          if (dy > BIT * 2 || dy < -BIT * 2) { continue; }
          var dx = X[i] - bx[k], dz = Z[i] - bz[k], d2 = (dx * dx + dy * dy + dz * dz) / (BIT * BIT);
          if (d2 < 5) { var w = Math.exp(-d2 * d2) * bb[k]; if (w > best) { best = w; bestK = k; } }
        }
        if (bestK >= 0) { var col = bits[bestK].colour; r += col[0] * best; g += col[1] * best; b += col[2] * best; }
        if (popOn[i]) { var pop = Math.pow(Math.max(0, Math.sin(TAU * (t * popRate[i] + popPhase[i]))), 20); r += pop; g += pop * 0.82; b += pop * 0.35; }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
