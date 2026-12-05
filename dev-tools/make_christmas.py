# Builds the ten Christmas-themed effects into led-studio/studio/my-effects. Uses the same shared "learn the tree's
# shape" block as make_effects.py, plus helpers for hanging things at well-spread spots on the tree.
# Run:  python make_christmas.py
from make_effects import SHAPE, slider, wells, build

EXTRA = r'''
  var ARC = new Array(n);                                               // distance round the tree for one full turn, at each LED
  for (i = 0; i < n; i++) { ARC[i] = TAU * R[i] / S3; }
  function pickSites(count, apart) {                                    // well-spread LEDs on the tree to hang things on
    var sites = [], tries = 0, lim = starStart || n;
    while (sites.length < count && tries < 60000) {
      var c = Math.floor(rnd() * lim), ok = H[c] > 0.04 && H[c] < 0.94, j;
      for (j = 0; ok && j < sites.length; j++) {
        var ex = PX[c] - PX[sites[j]], ey = PY[c] - PY[sites[j]], ez = PZ[c] - PZ[sites[j]];
        if (ex * ex + ey * ey + ez * ez < apart * apart) { ok = false; }
      }
      if (ok) { sites.push(c); }
      if (++tries % 4000 === 0) { apart *= 0.9; }
    }
    return sites;
  }
  var siteOf = new Array(n), LX = new Array(n), LY = new Array(n), LD = new Array(n);
  function nearest(sites, reach) {      // for every LED: its nearest site within reach, and where it sits across the surface from it
    for (var a = 0; a < n; a++) {
      siteOf[a] = -1;
      if (a >= starStart) { continue; }
      var best = reach * reach;
      for (var j = 0; j < sites.length; j++) {
        var c = sites[j], ex = PX[a] - PX[c], ey = PY[a] - PY[c], ez = PZ[a] - PZ[c], d = ex * ex + ey * ey + ez * ez;
        if (d < best) { best = d; siteOf[a] = j; }
      }
      if (siteOf[a] >= 0) {
        var s = sites[siteOf[a]];
        LX[a] = wrap(TH[a] - TH[s]) * TAU * (R[a] + R[s]) / 2 / S3; LY[a] = PY[a] - PY[s]; LD[a] = Math.sqrt(best);
      }
    }
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);'''

marker = "\n  var animation = Animation.animationWithFrameInterval(1 / fps);"
assert SHAPE.count(marker) == 1
SHAPE2 = SHAPE.replace(marker, EXTRA)

EFFECTS = []

def effect(name, about, seed, settings, body):
    EFFECTS.append((name, about, seed, settings, body))

