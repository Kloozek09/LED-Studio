// Comet Chase
// Comets race up the tree on a spiral track, each with a hot white head and a long tail of glittering dust.
// Every time one reaches the top the star flares. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 6, maxValue: 30 },
  { paramName: "comets", title: "Comets", type: "slider", defaultValue: 3, minValue: 1, maxValue: 6 },
  { paramName: "turns", title: "Turns round the tree", type: "slider", defaultValue: 3, minValue: 1, maxValue: 5 },
  { paramName: "tail", title: "Tail length", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Head and tail", type: "color-well", defaultValue: 0,
    options: [["0xFFF6D8", "0xFF7A00"], ["0xEAF6FF", "0x1E6BFF"], ["0xFFE6F6", "0xFF2A8A"], ["0xF0FFE0", "0x20D060"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4101;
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
  animation.title = "Comet Chase";
  var head = hex(p.colors[0]), tail = hex(p.colors[1]);
  var count = Math.round(p.comets), turns = Math.round(p.turns), laps = 2, tailLen = 0.14 + p.tail * 0.05;
  var range = 1.2 + tailLen * 2, topAt = 1.1 / range;       // the head runs from below the tree to well above it
  for (f = 0; f < frames; f++) {
    var t = f / frames, flash = 0;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) { flash = Math.max(flash, Math.exp(-frac(t * laps + k / count - topAt) * 9)); }
    for (i = 0; i < n; i++) {
      var r, g, b, a, m;
      if (i >= starStart) {
        // the star: a quiet ember that flares, with a ring running out to its tips, when a comet arrives
        var ring = Math.exp(-Math.pow((starD[i] - (1 - flash) * 1.3) / 0.3, 2)) * flash;
        a = 0.14 + flash * (1 - 0.45 * starD[i]) + ring * 0.6;
        m = clamp(flash * 1.3);
        r = (tail[0] + (head[0] - tail[0]) * m) * a + ring * 0.3; g = (tail[1] + (head[1] - tail[1]) * m) * a + ring * 0.3; b = (tail[2] + (head[2] - tail[2]) * m) * a + ring * 0.3;
      } else {
        // night sky with a few faint stars
        var st = RA[i] > 0.86 ? Math.pow(Math.max(0, Math.sin(TAU * (t * (1 + Math.floor(RB[i] * 3)) + RB[i]))), 18) * 0.3 : 0;
        r = 0.004 + st * 0.8; g = 0.008 + st * 0.9; b = 0.034 + st;
        for (k = 0; k < count; k++) {
          var u = frac(t * laps + k / count);
          var behind = u * range - 0.1 - H[i];                               // how far below the comet's head this LED is
          if (behind < -0.07 || behind > tailLen * 2.2) { continue; }
          var lat = Math.abs(wrap(TH[i] - turns * H[i] - k / count - t)) / turns;   // how far off the comet's track
          if (lat > 0.25) { continue; }
          if (behind < 0) {
            a = Math.exp(-Math.pow(behind / 0.04, 2)) * Math.exp(-Math.pow(lat / 0.07, 2));
            r += (head[0] + 0.3) * a * 1.5; g += (head[1] + 0.3) * a * 1.5; b += (head[2] + 0.3) * a * 1.5;
          } else {
            var w = 0.055 + behind * 0.1;                                   // the tail spreads as it trails
            a = Math.exp(-behind / (tailLen / 2.2)) * Math.exp(-Math.pow(lat / w, 2));
            a *= Math.sin(TAU * (RA[i] + t * (8 + Math.floor(RB[i] * 9)))) > 0.2 ? 1.5 : 0.75;   // glittering dust
            m = clamp(behind / (tailLen * 0.45));
            var hot = Math.exp(-behind / 0.07) * Math.exp(-Math.pow(lat / 0.06, 2));
            r += (head[0] + (tail[0] - head[0]) * m) * a + hot; g += (head[1] + (tail[1] - head[1]) * m) * a + hot; b += (head[2] + (tail[2] - head[2]) * m) * a + hot;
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
