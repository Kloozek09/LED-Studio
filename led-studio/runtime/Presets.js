// Presets: the kinds of layer that were effect scripts.
//
// Some of the effects that come with LED Studio were written as scripts: code that works out every light's color
// for every frame. Each of them is here as a kind of layer, so that the effect is a composition like any other
// (one layer of its kind) and opens in the Effect Wizard, where its colors and settings can be changed and other
// layers put over or under it.
//
// A kind's drawing is the script's own code, as it was written: it reads the lights, its settings and its colors
// in the way a script does, and where it used to hand a finished frame over it now waits (yield) until the next
// one is asked for. What it draws is therefore what the script drew, to the last number.
//
// This file is made from those scripts by a program; the scripts themselves are in LED Studio's history.
(function () {
  if (typeof Compose === 'undefined' || !Compose.add) { return; }
  var LETTERS = 'abcdefghijkl';

  // What a script is given to draw with, for one layer on one set of lights: its settings as the layer has them,
  // the lights, and a frame that writes into the layer's own row of colors (buf).
  function start(def, wells, body, c, x) {
    var n = c.n, buf = new Float64Array(n * 3), st = { buf: buf, at: -1, run: null };
    var strip = { ledCount: n, maxFrameRate: c.fps, movieCapacity: 1e9, ledAtIndex: function (i) { return c.strip.ledAtIndex(i); } };
    var frame = { setColorForLedAtIndex: function (color, i) { buf[3 * i] = color.r; buf[3 * i + 1] = color.g; buf[3 * i + 2] = color.b; } };
    var FrameIn = { frameWithLedCount: function () { buf.fill(0); return frame; } };
    var AnimationIn = { animationWithFrameInterval: function (d) { return { fps: 1 / d, frameInterval: d, loopingStyle: 0, addFrame: function () {} }; } };
    st.again = function () {
      var given = def.settings.map(function (s) {
        var out = { paramName: s.paramName, title: s.title, type: s.type, minValue: s.minValue, maxValue: s.maxValue };
        if (s.paramName === 'seconds') { out.defaultValue = c.frames / c.fps; }             // (the loop is as long as the composition makes it)
        else if (s.type === 'color-well') {
          out.options = [wells[s.paramName].map(function (k) { return '0x' + String((x.L.colors || {})[k.key] || k.def).replace('#', '').toUpperCase(); })];
          out.defaultValue = 0;
        } else { out.defaultValue = x.p[s.paramName]; }
        return out;
      });
      st.run = body(given, strip, FrameIn, AnimationIn);
      st.at = -1;
    };
    st.again();
    return st;
  }

  // Makes a kind of layer of a script: its sliders are the layer's settings (all but the loop's length, which is
  // the composition's), and the colors of its palette are the layer's colors.
  function preset(def, body) {
    var colors = [], params = [], wells = {};
    def.settings.forEach(function (s) {
      if (s.paramName === 'seconds') { return; }
      if (s.type === 'color-well') {
        var first = s.options[s.defaultValue] || s.options[0] || [];
        wells[s.paramName] = first.map(function (h, j) {
          var k = { key: LETTERS[colors.length], label: first.length > 1 ? s.title + ' ' + (j + 1) : s.title, def: '#' + String(h).replace('0x', '').replace('#', '').toLowerCase().slice(0, 6) };
          colors.push(k);
          return k;
        });
      } else {
        var whole = [s.defaultValue, s.minValue, s.maxValue].every(function (v) { return v === Math.round(v); });
        params.push({ key: s.paramName, label: s.title, kind: 'slider', min: s.minValue, max: s.maxValue, def: s.defaultValue, step: whole ? 1 : 0.1 });
      }
    });
    // (as with "One of my effects": off as it comes, so the effect is drawn as its script drew it)
    params.push({ key: 'clear', label: 'Its dark parts are see-through', kind: 'toggle', def: false });
    Compose.add({ id: def.id, name: def.name, about: def.about, group: 'Effects from the original LED Studio presets', colors: colors, params: params,
      own: { settings: def.settings, wells: wells },
      prep: function (c, x) { return start(def, wells, body, c, x); },
      frame: function (c, x, t) {
        var st = x.st, f = Math.min(c.frames - 1, Math.max(0, Math.round(t * c.frames)));
        if (f < st.at) { st.again(); }                    // (asked for an earlier frame: from the start again)
        while (st.at < f) { st.run.next(); st.at++; }
      },
      led: function (c, x, t, i, o) {
        var b = x.st.buf;
        o[0] = b[3 * i]; o[1] = b[3 * i + 1]; o[2] = b[3 * i + 2]; o[3] = 1;
        if (x.p.clear) {                                  // as bright as it is, so much it covers: a dark light lets what is under it show
          var m = Math.max(o[0], o[1], o[2]);
          if (m > 0.004) { o[0] /= m; o[1] /= m; o[2] /= m; }
          o[3] = m > 1 ? 1 : m;
        }
      }
    });
  }

  // ---------- Baubles ----------
  preset({"id":"preset-baubles","name":"Baubles","about":"A dark green tree hung with big round ornaments in five colors. Each one glows and dims at its own unhurried pace, and now and then a glint of light crosses it. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":30},{"paramName":"count","title":"Ornaments","type":"slider","defaultValue":34,"minValue":12,"maxValue":50},{"paramName":"size","title":"Ornament size","type":"slider","defaultValue":5,"minValue":2,"maxValue":7},{"paramName":"colors","title":"Ornament colors","type":"color-well","defaultValue":0,"options":[["0xFF1420","0xFFB820","0x2060FF","0xE830C0","0xFFFFFF"],["0xFF1420","0xFFB820","0xFF1420","0xFFB820","0xFFFFFF"],["0x60C8FF","0xFFFFFF","0x2060FF","0xC0A0FF","0x60FFE0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    orn.push({ x: cx + Math.cos(oa) * orad, y: yLo + oh * (yHi - yLo), z: cz + Math.sin(oa) * orad, color: cols[k % cols.length], phase: rnd(), rate: 1 + Math.floor(rnd() * 3), glintAt: rnd() });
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
          r = r * (1 - w) + (ball.color[0] * glow + glint) * w;
          g = g * (1 - w) + (ball.color[1] * glow + glint) * w;
          b = b * (1 - w) + (ball.color[2] * glow + glint) * w;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Candlelit Tree ----------
  preset({"id":"preset-candlelit-tree","name":"Candlelit Tree","about":"An old-fashioned tree lit by real candles: dozens of little flames flicker warmly among dark branches, each with its own pool of light, and now and then a draught passes round and makes them gutter. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"candles","title":"Candles","type":"slider","defaultValue":44,"minValue":15,"maxValue":80},{"paramName":"breeze","title":"Draught","type":"slider","defaultValue":4,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Flame and branches","type":"color-well","defaultValue":0,"options":[["0xFFB43C","0x0A3A12"],["0xFFE2B0","0x101840"],["0xFF7A30","0x3A0A0A"],["0xFFD890","0x000000"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6202;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Candlelit Tree";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Carol of the Bells ----------
  preset({"id":"preset-carol-of-the-bells","name":"Carol of the Bells","about":"The tree rings like a peal of bells. Three golden rings are struck in the carol's four-note pattern (ding, dong-ding, dong) and shimmer as they die away, a silver line steps down bar by bar, a deep bell swells at the foot, and the star chimes on every note. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":14,"minValue":8,"maxValue":40},{"paramName":"tempo","title":"Tempo","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"ripple","title":"Ripples","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Bells and descant","type":"color-well","defaultValue":0,"options":[["0xFFC83C","0xD8E8FF"],["0xFFF0D0","0xFF2030"],["0xFFC83C","0x30D070"],["0xE8F0FF","0xFFC83C"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6606;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Carol of the Bells";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Christmas Jumper ----------
  preset({"id":"preset-christmas-jumper","name":"Christmas Jumper","about":"The tree wears a knitted Christmas jumper: bands of zigzags, fir trees, snowflakes, hearts and diamonds in chunky stitches, each band sliding slowly round the opposite way to the next. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"stitch","title":"Stitch size","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"scroll","title":"Sliding","type":"slider","defaultValue":2,"minValue":0,"maxValue":5},{"paramName":"colors","title":"Wool and pattern","type":"color-well","defaultValue":0,"options":[["0xC8101E","0xFFF6EC"],["0x0E5A2A","0xFFF6EC"],["0x14246E","0xFFF6EC"],["0xFFF6EC","0xC8101E"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6505;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Christmas Jumper";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Color Tide ----------
  preset({"id":"preset-color-tide","name":"Color Tide","about":"The whole tree is repainted again and again, each time from a new direction: a glowing edge sweeps straight through the branches, bursts out from a point, pours down from the star or winds round like a ribbon, leaving a new color behind it. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":10,"maxValue":60},{"paramName":"sweeps","title":"Colors in the loop","type":"slider","defaultValue":6,"minValue":3,"maxValue":9},{"paramName":"glow","title":"Edge glow","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"palette","title":"Palette (1 jewel, 2 Christmas, 3 ice, 4 sunset)","type":"slider","defaultValue":1,"minValue":1,"maxValue":4}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4909;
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
  animation.title = "Color Tide";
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
    var front = sp * 1.55 - 0.12;                             // the repaint finishes early, so each color is held for a moment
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Color Wash ----------
  preset({"id":"preset-color-wash","name":"Color Wash","about":"Color after color washes up the tree from the bottom, each new one arriving behind a wavy, glittering edge and covering the last. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":8,"maxValue":40},{"paramName":"wave","title":"Wavy edge","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"glitter","title":"Glitter on the edge","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Colors, in order","type":"color-well","defaultValue":0,"options":[["0xE80018","0xFFB820","0x00A838","0xF4F8FF"],["0x2050FF","0x30D8D0","0xF4F8FF","0x9040FF"],["0xFF3090","0xFFB820","0xFF5A10","0xFFE8C0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 9090;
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

  var cols = p.colors.map(hex), K = cols.length, SPREAD = 0.8;
  var gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) { gPhase[i] = rnd(); gRate[i] = 6 + Math.floor(rnd() * 10); }
  var wavy = p.wave * 0.012, glitter = p.glitter / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Color Wash";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      // how far this LED is "up the tree" for the purposes of the wash; the star is the very top
      var q = i >= starStart ? 1.06 : H[i] + wavy * Math.sin(TAU * (TH[i] * 2 + t * 2)) + wavy * 0.6 * Math.sin(TAU * (TH[i] * 5 - t * 3));
      var v = t * K - q * SPREAD + K;                              // goes up by one each time a new color arrives here
      var idx = Math.floor(v) % K, since = v - Math.floor(v);     // which color, and how long since it arrived
      var now = cols[idx], before = cols[(idx + K - 1) % K];
      var m = smooth(0, 0.07, since);
      var edge = Math.exp(-(since * since) / 0.004);              // the bright leading edge
      var spark = edge * glitter * (0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3));
      var shade = i >= starStart ? 1 : 0.8 + 0.2 * Math.sin(TAU * (H[i] * 2 - t * 2));
      put(frame, i, (before[0] + (now[0] - before[0]) * m) * shade + spark, (before[1] + (now[1] - before[1]) * m) * shade + spark, (before[2] + (now[2] - before[2]) * m) * shade + spark);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Comet Chase ----------
  preset({"id":"preset-comet-chase","name":"Comet Chase","about":"Comets race up the tree on a spiral track, each with a hot white head and a long tail of glittering dust. Every time one reaches the top the star flares. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":6,"maxValue":30},{"paramName":"comets","title":"Comets","type":"slider","defaultValue":3,"minValue":1,"maxValue":6},{"paramName":"turns","title":"Turns round the tree","type":"slider","defaultValue":3,"minValue":1,"maxValue":5},{"paramName":"tail","title":"Tail length","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Head and tail","type":"color-well","defaultValue":0,"options":[["0xFFF6D8","0xFF7A00"],["0xEAF6FF","0x1E6BFF"],["0xFFE6F6","0xFF2A8A"],["0xF0FFE0","0x20D060"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4101;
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
  animation.title = "Comet Chase";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Confetti ----------
  preset({"id":"preset-confetti","name":"Confetti","about":"A party on a dark tree: scraps of bright color tumble down through it, flickering as they turn, with little pops of gold going off among them. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":14,"minValue":8,"maxValue":30},{"paramName":"amount","title":"How much confetti","type":"slider","defaultValue":7,"minValue":1,"maxValue":9},{"paramName":"pops","title":"Gold pops","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Confetti colors","type":"color-well","defaultValue":0,"options":[["0xFF2040","0x20D0FF","0xFFD020","0x40FF60","0xFF40E0"],["0xFF1420","0x10C838","0xFFC030","0xF4F8FF","0xFF1420"],["0xFFD070","0xF4F8FF","0xC0C8D8","0xFFD070","0xF4F8FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3112;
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

  var cols = p.colors.map(hex);
  var bits = [], count = p.amount * 18;
  for (k = 0; k < count; k++) {
    bits.push({ angle: rnd(), phase: rnd(), falls: 2 + Math.floor(rnd() * 3), sway: 0.02 + rnd() * 0.05, swayRate: 2 + Math.floor(rnd() * 4), depth: 0.65 + rnd() * 0.4, color: cols[Math.floor(rnd() * cols.length)], turn: 6 + Math.floor(rnd() * 10) });
  }
  var BIT = 0.085, bx = new Array(count), by = new Array(count), bz = new Array(count), bb = new Array(count);
  var popOn = new Array(n), popPhase = new Array(n), popRate = new Array(n);
  for (i = 0; i < n; i++) { popOn[i] = rnd() < p.pops * 0.012; popPhase[i] = rnd(); popRate[i] = 2 + Math.floor(rnd() * 5); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Confetti";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var c = bits[k], fh = 1.08 - frac(t * c.falls + c.phase) * 1.16;
      var fa = (c.angle + c.sway * Math.sin(TAU * (t * c.swayRate + c.phase))) * TAU, fr = widthAt(Math.max(0, Math.min(1, fh))) * c.depth;
      bx[k] = cx + Math.cos(fa) * fr; bz[k] = cz + Math.sin(fa) * fr; by[k] = yLo + fh * (yHi - yLo);
      bb[k] = 0.6 + 0.4 * Math.abs(Math.sin(TAU * (t * c.turn + c.phase)));        // catching the light as it turns
    }
    for (i = 0; i < n; i++) {
      var r = 0.02, g = 0.012, b = 0.05;
      if (i >= starStart) {
        var sg = 0.6 + 0.4 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * 6 - starD[i] * 2)), 2);
        r = 1.0 * sg; g = 0.8 * sg; b = 0.3 * sg;
      } else {
        var best = 0, bestK = -1;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - by[k];
          if (dy > BIT * 2 || dy < -BIT * 2) { continue; }
          var dx = X[i] - bx[k], dz = Z[i] - bz[k], d2 = (dx * dx + dy * dy + dz * dz) / (BIT * BIT);
          if (d2 < 5) { var w = Math.exp(-d2 * d2) * bb[k]; if (w > best) { best = w; bestK = k; } }
        }
        if (bestK >= 0) { var col = bits[bestK].color; r += col[0] * best; g += col[1] * best; b += col[2] * best; }
        if (popOn[i]) { var pop = Math.pow(Math.max(0, Math.sin(TAU * (t * popRate[i] + popPhase[i]))), 20); r += pop; g += pop * 0.82; b += pop * 0.35; }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Crystal Snowflakes ----------
  preset({"id":"preset-crystal-snowflakes","name":"Crystal Snowflakes","about":"Giant six-armed snowflakes grow across the tree like frost on a window: first the arms, then the side branches, each one turning slowly before it melts into glitter. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":18,"minValue":10,"maxValue":60},{"paramName":"flakes","title":"Snowflakes","type":"slider","defaultValue":7,"minValue":3,"maxValue":16},{"paramName":"size","title":"Size","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Snowflakes and sky","type":"color-well","defaultValue":0,"options":[["0xF4FAFF","0x06164A"],["0xD8F0FF","0x2A0A4A"],["0xFFFFFF","0x5A0A14"],["0xFFF0C8","0x0A3A1A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 7010;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Crystal Snowflakes";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Double Helix ----------
  preset({"id":"preset-double-helix","name":"Double Helix","about":"Two glowing ribbons wind up the tree like a strand of DNA, turning together, with rungs of light climbing between them and pulses of energy racing along each ribbon. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":14,"minValue":6,"maxValue":40},{"paramName":"turns","title":"Twists","type":"slider","defaultValue":2,"minValue":1,"maxValue":4},{"paramName":"rungs","title":"Rungs","type":"slider","defaultValue":10,"minValue":0,"maxValue":20},{"paramName":"colors","title":"The two ribbons","type":"color-well","defaultValue":0,"options":[["0x00C8FF","0xFF2DA0"],["0xFFC400","0xFF2000"],["0x30FF70","0xF4F4FF"],["0x9A5BFF","0x00FFD0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4505;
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
  animation.title = "Double Helix";
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var turns = Math.round(p.turns), rungs = Math.round(p.rungs);
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b, e;
      if (i >= starStart) {
        e = 0.5 + 0.5 * Math.sin(TAU * (starD[i] * 0.9 - t * 4));               // the two colors chasing out through the star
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Fairy Lights ----------
  preset({"id":"preset-fairy-lights","name":"Fairy Lights","about":"The simple classic: every bulb has its own color and fades gently in and out at its own pace, so the whole tree twinkles without any pattern to it. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"twinkle","title":"Twinkle depth","type":"slider","defaultValue":7,"minValue":0,"maxValue":9},{"paramName":"pace","title":"Pace","type":"slider","defaultValue":3,"minValue":1,"maxValue":6},{"paramName":"colors","title":"Bulb colors","type":"color-well","defaultValue":0,"options":[["0xFF1A10","0x10D030","0x2050FF","0xFFA000","0xFF20B0"],["0xFFB060","0xFFD9A0","0xFF9030","0xFFE8C8","0xFFB060"],["0xE8F4FF","0x60B0FF","0xFFFFFF","0x2060FF","0xA0E0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 8080;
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

  var cols = p.colors.map(hex);
  var which = new Array(n), rate = new Array(n), phase = new Array(n);
  for (i = 0; i < n; i++) { which[i] = Math.floor(rnd() * cols.length); rate[i] = 1 + Math.floor(rnd() * p.pace * 1.5); phase[i] = rnd(); }
  var depth = p.twinkle / 9 * 0.9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Fairy Lights";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var c = cols[which[i]];
      var wave = 0.5 + 0.5 * Math.sin(TAU * (t * rate[i] + phase[i]));
      var level = 1 - depth + depth * wave * wave;
      if (i >= starStart) { level = 0.75 + 0.25 * Math.sin(TAU * (t * 2 - starD[i])); c = [1, 0.8, 0.35]; }
      put(frame, i, c[0] * level, c[1] * level, c[2] * level);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Fire and Ice ----------
  preset({"id":"preset-fire-and-ice","name":"Fire and Ice","about":"Half the tree burns with rising flames, the other half is frozen and glittering, and the two swirl slowly round each other with white-hot steam where they meet. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"speed","title":"Turns per loop","type":"slider","defaultValue":1,"minValue":1,"maxValue":3},{"paramName":"flames","title":"Flame height","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"swirl","title":"Swirl","type":"slider","defaultValue":3,"minValue":0,"maxValue":8},{"paramName":"colors","title":"Fire and ice","type":"color-well","defaultValue":0,"options":[["0xFF5A00","0x00B4FF"],["0xFF2040","0x40FFD0"],["0xFFB000","0x8A60FF"],["0xFF3CA0","0xD0F0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Fireworks ----------
  preset({"id":"preset-fireworks","name":"Fireworks","about":"A dark tree lit by bursts: each one flashes at a point on the tree and blooms outward through it as a crackling shell of color that sags and fades. The star flashes with every burst. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"bursts","title":"Bursts","type":"slider","defaultValue":12,"minValue":3,"maxValue":16},{"paramName":"size","title":"Burst size","type":"slider","defaultValue":5,"minValue":2,"maxValue":9},{"paramName":"colors","title":"Burst colors","type":"color-well","defaultValue":0,"options":[["0xFF2020","0x30FF50","0xFFC020","0x40A0FF","0xFF40D0"],["0xFFD060","0xFFFFFF","0xFF7A20","0xFFD060","0xFFFFFF"],["0xFF1830","0xFFFFFF","0x20C040","0xFF1830","0xFFFFFF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    bursts.push({ at: (k + rnd() * 0.6) / BURSTS, x: cx + Math.cos(ba) * br, y: yLo + bh * (yHi - yLo), z: cz + Math.sin(ba) * br, color: cols[k % cols.length] });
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
          if (glow > 0.004) { var c = bursts[k].color; r += c[0] * glow; g += c[1] * glow; b += c[2] * glow; }
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Frost Creep ----------
  preset({"id":"preset-frost-creep","name":"Frost Creep","about":"Frost grows up a dark evergreen from the ground, branching unevenly as real frost does, its leading edge glittering; it takes the whole tree, holds, then melts back down the way it came. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"ragged","title":"How uneven the frost is","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"glitter","title":"Glitter","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Frost, its edge, the tree","type":"color-well","defaultValue":0,"options":[["0xA8D8FF","0xFFFFFF","0x04300E"],["0xE0D0FF","0xFFFFFF","0x18083A"],["0xFFD8A0","0xFFFFFF","0x3A0606"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3201;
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

  var frost = hex(p.colors[0]), edgeCol = hex(p.colors[1]), tree = hex(p.colors[2]);
  // "when" each LED frosts over: mostly by height, made uneven by a pattern that varies smoothly through space
  var waves = [];
  for (k = 0; k < 5; k++) { waves.push([(rnd() - 0.5) * 9, (rnd() - 0.5) * 14, (rnd() - 0.5) * 9, rnd() * TAU]); }
  var rag = p.ragged * 0.035, when = new Array(n), gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) {
    var v = 0;
    for (k = 0; k < 5; k++) { v += Math.sin(X[i] * waves[k][0] + Y[i] * waves[k][1] + Z[i] * waves[k][2] + waves[k][3]); }
    when[i] = (i >= starStart ? 1.02 : H[i]) * (1 - rag) + (0.5 + v / 10) * rag + rnd() * rag * 0.25;
    gPhase[i] = rnd(); gRate[i] = 4 + Math.floor(rnd() * 8);
  }
  var glitter = p.glitter / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Frost Creep";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // how far the frost has reached: creeps up, holds at the top, then melts back
    var level = -0.08 + 1.2 * (t < 0.5 ? smooth(0, 0.5, t) : t < 0.68 ? 1 : 1 - smooth(0.68, 1, t));
    for (i = 0; i < n; i++) {
      var behind = level - when[i];                                  // positive once the frost has passed this LED
      var covered = smooth(-0.02, 0.03, behind);
      var edge = Math.exp(-(behind * behind) / 0.0025);
      var tw = Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3);
      var base = i >= starStart ? 0.5 : 0.75 + 0.25 * Math.sin(TAU * (t + H[i]));
      var icy = 0.55 + 0.45 * tw * glitter;
      var r = tree[0] * base * (1 - covered) + frost[0] * icy * covered + edgeCol[0] * edge * (0.5 + 0.5 * tw);
      var g = tree[1] * base * (1 - covered) + frost[1] * icy * covered + edgeCol[1] * edge * (0.5 + 0.5 * tw);
      var b = tree[2] * base * (1 - covered) + frost[2] * icy * covered + edgeCol[2] * edge * (0.5 + 0.5 * tw);
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Frozen Aurora ----------
  preset({"id":"preset-frozen-aurora","name":"Frozen Aurora","about":"A winter night: curtains of northern lights ripple round the tree and drift upward through icy colors, with glints of frost and a cold white star. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"flow","title":"Flow","type":"slider","defaultValue":2,"minValue":1,"maxValue":4},{"paramName":"frost","title":"Frost glints","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Aurora colors","type":"color-well","defaultValue":0,"options":[["0x00FFB0","0x1E6BFF","0x9A3CFF"],["0x3CFF5A","0x00D8C8","0xFF4FB0"],["0xBFE9FF","0x4B8DFF","0x0A2A8A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 9007;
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

  var pal = [hex(p.colors[0]), hex(p.colors[1]), hex(p.colors[2])];
  function palette(v, out) {                      // a smooth ring through the three colors
    var x = frac(v) * 3, a = Math.floor(x) % 3, bIdx = (a + 1) % 3, m = x - Math.floor(x);
    m = m * m * (3 - 2 * m);
    out[0] = pal[a][0] + (pal[bIdx][0] - pal[a][0]) * m; out[1] = pal[a][1] + (pal[bIdx][1] - pal[a][1]) * m; out[2] = pal[a][2] + (pal[bIdx][2] - pal[a][2]) * m;
  }
  var glOn = new Array(n), glPhase = new Array(n), glRate = new Array(n);
  for (i = 0; i < n; i++) { glOn[i] = rnd() < p.frost * 0.014; glPhase[i] = rnd(); glRate[i] = 2 + Math.floor(rnd() * 4); }

  var col = [0, 0, 0];
  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Frozen Aurora";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        // the star: cold white, shimmering from the middle out
        var sh = 0.62 + 0.3 * Math.sin(TAU * (t * 3 - starD[i] * 0.9));
        r = 0.72 * sh; g = 0.88 * sh; b = 1.0 * sh;
      } else {
        var h = H[i], th = TH[i];
        // curtains: vertical folds that sway sideways as they hang
        var sway = 0.3 * Math.sin(TAU * (h * 1.3 + t * p.flow)) + 0.12 * Math.sin(TAU * (h * 3.1 - t * 3));
        var curtain = Math.pow(0.5 + 0.5 * Math.sin(TAU * (th * 4 + sway + t)), 2);
        // slow bands of brightness climbing the tree
        var rise = 0.5 + 0.5 * Math.sin(TAU * (h * 1.2 - t * p.flow + 0.5 * th));
        var glow = (0.16 + 0.84 * curtain) * (0.38 + 0.62 * rise) * 1.3;
        palette(h * 0.7 + 0.22 * Math.sin(TAU * (th + t)) + t, col);
        r = col[0] * glow; g = col[1] * glow; b = col[2] * glow + 0.05;   // a trace of deep blue everywhere
        if (glOn[i]) {
          var gl = Math.pow(Math.max(0, Math.sin(TAU * (t * glRate[i] + glPhase[i]))), 18);
          r += gl * 0.85; g += gl * 0.95; b += gl;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Gift Wrap ----------
  preset({"id":"preset-gift-wrap","name":"Gift Wrap","about":"The tree as a wrapped present: one rich color all over, shimmering ribbons running from top to bottom and one tied round the middle, turning slowly, with the star as the bow. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":30},{"paramName":"ribbons","title":"Ribbons","type":"slider","defaultValue":4,"minValue":2,"maxValue":8},{"paramName":"shimmer","title":"Shimmer","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Paper, ribbon","type":"color-well","defaultValue":0,"options":[["0xD80018","0xFFC238"],["0x008A2E","0xFF2030"],["0x1040D0","0xE8F2FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 2412;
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

  var paper = hex(p.colors[0]), ribbon = hex(p.colors[1]), RIBBONS = p.ribbons;
  var spOn = new Array(n), spPhase = new Array(n), spRate = new Array(n);
  for (i = 0; i < n; i++) { spOn[i] = rnd() < 0.5; spPhase[i] = rnd(); spRate[i] = 3 + Math.floor(rnd() * 6); }
  var W = Math.min(0.04, 0.2 / RIBBONS), amount = p.shimmer / 9;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Gift Wrap";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var bow = 0.75 + 0.25 * Math.sin(TAU * (t * 4 - starD[i]));
        r = ribbon[0] * bow; g = ribbon[1] * bow; b = ribbon[2] * bow;
      } else {
        var h = H[i];
        // the paper: one color with a soft sheen sliding across it
        var sheen = 0.62 + 0.2 * Math.sin(TAU * (TH[i] + h * 0.8 - t));
        r = paper[0] * sheen; g = paper[1] * sheen; b = paper[2] * sheen;
        // ribbons from top to bottom, turning slowly, and one round the middle
        var side = frac(RIBBONS * (TH[i] - t / RIBBONS) + 0.5) - 0.5;
        var along = Math.exp(-(side * side) / (W * W * RIBBONS * RIBBONS));
        var around = Math.exp(-Math.pow((h - 0.42) / 0.045, 2));
        var on = Math.max(along, around);
        if (on > 0.02) {
          var glint = spOn[i] ? Math.pow(Math.max(0, Math.sin(TAU * (t * spRate[i] + spPhase[i]))), 8) * amount : 0;
          var lit = 0.78 + 0.22 * Math.sin(TAU * (h * 3 - t * 3));
          r = r * (1 - on) + (ribbon[0] * lit + glint) * on;
          g = g * (1 - on) + (ribbon[1] * lit + glint) * on;
          b = b * (1 - on) + (ribbon[2] * lit + glint) * on;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Gingerbread ----------
  preset({"id":"preset-gingerbread","name":"Gingerbread","about":"The tree as a gingerbread house: warm baked brown all over, white icing poured over the top that drips slowly down in runs, a piped icing zigzag lower down, and bright gumdrops stuck on. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":18,"minValue":10,"maxValue":36},{"paramName":"drips","title":"Icing drips","type":"slider","defaultValue":8,"minValue":4,"maxValue":14},{"paramName":"gumdrops","title":"Gumdrops","type":"slider","defaultValue":16,"minValue":0,"maxValue":30},{"paramName":"colors","title":"Gumdrop colors","type":"color-well","defaultValue":0,"options":[["0xFF1830","0x20D040","0xFFD020","0x3070FF","0xFF40C0"],["0xFF1830","0x20D040","0xFF1830","0x20D040","0xF4F8FF"],["0xFF80B0","0x80E0FF","0xFFE080","0xA0FF90","0xD0A0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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

  var cols = p.colors.map(hex), DRIPS = p.drips, DROPS = p.gumdrops, BALL = 0.085;
  var drips = [];
  for (k = 0; k < DRIPS; k++) { drips.push({ angle: (k + rnd() * 0.6) / DRIPS, rate: 1 + Math.floor(rnd() * 2), phase: rnd(), reach: 0.06 + rnd() * 0.1 }); }
  var drops = [];
  for (k = 0; k < DROPS; k++) {
    var dh = 0.05 + 0.5 * (k + 0.5) / DROPS + (rnd() - 0.5) * 0.03, da = (k * 0.61803 + rnd() * 0.08) * TAU, dr = widthAt(dh) * 0.95;
    drops.push({ x: cx + Math.cos(da) * dr, y: yLo + dh * (yHi - yLo), z: cz + Math.sin(da) * dr, color: cols[k % cols.length], phase: rnd() });
  }
  var dropOf = new Array(n), dropAmt = new Array(n);
  for (i = 0; i < n; i++) {
    dropOf[i] = -1; dropAmt[i] = 0;
    for (k = 0; k < DROPS; k++) {
      var e2 = (Math.pow(X[i] - drops[k].x, 2) + Math.pow(Y[i] - drops[k].y, 2) + Math.pow(Z[i] - drops[k].z, 2)) / (BALL * BALL), a = Math.exp(-e2 * e2);
      if (a > dropAmt[i]) { dropAmt[i] = a; dropOf[i] = k; }
    }
    if (dropAmt[i] < 0.05) { dropOf[i] = -1; }
  }
  var sugar = new Array(n), sRate = new Array(n);
  for (i = 0; i < n; i++) { sugar[i] = rnd(); sRate[i] = 3 + Math.floor(rnd() * 6); }
  var edgeAt = new Array(DRIPS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Gingerbread";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < DRIPS; k++) { edgeAt[k] = drips[k].reach * (0.6 + 0.4 * Math.sin(TAU * (t * drips[k].rate + drips[k].phase))); }   // each run lengthens and draws back
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.7 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * sRate[i] + sugar[i])), 3);
        r = sg; g = sg; b = sg * 0.95;
      } else {
        var h = H[i], th = TH[i];
        var bake = 0.5 + 0.1 * Math.sin(TAU * (h * 2 + th - t));
        r = 0.62 * bake; g = 0.24 * bake; b = 0.035 * bake;                 // gingerbread
        // where the icing ends at this point round the tree: a scalloped edge, lower wherever a drip runs
        var edge = 0.7 - 0.035 * (0.5 + 0.5 * Math.cos(TAU * th * DRIPS));
        for (k = 0; k < DRIPS; k++) { var side = frac(th - drips[k].angle + 0.5) - 0.5; edge -= edgeAt[k] * Math.exp(-(side * side) / 0.0006); }
        var icing = smooth(edge - 0.012, edge + 0.012, h);
        var piped = Math.exp(-Math.pow((h - (0.3 + 0.03 * Math.sin(TAU * th * 9))) / 0.013, 2));    // a zigzag line of piped icing
        icing = Math.max(icing, piped);
        if (icing > 0) {
          var glint = 0.82 + 0.18 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * sRate[i] + sugar[i])), 4);
          r = r * (1 - icing) + glint * icing; g = g * (1 - icing) + glint * icing; b = b * (1 - icing) + glint * 0.94 * icing;
        }
        if (dropOf[i] >= 0) {
          var drop = drops[dropOf[i]], w = dropAmt[i], shine = 0.8 + 0.2 * Math.sin(TAU * (t * 2 + drop.phase));
          r = r * (1 - w) + drop.color[0] * shine * w; g = g * (1 - w) + drop.color[1] * shine * w; b = b * (1 - w) + drop.color[2] * shine * w;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Golden Fountain ----------
  preset({"id":"preset-golden-fountain","name":"Golden Fountain","about":"The star becomes a firework fountain: a constant shower of sparks pours out of it and tumbles down the outside of the tree, white-hot at the top, cooling through gold to red as they fall and fade. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":30},{"paramName":"sparks","title":"Sparks","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"reach","title":"How far they fall","type":"slider","defaultValue":7,"minValue":2,"maxValue":9},{"paramName":"colors","title":"Hot, falling, dying","type":"color-well","defaultValue":0,"options":[["0xFFFFFF","0xFFB020","0xFF2800"],["0xFFFFFF","0x40C0FF","0x2030FF"],["0xFFFFFF","0x40FF80","0x00A030"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 5112;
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

  var hot = hex(p.colors[0]), mid = hex(p.colors[1]), cold = hex(p.colors[2]);
  var sparks = [], count = p.sparks * 26, fall = 0.35 + p.reach * 0.085;
  for (k = 0; k < count; k++) {
    sparks.push({ angle: rnd(), drift: (rnd() - 0.5) * 0.35, lives: 2 + Math.floor(rnd() * 3), phase: rnd(), depth: 0.8 + rnd() * 0.3, fl: 7 + Math.floor(rnd() * 9) });
  }
  var SPARK = 0.085, px = new Array(count), py = new Array(count), pz = new Array(count), pb = new Array(count), pa = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Golden Fountain";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var sp = sparks[k], age = frac(t * sp.lives + sp.phase);              // 0 as it leaves the star
      var sh = 1.02 - fall * (0.25 * age + 0.75 * age * age) / 1;           // slow at first, then falling faster
      var sa = (sp.angle + sp.drift * age) * TAU, sr = widthAt(Math.max(0, Math.min(1, sh))) * sp.depth * (0.6 + 0.4 * Math.min(1, age * 3));
      px[k] = cx + Math.cos(sa) * sr; pz[k] = cz + Math.sin(sa) * sr; py[k] = yLo + sh * (yHi - yLo);
      pa[k] = age;
      pb[k] = Math.pow(1 - age, 0.9) * smooth(0, 0.04, age) * (0.7 + 0.3 * Math.sin(TAU * (t * sp.fl + sp.phase)));
    }
    for (i = 0; i < n; i++) {
      var r = 0.03, g = 0.012, b = 0.004;
      if (i >= starStart) {
        var burn = 0.8 + 0.2 * Math.sin(TAU * (t * 9 + starD[i] * 2)) * Math.sin(TAU * (t * 4 - starD[i]));
        r = hot[0] * burn; g = hot[1] * burn; b = hot[2] * burn * 0.9;
      } else {
        var best = 0, age2 = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - py[k];
          if (dy > SPARK * 2 || dy < -SPARK * 2) { continue; }
          var dx = X[i] - px[k], dz = Z[i] - pz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SPARK * SPARK);
          if (d2 < 6) { var w = Math.exp(-d2) * pb[k]; if (w > best) { best = w; age2 = pa[k]; } }
        }
        if (best > 0) {
          // color by how long the spark has been falling
          var m1 = smooth(0, 0.3, age2), m2 = smooth(0.4, 0.95, age2);
          var cr = hot[0] + (mid[0] - hot[0]) * m1, cg = hot[1] + (mid[1] - hot[1]) * m1, cb = hot[2] + (mid[2] - hot[2]) * m1;
          cr += (cold[0] - cr) * m2; cg += (cold[1] - cg) * m2; cb += (cold[2] - cb) * m2;
          r += cr * best * 1.9; g += cg * best * 1.9; b += cb * best * 1.9;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Golden Hearth ----------
  preset({"id":"preset-golden-hearth","name":"Golden Hearth","about":"The calm one: every light is a warm candle with its own gentle flicker, slow waves of firelight breathe up the tree, and a few embers drift upward. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":15,"minValue":8,"maxValue":30},{"paramName":"flicker","title":"Candle flicker","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"embers","title":"Embers","type":"slider","defaultValue":4,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Candle colors","type":"color-well","defaultValue":0,"options":[["0xFFB24A","0xFF6A10"],["0xFFD9A0","0xFFA030"],["0xFFB24A","0xFF3A2A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4242;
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

  var warm = hex(p.colors[0]), deep = hex(p.colors[1]);
  // each LED is its own candle: a tint between the two colors and two flicker rhythms
  var tint = new Array(n), r1 = new Array(n), r2 = new Array(n), p1 = new Array(n), p2 = new Array(n);
  for (i = 0; i < n; i++) { tint[i] = rnd(); r1[i] = 3 + Math.floor(rnd() * 6); r2[i] = 9 + Math.floor(rnd() * 9); p1[i] = rnd(); p2[i] = rnd(); }
  var depth = p.flicker * 0.035;

  var embers = [], emberCount = p.embers * 4;
  for (k = 0; k < emberCount; k++) { embers.push({ angle: rnd(), phase: rnd(), rises: 1 + Math.floor(rnd() * 2), sway: 0.02 + rnd() * 0.05, depth: 0.8 + rnd() * 0.25 }); }
  var EMBER = 0.085, ex = new Array(emberCount), ey = new Array(emberCount), ez = new Array(emberCount), eb = new Array(emberCount);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Golden Hearth";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < emberCount; k++) {
      var em = embers[k], climb = frac(t * em.rises + em.phase);
      var eh = -0.06 + climb * 1.12;                                  // rising from below the tree to above it
      var ea = (em.angle + em.sway * Math.sin(TAU * (t * 3 + em.phase)) + climb * 0.25) * TAU;
      var er = widthAt(Math.max(0, Math.min(1, eh))) * em.depth;
      ex[k] = cx + Math.cos(ea) * er; ez[k] = cz + Math.sin(ea) * er; ey[k] = yLo + eh * (yHi - yLo);
      eb[k] = Math.sin(Math.PI * climb);                              // fades in at the bottom and out at the top
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var breathe = 0.7 + 0.2 * Math.sin(TAU * (t * 2 - starD[i] * 0.5));
        r = 1.0 * breathe; g = 0.74 * breathe; b = 0.22 * breathe;
      } else {
        var h = H[i];
        var flick = 1 - depth * (2 + Math.sin(TAU * (t * r1[i] + p1[i])) + Math.sin(TAU * (t * r2[i] + p2[i])));
        var wave = 0.5 + 0.5 * Math.sin(TAU * (h * 1.1 - t * 2 + 0.15 * Math.sin(TAU * (TH[i] + t))));
        var level = (0.42 + 0.46 * wave) * flick;
        r = (warm[0] + (deep[0] - warm[0]) * tint[i]) * level;
        g = (warm[1] + (deep[1] - warm[1]) * tint[i]) * level;
        b = (warm[2] + (deep[2] - warm[2]) * tint[i]) * level;
        if (emberCount) {
          var spark = 0;
          for (k = 0; k < emberCount; k++) {
            var dy = Y[i] - ey[k];
            if (dy > EMBER * 2 || dy < -EMBER * 2) { continue; }
            var dx = X[i] - ex[k], dz = Z[i] - ez[k], d2 = (dx * dx + dy * dy + dz * dz) / (EMBER * EMBER);
            if (d2 < 6) { spark = Math.max(spark, Math.exp(-d2) * eb[k]); }
          }
          r += spark; g += spark * 0.78; b += spark * 0.3;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Grinch Heart ----------
  preset({"id":"preset-grinch-heart","name":"Grinch Heart","about":"A sly lime-green tree with a red heart deep inside it. The heart beats, lub-dub, and with every beat it grows, until it fills the tree, then settles back to start again. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":32},{"paramName":"beats","title":"Heartbeats per loop","type":"slider","defaultValue":12,"minValue":4,"maxValue":24},{"paramName":"grow","title":"How big it grows","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Tree, heart","type":"color-well","defaultValue":0,"options":[["0x66E010","0xFF1030"],["0x18B8A0","0xFF3090"],["0x3050E0","0xFFB020"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1966;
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

  var fur = hex(p.colors[0]), heart = hex(p.colors[1]), BEATS = p.beats;
  var hy = yLo + 0.42 * (yHi - yLo), small = 0.2, big = 0.3 + p.grow * 0.085;
  // distance of every LED from the middle of the heart (height stretched so the heart is not squashed flat)
  var from = new Array(n);
  for (i = 0; i < n; i++) { from[i] = Math.sqrt(Math.pow(X[i] - cx, 2) + Math.pow((Y[i] - hy) * 1.7, 2) + Math.pow(Z[i] - cz, 2)); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Grinch Heart";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // grows for most of the loop, then shrinks back quickly but smoothly
    var g = t < 0.82 ? smooth(0, 0.82, t) : 1 - smooth(0.82, 1, t);
    var beat = frac(t * BEATS);
    var thump = Math.exp(-Math.pow(beat / 0.07, 2)) + Math.exp(-Math.pow((beat - 1) / 0.07, 2)) + 0.7 * Math.exp(-Math.pow((beat - 0.28) / 0.07, 2));
    var radius = (small + (big - small) * g) * (1 + 0.14 * thump);
    for (i = 0; i < n; i++) {
      var r, gr, b;
      if (i >= starStart) {
        // the star warms from green to the heart's color as the heart grows
        var sg = 0.6 + 0.3 * thump;
        r = (fur[0] + (heart[0] - fur[0]) * g) * sg; gr = (fur[1] + (heart[1] - fur[1]) * g) * sg; b = (fur[2] + (heart[2] - fur[2]) * g) * sg;
      } else {
        var shade = 0.4 + 0.14 * Math.sin(TAU * (TH[i] * 3 + H[i] * 4 - t * 2)) + 0.08 * Math.sin(TAU * (TH[i] * 7 - H[i] * 3 + t * 3));
        r = fur[0] * shade; gr = fur[1] * shade; b = fur[2] * shade;
        var inside = 1 - smooth(radius * 0.72, radius, from[i]);
        if (inside > 0) {
          var hot = (0.55 + 0.45 * Math.min(1, thump)) * (0.75 + 0.25 * (1 - from[i] / radius));
          r = r * (1 - inside) + (heart[0] * hot + 0.25 * thump * (1 - from[i] / radius)) * inside;
          gr = gr * (1 - inside) + (heart[1] * hot + 0.12 * thump * (1 - from[i] / radius)) * inside;
          b = b * (1 - inside) + (heart[2] * hot + 0.12 * thump * (1 - from[i] / radius)) * inside;
        }
      }
      put(frame, i, r, gr, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Heavenly Light ----------
  preset({"id":"preset-heavenly-light","name":"Heavenly Light","about":"The star blazes and shafts of light pour down from it through the branches, turning slowly, while soft rings of glory drift down the tree and a halo hangs just beneath the star. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"rays","title":"Shafts of light","type":"slider","defaultValue":6,"minValue":3,"maxValue":10},{"paramName":"pulses","title":"Rings of glory","type":"slider","defaultValue":3,"minValue":0,"maxValue":6},{"paramName":"colors","title":"Light and night","type":"color-well","defaultValue":0,"options":[["0xFFF0C8","0x0A1040"],["0xFFFFFF","0x101830"],["0xFFD890","0x2A0A30"],["0xD8F0FF","0x04142A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6909;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Heavenly Light";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Holly Rise ----------
  preset({"id":"preset-holly-rise","name":"Holly Rise","about":"Wide bands of holly green and berry red climb the tree in gentle waves, each edged with a thread of gold, with the odd white berry glinting. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":30},{"paramName":"bands","title":"Bands","type":"slider","defaultValue":3,"minValue":1,"maxValue":6},{"paramName":"wave","title":"Waviness","type":"slider","defaultValue":4,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Band 1, band 2, edging","type":"color-well","defaultValue":0,"options":[["0xE00018","0x00A030","0xFFC040"],["0x1848FF","0xE8F4FF","0x80E8FF"],["0xFF2A8A","0x00B8A8","0xFFFFFF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 5150;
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

  var colA = hex(p.colors[0]), colB = hex(p.colors[1]), edge = hex(p.colors[2]);
  var bOn = new Array(n), bPhase = new Array(n), bRate = new Array(n);
  for (i = 0; i < n; i++) { bOn[i] = rnd() < 0.07; bPhase[i] = rnd(); bRate[i] = 2 + Math.floor(rnd() * 4); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Holly Rise";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.7 + 0.25 * Math.sin(TAU * (t * 2 - starD[i] * 0.6));
        r = edge[0] * sg; g = edge[1] * sg; b = edge[2] * sg;
      } else {
        // the bands bend as they go round the trunk, so they read as waves rather than flat rings
        var bend = p.wave * 0.012 * Math.sin(TAU * (TH[i] * 2 + t * 2));
        var v = 0.5 + 0.5 * Math.sin(TAU * (H[i] * p.bands - t * 2 + bend * p.bands));
        var e = smooth(0.4, 0.6, v);
        var line = Math.exp(-((v - 0.5) * (v - 0.5)) / 0.006);          // gold where one color meets the other
        r = (colA[0] + (colB[0] - colA[0]) * e) * (1 - line * 0.8) + edge[0] * line;
        g = (colA[1] + (colB[1] - colA[1]) * e) * (1 - line * 0.8) + edge[1] * line;
        b = (colA[2] + (colB[2] - colA[2]) * e) * (1 - line * 0.8) + edge[2] * line;
        if (bOn[i]) {
          var berry = Math.pow(Math.max(0, Math.sin(TAU * (t * bRate[i] + bPhase[i]))), 12);
          r += berry; g += berry; b += berry;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Icicles ----------
  preset({"id":"preset-icicles","name":"Icicles","about":"Strands of icicle lights hang down the tree. Bright drops run down each one and trail away into blue, each strand at its own pace, over a faint frosty glow. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":18,"minValue":8,"maxValue":36},{"paramName":"strands","title":"Strands","type":"slider","defaultValue":11,"minValue":6,"maxValue":24},{"paramName":"trail","title":"Trail length","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Drop, trail, background","type":"color-well","defaultValue":0,"options":[["0xFFFFFF","0x2E8CFF","0x030A24"],["0xFFF6E0","0xFFA020","0x1A0600"],["0xFFFFFF","0x30E0B0","0x021A14"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Jingle Bars ----------
  preset({"id":"preset-jingle-bars","name":"Jingle Bars","about":"A party piece: the tree becomes a ring of sound-level bars that jump to a steady beat, green at the bottom through yellow to red at the top, each with a bright cap, and the star flashing on the beat. It follows its own built-in rhythm rather than real sound. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":8,"minValue":4,"maxValue":16},{"paramName":"bars","title":"Bars","type":"slider","defaultValue":10,"minValue":4,"maxValue":16},{"paramName":"beats","title":"Beats per loop","type":"slider","defaultValue":16,"minValue":4,"maxValue":32},{"paramName":"colors","title":"Low, middle, high","type":"color-well","defaultValue":0,"options":[["0x10D030","0xFFD020","0xFF1810"],["0xFF1420","0xFFC030","0xF4F8FF"],["0x2060FF","0x30E0E0","0xF4F8FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1984;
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

  var low = hex(p.colors[0]), mid = hex(p.colors[1]), high = hex(p.colors[2]);
  var BARS = p.bars, BEATS = p.beats;
  var bars = [];
  for (k = 0; k < BARS; k++) { bars.push({ r1: 1 + Math.floor(rnd() * 4), p1: rnd(), r2: 3 + Math.floor(rnd() * 6), p2: rnd() }); }
  var levels = new Array(BARS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Jingle Bars";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var kick = Math.pow(1 - frac(t * BEATS), 2.5);                 // 1 on the beat, falling away after it
    for (k = 0; k < BARS; k++) {
      var bar = bars[k];
      var tune = (0.5 + 0.5 * Math.sin(TAU * (t * bar.r1 + bar.p1))) * (0.55 + 0.45 * Math.sin(TAU * (t * bar.r2 + bar.p2)));
      levels[k] = 0.2 + 0.78 * Math.pow(Math.max(0, tune), 0.55) * (0.6 + 0.4 * kick);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        r = 0.25 + kick * 0.85; g = 0.22 + kick * 0.8; b = 0.15 + kick * 0.7;
      } else {
        var across = frac(TH[i]) * BARS, which = Math.min(BARS - 1, Math.floor(across));
        var gap = Math.pow(Math.sin(Math.PI * (across - which)), 0.6);         // dark lines between the bars
        var h = H[i], top = levels[which];
        if (h <= top) {
          var c = h < 0.5 ? [low[0] + (mid[0] - low[0]) * smooth(0.3, 0.5, h), low[1] + (mid[1] - low[1]) * smooth(0.3, 0.5, h), low[2] + (mid[2] - low[2]) * smooth(0.3, 0.5, h)]
                          : [mid[0] + (high[0] - mid[0]) * smooth(0.55, 0.78, h), mid[1] + (high[1] - mid[1]) * smooth(0.55, 0.78, h), mid[2] + (high[2] - mid[2]) * smooth(0.55, 0.78, h)];
          var cap = Math.exp(-Math.pow((top - h) / 0.03, 2));                   // the bright cap on top of each bar
          r = (c[0] * 0.85 + cap) * gap; g = (c[1] * 0.85 + cap) * gap; b = (c[2] * 0.85 + cap) * gap;
        } else { r = 0.012; g = 0.015; b = 0.03; }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Kaleidoscope ----------
  preset({"id":"preset-kaleidoscope","name":"Kaleidoscope","about":"Mirrored jewel patterns bloom and fold round the tree like the view down a kaleidoscope, with fine bright lines where the colors meet. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":18,"minValue":8,"maxValue":40},{"paramName":"mirrors","title":"Mirrors","type":"slider","defaultValue":5,"minValue":3,"maxValue":10},{"paramName":"detail","title":"Detail","type":"slider","defaultValue":2,"minValue":1,"maxValue":7},{"paramName":"lines","title":"Bright lines","type":"slider","defaultValue":3,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Jewel colors","type":"color-well","defaultValue":0,"options":[["0xFF1E6E","0x18D6FF"],["0xFFB400","0x7A1BFF"],["0x16E06A","0xFF2A1A"],["0xFFFFFF","0x2040FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4808;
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
  animation.title = "Kaleidoscope";
  var A = hex(p.colors[0]), B = hex(p.colors[1]);
  var P = [A, B, [A[0] * 0.10 + B[0] * 0.06, A[1] * 0.06 + B[1] * 0.10, A[2] * 0.10 + B[2] * 0.10], [B[0] * 0.7 + A[2] * 0.3, B[1] * 0.5 + A[0] * 0.4, B[2] * 0.6 + A[1] * 0.4]];
  var sym = Math.round(p.mirrors), det = p.detail, out = [0, 0, 0];
  function pal(v) {                                          // a loop of color: first, second, deep shadow, a blend, and round again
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Lanterns ----------
  preset({"id":"preset-lanterns","name":"Lanterns","about":"A plum-dark tree with paper lanterns rising through it: big, soft, warm globes of light drift slowly upward, swaying and flickering a little, fading in below and out as they leave the top. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":60},{"paramName":"count","title":"Lanterns","type":"slider","defaultValue":7,"minValue":3,"maxValue":20},{"paramName":"size","title":"Lantern size","type":"slider","defaultValue":5,"minValue":2,"maxValue":9},{"paramName":"colors","title":"Lantern, its glow, night","type":"color-well","defaultValue":0,"options":[["0xFFE0A0","0xFF7A18","0x12041E"],["0xF0FAFF","0x40A0FF","0x040A26"],["0xFFE0E8","0xFF3070","0x1A0410"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1502;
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

  var core = hex(p.colors[0]), halo = hex(p.colors[1]), night = hex(p.colors[2]);
  var COUNT = p.count, SIZE = 0.1 + p.size * 0.016;
  var lanterns = [];
  for (k = 0; k < COUNT; k++) {
    lanterns.push({ angle: (k * 0.61803 + rnd() * 0.1) % 1, phase: (k + rnd() * 0.7) / COUNT, rises: 1, sway: 0.02 + rnd() * 0.035, swayRate: 1 + Math.floor(rnd() * 3), depth: 0.8 + rnd() * 0.2, f1: 5 + Math.floor(rnd() * 8), fp: rnd() });
  }
  var lx = new Array(COUNT), ly = new Array(COUNT), lz = new Array(COUNT), lb = new Array(COUNT);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Lanterns";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < COUNT; k++) {
      var L = lanterns[k], climb = frac(t * L.rises + L.phase);
      var lh = -0.12 + climb * 1.24;
      var la = (L.angle + L.sway * Math.sin(TAU * (t * L.swayRate + L.phase))) * TAU, lr = widthAt(Math.max(0, Math.min(1, lh))) * L.depth;
      lx[k] = cx + Math.cos(la) * lr; lz[k] = cz + Math.sin(la) * lr; ly[k] = yLo + lh * (yHi - yLo);
      lb[k] = Math.pow(Math.sin(Math.PI * climb), 0.6) * (0.88 + 0.12 * Math.sin(TAU * (t * L.f1 + L.fp)));   // fade in and out, with a candle's flicker
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.5 + 0.15 * Math.sin(TAU * (t * 2 - starD[i] * 0.5));
        r = core[0] * sg; g = core[1] * sg; b = core[2] * sg;
      } else {
        var base = 0.8 + 0.3 * Math.sin(TAU * (t + H[i] * 0.7));
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        var inner = 0, outer = 0;
        for (k = 0; k < COUNT; k++) {
          var dy = Y[i] - ly[k];
          if (dy > SIZE * 3 || dy < -SIZE * 3) { continue; }
          var dx = X[i] - lx[k], dz = Z[i] - lz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SIZE * SIZE);
          if (d2 < 9) { inner = Math.max(inner, Math.exp(-d2 * d2) * lb[k]); outer = Math.max(outer, Math.exp(-d2 * 0.7) * lb[k]); }
        }
        // a bright paper globe with a wider, dimmer glow round it
        r += core[0] * inner * 1.1 + halo[0] * outer * 0.3; g += core[1] * inner * 1.1 + halo[1] * outer * 0.3; b += core[2] * inner * 1.1 + halo[2] * outer * 0.3;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Lava Lamp ----------
  preset({"id":"preset-lava-lamp","name":"Lava Lamp","about":"Slow glowing blobs drift up and down inside the tree in real 3D, swelling, merging and splitting like a lava lamp. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":10,"maxValue":60},{"paramName":"blobs","title":"Blobs","type":"slider","defaultValue":9,"minValue":3,"maxValue":14},{"paramName":"size","title":"Blob size","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Blob core and glow","type":"color-well","defaultValue":0,"options":[["0xFFC400","0xFF2A00"],["0xFF7AD0","0x7A1BFF"],["0xB8FF5A","0x00A0FF"],["0xFFFFFF","0xFF2060"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4202;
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
  animation.title = "Lava Lamp";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Merry-Go-Round ----------
  preset({"id":"preset-merry-go-round","name":"Merry-Go-Round","about":"The tree is sliced into rings, and round each ring runs a pair of bright lights with glowing tails. Every ring turns the opposite way to the ones above and below it, each in its own color. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":6,"maxValue":24},{"paramName":"rings","title":"Rings","type":"slider","defaultValue":7,"minValue":3,"maxValue":12},{"paramName":"tail","title":"Tail length","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Ring colors","type":"color-well","defaultValue":0,"options":[["0xFF1420","0x10C838","0xFFB820","0xF0F6FF"],["0x2868FF","0x30E0E0","0xF0F6FF","0x9050FF"],["0xFFB820","0xFF6A10","0xFFE0A0","0xFF2A10"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 3600;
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

  var cols = p.colors.map(hex), RINGS = p.rings, RUNNERS = 2;
  var tail = 0.12 + p.tail * 0.085;
  var offsets = [];
  for (k = 0; k < RINGS; k++) { offsets.push(rnd()); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Merry-Go-Round";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var spin = 0.5 + 0.5 * Math.sin(TAU * (t * 4 - starD[i] * 1.5));
        r = 1.0 * (0.5 + 0.5 * spin); g = 0.8 * (0.5 + 0.5 * spin); b = 0.3 * (0.4 + 0.6 * spin);
      } else {
        var level = H[i] * RINGS, ring = Math.min(RINGS - 1, Math.floor(level));
        var band = yHi > yLo ? Math.pow(Math.sin(Math.PI * (level - ring)), 0.7) : 1;   // dark seams between the rings (none when the lights are all at one height)
        var dir = ring % 2 ? -1 : 1, col = cols[ring % cols.length];
        // 0 at a runner's head, rising to 1 just in front of it; so the tail is where this is small
        var back = dir > 0 ? 1 - frac(RUNNERS * (TH[i] + offsets[ring]) - t * 2) : frac(RUNNERS * (TH[i] + offsets[ring]) + t * 2);
        var trail = back < tail ? Math.pow(1 - back / tail, 2) : 0;
        var head = Math.exp(-(back * back) / 0.0012);
        var lit = (0.06 + trail * 0.94) * band;
        r = col[0] * lit + head * band; g = col[1] * lit + head * band; b = col[2] * lit + head * band;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Mirror Ball ----------
  preset({"id":"preset-mirror-ball","name":"Mirror Ball","about":"Party time: bright spots of light sweep round the tree as if thrown by a mirror ball, a second fainter layer drifts the other way, and the star glitters like the ball itself. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":6,"maxValue":40},{"paramName":"spots","title":"Spots round the tree","type":"slider","defaultValue":8,"minValue":4,"maxValue":14},{"paramName":"speed","title":"Turns per loop","type":"slider","defaultValue":1,"minValue":1,"maxValue":4},{"paramName":"colors","title":"Spots and room light","type":"color-well","defaultValue":0,"options":[["0xFFFFFF","0x3A20FF"],["0xFFF0C8","0xFF1E5A"],["0xE0FFFF","0x00A070"],["0xFFE6FF","0xFF7A00"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4404;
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
  animation.title = "Mirror Ball";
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
        var w = 0.11 + 0.07 * Math.sin(TAU * (H[i] * 1.5 + t)) + 0.04 * Math.sin(TAU * (TH[i] + t * 2));          // the colored room light
        r = wash[0] * w; g = wash[1] * w; b = wash[2] * w;
        layer(TH[i], H[i], cols, rows, t * turns, 0.36);
        a = cell[0] * (0.8 + 0.2 * Math.sin(TAU * (cell[1] + t * 3)));
        var tint = cell[1] > 0.72 ? 0.55 : 0;                                    // some spots pick up the room color
        r += (spot[0] + (wash[0] * 1.6 - spot[0]) * tint) * a; g += (spot[1] + (wash[1] * 1.6 - spot[1]) * tint) * a; b += (spot[2] + (wash[2] * 1.6 - spot[2]) * tint) * a;
        layer(TH[i], H[i] + 0.37, cols * 2, rows * 2, -t * turns, 0.24);
        a = cell[0] * 0.3;
        r += spot[0] * a; g += spot[1] * a; b += spot[2] * a;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- North Star ----------
  preset({"id":"preset-north-star","name":"North Star","about":"The star on top is the source of everything: it flares, and a pulse of light spreads out from it down through the whole tree in 3D, leaving a glittering afterglow that settles before the next. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":32},{"paramName":"pulses","title":"Pulses per loop","type":"slider","defaultValue":3,"minValue":1,"maxValue":8},{"paramName":"afterglow","title":"Afterglow","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Pulse, afterglow, night","type":"color-well","defaultValue":0,"options":[["0xFFFFFF","0xFFC040","0x040E38"],["0xF0FAFF","0x40B0FF","0x100630"],["0xFFF4E0","0xFF3828","0x04260E"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1000;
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

  var pulse = hex(p.colors[0]), after = hex(p.colors[1]), night = hex(p.colors[2]), PULSES = p.pulses;
  // how far each LED is from the star, as a fraction of the furthest one
  var far = new Array(n), maxFar = 0;
  var ox = starCount ? sx : cx, oy = starCount ? sy : yHi, oz = starCount ? sz : cz;
  for (i = 0; i < n; i++) { far[i] = Math.sqrt(Math.pow(X[i] - ox, 2) + Math.pow(Y[i] - oy, 2) + Math.pow(Z[i] - oz, 2)); if (i < starStart) { maxFar = Math.max(maxFar, far[i]); } }
  for (i = 0; i < n; i++) { far[i] /= (maxFar || 1); }
  var gPhase = new Array(n), gRate = new Array(n);
  for (i = 0; i < n; i++) { gPhase[i] = rnd(); gRate[i] = 5 + Math.floor(rnd() * 9); }
  var linger = 0.1 + p.afterglow * 0.045;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "North Star";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var beat = frac(t * PULSES);                                  // 0 as each pulse leaves the star
    var front = beat * 1.25;                                      // where the edge of the pulse is now
    var flare = Math.exp(-Math.pow(Math.min(beat, 1 - beat) / 0.06, 2));
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var glow = 0.55 + 0.1 * Math.sin(TAU * (t * 3 + starD[i]));
        r = pulse[0] * glow + flare; g = pulse[1] * glow * 0.92 + flare; b = pulse[2] * glow * 0.7 + flare;
      } else {
        var base = 0.8 + 0.4 * H[i];
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        var off = far[i] - front;
        var edge = Math.exp(-(off * off) / 0.006) * (1 - beat * 0.45);          // the pulse itself, weakening as it spreads
        r += pulse[0] * edge; g += pulse[1] * edge; b += pulse[2] * edge;
        if (off < 0) {
          // behind the pulse: glitter that dies away
          var fade = Math.exp(off / linger) * Math.pow(1 - beat, 1.2);    // gone completely by the time the next pulse leaves
          var tw = fade * (0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * gRate[i] + gPhase[i])), 3)) * 0.8;
          r += after[0] * tw; g += after[1] * tw; b += after[2] * tw;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Poinsettia ----------
  preset({"id":"preset-poinsettia","name":"Poinsettia","about":"Big poinsettia flowers open among dark green leaves, six pointed petals unfurling from a golden heart, then fold away again while others open elsewhere. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":60},{"paramName":"flowers","title":"Flowers","type":"slider","defaultValue":10,"minValue":4,"maxValue":18},{"paramName":"size","title":"Flower size","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Petals and heart","type":"color-well","defaultValue":0,"options":[["0xFF1024","0xFFD23C"],["0xFFF4F0","0xFFD23C"],["0xFF5AA0","0xFFE680"],["0xFF6A00","0xFFF0A0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6404;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Poinsettia";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Polar Express ----------
  preset({"id":"preset-polar-express","name":"Polar Express","about":"A little train of lights climbs a spiral track round the tree: a bright headlamp in front, colored carriages behind, over a faint glowing rail on a snowy night. When it reaches the top the star lights up. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":30},{"paramName":"cars","title":"Carriages","type":"slider","defaultValue":7,"minValue":2,"maxValue":10},{"paramName":"turns","title":"Turns of track","type":"slider","defaultValue":3,"minValue":1,"maxValue":5},{"paramName":"colors","title":"Carriage colors","type":"color-well","defaultValue":0,"options":[["0xFF1420","0x10C838","0xFFB820","0x2868FF"],["0xFF1420","0xFFFFFF","0xFF1420","0xFFFFFF"],["0xFFB820","0xFF6A10","0xFFB820","0xFF6A10"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Raindrops ----------
  preset({"id":"preset-raindrops","name":"Raindrops","about":"The tree becomes a still pond. Drops land at random and rings of light spread out from each one through the branches in true 3D, crossing and fading. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":15,"minValue":8,"maxValue":40},{"paramName":"drops","title":"Drops","type":"slider","defaultValue":10,"minValue":3,"maxValue":20},{"paramName":"reach","title":"How far the rings travel","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Rings and water","type":"color-well","defaultValue":0,"options":[["0x7AF0FF","0x0030A0"],["0xFFD890","0x7A1800"],["0xD0FF90","0x005A40"],["0xFFC0F0","0x40107A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4606;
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
  animation.title = "Raindrops";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Retro Bulbs ----------
  preset({"id":"preset-retro-bulbs","name":"Retro Bulbs","about":"Old-fashioned big colored bulbs. Neighbouring LEDs are grouped into \"bulbs\" of one color, and the set runs through four classic routines in turn: all on, color chase, a wave up the tree, and random twinkling, melting from one into the next. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"size","title":"Bulb size","type":"slider","defaultValue":4,"minValue":2,"maxValue":7},{"paramName":"gaps","title":"Dark gaps between bulbs","type":"slider","defaultValue":3,"minValue":0,"maxValue":6},{"paramName":"colors","title":"Bulb colors","type":"color-well","defaultValue":0,"options":[["0xFF1206","0x00D828","0x1038FF","0xFF8A00","0xFF18B4"],["0xFF1206","0x00D828","0xFFD000","0xFF1206","0x00D828"],["0xFF8FB0","0x8FE8FF","0xFFE48F","0xA8FF9A","0xC9A0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1957;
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

  var cols = p.colors.map(hex), COLORS = cols.length;
  // Cut space into small boxes; every LED in a box belongs to the same bulb.
  var cell = 0.05 + p.size * 0.028, bulbs = {}, bulbOf = new Array(n);
  for (i = 0; i < starStart; i++) {
    var key = Math.floor(X[i] / cell) + "," + Math.floor(Y[i] / (cell * 0.55)) + "," + Math.floor(Z[i] / cell);
    if (!bulbs[key]) { bulbs[key] = { color: Math.floor(rnd() * COLORS), lit: rnd() >= p.gaps * 0.07, phase: rnd(), rate: 3 + Math.floor(rnd() * 5) }; }
    bulbOf[i] = bulbs[key];
  }

  // The four routines take turns; each fades in and out around its own quarter of the loop.
  function share(t, centre) { return Math.max(0, Math.cos(TAU * (t - centre))); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Retro Bulbs";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    var wOn = share(t, 0.125), wChase = share(t, 0.375), wWave = share(t, 0.625), wTwinkle = share(t, 0.875);
    var wSum = wOn + wChase + wWave + wTwinkle;
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var beat = 0.72 + 0.22 * Math.sin(TAU * (t * 8 - starD[i]));
        r = 1.0 * beat; g = 0.78 * beat; b = 0.2 * beat;
      } else {
        var bulb = bulbOf[i];
        if (!bulb.lit) { r = 0; g = 0.05; b = 0.012; }               // unlit gaps: a hint of green so the tree shape stays
        else {
          var c = cols[bulb.color];
          var chase = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.cos(TAU * (bulb.color / COLORS - t * 12)), 3);
          var wave = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(TAU * (H[i] * 1.5 - t * 8)));
          var twinkle = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * bulb.rate + bulb.phase)), 2);
          var level = (wOn * 0.95 + wChase * chase + wWave * wave + wTwinkle * twinkle) / wSum;
          r = c[0] * level; g = c[1] * level; b = c[2] * level;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Santa Suit ----------
  preset({"id":"preset-santa-suit","name":"Santa Suit","about":"The tree dressed as Santa: a red coat with a sheen to it, sparkling white fur round the hem and the hat brim, a black belt with a gold buckle that comes round as the tree slowly turns, and the star as the hat's white bobble. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":32},{"paramName":"turns","title":"Turns per loop","type":"slider","defaultValue":1,"minValue":0,"maxValue":3},{"paramName":"fur","title":"Fur sparkle","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Coat, fur, buckle","type":"color-well","defaultValue":0,"options":[["0xE00018","0xFFFFFF","0xFFC030"],["0x008A30","0xFFFFFF","0xFFC030"],["0x1848D0","0xE8F4FF","0xC0D0E0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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

  var coat = hex(p.colors[0]), fur = hex(p.colors[1]), buckle = hex(p.colors[2]);
  var fPhase = new Array(n), fRate = new Array(n);
  for (i = 0; i < n; i++) { fPhase[i] = rnd(); fRate[i] = 3 + Math.floor(rnd() * 7); }
  var sparkle = p.fur / 9 * 0.45;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Santa Suit";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      var fluff = 1 - sparkle + sparkle * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * fRate[i] + fPhase[i])), 2);
      if (i >= starStart) {
        r = fur[0] * fluff; g = fur[1] * fluff; b = fur[2] * fluff;                 // the bobble
      } else {
        var h = H[i], th = frac(TH[i] - t * p.turns);
        var sheen = 0.7 + 0.22 * Math.sin(TAU * (th + h * 0.6));
        r = coat[0] * sheen; g = coat[1] * sheen; b = coat[2] * sheen;
        // the belt, and its buckle on the front
        var belt = smooth(0.34, 0.355, h) * (1 - smooth(0.445, 0.46, h));
        if (belt > 0) {
          var side = Math.abs(th - 0.5), up = Math.abs(h - 0.4);
          var outer = (side < 0.085 && up < 0.045) ? 1 : 0, inner = (side < 0.05 && up < 0.022) ? 1 : 0;
          var metal = outer - inner;                                               // a square frame
          var shine = 0.8 + 0.2 * Math.sin(TAU * (t * 3 + fPhase[i]));
          r = r * (1 - belt) + (metal ? buckle[0] * shine : 0.03) * belt;
          g = g * (1 - belt) + (metal ? buckle[1] * shine : 0.03) * belt;
          b = b * (1 - belt) + (metal ? buckle[2] * shine : 0.035) * belt;
        }
        // buttons down the front of the coat, above and below the belt
        if (Math.abs(th - 0.5) < 0.03 && !belt) {
          var button = Math.exp(-Math.pow((frac(h * 7) - 0.5) / 0.16, 2)) * (h > 0.14 && h < 0.82 ? 1 : 0);
          r = r * (1 - button) + buckle[0] * button; g = g * (1 - button) + buckle[1] * button; b = b * (1 - button) + buckle[2] * button;
        }
        // fur: round the hem and round the brim of the hat
        var trim = Math.max(1 - smooth(0.085, 0.11, h), smooth(0.84, 0.86, h) * (1 - smooth(0.93, 0.95, h)));
        if (trim > 0) { r = r * (1 - trim) + fur[0] * fluff * trim; g = g * (1 - trim) + fur[1] * fluff * trim; b = b * (1 - trim) + fur[2] * fluff * trim; }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Santa's Sleigh ----------
  preset({"id":"preset-santa-s-sleigh","name":"Santa's Sleigh","about":"Christmas Eve: Rudolph's red nose leads the reindeer and Santa's sleigh in a spiral up round the tree and off over the top, trailing stardust. The star flashes ho-ho-ho as they pass. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":14,"minValue":8,"maxValue":40},{"paramName":"turns","title":"Turns round the tree","type":"slider","defaultValue":2,"minValue":1,"maxValue":4},{"paramName":"trail","title":"Stardust trail","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Sleigh and stardust","type":"color-well","defaultValue":0,"options":[["0xFF1420","0xFFC850"],["0xFF1420","0xE8F4FF"],["0x20D060","0xFFC850"],["0xFF3CA0","0x9AE0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6101;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Santa's Sleigh";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Silent Night ----------
  preset({"id":"preset-silent-night","name":"Silent Night","about":"The calmest of the set: a deep blue tree breathing slowly, a few distant stars, one soft beam of moonlight gliding round once per loop, and a warm star keeping watch on top. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":60},{"paramName":"stars","title":"Stars","type":"slider","defaultValue":4,"minValue":0,"maxValue":9},{"paramName":"beam","title":"Moonbeam","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Night, moonlight, star","type":"color-well","defaultValue":0,"options":[["0x06184A","0xD8E6FF","0xFFD890"],["0x1A0A40","0xF0D8FF","0xFFFFFF"],["0x04281E","0xE0FFF0","0xFFE0A0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1818;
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

  var night = hex(p.colors[0]), moon = hex(p.colors[1]), starCol = hex(p.colors[2]);
  var on = new Array(n), phase = new Array(n), rate = new Array(n);
  for (i = 0; i < n; i++) { on[i] = rnd() < p.stars * 0.03; phase[i] = rnd(); rate[i] = 1 + Math.floor(rnd() * 3); }
  var beamAmount = p.beam * 0.09;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Silent Night";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var glow = 0.8 + 0.15 * Math.sin(TAU * (t * 2 - starD[i] * 0.4));
        r = starCol[0] * glow; g = starCol[1] * glow; b = starCol[2] * glow;
      } else {
        var breathe = 0.9 + 0.35 * Math.sin(TAU * (t * 2 - H[i] * 0.6));
        r = night[0] * breathe; g = night[1] * breathe; b = night[2] * breathe;
        // moonlight: a soft vertical beam that travels once round the tree, a little ahead at the top
        var side = frac(TH[i] - t - H[i] * 0.15 + 0.5) - 0.5;
        var beam = Math.exp(-(side * side) / 0.012) * beamAmount;
        r += moon[0] * beam; g += moon[1] * beam; b += moon[2] * beam;
        if (on[i]) {
          var tw = Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * rate[i] + phase[i])), 6) * 0.7;
          r += tw; g += tw; b += tw;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Snow Globe ----------
  preset({"id":"preset-snow-globe","name":"Snow Globe","about":"Someone has just shaken it: snow whirls round the tree in a blizzard, slows, drifts and settles, then the whirl picks up again. The tree itself glows a watery blue-green. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"snow","title":"How much snow","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"swirl","title":"Swirl","type":"slider","defaultValue":1,"minValue":1,"maxValue":4},{"paramName":"colors","title":"Snow, water","type":"color-well","defaultValue":0,"options":[["0xF4FAFF","0x0A5A6A"],["0xFFFFFF","0x1A2A8A"],["0xFFE8C0","0x5A0A1A"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1889;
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

  var snowCol = hex(p.colors[0]), water = hex(p.colors[1]);
  var flakes = [], count = p.snow * 12;
  for (k = 0; k < count; k++) {
    flakes.push({ angle: rnd(), turns: p.swirl + Math.floor(rnd() * 2), mid: 0.15 + rnd() * 0.7, lift: 0.08 + rnd() * 0.22, bob: 1 + Math.floor(rnd() * 2), phase: rnd(), depth: 0.7 + rnd() * 0.35 });
  }
  var FLAKE = 0.09, fx = new Array(count), fy = new Array(count), fz = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Snow Globe";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    // how far round everything has swirled: slow at the ends of the loop, a blizzard in the middle
    var whirl = t - 0.8 * Math.sin(TAU * t) / TAU;
    var storm = 0.5 - 0.5 * Math.cos(TAU * t);                  // 0 when calm, 1 at the height of the storm
    for (k = 0; k < count; k++) {
      var fl = flakes[k];
      var fh = Math.max(0.01, Math.min(1.02, fl.mid + fl.lift * storm * Math.sin(TAU * (t * fl.bob + fl.phase)) + 0.12 * storm));
      var fa = (fl.angle + fl.turns * whirl) * TAU, fr = widthAt(Math.min(1, fh)) * fl.depth;
      fx[k] = cx + Math.cos(fa) * fr; fz[k] = cz + Math.sin(fa) * fr; fy[k] = yLo + fh * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.6 + 0.3 * Math.sin(TAU * (t * 2 - starD[i]));
        r = snowCol[0] * sg; g = snowCol[1] * sg; b = snowCol[2] * sg;
      } else {
        var glow = 0.55 + 0.25 * Math.sin(TAU * (H[i] * 1.2 + TH[i] - t * 2)) + 0.2 * H[i];
        r = water[0] * glow; g = water[1] * glow; b = water[2] * glow;
        var snow = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - fy[k];
          if (dy > FLAKE * 2 || dy < -FLAKE * 2) { continue; }
          var dx = X[i] - fx[k], dz = Z[i] - fz[k], d2 = (dx * dx + dy * dy + dz * dz) / (FLAKE * FLAKE);
          if (d2 < 6) { snow = Math.max(snow, Math.exp(-d2)); }
        }
        r += snowCol[0] * snow; g += snowCol[1] * snow; b += snowCol[2] * snow;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Snowed In ----------
  preset({"id":"preset-snowed-in","name":"Snowed In","about":"Snow falls on a bare green tree and settles, speck by speck, until the whole tree is white and glittering in the moonlight. Then a gust of wind sweeps round and blows it all away. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":60},{"paramName":"flakes","title":"Falling snow","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"glitter","title":"Glitter","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Snow and tree","type":"color-well","defaultValue":0,"options":[["0xEAF2FF","0x063A14"],["0xEAF2FF","0x0A1440"],["0xFFE8F4","0x3A0A14"],["0xFFF4D8","0x083030"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6707;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Snowed In";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Snowfall ----------
  preset({"id":"preset-snowfall","name":"Snowfall","about":"A quiet winter night: thick snow drifts down through the tree in 3D against deep blue, with frost glinting on the branches and an icy star. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"snow","title":"How much snow","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"wind","title":"Wind","type":"slider","defaultValue":3,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Snow, night","type":"color-well","defaultValue":0,"options":[["0xEAF4FF","0x051238"],["0xFFFFFF","0x1A0A3A"],["0xFFF1D6","0x06281C"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1101;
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

  var snowCol = hex(p.colors[0]), night = hex(p.colors[1]);
  var flakes = [], count = p.snow * 10;
  for (k = 0; k < count; k++) {
    flakes.push({ angle: rnd(), phase: rnd(), falls: 1 + Math.floor(rnd() * 3), sway: (0.01 + rnd() * 0.02) * (1 + p.wind), swayRate: 1 + Math.floor(rnd() * 3), depth: 0.7 + rnd() * 0.35 });
  }
  var FLAKE = 0.085, fx = new Array(count), fy = new Array(count), fz = new Array(count);
  var frOn = new Array(n), frPhase = new Array(n), frRate = new Array(n);
  for (i = 0; i < n; i++) { frOn[i] = rnd() < 0.08; frPhase[i] = rnd(); frRate[i] = 2 + Math.floor(rnd() * 3); }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Snowfall";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var fl = flakes[k], fh = 1.08 - frac(t * fl.falls + fl.phase) * 1.16;
      var fa = (fl.angle + fl.sway * Math.sin(TAU * (t * fl.swayRate + fl.phase)) + p.wind * 0.012 * (1 - fh)) * TAU;   // wind pushes them sideways as they fall
      var fr = widthAt(Math.max(0, Math.min(1, fh))) * fl.depth;
      fx[k] = cx + Math.cos(fa) * fr; fz[k] = cz + Math.sin(fa) * fr; fy[k] = yLo + fh * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sh = 0.6 + 0.25 * Math.sin(TAU * (t * 2 - starD[i] * 0.7));
        r = snowCol[0] * sh; g = snowCol[1] * sh; b = snowCol[2] * sh;
      } else {
        var base = 0.75 + 0.45 * Math.sin(TAU * (t + H[i] * 0.5)) * 0.3 + 0.35 * H[i];
        r = night[0] * base; g = night[1] * base; b = night[2] * base;
        if (frOn[i]) {
          var fr2 = Math.pow(Math.max(0, Math.sin(TAU * (t * frRate[i] + frPhase[i]))), 10) * 0.5;
          r += fr2; g += fr2; b += fr2;
        }
        var snow = 0;
        for (k = 0; k < count; k++) {
          var dy = Y[i] - fy[k];
          if (dy > FLAKE * 2 || dy < -FLAKE * 2) { continue; }
          var dx = X[i] - fx[k], dz = Z[i] - fz[k], d2 = (dx * dx + dy * dy + dz * dz) / (FLAKE * FLAKE);
          if (d2 < 6) { snow = Math.max(snow, Math.exp(-d2)); }
        }
        r += snowCol[0] * snow; g += snowCol[1] * snow; b += snowCol[2] * snow;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Stained Glass ----------
  preset({"id":"preset-stained-glass","name":"Stained Glass","about":"The tree as a church window: panes of jewel colors with dark leading between them, each pane shimmering a little, while a shaft of sunlight moves slowly round and sets the glass it touches ablaze. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"panes","title":"Panes","type":"slider","defaultValue":38,"minValue":14,"maxValue":70},{"paramName":"lead","title":"Leading between panes","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Glass colors","type":"color-well","defaultValue":0,"options":[["0xD01020","0x1040D0","0x10A040","0xF0A010","0x8020C0","0x10A0B0"],["0xD01020","0x10A040","0xF0A010","0xD01020","0x10A040","0xF4F0E0"],["0x1040D0","0x10A0B0","0x8020C0","0xE0F0FF","0x2070E0","0x40D0C0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1163;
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

  var cols = p.colors.map(hex), PANES = p.panes;
  var panes = [];
  for (k = 0; k < PANES; k++) {
    var ph = 0.02 + 0.94 * (k + 0.5) / PANES + (rnd() - 0.5) * 0.03, pa = (k * 0.61803 + rnd() * 0.06) * TAU, pr = widthAt(ph) * 0.9;
    panes.push({ x: cx + Math.cos(pa) * pr, y: yLo + ph * (yHi - yLo), z: cz + Math.sin(pa) * pr, color: cols[Math.floor(rnd() * cols.length)], phase: rnd(), rate: 1 + Math.floor(rnd() * 3) });
  }
  // each LED belongs to its nearest pane; where two panes are almost equally near, that is the leading
  var paneOf = new Array(n), glass = new Array(n), leadWidth = 0.008 + p.lead * 0.007;
  for (i = 0; i < n; i++) {
    var best = 1e9, second = 1e9, which = 0;
    for (k = 0; k < PANES; k++) {
      var d = Math.sqrt(Math.pow(X[i] - panes[k].x, 2) + Math.pow((Y[i] - panes[k].y) * 1.6, 2) + Math.pow(Z[i] - panes[k].z, 2));
      if (d < best) { second = best; best = d; which = k; } else if (d < second) { second = d; }
    }
    paneOf[i] = which; glass[i] = p.lead ? smooth(leadWidth * 0.5, leadWidth * 1.6, second - best) : 1;
  }

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Stained Glass";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sg = 0.75 + 0.2 * Math.sin(TAU * (t * 2 - starD[i]));
        put(frame, i, 1.0 * sg, 0.85 * sg, 0.45 * sg);
        continue;
      }
      var pane = panes[paneOf[i]];
      var side = frac(TH[i] - t + 0.5) - 0.5;
      var sun = Math.exp(-(side * side) / 0.03);                          // the shaft of sunlight
      var level = (0.46 + 0.12 * Math.sin(TAU * (t * pane.rate + pane.phase)) + 0.65 * sun) * (0.04 + 0.96 * glass[i]);
      put(frame, i, pane.color[0] * level + sun * 0.08 * glass[i], pane.color[1] * level + sun * 0.08 * glass[i], pane.color[2] * level + sun * 0.06 * glass[i]);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Star Power ----------
  preset({"id":"preset-star-power","name":"Star Power","about":"Energy climbs the tree in faster and faster waves, feeding the star until it can hold no more. It bursts, and a shockwave rolls down through the branches leaving the whole tree glittering as it fades. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":8,"maxValue":30},{"paramName":"streams","title":"Streams","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"glitter","title":"Afterglow glitter","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Energy and resting tree","type":"color-well","defaultValue":0,"options":[["0xFFD23C","0x2040FF"],["0xFFFFFF","0xE0102A"],["0x80FFE0","0x7A2BFF"],["0xFF7AD0","0x0A7A40"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Starfall ----------
  preset({"id":"preset-starfall","name":"Starfall","about":"A midnight-blue tree. Shooting stars leave the star on top one after another and spiral down round the tree, trailing glitter that lingers and fades, while faint stars twinkle in the dark. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":18,"minValue":10,"maxValue":40},{"paramName":"comets","title":"Shooting stars","type":"slider","defaultValue":3,"minValue":1,"maxValue":6},{"paramName":"tail","title":"Tail length","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Shooting star, glitter, night","type":"color-well","defaultValue":0,"options":[["0xFFF6D8","0xFFB020","0x06103C"],["0xE8F6FF","0x58B8FF","0x180840"],["0xFFFFFF","0xFF2A2A","0x042A10"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Starry Night ----------
  preset({"id":"preset-starry-night","name":"Starry Night","about":"After the painting: a night sky in restless blues that flows round the tree in long streaks, and big yellow stars each wrapped in turning rings of light. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":48},{"paramName":"stars","title":"Stars","type":"slider","defaultValue":9,"minValue":3,"maxValue":16},{"paramName":"swirl","title":"Swirl in the sky","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Deep sky, light sky, stars","type":"color-well","defaultValue":0,"options":[["0x061060","0x2A7AE0","0xFFD840"],["0x200A50","0x8050E0","0xFFF0C0"],["0x04283A","0x20B0A0","0xFFFFFF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1889;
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

  var deep = hex(p.colors[0]), light = hex(p.colors[1]), gold = hex(p.colors[2]), STARS = p.stars, HALO = 0.26;
  var stars = [];
  for (k = 0; k < STARS; k++) {
    var sh = 0.12 + 0.74 * (k + 0.5) / STARS + (rnd() - 0.5) * 0.05, sa = (k * 0.61803 + rnd() * 0.1) % 1;
    stars.push({ h: sh, angle: sa, y: yLo + sh * (yHi - yLo), radius: widthAt(sh) * 0.95, spin: rnd() < 0.5 ? -1 : 1, phase: rnd() });
  }
  // for each LED: its nearest star, how far away it is, and the direction round that star
  var starOf = new Array(n), dist = new Array(n), turn = new Array(n);
  for (i = 0; i < n; i++) {
    starOf[i] = -1; dist[i] = 9;
    for (k = 0; k < STARS; k++) {
      var st = stars[k];
      var across = (frac(TH[i] - st.angle + 0.5) - 0.5) * TAU * st.radius, up = (Y[i] - st.y) * 1.5;
      var d = Math.sqrt(across * across + up * up);
      if (d < dist[i]) { dist[i] = d; starOf[i] = k; turn[i] = Math.atan2(up, across) / TAU; }
    }
  }
  var wind = p.swirl * 0.035;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Starry Night";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sg = 0.75 + 0.25 * Math.sin(TAU * (starD[i] * 1.5 - t * 4));
        put(frame, i, gold[0] * sg, gold[1] * sg, gold[2] * sg);
        continue;
      }
      var h = H[i], th = TH[i];
      // the sky: long streaks that bend and slide past each other
      var bend = wind * Math.sin(TAU * (h * 2 - t * 2)) + wind * 0.6 * Math.sin(TAU * (th * 2 + h * 3 + t));
      var streak = 0.5 + 0.5 * Math.sin(TAU * (th * 3 + h * 2.5 + bend * 4 - t * 2));
      var streak2 = 0.5 + 0.5 * Math.sin(TAU * (th * 5 - h * 4 + bend * 6 + t * 3));
      var m = streak * 0.7 + streak2 * 0.3;
      var r = deep[0] + (light[0] - deep[0]) * m, g = deep[1] + (light[1] - deep[1]) * m, b = deep[2] + (light[2] - deep[2]) * m;
      var k2 = starOf[i];
      if (k2 >= 0 && dist[i] < HALO * 1.6) {
        var st2 = stars[k2], d2 = dist[i];
        var core = Math.exp(-(d2 * d2) / 0.004);                                 // the star itself
        var rings = 0.5 + 0.5 * Math.sin(TAU * (d2 / 0.085 - t * 3 + turn[i] * st2.spin + st2.phase));   // rings that spiral as they turn
        var halo = Math.exp(-(d2 * d2) / (HALO * HALO)) * (0.3 + 0.7 * rings);
        var w = Math.min(1, core + halo * 0.85);
        r = r * (1 - w) + (gold[0] + core * 0.3) * w; g = g * (1 - w) + (gold[1] + core * 0.3) * w; b = b * (1 - w) + (gold[2] + core * 0.3) * w;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Sugar Plum ----------
  preset({"id":"preset-sugar-plum","name":"Sugar Plum","about":"Dreamy and slow: soft clouds of pink, violet, teal and gold drift round and up and down inside the tree, blending where they meet, like a lava lamp in sweet-shop colors. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":60},{"paramName":"clouds","title":"Clouds","type":"slider","defaultValue":6,"minValue":3,"maxValue":10},{"paramName":"size","title":"Cloud size","type":"slider","defaultValue":5,"minValue":2,"maxValue":9},{"paramName":"colors","title":"Cloud colors","type":"color-well","defaultValue":0,"options":[["0xFF4FA8","0x9A48FF","0x30D8D0","0xFFC050","0xFF7AD0"],["0xFF2020","0x20C040","0xFFC030","0xFF2020","0x20C040"],["0x3080FF","0x30E0E0","0xF0F8FF","0x8050FF","0x30E0A0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1892;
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

  var cols = p.colors.map(hex), CLOUDS = p.clouds, SIZE = 0.2 + p.size * 0.04;
  var clouds = [];
  for (k = 0; k < CLOUDS; k++) {
    clouds.push({ color: cols[k % cols.length], angle: rnd(), turns: (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * 2)), mid: 0.25 + rnd() * 0.5, swing: 0.15 + rnd() * 0.25, bob: 1 + Math.floor(rnd() * 2), phase: rnd(), depth: 0.45 + rnd() * 0.4 });
  }
  var px = new Array(CLOUDS), py = new Array(CLOUDS), pz = new Array(CLOUDS);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Sugar Plum";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < CLOUDS; k++) {
      var c = clouds[k];
      var ch = Math.max(0.03, Math.min(0.97, c.mid + c.swing * Math.sin(TAU * (t * c.bob + c.phase))));
      var ca = (c.angle + t * c.turns) * TAU, cr = widthAt(ch) * c.depth;
      px[k] = cx + Math.cos(ca) * cr; pz[k] = cz + Math.sin(ca) * cr; py[k] = yLo + ch * (yHi - yLo);
    }
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        var sc = Color.colorWithHueSaturationValue(frac(0.85 + 0.12 * Math.sin(TAU * t)), 0.35, 0.8 + 0.2 * Math.sin(TAU * (t * 3 - starD[i])));
        put(frame, i, sc.r, sc.g, sc.b);
        continue;
      }
      // every cloud adds its color, weighted by how close it is
      var r = 0, g = 0, b = 0, total = 0;
      for (k = 0; k < CLOUDS; k++) {
        var dx = X[i] - px[k], dy = Y[i] - py[k], dz = Z[i] - pz[k];
        var w = Math.exp(-(dx * dx + dy * dy + dz * dz) / (SIZE * SIZE));
        var col = clouds[k].color;
        r += col[0] * w; g += col[1] * w; b += col[2] * w; total += w;
      }
      var norm = Math.min(1, total * 1.3) / Math.max(total, 0.0001);      // full brightness inside a cloud, fading away from them
      put(frame, i, r * norm + 0.03, g * norm + 0.005, b * norm + 0.05);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Tartan ----------
  preset({"id":"preset-tartan","name":"Tartan","about":"Christmas plaid: broad bands running up the tree cross broad bands running round it, darker where they overlap and threaded with fine bright lines, the whole cloth sliding slowly round and upward. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"upright","title":"Bands round the tree","type":"slider","defaultValue":5,"minValue":2,"maxValue":9},{"paramName":"level","title":"Bands up the tree","type":"slider","defaultValue":4,"minValue":2,"maxValue":8},{"paramName":"colors","title":"Cloth, bands, thread","type":"color-well","defaultValue":0,"options":[["0xD00016","0x006A24","0xFFC83A"],["0x0C2A9A","0x0A6A60","0xF0F6FF"],["0x7A0A14","0x10103A","0xFF4A30"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1707;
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

  var cloth = hex(p.colors[0]), bandCol = hex(p.colors[1]), thread = hex(p.colors[2]);
  var UP = p.upright, LV = p.level;

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Tartan";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var sg = 0.75 + 0.25 * Math.sin(TAU * (t * 2 - starD[i]));
        r = thread[0] * sg; g = thread[1] * sg; b = thread[2] * sg;
      } else {
        var a = frac(UP * TH[i] - t), c = frac(LV * H[i] - t);       // position across one upright band, and one level band
        var up = smooth(0.06, 0.12, a) * (1 - smooth(0.5, 0.56, a));
        var lv = smooth(0.06, 0.12, c) * (1 - smooth(0.5, 0.56, c));
        var cover = up + lv - up * lv;                               // inside either band
        var both = up * lv;                                          // where they cross, the weave is darker
        r = (cloth[0] * (1 - cover) + bandCol[0] * cover) * (1 - both * 0.45);
        g = (cloth[1] * (1 - cover) + bandCol[1] * cover) * (1 - both * 0.45);
        b = (cloth[2] * (1 - cover) + bandCol[2] * cover) * (1 - both * 0.45);
        // fine threads through the middle of the plain stripes
        var line = Math.max(Math.exp(-Math.pow((a - 0.78) / 0.035, 2)), Math.exp(-Math.pow((c - 0.78) / 0.035, 2)));
        r = r * (1 - line) + thread[0] * line; g = g * (1 - line) + thread[1] * line; b = b * (1 - line) + thread[2] * line;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Thunderstorm ----------
  preset({"id":"preset-thunderstorm","name":"Thunderstorm","about":"A brooding storm: rain streaks down dark clouds, then forked lightning cracks from the star down a jagged path, flickers, and lights the whole tree for an instant. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":16,"minValue":8,"maxValue":40},{"paramName":"strikes","title":"Lightning strikes","type":"slider","defaultValue":5,"minValue":1,"maxValue":10},{"paramName":"rain","title":"Rain","type":"slider","defaultValue":5,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Lightning and cloud","type":"color-well","defaultValue":0,"options":[["0xE4ECFF","0x1C2C7A"],["0xF4E8FF","0x3C1670"],["0xFFF6DC","0x0E4040"],["0xFFFFFF","0x303640"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 4303;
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
  animation.title = "Thunderstorm";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Tinsel ----------
  preset({"id":"preset-tinsel","name":"Tinsel","about":"Garlands of tinsel hang in swags from bow to bow round a green tree. Glints run along every strand and a band of light slides down the tree as if the room lights were catching it. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":6,"maxValue":40},{"paramName":"rows","title":"Garlands","type":"slider","defaultValue":5,"minValue":3,"maxValue":8},{"paramName":"swags","title":"Swags round the bottom","type":"slider","defaultValue":6,"minValue":3,"maxValue":10},{"paramName":"sparkle","title":"Sparkle","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Tinsel and bows","type":"color-well","defaultValue":0,"options":[["0xE8F0FF","0xFF1428"],["0xFFC83C","0xFF1428"],["0xFF5AA0","0xE8F0FF"],["0x7AE0FF","0xFFC83C"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6303;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Tinsel";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Trimming the Tree ----------
  preset({"id":"preset-trimming-the-tree","name":"Trimming the Tree","about":"The whole ritual in one loop: a bare green tree, then the fairy lights come on in a spiral from the bottom, a garland winds its way up, the baubles pop on one by one, and finally the star is lit and everything glows together before the lights go down. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":26,"minValue":14,"maxValue":60},{"paramName":"baubles","title":"Baubles","type":"slider","defaultValue":28,"minValue":10,"maxValue":50},{"paramName":"turns","title":"Garland turns","type":"slider","defaultValue":3,"minValue":1,"maxValue":5},{"paramName":"colors","title":"Garland","type":"color-well","defaultValue":0,"options":[["0xFF1428","0xFFC83C"],["0xE8F0FF","0x7AC8FF"],["0xFFC83C","0x20C050"],["0xFF5AA0","0xE8F0FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6808;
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

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Trimming the Tree";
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
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Winter Sunrise ----------
  preset({"id":"preset-winter-sunrise","name":"Winter Sunrise","about":"A slow, soft gradient: the colors of a winter dawn drift up through the tree, deep indigo giving way to violet, rose, orange and gold and round again, with a faint ripple across it. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":24,"minValue":12,"maxValue":60},{"paramName":"spread","title":"Colors on the tree at once","type":"slider","defaultValue":4,"minValue":1,"maxValue":9},{"paramName":"ripple","title":"Ripple","type":"slider","defaultValue":4,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Dawn colors","type":"color-well","defaultValue":0,"options":[["0x10106A","0x7A20C8","0xFF2A78","0xFF8A18","0xFFD860"],["0x041848","0x0A6AC8","0x20D8C8","0xA8FFE0","0xF0FFFF"],["0x3A0A00","0xC81800","0xFF7A00","0xFFC840","0xFFF2C0"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6600;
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

  var pal = p.colors.map(hex), N = pal.length;
  function palette(v, out) {                       // a smooth ring through all the colors
    var x = frac(v) * N, a = Math.floor(x) % N, c = (a + 1) % N, m = x - Math.floor(x);
    m = m * m * (3 - 2 * m);
    out[0] = pal[a][0] + (pal[c][0] - pal[a][0]) * m; out[1] = pal[a][1] + (pal[c][1] - pal[a][1]) * m; out[2] = pal[a][2] + (pal[c][2] - pal[a][2]) * m;
  }
  var span = p.spread * 0.09, rip = p.ripple * 0.012, col = [0, 0, 0];

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Winter Sunrise";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      if (i >= starStart) {
        palette(span * 1.08 - t + 0.5 / N, col);
        var sg = 0.85 + 0.15 * Math.sin(TAU * (t * 3 - starD[i]));
        put(frame, i, col[0] * sg + 0.12, col[1] * sg + 0.12, col[2] * sg + 0.12);
      } else {
        palette(H[i] * span - t + rip * Math.sin(TAU * (TH[i] * 2 + t * 2)) + rip * 0.5 * Math.sin(TAU * (TH[i] * 3 - H[i] * 2 - t * 3)), col);
        var level = 0.72 + 0.28 * Math.sin(TAU * (H[i] * 1.3 - t * 2 + TH[i]));
        put(frame, i, col[0] * level, col[1] * level, col[2] * level);
      }
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Wire Chase ----------
  preset({"id":"preset-wire-chase","name":"Wire Chase","about":"This one follows the actual wiring rather than the tree's shape: colored lights race along every strand from its controller out to its tip, one after another with glowing tails, so you can watch the strings themselves. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":6,"maxValue":30},{"paramName":"runners","title":"Lights per strand","type":"slider","defaultValue":5,"minValue":1,"maxValue":12},{"paramName":"tail","title":"Tail length","type":"slider","defaultValue":6,"minValue":1,"maxValue":9},{"paramName":"colors","title":"Light colors","type":"color-well","defaultValue":0,"options":[["0xFF1420","0x10D038","0xFFB820","0x2868FF"],["0xFFFFFF","0xFFD070","0xFFFFFF","0xFFD070"],["0x30E0E0","0xFF30B0","0x8050FF","0xF0F6FF"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 1212;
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

  var cols = p.colors.map(hex), P = cols.length, RUNNERS = p.runners;
  var tail = 0.1 + p.tail * 0.09;
  // On this tree each controller feeds two strands from the middle. Elsewhere, treat it as one long strand.
  var strands = n === 1674 ? [[0, 300], [300, 300], [600, 200], [800, 200], [1000, 300], [1300, 300]] : [[0, starStart]];
  var along = new Array(n);                                      // 0 at the controller end of a strand, 1 at its tip
  for (i = 0; i < n; i++) { along[i] = -1; }
  strands.forEach(function (s, si) { for (var j = 0; j < s[1]; j++) { along[s[0] + j] = j / s[1] + si * 0.37; } });

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Wire Chase";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart || along[i] < 0) {
        var sg = 0.55 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (t * P * 2 - (starD[i] || 0))), 2);
        r = 1.0 * sg; g = 0.82 * sg; b = 0.4 * sg;
      } else {
        // a whole number of lights passes every point each loop, and that number is a multiple of the colors,
        // so the pattern joins up perfectly at the loop point
        var v = along[i] * RUNNERS - t * P;
        var which = Math.floor(v), back = 1 - (v - which);
        var c = cols[((which % P) + P) % P];
        var trail = back < tail ? Math.pow(1 - back / tail, 2) : 0;
        var head = Math.exp(-(back * back) / 0.002);
        r = c[0] * (0.035 + trail) + head; g = c[1] * (0.035 + trail) + head; b = c[2] * (0.035 + trail) + head;
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Yule Log ----------
  preset({"id":"preset-yule-log","name":"Yule Log","about":"The tree as a fireplace: flames lick up from the bottom, white-hot at the base and cooling through yellow and orange to deep red embers higher up, with sparks drifting off the top. Loops seamlessly.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":12,"minValue":6,"maxValue":24},{"paramName":"height","title":"Flame height","type":"slider","defaultValue":5,"minValue":1,"maxValue":9},{"paramName":"sparks","title":"Sparks","type":"slider","defaultValue":5,"minValue":0,"maxValue":9}]}, function* (settings, defaultStrip, Frame, Animation) {
  var p = {};
  settings.forEach(function (s) { p[s.paramName] = s.type === "color-well" ? s.options[s.defaultValue] : s.defaultValue; });
  var seed = 6060;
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

  var reach = 0.28 + p.height * 0.06;
  var fRate = new Array(n), fPhase = new Array(n);
  for (i = 0; i < n; i++) { fRate[i] = 4 + Math.floor(rnd() * 8); fPhase[i] = rnd(); }
  var sparks = [], count = p.sparks * 3;
  for (k = 0; k < count; k++) { sparks.push({ angle: rnd(), phase: rnd(), rises: 1 + Math.floor(rnd() * 3), drift: (rnd() - 0.5) * 0.3, depth: 0.75 + rnd() * 0.3 }); }
  var SPARK = 0.07, spx = new Array(count), spy = new Array(count), spz = new Array(count), spb = new Array(count);

  var animation = Animation.animationWithFrameInterval(1 / fps);
  animation.title = "Yule Log";
  for (f = 0; f < frames; f++) {
    var t = f / frames;
    var frame = Frame.frameWithLedCount(n);
    for (k = 0; k < count; k++) {
      var sp = sparks[k], climb = frac(t * sp.rises + sp.phase);
      var sh = reach * 0.7 + climb * (1.1 - reach * 0.7);                   // sparks leave the flame tips and rise
      var sa = (sp.angle + sp.drift * climb) * TAU, sr = widthAt(Math.max(0, Math.min(1, sh))) * sp.depth;
      spx[k] = cx + Math.cos(sa) * sr; spz[k] = cz + Math.sin(sa) * sr; spy[k] = yLo + sh * (yHi - yLo);
      spb[k] = Math.pow(1 - climb, 1.5);                                     // they cool as they go
    }
    for (i = 0; i < n; i++) {
      var r, g, b;
      if (i >= starStart) {
        var em = 0.55 + 0.25 * Math.sin(TAU * (t * 5 + starD[i])) + 0.12 * Math.sin(TAU * (t * 11 - starD[i] * 2));
        r = 1.0 * em; g = 0.45 * em; b = 0.05 * em;
      } else {
        var th = TH[i], h = H[i];
        // the ragged top edge of the flames, different all the way round and always moving
        var top = reach * (1 + 0.38 * Math.sin(TAU * (th * 3 + t * 3)) + 0.26 * Math.sin(TAU * (th * 5 - t * 5 + 0.3)) + 0.16 * Math.sin(TAU * (th * 9 + t * 8 + 0.6)));
        var heat = (top - h) / reach * 0.75 + 0.14 * Math.sin(TAU * (t * fRate[i] + fPhase[i]));
        heat = Math.max(0, Math.min(1.1, heat + 0.12));
        r = Math.min(1, heat * 2.4) * (0.2 + 0.8 * smooth(0, 0.3, heat));
        g = Math.max(0, Math.min(1, (heat - 0.32) * 1.8));
        b = Math.max(0, Math.min(1, (heat - 0.85) * 2.2)) * 0.55;
        if (count) {
          var spark = 0;
          for (k = 0; k < count; k++) {
            var dy = Y[i] - spy[k];
            if (dy > SPARK * 2 || dy < -SPARK * 2) { continue; }
            var dx = X[i] - spx[k], dz = Z[i] - spz[k], d2 = (dx * dx + dy * dy + dz * dz) / (SPARK * SPARK);
            if (d2 < 6) { spark = Math.max(spark, Math.exp(-d2) * spb[k]); }
          }
          r += spark; g += spark * 0.62; b += spark * 0.15;
        }
      }
      put(frame, i, r, g, b);
    }
    yield;
  }
  animation.loopingStyle = 0;
  return animation;
  });

  // ---------- Yuletide Garland ----------
  preset({"id":"preset-yuletide-garland","name":"Yuletide Garland","about":"A Christmas scene built for this tree's real 3D layout: - deep evergreen foliage that slowly breathes - a bright garland spiralling round the trunk, and glowing ornaments hung on the branches - candle-like twinkles scattered through the branches - snow drifting down through the tree in 3D - a glowing star on top that flares once per loop and sends a wave of light down the tree Everything repeats exactly once per loop, so the movie loops with no visible jump.","settings":[{"paramName":"seconds","title":"Loop length (seconds)","type":"slider","defaultValue":20,"minValue":10,"maxValue":40},{"paramName":"snow","title":"Snowfall","type":"slider","defaultValue":3,"minValue":0,"maxValue":9},{"paramName":"twinkle","title":"Twinkle","type":"slider","defaultValue":6,"minValue":0,"maxValue":9},{"paramName":"garland","title":"Garland brightness","type":"slider","defaultValue":7,"minValue":0,"maxValue":9},{"paramName":"colors","title":"Garland, ornaments, foliage","type":"color-well","defaultValue":0,"options":[["0xFFB400","0xF0001E","0x0B8A2E"],["0xD8ECFF","0x2F7BFF","0x0A4A6A"],["0xFFD27A","0xFFFFFF","0x8A0C16"]]}]}, function* (settings, defaultStrip, Frame, Animation) {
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

  // ---- ornaments: soft balls of color hung at fixed spots on the outside of the tree ----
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
    yield;
  }

  animation.loopingStyle = 0;
  return animation;
  });
})();
