// Carol of the Bells
// The tree rings like a peal of bells. Three golden rings are struck in the carol's four-note pattern
// (ding, dong-ding, dong) and shimmer as they die away, a silver line steps down bar by bar, a deep bell
// swells at the foot, and the star chimes on every note. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 14, minValue: 8, maxValue: 40 },
  { paramName: "tempo", title: "Tempo", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "ripple", title: "Ripples", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Bells and descant", type: "color-well", defaultValue: 0,
    options: [["0xFFC83C", "0xD8E8FF"], ["0xFFF0D0", "0xFF2030"], ["0xFFC83C", "0x30D070"], ["0xE8F0FF", "0xFFC83C"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6606;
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
  animation.title = "Carol of the Bells";
  var bell = hex(p.colors[0]), silver = hex(p.colors[1]);
  var bars = 4 * Math.max(1, Math.round(secs / (1.5 - p.tempo * 0.07) / 4)), beatSec = secs / bars / 3;
  var HB = [0.74, 0.53, 0.31], ON = [[0, 1.5], [1], [2]];                 // where each bell hangs, and the beats it is struck on
  var TONE = [[bell[0] * 0.8 + 0.2, bell[1] * 0.8 + 0.2, bell[2] * 0.8 + 0.2], bell, [bell[0], bell[1] * 0.62, bell[2] * 0.35]];
  var since = [0, 0, 0], env = [0, 0, 0];
  for (f = 0; f < frames; f++) {
    var t = f / frames, bt = t * bars, bar = Math.floor(bt) % bars, x = frac(bt) * 3, note = 9;
    for (k = 0; k < 3; k++) {
      since[k] = 9;
      for (var j = 0; j < ON[k].length; j++) { since[k] = Math.min(since[k], frac((x - ON[k][j]) / 3) * 3 * beatSec); }   // seconds since last struck
      env[k] = Math.exp(-since[k] / 0.4);
      note = Math.min(note, since[k]);
    }
    var hs = 0.93 - 0.17 * (bar % 4), cenv = Math.exp(-frac(bt) * 1.5), bass = Math.exp(-x * beatSec / 0.9), chime = Math.exp(-note / 0.18);
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.22 + 0.95 * chime * (1 - 0.4 * starD[i]);
        r = bell[0] * a + chime * 0.35; g = bell[1] * a + chime * 0.35; b = bell[2] * a + chime * 0.35;
      } else {
        var mote = RA[i] > 0.9 ? Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (1 + Math.floor(RA[i] * 30) % 3)))), 12) * 0.25 : 0;
        r = 0.012 + mote; g = 0.012 + mote * 0.8; b = 0.045 + mote * 0.4;
        for (k = 0; k < 3; k++) {
          if (env[k] < 0.01) { continue; }
          var dH = H[i] - HB[k];
          var hum = 0.78 + 0.22 * Math.cos(TAU * TH[i] * 8) * Math.cos(TAU * since[k] * 5);       // the ring trembling as it sounds
          a = env[k] * Math.exp(-(dH * dH) / 0.0042) * hum * 1.25;
          var go = since[k] * 0.2;                                                                 // two ripples running up and down from it
          a += env[k] * p.ripple * 0.1 * (Math.exp(-Math.pow(dH - go, 2) / 0.0007) + Math.exp(-Math.pow(dH + go, 2) / 0.0007));
          r += TONE[k][0] * a + a * a * 0.3; g += TONE[k][1] * a + a * a * 0.3; b += TONE[k][2] * a + a * a * 0.3;
        }
        a = Math.exp(-Math.pow(H[i] - hs, 2) / 0.0022) * cenv * (0.7 + 0.3 * Math.sin(TAU * (RA[i] + t * 9)));   // the descant, a step lower each bar
        r += silver[0] * a; g += silver[1] * a; b += silver[2] * a;
        if (H[i] < 0.22) { a = (1 - H[i] / 0.22) * bass * 0.85; r += bell[0] * 0.9 * a; g += bell[1] * 0.4 * a; b += bell[2] * 0.15 * a; }   // the great bell
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
