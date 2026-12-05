// Tinsel
// Garlands of tinsel hang in swags from bow to bow round a green tree. Glints run along every strand and a
// band of light slides down the tree as if the room lights were catching it. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 40 },
  { paramName: "rows", title: "Garlands", type: "slider", defaultValue: 5, minValue: 3, maxValue: 8 },
  { paramName: "swags", title: "Swags round the bottom", type: "slider", defaultValue: 6, minValue: 3, maxValue: 10 },
  { paramName: "sparkle", title: "Sparkle", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Tinsel and bows", type: "color-well", defaultValue: 0,
    options: [["0xE8F0FF", "0xFF1428"], ["0xFFC83C", "0xFF1428"], ["0xFF5AA0", "0xE8F0FF"], ["0x7AE0FF", "0xFFC83C"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6303;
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
  animation.title = "Tinsel";
  var tin = hex(p.colors[0]), bow = hex(p.colors[1]);
  var rows = Math.round(p.rows), swags = Math.round(p.swags), sag = Math.min(0.085, 0.5 / rows), defs = [];
  for (k = 0; k < rows; k++) {
    var h = 0.97 * (k + 0.75) / (rows + 0.45);
    defs.push({ h: h, ns: Math.max(3, Math.round(swags * widthAt(h) / widthAt(0.05))), off: rnd(), dir: k % 2 ? 1 : -1 });
  }
  var TD = new Array(n), TU = new Array(n), TR = new Array(n), PD = new Array(n);   // off the strand, along the swag, which garland, distance to the bow
  for (i = 0; i < n; i++) {
    TD[i] = 9; TR[i] = 0; TU[i] = 0; PD[i] = 9;
    for (k = 0; k < rows; k++) {
      var q = defs[k], u = frac(q.ns * TH[i] + q.off), d = H[i] - (q.h - sag * Math.sin(Math.PI * u));
      if (Math.abs(d) < Math.abs(TD[i])) {
        TD[i] = d; TR[i] = k; TU[i] = u;
        var du = Math.min(u, 1 - u) / q.ns * ARC[i], dv = H[i] - q.h;
        PD[i] = Math.sqrt(du * du + dv * dv);
      }
    }
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames, wave = 1.15 - frac(t * 2) * 1.3;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.45 + 0.75 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 4))))), 4);
        r = tin[0] * a; g = tin[1] * a; b = tin[2] * a;
      } else {
        var leaf = 0.6 + 0.6 * RB[i];
        r = 0.0; g = 0.085 * leaf; b = 0.028 * leaf;
        var band = Math.exp(-Math.pow(TD[i] / 0.026, 2));
        if (band > 0.01) {
          var glint = Math.pow(Math.max(0, Math.sin(TAU * (TU[i] * 3 + defs[TR[i]].dir * t * 4 + RA[i] * 0.25))), 6);
          var shim = Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 5))))), 10) * p.sparkle * 0.12;
          var sweep = Math.exp(-Math.pow((H[i] - wave) / 0.07, 2)) * 0.55;
          a = band * (0.42 + 0.55 * glint + sweep);
          r += tin[0] * a + band * shim; g += tin[1] * a + band * shim; b += tin[2] * a + band * shim;
        }
        var knot = Math.exp(-(PD[i] * PD[i]) / 0.0022);                          // a bow where each swag is pinned up
        r = r * (1 - knot) + bow[0] * knot; g = g * (1 - knot) + bow[1] * knot; b = b * (1 - knot) + bow[2] * knot;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
