// Thunderstorm
// A brooding storm: rain streaks down dark clouds, then forked lightning cracks from the star down a jagged
// path, flickers, and lights the whole tree for an instant. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 40 },
  { paramName: "strikes", title: "Lightning strikes", type: "slider", defaultValue: 5, minValue: 1, maxValue: 10 },
  { paramName: "rain", title: "Rain", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Lightning and cloud", type: "color-well", defaultValue: 0,
    options: [["0xE4ECFF", "0x1C2C7A"], ["0xF4E8FF", "0x3C1670"], ["0xFFF6DC", "0x0E4040"], ["0xFFFFFF", "0x303640"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4303;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Thunderstorm";
  var boltC = hex(p.colors[0]), cloud = hex(p.colors[1]);
  var ns = Math.round(p.strikes), SEG = 24, strikes = [], COLS = 36, colSpeed = [], colOff = [];
  for (k = 0; k < COLS; k++) { colSpeed.push(Math.round(secs / 4 * (3 + Math.floor(rnd() * 3))) || 1); colOff.push(rnd()); }
  for (k = 0; k < ns; k++) {
    var a = rnd(), path = [a], branch = [], bs = 5 + Math.floor(rnd() * 9), side = rnd() < 0.5 ? -1 : 1, s;
    for (s = 1; s <= SEG; s++) { a += (rnd() - 0.5) * 0.12; path.push(a); }
    var ba = path[bs];
    for (s = 0; s <= SEG; s++) { if (s > bs) { ba += side * (0.02 + rnd() * 0.07); } branch.push(s > bs ? ba : path[s]); }
    strikes.push({ T: (k + 0.15 + 0.6 * rnd()) / ns, path: path, branch: branch, bs: bs / SEG, end: 0.04 + rnd() * 0.3, bend: 0.25 + rnd() * 0.3 });
  }
  function along(arr, h) {                                   // the bolt's angle at a height
    var v = Math.max(0, Math.min(SEG - 0.001, (1 - h) * SEG)), lo = Math.floor(v);
    return arr[lo] + (arr[lo + 1] - arr[lo]) * (v - lo);
  }
  var reach = new Array(ns), power = new Array(ns);
  for (f = 0; f < frames; f++) {
    var t = f / frames, sky = 0;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < ns; k++) {
      var dt = frac(t - strikes[k].T) * secs;                // seconds since this strike began
      reach[k] = 0; power[k] = 0;
      if (dt < 1.7) {
        reach[k] = clamp(dt / 0.2);                          // the leader feeling its way down
        power[k] = dt < 0.2 ? 0.4 : Math.exp(-(dt - 0.2) * 3) * (frac((dt - 0.2) * 5.2) < 0.55 ? 1 : 0.3);   // then the flickering stroke
        if (dt >= 0.2) { sky = Math.max(sky, power[k]); }
      }
    }
    for (i = 0; i < n; i++) {
      var r, g, b, d, a;
      if (i >= starStart) {
        a = 0.07 + 0.03 * Math.sin(TAU * (t * 3 + RA[i]));
        for (k = 0; k < ns; k++) { a += power[k] * 1.6; }
        r = boltC[0] * a; g = boltC[1] * a; b = boltC[2] * a;
      } else {
        // rolling cloud, heavier towards the top
        var cl = (0.07 + 0.045 * Math.sin(TAU * (TH[i] * 2 + H[i] * 1.5 + t)) + 0.035 * Math.sin(TAU * (H[i] * 3 - t * 2 + RA[i] * 0.3))) * (0.45 + 0.9 * H[i]);
        cl += sky * 0.3;                                      // the flash lights the whole storm
        r = cloud[0] * cl + sky * 0.05; g = cloud[1] * cl + sky * 0.05; b = cloud[2] * cl + sky * 0.07;
        if (p.rain > 0) {
          var c = Math.floor(frac(TH[i]) * COLS) % COLS;
          var drop = Math.pow(frac(colOff[c] - H[i] * 1.3 - t * colSpeed[c]), 9) * p.rain * 0.075;
          r += 0.45 * drop; g += 0.65 * drop; b += drop;
        }
        for (k = 0; k < ns; k++) {
          if (!power[k]) { continue; }
          var q = strikes[k], depth = (1 - H[i]) / (1 - q.end);
          if (depth <= reach[k] * 1.02) {
            d = Math.abs(wrap(TH[i] - along(q.path, H[i])));
            a = (Math.exp(-Math.pow(d / 0.017, 2)) + 0.2 * Math.exp(-Math.pow(d / 0.07, 2))) * power[k] * 1.8;
            r += boltC[0] * a + a * 0.25; g += boltC[1] * a + a * 0.25; b += boltC[2] * a + a * 0.25;
          }
          if (1 - H[i] > q.bs && (1 - H[i] - q.bs) / q.bend <= reach[k] && 1 - H[i] < q.bs + q.bend) {
            d = Math.abs(wrap(TH[i] - along(q.branch, H[i])));
            a = Math.exp(-Math.pow(d / 0.015, 2)) * power[k] * 0.9;
            r += boltC[0] * a; g += boltC[1] * a; b += boltC[2] * a;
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
