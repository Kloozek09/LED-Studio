// Snowfall
// A quiet winter night: thick snow drifts down through the tree in 3D against deep blue, with frost
// glinting on the branches and an icy star. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "snow", title: "How much snow", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "wind", title: "Wind", type: "slider", defaultValue: 3, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Snow, night", type: "color-well", defaultValue: 0,
    options: [["0xEAF4FF", "0x051238"], ["0xFFFFFF", "0x1A0A3A"], ["0xFFF1D6", "0x06281C"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1101;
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

  var snowCol = hex(p.colors[0]), night = hex(p.colors[1]);
  var flakes = [], count = p.snow * 10;
  for (k = 0; k < count; k++) {
    flakes.push({ angle: rnd(), phase: rnd(), falls: 1 + Math.floor(rnd() * 3), sway: (0.01 + rnd() * 0.02) * (1 + p.wind), swayRate: 1 + Math.floor(rnd() * 3), depth: 0.7 + rnd() * 0.35 });
  }
  var FLAKE = 0.085, fx = new Array(count), fy = new Array(count), fz = new Array(count);
  var frOn = new Array(n), frPhase = new Array(n), frRate = new Array(n);
  for (i = 0; i < n; i++) { frOn[i] = rnd() < 0.08; frPhase[i] = rnd(); frRate[i] = 2 + Math.floor(rnd() * 3); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Snowfall";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var fl = flakes[k], fh = 1.08 - frac(t * fl.falls + fl.phase) * 1.16;
      var fa = (fl.angle + fl.sway * Math.sin(TAU * (t * fl.swayRate + fl.phase)) + p.wind * 0.012 * (1 - fh)) * TAU;   // wind pushes them sideways as they fall
      var fr = widthAt(Math.max(0, Math.min(1, fh))) * fl.depth;
      fx[k] = cx + Math.cos(fa) * fr; fz[k] = cz + Math.sin(fa) * fr; fy[k] = yLo + fh * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sh = 0.6 + 0.25 * Math.sin(TAU * (t * 2 - starD[i] * 0.7));
        r = snowCol[0] * sh; g = snowCol[1] * sh; b = snowCol[2] * sh;
      } else {
        var base = 0.75 + 0.45 * Math.sin(TAU * (t + H[i] * 0.5)) * 0.3 + 0.35 * H[i];
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        if (frOn[i]) {
          var fr2 = Math.pow(Math.max(0, Math.sin(TAU * (t * frRate[i] + frPhase[i]))), 10) * 0.5;
          r += fr2; g += fr2; b += fr2;
        }
        var snow = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - fy[k];
          if (dy > FLAKE * 2 || dy < -FLAKE * 2) { continue; }
          var dx = X[i] - fx[k], dz = Z[i] - fz[k], d2 = (dx * dx + dy * dy + dz * dz) / (FLAKE * FLAKE);
          if (d2 < 6) { snow = Math.max(snow, Math.exp(-d2)); }
        }
        r += snowCol[0] * snow; g += snowCol[1] * snow; b += snowCol[2] * snow;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
