// Frost Creep
// Frost grows up a dark evergreen from the ground, branching unevenly as real frost does, its leading edge
// glittering; it takes the whole tree, holds, then melts back down the way it came. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "ragged", title: "How uneven the frost is", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "glitter", title: "Glitter", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Frost, its edge, the tree", type: "color-well", defaultValue: 0,
    options: [["0xA8D8FF", "0xFFFFFF", "0x04300E"], ["0xE0D0FF", "0xFFFFFF", "0x18083A"], ["0xFFD8A0", "0xFFFFFF", "0x3A0606"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3201;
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

  var frost = hex(p.colors[0]), edgeCol = hex(p.colors[1]), tree = hex(p.colors[2]);
  // "when" each LED frosts over: mostly by height, made uneven by a pattern that varies smoothly through space
  var waves = [];
  for (k = 0; k < 5; k++) { waves.push([(rnd() - 0.5) * 9, (rnd() - 0.5) * 14, (rnd() - 0.5) * 9, rnd() * TAU]); }
  var rag = p.ragged * 0.035, when = new Array(n), gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) {
    var v = 0;
    for (k = 0; k < 5; k++) { v += Math.sin(X[i] * waves[k][0] + Y[i] * waves[k][1] + Z[i] * waves[k][2] + waves[k][3]); }
    when[i] = (i >= starStart ? 1.02 : H[i]) * (1 - rag) + (0.5 + v / 10) * rag + rnd() * rag * 0.25;
    gPhase[i] = rnd(); gRate[i] = 4 + Math.floor(rnd() * 8);
  }
  var glitter = p.glitter / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Frost Creep";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // how far the frost has reached: creeps up, holds at the top, then melts back
    var level = -0.08 + 1.2 * (t < 0.5 ? smooth(0, 0.5, t) : t < 0.68 ? 1 : 1 - smooth(0.68, 1, t));
    for (i = 0; i < n; i++) {
      var behind = level - when[i];                                  // positive once the frost has passed this LED
      var covered = smooth(-0.02, 0.03, behind);
      var edge = Math.exp(-(behind * behind) / 0.0025);
      var tw = Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3);
      var base = i >= starStart ? 0.5 : 0.75 + 0.25 * Math.sin(TAU * (t + H[i]));
      var icy = 0.55 + 0.45 * tw * glitter;
      var r = tree[0] * base * (1 - covered) + frost[0] * icy * covered + edgeCol[0] * edge * (0.5 + 0.5 * tw);
      var g = tree[1] * base * (1 - covered) + frost[1] * icy * covered + edgeCol[1] * edge * (0.5 + 0.5 * tw);
      var b = tree[2] * base * (1 - covered) + frost[2] * icy * covered + edgeCol[2] * edge * (0.5 + 0.5 * tw);
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
