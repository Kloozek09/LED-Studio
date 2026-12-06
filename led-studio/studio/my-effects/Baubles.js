// Baubles
// A dark green tree hung with big round ornaments in five colours. Each one glows and dims at its own
// unhurried pace, and now and then a glint of light crosses it. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "count", title: "Ornaments", type: "slider", defaultValue: 34, minValue: 12, maxValue: 50 },
  { paramName: "size", title: "Ornament size", type: "slider", defaultValue: 5, minValue: 2, maxValue: 7 },
  { paramName: "colors", title: "Ornament colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1420", "0xFFB820", "0x2060FF", "0xE830C0", "0xFFFFFF"],
              ["0xFF1420", "0xFFB820", "0xFF1420", "0xFFB820", "0xFFFFFF"],
              ["0x60C8FF", "0xFFFFFF", "0x2060FF", "0xC0A0FF", "0x60FFE0"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 2468;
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

  var cols = p.colors.map(hex), COUNT = p.count, BALL = 0.06 + p.size * 0.014;
  var orn = [];
  for (k = 0; k < COUNT; k++) {
    var oh = 0.04 + 0.86 * (k + 0.5) / COUNT + (rnd() - 0.5) * 0.02;
    var oa = (k * 0.61803 + rnd() * 0.05) * TAU, orad = widthAt(oh) * 0.95;      // golden-angle spacing spreads them evenly
    orn.push({ x: cx + Math.cos(oa) * orad, y: yLo + oh * (yHi - yLo), z: cz + Math.sin(oa) * orad, colour: cols[k % cols.length], phase: rnd(), rate: 1 + Math.floor(rnd() * 3), glintAt: rnd() });
  }
  var ornOf = new Array(n), amt = new Array(n), across = new Array(n);
  for (i = 0; i < n; i++) {
    ornOf[i] = -1; amt[i] = 0; across[i] = 0;
    if (i >= starStart) { continue; }
    for (k = 0; k < COUNT; k++) {
      var ex = X[i] - orn[k].x, ey = Y[i] - orn[k].y, ez = Z[i] - orn[k].z;
      var e2 = (ex * ex + ey * ey + ez * ez) / (BALL * BALL), a = Math.exp(-e2 * e2);
      if (a > amt[i]) { amt[i] = a; ornOf[i] = k; across[i] = ey / BALL; }
    }
    if (amt[i] < 0.05) { ornOf[i] = -1; }
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Baubles";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.72 + 0.2 * Math.sin(TAU * (t * 2 - starD[i] * 0.5));
        r = 1.0 * sg; g = 0.76 * sg; b = 0.2 * sg;
      } else {
        var leaf = 0.13 + 0.04 * Math.sin(TAU * (t + H[i] + TH[i]));
        r = 0.02 * leaf * 4; g = leaf; b = 0.03 * leaf * 4;
        var o = ornOf[i];
        if (o >= 0) {
          var ball = orn[o], w = amt[i];
          var glow = 0.72 + 0.28 * Math.sin(TAU * (t * ball.rate + ball.phase));
          // once per loop a glint slides down across each ornament
          var gl = frac(t - ball.glintAt), sweep = (gl / 0.08) * 2 - 1;
          var glint = gl < 0.08 ? Math.exp(-Math.pow((across[i] + sweep) / 0.5, 2)) * 0.9 : 0;
          r = r * (1 - w) + (ball.colour[0] * glow + glint) * w;
          g = g * (1 - w) + (ball.colour[1] * glow + glint) * w;
          b = b * (1 - w) + (ball.colour[2] * glow + glint) * w;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
