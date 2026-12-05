# Builds the ten "showpiece" effects into led-studio/studio/my-effects. Each output file is self-contained:
# the shared part below (learning the tree's shape) is pasted into every one.
# Run:  python make_effects.py
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "led-studio", "studio", "my-effects")

SHAPE = r'''
var createAnimation = function (settings) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = @SEED@;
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
  animation.title = "@NAME@";
@BODY@
  animation.loopingStyle = 0;
  return animation;
};
'''

def slider(name, title, default, lo, hi):
    return '  { paramName: "%s", title: "%s", type: "slider", defaultValue: %s, minValue: %s, maxValue: %s }' % (name, title, default, lo, hi)

def wells(name, title, options):
    return '  { paramName: "%s", title: "%s", type: "color-well", defaultValue: 0,\n    options: [%s] }' % (
        name, title, ", ".join('["0x%s", "0x%s"]' % o for o in options))

EFFECTS = []

def effect(name, about, seed, settings, body):
    EFFECTS.append((name, about, seed, settings, body))

# ------------------------------------------------------------------------------------------------------------
effect("Comet Chase",
"Comets race up the tree on a spiral track, each with a hot white head and a long tail of glittering dust.\n// Every time one reaches the top the star flares. Loops seamlessly.", 4101,
[slider("seconds", "Loop length (seconds)", 12, 6, 30), slider("comets", "Comets", 3, 1, 6), slider("turns", "Turns round the tree", 3, 1, 5),
 slider("tail", "Tail length", 5, 1, 9),
 wells("colors", "Head and tail", [("FFF6D8", "FF7A00"), ("EAF6FF", "1E6BFF"), ("FFE6F6", "FF2A8A"), ("F0FFE0", "20D060")])],
r'''
  var head = hex(p.colors[0]), tail = hex(p.colors[1]);
  var count = Math.round(p.comets), turns = Math.round(p.turns), laps = 2, tailLen = 0.14 + p.tail * 0.05;
  var range = 1.2 + tailLen * 2, topAt = 1.1 / range;       // the head runs from below the tree to well above it
  for (f = 0; f < frames; f++) {
    var t = f / frames, flash = 0;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) { flash = Math.max(flash, Math.exp(-frac(t * laps + k / count - topAt) * 9)); }
    for (i = 0; i < n; i++) {
      var r, g, b, a, m;
      if (i >= starStart) {
        // the star: a quiet ember that flares, with a ring running out to its tips, when a comet arrives
        var ring = Math.exp(-Math.pow((starD[i] - (1 - flash) * 1.3) / 0.3, 2)) * flash;
        a = 0.14 + flash * (1 - 0.45 * starD[i]) + ring * 0.6;
        m = clamp(flash * 1.3);
        r = (tail[0] + (head[0] - tail[0]) * m) * a + ring * 0.3; g = (tail[1] + (head[1] - tail[1]) * m) * a + ring * 0.3; b = (tail[2] + (head[2] - tail[2]) * m) * a + ring * 0.3;
      } else {
        // night sky with a few faint stars
        var st = RA[i] > 0.86 ? Math.pow(Math.max(0, Math.sin(TAU * (t * (1 + Math.floor(RB[i] * 3)) + RB[i]))), 18) * 0.3 : 0;
        r = 0.004 + st * 0.8; g = 0.008 + st * 0.9; b = 0.034 + st;
        for (k = 0; k < count; k++) {
          var u = frac(t * laps + k / count);
          var behind = u * range - 0.1 - H[i];                               // how far below the comet's head this LED is
          if (behind < -0.07 || behind > tailLen * 2.2) { continue; }
          var lat = Math.abs(wrap(TH[i] - turns * H[i] - k / count - t)) / turns;   // how far off the comet's track
          if (lat > 0.25) { continue; }
          if (behind < 0) {
            a = Math.exp(-Math.pow(behind / 0.04, 2)) * Math.exp(-Math.pow(lat / 0.07, 2));
            r += (head[0] + 0.3) * a * 1.5; g += (head[1] + 0.3) * a * 1.5; b += (head[2] + 0.3) * a * 1.5;
          } else {
            var w = 0.055 + behind * 0.1;                                   // the tail spreads as it trails
            a = Math.exp(-behind / (tailLen / 2.2)) * Math.exp(-Math.pow(lat / w, 2));
            a *= Math.sin(TAU * (RA[i] + t * (8 + Math.floor(RB[i] * 9)))) > 0.2 ? 1.5 : 0.75;   // glittering dust
            m = clamp(behind / (tailLen * 0.45));
            var hot = Math.exp(-behind / 0.07) * Math.exp(-Math.pow(lat / 0.06, 2));
            r += (head[0] + (tail[0] - head[0]) * m) * a + hot; g += (head[1] + (tail[1] - head[1]) * m) * a + hot; b += (head[2] + (tail[2] - head[2]) * m) * a + hot;
          }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Lava Lamp",
"Slow glowing blobs drift up and down inside the tree in real 3D, swelling, merging and splitting like a lava\n// lamp. Loops seamlessly.", 4202,
[slider("seconds", "Loop length (seconds)", 24, 10, 60), slider("blobs", "Blobs", 9, 3, 14), slider("size", "Blob size", 5, 1, 9),
 wells("colors", "Blob core and glow", [("FFC400", "FF2A00"), ("FF7AD0", "7A1BFF"), ("B8FF5A", "00A0FF"), ("FFFFFF", "FF2060")])],
r'''
  var hot = hex(p.colors[0]), rim = hex(p.colors[1]);
  var nb = Math.round(p.blobs), size = 0.07 + p.size * 0.01, blobs = [];
  for (k = 0; k < nb; k++) {
    blobs.push({ ph: rnd(), ny: 1 + (k % 2), nx: k % 3 - 1, a0: rnd(), rad: 0.55 + 0.45 * rnd(), s: size * (0.75 + 0.55 * rnd()), wob: rnd() });
  }
  var bx = new Array(nb), by = new Array(nb), bz = new Array(nb), bs = new Array(nb);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nb; k++) {
      var q = blobs[k], yb = 0.5 - 0.5 * Math.cos(TAU * (q.ny * t + q.ph));      // rises and sinks, lingering at each end
      var rr = q.rad * widthAt(yb) / S3, ang = TAU * (q.a0 + q.nx * t);
      bx[k] = rr * Math.cos(ang); bz[k] = rr * Math.sin(ang); by[k] = 0.04 + 0.95 * yb;
      bs[k] = q.s * (1 + 0.2 * Math.sin(TAU * (2 * t + q.wob))) * (0.75 + 0.85 * (1 - yb)); bs[k] *= bs[k];   // bigger low down, where the tree is wide
    }
    for (i = 0; i < n; i++) {
      var field = 0;
      for (k = 0; k < nb; k++) {
        var dx = PX[i] - bx[k], dy = PY[i] - by[k], dz = PZ[i] - bz[k];
        field += bs[k] / (dx * dx + dy * dy + dz * dz + 0.0006);
      }
      var glow = smooth(0.8, 1.9, field), core = smooth(1.9, 4.5, field);
      if (i >= starStart) { glow = Math.max(glow, 0.45 + 0.15 * Math.sin(TAU * (t * 2 - starD[i]))); }
      var breathe = 0.07 + 0.025 * Math.sin(TAU * (t + H[i]));                     // the liquid the blobs float in
      var r = (rim[0] * breathe + 0.012) * (1 - glow) + (rim[0] + (hot[0] - rim[0]) * core) * glow;
      var g = (rim[1] * breathe) * (1 - glow) + (rim[1] + (hot[1] - rim[1]) * core) * glow;
      var b = (rim[2] * breathe + 0.03) * (1 - glow) + (rim[2] + (hot[2] - rim[2]) * core) * glow;
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Thunderstorm",
"A brooding storm: rain streaks down dark clouds, then forked lightning cracks from the star down a jagged\n// path, flickers, and lights the whole tree for an instant. Loops seamlessly.", 4303,
[slider("seconds", "Loop length (seconds)", 16, 8, 40), slider("strikes", "Lightning strikes", 5, 1, 10), slider("rain", "Rain", 5, 0, 9),
 wells("colors", "Lightning and cloud", [("E4ECFF", "1C2C7A"), ("F4E8FF", "3C1670"), ("FFF6DC", "0E4040"), ("FFFFFF", "303640")])],
r'''
  var boltC = hex(p.colors[0]), cloud = hex(p.colors[1]);
  var ns = Math.round(p.strikes), SEG = 24, strikes = [], COLS = 36, colSpeed = [], colOff = [];
  for (k = 0; k < COLS; k++) { colSpeed.push(Math.round(secs / 4 * (3 + Math.floor(rnd() * 3))) || 1); colOff.push(rnd()); }
  for (k = 0; k < ns; k++) {
    var a = rnd(), path = [a], branch = [], bs = 5 + Math.floor(rnd() * 9), side = rnd() < 0.5 ? -1 : 1, s;
    for (s = 1; s <= SEG; s++) { a += (rnd() - 0.5) * 0.12; path.push(a); }
    var ba = path[bs];
    for (s = 0; s <= SEG; s++) { if (s > bs) { ba += side * (0.02 + rnd() * 0.07); } branch.push(s > bs ? ba : path[s]); }
    strikes.push({ T: (k + 0.15 + 0.6 * rnd()) / ns, path: path, branch: branch, bs: bs / SEG, end: 0.04 + rnd() * 0.3, bend: 0.25 + rnd() * 0.3 });
  }
  function along(arr, h) {                                   // the bolt's angle at a height
    var v = Math.max(0, Math.min(SEG - 0.001, (1 - h) * SEG)), lo = Math.floor(v);
    return arr[lo] + (arr[lo + 1] - arr[lo]) * (v - lo);
  }
  var reach = new Array(ns), power = new Array(ns);
  for (f = 0; f < frames; f++) {
    var t = f / frames, sky = 0;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < ns; k++) {
      var dt = frac(t - strikes[k].T) * secs;                // seconds since this strike began
      reach[k] = 0; power[k] = 0;
      if (dt < 1.7) {
        reach[k] = clamp(dt / 0.2);                          // the leader feeling its way down
        power[k] = dt < 0.2 ? 0.4 : Math.exp(-(dt - 0.2) * 3) * (frac((dt - 0.2) * 5.2) < 0.55 ? 1 : 0.3);   // then the flickering stroke
        if (dt >= 0.2) { sky = Math.max(sky, power[k]); }
      }
    }
    for (i = 0; i < n; i++) {
      var r, g, b, d, a;
      if (i >= starStart) {
        a = 0.07 + 0.03 * Math.sin(TAU * (t * 3 + RA[i]));
        for (k = 0; k < ns; k++) { a += power[k] * 1.6; }
        r = boltC[0] * a; g = boltC[1] * a; b = boltC[2] * a;
      } else {
        // rolling cloud, heavier towards the top
        var cl = (0.07 + 0.045 * Math.sin(TAU * (TH[i] * 2 + H[i] * 1.5 + t)) + 0.035 * Math.sin(TAU * (H[i] * 3 - t * 2 + RA[i] * 0.3))) * (0.45 + 0.9 * H[i]);
        cl += sky * 0.3;                                      // the flash lights the whole storm
        r = cloud[0] * cl + sky * 0.05; g = cloud[1] * cl + sky * 0.05; b = cloud[2] * cl + sky * 0.07;
        if (p.rain > 0) {
          var c = Math.floor(frac(TH[i]) * COLS) % COLS;
          var drop = Math.pow(frac(colOff[c] - H[i] * 1.3 - t * colSpeed[c]), 9) * p.rain * 0.075;
          r += 0.45 * drop; g += 0.65 * drop; b += drop;
        }
        for (k = 0; k < ns; k++) {
          if (!power[k]) { continue; }
          var q = strikes[k], depth = (1 - H[i]) / (1 - q.end);
          if (depth <= reach[k] * 1.02) {
            d = Math.abs(wrap(TH[i] - along(q.path, H[i])));
            a = (Math.exp(-Math.pow(d / 0.017, 2)) + 0.2 * Math.exp(-Math.pow(d / 0.07, 2))) * power[k] * 1.8;
            r += boltC[0] * a + a * 0.25; g += boltC[1] * a + a * 0.25; b += boltC[2] * a + a * 0.25;
          }
          if (1 - H[i] > q.bs && (1 - H[i] - q.bs) / q.bend <= reach[k] && 1 - H[i] < q.bs + q.bend) {
            d = Math.abs(wrap(TH[i] - along(q.branch, H[i])));
            a = Math.exp(-Math.pow(d / 0.015, 2)) * power[k] * 0.9;
            r += boltC[0] * a; g += boltC[1] * a; b += boltC[2] * a;
          }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Mirror Ball",
"Party time: bright spots of light sweep round the tree as if thrown by a mirror ball, a second fainter layer\n// drifts the other way, and the star glitters like the ball itself. Loops seamlessly.", 4404,
[slider("seconds", "Loop length (seconds)", 16, 6, 40), slider("spots", "Spots round the tree", 8, 4, 14), slider("speed", "Turns per loop", 1, 1, 4),
 wells("colors", "Spots and room light", [("FFFFFF", "3A20FF"), ("FFF0C8", "FF1E5A"), ("E0FFFF", "00A070"), ("FFE6FF", "FF7A00")])],
r'''
  var spot = hex(p.colors[0]), wash = hex(p.colors[1]);
  var cols = Math.round(p.spots), rows = Math.max(3, Math.round(cols * 0.9)), turns = Math.round(p.speed);
  function hash(a, b) { return frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453); }
  var cell = [0, 0];
  function layer(th, h, nc, nr, shift, size) {              // a brick pattern of round spots; returns brightness and the spot's own random number
    var v = h * nr, cy = Math.floor(v), uu = frac(th - shift) * nc + (cy % 2) * 0.5, fx = Math.floor(uu);
    var hsh = hash(fx % nc, cy), dx = uu - fx - 0.5, dy = v - cy - 0.5;
    cell[1] = hsh;
    cell[0] = hsh < 0.14 ? 0 : 1 - smooth(size * 0.55, size, Math.sqrt(dx * dx + dy * dy));
    return cell;
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.22 + 0.9 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 5))))), 5);   // glittering facets
        r = spot[0] * a + wash[0] * 0.15; g = spot[1] * a + wash[1] * 0.15; b = spot[2] * a + wash[2] * 0.15;
      } else {
        var w = 0.11 + 0.07 * Math.sin(TAU * (H[i] * 1.5 + t)) + 0.04 * Math.sin(TAU * (TH[i] + t * 2));          // the coloured room light
        r = wash[0] * w; g = wash[1] * w; b = wash[2] * w;
        layer(TH[i], H[i], cols, rows, t * turns, 0.36);
        a = cell[0] * (0.8 + 0.2 * Math.sin(TAU * (cell[1] + t * 3)));
        var tint = cell[1] > 0.72 ? 0.55 : 0;                                    // some spots pick up the room colour
        r += (spot[0] + (wash[0] * 1.6 - spot[0]) * tint) * a; g += (spot[1] + (wash[1] * 1.6 - spot[1]) * tint) * a; b += (spot[2] + (wash[2] * 1.6 - spot[2]) * tint) * a;
        layer(TH[i], H[i] + 0.37, cols * 2, rows * 2, -t * turns, 0.24);
        a = cell[0] * 0.3;
        r += spot[0] * a; g += spot[1] * a; b += spot[2] * a;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Double Helix",
"Two glowing ribbons wind up the tree like a strand of DNA, turning together, with rungs of light climbing\n// between them and pulses of energy racing along each ribbon. Loops seamlessly.", 4505,
[slider("seconds", "Loop length (seconds)", 14, 6, 40), slider("turns", "Twists", 2, 1, 4), slider("rungs", "Rungs", 10, 0, 20),
 wells("colors", "The two ribbons", [("00C8FF", "FF2DA0"), ("FFC400", "FF2000"), ("30FF70", "F4F4FF"), ("9A5BFF", "00FFD0")])],
r'''
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var turns = Math.round(p.turns), rungs = Math.round(p.rungs);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e;
      if (i >= starStart) {
        e = 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 0.9 - t * 4));               // the two colours chasing out through the star
        var core = Math.pow(1 - starD[i], 3) * 0.5;
        r = A[0] + (B[0] - A[0]) * e + core; g = A[1] + (B[1] - A[1]) * e + core; b = A[2] + (B[2] - A[2]) * e + core;
      } else {
        var phi = turns * H[i] + t * 2;
        var w = 0.034 * (1 + 1.7 * H[i]);                                        // keeps the ribbons the same thickness all the way up
        var d1 = wrap(TH[i] - phi), d2 = wrap(TH[i] - phi - 0.5);
        var s1 = Math.exp(-(d1 * d1) / (w * w)), s2 = Math.exp(-(d2 * d2) / (w * w));
        var p1 = 0.6 + 0.4 * Math.sin(TAU * (H[i] * 3 - t * 5)), p2 = 0.6 + 0.4 * Math.sin(TAU * (H[i] * 3 - t * 5 + 0.5));
        var white = (Math.pow(s1, 5) * p1 + Math.pow(s2, 5) * p2) * 0.45;        // a hot thread down the middle of each ribbon
        r = 0.006 + A[0] * s1 * p1 + B[0] * s2 * p2 + white;
        g = 0.008 + A[1] * s1 * p1 + B[1] * s2 * p2 + white;
        b = 0.035 + A[2] * s1 * p1 + B[2] * s2 * p2 + white;
        if (rungs > 0) {
          var band = Math.exp(-Math.pow((frac(H[i] * rungs - t * 3) - 0.5) / 0.14, 2)) * 0.38 * (1 - Math.max(s1, s2));
          e = 1 - Math.abs(frac(TH[i] - phi) * 2 - 1);                           // 0 at one ribbon, 1 at the other
          r += (A[0] + (B[0] - A[0]) * e) * band; g += (A[1] + (B[1] - A[1]) * e) * band; b += (A[2] + (B[2] - A[2]) * e) * band;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Raindrops",
"The tree becomes a still pond. Drops land at random and rings of light spread out from each one through the\n// branches in true 3D, crossing and fading. Loops seamlessly.", 4606,
[slider("seconds", "Loop length (seconds)", 15, 8, 40), slider("drops", "Drops", 10, 3, 20), slider("reach", "How far the rings travel", 5, 1, 9),
 wells("colors", "Rings and water", [("7AF0FF", "0030A0"), ("FFD890", "7A1800"), ("D0FF90", "005A40"), ("FFC0F0", "40107A")])],
r'''
  var ringC = hex(p.colors[0]), water = hex(p.colors[1]);
  var nd = Math.round(p.drops), drops = [], speed = 0.36, life = 1.4 + p.reach * 0.3;
  for (k = 0; k < nd; k++) { var at = Math.floor(rnd() * (starStart || n)); drops.push({ x: PX[at], y: PY[at], z: PZ[at], T: (k + rnd() * 0.85) / nd }); }
  var rad = new Array(nd), amp = new Array(nd), age = new Array(nd);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nd; k++) {
      age[k] = frac(t - drops[k].T) * secs;
      rad[k] = speed * age[k];
      amp[k] = age[k] < life ? Math.pow(1 - age[k] / life, 1.4) : 0;
    }
    for (i = 0; i < n; i++) {
      // deep water with slow light playing through it
      var w = 0.10 + 0.05 * Math.sin(TAU * (PX[i] * 2.3 + t)) * Math.sin(TAU * (PZ[i] * 2.3 - t) + H[i] * 5);
      var r = water[0] * w, g = water[1] * w, b = water[2] * w;
      for (k = 0; k < nd; k++) {
        if (!amp[k]) { continue; }
        var dx = PX[i] - drops[k].x, dy = PY[i] - drops[k].y, dz = PZ[i] - drops[k].z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var e = d - rad[k];
        if (e > 0.15 || e < -0.38) { continue; }
        var a = (Math.exp(-(e * e) / 0.0022) + 0.55 * Math.exp(-Math.pow(e + 0.11, 2) / 0.0022) + 0.3 * Math.exp(-Math.pow(e + 0.22, 2) / 0.0022)) * amp[k] * 1.7;
        var splash = age[k] < 0.35 ? Math.exp(-(d * d) / 0.01) * (1 - age[k] / 0.35) * 1.3 : 0;
        r += ringC[0] * a + splash; g += ringC[1] * a + splash; b += ringC[2] * a + splash;
      }
      if (i >= starStart) { r += ringC[0] * 0.12; g += ringC[1] * 0.12; b += ringC[2] * 0.12; }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Fire and Ice",
"Half the tree burns with rising flames, the other half is frozen and glittering, and the two swirl slowly\n// round each other with white-hot steam where they meet. Loops seamlessly.", 4707,
[slider("seconds", "Loop length (seconds)", 16, 8, 40), slider("speed", "Turns per loop", 1, 1, 3), slider("flames", "Flame height", 6, 1, 9),
 slider("swirl", "Swirl", 3, 0, 8),
 wells("colors", "Fire and ice", [("FF5A00", "00B4FF"), ("FF2040", "40FFD0"), ("FFB000", "8A60FF"), ("FF3CA0", "D0F0FF")])],
r'''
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
''')

