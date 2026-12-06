// North Star
// The star on top is the source of everything: it flares, and a pulse of light spreads out from it down
// through the whole tree in 3D, leaving a glittering afterglow that settles before the next. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 32 },
  { paramName: "pulses", title: "Pulses per loop", type: "slider", defaultValue: 3, minValue: 1, maxValue: 8 },
  { paramName: "afterglow", title: "Afterglow", type: "slider", defaultValue: 5, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Pulse, afterglow, night", type: "color-well", defaultValue: 0,
    options: [["0xFFFFFF", "0xFFC040", "0x040E38"], ["0xF0FAFF", "0x40B0FF", "0x100630"], ["0xFFF4E0", "0xFF3828", "0x04260E"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1000;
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

  var pulse = hex(p.colors[0]), after = hex(p.colors[1]), night = hex(p.colors[2]), PULSES = p.pulses;
  // how far each LED is from the star, as a fraction of the furthest one
  var far = new Array(n), maxFar = 0;
  var ox = starCount ? sx : cx, oy = starCount ? sy : yHi, oz = starCount ? sz : cz;
  for (i = 0; i < n; i++) { far[i] = Math.sqrt(Math.pow(X[i] - ox, 2) + Math.pow(Y[i] - oy, 2) + Math.pow(Z[i] - oz, 2)); if (i < starStart) { maxFar = Math.max(maxFar, far[i]); } }
  for (i = 0; i < n; i++) { far[i] /= (maxFar || 1); }
  var gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) { gPhase[i] = rnd(); gRate[i] = 5 + Math.floor(rnd() * 9); }
  var linger = 0.1 + p.afterglow * 0.045;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "North Star";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var beat = frac(t * PULSES);                                  // 0 as each pulse leaves the star
    var front = beat * 1.25;                                      // where the edge of the pulse is now
    var flare = Math.exp(-Math.pow(Math.min(beat, 1 - beat) / 0.06, 2));
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var glow = 0.55 + 0.1 * Math.sin(TAU * (t * 3 + starD[i]));
        r = pulse[0] * glow + flare; g = pulse[1] * glow * 0.92 + flare; b = pulse[2] * glow * 0.7 + flare;
      } else {
        var base = 0.8 + 0.4 * H[i];
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        var off = far[i] - front;
        var edge = Math.exp(-(off * off) / 0.006) * (1 - beat * 0.45);          // the pulse itself, weakening as it spreads
        r += pulse[0] * edge; g += pulse[1] * edge; b += pulse[2] * edge;
        if (off < 0) {
          // behind the pulse: glitter that dies away
          var fade = Math.exp(off / linger) * Math.pow(1 - beat, 1.2);    // gone completely by the time the next pulse leaves
          var tw = fade * (0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3)) * 0.8;
          r += after[0] * tw; g += after[1] * tw; b += after[2] * tw;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
