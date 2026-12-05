// Trimming the Tree
// The whole ritual in one loop: a bare green tree, then the fairy lights come on in a spiral from the bottom,
// a garland winds its way up, the baubles pop on one by one, and finally the star is lit and everything
// glows together before the lights go down. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 26, minValue: 14, maxValue: 60 },
  { paramName: "baubles", title: "Baubles", type: "slider", defaultValue: 28, minValue: 10, maxValue: 50 },
  { paramName: "turns", title: "Garland turns", type: "slider", defaultValue: 3, minValue: 1, maxValue: 5 },
  { paramName: "colors", title: "Garland", type: "color-well", defaultValue: 0,
    options: [["0xFF1428", "0xFFC83C"], ["0xE8F0FF", "0x7AC8FF"], ["0xFFC83C", "0x20C050"], ["0xFF5AA0", "0xE8F0FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6808;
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
  animation.title = "Trimming the Tree";
  var gA = hex(p.colors[0]), gB = hex(p.colors[1]);
  var T1 = 0.05, T2 = 0.26, T3 = 0.29, T4 = 0.47, T5 = 0.50, T6 = 0.73, T7 = 0.77, T8 = 0.94;   // lights, garland, baubles, star, lights down
  var PAL = [[1, 0.06, 0.1], [1, 0.72, 0.1], [0.1, 0.35, 1], [0.85, 0.9, 1], [0.1, 0.85, 0.3], [1, 0.15, 0.6]];
  var turns = Math.round(p.turns), sites = pickSites(Math.round(p.baubles), 0.16), nb = sites.length, born = [];
  nearest(sites, 0.085);
  for (k = 0; k < nb; k++) { born.push(T5 + (T6 - T5) * (k + 0.5) / nb); }
  for (f = 0; f < frames; f++) {
    var t = f / frames, master = 1 - smooth(T8, 1, t);
    var p1 = (t - T1) / (T2 - T1) * 1.06, p2 = (t - T3) / (T4 - T3) * 1.06;
    var starOn = t >= T7, flash = starOn ? Math.exp(-(t - T7) * secs / 0.5) : 0;
    var cheer = (starOn ? 1 + 0.45 * Math.exp(-(t - T7) * secs / 1.5) : 1) * master;      // everything glows brighter as the star comes on
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        if (!starOn) { r = 0.012; g = 0.012; b = 0.012; }
        else {
          a = (0.78 + 0.2 * Math.sin(TAU * (t * 5 - starD[i]))) * master + flash;
          r = a; g = 0.8 * a + flash * 0.2; b = 0.3 * a + flash * 0.6;
        }
      } else {
        var leaf = 0.6 + 0.6 * RB[i];
        r = 0.0; g = 0.07 * leaf; b = 0.024 * leaf;
        if (RA[i] < 0.24 && H[i] < p1) {                                   // fairy lights, switched on from the bottom up
          a = (0.62 + 0.3 * Math.sin(TAU * (RB[i] + t * (2 + Math.floor(RA[i] * 40) % 4))) + Math.exp(-(p1 - H[i]) / 0.05) * 0.7) * cheer;
          r += a; g += 0.76 * a; b += 0.4 * a;
        }
        if (p2 > 0 && H[i] < p2) {                                         // the garland, wound up from the bottom
          var lat = wrap(TH[i] - turns * H[i]) / turns;
          var band = Math.exp(-(lat * lat) / 0.0009);
          if (band > 0.01) {
            var e = smooth(0.3, 0.7, 0.5 + 0.5 * Math.sin(TAU * (TH[i] * 5 + t * 3)));
            var lead = Math.exp(-Math.pow((p2 - H[i]) / 0.03, 2)) * 0.8;
            a = band * 0.9;
            r = r * (1 - a) + ((gA[0] + (gB[0] - gA[0]) * e) * cheer + lead) * a;
            g = g * (1 - a) + ((gA[1] + (gB[1] - gA[1]) * e) * cheer + lead) * a;
            b = b * (1 - a) + ((gA[2] + (gB[2] - gA[2]) * e) * cheer + lead) * a;
          }
        }
        var s = siteOf[i];
        if (s >= 0 && t >= born[s]) {                                      // baubles: each pops on big, then settles
          var age = (t - born[s]) * secs, d = LD[i] / (0.042 * (1 + 0.9 * Math.exp(-age / 0.25)));
          var m = Math.exp(-d * d), c = PAL[s % PAL.length], pop = Math.exp(-age / 0.2) * 0.7 + (i === sites[s] ? 0.3 : 0);
          r = r * (1 - m) + (c[0] * cheer + pop) * m; g = g * (1 - m) + (c[1] * cheer + pop) * m; b = b * (1 - m) + (c[2] * cheer + pop) * m;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
