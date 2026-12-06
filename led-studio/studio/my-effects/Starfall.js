// Starfall
// A midnight-blue tree. Shooting stars leave the star on top one after another and spiral down round the tree,
// trailing glitter that lingers and fades, while faint stars twinkle in the dark. Loops seamlessly.

var settings = [
  { paramName: "seconds", title: "Loop length (seconds)", type: "slider", defaultValue: 18, minValue: 10, maxValue: 40 },
  { paramName: "comets", title: "Shooting stars", type: "slider", defaultValue: 3, minValue: 1, maxValue: 6 },
  { paramName: "tail", title: "Tail length", type: "slider", defaultValue: 5, minValue: 1, maxValue: 9 },
  { paramName: "colors", title: "Shooting star, glitter, night", type: "color-well", defaultValue: 0,
    options: [["0xFFF6D8", "0xFFB020", "0x06103C"], ["0xE8F6FF", "0x58B8FF", "0x180840"], ["0xFFFFFF", "0xFF2A2A", "0x042A10"]] }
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

  var head = hex(p.colors[0]), dust = hex(p.colors[1]), night = hex(p.colors[2]);
  var COMETS = p.comets, TURNS = 1.25;
  var tail = 0.12 + p.tail * 0.035, linger = tail * 2.2;         // bright tail, then a longer trail of fading glitter
  var travel = 1.12 + linger;                                    // far enough that the whole trail has left the tree before it repeats

  var twOn = new Array(n), twPhase = new Array(n), twRate = new Array(n), glit = new Array(n);
  for (i = 0; i < n; i++) { twOn[i] = rnd() < 0.1; twPhase[i] = rnd(); twRate[i] = 2 + Math.floor(rnd() * 4); glit[i] = rnd(); }

  var headH = new Array(COMETS);
  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Starfall";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var launch = 0;
    for (k = 0; k < COMETS; k++) {
      var go = frac(t + k / COMETS);                             // 0 as it leaves the star
      headH[k] = 1.06 - go * travel;
      var since = Math.min(go, 1 - go);
      launch = Math.max(launch, Math.exp(-(since / 0.025) * (since / 0.025)));
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        // the star glows softly and flashes each time it lets a shooting star go
        var glow = 0.5 + 0.12 * Math.sin(TAU * (t * 3 - starD[i]));
        r = head[0] * glow + launch; g = head[1] * glow * 0.92 + launch; b = head[2] * glow * 0.75 + launch;
      } else {
        var h = H[i], th = TH[i];
        var base = 0.8 + 0.6 * h;                              // the night is a little lighter towards the top
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        if (twOn[i]) {
          var tw = Math.pow(Math.max(0, Math.sin(TAU * (t * twRate[i] + twPhase[i]))), 8) * 0.45;
          r += tw * 0.8; g += tw * 0.88; b += tw;
        }
        for (k = 0; k < COMETS; k++) {
          var above = h - headH[k];                              // how far behind the head this LED is
          if (above < -0.05 || above > linger) { continue; }
          // the path is a spiral: at this height the shooting star passed at this angle
          var side = frac(th - (k / COMETS + TURNS * (1 - h)) + 0.5) - 0.5;
          var near = side * side;
          if (above < 0.03) {
            var hd = Math.exp(-near / 0.0045) * Math.exp(-(above * above) / 0.0016);      // the head: a bright round blob
            r += head[0] * hd * 1.4; g += head[1] * hd * 1.4; b += head[2] * hd * 1.4;
          }
          if (above >= 0 && above <= tail) {
            var tl = Math.exp(-near / 0.003) * Math.pow(1 - above / tail, 1.5);
            r += head[0] * tl; g += head[1] * tl; b += head[2] * tl;
          }
          if (above >= 0) {
            // glitter: a wider, dimmer trail where individual LEDs sparkle on and off as it fades
            var fade = 1 - above / linger;
            var gs = Math.exp(-near / 0.012) * fade * fade * 1.5 * (0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (glit[i] + above * 9)), 3));
            r += dust[0] * gs; g += dust[1] * gs; b += dust[2] * gs;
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
