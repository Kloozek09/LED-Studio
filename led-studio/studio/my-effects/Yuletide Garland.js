// Yuletide Garland
// A Christmas scene built for this tree's real 3D layout:
//   - deep evergreen foliage that slowly breathes
//   - a bright garland spiralling round the trunk, and glowing ornaments hung on the branches
//   - candle-like twinkles scattered through the branches
//   - snow drifting down through the tree in 3D
//   - a glowing star on top that flares once per loop and sends a wave of light down the tree
// Everything repeats exactly once per loop, so the movie loops with no visible jump.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 20, minValue: 10, maxValue: 40 },
  { paramName: "snow", title: "Snowfall", type: "slider", defaultValue: 3, minValue: 0, maxValue: 9 },
  { paramName: "twinkle", title: "Twinkle", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "garland", title: "Garland brightness", type: "slider", defaultValue: 7, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Garland, ornaments, foliage", type: "color-well", defaultValue: 0,
    options: [
      ["0xFFB400", "0xF0001E", "0x0B8A2E"],   // gold garland, red ornaments, green tree
      ["0xD8ECFF", "0x2F7BFF", "0x0A4A6A"],   // silver garland, blue ornaments, teal tree
      ["0xFFD27A", "0xFFFFFF", "0x8A0C16"]    // gold garland, white ornaments, deep red tree
    ] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) {
    p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue;
  });

  var TAU = Math.PI * 2;
  var n = defaultStrip.ledCount;
  var fps = defaultStrip.maxFrameRate;
  var frames = Math.max(2, Math.min(Math.round(p.seconds * fps), defaultStrip.movieCapacity));

  // Repeatable random numbers, so the scene is the same every time it is generated.
  var seed = 20261225;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function frac(v) { return v - Math.floor(v); }
  function hex(h) { var c = Color.colorWithHexString(h); return [c.r, c.g, c.b]; }

  var colA = hex(p.colors[0]), colB = hex(p.colors[1]), colLeaf = hex(p.colors[2]);

  // ---- learn the tree's shape from the layout ----
  var X = [], Y = [], Z = [], i, f;
  for (i = 0; i < n; i++) { var led = defaultStrip.ledAtIndex(i); X.push(led.x); Y.push(led.y); Z.push(led.z); }

  // On this tree the last 74 LEDs are the star topper.
  var starStart = n === 1674 ? 1600 : n;

  function percentile(values, q) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
  }
  var treeX = X.slice(0, starStart), treeY = Y.slice(0, starStart), treeZ = Z.slice(0, starStart);
  var cx = percentile(treeX, 0.5), cz = percentile(treeZ, 0.5);     // trunk position (ignores stray LEDs)
  var yLo = percentile(treeY, 0.01), yHi = percentile(treeY, 0.99);

  var H = new Array(n), TH = new Array(n), R = new Array(n);       // height 0..1, angle in turns, distance from trunk
  for (i = 0; i < n; i++) {
    H[i] = yHi > yLo ? Math.max(0, Math.min(1, (Y[i] - yLo) / (yHi - yLo))) : 0.5;   // lights all at one height count as half way up
    TH[i] = Math.atan2(Z[i] - cz, X[i] - cx) / TAU;
    R[i] = Math.sqrt((X[i] - cx) * (X[i] - cx) + (Z[i] - cz) * (Z[i] - cz));
  }

  // How wide the tree is at each height, used to keep snow on the tree's surface.
  var BANDS = 8, width = [];
  for (var b = 0; b < BANDS; b++) {
    var inBand = [];
    for (i = 0; i < starStart; i++) { if (Math.min(BANDS - 1, Math.floor(H[i] * BANDS)) === b) { inBand.push(R[i]); } }
    width.push(inBand.length ? percentile(inBand, 0.8) : (b ? width[b - 1] : 1));
  }
  function widthAt(h) {
    var v = Math.max(0, Math.min(BANDS - 1, h * BANDS - 0.5)), lo = Math.floor(v), hi = Math.min(BANDS - 1, lo + 1);
    return width[lo] + (width[hi] - width[lo]) * (v - lo);
  }

  // Star: distance of each star LED from the star's own centre, 0 (middle) to 1 (tips).
  var starD = new Array(n), sx = 0, sy = 0, sz = 0, sMax = 0, starCount = n - starStart;
  for (i = starStart; i < n; i++) { sx += X[i]; sy += Y[i]; sz += Z[i]; }
  if (starCount) { sx /= starCount; sy /= starCount; sz /= starCount; }
  for (i = starStart; i < n; i++) {
    starD[i] = Math.sqrt((X[i] - sx) * (X[i] - sx) + (Y[i] - sy) * (Y[i] - sy) + (Z[i] - sz) * (Z[i] - sz));
    sMax = Math.max(sMax, starD[i]);
  }
  for (i = starStart; i < n; i++) { starD[i] = sMax ? starD[i] / sMax : 0; }

  // ---- per-LED twinkle personalities ----
  var twOn = new Array(n), twPhase = new Array(n), twRate = new Array(n);
  var twShare = 0.05 + p.twinkle * 0.025;
  for (i = 0; i < n; i++) {
    twOn[i] = rnd() < twShare;
    twPhase[i] = rnd();
    twRate[i] = 3 + Math.floor(rnd() * 5);        // whole number of twinkles per loop keeps the loop seamless
  }

  // ---- snowflakes ----
  var flakes = [], flakeCount = p.snow * 5;
  for (i = 0; i < flakeCount; i++) {
    flakes.push({ angle: rnd(), phase: rnd(), falls: 1 + Math.floor(rnd() * 2), sway: 0.03 + rnd() * 0.05, swayRate: 1 + Math.floor(rnd() * 3), depth: 0.75 + rnd() * 0.3 });
  }
  var FLAKE = 0.1, fx = new Array(flakeCount), fy = new Array(flakeCount), fz = new Array(flakeCount);

  // ---- garland shapes ----
  var A_STRANDS = 2, A_TURNS = 1.75, A_WIDTH = 0.125;  // two strands, each climbing one and three-quarter turns
  var gAmount = p.garland / 7;

  // ---- ornaments: soft balls of colour hung at fixed spots on the outside of the tree ----
  var ORNAMENTS = 18, BALL = 0.12, orn = [];
  for (i = 0; i < ORNAMENTS; i++) {
    var oh = 0.06 + 0.8 * (i + 0.5) / ORNAMENTS + (rnd() - 0.5) * 0.03;
    var oa = (i * 0.61803 + rnd() * 0.08) * TAU;                      // golden-angle spacing spreads them evenly
    var orad = widthAt(oh) * 0.95;
    orn.push({ x: cx + Math.cos(oa) * orad, y: yLo + oh * (yHi - yLo), z: cz + Math.sin(oa) * orad, phase: rnd() });
  }
  // Which ornament (if any) each LED belongs to, and how strongly: worked out once, they do not move.
  var ornOf = new Array(n), ornAmt = new Array(n);
  for (i = 0; i < n; i++) {
    ornOf[i] = -1; ornAmt[i] = 0;
    if (i >= starStart) { continue; }
    for (var o = 0; o < ORNAMENTS; o++) {
      var ex = X[i] - orn[o].x, ey = Y[i] - orn[o].y, ez = Z[i] - orn[o].z;
      var e2 = (ex * ex + ey * ey + ez * ez) / (BALL * BALL);
      var amt = Math.exp(-e2 * e2);                                    // flat-topped, so each ball reads as a solid dot
      if (amt > ornAmt[i]) { ornAmt[i] = amt; ornOf[i] = o; }
    }
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Yuletide Garland";

  for (f = 0; f < frames; f++) {
    var t = f / frames;                               // 0..1 through the loop
    var frame = Frame.frameWithLedCount(n);

    // Where each snowflake is on this frame.
    for (var k = 0; k < flakeCount; k++) {
      var fl = flakes[k];
      var fh = 1.08 - frac(t * fl.falls + fl.phase) * 1.16;          // from just above the top to just below the bottom
      var fa = (fl.angle + fl.sway * Math.sin(TAU * (t * fl.swayRate + fl.phase))) * TAU;
      var fr = widthAt(Math.max(0, Math.min(1, fh))) * fl.depth;
      fx[k] = cx + Math.cos(fa) * fr; fz[k] = cz + Math.sin(fa) * fr; fy[k] = yLo + fh * (yHi - yLo);
    }

    // Once per loop: the star flares (at the loop point) and a wave of light runs down the tree.
    var edge = Math.min(t, 1 - t);
    var flare = Math.exp(-(edge / 0.04) * (edge / 0.04));
    var wu = (t - 0.03) / 0.3, wave = 0, waveH = 0;
    if (wu > 0 && wu < 1) { wave = Math.pow(Math.sin(Math.PI * wu), 0.6); waveH = 1.05 - wu * 1.2; }

    for (i = 0; i < n; i++) {
      var r, g, bl;

      if (i >= starStart) {
        // ---- the star ----
        var glow = 0.62 + 0.14 * Math.sin(TAU * (t * 4));
        var ring = Math.pow(Math.max(0, Math.sin(TAU * (starD[i] * 1.1 - t * 8))), 3) * 0.45;
        r = 1.0 * glow + ring + flare; g = 0.70 * glow + ring * 0.9 + flare; bl = 0.14 * glow + ring * 0.6 + flare * 0.85;
      } else {
        var h = H[i], th = TH[i];

        // foliage: slow waves of brightness drifting up the tree
        var breathe = 0.24 + 0.08 * Math.sin(TAU * (t * 2 - h * 1.5 + th));
        r = colLeaf[0] * breathe; g = colLeaf[1] * breathe; bl = colLeaf[2] * breathe;

        // garland: distance from the nearest strand, measured around the trunk; it turns slowly
        var ua = frac(A_STRANDS * (th + A_TURNS * h) - t);
        var da = Math.min(ua, 1 - ua) / A_WIDTH;
        var chase = 0.7 + 0.3 * Math.pow(Math.max(0, Math.sin(TAU * (th * 2 + h * 3 - t * 5))), 2);
        var bandA = Math.exp(-da * da) * gAmount * chase;
        var core = Math.exp(-da * da * 7) * gAmount * 0.3;             // a brighter line down the middle of the strand
        var cover = Math.min(1, bandA);
        r = r * (1 - cover * 0.9) + colA[0] * bandA + core;
        g = g * (1 - cover * 0.9) + colA[1] * bandA + core;
        bl = bl * (1 - cover * 0.9) + colA[2] * bandA + core;

        // ornaments sit on top of everything and glow gently
        if (ornOf[i] >= 0) {
          var oAmt = ornAmt[i], oGlow = 0.78 + 0.22 * Math.sin(TAU * (t * 2 + orn[ornOf[i]].phase));
          r = r * (1 - oAmt) + colB[0] * oGlow * oAmt;
          g = g * (1 - oAmt) + colB[1] * oGlow * oAmt;
          bl = bl * (1 - oAmt) + colB[2] * oGlow * oAmt;
        }

        // twinkles: brief warm-white candle flickers
        if (twOn[i]) {
          var tw = Math.pow(Math.max(0, Math.sin(TAU * (t * twRate[i] + twPhase[i]))), 10);
          r += tw; g += tw * 0.84; bl += tw * 0.55;
        }

        // snow: any flake near this LED in real 3D space
        if (flakeCount) {
          var snow = 0;
          for (k = 0; k < flakeCount; k++) {
            var dy = Y[i] - fy[k];
            if (dy > FLAKE * 2 || dy < -FLAKE * 2) { continue; }
            var dx = X[i] - fx[k], dz = Z[i] - fz[k];
            var d2 = (dx * dx + dy * dy + dz * dz) / (FLAKE * FLAKE);
            if (d2 < 6) { snow = Math.max(snow, Math.exp(-d2)); }
          }
          r += snow * 0.82; g += snow * 0.92; bl += snow;
        }

        // the wave of light from the star
        if (wave > 0) {
          var dw = (h - waveH) / 0.1;
          var lift = Math.exp(-dw * dw) * wave * 0.85;
          r += lift; g += lift * 0.88; bl += lift * 0.55;
        }
      }

      frame.setColorForLedAtIndex(Color.colorWithRedGreenBlue(Math.min(1, r), Math.min(1, g), Math.min(1, bl)), i);
    }
    animation.addFrame(frame);
  }

  animation.loopingStyle = 0;
  return animation;
};