# ------------------------------------------------------------------------------------------------------------
effect("Kaleidoscope",
"Mirrored jewel patterns bloom and fold round the tree like the view down a kaleidoscope, with fine bright\n// lines where the colours meet. Loops seamlessly.", 4808,
[slider("seconds", "Loop length (seconds)", 18, 8, 40), slider("mirrors", "Mirrors", 5, 3, 10), slider("detail", "Detail", 2, 1, 7),
 slider("lines", "Bright lines", 3, 0, 9),
 wells("colors", "Jewel colours", [("FF1E6E", "18D6FF"), ("FFB400", "7A1BFF"), ("16E06A", "FF2A1A"), ("FFFFFF", "2040FF")])],
r'''
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var P = [A, B, [A[0] * 0.10 + B[0] * 0.06, A[1] * 0.06 + B[1] * 0.10, A[2] * 0.10 + B[2] * 0.10], [B[0] * 0.7 + A[2] * 0.3, B[1] * 0.5 + A[0] * 0.4, B[2] * 0.6 + A[1] * 0.4]];
  var sym = Math.round(p.mirrors), det = p.detail, out = [0, 0, 0];
  function pal(v) {                                          // a loop of colour: first, second, deep shadow, a blend, and round again
    v = frac(v) * 4;
    var q = Math.floor(v), m = v - q, c0 = P[q % 4], c1 = P[(q + 1) % 4];
    m = m * m * (3 - 2 * m);
    out[0] = c0[0] + (c1[0] - c0[0]) * m; out[1] = c0[1] + (c1[1] - c0[1]) * m; out[2] = c0[2] + (c1[2] - c0[2]) * m;
    return out;
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var c, line;
      if (i >= starStart) {
        c = Math.sin(TAU * (starD[i] * 1.2 - t * 3));
        pal(c * 0.3 + t * 2 + 0.1);
        line = Math.pow(1 - starD[i], 3) * 0.6;
      } else {
        var u = Math.abs(frac((TH[i] + t / sym) * sym) - 0.5) * 2;               // fold the tree into mirrored wedges
        var hh = H[i] - 0.5;
        var v1 = Math.sin(TAU * (u * det * 0.5 + 0.35 * Math.sin(TAU * (H[i] * 2 - t))));
        var v2 = Math.sin(TAU * (H[i] * det * 0.7 - t * 2 + u * u * 0.8));
        var v3 = Math.sin(TAU * (Math.sqrt(u * u + hh * hh * 4) * det * 0.5 - t * 3));
        c = (v1 + v2 + v3) / 3;
        pal(c * 0.7 + t + H[i] * 0.25);
        line = Math.exp(-Math.pow(c / 0.045, 2)) * p.lines * 0.11;
      }
      put(frame, i, out[0] + line, out[1] + line, out[2] + line);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Colour Tide",
"The whole tree is repainted again and again, each time from a new direction: a glowing edge sweeps straight\n// through the branches, bursts out from a point, pours down from the star or winds round like a ribbon,\n// leaving a new colour behind it. Loops seamlessly.", 4909,
[slider("seconds", "Loop length (seconds)", 24, 10, 60), slider("sweeps", "Colours in the loop", 6, 3, 9), slider("glow", "Edge glow", 6, 0, 9),
 slider("palette", "Palette (1 jewel, 2 Christmas, 3 ice, 4 sunset)", 1, 1, 4)],
r'''
  var PALETTES = [
    ["0xFF1744", "0xFF8A00", "0xFFD400", "0x00E070", "0x00B0FF", "0x6A2BFF", "0xF500A0", "0x00E5D0", "0xFF5A30"],
    ["0xE8001C", "0x00A838", "0xFFC21A", "0xFFF1DC", "0xB00020", "0x00C87A", "0xFF7A00", "0xD8F0FF", "0x7A0C2E"],
    ["0x2A6BFF", "0x7AE8FF", "0xE8F8FF", "0x7A5BFF", "0x00C8E0", "0xB8C8FF", "0x1840C0", "0xC0FFF4", "0x9A7BFF"],
    ["0xFF3A20", "0xFF8A00", "0xFFD060", "0xFF4A90", "0x9A2BD0", "0xFF6A40", "0x5A1BB0", "0xFFB040", "0xE0206A"]];
  var names = PALETTES[Math.max(0, Math.min(3, Math.round(p.palette) - 1))];
  var N = Math.round(p.sweeps), C = [], Q = [];
  for (k = 0; k < N; k++) { C.push(hex(names[k % names.length])); }
  for (k = 0; k < N; k++) {                                  // for each repaint, every LED's place in the queue, 0 first to 1 last
    var q = new Array(n), kind = k % 5, lo = 1e9, hi = -1e9, off = rnd();
    var az = TAU * rnd(), el = (rnd() - 0.5) * 1.6, ux = Math.cos(az) * Math.cos(el), uy = Math.sin(el), uz = Math.sin(az) * Math.cos(el);
    var at = Math.floor(rnd() * (starStart || n));
    for (i = 0; i < n; i++) {
      if (kind === 0 || kind === 3) { q[i] = PX[i] * ux + PY[i] * uy + PZ[i] * uz; }                                             // a flat sheet from a random direction
      else if (kind === 1) { q[i] = Math.sqrt(Math.pow(PX[i] - PX[at], 2) + Math.pow(PY[i] - PY[at], 2) + Math.pow(PZ[i] - PZ[at], 2)); }   // a ball growing from a point
      else if (kind === 2) { q[i] = Math.sqrt(Math.pow(PX[i] - SX, 2) + Math.pow(PY[i] - SY, 2) + Math.pow(PZ[i] - SZ, 2)); }               // pouring down from the star
      else { q[i] = H[i] * 2 + frac(TH[i] + off + H[i] * 1.5); }                                                                 // a ribbon winding up
      if (q[i] < lo) { lo = q[i]; }
      if (q[i] > hi) { hi = q[i]; }
    }
    for (i = 0; i < n; i++) { q[i] = (q[i] - lo) / ((hi - lo) || 1); }
    Q.push(q);
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames, slot = Math.min(N - 1, Math.floor(t * N)), sp = t * N - slot;
    var front = sp * 1.55 - 0.12;                             // the repaint finishes early, so each colour is held for a moment
    var now = C[slot], was = C[(slot + N - 1) % N], qs = Q[slot];
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var e = front - qs[i], m = smooth(-0.015, 0.015, e);
      var shade = 0.84 + 0.16 * Math.sin(TAU * (H[i] * 3 + TH[i] * 2 + t * 2));
      if (i >= starStart) { shade = 1; }
      var edge = Math.exp(-(e * e) / 0.0014) * p.glow * 0.16;
      var trail = e > 0 && e < 0.22 ? (1 - e / 0.22) * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (6 + Math.floor(RB[i] * 8))))), 8) * p.glow * 0.1 : 0;
      var r = (was[0] + (now[0] - was[0]) * m) * shade + edge + trail;
      var g = (was[1] + (now[1] - was[1]) * m) * shade + edge + trail;
      var b = (was[2] + (now[2] - was[2]) * m) * shade + edge + trail;
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Star Power",
"Energy climbs the tree in faster and faster waves, feeding the star until it can hold no more. It bursts,\n// and a shockwave rolls down through the branches leaving the whole tree glittering as it fades. Loops seamlessly.", 5010,
[slider("seconds", "Loop length (seconds)", 12, 8, 30), slider("streams", "Streams", 5, 1, 9), slider("glitter", "Afterglow glitter", 6, 0, 9),
 wells("colors", "Energy and resting tree", [("FFD23C", "2040FF"), ("FFFFFF", "E0102A"), ("80FFE0", "7A2BFF"), ("FF7AD0", "0A7A40")])],
r'''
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
''')

def build(effects, shape=None):
    for name, about, seed, settings, body in effects:
        text = "// %s\n// %s\n\nvar settings = [\n%s\n];\n%s" % (
            name, about, ",\n".join(settings),
            (shape or SHAPE).replace("@SEED@", str(seed)).replace("@NAME@", name).replace("@BODY@", body.strip("\n")))
        with open(os.path.join(OUT, name + ".js"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        print("wrote", name)


if __name__ == "__main__":
    build(EFFECTS)
