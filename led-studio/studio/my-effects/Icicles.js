// Icicles
// Strands of icicle lights hang down the tree. Bright drops run down each one and trail away into blue,
// each strand at its own pace, over a faint frosty glow. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 18, minValue: 8, maxValue: 36 },
  { paramName: "strands", title: "Strands", type: "slider", defaultValue: 11, minValue: 6, maxValue: 24 },
  { paramName: "trail", title: "Trail length", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Drop, trail, background", type: "color-well", defaultValue: 0,
    options: [["0xFFFFFF", "0x2E8CFF", "0x030A24"], ["0xFFF6E0", "0xFFA020", "0x1A0600"], ["0xFFFFFF", "0x30E0B0", "0x021A14"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3033;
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

  var drop = hex(p.colors[0]), tail = hex(p.colors[1]), back = hex(p.colors[2]);
  var STRANDS = p.strands, len = 0.12 + p.trail * 0.05;
  var strands = [];
  for (k = 0; k < STRANDS; k++) { strands.push({ angle: (k + rnd() * 0.5) / STRANDS, phase: rnd(), drips: 1 + Math.floor(rnd() * 3), drops: 1 + Math.floor(rnd() * 2) }); }
  // which strand each LED hangs on (if any), and how close it is to the strand's line
  var strandOf = new Array(n), closeness = new Array(n), WIDTH = Math.min(0.032, 0.36 / STRANDS);
  for (i = 0; i < n; i++) {
    strandOf[i] = -1; closeness[i] = 0;
    for (k = 0; k < STRANDS; k++) {
      var side = frac(TH[i] - strands[k].angle + 0.5) - 0.5, c = Math.exp(-(side * side) / (WIDTH * WIDTH));
      if (c > closeness[i]) { closeness[i] = c; strandOf[i] = k; }
    }
    if (closeness[i] < 0.08) { strandOf[i] = -1; }
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Icicles";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sh = 0.6 + 0.3 * Math.sin(TAU * (t * 3 + starD[i]));
        r = drop[0] * sh; g = drop[1] * sh; b = drop[2] * sh;
      } else {
        r = back[0]; g = back[1]; b = back[2];
        var s = strandOf[i];
        if (s >= 0) {
          var st = strands[s], near = closeness[i];
          // how far above the nearest falling drop this LED is, as a fraction of the gap between drops
          var u = frac(H[i] * st.drops + t * st.drips + st.phase) / st.drops;
          var head = Math.exp(-(u * u) / 0.002) * 1.2;
          var trail = u < len ? Math.pow(1 - u / len, 2) : 0;
          var steady = 0.2;                                         // the strand itself glows faintly all the time
          r += (drop[0] * head + tail[0] * (trail * 0.8 + steady)) * near;
          g += (drop[1] * head + tail[1] * (trail * 0.8 + steady)) * near;
          b += (drop[2] * head + tail[2] * (trail * 0.8 + steady)) * near;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
