// Santa's Sleigh
// Christmas Eve: Rudolph's red nose leads the reindeer and Santa's sleigh in a spiral up round the tree and off
// over the top, trailing stardust. The star flashes ho-ho-ho as they pass. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 14, minValue: 8, maxValue: 40 },
  { paramName: "turns", title: "Turns round the tree", type: "slider", defaultValue: 2, minValue: 1, maxValue: 4 },
  { paramName: "trail", title: "Stardust trail", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Sleigh and stardust", type: "color-well", defaultValue: 0,
    options: [["0xFF1420", "0xFFC850"], ["0xFF1420", "0xE8F4FF"], ["0x20D060", "0xFFC850"], ["0xFF3CA0", "0x9AE0FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6101;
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
  animation.title = "Santa's Sleigh";
  var sleigh = hex(p.colors[0]), dust = hex(p.colors[1]);
  var turns = Math.round(p.turns), trail = 0.5 + p.trail * 0.16;
  var range = 1.25 + (0.6 + trail * 0.6) / (turns * 1.0);      // far enough that the whole team and most of its trail clears the top
  var topAt = 1.12 / range, gallop = Math.round(secs * 3);
  for (f = 0; f < frames; f++) {
    var t = f / frames, hh = t * range - 0.12, ds = t - topAt;
    var ho = ds > 0 && ds < 0.09 ? Math.pow(Math.sin(TAU * ds / 0.06), 2) : 0;    // three flashes as the sleigh goes over
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e, a;
      if (i >= starStart) {
        a = 0.42 + 0.1 * Math.sin(TAU * (t * 3 + RA[i])) + ho * 0.9;
        r = dust[0] * a + ho * 0.5; g = dust[1] * a + ho * 0.5; b = dust[2] * a + ho * 0.5;
      } else {
        var st = RA[i] > 0.84 ? Math.pow(Math.max(0, Math.sin(TAU * (t * (1 + Math.floor(RB[i] * 3)) + RB[i]))), 18) * 0.35 : 0;   // stars
        r = 0.004 + st * 0.8; g = 0.008 + st * 0.9; b = 0.036 + st;
        var behind = hh - H[i];
        if (behind > -0.06) {
          var lat = Math.abs(wrap(TH[i] - turns * H[i] - 0.2)) / turns;      // how far off the flight path, in tree heights
          var da = behind * turns * ARC[i];                                  // how far behind Rudolph, along the path
          if (lat < 0.22 && da > -0.1 && da < 0.75 + trail * 1.6) {
            var l2 = lat * lat;
            e = Math.exp(-(da * da + l2) / 0.0018);                          // Rudolph's nose
            r += e * 1.7; g += e * 0.06; b += e * 0.05;
            for (k = 0; k < 3; k++) {                                        // the reindeer, galloping
              var c = 0.11 + 0.09 * k;
              e = Math.exp(-((da - c) * (da - c) + l2) / 0.0016) * (0.55 + 0.45 * Math.sin(TAU * (t * gallop + k * 0.33)));
              r += e * 0.95; g += e * 0.5; b += e * 0.16;
            }
            e = Math.exp(-((da - 0.47) * (da - 0.47) / 0.008 + l2 / 0.004));       // the sleigh
            r += sleigh[0] * e * 1.4; g += sleigh[1] * e * 1.4; b += sleigh[2] * e * 1.4;
            e = Math.exp(-((da - 0.43) * (da - 0.43) + l2) / 0.0009) * 0.8;        // Santa's white trim
            r += e; g += e; b += e;
            if (da > 0.56) {                                                 // stardust
              var x = da - 0.56, w = 0.045 + x * 0.1;
              a = Math.exp(-x / (trail / 2.2)) * Math.exp(-l2 / (w * w));
              a *= Math.sin(TAU * (RA[i] + t * (8 + Math.floor(RB[i] * 9)))) > 0.2 ? 1.5 : 0.6;
              r += dust[0] * a; g += dust[1] * a; b += dust[2] * a;
            }
          }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
