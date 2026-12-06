// Grinch Heart
// A sly lime-green tree with a red heart deep inside it. The heart beats, lub-dub, and with every beat it
// grows, until it fills the tree, then settles back to start again. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 32 },
  { paramName: "beats", title: "Heartbeats per loop", type: "slider", defaultValue: 12, minValue: 4, maxValue: 24 },
  { paramName: "grow", title: "How big it grows", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Tree, heart", type: "color-well", defaultValue: 0,
    options: [["0x66E010", "0xFF1030"], ["0x18B8A0", "0xFF3090"], ["0x3050E0", "0xFFB020"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1966;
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

  var fur = hex(p.colors[0]), heart = hex(p.colors[1]), BEATS = p.beats;
  var hy = yLo + 0.42 * (yHi - yLo), small = 0.2, big = 0.3 + p.grow * 0.085;
  // distance of every LED from the middle of the heart (height stretched so the heart is not squashed flat)
  var from = new Array(n);
  for (i = 0; i < n; i++) { from[i] = Math.sqrt(Math.pow(X[i] - cx, 2) + Math.pow((Y[i] - hy) * 1.7, 2) + Math.pow(Z[i] - cz, 2)); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Grinch Heart";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // grows for most of the loop, then shrinks back quickly but smoothly
    var g = t < 0.82 ? smooth(0, 0.82, t) : 1 - smooth(0.82, 1, t);
    var beat = frac(t * BEATS);
    var thump = Math.exp(-Math.pow(beat / 0.07, 2)) + Math.exp(-Math.pow((beat - 1) / 0.07, 2)) + 0.7 * Math.exp(-Math.pow((beat - 0.28) / 0.07, 2));
    var radius = (small + (big - small) * g) * (1 + 0.14 * thump);
    for (i = 0; i < n; i++) {
      var r, gr, b;
      if (i >= starStart) {
        // the star warms from green to the heart's colour as the heart grows
        var sg = 0.6 + 0.3 * thump;
        r = (fur[0] + (heart[0] - fur[0]) * g) * sg; gr = (fur[1] + (heart[1] - fur[1]) * g) * sg; b = (fur[2] + (heart[2] - fur[2]) * g) * sg;
      } else {
        var shade = 0.4 + 0.14 * Math.sin(TAU * (TH[i] * 3 + H[i] * 4 - t * 2)) + 0.08 * Math.sin(TAU * (TH[i] * 7 - H[i] * 3 + t * 3));
        r = fur[0] * shade; gr = fur[1] * shade; b = fur[2] * shade;
        var inside = 1 - smooth(radius * 0.72, radius, from[i]);
        if (inside > 0) {
          var hot = (0.55 + 0.45 * Math.min(1, thump)) * (0.75 + 0.25 * (1 - from[i] / radius));
          r = r * (1 - inside) + (heart[0] * hot + 0.25 * thump * (1 - from[i] / radius)) * inside;
          gr = gr * (1 - inside) + (heart[1] * hot + 0.12 * thump * (1 - from[i] / radius)) * inside;
          b = b * (1 - inside) + (heart[2] * hot + 0.12 * thump * (1 - from[i] / radius)) * inside;
        }
      }
      put(frame, i, r, gr, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