# ------------------------------------------------------------------------------------------------------------
effect("Santa's Sleigh",
"Christmas Eve: Rudolph's red nose leads the reindeer and Santa's sleigh in a spiral up round the tree and off\n// over the top, trailing stardust. The star flashes ho-ho-ho as they pass. Loops seamlessly.", 6101,
[slider("seconds", "Loop length (seconds)", 14, 8, 40), slider("turns", "Turns round the tree", 2, 1, 4), slider("trail", "Stardust trail", 6, 1, 9),
 wells("colors", "Sleigh and stardust", [("FF1420", "FFC850"), ("FF1420", "E8F4FF"), ("20D060", "FFC850"), ("FF3CA0", "9AE0FF")])],
r'''
  var sleigh = hex(p.colors[0]), dust = hex(p.colors[1]);
  var turns = Math.round(p.turns), trail = 0.5 + p.trail * 0.16;
  var range = 1.25 + (0.6 + trail * 0.6) / (turns * 1.0);      // far enough that the whole team and most of its trail clears the top
  var topAt = 1.12 / range, gallop = Math.round(secs * 3);
  for (f = 0; f < frames; f++) {
    var t = f / frames, hh = t * range - 0.12, ds = t - topAt;
    var ho = ds > 0 && ds < 0.09 ? Math.pow(Math.sin(TAU * ds / 0.06), 2) : 0;    // three flashes as the sleigh goes over
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e, a;
      if (i >= starStart) {
        a = 0.42 + 0.1 * Math.sin(TAU * (t * 3 + RA[i])) + ho * 0.9;
        r = dust[0] * a + ho * 0.5; g = dust[1] * a + ho * 0.5; b = dust[2] * a + ho * 0.5;
      } else {
        var st = RA[i] > 0.84 ? Math.pow(Math.max(0, Math.sin(TAU * (t * (1 + Math.floor(RB[i] * 3)) + RB[i]))), 18) * 0.35 : 0;   // stars
        r = 0.004 + st * 0.8; g = 0.008 + st * 0.9; b = 0.036 + st;
        var behind = hh - H[i];
        if (behind > -0.06) {
          var lat = Math.abs(wrap(TH[i] - turns * H[i] - 0.2)) / turns;      // how far off the flight path, in tree heights
          var da = behind * turns * ARC[i];                                  // how far behind Rudolph, along the path
          if (lat < 0.22 && da > -0.1 && da < 0.75 + trail * 1.6) {
            var l2 = lat * lat;
            e = Math.exp(-(da * da + l2) / 0.0018);                          // Rudolph's nose
            r += e * 1.7; g += e * 0.06; b += e * 0.05;
            for (k = 0; k < 3; k++) {                                        // the reindeer, galloping
              var c = 0.11 + 0.09 * k;
              e = Math.exp(-((da - c) * (da - c) + l2) / 0.0016) * (0.55 + 0.45 * Math.sin(TAU * (t * gallop + k * 0.33)));
              r += e * 0.95; g += e * 0.5; b += e * 0.16;
            }
            e = Math.exp(-((da - 0.47) * (da - 0.47) / 0.008 + l2 / 0.004));       // the sleigh
            r += sleigh[0] * e * 1.4; g += sleigh[1] * e * 1.4; b += sleigh[2] * e * 1.4;
            e = Math.exp(-((da - 0.43) * (da - 0.43) + l2) / 0.0009) * 0.8;        // Santa's white trim
            r += e; g += e; b += e;
            if (da > 0.56) {                                                 // stardust
              var x = da - 0.56, w = 0.045 + x * 0.1;
              a = Math.exp(-x / (trail / 2.2)) * Math.exp(-l2 / (w * w));
              a *= Math.sin(TAU * (RA[i] + t * (8 + Math.floor(RB[i] * 9)))) > 0.2 ? 1.5 : 0.6;
              r += dust[0] * a; g += dust[1] * a; b += dust[2] * a;
            }
          }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Candlelit Tree",
"An old-fashioned tree lit by real candles: dozens of little flames flicker warmly among dark branches, each\n// with its own pool of light, and now and then a draught passes round and makes them gutter. Loops seamlessly.", 6202,
[slider("seconds", "Loop length (seconds)", 16, 8, 40), slider("candles", "Candles", 44, 15, 80), slider("breeze", "Draught", 4, 0, 9),
 wells("colors", "Flame and branches", [("FFB43C", "0A3A12"), ("FFE2B0", "101840"), ("FF7A30", "3A0A0A"), ("FFD890", "000000")])],
r'''
  var flame = hex(p.colors[0]), tree = hex(p.colors[1]);
  var sites = pickSites(Math.round(p.candles), 0.14), nc = sites.length;
  nearest(sites, 0.13);
  var ph = [], flick = new Array(nc);
  for (k = 0; k < nc; k++) { ph.push([rnd(), rnd(), rnd()]); }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nc; k++) {
      var c = sites[k];
      var v = 0.82 + 0.1 * Math.sin(TAU * (3 * t + ph[k][0])) + 0.07 * Math.sin(TAU * (7 * t + ph[k][1])) + 0.05 * Math.sin(TAU * (13 * t + ph[k][2]));
      if (p.breeze > 0) {                                                      // a draught drifting round the tree
        var gust = Math.exp(-Math.pow(wrap(TH[c] - t * 2 - 0.3 * H[c]) / 0.09, 2));
        v *= 1 - gust * p.breeze * 0.09 * (0.55 + 0.45 * Math.sin(TAU * (t * 31 + ph[k][0])));
      }
      flick[k] = v;
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var a = 0.62 + 0.1 * Math.sin(TAU * (t * 3 + RA[i])) + 0.06 * Math.sin(TAU * (t * 7 + RB[i]));
        r = flame[0] * a + 0.12; g = flame[1] * a + 0.08; b = flame[2] * a;
      } else {
        var shade = 0.3 + 0.35 * RB[i];
        r = tree[0] * shade; g = tree[1] * shade; b = tree[2] * shade;
        var s = siteOf[i];
        if (s >= 0) {
          if (i === sites[s]) {                                                // the flame itself
            r = flame[0] * flick[s] + 0.25 * flick[s]; g = flame[1] * flick[s] + 0.2 * flick[s]; b = flame[2] * flick[s] + 0.08;
          } else {                                                             // its pool of light on the branches around
            var glow = Math.exp(-(LD[i] * LD[i]) / 0.004) * 0.55 * flick[s];
            r += flame[0] * glow; g += flame[1] * glow * 0.62; b += flame[2] * glow * 0.3;
          }
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Tinsel",
"Garlands of tinsel hang in swags from bow to bow round a green tree. Glints run along every strand and a\n// band of light slides down the tree as if the room lights were catching it. Loops seamlessly.", 6303,
[slider("seconds", "Loop length (seconds)", 12, 6, 40), slider("rows", "Garlands", 5, 3, 8), slider("swags", "Swags round the bottom", 6, 3, 10),
 slider("sparkle", "Sparkle", 6, 0, 9),
 wells("colors", "Tinsel and bows", [("E8F0FF", "FF1428"), ("FFC83C", "FF1428"), ("FF5AA0", "E8F0FF"), ("7AE0FF", "FFC83C")])],
r'''
  var tin = hex(p.colors[0]), bow = hex(p.colors[1]);
  var rows = Math.round(p.rows), swags = Math.round(p.swags), sag = Math.min(0.085, 0.5 / rows), defs = [];
  for (k = 0; k < rows; k++) {
    var h = 0.97 * (k + 0.75) / (rows + 0.45);
    defs.push({ h: h, ns: Math.max(3, Math.round(swags * widthAt(h) / widthAt(0.05))), off: rnd(), dir: k % 2 ? 1 : -1 });
  }
  var TD = new Array(n), TU = new Array(n), TR = new Array(n), PD = new Array(n);   // off the strand, along the swag, which garland, distance to the bow
  for (i = 0; i < n; i++) {
    TD[i] = 9; TR[i] = 0; TU[i] = 0; PD[i] = 9;
    for (k = 0; k < rows; k++) {
      var q = defs[k], u = frac(q.ns * TH[i] + q.off), d = H[i] - (q.h - sag * Math.sin(Math.PI * u));
      if (Math.abs(d) < Math.abs(TD[i])) {
        TD[i] = d; TR[i] = k; TU[i] = u;
        var du = Math.min(u, 1 - u) / q.ns * ARC[i], dv = H[i] - q.h;
        PD[i] = Math.sqrt(du * du + dv * dv);
      }
    }
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames, wave = 1.15 - frac(t * 2) * 1.3;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.45 + 0.75 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 4))))), 4);
        r = tin[0] * a; g = tin[1] * a; b = tin[2] * a;
      } else {
        var leaf = 0.6 + 0.6 * RB[i];
        r = 0.0; g = 0.085 * leaf; b = 0.028 * leaf;
        var band = Math.exp(-Math.pow(TD[i] / 0.026, 2));
        if (band > 0.01) {
          var glint = Math.pow(Math.max(0, Math.sin(TAU * (TU[i] * 3 + defs[TR[i]].dir * t * 4 + RA[i] * 0.25))), 6);
          var shim = Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 5))))), 10) * p.sparkle * 0.12;
          var sweep = Math.exp(-Math.pow((H[i] - wave) / 0.07, 2)) * 0.55;
          a = band * (0.42 + 0.55 * glint + sweep);
          r += tin[0] * a + band * shim; g += tin[1] * a + band * shim; b += tin[2] * a + band * shim;
        }
        var knot = Math.exp(-(PD[i] * PD[i]) / 0.0022);                          // a bow where each swag is pinned up
        r = r * (1 - knot) + bow[0] * knot; g = g * (1 - knot) + bow[1] * knot; b = b * (1 - knot) + bow[2] * knot;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Poinsettia",
"Big poinsettia flowers open among dark green leaves, six pointed petals unfurling from a golden heart, then\n// fold away again while others open elsewhere. Loops seamlessly.", 6404,
[slider("seconds", "Loop length (seconds)", 20, 10, 60), slider("flowers", "Flowers", 10, 4, 18), slider("size", "Flower size", 5, 1, 9),
 wells("colors", "Petals and heart", [("FF1024", "FFD23C"), ("FFF4F0", "FFD23C"), ("FF5AA0", "FFE680"), ("FF6A00", "FFF0A0")])],
r'''
  var petal = hex(p.colors[0]), heart = hex(p.colors[1]);
  var size = 0.11 + p.size * 0.014, sites = pickSites(Math.round(p.flowers), size * 2.1), nf = sites.length;
  nearest(sites, size * 1.05);
  var off = [], rot = [], open = new Array(nf);
  for (k = 0; k < nf; k++) { off.push((k + rnd() * 0.6) / nf); rot.push(rnd() * TAU); }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nf; k++) { var ph = frac(t + off[k]); open[k] = smooth(0, 0.22, ph) * (1 - smooth(0.72, 0.96, ph)); }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var e = smooth(0.35, 0.8, starD[i]), a = 0.8 + 0.2 * Math.sin(TAU * (t * 2 - starD[i]));
        r = (heart[0] + (petal[0] - heart[0]) * e) * a; g = (heart[1] + (petal[1] - heart[1]) * e) * a; b = (heart[2] + (petal[2] - heart[2]) * e) * a;
      } else {
        var leaf = (0.55 + 0.65 * RB[i]) * (0.85 + 0.15 * Math.sin(TAU * (H[i] * 2 + TH[i] + t)));
        r = 0.0; g = 0.105 * leaf; b = 0.03 * leaf;
        var s = siteOf[i];
        if (s >= 0 && open[s] > 0.02) {
          var rr = Math.sqrt(LX[i] * LX[i] + LY[i] * LY[i]), ang = Math.atan2(LY[i], LX[i]) - rot[s];
          var rib = Math.abs(Math.cos(3 * ang)), rib2 = Math.abs(Math.cos(3 * ang + Math.PI / 2));
          var outer = size * open[s] * (0.4 + 0.6 * Math.pow(rib, 1.3));              // six pointed bracts
          var inner = size * 0.56 * open[s] * (0.4 + 0.6 * Math.pow(rib2, 1.3));      // a second, smaller ring between them
          var m = 1 - smooth(outer * 0.75, outer * 1.05, rr), mi = 1 - smooth(inner * 0.75, inner * 1.05, rr);
          var lit = 0.55 + 0.45 * rib;                                                // brighter along each petal's rib
          r = r * (1 - m) + (petal[0] * lit + mi * 0.2) * m; g = g * (1 - m) + (petal[1] * lit + mi * 0.2) * m; b = b * (1 - m) + (petal[2] * lit + mi * 0.2) * m;
          var c = Math.exp(-(rr * rr) / 0.0014) * open[s] * (0.8 + 0.2 * Math.sin(TAU * (t * 6 + RA[i])));
          r = r * (1 - c) + heart[0] * c; g = g * (1 - c) + heart[1] * c; b = b * (1 - c) + heart[2] * c;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Christmas Jumper",
"The tree wears a knitted Christmas jumper: bands of zigzags, fir trees, snowflakes, hearts and diamonds in\n// chunky stitches, each band sliding slowly round the opposite way to the next. Loops seamlessly.", 6505,
[slider("seconds", "Loop length (seconds)", 16, 8, 40), slider("stitch", "Stitch size", 5, 1, 9), slider("scroll", "Sliding", 2, 0, 5),
 wells("colors", "Wool and pattern", [("C8101E", "FFF6EC"), ("0E5A2A", "FFF6EC"), ("14246E", "FFF6EC"), ("FFF6EC", "C8101E")])],
r'''
  var wool = hex(p.colors[0]), yarn = hex(p.colors[1]), gold = [1, 0.74, 0.14];
  var cell = 0.03 + p.stitch * 0.004, shift = Math.round(p.scroll);
  var MOTIFS = {
    zig: ["X...", ".X.X", "..X."],
    fir: ["..X...", ".XXX..", ".XXX..", "XXXXX.", "..o..."],
    snow: ["...X....", ".X.X.X..", "..XXX...", "XXXXXXX.", "..XXX...", ".X.X.X..", "...X...."],
    heart: [".X.X...", "XXXXX..", "XXXXX..", ".XXX...", "..X...."],
    dia: ["..X...", ".XoX..", "XoooX.", ".XoX..", "..X..."],
    line: ["o"], gap: ["."]
  };
  var ORDER = ["line", "zig", "line", "gap", "fir", "gap", "line", "gap", "snow", "gap", "line", "zig", "line", "gap", "heart", "gap", "line", "gap", "dia", "gap"];
  var bands = [], row = 0;
  while (row * cell < 1.1) {                                  // stack the bands from the foot of the tree upwards
    var m = MOTIFS[ORDER[bands.length % ORDER.length]], w = m[0].length;
    var round = TAU * widthAt(Math.min(1, (row + m.length / 2) * cell)) / S3;      // how far round the tree is at this band
    bands.push({ rows: m, from: row, w: w, reps: Math.max(2, Math.round(round / (w * cell))), dir: bands.length % 2 ? 1 : -1 });
    row += m.length;
  }
  var BI = new Array(n), BR = new Array(n);
  for (i = 0; i < n; i++) {
    var at = Math.max(0, Math.floor(PY[i] / cell));
    BI[i] = bands.length - 1;
    for (k = 0; k < bands.length; k++) { if (at >= bands[k].from && at < bands[k].from + bands[k].rows.length) { BI[i] = k; } }
    BR[i] = Math.max(0, Math.min(bands[BI[i]].rows.length - 1, bands[BI[i]].rows.length - 1 - (at - bands[BI[i]].from)));
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var e = smooth(0.4, 0.6, 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 1.5 - t * 3)));
        r = wool[0] + (yarn[0] - wool[0]) * e; g = wool[1] + (yarn[1] - wool[1]) * e; b = wool[2] + (yarn[2] - wool[2]) * e;
      } else {
        var bd = bands[BI[i]];
        var u = frac(TH[i] + bd.dir * t * shift / bd.reps) * bd.reps;
        var ch = bd.rows[BR[i]].charAt(Math.min(bd.w - 1, Math.floor(frac(u) * bd.w)));
        var knit = 0.8 + 0.2 * RB[i];                                             // the uneven look of wool
        if (ch === "X") {
          var tw = Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (2 + Math.floor(RB[i] * 4))))), 10) * 0.25;
          r = yarn[0] * knit + tw; g = yarn[1] * knit + tw; b = yarn[2] * knit + tw;
        } else if (ch === "o") {
          r = gold[0] * knit; g = gold[1] * knit; b = gold[2] * knit;
        } else {
          r = wool[0] * knit * 0.8; g = wool[1] * knit * 0.8; b = wool[2] * knit * 0.8;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Carol of the Bells",
"The tree rings like a peal of bells. Three golden rings are struck in the carol's four-note pattern\n// (ding, dong-ding, dong) and shimmer as they die away, a silver line steps down bar by bar, a deep bell\n// swells at the foot, and the star chimes on every note. Loops seamlessly.", 6606,
[slider("seconds", "Loop length (seconds)", 14, 8, 40), slider("tempo", "Tempo", 5, 1, 9), slider("ripple", "Ripples", 5, 0, 9),
 wells("colors", "Bells and descant", [("FFC83C", "D8E8FF"), ("FFF0D0", "FF2030"), ("FFC83C", "30D070"), ("E8F0FF", "FFC83C")])],
r'''
  var bell = hex(p.colors[0]), silver = hex(p.colors[1]);
  var bars = 4 * Math.max(1, Math.round(secs / (1.5 - p.tempo * 0.07) / 4)), beatSec = secs / bars / 3;
  var HB = [0.74, 0.53, 0.31], ON = [[0, 1.5], [1], [2]];                 // where each bell hangs, and the beats it is struck on
  var TONE = [[bell[0] * 0.8 + 0.2, bell[1] * 0.8 + 0.2, bell[2] * 0.8 + 0.2], bell, [bell[0], bell[1] * 0.62, bell[2] * 0.35]];
  var since = [0, 0, 0], env = [0, 0, 0];
  for (f = 0; f < frames; f++) {
    var t = f / frames, bt = t * bars, bar = Math.floor(bt) % bars, x = frac(bt) * 3, note = 9;
    for (k = 0; k < 3; k++) {
      since[k] = 9;
      for (var j = 0; j < ON[k].length; j++) { since[k] = Math.min(since[k], frac((x - ON[k][j]) / 3) * 3 * beatSec); }   // seconds since last struck
      env[k] = Math.exp(-since[k] / 0.4);
      note = Math.min(note, since[k]);
    }
    var hs = 0.93 - 0.17 * (bar % 4), cenv = Math.exp(-frac(bt) * 1.5), bass = Math.exp(-x * beatSec / 0.9), chime = Math.exp(-note / 0.18);
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.22 + 0.95 * chime * (1 - 0.4 * starD[i]);
        r = bell[0] * a + chime * 0.35; g = bell[1] * a + chime * 0.35; b = bell[2] * a + chime * 0.35;
      } else {
        var mote = RA[i] > 0.9 ? Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (1 + Math.floor(RA[i] * 30) % 3)))), 12) * 0.25 : 0;
        r = 0.012 + mote; g = 0.012 + mote * 0.8; b = 0.045 + mote * 0.4;
        for (k = 0; k < 3; k++) {
          if (env[k] < 0.01) { continue; }
          var dH = H[i] - HB[k];
          var hum = 0.78 + 0.22 * Math.cos(TAU * TH[i] * 8) * Math.cos(TAU * since[k] * 5);       // the ring trembling as it sounds
          a = env[k] * Math.exp(-(dH * dH) / 0.0042) * hum * 1.25;
          var go = since[k] * 0.2;                                                                 // two ripples running up and down from it
          a += env[k] * p.ripple * 0.1 * (Math.exp(-Math.pow(dH - go, 2) / 0.0007) + Math.exp(-Math.pow(dH + go, 2) / 0.0007));
          r += TONE[k][0] * a + a * a * 0.3; g += TONE[k][1] * a + a * a * 0.3; b += TONE[k][2] * a + a * a * 0.3;
        }
        a = Math.exp(-Math.pow(H[i] - hs, 2) / 0.0022) * cenv * (0.7 + 0.3 * Math.sin(TAU * (RA[i] + t * 9)));   // the descant, a step lower each bar
        r += silver[0] * a; g += silver[1] * a; b += silver[2] * a;
        if (H[i] < 0.22) { a = (1 - H[i] / 0.22) * bass * 0.85; r += bell[0] * 0.9 * a; g += bell[1] * 0.4 * a; b += bell[2] * 0.15 * a; }   // the great bell
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Snowed In",
"Snow falls on a bare green tree and settles, speck by speck, until the whole tree is white and glittering in\n// the moonlight. Then a gust of wind sweeps round and blows it all away. Loops seamlessly.", 6707,
[slider("seconds", "Loop length (seconds)", 24, 12, 60), slider("flakes", "Falling snow", 6, 0, 9), slider("glitter", "Glitter", 6, 0, 9),
 wells("colors", "Snow and tree", [("EAF2FF", "063A14"), ("EAF2FF", "0A1440"), ("FFE8F4", "3A0A14"), ("FFF4D8", "083030")])],
