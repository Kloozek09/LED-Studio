// Crystal Snowflakes
// Giant six-armed snowflakes grow across the tree like frost on a window: first the arms, then the side
// branches, each one turning slowly before it melts into glitter. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 18, minValue: 10, maxValue: 60 },
  { paramName: "flakes", title: "Snowflakes", type: "slider", defaultValue: 7, minValue: 3, maxValue: 16 },
  { paramName: "size", title: "Size", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Snowflakes and sky", type: "color-well", defaultValue: 0,
    options: [["0xF4FAFF", "0x06164A"], ["0xD8F0FF", "0x2A0A4A"], ["0xFFFFFF", "0x5A0A14"], ["0xFFF0C8", "0x0A3A1A"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 7010;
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
  animation.title = "Crystal Snowflakes";
  var ice = hex(p.colors[0]), sky = hex(p.colors[1]);
  var size = 0.16 + p.size * 0.018, sites = pickSites(Math.round(p.flakes), size * 2.05), nf = sites.length;
  nearest(sites, size * 1.1);
  var off = [], rot0 = [], spin = [], grow = new Array(nf), fade = new Array(nf), rot = new Array(nf), SIXTH = TAU / 6, THIN = 0.0006;
  for (k = 0; k < nf; k++) { off.push((k + rnd() * 0.7) / nf); rot0.push(rnd()); spin.push(rnd() < 0.5 ? -1 : 1); }
  function flake(lx, ly, gr, turn) {                          // how brightly this spot is lit by a snowflake centred at 0,0
    var rr = Math.sqrt(lx * lx + ly * ly);
    if (rr > size * 1.1) { return 0; }
    var phi = Math.abs(wrap((Math.atan2(ly, lx) - turn) / SIXTH)) * SIXTH;        // angle away from the nearest of the six arms
    var along = rr * Math.cos(phi), perp = rr * Math.sin(phi), len = size * gr;
    var v = along <= len ? Math.exp(-(perp * perp) / THIN) : Math.exp(-(perp * perp + (along - len) * (along - len)) / THIN);
    for (var q = 0; q < 2; q++) {                             // two pairs of side branches on every arm
      var a0 = size * (q ? 0.7 : 0.42), bl = size * (q ? 0.2 : 0.3) * clamp((len - a0) / (size * 0.3));
      if (bl <= 0) { continue; }
      var u = (along - a0) * 0.5 + perp * 0.866, w = -(along - a0) * 0.866 + perp * 0.5;
      if (u > 0 && u < bl) { v = Math.max(v, Math.exp(-(w * w) / THIN) * 0.9); }
    }
    return Math.max(v, Math.exp(-(rr * rr) / 0.001) * Math.min(1, gr * 4));
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nf; k++) {
      var ph = frac(t + off[k]);
      grow[k] = smooth(0, 0.36, ph); fade[k] = 1 - smooth(0.78, 1, ph); rot[k] = (rot0[k] + spin[k] * t) * SIXTH;   // a sixth of a turn per loop looks the same again
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var a = 0.55 + 0.45 * Math.pow(Math.abs(Math.sin(TAU * (t * 2 + starD[i] * 0.5))), 2);
        r = ice[0] * a; g = ice[1] * a; b = ice[2] * a;
      } else {
        var deep = 0.4 + 0.35 * H[i] + 0.1 * Math.sin(TAU * (t + TH[i]));
        var drift = RA[i] > 0.9 ? Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (2 + Math.floor(RA[i] * 50) % 3)))), 16) * 0.3 : 0;
        r = sky[0] * deep + drift; g = sky[1] * deep + drift; b = sky[2] * deep + drift;
        var s = siteOf[i];
        if (s >= 0 && grow[s] > 0.01) {
          var v = flake(LX[i], LY[i], grow[s], rot[s]) * fade[s];
          var melt = (1 - fade[s]) * fade[s] * 4 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (9 + Math.floor(RB[i] * 9))))), 6) * (LD[i] < size ? 0.7 : 0);
          var haze = Math.exp(-(LD[i] * LD[i]) / (size * size * 0.45)) * 0.1 * fade[s] * grow[s];
          var tw = 0.82 + 0.18 * Math.sin(TAU * (RB[i] + t * 6));
          r += ice[0] * (v * tw + haze) + v * v * 0.3 + melt; g += ice[1] * (v * tw + haze) + v * v * 0.3 + melt; b += ice[2] * (v * tw + haze) + v * v * 0.3 + melt;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
