// Poinsettia
// Big poinsettia flowers open among dark green leaves, six pointed petals unfurling from a golden heart, then
// fold away again while others open elsewhere. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 60 },
  { paramName: "flowers", title: "Flowers", type: "slider", defaultValue: 10, minValue: 4, maxValue: 18 },
  { paramName: "size", title: "Flower size", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Petals and heart", type: "color-well", defaultValue: 0,
    options: [["0xFF1024", "0xFFD23C"], ["0xFFF4F0", "0xFFD23C"], ["0xFF5AA0", "0xFFE680"], ["0xFF6A00", "0xFFF0A0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6404;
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
  animation.title = "Poinsettia";
  var petal = hex(p.colors[0]), heart = hex(p.colors[1]);
  var size = 0.11 + p.size * 0.014, sites = pickSites(Math.round(p.flowers), size * 2.1), nf = sites.length;
  nearest(sites, size * 1.05);
  var off = [], rot = [], open = new Array(nf);
  for (k = 0; k < nf; k++) { off.push((k + rnd() * 0.6) / nf); rot.push(rnd() * TAU); }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nf; k++) { var ph = frac(t + off[k]); open[k] = smooth(0, 0.22, ph) * (1 - smooth(0.72, 0.96, ph)); }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var e = smooth(0.35, 0.8, starD[i]), a = 0.8 + 0.2 * Math.sin(TAU * (t * 2 - starD[i]));
        r = (heart[0] + (petal[0] - heart[0]) * e) * a; g = (heart[1] + (petal[1] - heart[1]) * e) * a; b = (heart[2] + (petal[2] - heart[2]) * e) * a;
      } else {
        var leaf = (0.55 + 0.65 * RB[i]) * (0.85 + 0.15 * Math.sin(TAU * (H[i] * 2 + TH[i] + t)));
        r = 0.0; g = 0.105 * leaf; b = 0.03 * leaf;
        var s = siteOf[i];
        if (s >= 0 && open[s] > 0.02) {
          var rr = Math.sqrt(LX[i] * LX[i] + LY[i] * LY[i]), ang = Math.atan2(LY[i], LX[i]) - rot[s];
          var rib = Math.abs(Math.cos(3 * ang)), rib2 = Math.abs(Math.cos(3 * ang + Math.PI / 2));
          var outer = size * open[s] * (0.4 + 0.6 * Math.pow(rib, 1.3));              // six pointed bracts
          var inner = size * 0.56 * open[s] * (0.4 + 0.6 * Math.pow(rib2, 1.3));      // a second, smaller ring between them
          var m = 1 - smooth(outer * 0.75, outer * 1.05, rr), mi = 1 - smooth(inner * 0.75, inner * 1.05, rr);
          var lit = 0.55 + 0.45 * rib;                                                // brighter along each petal's rib
          r = r * (1 - m) + (petal[0] * lit + mi * 0.2) * m; g = g * (1 - m) + (petal[1] * lit + mi * 0.2) * m; b = b * (1 - m) + (petal[2] * lit + mi * 0.2) * m;
          var c = Math.exp(-(rr * rr) / 0.0014) * open[s] * (0.8 + 0.2 * Math.sin(TAU * (t * 6 + RA[i])));
          r = r * (1 - c) + heart[0] * c; g = g * (1 - c) + heart[1] * c; b = b * (1 - c) + heart[2] * c;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
