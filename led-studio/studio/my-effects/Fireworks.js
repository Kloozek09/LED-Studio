// Fireworks
// A dark tree lit by bursts: each one flashes at a point on the tree and blooms outward through it as a
// crackling shell of colour that sags and fades. The star flashes with every burst. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "bursts", title: "Bursts", type: "slider", defaultValue: 12, minValue: 3, maxValue: 16 },
  { paramName: "size", title: "Burst size", type: "slider", defaultValue: 5, minValue: 2, maxValue: 9 },
  { paramName: "colors", title: "Burst colours", type: "color-well", defaultValue: 0,
    options: [["0xFF2020", "0x30FF50", "0xFFC020", "0x40A0FF", "0xFF40D0"],
              ["0xFFD060", "0xFFFFFF", "0xFF7A20", "0xFFD060", "0xFFFFFF"],
              ["0xFF1830", "0xFFFFFF", "0x20C040", "0xFF1830", "0xFFFFFF"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1231;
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

  var cols = p.colors.map(hex), BURSTS = p.bursts;
  var LIFE = Math.min(0.35, 4.2 / p.seconds);                    // each burst lasts about four seconds
  var reach = 0.3 + p.size * 0.085, SHELL = 0.13;
  var bursts = [];
  for (k = 0; k < BURSTS; k++) {
    var bh = 0.3 + rnd() * 0.6, ba = rnd() * TAU, br = widthAt(bh) * 0.85;
    bursts.push({ at: (k + rnd() * 0.6) / BURSTS, x: cx + Math.cos(ba) * br, y: yLo + bh * (yHi - yLo), z: cz + Math.sin(ba) * br, colour: cols[k % cols.length] });
  }
  var crackle = new Array(n), cRate = new Array(n);
  for (i = 0; i < n; i++) { crackle[i] = rnd(); cRate[i] = 9 + Math.floor(rnd() * 12); }
  var age = new Array(BURSTS), radius = new Array(BURSTS), by = new Array(BURSTS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Fireworks";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var flash = 0;
    for (k = 0; k < BURSTS; k++) {
      var a = frac(t - bursts[k].at) / LIFE;                      // 0 at the bang, 1 when it has faded
      age[k] = a;
      if (a < 1) {
        radius[k] = reach * (1 - Math.pow(1 - a, 2.6));           // fast at first, then slowing
        by[k] = bursts[k].y - 0.1 * a * a;                        // the shell sags as it fades
        flash = Math.max(flash, Math.exp(-(a / 0.07) * (a / 0.07)));
      }
    }
    for (i = 0; i < n; i++) {
      var r = 0.008, g = 0.012, b = 0.05;                         // a trace of night sky
      if (i >= starStart) {
        r = 0.22 + flash * 0.8; g = 0.18 + flash * 0.75; b = 0.1 + flash * 0.6;
      } else {
        var spark = 0.55 + 0.45 * Math.sin(TAU * (t * cRate[i] + crackle[i]));
        for (k = 0; k < BURSTS; k++) {
          var a2 = age[k];
          if (a2 >= 1) { continue; }
          var dx = X[i] - bursts[k].x, dy = Y[i] - by[k], dz = Z[i] - bursts[k].z;
          var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          var off = (dist - radius[k]) / SHELL;
          var glow = (Math.exp(-off * off) * 1.6 + (dist < radius[k] ? 0.28 : 0)) * Math.pow(1 - a2, 1.2) * spark;   // a bright shell with fading glitter inside it
          if (a2 < 0.12 && dist < 0.16) { glow += (1 - a2 / 0.12) * Math.exp(-(dist * dist) / 0.008); }   // the bang itself
          if (glow > 0.004) { var c = bursts[k].colour; r += c[0] * glow; g += c[1] * glow; b += c[2] * glow; }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
  animation.loopingStyle = 0;
  return animation;
};