r'''
  var snow = hex(p.colors[0]), tree = hex(p.colors[1]);
  var TS = 0.68, TG = 0.80, TE = 0.93;                        // snow stops, the gust starts, the gust is over
  var thr = new Array(n), order = new Array(n), COLS = 30, colSpeed = [], colOff = [], spin = rnd();
  for (i = 0; i < n; i++) { thr[i] = 0.06 + 0.94 * (0.68 * RA[i] + 0.32 * (1 - H[i])); order[i] = frac(TH[i] - 0.25 * H[i] + spin); }   // top branches whiten first
  for (k = 0; k < COLS; k++) { colSpeed.push(Math.max(1, Math.round(secs / (2.6 + 1.8 * rnd())))); colOff.push(rnd()); }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var cover = t < TS ? t / TS * 1.03 : 1.03, gust = (t - TG) / (TE - TG) * 1.12;
    var fall = smooth(0, 0.04, t) * (1 - smooth(TS, TS + 0.06, t));
    var frost = smooth(0.3, 1, cover) * (1 - smooth(0, 1, gust));
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var a = 0.7 + 0.12 * Math.sin(TAU * (t * 4 + RA[i]));            // a golden star that frosts over, then thaws
        r = (1.0 + (snow[0] - 1.0) * frost) * a; g = (0.74 + (snow[1] - 0.74) * frost) * a; b = (0.22 + (snow[2] - 0.22) * frost) * a;
      } else {
        var green = 0.45 + 0.55 * RB[i];
        r = tree[0] * green; g = tree[1] * green; b = tree[2] * green;
        if (cover > thr[i] && !(gust > 0 && gust > order[i])) {
          var fresh = Math.exp(-(cover - thr[i]) / 0.03);                 // a flake has just landed here
          var shade = 0.6 + 0.18 * Math.sin(TAU * (H[i] * 2 + TH[i] * 3));
          var glint = Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (4 + Math.floor(RA[i] * 6))))), 14) * p.glitter * 0.09;
          r = snow[0] * shade + fresh * 0.4 + glint; g = snow[1] * shade + fresh * 0.4 + glint; b = snow[2] * shade + fresh * 0.4 + glint;
        } else if (fall > 0 && p.flakes > 0) {
          var fl = Math.pow(frac(colOff[Math.floor(frac(TH[i]) * COLS) % COLS] - H[i] * 1.1 - t * colSpeed[Math.floor(frac(TH[i]) * COLS) % COLS]), 12) * fall * p.flakes * 0.16;
          r += fl; g += fl; b += fl;
        }
        if (gust > -0.1 && gust < 1.2) {                                  // the edge of the gust, full of flying snow
          var e = order[i] - gust, streak = Math.exp(-(e * e) / 0.004) * (Math.sin(TAU * (RA[i] + t * (20 + Math.floor(RB[i] * 20)))) > 0 ? 1 : 0.25);
          r += streak * 0.9; g += streak * 0.95; b += streak;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Trimming the Tree",
"The whole ritual in one loop: a bare green tree, then the fairy lights come on in a spiral from the bottom,\n// a garland winds its way up, the baubles pop on one by one, and finally the star is lit and everything\n// glows together before the lights go down. Loops seamlessly.", 6808,
[slider("seconds", "Loop length (seconds)", 26, 14, 60), slider("baubles", "Baubles", 28, 10, 50), slider("turns", "Garland turns", 3, 1, 5),
 wells("colors", "Garland", [("FF1428", "FFC83C"), ("E8F0FF", "7AC8FF"), ("FFC83C", "20C050"), ("FF5AA0", "E8F0FF")])],
r'''
  var gA = hex(p.colors[0]), gB = hex(p.colors[1]);
  var T1 = 0.05, T2 = 0.26, T3 = 0.29, T4 = 0.47, T5 = 0.50, T6 = 0.73, T7 = 0.77, T8 = 0.94;   // lights, garland, baubles, star, lights down
  var PAL = [[1, 0.06, 0.1], [1, 0.72, 0.1], [0.1, 0.35, 1], [0.85, 0.9, 1], [0.1, 0.85, 0.3], [1, 0.15, 0.6]];
  var turns = Math.round(p.turns), sites = pickSites(Math.round(p.baubles), 0.16), nb = sites.length, born = [];
  nearest(sites, 0.085);
  for (k = 0; k < nb; k++) { born.push(T5 + (T6 - T5) * (k + 0.5) / nb); }
  for (f = 0; f < frames; f++) {
    var t = f / frames, master = 1 - smooth(T8, 1, t);
    var p1 = (t - T1) / (T2 - T1) * 1.06, p2 = (t - T3) / (T4 - T3) * 1.06;
    var starOn = t >= T7, flash = starOn ? Math.exp(-(t - T7) * secs / 0.5) : 0;
    var cheer = (starOn ? 1 + 0.45 * Math.exp(-(t - T7) * secs / 1.5) : 1) * master;      // everything glows brighter as the star comes on
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        if (!starOn) { r = 0.012; g = 0.012; b = 0.012; }
        else {
          a = (0.78 + 0.2 * Math.sin(TAU * (t * 5 - starD[i]))) * master + flash;
          r = a; g = 0.8 * a + flash * 0.2; b = 0.3 * a + flash * 0.6;
        }
      } else {
        var leaf = 0.6 + 0.6 * RB[i];
        r = 0.0; g = 0.07 * leaf; b = 0.024 * leaf;
        if (RA[i] < 0.24 && H[i] < p1) {                                   // fairy lights, switched on from the bottom up
          a = (0.62 + 0.3 * Math.sin(TAU * (RB[i] + t * (2 + Math.floor(RA[i] * 40) % 4))) + Math.exp(-(p1 - H[i]) / 0.05) * 0.7) * cheer;
          r += a; g += 0.76 * a; b += 0.4 * a;
        }
        if (p2 > 0 && H[i] < p2) {                                         // the garland, wound up from the bottom
          var lat = wrap(TH[i] - turns * H[i]) / turns;
          var band = Math.exp(-(lat * lat) / 0.0009);
          if (band > 0.01) {
            var e = smooth(0.3, 0.7, 0.5 + 0.5 * Math.sin(TAU * (TH[i] * 5 + t * 3)));
            var lead = Math.exp(-Math.pow((p2 - H[i]) / 0.03, 2)) * 0.8;
            a = band * 0.9;
            r = r * (1 - a) + ((gA[0] + (gB[0] - gA[0]) * e) * cheer + lead) * a;
            g = g * (1 - a) + ((gA[1] + (gB[1] - gA[1]) * e) * cheer + lead) * a;
            b = b * (1 - a) + ((gA[2] + (gB[2] - gA[2]) * e) * cheer + lead) * a;
          }
        }
        var s = siteOf[i];
        if (s >= 0 && t >= born[s]) {                                      // baubles: each pops on big, then settles
          var age = (t - born[s]) * secs, d = LD[i] / (0.042 * (1 + 0.9 * Math.exp(-age / 0.25)));
          var m = Math.exp(-d * d), c = PAL[s % PAL.length], pop = Math.exp(-age / 0.2) * 0.7 + (i === sites[s] ? 0.3 : 0);
          r = r * (1 - m) + (c[0] * cheer + pop) * m; g = g * (1 - m) + (c[1] * cheer + pop) * m; b = b * (1 - m) + (c[2] * cheer + pop) * m;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Heavenly Light",
"The star blazes and shafts of light pour down from it through the branches, turning slowly, while soft\n// rings of glory drift down the tree and a halo hangs just beneath the star. Loops seamlessly.", 6909,
[slider("seconds", "Loop length (seconds)", 16, 8, 40), slider("rays", "Shafts of light", 6, 3, 10), slider("pulses", "Rings of glory", 3, 0, 6),
 wells("colors", "Light and night", [("FFF0C8", "0A1040"), ("FFFFFF", "101830"), ("FFD890", "2A0A30"), ("D8F0FF", "04142A")])],
r'''
  var light = hex(p.colors[0]), night = hex(p.colors[1]);
  var N = Math.round(p.rays), N2 = N + 2, pulses = Math.round(p.pulses);
  for (f = 0; f < frames; f++) {
    var t = f / frames, gp = frac(t * pulses);
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, a;
      if (i >= starStart) {
        a = 0.88 + 0.12 * Math.sin(TAU * (t * 2 - starD[i] * 0.7));
        r = light[0] * a + 0.25; g = light[1] * a + 0.25; b = light[2] * a + 0.25;
      } else {
        var fall = 0.22 + 0.78 * Math.pow(H[i], 0.8);                              // strongest near the star
        var b1 = Math.pow(0.5 + 0.5 * Math.cos(TAU * (N * TH[i] - 2 * t)), 5);     // the broad shafts
        var b2 = Math.pow(0.5 + 0.5 * Math.cos(TAU * (N2 * TH[i] + t + 0.3 * H[i])), 6) * 0.35;   // finer ones drifting the other way
        var ray = (b1 + b2) * fall * (0.8 + 0.2 * Math.sin(TAU * (t * 2 + H[i])));
        var ring = pulses > 0 ? Math.exp(-Math.pow((H[i] - (1 - gp * 1.1)) / 0.045, 2)) * (1 - gp) * 0.9 : 0;
        var halo = Math.exp(-Math.pow((H[i] - 0.9) / 0.035, 2)) * 0.8;
        var mote = ray > 0.22 ? Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (3 + Math.floor(RB[i] * 6))))), 12) * 0.6 : 0;   // dust in the beams
        a = ray * 1.05 + ring + halo;
        var dark = 0.45 + 0.4 * H[i];
        r = night[0] * dark + light[0] * a + mote + Math.max(0, a - 0.9) * 0.5;
        g = night[1] * dark + light[1] * a + mote + Math.max(0, a - 0.9) * 0.5;
        b = night[2] * dark + light[2] * a + mote + Math.max(0, a - 0.9) * 0.5;
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

# ------------------------------------------------------------------------------------------------------------
effect("Crystal Snowflakes",
"Giant six-armed snowflakes grow across the tree like frost on a window: first the arms, then the side\n// branches, each one turning slowly before it melts into glitter. Loops seamlessly.", 7010,
[slider("seconds", "Loop length (seconds)", 18, 10, 60), slider("flakes", "Snowflakes", 7, 3, 16), slider("size", "Size", 5, 1, 9),
 wells("colors", "Snowflakes and sky", [("F4FAFF", "06164A"), ("D8F0FF", "2A0A4A"), ("FFFFFF", "5A0A14"), ("FFF0C8", "0A3A1A")])],
r'''
  var ice = hex(p.colors[0]), sky = hex(p.colors[1]);
  var size = 0.16 + p.size * 0.018, sites = pickSites(Math.round(p.flakes), size * 2.05), nf = sites.length;
  nearest(sites, size * 1.1);
  var off = [], rot0 = [], spin = [], grow = new Array(nf), fade = new Array(nf), rot = new Array(nf), SIXTH = TAU / 6, THIN = 0.0006;
  for (k = 0; k < nf; k++) { off.push((k + rnd() * 0.7) / nf); rot0.push(rnd()); spin.push(rnd() < 0.5 ? -1 : 1); }
  function flake(lx, ly, gr, turn) {                          // how brightly this spot is lit by a snowflake centred at 0,0
    var rr = Math.sqrt(lx * lx + ly * ly);
    if (rr > size * 1.1) { return 0; }
    var phi = Math.abs(wrap((Math.atan2(ly, lx) - turn) / SIXTH)) * SIXTH;        // angle away from the nearest of the six arms
    var along = rr * Math.cos(phi), perp = rr * Math.sin(phi), len = size * gr;
    var v = along <= len ? Math.exp(-(perp * perp) / THIN) : Math.exp(-(perp * perp + (along - len) * (along - len)) / THIN);
    for (var q = 0; q < 2; q++) {                             // two pairs of side branches on every arm
      var a0 = size * (q ? 0.7 : 0.42), bl = size * (q ? 0.2 : 0.3) * clamp((len - a0) / (size * 0.3));
      if (bl <= 0) { continue; }
      var u = (along - a0) * 0.5 + perp * 0.866, w = -(along - a0) * 0.866 + perp * 0.5;
      if (u > 0 && u < bl) { v = Math.max(v, Math.exp(-(w * w) / THIN) * 0.9); }
    }
    return Math.max(v, Math.exp(-(rr * rr) / 0.001) * Math.min(1, gr * 4));
  }
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < nf; k++) {
      var ph = frac(t + off[k]);
      grow[k] = smooth(0, 0.36, ph); fade[k] = 1 - smooth(0.78, 1, ph); rot[k] = (rot0[k] + spin[k] * t) * SIXTH;   // a sixth of a turn per loop looks the same again
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var a = 0.55 + 0.45 * Math.pow(Math.abs(Math.sin(TAU * (t * 2 + starD[i] * 0.5))), 2);
        r = ice[0] * a; g = ice[1] * a; b = ice[2] * a;
      } else {
        var deep = 0.4 + 0.35 * H[i] + 0.1 * Math.sin(TAU * (t + TH[i]));
        var drift = RA[i] > 0.9 ? Math.pow(Math.max(0, Math.sin(TAU * (RB[i] + t * (2 + Math.floor(RA[i] * 50) % 3)))), 16) * 0.3 : 0;
        r = sky[0] * deep + drift; g = sky[1] * deep + drift; b = sky[2] * deep + drift;
        var s = siteOf[i];
        if (s >= 0 && grow[s] > 0.01) {
          var v = flake(LX[i], LY[i], grow[s], rot[s]) * fade[s];
          var melt = (1 - fade[s]) * fade[s] * 4 * Math.pow(Math.max(0, Math.sin(TAU * (RA[i] + t * (9 + Math.floor(RB[i] * 9))))), 6) * (LD[i] < size ? 0.7 : 0);
          var haze = Math.exp(-(LD[i] * LD[i]) / (size * size * 0.45)) * 0.1 * fade[s] * grow[s];
          var tw = 0.82 + 0.18 * Math.sin(TAU * (RB[i] + t * 6));
          r += ice[0] * (v * tw + haze) + v * v * 0.3 + melt; g += ice[1] * (v * tw + haze) + v * v * 0.3 + melt; b += ice[2] * (v * tw + haze) + v * v * 0.3 + melt;
        }
      }
      put(frame, i, r, g, b);
    }
    animation.addFrame(frame);
  }
''')

if __name__ == "__main__":
    build(EFFECTS, SHAPE2)
