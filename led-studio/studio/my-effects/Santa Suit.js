// Santa Suit
// The tree dressed as Santa: a red coat with a sheen to it, sparkling white fur round the hem and the hat
// brim, a black belt with a gold buckle that comes round as the tree slowly turns, and the star as the hat's
// white bobble. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 32 },
  { paramName: "turns", title: "Turns per loop", type: "slider", defaultValue: 1, minValue: 0, maxValue: 3 },
  { paramName: "fur", title: "Fur sparkle", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Coat, fur, buckle", type: "color-well", defaultValue: 0,
    options: [["0xE00018", "0xFFFFFF", "0xFFC030"], ["0x008A30", "0xFFFFFF", "0xFFC030"], ["0x1848D0", "0xE8F4FF", "0xC0D0E0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 2512;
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

  var coat = hex(p.colors[0]), fur = hex(p.colors[1]), buckle = hex(p.colors[2]);
  var fPhase = new Array(n), fRate = new Array(n);
  for (i = 0; i < n; i++) { fPhase[i] = rnd(); fRate[i] = 3 + Math.floor(rnd() * 7); }
  var sparkle = p.fur / 9 * 0.45;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Santa Suit";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      var fluff = 1 - sparkle + sparkle * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * fRate[i] + fPhase[i])), 2);
      if (i >= starStart) {
        r = fur[0] * fluff; g = fur[1] * fluff; b = fur[2] * fluff;                 // the bobble
      } else {
        var h = H[i], th = frac(TH[i] - t * p.turns);
        var sheen = 0.7 + 0.22 * Math.sin(TAU * (th + h * 0.6));
        r = coat[0] * sheen; g = coat[1] * sheen; b = coat[2] * sheen;
        // the belt, and its buckle on the front
        var belt = smooth(0.34, 0.355, h) * (1 - smooth(0.445, 0.46, h));
        if (belt > 0) {
          var side = Math.abs(th - 0.5), up = Math.abs(h - 0.4);
          var outer = (side < 0.085 && up < 0.045) ? 1 : 0, inner = (side < 0.05 && up < 0.022) ? 1 : 0;
          var metal = outer - inner;                                               // a square frame
          var shine = 0.8 + 0.2 * Math.sin(TAU * (t * 3 + fPhase[i]));
          r = r * (1 - belt) + (metal ? buckle[0] * shine : 0.03) * belt;
          g = g * (1 - belt) + (metal ? buckle[1] * shine : 0.03) * belt;
          b = b * (1 - belt) + (metal ? buckle[2] * shine : 0.035) * belt;
        }
        // buttons down the front of the coat, above and below the belt
        if (Math.abs(th - 0.5) < 0.03 && !belt) {
          var button = Math.exp(-Math.pow((frac(h * 7) - 0.5) / 0.16, 2)) * (h > 0.14 && h < 0.82 ? 1 : 0);
          r = r * (1 - button) + buckle[0] * button; g = g * (1 - button) + buckle[1] * button; b = b * (1 - button) + buckle[2] * button;
        }
        // fur: round the hem and round the brim of the hat
        var trim = Math.max(1 - smooth(0.085, 0.11, h), smooth(0.84, 0.86, h) * (1 - smooth(0.93, 0.95, h)));
        if (trim > 0) { r = r * (1 - trim) + fur[0] * fluff * trim; g = g * (1 - trim) + fur[1] * fluff * trim; b = b * (1 - trim) + fur[2] * fluff * trim; }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
