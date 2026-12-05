// Snowed In
// Snow falls on a bare green tree and settles, speck by speck, until the whole tree is white and glittering in
// the moonlight. Then a gust of wind sweeps round and blows it all away. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 60 },
  { paramName: "flakes", title: "Falling snow", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "glitter", title: "Glitter", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Snow and tree", type: "color-well", defaultValue: 0,
    options: [["0xEAF2FF", "0x063A14"], ["0xEAF2FF", "0x0A1440"], ["0xFFE8F4", "0x3A0A14"], ["0xFFF4D8", "0x083030"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6707;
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
  animation.title = "Snowed In";
  var snow = hex(p.colors[0]), tree = hex(p.colors[1]);
  var TS = 0.68, TG = 0.80, TE = 0.93;                        // snow stops, the gust starts, the gust is over
  var thr = new Array(n), order = new Array(n), COLS = 30, colSpeed = [], colOff = [], spin = rnd();
  for (i = 0; i < n; i++) { thr[i] = 0.06 + 0.94 * (0.68 * RA[i] + 0.32 * (1 - H[i])); order[i] = frac(TH[i] - 0.25 * H[i] + spin); }   // top branches whiten first
  for (k = 0; k < COLS; k++) { colSpeed.push(Math.max(1, Math.round(secs / (2.6 + 1.8 * rnd())))); colOff.push(rnd()); }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var cover = t < TS ? t / TS * 1.03 : 1.03, gust = (t - TG) / (TE - TG) * 1.12;
    var fall = smooth(0, 0.04, t) * (1 - smooth(TS, TS + 0.06, t));
    var frost = smooth(0.3, 1, cover) * (1 - smooth(0, 1, gust));
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var a = 0.7 + 0.12 * Math.sin(TAU * (t * 4 + RA[i]));            // a golden star that frosts over, then thaws
        r = (1.0 + (snow[0] - 1.0) * frost) * a; g = (0.74 + (snow[1] - 0.74) * frost) * a; b = (0.22 + (snow[2] - 0.22) * frost) * a;
      } else {
        var green = 0.45 + 0.55 * RB[i];
        r = tree[0] * green; g = tree[1] * green; b = tree[2] * green;
        if (cover > thr[i] && !(gust > 0 && gust > order[i])) {
          var fresh = Math.exp(-(cover - thr[i]) / 0.03);                 // a flake has just landed here
          var shade = 0.6 + 0.18 * Math.sin(TAU * (H[i] * 2 + TH[i] * 3));
          var glint = Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (4 + Math.floor(RA[i] * 6))))), 14) * p.glitter * 0.09;
          r = snow[0] * shade + fresh * 0.4 + glint; g = snow[1] * shade + fresh * 0.4 + glint; b = snow[2] * shade + fresh * 0.4 + glint;
        } else if (fall > 0 && p.flakes > 0) {
          var fl = Math.pow(frac(colOff[Math.floor(frac(TH[i]) * COLS) % COLS] - H[i] * 1.1 - t * colSpeed[Math.floor(frac(TH[i]) * COLS) % COLS]), 12) * fall * p.flakes * 0.16;
          r += fl; g += fl; b += fl;
        }
        if (gust > -0.1 && gust < 1.2) {                                  // the edge of the gust, full of flying snow
          var e = order[i] - gust, streak = Math.exp(-(e * e) / 0.004) * (Math.sin(TAU * (RA[i] + t * (20 + Math.floor(RB[i] * 20)))) > 0 ? 1 : 0.25);
          r += streak * 0.9; g += streak * 0.95; b += streak;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
