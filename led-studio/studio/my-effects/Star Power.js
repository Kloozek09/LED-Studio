// Star Power
// Energy climbs the tree in faster and faster waves, feeding the star until it can hold no more. It bursts,
// and a shockwave rolls down through the branches leaving the whole tree glittering as it fades. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 12, minValue: 8, maxValue: 30 },
  { paramName: "streams", title: "Streams", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "glitter", title: "Afterglow glitter", type: "slider", defaultValue: 6, minValue: 0, maxValue: 9 },
  { paramName: "colors", title: "Energy and resting tree", type: "color-well", defaultValue: 0,
    options: [["0xFFD23C", "0x2040FF"], ["0xFFFFFF", "0xE0102A"], ["0x80FFE0", "0x7A2BFF"], ["0xFF7AD0", "0x0A7A40"]] }
];

var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 5010;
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
  animation.title = "Star Power";
  var energy = hex(p.colors[0]), base = hex(p.colors[1]);
  var streams = Math.round(p.streams), TB = 0.6, FALL = 0.15;       // the burst comes at 60% of the loop; the wave takes 15% to reach the foot
  var dd = new Array(n), far = 0;
  for (i = 0; i < n; i++) { dd[i] = Math.sqrt(Math.pow(PX[i] - SX, 2) + Math.pow(PY[i] - SY, 2) + Math.pow(PZ[i] - SZ, 2)); if (i < starStart && dd[i] > far) { far = dd[i]; } }
  for (i = 0; i < n; i++) { dd[i] = far ? dd[i] / far : 0; }
  for (f = 0; f < frames; f++) {
    var t = f / frames, tA = t / TB, x = (t - TB) / (1 - TB);
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        if (t < TB) {
          var ch = tA * tA, fl = 0.72 + 0.28 * Math.sin(TAU * (RA[i] + t * (10 + Math.floor(RB[i] * 12))));   // charging, and beginning to shake
          a = 0.12 + 0.95 * ch * fl;
          var wh = Math.pow(ch, 3) * 0.7;
          r = energy[0] * a + wh; g = energy[1] * a + wh; b = energy[2] * a + wh;
        } else {
          a = 0.12 + Math.exp(-x * 6) * 1.6;
          var w2 = Math.exp(-x * 9);
          r = energy[0] * a + w2; g = energy[1] * a + w2; b = energy[2] * a + w2;
        }
      } else {
        var rest = t < TB ? 0.11 * (1 - 0.55 * smooth(0, 1, tA)) : 0.05 + 0.06 * smooth(0.5, 1, x);
        rest *= 0.82 + 0.18 * Math.sin(TAU * (RA[i] + t * 2));
        r = base[0] * rest; g = base[1] * rest; b = base[2] * rest;
        if (t < TB) {
          var climb = 5.5 * tA * tA + 1.5 * tA;                                   // waves that speed up as the charge builds
          var wave = Math.pow(Math.max(0, Math.sin(TAU * (H[i] * 1.4 - climb))), 5);
          var lane = 0.4 + 0.6 * (0.5 + 0.5 * Math.cos(TAU * (TH[i] * streams + H[i] * 1.2 - t * 2)));
          a = wave * lane * smooth(0, 0.12, tA) * (0.65 + 0.5 * H[i]);
          r += energy[0] * a; g += energy[1] * a; b += energy[2] * a;
        } else {
          var e = dd[i] - (t - TB) / FALL;
          var shock = Math.exp(-(e * e) / 0.006);
          r += shock; g += shock; b += shock;
          if (e < 0) {
            var passed = TB + dd[i] * FALL, age = (t - passed) / (1 - passed);
            var tw = 1 - p.glitter * 0.085 + p.glitter * 0.17 * Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (5 + Math.floor(RA[i] * 9))))), 3);
            a = Math.pow(1 - clamp(age), 1.8) * tw * 0.95;
            r += energy[0] * a; g += energy[1] * a; b += energy[2] * a;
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
