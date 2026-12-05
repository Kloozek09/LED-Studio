// Christmas Jumper
// The tree wears a knitted Christmas jumper: bands of zigzags, fir trees, snowflakes, hearts and diamonds in
// chunky stitches, each band sliding slowly round the opposite way to the next. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 40 },
  { paramName: "stitch", title: "Stitch size", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "scroll", title: "Sliding", type: "slider", defaultValue: 2, minValue: 0, maxValue: 5 },
  { paramName: "colors", title: "Wool and pattern", type: "color-well", defaultValue: 0,
    options: [["0xC8101E", "0xFFF6EC"], ["0x0E5A2A", "0xFFF6EC"], ["0x14246E", "0xFFF6EC"], ["0xFFF6EC", "0xC8101E"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6505;
  var TAU = Math.PI * 2;
  var n = defaultStrip.ledCount, fps = defaultStrip.maxFrameRate;
  var frames = Math.max(2, Math.min(Math.round(p.seconds * fps), defaultStrip.movieCapacity));
  var secs = frames / fps;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }   // repeatable random numbers
  function frac(v) { return v - Math.floor(v); }
  function wrap(v) { return v - Math.round(v); }                                              // signed distance round a loop
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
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
  var S = (yHi - yLo) || 1;                                    // the tree's height in the layout's own numbers
  var S3 = S * 2.6;                                            // the layout squashes height: the real tree is about 2.6 times taller than its numbers say
  var H = new Array(n), TH = new Array(n), R = new Array(n);   // height 0..1, angle round the trunk in turns, distance from trunk
  var PX = new Array(n), PY = new Array(n), PZ = new Array(n); // true-to-life position measured in tree heights, trunk foot at 0,0,0
  for (i = 0; i < n; i++) {
    H[i] = Math.max(0, Math.min(1, (Y[i] - yLo) / S));
    TH[i] = Math.atan2(Z[i] - cz, X[i] - cx) / TAU;
    R[i] = Math.sqrt((X[i] - cx) * (X[i] - cx) + (Z[i] - cz) * (Z[i] - cz));
    PX[i] = (X[i] - cx) / S3; PY[i] = (Y[i] - yLo) / S; PZ[i] = (Z[i] - cz) / S3;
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
  if (starCount) { sx /= starCount; sy /= starCount; sz /= starCount; } else { sx = cx; sy = yHi; sz = cz; }
  for (i = starStart; i < n; i++) {
    starD[i] = Math.sqrt((X[i] - sx) * (X[i] - sx) + (Y[i] - sy) * (Y[i] - sy) + (Z[i] - sz) * (Z[i] - sz));
    sMax = Math.max(sMax, starD[i]);
  }
  for (i = starStart; i < n; i++) { starD[i] = sMax ? starD[i] / sMax : 0; }
  var SX = (sx - cx) / S3, SY = (sy - yLo) / S, SZ = (sz - cz) / S3;      // the star's middle, in tree heights
  var RA = new Array(n), RB = new Array(n);                             // two random numbers per LED
  for (i = 0; i < n; i++) { RA[i] = rnd(); RB[i] = rnd(); }

  var ARC = new Array(n);                                               // distance round the tree for one full turn, at each LED
  for (i = 0; i < n; i++) { ARC[i] = TAU * R[i] / S3; }
  function pickSites(count, apart) {                                    // well-spread LEDs on the tree to hang things on
    var sites = [], tries = 0, lim = starStart || n;
    while (sites.length < count && tries < 60000) {
      var c = Math.floor(rnd() * lim), ok = H[c] > 0.04 && H[c] < 0.94, j;
      for (j = 0; ok && j < sites.length; j++) {
        var ex = PX[c] - PX[sites[j]], ey = PY[c] - PY[sites[j]], ez = PZ[c] - PZ[sites[j]];
        if (ex * ex + ey * ey + ez * ez < apart * apart) { ok = false; }
      }
      if (ok) { sites.push(c); }
      if (++tries % 4000 === 0) { apart *= 0.9; }
    }
    return sites;
  }
  var siteOf = new Array(n), LX = new Array(n), LY = new Array(n), LD = new Array(n);
  function nearest(sites, reach) {      // for every LED: its nearest site within reach, and where it sits across the surface from it
    for (var a = 0; a < n; a++) {
      siteOf[a] = -1;
      if (a >= starStart) { continue; }
      var best = reach * reach;
      for (var j = 0; j < sites.length; j++) {
        var c = sites[j], ex = PX[a] - PX[c], ey = PY[a] - PY[c], ez = PZ[a] - PZ[c], d = ex * ex + ey * ey + ez * ez;
        if (d < best) { best = d; siteOf[a] = j; }
      }
      if (siteOf[a] >= 0) {
        var s = sites[siteOf[a]];
        LX[a] = wrap(TH[a] - TH[s]) * TAU * (R[a] + R[s]) / 2 / S3; LY[a] = PY[a] - PY[s]; LD[a] = Math.sqrt(best);
      }
    }
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Christmas Jumper";
  var wool = hex(p.colors[0]), yarn = hex(p.colors[1]), gold = [1, 0.74, 0.14];
  var cell = 0.03 + p.stitch * 0.004, shift = Math.round(p.scroll);
  var MOTIFS = {
    zig: ["X...", ".X.X", "..X."],
    fir: ["..X...", ".XXX..", ".XXX..", "XXXXX.", "..o..."],
    snow: ["...X....", ".X.X.X..", "..XXX...", "XXXXXXX.", "..XXX...", ".X.X.X..", "...X...."],
    heart: [".X.X...", "XXXXX..", "XXXXX..", ".XXX...", "..X...."],
    dia: ["..X...", ".XoX..", "XoooX.", ".XoX..", "..X..."],
    line: ["o"], gap: ["."]
  };
  var ORDER = ["line", "zig", "line", "gap", "fir", "gap", "line", "gap", "snow", "gap", "line", "zig", "line", "gap", "heart", "gap", "line", "gap", "dia", "gap"];
  var bands = [], row = 0;
  while (row * cell < 1.1) {                                  // stack the bands from the foot of the tree upwards
    var m = MOTIFS[ORDER[bands.length % ORDER.length]], w = m[0].length;
    var round = TAU * widthAt(Math.min(1, (row + m.length / 2) * cell)) / S3;      // how far round the tree is at this band
    bands.push({ rows: m, from: row, w: w, reps: Math.max(2, Math.round(round / (w * cell))), dir: bands.length % 2 ? 1 : -1 });
    row += m.length;
  }
  var BI = new Array(n), BR = new Array(n);
  for (i = 0; i < n; i++) {
    var at = Math.max(0, Math.floor(PY[i] / cell));
    BI[i] = bands.length - 1;
    for (k = 0; k < bands.length; k++) { if (at >= bands[k].from && at < bands[k].from + bands[k].rows.length) { BI[i] = k; } }
    BR[i] = Math.max(0, Math.min(bands[BI[i]].rows.length - 1, bands[BI[i]].rows.length - 1 - (at - bands[BI[i]].from)));
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var e = smooth(0.4, 0.6, 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 1.5 - t * 3)));
        r = wool[0] + (yarn[0] - wool[0]) * e; g = wool[1] + (yarn[1] - wool[1]) * e; b = wool[2] + (yarn[2] - wool[2]) * e;
      } else {
        var bd = bands[BI[i]];
        var u = frac(TH[i] + bd.dir * t * shift / bd.reps) * bd.reps;
        var ch = bd.rows[BR[i]].charAt(Math.min(bd.w - 1, Math.floor(frac(u) * bd.w)));
        var knit = 0.8 + 0.2 * RB[i];                                             // the uneven look of wool
        if (ch === "X") {
          var tw = Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (2 + Math.floor(RB[i] * 4))))), 10) * 0.25;
          r = yarn[0] * knit + tw; g = yarn[1] * knit + tw; b = yarn[2] * knit + tw;
        } else if (ch === "o") {
          r = gold[0] * knit; g = gold[1] * knit; b = gold[2] * knit;
        } else {
          r = wool[0] * knit * 0.8; g = wool[1] * knit * 0.8; b = wool[2] * knit * 0.8;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
