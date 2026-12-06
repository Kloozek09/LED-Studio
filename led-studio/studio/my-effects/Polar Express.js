// Polar Express
// A little train of lights climbs a spiral track round the tree: a bright headlamp in front, coloured
// carriages behind, over a faint glowing rail on a snowy night. When it reaches the top the star lights up.
// Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 16, minValue: 8, maxValue: 30 },
  { paramName: "cars", title: "Carriages", type: "slider", defaultValue: 7, minValue: 2, maxValue: 10 },
  { paramName: "turns", title: "Turns of track", type: "slider", defaultValue: 3, minValue: 1, maxValue: 5 },
  { paramName: "colors", title: "Carriage colours", type: "color-well", defaultValue: 0,
    options: [["0xFF1420", "0x10C838", "0xFFB820", "0x2868FF"], ["0xFF1420", "0xFFFFFF", "0xFF1420", "0xFFFFFF"], ["0xFFB820", "0xFF6A10", "0xFFB820", "0xFF6A10"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1225;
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

  var cols = p.colors.map(hex), CARS = p.cars, TURNS = p.turns;
  var GAP = 0.06, trainLen = (CARS + 1) * GAP;
  var travel = 1.2 + trainLen;                                   // far enough that the whole train has left before it comes round again
  var TRACK = 0.045;
  // how close each LED is to the track, which winds up the tree as a spiral
  var onTrack = new Array(n);
  for (i = 0; i < n; i++) { var side = frac(TH[i] - TURNS * H[i] + 0.5) - 0.5; onTrack[i] = Math.exp(-(side * side) / (TRACK * TRACK)); }
  var snOn = new Array(n), snPhase = new Array(n), snRate = new Array(n);
  for (i = 0; i < n; i++) { snOn[i] = rnd() < 0.12; snPhase[i] = rnd(); snRate[i] = 2 + Math.floor(rnd() * 3); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Polar Express";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var headH = -0.08 + t * travel;                              // the engine's height on the tree
    var arrive = Math.exp(-Math.pow((headH - 1.02) / 0.14, 2));  // 1 as the engine reaches the top
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var glow = 0.3 + 0.08 * Math.sin(TAU * (t * 2 + starD[i])) + arrive * 0.8;
        r = 1.0 * glow; g = 0.8 * glow; b = 0.3 * glow;
      } else {
        var h = H[i], near = onTrack[i];
        r = 0.02; g = 0.035; b = 0.11;                            // night
        if (snOn[i]) { var sn = Math.pow(Math.max(0, Math.sin(TAU * (t * snRate[i] + snPhase[i]))), 10) * 0.35; r += sn; g += sn; b += sn; }
        if (near > 0.05) {
          r += 0.13 * near; g += 0.14 * near; b += 0.18 * near;   // the rail
          var behind = headH - h;                                 // how far back from the engine's nose this LED is
          if (behind > -0.07 && behind < 0) {
            var beam = (1 + behind / 0.07) * 0.55 * near;         // the headlamp's beam on the track ahead
            r += beam; g += beam * 0.9; b += beam * 0.55;
          } else if (behind >= 0 && behind < trainLen) {
            var car = Math.floor(behind / GAP), within = behind / GAP - car;
            if (within < 0.8) {                                  // a small dark gap between carriages
              if (car === 0) { r += 1.3 * near; g += 1.15 * near; b += 0.8 * near; }
              else { var c = cols[(car - 1) % cols.length]; r += c[0] * near * 1.25; g += c[1] * near * 1.25; b += c[2] * near * 1.25; }
            }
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
