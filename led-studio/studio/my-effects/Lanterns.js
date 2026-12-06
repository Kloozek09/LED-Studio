// Lanterns
// A plum-dark tree with paper lanterns rising through it: big, soft, warm globes of light drift slowly
// upward, swaying and flickering a little, fading in below and out as they leave the top. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 24, minValue: 12, maxValue: 60 },
  { paramName: "count", title: "Lanterns", type: "slider", defaultValue: 7, minValue: 3, maxValue: 20 },
  { paramName: "size", title: "Lantern size", type: "slider", defaultValue: 5, minValue: 2, maxValue: 9 },
  { paramName: "colors", title: "Lantern, its glow, night", type: "color-well", defaultValue: 0,
    options: [["0xFFE0A0", "0xFF7A18", "0x12041E"], ["0xF0FAFF", "0x40A0FF", "0x040A26"], ["0xFFE0E8", "0xFF3070", "0x1A0410"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1502;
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

  var core = hex(p.colors[0]), halo = hex(p.colors[1]), night = hex(p.colors[2]);
  var COUNT = p.count, SIZE = 0.1 + p.size * 0.016;
  var lanterns = [];
  for (k = 0; k < COUNT; k++) {
    lanterns.push({ angle: (k * 0.61803 + rnd() * 0.1) % 1, phase: (k + rnd() * 0.7) / COUNT, rises: 1, sway: 0.02 + rnd() * 0.035, swayRate: 1 + Math.floor(rnd() * 3), depth: 0.8 + rnd() * 0.2, f1: 5 + Math.floor(rnd() * 8), fp: rnd() });
  }
  var lx = new Array(COUNT), ly = new Array(COUNT), lz = new Array(COUNT), lb = new Array(COUNT);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Lanterns";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < COUNT; k++) {
      var L = lanterns[k], climb = frac(t * L.rises + L.phase);
      var lh = -0.12 + climb * 1.24;
      var la = (L.angle + L.sway * Math.sin(TAU * (t * L.swayRate + L.phase))) * TAU, lr = widthAt(Math.max(0, Math.min(1, lh))) * L.depth;
      lx[k] = cx + Math.cos(la) * lr; lz[k] = cz + Math.sin(la) * lr; ly[k] = yLo + lh * (yHi - yLo);
      lb[k] = Math.pow(Math.sin(Math.PI * climb), 0.6) * (0.88 + 0.12 * Math.sin(TAU * (t * L.f1 + L.fp)));   // fade in and out, with a candle's flicker
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.5 + 0.15 * Math.sin(TAU * (t * 2 - starD[i] * 0.5));
        r = core[0] * sg; g = core[1] * sg; b = core[2] * sg;
      } else {
        var base = 0.8 + 0.3 * Math.sin(TAU * (t + H[i] * 0.7));
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        var inner = 0, outer = 0;
        for (k = 0; k < COUNT; k++) {
          var dy = Y[i] - ly[k];
          if (dy > SIZE * 3 || dy < -SIZE * 3) { continue; }
          var dx = X[i] - lx[k], dz = Z[i] - lz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SIZE * SIZE);
          if (d2 < 9) { inner = Math.max(inner, Math.exp(-d2 * d2) * lb[k]); outer = Math.max(outer, Math.exp(-d2 * 0.7) * lb[k]); }
        }
        // a bright paper globe with a wider, dimmer glow round it
        r += core[0] * inner * 1.1 + halo[0] * outer * 0.3; g += core[1] * inner * 1.1 + halo[1] * outer * 0.3; b += core[2] * inner * 1.1 + halo[2] * outer * 0.3;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
