// Fire and Ice
// Half the tree burns with rising flames, the other half is frozen and glittering, and the two swirl slowly
// round each other with white-hot steam where they meet. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 40 },
  { paramName: "speed", title: "Turns per loop", type: "slider", defaultValue: 1, minValue: 1, maxValue: 3 },
  { paramName: "flames", title: "Flame height", type: "slider", defaultValue: 6, minValue: 1, maxValue: 9 },
  { paramName: "swirl", title: "Swirl", type: "slider", defaultValue: 3, minValue: 0, maxValue: 8 },
  { paramName: "colors", title: "Fire and ice", type: "color-well", defaultValue: 0,
    options: [["0xFF5A00", "0x00B4FF"], ["0xFF2040", "0x40FFD0"], ["0xFFB000", "0x8A60FF"], ["0xFF3CA0", "0xD0F0FF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4707;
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
  animation.title = "Fire and Ice";
  var fire = hex(p.colors[0]), ice = hex(p.colors[1]);
  var turns = Math.round(p.speed), reach = 1.5 - p.flames * 0.11, swirl = Math.round(p.swirl) * 0.125;
  var rate = Math.max(1, Math.round(secs / 2.5));          // how many times the flames climb the tree in one loop
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var e = 0.5 + 0.5 * Math.sin(TAU * (t * turns * 2 + starD[i] * 0.5)), c = Math.pow(1 - starD[i], 2) * 0.6;
        r = fire[0] * e + ice[0] * (1 - e) + c; g = fire[1] * e + ice[1] * (1 - e) + c; b = fire[2] * e + ice[2] * (1 - e) + c;
      } else {
        var side = Math.sin(TAU * (TH[i] - t * turns + swirl * H[i]));
        var fw = smooth(-0.14, 0.14, side), steam = Math.exp(-Math.pow(side / 0.13, 2));
        // flames: flicker climbing the tree, hottest at the bottom
        var fl = 0.5 + 0.5 * Math.sin(TAU * (H[i] * 2.5 - t * rate * 2 + RA[i])), fl2 = 0.5 + 0.5 * Math.sin(TAU * (TH[i] * 5 + H[i] * 4 - t * rate * 3 + RB[i] * 0.5));
        var heat = clamp((1.08 - H[i] * 0.72 * reach) * (0.4 + 0.42 * fl + 0.32 * fl2));
        var fr = fire[0] * Math.min(1, heat * 1.7) + Math.pow(heat, 5) * 0.35;
        var fg = fire[1] * heat * heat * 1.5 + Math.pow(heat, 4) * 0.45;
        var fb = fire[2] * heat * heat + Math.pow(heat, 7) * 0.3;
        // ice: bands of frost sinking, and hard glints
        var sh = 0.5 + 0.5 * Math.sin(TAU * (H[i] * 3 + t * rate + TH[i] * 2));
        var tw = Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (2 + Math.floor(RB[i] * 4))))), 14) * 0.9;
        var iv = 0.2 + 0.34 * sh;
        r = fr * fw + (ice[0] * iv + tw) * (1 - fw) + steam * 0.75;
        g = fg * fw + (ice[1] * iv + tw) * (1 - fw) + steam * 0.75;
        b = fb * fw + (ice[2] * iv + tw) * (1 - fw) + steam * 0.75;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
