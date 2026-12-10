// Camera mapping: finding where the parts of a light are from video of it.
//
// A light that LED Studio plays effects on takes a list of colors, and spreads each over a part of itself (one LED,
// or a run of them). Where those parts are in the room is not something the light can say. So the light is made to
// flash a short code, a camera films it, and from the film this works out which part of the picture is which part
// of the light. Filmed from one place, that is a flat map (enough for a strip or a curtain on a wall). Filmed from
// several places round the light, the places of its parts in the room follow, in 3D (a tree, a bush, a dome).
//
// Three pieces, none of which touches a light, a camera or the page (so all of it runs under Node too, where
// tools/mapper/ films pretend lights with a pretend camera and checks the answers against the truth):
//
//   flashPlan(parts)                 the code: which parts are lit in each step, and for how long
//   readFilm(frames, w, h, plan)     one viewpoint's film -> where each part is in the picture
//   flatMap(view) / solve3d(views)   -> LED Studio's map: [x, up, z, ...] and how tall to draw it
//
// THE CODE. Every part has a number; in step b the parts whose number has bit b set are lit, and in the step after
// it exactly the others. (Numbers are Gray-coded, so that neighbors along the wire differ in one bit.) A pixel
// that is brighter in a step than in its opposite has that bit set: the bits spell the part's number. Lighting
// half the light every time keeps a phone's automatic exposure steady, needs only 2 x log2(parts) steps, and
// tells apart parts whose glow runs together, which lighting them one at a time and looking for blobs cannot.
// Before the code comes a pattern nothing else in a room makes (all on, off, on, off), by which the film is lined
// up with the steps whatever moment the camera started.

// ---------- 1. the flash code ----------

const gray = (k) => k ^ (k >> 1);
function ungray(g) { let k = 0; for (; g; g >>= 1) { k ^= g; } return k; }
// The numbers the parts flash. Three things are wanted of them at once.
//
// Two parts side by side on the wire must have numbers that differ in one bit only. Where lights sit closer than
// the camera can part them, or the film was not steadied to the pixel, a pixel shows one light in one step and its
// neighbor in the next, and reads a mixture of their two numbers: with one bit between them, the mixture is one of
// the two, and the light lands a place along the wire, which hardly matters. (Numbers with nothing in common, as
// were tried, turn such a pixel into some third light anywhere on the string.)
//
// No bit may stay the same for long along the wire. Counting up in the ordinary way (gray()) the upper bits are
// the same for hundreds of lights, so whole sections blink as one, and the room is lit now from here, now from
// there. So the bits take turns to change: the next part's number differs in whichever bit has gone longest
// unchanged (and gives a number not yet used). Each bit then changes every dozen lights or so, each color of a
// step every four, all the way along, and about half of everything is lit in every step.
//
// And a number read wrongly should not be some other part's number. So there are at least twice as many numbers
// as parts (as many bits as fill the last step's three colors anyway): most mistakes are no part's number at all,
// and are dropped.
function walked(parts, bits) {
  const used = new Uint8Array(1 << bits), codes = new Int32Array(parts), last = new Int32Array(bits);
  for (let b = 0; b < bits; b++) { last[b] = -1 - ((b * 5) % bits); }          // (the order they first take their turns in)
  let now = 0;
  used[now] = 1; codes[0] = now;
  const order = Array.from({ length: bits }, (_, b) => b);
  for (let k = 1; k < parts; k++) {
    order.sort((a, b) => last[a] - last[b]);
    let next = -1;
    for (const b of order) { if (!used[now ^ (1 << b)]) { next = now ^ (1 << b); last[b] = k; break; } }
    if (next < 0) {                                              // boxed in (rare): the unused number with fewest bits changed
      let fewest = 99;
      for (let y = 0; y < used.length; y++) {
        if (used[y]) { continue; }
        let d = 0;
        for (let z = y ^ now; z; z &= z - 1) { d++; }
        if (d < fewest) { fewest = d; next = y; }
      }
    }
    now = next; used[now] = 1; codes[k] = now;
  }
  return codes;
}

// Returns { parts, steps, seconds: how long the lights take over it, filmed: how much of that the film has to
// hold (all but the spare step at the end), ... }.
// options.step: seconds each step of the code is shown (0.45).
// options.mixed: false for the numbers counted up in the ordinary way (gray()), on no more bits than it takes,
// in place of bits taking turns on bits to spare (walked()).
// options.stretch: every step so many times longer (1 or more). A step has to be on the film in two frames or
// more that show it settled, so a camera that gives five pictures a second needs steps longer than one that gives
// thirteen: see slowBy().
// options.color: the code in colors. A light's red, green and blue are three lamps a camera tells apart, so one
// step carries three bits of the number where a white step carries one: the code is a third as long, and with it
// the time a hand has to drift in. (Each step is still followed by its opposite, color by color.) A step then has
// rgb: for each part which of red (1), green (2) and blue (4) it shows, added up, and bits: which bit of the
// number each color carries (-1: none). The film must be in colors too (frames with `rgb`, see readFilm).
export function flashPlan(parts, options = {}) {
  // (stretch: everything so many times slower, for a camera that gives few pictures a second)
  const stretch = Math.max(1, options.stretch || 1), seconds = (options.step || 0.45) * stretch;
  const least = Math.max(1, Math.ceil(Math.log2(Math.max(2, parts))));
  // (in colors, with the numbers taking turns: twice as many numbers as parts at least, and every step's three colors used)
  const bits = options.mixed === false ? least : options.color ? 3 * Math.ceil((least + 1) / 3) : least + 1;
  const steps = [];
  // codes: the number each part flashes; back: which part a number read from the film is (-1: none)
  const codes = options.mixed === false ? Int32Array.from({ length: parts }, (_, k) => gray(k)) : walked(parts, bits), back = new Int32Array(1 << bits).fill(-1);
  codes.forEach((code, k) => { back[code] = k; });
  const add = (kind, time, bit, inverse) => {
    const lit = new Uint8Array(parts);
    let n = 0;
    for (let k = 0; k < parts; k++) {
      lit[k] = kind === 'on' ? 1 : kind === 'off' ? 0 : (((codes[k] >> bit) & 1) ^ (inverse ? 1 : 0));
      n += lit[k];
    }
    steps.push({ kind, bit: bit === undefined ? -1 : bit, inverse: !!inverse, lit, seconds: time, share: n / parts, at: 0 });
  };
  const addColors = (three, inverse) => {
    const lit = new Uint8Array(parts), rgb = new Uint8Array(parts);
    let n = 0;
    for (let k = 0; k < parts; k++) {
      for (let c = 0; c < 3; c++) { if (three[c] >= 0 && (((codes[k] >> three[c]) & 1) ^ (inverse ? 1 : 0))) { rgb[k] |= 1 << c; n++; } }
      lit[k] = rgb[k] ? 1 : 0;
    }
    steps.push({ kind: 'bit', bit: Math.max(...three), bits: three, inverse: !!inverse, lit, rgb, seconds, share: n / parts / 3, at: 0 });
  };
  add('on', Math.max(1.0, 0.6 * stretch)); add('off', 0.6 * stretch); add('on', 0.4 * stretch); add('off', 0.6 * stretch);
  if (options.color) {
    // (the bits shared out evenly over the steps, ten as 3, 3, 2, 2 and not 3, 3, 3, 1, so that no step is left
    // with two colors only; a step of two bits takes its two colors from red, green and blue in turn)
    const count = Math.ceil(bits / 3);
    for (let n = 0, b = 0; n < count; n++) {
      const size = Math.floor(bits / count) + (n < bits % count ? 1 : 0), three = [-1, -1, -1];
      for (let c = 0; c < size; c++) { three[size === 3 ? c : (c + n) % 3] = b++; }
      addColors(three, false); addColors(three, true);
    }
  } else {
    for (let b = 0; b < bits; b++) { add('bit', seconds, b, false); add('bit', seconds, b, true); }
  }
  add('on', 0.4 * stretch); add('off', 0.5);
  // (The dark step at the end is there for the lights to end on, not for the film: a person lowers the camera when
  // the lights go out, so the film is stopped as they do and need not hold this step at all: `spare`.)
  steps[steps.length - 1].spare = true;
  let at = 0;
  for (const s of steps) { s.at = at; at += s.seconds; if (options.color && !s.rgb) { s.rgb = s.lit.map((v) => (v ? 7 : 0)); } }
  return { parts, bits, steps, seconds: at, filmed: at - steps[steps.length - 1].seconds, color: !!options.color, mixed: options.mixed !== false, codes, back };
}

// How much a plan has to be stretched for a camera that gives a picture every `gap` seconds. The reader takes a
// step's pictures from 0.2 s after it begins (the lights answer late) until 0.06 s before it ends: that stretch of
// it has to hold two and a half frames, as the frames fall.
export function slowBy(gap) {
  return Math.min(2.5, Math.max(1, (0.26 + 2.5 * gap) / 0.45));
}

// ---------- a frame of film, as the reader takes it ----------
// From the red, green, blue (and a fourth value, unused) of every pixel, as a browser's canvas gives them: the
// frame's brightness and, for a film in colors, its colors packed as a camera packs them itself, the brightness
// of every pixel and two color values for every square of four (cb: how much bluer than bright, cr: how much
// redder, halved, about 128). That is one and a half values a pixel in place of four, which is what lets a phone
// hold a film of large pictures. Returns { lum } or { lum, cb, cr }.
export function packFrame(rgba, width, height, colors) {
  const N = width * height, lum = new Uint8Array(N);
  // (a pixel at a time as one number where the machine keeps red in its lowest part, which is every phone and
  // computer there is: about twice as quick, and this is done for every frame while the film is being taken)
  const whole = rgba.byteOffset % 4 === 0 && new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 ? new Uint32Array(rgba.buffer, rgba.byteOffset, N) : null;
  if (whole) { for (let i = 0; i < N; i++) { const p = whole[i]; lum[i] = ((p & 255) * 77 + ((p >>> 8) & 255) * 150 + ((p >>> 16) & 255) * 29) >> 8; } }
  else { for (let i = 0, p = 0; i < N; i++, p += 4) { lum[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8; } }
  if (!colors) { return { lum }; }
  const cw = (width + 1) >> 1, ch = (height + 1) >> 1, cb = new Uint8Array(cw * ch), cr = new Uint8Array(cw * ch);
  if (whole && width % 2 === 0 && height % 2 === 0) {
    for (let cy = 0, k = 0; cy < ch; cy++) {
      for (let cx = 0, i = 2 * cy * width; cx < cw; cx++, i += 2, k++) {
        const a = whole[i], b = whole[i + 1], c = whole[i + width], d = whole[i + width + 1], bright = lum[i] + lum[i + 1] + lum[i + width] + lum[i + width + 1];
        const blue = ((a >>> 16) & 255) + ((b >>> 16) & 255) + ((c >>> 16) & 255) + ((d >>> 16) & 255) - bright, red = (a & 255) + (b & 255) + (c & 255) + (d & 255) - bright;
        const vb = Math.round(blue / 8) + 128, vr = Math.round(red / 8) + 128;
        cb[k] = vb < 0 ? 0 : vb > 255 ? 255 : vb; cr[k] = vr < 0 ? 0 : vr > 255 ? 255 : vr;
      }
    }
    return { lum, cb, cr };
  }
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let blue = 0, red = 0, n = 0;
      for (let y = 2 * cy; y < Math.min(height, 2 * cy + 2); y++) {
        for (let x = 2 * cx; x < Math.min(width, 2 * cx + 2); x++) { const i = y * width + x; blue += rgba[4 * i + 2] - lum[i]; red += rgba[4 * i] - lum[i]; n++; }
      }
      cb[cy * cw + cx] = Math.max(0, Math.min(255, Math.round(blue / n / 2) + 128)); cr[cy * cw + cx] = Math.max(0, Math.min(255, Math.round(red / n / 2) + 128));
    }
  }
  return { lum, cb, cr };
}

// ---------- 2. reading one viewpoint's film ----------

function percentile(values, p) {
  if (!values.length) { return 0; }
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

// frames: [{ t: seconds, lum: Uint8Array or Float32Array of width * height brightness values, and for a plan in
// colors also its colors: rgb, a Uint8Array of 3 * width * height, red green blue for each pixel, or cb and cr as
// packFrame packs them }], in order of time,
// all filmed from one place. Returns { ok, problem, parts: [null or { id, x, y, weight, pixels, ax, ay }], seen,
// width, height, start, shake } with x, y in pixels of the frames.
export function readFilm(frames, width, height, plan, options = {}) {
  const N = width * height, F = frames.length, P = plan.parts;
  // trace: what the reader went by, step by step, for finding out afterwards why a film could not be read
  const trace = { frames: F, seconds: F ? +(frames[F - 1].t - frames[0].t).toFixed(2) : 0 };
  const fail = (problem, sync) => ({ ok: false, problem, parts: new Array(P).fill(null), seen: 0, width, height, sync, trace });
  if (F < 8) { return fail('The film is too short.'); }
  // -- which pixels swing, and how far: a pixel of the light swings far more than the film's grain does --
  const spread = new Float32Array(N);
  {
    const sum = new Float32Array(N);
    for (const f of frames) { const a = f.lum; for (let p = 0; p < N; p++) { const v = a[p]; sum[p] += v; spread[p] += v * v; } }
    for (let p = 0; p < N; p++) { const m = sum[p] / F; spread[p] = Math.sqrt(Math.max(0, spread[p] / F - m * m)); }
  }
  const sample = [];
  for (let p = 0; p < N; p += 5) { sample.push(spread[p]); }
  const grain = percentile(sample, 0.2), floor = Math.max(3 * grain, 0.1 * percentile(sample, 0.999), options.floor || 1.5);
  let live = [];
  for (let p = 0; p < N; p++) { if (spread[p] > floor) { live.push(p); } }
  trace.flashing = live.length;
  if (live.length < 3) { return fail('Nothing in the film flashes: the light is not in view, or it did not flash.'); }
  // -- line the film up with the steps: how bright the flashing pixels are together, against how much is lit --
  const shareAt = (s) => {
    if (s < 0 || s >= plan.seconds) { return 0; }
    let i = 0;
    while (i + 1 < plan.steps.length && plan.steps[i + 1].at <= s) { i++; }
    return plan.steps[i].share;
  };
  const first = frames[0].t, last = frames[F - 1].t;
  // Where in the film the code may begin. Anywhere it fits, if nothing is known. But whoever asked the lights to
  // flash knows when, near enough (options.expect, by the frames' clock): then only round there. That matters: the
  // code in colors is as bright in one step as in the next, so all that the film's brightness has to go by is the
  // white flashes at either end, and those have been taken for one another, most of a second out.
  // (How near: in the owner's 26 real passes that read, the lights began 0.02 to 0.27 s after they were told to,
  // 0.18 s as a rule, and never before. Every real pass that failed for the code "not being found" had been lined
  // up outside that, at the edge of the half second before to nine tenths after that was searched then.)
  // (The phone notes that moment when the server's answer reaches it. Over a slow connection the answer comes late,
  // and the code then began that much sooner than noted: so if nothing is found this near, it is looked for once
  // more from 0.7 s before to 0.9 s after: `widen`, below.)
  const told = typeof options.expect === 'number' && isFinite(options.expect), LAG = 0.18;
  let from = told ? options.expect - 0.15 : first - 0.5, to = told ? options.expect + 0.5 : last - plan.seconds + 0.8;
  trace.expected = told ? +(options.expect - first).toFixed(2) : null;
  // The start that makes a measure of each frame (how bright, or how much lit) follow the plan best: { start, best }.
  // level: take out of both whatever changes slowly (their own average over 1.2 s), so that it is the changes from
  // step to step that are matched. A camera's exposure creeping, and a hand moving a bright room across the
  // picture, change a frame's brightness slowly; the lights change it at once.
  const times = frames.map((f) => f.t);
  const levelled = (values) => {
    const out = new Float64Array(F);
    for (let j = 0, a = 0, b = 0, sum = 0; j < F; j++) {
      while (b < F && times[b] <= times[j] + 0.6) { sum += values[b++]; }
      while (times[a] < times[j] - 0.6) { sum -= values[a++]; }
      out[j] = values[j] - sum / (b - a);
    }
    return out;
  };
  const startBy = (values, level) => {
    const a = level ? levelled(values) : values, model = new Float64Array(F);
    const fit = (start) => {
      for (let j = 0; j < F; j++) { model[j] = shareAt(times[j] - start); }
      const b = level ? levelled(model) : model;
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let j = 0; j < F; j++) { sa += a[j]; sb += b[j]; saa += a[j] * a[j]; sbb += b[j] * b[j]; sab += a[j] * b[j]; }
      const va = saa - sa * sa / F, vb = sbb - sb * sb / F;
      return va > 1e-12 && vb > 1e-12 ? (sab - sa * sb / F) / Math.sqrt(va * vb) : -1;
    };
    let start = first, best = -2;
    for (let s = from; s <= to; s += 0.02) { const q = fit(s); if (q > best) { best = q; start = s; } }
    for (let s = start - 0.02; s <= start + 0.02; s += 0.004) { const q = fit(s); if (q > best) { best = q; start = s; } }
    return { start, best };
  };
  const swingers = new Map();                                     // (the pixels of a list that swing most, found once)
  const lineUp = (pixels, own, given) => {
    // (before the light's own pixels are known, those that swing most; after, a spread of all of them, so that a
    // hand wandering moves the light among them and not off them)
    if (!own && pixels.length > 6000 && !swingers.has(pixels)) { swingers.set(pixels, pixels.slice().sort((a, b) => spread[b] - spread[a]).slice(0, 6000)); }
    const some = pixels.length <= 6000 ? pixels : own ? pixels.filter((_, n) => n % Math.ceil(pixels.length / 6000) === 0) : swingers.get(pixels);
    // How much of the light is lit in each frame: the share of its pixels that are bright, by that frame's own
    // measure of bright. (Not how bright the picture is: a phone turns its exposure down when the light comes on and
    // up when it goes off, most of all when the light fills the picture, and brightness then follows the steps poorly.)
    const glow = new Float64Array(F), peak = new Float64Array(F), values = new Float64Array(some.length);
    for (let j = 0; j < F; j++) {
      const a = frames[j].lum;
      for (let n = 0; n < some.length; n++) { values[n] = a[some[n]]; }
      peak[j] = percentile(values, 0.97);
    }
    const fullest = percentile(peak, 0.9), darkest = percentile(peak, 0.03);
    for (let j = 0; j < F; j++) {
      const a = frames[j].lum;
      if (!own) {                                                  // before the light's own pixels are known (a television may
        let sum = 0;                                               // be among these): plain brightness, which evens such things out
        for (const q of some) { sum += a[q]; }
        glow[j] = sum / some.length;
        continue;
      }
      if (peak[j] < darkest + 0.3 * (fullest - darkest)) { continue; }     // nothing lit in this frame
      const bar = darkest + 0.5 * (peak[j] - darkest);
      let lit = 0;
      for (const q of some) { if (a[q] > bar) { lit++; } }
      glow[j] = lit / some.length;
    }
    const dark = percentile(glow, 0.04), bright = percentile(glow, 0.96);
    if (bright - dark < 1e-6 && !given) { return null; }
    const fit = (start) => {
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let j = 0; j < F; j++) {
        const a = (glow[j] - dark) / (bright - dark), b = shareAt(frames[j].t - start);
        sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
      const va = saa - sa * sa / F, vb = sbb - sb * sb / F;
      return va > 0 && vb > 0 ? (sab - sa * sb / F) / Math.sqrt(va * vb) : -1;
    };
    let start = first, best = -2;
    if (given) { start = given.start; best = given.best; }           // (the start is known: only the frames of each step are wanted)
    else {
      for (let s = from; s <= to; s += 0.02) { const q = fit(s); if (q > best) { best = q; start = s; } }
      for (let s = start - 0.02; s <= start + 0.02; s += 0.004) { const q = fit(s); if (q > best) { best = q; start = s; } }
    }
    // The frames that show each step settled. A light answers a little late, now and then a good deal late, so only
    // the later part of a step is taken (by the clock: a wandering hand makes the picture jump as much as a change
    // of step does, so the jumps cannot be trusted to tell where a step begins).
    const late = options.late || 0.2, early = 0.06;
    const settled = plan.steps.map((s) => {
      const from = start + s.at + Math.min(late, 0.5 * s.seconds), to = start + s.at + s.seconds - early;
      let list = [];
      for (let j = 0; j < F; j++) { if (frames[j].t >= from && frames[j].t <= to) { list.push(j); } }
      if (!list.length) {                                          // none in that stretch (a slow camera): the nearest to its middle
        let at = -1, near = 0.5 * s.seconds;
        for (let j = 0; j < F; j++) { const d = Math.abs(frames[j].t - (from + to) / 2); if (d < near) { near = d; at = j; } }
        if (at >= 0) { list.push(at); }
      }
      if (list.length >= 4) {
        // a frame that is not like the others of its step (it still shows the step before) is left out: each frame
        // against the middle of them all, at a few hundred of the flashing pixels
        const few = some.length > 500 ? some.filter((_, n) => n % Math.ceil(some.length / 500) === 0) : some;
        const middle = few.map((q) => percentile(list.map((j) => frames[j].lum[q]), 0.5));
        const apart = list.map((j) => { let d = 0; for (let n = 0; n < few.length; n++) { d += Math.abs(frames[j].lum[few[n]] - middle[n]); } return d / few.length; });
        const usual = percentile(apart, 0.5), kept = list.filter((_, n) => apart[n] <= 2.5 * usual + 1);
        if (kept.length >= 2) { list = kept; }
      }
      const most = options.perStep || 6;                           // a few, spread over the step
      return list.length <= most ? list : Array.from({ length: most }, (_, n) => list[Math.round(n * (list.length - 1) / (most - 1))]);
    });
    return { start, best, settled };
  };
  const onSteps = plan.steps.map((s, i) => i).filter((i) => plan.steps[i].kind === 'on');
  const offSteps = plan.steps.map((s, i) => i).filter((i) => plan.steps[i].kind === 'off');
  const lost = 'The flashing code was not found in the film. Film the whole of it, from before it starts until after it ends.';
  // (a step with no frame to show it means the film does not hold the whole code; the spare step may be missing)
  const holes = (settled) => settled.some((l, i) => !l.length && !plan.steps[i].spare);
  // -- the first lining up --
  // Three ways of saying where the code begins, each good where another is not, tried in turn until one of them
  // shows the light's own pixels (below):
  //   - how bright the whole picture is, frame by frame, its slow changes taken out. In a lit room this is far the
  //     surest: every one of the owner's real passes that failed for the code "not being found" has the code
  //     plainly in it, 0.14 to 0.28 s after it was told (tools/mapper/README.md).
  //   - how bright the pixels that swing most are. The surest in the dark, where the lights are all that changes;
  //     in a lit room a moving hand makes the edges of things swing as much, and it is those it follows.
  //   - told when the code was asked for and nothing else: as late after that as lights usually are.
  const whole = new Float64Array(F);
  {
    let stride = Math.max(1, Math.floor(N / 9000));
    if (stride > 1 && width % stride === 0) { stride++; }            // (not straight down the picture's columns)
    for (let j = 0; j < F; j++) { const a = frames[j].lum; let sum = 0, n = 0; for (let q = 0; q < N; q += stride) { sum += a[q]; n++; } whole[j] = sum / n; }
  }
  const everyLive = live;
  // (the ways there are, within `from` and `to` as they stand; `but`: starts already tried, not to be offered again)
  const waysNow = (but, guess) => {
    const list = [];
    const offer = (name, found) => { if (found && isFinite(found.start) && ![...but, ...list].some((w) => Math.abs(w.start - found.start) < 0.07)) { list.push({ name, ...found }); } };
    const byWhole = startBy(whole, true), bySwing = lineUp(everyLive), least = told ? 0.1 : 0.3;
    const two = [['whole', byWhole], ['swing', bySwing ? { start: bySwing.start, best: bySwing.best } : null]].filter(([, w]) => w && w.best >= least).sort((x, y) => y[1].best - x[1].best);
    for (const [name, found] of two) { offer(name, found); }
    if (told && guess) { offer('told', { start: options.expect + LAG, best: 0 }); }
    return list;
  };
  let ways = waysNow([], true);
  const said = (list) => list.map((w) => [w.name, +(w.start - first).toFixed(2), +w.best.toFixed(3)]);
  trace.ways = said(ways);
  if (!ways.length) { return fail(lost, 0); }
  // -- a hand-held camera wanders: slide each frame back onto the first all-on picture --
  // Whatever is lit in a step is lit in the all-on picture too. So a frame is slid to where none of its light falls
  // where the all-on picture is dark. (Often several slides do that equally well: along a straight run of lights the
  // picture looks the same wherever it is slid, and a grid of dots fits itself again a whole dot along. A hand moves
  // smoothly, so of those the one nearest the frame before's is taken.)
  let key, line = null;
  const dim = new Float32Array(N);
  // (The reader was made on pictures some 500 to 640 pixels long. In a larger one everything is that many times
  // larger in pixels, a hand's wandering too: `hop` is how many. A slide is first looked for hop by hop, as far as
  // before in terms of the picture, and then put right to the pixel.)
  const hop = Math.max(1, Math.round(Math.max(width, height) / 640));
  const reach = options.shake === undefined ? 8 : options.shake;
  // A hand does not only tremble about one spot: over a film it sinks or swings on, and ends many times further
  // from where it began than it ever moves between one frame and the next. So each frame is looked for round
  // where the frame before it was found (options.follow, false to look round the start as at first), as far in
  // all as `far`: a sixth of the picture.
  const follow = options.follow !== false, far = options.far === undefined ? Math.round(Math.max(width, height) / 6) : options.far;
  let watch = live, fullGlow = 1;
  // How much light each pixel may show: what the all-on picture shows there and a little more, and anywhere on the
  // light itself (where that picture is a quarter as bright as its brightest) at least half of full. Without that
  // floor a slide towards the brighter end of the light would always look a little better than the true one.
  const lit = new Float32Array(N);
  const shiftOf = new Map();
  const side = 2 * reach + 1, spill = new Float64Array(side * side);
  const slide = (lum, from) => {
    if (!reach) { return [0, 0]; }
    const bright = [], glows = [];
    for (const q of watch) { const e = lum[q] - dim[q]; if (e > 3 * grain) { bright.push(q, e); glows.push(e); } }
    if (!glows.length) { return from; }
    const level = Math.min(1.6, Math.max(0.6, fullGlow / (percentile(glows, 0.95) || 1)));
    let total = 0;
    for (let n = 1; n < bright.length; n += 2) { bright[n] *= level; total += bright[n]; }
    let least = Infinity;
    const spilt = (sx, sy) => {                                    // how much light falls where there should be none, slid so
      let over = 0;
      for (let n = 0; n < bright.length; n += 2) {
        const q = bright[n], x = q % width - sx, y = (q / width | 0) - sy;
        const allowed = x >= 0 && x < width && y >= 0 && y < height ? lit[y * width + x] : 0;
        if (bright[n + 1] > allowed) { over += bright[n + 1] - allowed; }
      }
      return over;
    };
    const cx = follow ? Math.round(from[0]) : 0, cy = follow ? Math.round(from[1]) : 0;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const sx = cx + dx * hop, sy = cy + dy * hop, over = Math.abs(sx) > far || Math.abs(sy) > far ? Infinity : spilt(sx, sy);
        spill[(dy + reach) * side + dx + reach] = over;
        if (over < least) { least = over; }
      }
    }
    let bx = cx, by = cy, small = Infinity, x0 = reach, x1 = -reach, y0 = reach, y1 = -reach;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (!(spill[(dy + reach) * side + dx + reach] <= least + 0.002 * total)) { continue; }
        const off = (cx + dx * hop - from[0]) ** 2 + (cy + dy * hop - from[1]) ** 2;
        if (off < small) { small = off; bx = cx + dx * hop; by = cy + dy * hop; }
        x0 = Math.min(x0, dx); x1 = Math.max(x1, dx); y0 = Math.min(y0, dy); y1 = Math.max(y1, dy);
      }
    }
    // (loose: slides far apart fit equally well, as when all that is lit lies along one straight line, so this frame
    // cannot say how it was slid along that line)
    const loose = Math.max(x1 - x0, y1 - y0) > 4;
    if (hop > 1) {                                                 // to the pixel, round where the hops put it
      let best = Infinity, fx = bx, fy = by;
      for (let dy = by - hop + 1; dy < by + hop; dy++) {
        for (let dx = bx - hop + 1; dx < bx + hop; dx++) {
          const over = spilt(dx, dy) * (1 + 1e-4 * ((dx - bx) ** 2 + (dy - by) ** 2));
          if (over < best) { best = over; fx = dx; fy = dy; }
        }
      }
      bx = fx; by = fy;
    }
    return [bx, by, loose];
  };
  let known = [];
  const steady = (settled) => {                                   // works out the slide of every frame that shows something lit
    const todo = [];
    for (let i = 0; i < plan.steps.length; i++) { if (plan.steps[i].kind !== 'off') { for (const j of settled[i]) { if (!shiftOf.has(j)) { todo.push(j); } } } }
    for (const j of todo.sort((a, b) => a - b)) {                  // in order of time, each from where the one before was
      let before = -1;
      for (const k of shiftOf.keys()) { if (k < j && k > before) { before = k; } }
      shiftOf.set(j, slide(frames[j].lum, before >= 0 ? shiftOf.get(before) : [0, 0]));
    }
    // A frame that could not say how it was slid takes its slide from the frames either side of it in time that
    // could, as a dark frame does; unless most frames are like that (a light that is one straight line), when
    // each keeps what it found.
    const loose = [...shiftOf].filter(([, s]) => s[2]).map(([j]) => j);
    if (loose.length && loose.length < 0.5 * shiftOf.size) { for (const j of loose) { shiftOf.delete(j); } }
    known = [...shiftOf.keys()].sort((a, b) => a - b);
  };
  const shift = (j) => {                                          // a dark frame: as its neighbors in time were slid
    if (shiftOf.has(j)) { return shiftOf.get(j); }
    let before = -1, after = -1;
    for (const k of known) { if (k < j) { before = k; } else if (after < 0) { after = k; } }
    const a = before >= 0 ? shiftOf.get(before) : shiftOf.get(after), b = after >= 0 ? shiftOf.get(after) : a;
    if (!a) { return [0, 0]; }
    const mix = before >= 0 && after >= 0 ? (j - before) / (after - before) : 0;
    return [Math.round(a[0] + (b[0] - a[0]) * mix), Math.round(a[1] + (b[1] - a[1]) * mix)];
  };
  const pictureOf = (pixels, list) => {                           // a step's frames, steadied and averaged, at these pixels
    const sum = new Float32Array(pixels.length);
    for (const j of list) {
      const [dx, dy] = shift(j), a = frames[j].lum;
      for (let n = 0; n < pixels.length; n++) {
        const q = pixels[n], x = Math.min(width - 1, Math.max(0, q % width + dx)), y = Math.min(height - 1, Math.max(0, (q / width | 0) + dy));
        sum[n] += a[y * width + x];
      }
    }
    for (let n = 0; n < sum.length; n++) { sum[n] /= list.length || 1; }
    return sum;
  };
  // One way's start put to the test: the frames steadied by it, and the light's own pixels looked for, which are on
  // in every all-on step and off in every all-off one (in the steadied film). A television, a passing car, another
  // set of lights and the edges of things in a lit room are not; nor is anything at all when the start is wrong.
  // Then the film is lined up again on those pixels alone. Returns { own, line } or null.
  const tryWay = (way) => {
    live = everyLive; shiftOf.clear(); known = []; line = null;
    const rough = lineUp(everyLive, false, way);
    if (!rough || holes(rough.settled)) { return null; }
    key = frames[rough.settled[onSteps[0]][rough.settled[onSteps[0]].length >> 1]].lum;
    dim.fill(0);
    { let n = 0; for (const i of offSteps) { for (const j of rough.settled[i]) { const a = frames[j].lum; for (let q = 0; q < N; q++) { dim[q] += a[q]; } n++; } } for (let q = 0; q < N; q++) { dim[q] /= n || 1; } }
    watch = everyLive.length > 7000 ? everyLive.filter((_, i) => i % Math.ceil(everyLive.length / 7000) === 0) : everyLive;
    // (how bright the light's brightest pixels are in the all-on picture: a frame with little lit is exposed brighter
    // by the camera, and is brought to this level before it is compared)
    fullGlow = percentile(watch.map((q) => key[q] - dim[q]).filter((e) => e > 3 * grain), 0.95) || 1;
    for (let q = 0; q < N; q++) { const e = Math.max(0, key[q] - dim[q]); lit[q] = Math.max(1.35 * e, e > 0.25 * fullGlow ? 0.5 * fullGlow : 0) + 3 * grain; }
    steady(rough.settled);
    const shown = (i) => rough.settled[i].length > 0;
    const on = onSteps.filter(shown).map((i) => pictureOf(everyLive, rough.settled[i])), off = offSteps.filter(shown).map((i) => pictureOf(everyLive, rough.settled[i])), own = [];
    for (let n = 0; n < everyLive.length; n++) {
      let lowOn = 1e9, highOn = -1e9, lowOff = 1e9, highOff = -1e9;
      for (const a of on) { lowOn = Math.min(lowOn, a[n]); highOn = Math.max(highOn, a[n]); }
      for (const a of off) { lowOff = Math.min(lowOff, a[n]); highOff = Math.max(highOff, a[n]); }
      if (highOn - lowOff > 3 * grain && lowOn - highOff > 0.45 * (highOn - lowOff)) { own.push(everyLive[n]); }
    }
    if (own.length < 3) { return { own: own.length, line: null }; }
    live = own;
    // by how much of the light is lit, or by how bright it is: whichever follows the steps better in this film
    const byShare = lineUp(live, true), byGlow = lineUp(live, false);
    return { own: own.length, line: byShare && (!byGlow || byShare.best >= byGlow.best) ? byShare : byGlow };
  };
  // (How well the film follows the code is a poor measure of how well it can be read: a real film, hand-held in a
  // lit room, that read 374 lights of 600 scored 0.65, while a film with a piece of the code missing scores 0.1
  // or below. So the bar is between those, not at the 0.7 it was first set at on pretend films.)
  const bar = options.sync === undefined ? 0.45 : options.sync;
  const sound = (got) => !!got && !!got.line && got.line.best >= bar && !holes(got.line.settled);
  {
    // The first way that is plainly right is taken: it shows plenty of the light's own pixels (one in a hundred of
    // the flashing ones or more), and the film, lined up again on those, follows the code well (0.6 or better).
    // (In the real passes a right start showed 2,700 to 142,000 of them, three in a hundred as a rule, and followed
    // the code at 0.57 to 0.97; a wrong one showed 1 to 97. On pretend films a start one step out has shown six in
    // a thousand and followed the code at 0.49: enough to pass for right, were it not asked for more.) Failing
    // that, every way is tried, further off as well if the start was told, and the one that showed most is taken,
    // if it will do at all.
    let chosen = null, spare = null;
    trace.tried = [];
    const tryAll = (list) => {
      for (const way of list) {
        const got = tryWay(way);
        trace.tried.push([way.name, got ? got.own : null, got && got.line ? +got.line.best.toFixed(3) : null]);
        // (...and not when the film lines up best at the very edge of where it was looked for: the code then most
        // likely began beyond that edge)
        const atEdge = told && (got && got.line ? got.line.start < from + 0.03 || got.line.start > to - 0.03 : false);
        if (sound(got) && got.own >= 0.01 * everyLive.length && got.line.best >= 0.6 && !atEdge) { chosen = { way, got }; return; }
        if (sound(got) && (!spare || got.own > spare.got.own)) { spare = { way, got }; }
        if (!spare && got && !trace.own) { trace.own = got.own; }
      }
    };
    tryAll(ways);
    if (!chosen && told) {
      // Nothing near when it was told showed the light's own pixels plainly: looked for once more, further off.
      const narrow = ways;
      from = options.expect - 0.7; to = options.expect + 0.9;
      ways = waysNow(narrow, false);
      trace.widened = said(ways);
      tryAll(ways);
    }
    if (!chosen && spare) { chosen = { way: spare.way, got: tryWay(spare.way) }; }
    if (!chosen || !sound(chosen.got)) { return fail(lost, chosen && chosen.got && chosen.got.line ? chosen.got.line.best : 0); }
    line = chosen.got.line;
    trace.way = chosen.way.name; trace.first = +chosen.way.best.toFixed(3); trace.began = +(chosen.way.start - first).toFixed(2); trace.own = chosen.got.own;
  }
  trace.second = +line.best.toFixed(3);
  const { start, settled } = line;
  steady(settled);
  let shake = 0;
  for (const s of shiftOf.values()) { shake = Math.max(shake, Math.abs(s[0]), Math.abs(s[1])); }
  // -- every step's picture, steadied and averaged, at the light's pixels --
  const L = live.length;
  const picture = plan.steps.map((s, i) => pictureOf(live, settled[i]));
  // -- how unsteady a pixel is when nothing changes: what a real difference has to beat --
  let noise = 0;
  { let n = 0; for (const i of offSteps) { const l = settled[i]; for (let k = 1; k < l.length; k++) { const a = frames[l[k]].lum, b = frames[l[k - 1]].lum; for (let m = 0; m < L; m += 3) { noise += Math.abs(a[live[m]] - b[live[m]]); n++; } } } noise = n ? noise / n / 1.128 : 1; }
  // -- each pixel's number, and how sure it is --
  const label = new Int32Array(N).fill(-1), weight = new Float32Array(N);
  const strength = new Float32Array(L), sure = new Float32Array(L), which = new Int32Array(L).fill(-1);
  {
    const pairs = [], inColors = !!plan.color && !!(frames[0].rgb || frames[0].cb);
    // In colors, each step and its opposite are compared color by color: a step carries a bit in each. A camera
    // does not see the three colors equally (and a light is not equally bright in them), so how far apart a pixel's
    // two readings are is measured against how far that pixel swings in that color between all on and all off.
    const swing = [];
    if (inColors) {
      const colorOf = (list, c) => {                                // a step's frames, steadied and averaged, in one color
        const sum = new Float32Array(L);
        for (const j of list) {
          const [dx, dy] = shift(j), f = frames[j], a = f.rgb, cw = (width + 1) >> 1;
          for (let n = 0; n < L; n++) {
            const q = live[n], x = Math.min(width - 1, Math.max(0, q % width + dx)), y = Math.min(height - 1, Math.max(0, (q / width | 0) + dy)), i = y * width + x;
            if (a) { sum[n] += a[3 * i + c]; continue; }
            // (packed colors: see packFrame)
            const bright = f.lum[i], k = (y >> 1) * cw + (x >> 1), red = bright + 2 * (f.cr[k] - 128), blue = bright + 2 * (f.cb[k] - 128);
            sum[n] += c === 0 ? red : c === 2 ? blue : (256 * bright - 77 * red - 29 * blue) / 150;
          }
        }
        for (let n = 0; n < L; n++) { sum[n] /= list.length; }
        return sum;
      };
      for (let c = 0; c < 3; c++) { const on = colorOf(settled[onSteps[0]], c), off = colorOf(settled[offSteps[0]], c); swing.push(on.map((v, n) => v - off[n])); }
      for (let i = 0; i < plan.steps.length; i++) {
        const step = plan.steps[i];
        if (step.kind !== 'bit' || step.inverse) { continue; }
        for (let c = 0; c < 3; c++) { if (step.bits[c] >= 0) { pairs.push([colorOf(settled[i], c), colorOf(settled[i + 1], c), step.bits[c], c]); } }
      }
    } else {
      for (let i = 0; i < plan.steps.length; i++) { if (plan.steps[i].kind === 'bit' && !plan.steps[i].inverse) { pairs.push([picture[i], picture[i + 1], plan.steps[i].bit]); } }
    }
    const gaps = new Float64Array(pairs.length), fair = new Float64Array(pairs.length);
    for (let n = 0; n < L; n++) {
      let code = 0, least = 1e9;
      const full = inColors ? Math.max(swing[0][n], swing[1][n], swing[2][n]) : 0;
      for (let b = 0; b < pairs.length; b++) {
        const d = pairs[b][0][n] - pairs[b][1][n];
        if (d > 0) { code |= 1 << pairs[b][2]; }
        gaps[b] = Math.abs(d);
        // (a color the pixel hardly swings in at all, burnt out to white or not seen, is measured against a
        // quarter of its best color's swing: it then counts as an unsure bit, which is what it is)
        fair[b] = inColors ? gaps[b] / Math.max(swing[pairs[b][3]][n], 0.25 * full, 1) : gaps[b];
        if (fair[b] < least) { least = fair[b]; }
      }
      const usual = percentile(gaps, 0.5), usualFair = inColors ? percentile(fair, 0.5) : usual;
      strength[n] = usual; sure[n] = usualFair > 0 ? least / usualFair : 0;
      const k = plan.back ? plan.back[code] : ungray(code);
      which[n] = k < P ? k : -1;
    }
  }
  const strong = percentile(strength, 0.98);
  const least = Math.max((options.noise || 5) * noise / Math.sqrt(Math.max(1, settled[settled.length >> 1].length)), 0.05 * strong);
  const stages = { live: L, strong: 0, sure: 0, numbers: 0 };     // (for options.tell: where pixels and parts are lost)
  const sureFrom = options.sureFrom === undefined ? 0.05 : options.sureFrom;
  for (let n = 0; n < L; n++) {
    if (which[n] < 0 || strength[n] < least) { continue; }
    stages.strong++;
    const s = Math.min(1, Math.max(0, (sure[n] - sureFrom) / 0.5));
    if (s <= 0) { continue; }
    stages.sure++;
    label[live[n]] = which[n]; weight[live[n]] = strength[n] * s;
  }
  stages.numbers = new Set(label).size - 1;
  // -- pixels of one number that touch are one patch; a part is its heaviest patch and any others close by --
  // (Only a number's brighter pixels count: the faint ones are glare round an LED, or its reflection in wet ground
  // or a window, and would join an LED to its own reflection in one patch.)
  const brightest = new Float32Array(P);
  for (const q of live) { if (label[q] >= 0 && weight[q] > brightest[label[q]]) { brightest[label[q]] = weight[q]; } }
  for (const q of live) { if (label[q] >= 0 && weight[q] < 0.45 * brightest[label[q]]) { label[q] = -1; weight[q] = 0; } }
  const patches = Array.from({ length: P }, () => []);
  const seenAt = new Uint8Array(N), stack = [];
  for (const p0 of live) {
    if (label[p0] < 0 || seenAt[p0]) { continue; }
    const id = label[p0];
    let w = 0, wx = 0, wy = 0, n = 0, xx = 0, yy = 0, xy = 0, peak = 0;
    stack.push(p0); seenAt[p0] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % width, y = p / width | 0, v = weight[p];
      w += v; wx += v * x; wy += v * y; xx += v * x * x; yy += v * y * y; xy += v * x * y; n++;
      if (v > peak) { peak = v; }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const qx = x + dx, qy = y + dy;
          if (qx < 0 || qx >= width || qy < 0 || qy >= height) { continue; }
          const q = qy * width + qx;
          if (!seenAt[q] && label[q] === id) { seenAt[q] = 1; stack.push(q); }
        }
      }
    }
    patches[id].push({ w, wx, wy, xx, yy, xy, n, peak });
  }
  // A part's LEDs may show as dots apart from one another (a drop of a curtain is 26 of them), so its patches are
  // gathered into clusters: patches no further apart than a few times the usual gap between them. The heaviest
  // cluster is the part; a lighter one elsewhere is a reflection of it, or a stray glint.
  const at = (c) => [c.wx / c.w, c.wy / c.w];
  const widest = 0.2 * Math.max(width, height);
  const clusters = patches.map((every) => {
    // (only patches about as bright, at their brightest, as the brightest of them: fainter ones are glare round an
    // LED, or its reflection in wet ground or a window, which is larger but duller)
    const top = every.reduce((m, c) => Math.max(m, c.peak), 0), list = every.filter((c) => c.peak >= 0.6 * top);
    if (list.length < 2) { return list.slice(); }
    const where = list.map(at), gap = (i, j) => Math.hypot(where[i][0] - where[j][0], where[i][1] - where[j][1]);
    const nearest = where.map((_, i) => { let d = Infinity; for (let j = 0; j < where.length; j++) { if (j !== i) { d = Math.min(d, gap(i, j)); } } return d; });
    const link = Math.min(widest, Math.max(6 * hop, 2.5 * percentile(nearest, 0.5)));
    const group = list.map((_, i) => i), root = (i) => { while (group[i] !== i) { group[i] = group[group[i]]; i = group[i]; } return i; };
    for (let i = 0; i < list.length; i++) { for (let j = i + 1; j < list.length; j++) { if (gap(i, j) <= link) { group[root(i)] = root(j); } } }
    const merged = new Map();
    list.forEach((c, i) => {
      const g = root(i), m = merged.get(g) || merged.set(g, { w: 0, wx: 0, wy: 0, xx: 0, yy: 0, xy: 0, n: 0, peak: 0 }).get(g);
      m.peak = Math.max(m.peak, c.peak); m.w += c.w; m.wx += c.wx; m.wy += c.wy; m.xx += c.xx; m.yy += c.yy; m.xy += c.xy; m.n += c.n;
    });
    return [...merged.values()].sort((a, b) => b.w - a.w);
  });
  const main = clusters.map((list) => list[0] || null);
  const strides = [];
  for (let k = 1; k < P; k++) { if (main[k] && main[k - 1]) { const a = at(main[k]), b = at(main[k - 1]); strides.push(Math.hypot(a[0] - b[0], a[1] - b[1])); } }
  const stride = Math.max(4 * hop, percentile(strides, 0.5) || 0);
  // A part sits near its neighbors along the wire. One whose heaviest patch is far from both of them (a reflection,
  // or something else in the room that happened to flicker like it) takes a patch that is near them instead, if it
  // has one, and otherwise is left out, to be placed between its neighbors.
  const strays = [];
  for (let k = 0; k < P; k++) {
    if (!main[k]) { continue; }
    const near = [];
    for (let a = k - 1; a >= Math.max(0, k - 3); a--) { if (main[a]) { near.push([...at(main[a]), k - a]); break; } }
    for (let b = k + 1; b <= Math.min(P - 1, k + 3); b++) { if (main[b]) { near.push([...at(main[b]), b - k]); break; } }
    if (!near.length) { continue; }
    const off = ([x, y]) => Math.min(...near.map(([nx, ny, gap]) => Math.hypot(x - nx, y - ny) / gap));
    if (off(at(main[k])) <= 6 * stride) { continue; }
    let other = null;
    for (const c of clusters[k]) { if (c !== main[k] && c.w >= 0.1 * main[k].w && off(at(c)) <= 6 * stride && (!other || c.w > other.w)) { other = c; } }
    strays.push([k, other]);
  }
  for (const [k, other] of strays) { main[k] = other; }
  const out = new Array(P).fill(null);
  for (let k = 0; k < P; k++) {
    if (!main[k]) { continue; }
    const { w, wx, wy, xx, yy, xy, n } = main[k];
    const x = wx / w, y = wy / w, a = xx / w - x * x, b = yy / w - y * y, c = xy / w - x * y;
    const turn = 0.5 * Math.atan2(2 * c, a - b), long = Math.sqrt(Math.max(0, (a + b) / 2 + Math.hypot((a - b) / 2, c)));
    out[k] = { id: k, x, y, weight: w, pixels: n, ax: Math.cos(turn) * long, ay: Math.sin(turn) * long };
  }
  const usual = percentile(out.filter(Boolean).map((o) => o.weight), 0.75);
  let seen = 0;
  stages.patched = out.filter(Boolean).length;
  for (let k = 0; k < P; k++) { if (out[k] && out[k].weight < (options.faint === undefined ? 0.02 : options.faint) * usual) { out[k] = null; } if (out[k]) { seen++; } }
  trace.shake = shake; trace.numbers = stages.numbers; trace.patched = stages.patched; trace.seen = seen;
  if (!seen) { return fail('The flashing was seen, but no part of the light could be told from the rest. Move closer, or steady the camera.'); }
  // (options.tell: also how each frame was slid and which frames stood for each step, for tools/mapper/look.mjs)
  return { ok: true, problem: '', parts: out, seen, width, height, start, shake, noise, sync: line.best, strays: strays.length,
    trace, slides: options.tell ? [...shiftOf] : undefined, settled: options.tell ? settled : undefined, stages: options.tell ? stages : undefined };
}

// ---------- 3. from pictures to LED Studio's map ----------

// Places for parts that were not found: between their neighbors along the wire, which is where they must be.
export function fillGaps(points, count) {
  const out = points.slice();
  let before = -1;
  for (let k = 0; k <= count; k++) {
    if (k < count && !out[k]) { continue; }
    for (let j = before + 1; j < k; j++) {
      const a = before >= 0 ? out[before] : out[k], b = k < count ? out[k] : out[before];
      if (!a || !b) { continue; }
      const mix = before >= 0 && k < count ? (j - before) / (k - before) : 0;
      out[j] = a.map((v, i) => v + (b[i] - v) * mix);
    }
    before = k;
  }
  return out;
}

// points: [[x, up, front] or null] in any measure: x to the right and front towards whoever looks at the light from
// its front, up being up. Returns { coords, tall, found }: LED Studio's map (x and z from -1 to 1 across the
// widest, up from 0 to 1) and how tall to draw it for its real proportions.
// (In LED Studio's maps depth grows away from the viewer: a light at the front has the smaller z. So front is
// turned round here. Left as it comes, the map is drawn as a mirror image of the lights.)
export function toLayout(points) {
  const count = points.length, found = points.filter(Boolean).length;
  const all = fillGaps(points, count).map((p) => p || [0, 0, 0]);
  const span = (i) => { let lo = Infinity, hi = -Infinity; for (const p of all) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; };
  const [x0, x1] = span(0), [y0, y1] = span(1), [z0, z1] = span(2);
  const high = (y1 - y0) || 1, half = Math.max(x1 - x0, z1 - z0) / 2 || high;
  const coords = [];
  for (const p of all) { coords.push(+((p[0] - (x0 + x1) / 2) / half).toFixed(5), +((p[1] - y0) / high).toFixed(5), +(((z0 + z1) / 2 - p[2]) / half).toFixed(5) || 0); }
  return { coords, tall: +Math.min(6, Math.max(0.02, high / half)).toFixed(4), found };
}

// One viewpoint: the light as the camera saw it, flat.
export function flatMap(view) {
  return toLayout(view.parts.map((p) => (p ? [p.x, -p.y, 0] : null)));
}

// ---------- several films, one flat map ----------
//
// A light of an odd shape, or one partly behind something, does not show all of itself from any one place. So a
// flat map can be put together from several films ("passes"), each from wherever shows what the others missed.
// The first film's picture is the map. A part it found stays where it found it, whatever later films say. A later
// film adds only the parts not yet placed: the parts it shares with the map say how its picture lies against the
// map's, and its new parts are carried across by that. In two steps: first the one squeeze and tilt that best lays
// the film's picture on the map's (lay), which is all there is to it for a flat light seen from two places; then,
// part by part, what the shared parts nearest in the picture are still off by (carry), since many a light is not
// flat.
//
// views: what readFilm gave, in the order filmed. Returns { parts: [null or { id, x, y, pass }] in the first film's
// picture (pass: which film placed it), seen, added: how many parts each film placed, loose: the films that share
// too few parts with the rest to be laid against them, width, height }.
export function stackViews(views, options = {}) {
  const P = Math.max(...views.map((v) => v.parts.length)), power = options.power || 1.5, least = options.least || 4;
  const placed = new Array(P).fill(null), pass = new Array(P).fill(-1), added = views.map(() => 0), tied = views.map(() => false);
  views[0].parts.forEach((p, k) => { if (p) { placed[k] = [p.x, p.y]; pass[k] = 0; added[0]++; } });
  tied[0] = true;
  for (let moved = true; moved;) {                                  // (a film that shares nothing with the map yet may, once another has been added)
    moved = false;
    views.forEach((view, v) => {
      if (tied[v]) { return; }
      const pairs = [], fresh = [];
      view.parts.forEach((p, k) => { if (p) { (placed[k] ? pairs : fresh).push({ k, a: [p.x, p.y], b: placed[k], w: 1 }); } });
      if (pairs.length < least) { return; }
      const across = lay(pairs, Math.max(view.width, view.height), options);
      for (const p of pairs) { p.a = across(p.a); }
      for (const p of fresh) { p.a = across(p.a); }
      // how far apart the shared parts lie in this picture: the measure of "near"
      const nearest = pairs.map((p, i) => { let best = Infinity; pairs.forEach((q, j) => { if (j !== i) { best = Math.min(best, Math.hypot(p.a[0] - q.a[0], p.a[1] - q.a[1])); } }); return best; });
      const reach = (options.reach || 2) * Math.max(1, percentile(nearest, 0.5));
      // a shared part that the others would have put somewhere else was misread in one film or the other: left out
      const off = pairs.map((p, i) => { const q = carry(pairs, p.a, reach, power, i); return Math.hypot(q[0] - p.b[0], q[1] - p.b[1]); });
      const fair = Math.max(5 * percentile(off, 0.5), 0.012 * Math.max(view.width, view.height));
      pairs.forEach((p, i) => { if (off[i] > fair) { p.w = 0; } });
      if (pairs.filter((p) => p.w).length < least) { return; }
      for (const f of fresh) { placed[f.k] = carry(pairs, f.a, reach, power, -1); pass[f.k] = v; added[v]++; }
      tied[v] = moved = true;
    });
  }
  return { parts: placed.map((p, k) => (p ? { id: k, x: p[0], y: p[1], pass: pass[k] } : null)), seen: placed.filter(Boolean).length, added,
    loose: tied.map((t, v) => (t ? -1 : v)).filter((v) => v >= 0), width: views[0].width, height: views[0].height };
}

// The squeeze and tilt that best lays the pairs' a on their b: what two pictures of a flat thing differ by. Where
// the pairs cannot say (too few, or all along one line) it stays as near a plain turn, size and slide as they allow.
// Returns the function that takes a point across.
function lay(pairs, long, options = {}) {
  const n = pairs.length, mid = (key, i) => pairs.reduce((sum, p) => sum + p[key][i], 0) / n;
  const ma = [mid('a', 0), mid('a', 1)], mb = [mid('b', 0), mid('b', 1)];
  const size = (key, m) => Math.sqrt(pairs.reduce((sum, p) => sum + (p[key][0] - m[0]) ** 2 + (p[key][1] - m[1]) ** 2, 0) / n) || 1;
  const sa = size('a', ma), sb = size('b', mb);
  const pts = pairs.map((p) => [(p.a[0] - ma[0]) / sa, (p.a[1] - ma[1]) / sa, (p.b[0] - mb[0]) / sb, (p.b[1] - mb[1]) / sb]);
  let re = 0, im = 0, all = 0;                                       // the plain turn, size and slide
  for (const [x, y, u, v] of pts) { re += x * u + y * v; im += x * v - y * u; all += x * x + y * y; }
  re /= all || 1; im /= all || 1;
  const plain = [re, -im, 0, im, re, 0, 0, 0, 1];
  let h = plain;
  const at = (hh, x, y) => { const d = hh[6] * x + hh[7] * y + hh[8]; return d > 0.25 * hh[8] ? [(hh[0] * x + hh[1] * y + hh[2]) / d, (hh[3] * x + hh[4] * y + hh[5]) / d] : null; };
  const weight = new Float64Array(n).fill(1);
  for (let round = 0; round < 4; round++) {
    const M = new Float64Array(81), heavy = weight.reduce((a, b) => a + b, 0), mu = (options.stiff || 3e-4) * heavy + 1e-9, tilt = (options.tilt || 3e-3) * heavy;      // (the tilt is what a few parts say least about: held nearer none)
    pts.forEach(([x, y, u, v], i) => {
      const rows = [[-x, -y, -1, 0, 0, 0, x * u, y * u, u], [0, 0, 0, -x, -y, -1, x * v, y * v, v]];
      for (const row of rows) { for (let a = 0; a < 9; a++) { for (let b = 0; b <= a; b++) { M[a * 9 + b] += weight[i] * row[a] * row[b]; } } }
    });
    for (let a = 0; a < 9; a++) { M[a * 9 + a] += mu + (a === 6 || a === 7 ? tilt : 0); }
    const got = solve(M, plain.map((v) => mu * v), 9);
    if (!got || !(got[8] > 0)) { break; }
    h = Array.from(got);
    // a pair far off what the rest agree on counts for less in the next round (one film or the other misread it)
    const off = pts.map(([x, y, u, v]) => { const q = at(h, x, y); return q ? Math.hypot(q[0] - u, q[1] - v) * sb : 1e9; });
    const fair = Math.max(2 * percentile(off, 0.5), 0.004 * long);
    off.forEach((o, i) => { weight[i] = 1 / (1 + (o / fair) ** 2); });
  }
  return (q) => {
    const x = (q[0] - ma[0]) / sa, y = (q[1] - ma[1]) / sa, to = at(h, x, y) || at(plain, x, y);
    return [mb[0] + sb * to[0], mb[1] + sb * to[1]];
  };
}

// Where the point q of one picture lies in the other, by the pairs { a: in this picture, b: in the other, w } near it.
function carry(pairs, q, reach, power, skip) {
  let sw = 0, ax = 0, ay = 0, bx = 0, by = 0;
  const w = new Float64Array(pairs.length);
  pairs.forEach((p, i) => {
    if (i === skip || !p.w) { return; }
    w[i] = p.w / Math.pow((p.a[0] - q[0]) ** 2 + (p.a[1] - q[1]) ** 2 + reach * reach, power);
    sw += w[i]; ax += w[i] * p.a[0]; ay += w[i] * p.a[1]; bx += w[i] * p.b[0]; by += w[i] * p.b[1];
  });
  ax /= sw; ay /= sw; bx /= sw; by /= sw;
  let sxx = 0, sxy = 0, syy = 0, sxu = 0, syu = 0, sxv = 0, syv = 0;
  pairs.forEach((p, i) => {
    if (!w[i]) { return; }
    const cx = p.a[0] - ax, cy = p.a[1] - ay, du = p.b[0] - bx, dv = p.b[1] - by;
    sxx += w[i] * cx * cx; sxy += w[i] * cx * cy; syy += w[i] * cy * cy;
    sxu += w[i] * cx * du; syu += w[i] * cy * du; sxv += w[i] * cx * dv; syv += w[i] * cy * dv;
  });
  const det = sxx * syy - sxy * sxy, sum = sxx + syy, root = Math.sqrt(Math.max(0, sum * sum / 4 - det)), qx = q[0] - ax, qy = q[1] - ay;
  if (!(sum > 0)) { return [bx, by]; }
  // turned, sized and slid: always to be had, and all there is to be had from parts that lie along one line
  const re = (sxu + syv) / sum, im = (sxv - syu) / sum, plain = [bx + re * qx - im * qy, by + im * qx + re * qy];
  if (sum / 2 - root < 0.03 * (sum / 2 + root)) { return plain; }
  // squeezed and sheared as well, as far as the parts round about are spread wide enough to say
  const full = [bx + (sxu * syy - syu * sxy) / det * qx + (syu * sxx - sxu * sxy) / det * qy, by + (sxv * syy - syv * sxy) / det * qx + (syv * sxx - sxv * sxy) / det * qy];
  const trust = Math.min(1, ((sum / 2 - root) / (sum / 2 + root) - 0.03) / 0.12);
  return [plain[0] + trust * (full[0] - plain[0]), plain[1] + trust * (full[1] - plain[1])];
}

// ---------- small sums on small tables ----------

export function eigen(a) {                                              // a symmetric table -> values, smallest first, and their vectors
  const n = a.length, A = a.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) { for (let j = i + 1; j < n; j++) { off += A[i][j] * A[i][j]; } }
    if (off < 1e-24) { break; }
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) { continue; }
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
      }
    }
  }
  const order = A.map((_, i) => i).sort((i, j) => A[i][i] - A[j][j]);
  return { values: order.map((i) => A[i][i]), vectors: order.map((i) => V.map((row) => row[i])) };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const times = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];
const timesT = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
function turned(w, R) {                                          // R turned by the small turn w (about each axis)
  const a = Math.hypot(w[0], w[1], w[2]);
  if (a < 1e-12) { return R.map((r) => r.slice()); }
  const k = [w[0] / a, w[1] / a, w[2] / a], c = Math.cos(a), s = Math.sin(a), v = 1 - c;
  const E = [[c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s],
    [k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s],
    [k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v]];
  return E.map((e) => [0, 1, 2].map((j) => e[0] * R[0][j] + e[1] * R[1][j] + e[2] * R[2][j]));
}
function solve(H, g, n) {                                         // H x = g for a symmetric, positive H (in place); null if it is not
  for (let j = 0; j < n; j++) {
    let d = H[j * n + j];
    for (let k = 0; k < j; k++) { d -= H[j * n + k] * H[j * n + k]; }
    if (!(d > 1e-300)) { return null; }
    d = Math.sqrt(d); H[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let s = H[i * n + j];
      for (let k = 0; k < j; k++) { s -= H[i * n + k] * H[j * n + k]; }
      H[i * n + j] = s / d;
    }
  }
  const x = Float64Array.from(g);
  for (let i = 0; i < n; i++) { let s = x[i]; for (let k = 0; k < i; k++) { s -= H[i * n + k] * x[k]; } x[i] = s / H[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) { s -= H[k * n + i] * x[k]; } x[i] = s / H[i * n + i]; }
  return x;
}

// ---------- two pictures of the same parts ----------
// Whatever two cameras see of the same points, the two pictures are tied by one rule (for every point, its place
// in one picture puts it on one line of the other). The rule is found from the parts both pictures show, by
// trying it on eight of them at a time and keeping the one most of the rest agree with. A part that does not agree
// was misread in one picture or the other: this is the check that tells a true sighting from a false one, which
// nothing in one picture alone can.
//
// pairs: [[x1, y1, x2, y2]] in units of the picture's longer side, from its middle. Returns { F, fits: true or
// false for each pair, good: how many fit } or null if there are too few to say (fewer than 12).
function chance(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function ruleFrom(pairs, pick) {                                  // the rule that fits these pairs best (eight or more)
  const mid = [0, 0, 0, 0];
  for (const i of pick) { for (let k = 0; k < 4; k++) { mid[k] += pairs[i][k] / pick.length; } }
  let s1 = 0, s2 = 0;
  for (const i of pick) { s1 += Math.hypot(pairs[i][0] - mid[0], pairs[i][1] - mid[1]) / pick.length; s2 += Math.hypot(pairs[i][2] - mid[2], pairs[i][3] - mid[3]) / pick.length; }
  if (!(s1 > 0) || !(s2 > 0)) { return null; }
  const k1 = Math.SQRT2 / s1, k2 = Math.SQRT2 / s2, M = Array.from({ length: 9 }, () => new Array(9).fill(0));
  for (const i of pick) {
    const x = (pairs[i][0] - mid[0]) * k1, y = (pairs[i][1] - mid[1]) * k1, u = (pairs[i][2] - mid[2]) * k2, v = (pairs[i][3] - mid[3]) * k2;
    const row = [u * x, u * y, u, v * x, v * y, v, x, y, 1];
    for (let a = 0; a < 9; a++) { for (let b = 0; b < 9; b++) { M[a][b] += row[a] * row[b]; } }
  }
  const f = eigen(M).vectors[0];
  let F = [[f[0], f[1], f[2]], [f[3], f[4], f[5]], [f[6], f[7], f[8]]];
  // (such a rule has no way out for one direction: made so, by taking out what it does to the direction it does least to)
  const least = eigen([0, 1, 2].map((a) => [0, 1, 2].map((b) => F[0][a] * F[0][b] + F[1][a] * F[1][b] + F[2][a] * F[2][b]))).vectors[0], Fv = times(F, least);
  F = F.map((row, a) => row.map((v, b) => v - Fv[a] * least[b]));
  // back to the pictures' own measure: F = T2' F T1
  const T1 = [[k1, 0, -k1 * mid[0]], [0, k1, -k1 * mid[1]], [0, 0, 1]], T2 = [[k2, 0, -k2 * mid[2]], [0, k2, -k2 * mid[3]], [0, 0, 1]];
  const FT = F.map((row) => [0, 1, 2].map((b) => row[0] * T1[0][b] + row[1] * T1[1][b] + row[2] * T1[2][b]));
  return [0, 1, 2].map((a) => [0, 1, 2].map((b) => T2[0][a] * FT[0][b] + T2[1][a] * FT[1][b] + T2[2][a] * FT[2][b]));
}
function offRule(F, p) {                                          // how far a pair is from keeping the rule, in the pictures' measure
  const a = [p[0], p[1], 1], b = [p[2], p[3], 1], Fa = times(F, a), Ftb = timesT(F, b), e = dot(b, Fa);
  return Math.abs(e) / Math.sqrt(Fa[0] * Fa[0] + Fa[1] * Fa[1] + Ftb[0] * Ftb[0] + Ftb[1] * Ftb[1] + 1e-18);
}
export function agreeing(pairs, options = {}) {
  const n = pairs.length, near = options.near || 0.004, luck = chance(options.seed || 7);
  if (n < 12) { return null; }
  let best = null;
  // (as many tries as it takes to be all but sure of one with eight true pairs, going by the best so far)
  let rounds = options.rounds || 6000;
  for (let round = 0; round < rounds; round++) {
    const pick = new Set();
    while (pick.size < 8) { pick.add(Math.floor(luck() * n)); }
    const F = ruleFrom(pairs, [...pick]);
    if (!F) { continue; }
    let good = 0;
    for (const p of pairs) { if (offRule(F, p) < near) { good++; } }
    if (!best || good > best.good) { best = { F, good }; rounds = Math.min(rounds, Math.max(200, Math.ceil(Math.log(0.002) / Math.log(1 - Math.pow(Math.max(0.1, good / n), 8))))); }
  }
  if (!best) { return null; }
  for (let round = 0; round < 3; round++) {                         // the rule again from all that agree with it
    const pick = pairs.map((_, i) => i).filter((i) => offRule(best.F, pairs[i]) < near);
    if (pick.length < 8) { break; }
    const F = ruleFrom(pairs, pick);
    if (!F) { break; }
    best.F = F;
  }
  const fits = pairs.map((p) => offRule(best.F, p) < near);
  return { F: best.F, fits, good: fits.filter(Boolean).length };
}

// Which sightings of which parts can be believed, going by every two films that share enough parts to say.
// views: what readFilm gave for each film. Returns { marks: for each view, a Map from part to 'true' (another film
// agrees with it), 'false' (another film that agrees with most of this one disagrees with it) or 'alone' (no other
// film to say); state: for each part 0 (no film found it), 1 (found, but not yet agreed by two films) or 2 (two
// films agree where it is); pairs: [{ a, b, shared, good, sound }]; counts: [none, unsure, sure] }.
// (Two films that share fewer than sixteen parts cannot check each other at all, as with any small light: a part
// they both found is then taken as agreed. Two that share more and still keep no rule do not agree on anything.)
export function checkViews(views, options = {}) {
  const P = Math.max(0, ...views.map((v) => v.parts.length));
  const spot = (v, p) => { const side = Math.max(v.width, v.height); return [(p.x - v.width / 2) / side, (p.y - v.height / 2) / side]; };
  const marks = views.map((v) => new Map(v.parts.filter(Boolean).map((p) => [p.id, 'alone']))), pairs = [], agreed = new Uint8Array(P);
  for (let a = 0; a < views.length; a++) {
    for (let b = a + 1; b < views.length; b++) {
      const ids = [], both = [];
      views[a].parts.forEach((p, k) => { const q = views[b].parts[k]; if (p && q) { ids.push(k); both.push([...spot(views[a], p), ...spot(views[b], q)]); } });
      // (options.memo: a Map to keep each two films' rule in, for films that carry a `stamp` of their own, so that
      // asking again after one more film works out only what is new)
      const key = options.memo && views[a].stamp && views[b].stamp ? views[a].stamp + '|' + views[b].stamp : '';
      const rule = key && options.memo.has(key) ? options.memo.get(key) : agreeing(both, options);
      if (key) { options.memo.set(key, rule); }
      // (eight pairs fit any rule, and a few more by chance: a rule is sound when plainly more agree than that)
      const sound = !!rule && rule.good >= 14 + 0.06 * both.length;
      pairs.push({ a, b, shared: both.length, good: rule ? rule.good : 0, sound, F: rule ? rule.F : null, ids, fits: rule ? rule.fits : null });
      if (!sound) { if (both.length < 16) { for (const k of ids) { agreed[k] = 1; } } continue; }
      ids.forEach((k, i) => {
        if (rule.fits[i]) { agreed[k] = 1; }
        for (const v of [a, b]) {
          if (rule.fits[i]) { marks[v].set(k, 'true'); } else if (marks[v].get(k) === 'alone') { marks[v].set(k, 'false'); }
        }
      });
    }
  }
  const state = new Uint8Array(P), counts = [0, 0, 0];
  for (let k = 0; k < P; k++) {
    const kinds = marks.map((m) => m.get(k)).filter(Boolean);
    state[k] = agreed[k] ? 2 : kinds.length ? 1 : 0;
    counts[state[k]]++;
  }
  return { marks, state, pairs, counts };
}

// ---------- cameras ----------
// A camera: where a point X of the room lands in its picture is (f x / z, f y / z) for (x, y, z) = R X + t, with x
// to the right, y down and z out of the lens. Pictures are measured from their middle in units of their longer
// side, so f is the lens's length in those units (0.78 is an ordinary phone camera).

const LENS = 0.78;
function seeFrom(place, target) {                                // a camera at `place`, upright, looking at `target`
  const f = unit([target[0] - place[0], target[1] - place[1], target[2] - place[2]]);
  const right = unit(cross(f, [0, 1, 0])), up = cross(right, f);
  const R = [right, [-up[0], -up[1], -up[2]], f];
  const t = times(R, place).map((v) => -v);
  return { R, t };
}
function shows(cam, f, X) {
  const p = times(cam.R, X), z = p[2] + cam.t[2];
  const depth = z > 0.02 ? z : 0.02;                              // (behind the lens: kept finite, and it shows up as a bad miss)
  return [f * (p[0] + cam.t[0]) / depth, f * (p[1] + cam.t[1]) / depth, z];
}
function meet(cams, f, sights) {                                  // the point nearest all the lines of sight: [cam index, u, v, weight]
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const [v, x, y, w] of sights) {
    const cam = cams[v], place = timesT(cam.R, cam.t).map((q) => -q), d = unit(timesT(cam.R, [x / f, y / f, 1]));
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) { const m = (i === j ? 1 : 0) - d[i] * d[j]; A[i][j] += w * m; b[i] += w * m * place[j]; }
    }
  }
  const e = eigen(A);
  if (e.values[0] < 1e-4 * e.values[2]) { return null; }           // the lines of sight run side by side: no telling how far
  const X = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const c = dot(e.vectors[k], b) / e.values[k]; for (let i = 0; i < 3; i++) { X[i] += c * e.vectors[k][i]; } }
  return X;
}

// Makes cameras and points agree with what was seen, a little better at each round. state: { f, cams, points: Map
// id -> [x, y, z] }; sightings: [{ v, id, x, y, w }]. The first camera stays where it is. Returns the misfit left.
function agree(state, sightings, rounds, options = {}) {
  const ids = [...state.points.keys()], at = new Map(ids.map((id, i) => [id, i]));
  const V = state.cams.length, nc = 1 + 6 * (V - 1), n = nc + 3 * ids.length;
  // (the camera that stays where it is: the first, unless the state says another; where each other's six numbers go)
  const fixed = state.fixed || 0, slotOf = (v) => (v === fixed ? -1 : 1 + 6 * (v < fixed ? v : v - 1));
  const seen = sightings.filter((s) => at.has(s.id) && !state.cams[s.v].none);
  const scale = options.scale || 0.006, lens = options.lens || LENS, hold = options.hold === undefined ? 4 : options.hold;
  const miss = (s, cam, f, X) => { const p = shows(cam, f, X); return [p[0] - s.x, p[1] - s.y, p[2]]; };
  const cost = () => {
    let sum = 0;
    for (const s of seen) {
      const r = miss(s, state.cams[s.v], state.f, state.points.get(s.id));
      sum += s.w * scale * scale * Math.log(1 + (r[0] * r[0] + r[1] * r[1]) / (scale * scale)) + (r[2] < 0.02 ? s.w : 0);
    }
    const a = Math.log(state.f / lens);
    return sum + hold * scale * scale * a * a * seen.length / 100;
  };
  let now = cost(), damp = 1e-3;
  // Each round asks for a small move of every camera and every point at once. Done as one table of everything
  // against everything, that is a table of thousands by thousands for a few hundred points, and minutes of sums.
  // But a point only has to do with the cameras that saw it, never with another point: so each point is worked out
  // of the table on its own (three numbers at a time), which leaves a small table for the lens and the cameras
  // alone; the points' moves then follow from theirs. The same answer, in a thousandth of the sums.
  const np = ids.length, U = new Float64Array(nc * nc), gc = new Float64Array(nc), Vp = new Float64Array(9 * np), gp = new Float64Array(3 * np), W = new Float64Array(nc * 3 * np);
  const J = [new Float64Array(10), new Float64Array(10)], h = 1e-6, step = new Float64Array(n), inv = new Float64Array(9), WV = new Float64Array(3);
  for (let round = 0; round < rounds; round++) {
    U.fill(0); gc.fill(0); Vp.fill(0); gp.fill(0); W.fill(0);
    for (const s of seen) {
      const cam = state.cams[s.v], X = state.points.get(s.id), r = miss(s, cam, state.f, X), i = at.get(s.id);
      const w = s.w / (1 + (r[0] * r[0] + r[1] * r[1]) / (scale * scale));
      const slope = (k, cam2, f2, X2) => { const q = miss(s, cam2, f2, X2); J[0][k] = (q[0] - r[0]) / h; J[1][k] = (q[1] - r[1]) / h; };
      slope(0, cam, state.f * Math.exp(h), X);
      if (s.v !== fixed) {
        for (let k = 0; k < 3; k++) { const w3 = [0, 0, 0]; w3[k] = h; slope(1 + k, { R: turned(w3, cam.R), t: cam.t }, state.f, X); }
        for (let k = 0; k < 3; k++) { const t = cam.t.slice(); t[k] += h; slope(4 + k, { R: cam.R, t }, state.f, X); }
      }
      for (let k = 0; k < 3; k++) { const Y = X.slice(); Y[k] += h; slope(7 + k, cam, state.f, Y); }
      // where each of the ten slopes belongs: the lens, this camera's six (none for the first camera), this point's three
      const base = slotOf(s.v);
      for (let a = 0; a < 7; a++) {
        const ia = a === 0 ? 0 : base < 0 ? -1 : base + a - 1;
        if (ia < 0) { continue; }
        gc[ia] += w * (J[0][a] * r[0] + J[1][a] * r[1]);
        for (let b = 0; b < 7; b++) {
          const ib = b === 0 ? 0 : base < 0 ? -1 : base + b - 1;
          if (ib >= 0) { U[ia * nc + ib] += w * (J[0][a] * J[0][b] + J[1][a] * J[1][b]); }
        }
        for (let b = 0; b < 3; b++) { W[(ia * np + i) * 3 + b] += w * (J[0][a] * J[0][7 + b] + J[1][a] * J[1][7 + b]); }
      }
      for (let a = 0; a < 3; a++) {
        gp[3 * i + a] += w * (J[0][7 + a] * r[0] + J[1][7 + a] * r[1]);
        for (let b = 0; b < 3; b++) { Vp[9 * i + 3 * a + b] += w * (J[0][7 + a] * J[0][7 + b] + J[1][7 + a] * J[1][7 + b]); }
      }
    }
    const pull = hold * scale * scale * seen.length / 100;      // the lens is held near an ordinary one, loosely
    gc[0] += pull * Math.log(state.f / lens); U[0] += pull;
    let moved = false;
    for (let attempt = 0; attempt < 6 && !moved; attempt++) {
      // the small table: the cameras' own, less what each point takes out of it
      const S = Float64Array.from(U), rhs = Float64Array.from(gc), Vinv = new Float64Array(9 * np);
      for (let a = 0; a < nc; a++) { S[a * nc + a] = U[a * nc + a] * (1 + damp) + 1e-12; }
      let sound = true;
      for (let i = 0; i < np && sound; i++) {
        const o = 9 * i, a = Vp[o] * (1 + damp) + 1e-12, b = Vp[o + 1], c = Vp[o + 2], d = Vp[o + 4] * (1 + damp) + 1e-12, e = Vp[o + 5], f = Vp[o + 8] * (1 + damp) + 1e-12;
        const det = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c);
        if (!(Math.abs(det) > 1e-300)) { sound = false; break; }
        inv[0] = (d * f - e * e) / det; inv[1] = (c * e - b * f) / det; inv[2] = (b * e - c * d) / det;
        inv[3] = inv[1]; inv[4] = (a * f - c * c) / det; inv[5] = (b * c - a * e) / det;
        inv[6] = inv[2]; inv[7] = inv[5]; inv[8] = (a * d - b * b) / det;
        Vinv.set(inv, o);
        for (let ca = 0; ca < nc; ca++) {
          const wa = (ca * np + i) * 3, w0 = W[wa], w1 = W[wa + 1], w2 = W[wa + 2];
          if (!w0 && !w1 && !w2) { continue; }
          WV[0] = w0 * inv[0] + w1 * inv[3] + w2 * inv[6]; WV[1] = w0 * inv[1] + w1 * inv[4] + w2 * inv[7]; WV[2] = w0 * inv[2] + w1 * inv[5] + w2 * inv[8];
          rhs[ca] -= WV[0] * gp[3 * i] + WV[1] * gp[3 * i + 1] + WV[2] * gp[3 * i + 2];
          for (let cb = 0; cb <= ca; cb++) { const wb = (cb * np + i) * 3; S[ca * nc + cb] -= WV[0] * W[wb] + WV[1] * W[wb + 1] + WV[2] * W[wb + 2]; }
        }
      }
      const dc = sound ? solve(S, rhs, nc) : null;
      if (!dc) { damp *= 10; continue; }
      for (let a = 0; a < nc; a++) { step[a] = dc[a]; }
      for (let i = 0; i < np; i++) {                              // each point's move, the cameras' being known
        const o = 9 * i, q = [gp[3 * i], gp[3 * i + 1], gp[3 * i + 2]];
        for (let ca = 0; ca < nc; ca++) { const wa = (ca * np + i) * 3, m = dc[ca]; if (m) { q[0] -= W[wa] * m; q[1] -= W[wa + 1] * m; q[2] -= W[wa + 2] * m; } }
        for (let a = 0; a < 3; a++) { step[nc + 3 * i + a] = Vinv[o + 3 * a] * q[0] + Vinv[o + 3 * a + 1] * q[1] + Vinv[o + 3 * a + 2] * q[2]; }
      }
      const keep = { f: state.f, cams: state.cams.map((c) => ({ ...c })), points: new Map(state.points) };
      state.f = Math.min(2.2, Math.max(0.35, state.f * Math.exp(-step[0])));
      for (let v = 0; v < V; v++) {
        if (v === fixed || state.cams[v].none) { continue; }
        const o = slotOf(v);
        state.cams[v] = { R: turned([-step[o], -step[o + 1], -step[o + 2]], state.cams[v].R), t: [state.cams[v].t[0] - step[o + 3], state.cams[v].t[1] - step[o + 4], state.cams[v].t[2] - step[o + 5]] };
      }
      ids.forEach((id, i) => { const X = state.points.get(id); state.points.set(id, [X[0] - step[nc + 3 * i], X[1] - step[nc + 3 * i + 1], X[2] - step[nc + 3 * i + 2]]); });
      const next = cost();
      if (next < now) { moved = now - next > 1e-12 * now; now = next; damp = Math.max(1e-7, damp / 4); if (!moved) { return now; } } else { state.f = keep.f; state.cams = keep.cams; state.points = keep.points; damp *= 6; }
    }
    if (!moved) { break; }
  }
  return now;
}

// ---------- building the answer up, film by film ----------
//
// Guessing how the person walked (in a ring, so far round each time) and letting everything settle at once works
// when they did walk so. In a room, moving wherever shows the lights, the settling ends up somewhere else as often
// as not, and somewhere different each time a film is added: lights jump about, and a map that was right goes
// wrong. So, where films can check each other, the answer is built up instead, as is usual for this:
//
//   1. the two films that best fix each other's places are taken first. The rule that ties their pictures says how
//      the second camera stood to the first (up to four ways, of which one puts the lights in front of both);
//   2. each other film is then placed by the lights already placed that it sees (resect), whichever way the
//      person had gone to take it, the lights it adds are placed, and all is settled a little;
//   3. a film that cannot be placed so (too few placed lights in it, or it agrees with too few) is left out and
//      said to be.
// What is placed stays put but for the settling: a film added later is fitted to it, not it to the film.

const across = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
const flipped = (A) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[j][i]));

// How the second camera may stand to the first, by the rule F between their pictures and the lens f: four ways.
function standings(F, f) {
  const k = [f, f, 1], E = F.map((row, i) => row.map((v, j) => k[i] * v * k[j]));
  const e = eigen(across(flipped(E), E)), v1 = e.vectors[2], v2 = e.vectors[1];
  const u1 = unit(times(E, v1));
  let u2 = times(E, v2);
  const lean = dot(u1, u2);
  u2 = unit(u2.map((x, i) => x - lean * u1[i]));
  const u3 = cross(u1, u2), U = flipped([u1, u2, u3]), Vt = [v1, v2, cross(v1, v2)];
  const quarter = [[0, -1, 0], [1, 0, 0], [0, 0, 1]], R1 = across(across(U, quarter), Vt), R2 = across(across(U, flipped(quarter)), Vt);
  return [[R1, u3], [R1, u3.map((x) => -x)], [R2, u3], [R2, u3.map((x) => -x)]].map(([R, t]) => ({ R, t }));
}

// Puts one camera where the placed points it sees say, a little better at each round (the points stay put).
// seen: [{ X, x, y, w }]. Returns how many of them it then agrees with to within `near`.
function settle(cam, f, seen, near, rounds = 15) {
  const scale = 0.006, h = 1e-6, off = (c, s) => { const q = shows(c, f, s.X); return [q[0] - s.x, q[1] - s.y, q[2]]; };
  const cost = (c) => seen.reduce((sum, s) => { const r = off(c, s); return sum + s.w * Math.log(1 + (r[0] * r[0] + r[1] * r[1]) / (scale * scale)) + (r[2] < 0.02 ? s.w : 0); }, 0);
  let now = cost(cam), damp = 1e-3;
  for (let round = 0; round < rounds; round++) {
    const H = new Float64Array(36), g = new Float64Array(6), J = [new Float64Array(6), new Float64Array(6)];
    for (const s of seen) {
      const r = off(cam, s), w = s.w / (1 + (r[0] * r[0] + r[1] * r[1]) / (scale * scale));
      for (let k = 0; k < 6; k++) {
        const moved = k < 3 ? { R: turned([0, 1, 2].map((i) => (i === k ? h : 0)), cam.R), t: cam.t } : { R: cam.R, t: cam.t.map((v, i) => v + (i === k - 3 ? h : 0)) };
        const q = off(moved, s);
        J[0][k] = (q[0] - r[0]) / h; J[1][k] = (q[1] - r[1]) / h;
      }
      for (let a = 0; a < 6; a++) { g[a] += w * (J[0][a] * r[0] + J[1][a] * r[1]); for (let b = 0; b <= a; b++) { H[a * 6 + b] += w * (J[0][a] * J[0][b] + J[1][a] * J[1][b]); } }
    }
    let moved = false;
    for (let attempt = 0; attempt < 6 && !moved; attempt++) {
      const M = Float64Array.from(H);
      for (let a = 0; a < 6; a++) { M[a * 6 + a] = H[a * 6 + a] * (1 + damp) + 1e-12; }
      const step = solve(M, g, 6);
      if (!step) { damp *= 10; continue; }
      const next = { R: turned([-step[0], -step[1], -step[2]], cam.R), t: [cam.t[0] - step[3], cam.t[1] - step[4], cam.t[2] - step[5]] }, c = cost(next);
      if (c < now) { moved = now - c > 1e-10 * now; now = c; cam.R = next.R; cam.t = next.t; damp = Math.max(1e-7, damp / 4); if (!moved) { round = rounds; } } else { damp *= 6; }
    }
    if (!moved) { break; }
  }
  return seen.filter((s) => { const r = off(cam, s); return r[2] > 0.02 && Math.hypot(r[0], r[1]) < near; }).length;
}

// Where a camera stood, from the placed points it sees (six or more): worked out straight from six of them at a
// time, keeping the six most of the rest agree with, and then settled on all. Returns { cam, good } or null.
//
// The placed points a film sees are often a narrow patch of the light, nearly flat. A flat patch looks the same
// from two places, one each side of it, so the points alone cannot say which the camera stood at, and the wrong
// one agrees with them as well as the right one does. So the few best places that are truly different are all
// kept, and `judge` (if given: a place -> how many of the film's sightings it accounts for, the lights not yet
// placed among them) says which of those it was.
function resect(f, seen, near, luck, starts, judge) {
  const n = seen.length;
  if (n < 6) { return null; }
  const mid = [0, 1, 2].map((i) => seen.reduce((sum, s) => sum + s.X[i], 0) / n);
  const size = Math.sqrt(seen.reduce((sum, s) => sum + (s.X[0] - mid[0]) ** 2 + (s.X[1] - mid[1]) ** 2 + (s.X[2] - mid[2]) ** 2, 0) / n) || 1;
  const fromSix = (pick) => {
    const M = Array.from({ length: 12 }, () => new Array(12).fill(0));
    for (const i of pick) {
      const s = seen[i], X = [(s.X[0] - mid[0]) / size, (s.X[1] - mid[1]) / size, (s.X[2] - mid[2]) / size, 1], u = s.x / f, v = s.y / f;
      for (const row of [[...X, 0, 0, 0, 0, ...X.map((q) => -u * q)], [0, 0, 0, 0, ...X, ...X.map((q) => -v * q)]]) {
        for (let a = 0; a < 12; a++) { if (row[a]) { for (let b = 0; b < 12; b++) { M[a][b] += row[a] * row[b]; } } }
      }
    }
    let q = eigen(M).vectors[0];
    // back to the room's own measure, and the right way out of the lens
    let rows = [0, 1, 2].map((r) => { const a = q[4 * r] / size, b = q[4 * r + 1] / size, c = q[4 * r + 2] / size; return [a, b, c, q[4 * r + 3] - (a * mid[0] + b * mid[1] + c * mid[2])]; });
    const A = rows.map((r) => r.slice(0, 3)), turn = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    if (!(Math.abs(turn) > 1e-300)) { return null; }
    if (turn < 0) { rows = rows.map((r) => r.map((x) => -x)); }
    const B = rows.map((r) => r.slice(0, 3)), e = eigen(across(flipped(B), B));
    if (!(e.values[0] > 1e-300)) { return null; }
    // the nearest true turn to B: B (B'B)^-1/2
    const root = [0, 1, 2].map((i) => [0, 1, 2].map((j) => e.vectors.reduce((sum, vec, k) => sum + vec[i] * vec[j] / Math.sqrt(e.values[k]), 0)));
    const grow = (Math.sqrt(e.values[0]) + Math.sqrt(e.values[1]) + Math.sqrt(e.values[2])) / 3;
    return { R: across(B, root), t: rows.map((r) => r[3] / grow) };
  };
  const good = (cam) => seen.filter((s) => { const q = shows(cam, f, s.X); return q[2] > 0.02 && Math.hypot(q[0] - s.x, q[1] - s.y) < near; }).length;
  let best = null;
  const placeOf = (cam) => timesT(cam.R, cam.t).map((v) => -v), kept = [];
  const offer = (cam) => {
    if (!cam) { return; }
    const g = good(cam), place = placeOf(cam);
    if (!best || g > best.good) { best = { cam, good: g }; }
    // (the best few that stand in different places: nearer one another than a quarter of how far they are from the
    // points is the same place)
    const far = Math.hypot(place[0] - mid[0], place[1] - mid[1], place[2] - mid[2]);
    const like = kept.find((k) => Math.hypot(k.place[0] - place[0], k.place[1] - place[1], k.place[2] - place[2]) < 0.25 * far);
    if (like) { if (g > like.good) { like.cam = cam; like.good = g; like.place = place; } return; }
    kept.push({ cam, good: g, place });
    kept.sort((a, b) => b.good - a.good);
    if (kept.length > 5) { kept.length = 5; }
  };
  for (const cam of starts || []) { const c = { R: cam.R, t: cam.t.slice() }; settle(c, f, seen, near, 10); offer(c); }
  let rounds = 200;
  for (let round = 0; round < rounds; round++) {
    const pick = new Set();
    while (pick.size < 6) { pick.add(Math.floor(luck() * n)); }
    offer(fromSix([...pick]));
    if (best && best.good > 0.5 * n) { rounds = Math.min(rounds, round + 40); }
  }
  if (!best) { return null; }
  // The other place a flat patch could have been seen from. Seen from far off, a flat patch looks the same from
  // the place that mirrors the camera's in the patch's own upright (turned half way round the line that stands
  // square on the patch at its middle, and half way round its own line of sight). Working a place out straight
  // from six points cannot find it when the points are flat, and settling from the wrong side never crosses over:
  // so it is made here from each place found, and settled like the rest.
  {
    const cov = [0, 1, 2].map((a) => [0, 1, 2].map((b) => seen.reduce((sum, q) => sum + (q.X[a] - mid[a]) * (q.X[b] - mid[b]), 0)));
    const n = eigen(cov).vectors[0], turn = (v) => { const d = 2 * dot(n, v); return [d * n[0] - v[0], d * n[1] - v[1], d * n[2] - v[2]]; };
    for (const k of kept.slice()) {
      const place = placeOf(k.cam), other = turn(place.map((v, i) => v - mid[i])).map((v, i) => v + mid[i]);
      const R = [turn(k.cam.R[0]).map((v) => -v), turn(k.cam.R[1]).map((v) => -v), turn(k.cam.R[2])];
      const cam = { R, t: times(R, other).map((v) => -v) };
      settle(cam, f, seen, near, 10);
      offer(cam);
    }
  }
  const settled = (from) => {
    const cam = { R: from.R, t: from.t.slice() };
    const agreed = seen.filter((s) => { const q = shows(cam, f, s.X); return q[2] > 0.02 && Math.hypot(q[0] - s.x, q[1] - s.y) < 2 * near; });
    if (agreed.length >= 6) { settle(cam, f, agreed, near); }
    return { cam, good: good(cam) };
  };
  if (!judge) { const again = settled(best.cam); return again.good > best.good ? again : best; }
  // each different place that agrees with nearly as many of the placed points as the best does, settled, and judged
  let pick = null;
  for (const k of kept.filter((c) => c.good >= Math.max(6, 0.7 * best.good))) {
    const one = settled(k.cam), cam = one.good >= k.good ? one.cam : k.cam, score = judge(cam);
    if (!pick || score > pick.score) { pick = { cam, good: Math.max(one.good, k.good), score }; }
  }
  return pick || best;
}

// The answer built up film by film. sightings: [{ v, id, x, y, w }] (those another film contradicts already left
// out); check: checkViews' answer. Returns { state: { f, cams, points, fixed }, left: the films not placed } or null.
function buildWith(views, sightings, check, options, lenses) {
  const V = views.length, near = options.near3 || 0.008, luck = chance(options.seed || 11);
  const of = views.map(() => new Map());
  for (const s of sightings) { of[s.v].set(s.id, s); }
  const blank = () => views.map(() => ({ R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0], none: true }));
  // -- 1. the two films to begin with: of the few that share most, the two that place most lights well between them --
  const sound = check.pairs.filter((p) => p.sound && p.F).sort((a, b) => b.good - a.good).slice(0, 4);
  let begun = null;
  for (const pair of sound) {
    const ids = pair.ids.filter((id, i) => pair.fits[i] && of[pair.a].has(id) && of[pair.b].has(id));
    if (ids.length < 12) { continue; }
    for (const f of lenses) {
      let pick = null;
      for (const stand of standings(pair.F, f)) {
        const two = [{ R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] }, stand], points = new Map();
        for (const id of ids) {
          const a = of[pair.a].get(id), b = of[pair.b].get(id), X = meet(two, f, [[0, a.x, a.y, a.w], [1, b.x, b.y, b.w]]);
          if (X && shows(two[0], f, X)[2] > 0.02 && shows(two[1], f, X)[2] > 0.02) { points.set(id, X); }
        }
        if (!pick || points.size > pick.points.size) { pick = { stand, points }; }
      }
      if (!pick || pick.points.size < 10) { continue; }
      const state = { f, cams: blank(), points: pick.points, fixed: pair.a };
      state.cams[pair.a] = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
      state.cams[pair.b] = pick.stand;
      const both = sightings.filter((s) => (s.v === pair.a || s.v === pair.b) && state.points.has(s.id));
      agree(state, both, 10, options);
      // how many lights the two then place well: seen where they should be from both, in front of both, and
      // from far enough apart that their distance means something
      const placeB = timesT(state.cams[pair.b].R, state.cams[pair.b].t).map((x) => -x);
      let well = 0;
      for (const [id, X] of state.points) {
        const a = shows(state.cams[pair.a], state.f, X), b = shows(state.cams[pair.b], state.f, X), sa = of[pair.a].get(id), sb = of[pair.b].get(id);
        const apart = Math.acos(Math.min(1, Math.max(-1, dot(unit(X), unit(X.map((x, i) => x - placeB[i])))))) * 180 / Math.PI;
        if (a[2] > 0.02 && b[2] > 0.02 && Math.hypot(a[0] - sa.x, a[1] - sa.y) < near / 2 && Math.hypot(b[0] - sb.x, b[1] - sb.y) < near / 2 && apart > 1.5) { well++; }
      }
      if (!begun || well > begun.well) { begun = { state, well, pair }; }
    }
  }
  if (!begun || begun.well < 10) { return null; }
  const state = begun.state, placed = new Set([begun.pair.a, begun.pair.b]);
  const fitsAt = (s, X) => { const q = shows(state.cams[s.v], state.f, X); return q[2] > 0.02 && Math.hypot(q[0] - s.x, q[1] - s.y) < near; };
  const tidy = () => {                                             // a placed light that fewer than two placed films now agree on is taken out again
    for (const [id, X] of [...state.points]) { let n = 0; for (const v of placed) { const s = of[v].get(id); if (s && fitsAt(s, X)) { n++; } } if (n < 2) { state.points.delete(id); } }
  };
  const grow = () => {                                             // lights that two or more placed films see, and agree on, are placed
    const lists = new Map();
    for (const v of placed) { for (const [id, s] of of[v]) { if (!state.points.has(id)) { (lists.get(id) || lists.set(id, []).get(id)).push(s); } } }
    for (const [id, list] of lists) {
      if (list.length < 2) { continue; }
      let pick = null;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const X = meet(state.cams, state.f, [list[i], list[j]].map((q) => [q.v, q.x, q.y, q.w]));
          if (!X) { continue; }
          const n = list.filter((q) => fitsAt(q, X)).length;
          if (n >= 2 && (!pick || n > pick.n)) { pick = { X, n }; }
        }
      }
      if (pick) { state.points.set(id, pick.X); }
    }
  };
  const active = () => sightings.filter((s) => placed.has(s.v));
  // How many of a film's sightings a place for its camera accounts for: the placed lights it sees where they should
  // be, and the lights not yet placed whose line of sight from there meets the line of sight of a placed film.
  const judgeFor = (v) => (cam) => {
    let n = 0;
    for (const [id, s] of of[v]) {
      const X = state.points.get(id);
      if (X) { const q = shows(cam, state.f, X); if (q[2] > 0.02 && Math.hypot(q[0] - s.x, q[1] - s.y) < near) { n++; } continue; }
      for (const w of placed) {
        const o = of[w].get(id);
        if (!o) { continue; }
        const Y = meet([cam, state.cams[w]], state.f, [[0, s.x, s.y, 1], [1, o.x, o.y, 1]]);
        if (!Y) { continue; }
        const a = shows(cam, state.f, Y), b = shows(state.cams[w], state.f, Y);
        if (a[2] > 0.02 && b[2] > 0.02 && Math.hypot(a[0] - s.x, a[1] - s.y) < near && Math.hypot(b[0] - o.x, b[1] - o.y) < near) { n++; break; }
      }
    }
    return n;
  };
  tidy(); grow();
  agree(state, active(), 8, options);
  // -- 2. the other films, each placed by the placed lights it sees: the one that sees most of them next --
  const failed = new Set();
  for (;;) {
    let next = -1, most = 0;
    for (let v = 0; v < V; v++) {
      if (placed.has(v) || failed.has(v)) { continue; }
      let n = 0;
      for (const id of of[v].keys()) { if (state.points.has(id)) { n++; } }
      if (n > most) { most = n; next = v; }
    }
    if (next < 0 || most < 8) { break; }
    const seen = [];
    for (const [id, s] of of[next]) { if (state.points.has(id)) { seen.push({ X: state.points.get(id), x: s.x, y: s.y, w: s.w }); } }
    // (Two films alone say little about the lens, and with the lens off the lights they place are off too, most of
    // all in how far away they are: a third film may then fit them only roughly. It is taken at a rougher fit, and
    // the settling that follows, lens and all, puts it right; were it not truly a fit, it would not fit even so.)
    const starts = [...placed].map((v) => state.cams[v]);
    let found = resect(state.f, seen, near, luck, starts, judgeFor(next));
    if (!found || found.good < Math.max(8, 0.3 * seen.length)) { found = resect(state.f, seen, 3 * near, luck, starts, judgeFor(next)); }
    if (!found || found.good < Math.max(8, 0.4 * seen.length)) { failed.add(next); continue; }
    state.cams[next] = found.cam;
    placed.add(next);
    grow();
    agree(state, active(), 6, options);
    tidy(); grow();
    failed.clear();                                                // (a film that could not be placed may be now, with more lights placed)
  }
  agree(state, active(), 15, options);
  tidy();
  // How well the answer fits what was seen: of the placed films' sightings, how far the usual one and the worse ones
  // are from where the answer puts them, made worse by how many it does not account for at all.
  const off = [];
  let all = 0;
  for (const s of active()) { all++; const X = state.points.get(s.id); if (X) { const q = shows(state.cams[s.v], state.f, X); if (q[2] > 0.02) { off.push(Math.hypot(q[0] - s.x, q[1] - s.y)); } } }
  const fitted = off.filter((d) => d < near).length / Math.max(1, all);
  const score = off.length ? (percentile(off, 0.5) + 0.3 * percentile(off, 0.9)) / Math.max(0.05, fitted) ** 2 : Infinity;
  return { state, left: views.map((_, v) => v).filter((v) => !placed.has(v)), pair: [begun.pair.a, begun.pair.b], well: begun.well, score };
}

// The answer built up film by film (buildWith), from more than one beginning. Two films alone hardly say what the
// lens is, and begun with the wrong one the lights those two place are off, most of all in how far away they are;
// a third film may then be fitted to them wrongly, and everything after it settles round that mistake. (Seen on a
// pretend tree filmed from six places: begun with a lens of 0.5 where it was 0.77, the cameras ended up all on one
// side of it, with what was seen still fitting to 0.6 of a pixel.) So it is built from each of three lenses in turn,
// unless the lens is known, and the best is kept: the one that leaves fewest films out, and of those the one that
// fits what was seen best.
function buildUp(views, sightings, check, options = {}) {
  let best = null;
  for (const lens of options.lens ? [options.lens] : [0.72, 1.0, 0.5]) {
    const got = buildWith(views, sightings, check, options, [lens]);
    if (got && (!best || got.left.length < best.left.length || (got.left.length === best.left.length && got.score < best.score))) { best = got; }
  }
  return best;
}

// Several viewpoints -> the light in 3D. views: what readFilm gave for each place the light was filmed from, in
// the order they were filmed, walking round the light. options.turn: about how far round each move was, in
// degrees (as the person was asked to move), if that is known; options.way: 1 if they moved to their right
// (anticlockwise seen from above), -1 to their left, 0 if that is not known.
// Returns { ok, problem, coords, tall, parts, found (placed from two places or more), once (placed from one),
// miss (how far, in pixels, the answer is from what was seen: the usual part), turn and way (how the answer has the
// person walking), bearings (where each camera stood, in degrees round from the first), places (where each camera
// stood, in the measure of `points`), lens, unsure, built (was it built up film by film), left (the films that
// could not be placed, and were left out) }.
// unsure: two places with no word of how far apart they were; two pictures alone cannot tell how far round the
// second was taken from, only that it was. The map's depth is then a guess: ask, or film from a third place.
export function solve3d(views, options = {}) {
  // (options.lensHint: the lens this camera turned out to have the last time, if known. Two films alone hardly
  // say what the lens is, so a map from few films is far steadier for being told.)
  if (options.lensHint && !options.lens) { options = { ...options, lens: options.lensHint, hold: options.hold === undefined ? 40 : options.hold }; }
  const P = Math.max(...views.map((v) => v.parts.length));
  if (views.length < 2) { return { ok: false, problem: 'Film the light from at least two places for a 3D map.' }; }
  const sightings = [], long = Math.max(views[0].width, views[0].height);
  const count = new Array(P).fill(0);
  let heavy = [];
  views.forEach((view) => view.parts.forEach((p) => { if (p) { heavy.push(p.weight); } }));
  const usual = percentile(heavy, 0.5) || 1;
  views.forEach((view, v) => view.parts.forEach((p) => {
    if (!p) { return; }
    const side = Math.max(view.width, view.height);
    sightings.push({ v, id: p.id, x: (p.x - view.width / 2) / side, y: (p.y - view.height / 2) / side, w: Math.min(1, Math.max(0.15, p.weight / usual)) });
    count[p.id]++;
  }));
  // A sighting that another film disagrees with is not built on (checkViews): a misread part would otherwise be
  // put somewhere in mid air, and drag the cameras with it. (It may be taken back later, once the cameras are
  // placed and can judge it better.) Where two films share too few parts to check each other, as with a small
  // light, their sightings are taken as they are.
  const check = options.check === false ? null : checkViews(views, options);
  const checked = !!check && check.pairs.some((p) => p.sound);
  const doubted = [];
  if (checked) {
    for (let n = sightings.length - 1; n >= 0; n--) {
      const s = sightings[n];
      if (check.marks[s.v].get(s.id) === 'false') { count[s.id]--; doubted.push(s); sightings.splice(n, 1); }
    }
  }
  const twice = count.filter((c) => c >= 2).length;
  if (twice < 6) { return { ok: false, problem: 'Too few parts of the light were seen from more than one place. Move less far between films, so that each shares parts with the last.' }; }
  const byId = new Map();
  for (const s of sightings) { if (count[s.id] >= 2) { (byId.get(s.id) || byId.set(s.id, []).get(s.id)).push(s); } }
  const grade = (state) => {
    const all = [];
    let behind = 0;
    for (const s of sightings) { const X = state.points.get(s.id); if (!X || state.cams[s.v].none) { continue; } const p = shows(state.cams[s.v], state.f, X); all.push(Math.hypot(p[0] - s.x, p[1] - s.y) * long); if (p[2] < 0.05) { behind++; } }
    return { miss: percentile(all, 0.5), worst: percentile(all, 0.9), behind, seen: all.length };
  };
  // Where films can check each other, the answer is built up film by film (buildUp). Where they cannot, or two
  // films place too few lights between them to build on (a light of few parts, or one of which each film sees
  // little: forty lights and more are wanted), every sensible guess at how the person walked round is tried, and
  // the one the pictures agree with best is kept, which serves such lights better.
  let tried = [], left = [];
  const built = checked && options.build !== false ? buildUp(views, sightings, check, options) : null;
  if (built && built.state.points.size >= 6 && (built.well >= (options.wellEnough || 40) || options.build === true)) {
    left = built.left;
    for (let n = sightings.length - 1; n >= 0; n--) { if (left.includes(sightings[n].v)) { count[sightings[n].id]--; sightings.splice(n, 1); } }      // (a film left out says nothing)
    for (const [id, list] of [...byId]) { const kept = list.filter((s) => !left.includes(s.v)); if (kept.length) { byId.set(id, kept); } else { byId.delete(id); } }
    tried = [{ guess: { turn: 0, way: 0, built: true }, state: built.state, ...grade(built.state) }];
  }
  const turns = options.turn ? [options.turn, options.turn * 0.6, options.turn * 1.5] : [90, 60, 45, 30, 120, 20];
  const ways = options.way ? [options.way, -options.way] : [1, -1];
  const guesses = [];
  for (const turn of turns) {
    if (turn * (views.length - 1) > 345) { continue; }
    for (const way of ways) { guesses.push({ turn, way }); }
  }
  const build = (guess) => {
    const cams = views.map((_, v) => { const a = guess.way * guess.turn * v * Math.PI / 180; return seeFrom([2.6 * Math.sin(a), 0, 2.6 * Math.cos(a)], [0, 0, 0]); });
    const state = { f: LENS, cams, points: new Map() };
    for (const [id, list] of byId) { const X = meet(state.cams, state.f, list.map((s) => [s.v, s.x, s.y, s.w])); if (X) { state.points.set(id, X); } }
    return state;
  };
  for (const guess of tried.length ? [] : guesses) {
    const state = build(guess);
    if (state.points.size < 6) { continue; }
    agree(state, sightings, 12, options);
    tried.push({ guess, state, ...grade(state) });
  }
  if (!tried.length) { return { ok: false, problem: 'The films do not fit together. Film from places further apart, keeping the whole light in the picture.' }; }
  const told = (t) => (options.way && t.guess.way && t.guess.way !== options.way ? 1.35 : 1) * (t.miss + 0.3 * t.worst) * (1 + 3 * t.behind / Math.max(1, t.seen));
  tried.sort((a, b) => told(a) - told(b));
  const best = tried[0];
  // Once the cameras are placed, they are a better judge of a sighting than two films were on their own: a
  // sighting that was doubted is taken back if its line of sight meets another's of the same part (or passes
  // where the part has been put).
  const takeBack = () => {
    if (!doubted.length) { return; }
    const state = best.state, limit = Math.max(3, 4 * grade(state).miss) / long, posed = new Set(sightings.map((s) => s.v)), groups = new Map();
    for (const s of doubted) { if (posed.has(s.v)) { (groups.get(s.id) || groups.set(s.id, []).get(s.id)).push(s); } }
    const fitsAt = (s, X) => { const q = shows(state.cams[s.v], state.f, X); return q[2] > 0.05 && Math.hypot(q[0] - s.x, q[1] - s.y) < limit; };
    const back = new Set();
    for (const [id, loose] of groups) {
      const firm = byId.get(id) || [], all = [...firm, ...loose];
      if (all.length < 2) { continue; }
      if (state.points.has(id)) { for (const s of loose) { if (fitsAt(s, state.points.get(id))) { back.add(s); } } continue; }
      let pick = null;
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          if (all[i].v === all[j].v) { continue; }
          const X = meet(state.cams, state.f, [all[i], all[j]].map((q) => [q.v, q.x, q.y, q.w]));
          if (!X) { continue; }
          const fit = all.filter((q) => fitsAt(q, X));
          if (fit.length >= 2 && new Set(fit.map((q) => q.v)).size >= 2 && (!pick || fit.length > pick.fit.length)) { pick = { X, fit }; }
        }
      }
      if (pick) { state.points.set(id, pick.X); for (const q of pick.fit) { if (loose.includes(q)) { back.add(q); } } }
    }
    for (const q of back) {
      doubted.splice(doubted.indexOf(q), 1); sightings.push(q); count[q.id]++;
      (byId.get(q.id) || byId.set(q.id, []).get(q.id)).push(q);
    }
  };
  // finish the best one off, with parts added that have come into reach, and outliers put aside
  for (let pass = 0; pass < 3; pass++) {
    for (const [id, list] of byId) { if (!best.state.points.has(id) && list.length >= 2) { const X = meet(best.state.cams, best.state.f, list.map((s) => [s.v, s.x, s.y, s.w])); if (X) { best.state.points.set(id, X); } } }
    takeBack();
    agree(best.state, sightings, 25, options);
    const { miss } = grade(best.state), limit = Math.max(3, 4 * miss) / long;
    for (const s of sightings) { const X = best.state.points.get(s.id); if (X) { const p = shows(best.state.cams[s.v], best.state.f, X); if (Math.hypot(p[0] - s.x, p[1] - s.y) > limit) { s.w = Math.min(s.w, 0.02); } } }
  }
  const end = grade(best.state);
  // -- stand it up: up is up for the cameras (held upright), front is where the first one stood --
  const state = best.state;
  let up = [0, 0, 0];
  for (const c of state.cams) { if (!c.none) { up = up.map((v, i) => v - c.R[1][i]); } }
  up = unit(up);
  // (a part put far outside all the rest is a mistake that got through: left out, to be placed along the wire)
  {
    const all = [...state.points.values()], mid = [0, 1, 2].map((i) => percentile(all.map((X) => X[i]), 0.5));
    const out = (X) => Math.hypot(X[0] - mid[0], X[1] - mid[1], X[2] - mid[2]), wide = 3 * percentile(all.map(out), 0.9);
    for (const [id, X] of [...state.points]) { if (out(X) > wide) { state.points.delete(id); } }
  }
  const ids = [...state.points.keys()];
  if (!ids.length) { return { ok: false, problem: 'The films do not fit together. Film from places further apart, keeping the whole light in the picture.' }; }
  const middle = [0, 1, 2].map((i) => ids.reduce((s, id) => s + state.points.get(id)[i], 0) / ids.length);
  const size = 2 * percentile(ids.map((id) => Math.hypot(...state.points.get(id).map((v, i) => v - middle[i]))), 0.9);
  const first = state.cams.find((c) => !c.none);                    // (the front is where the first film that was placed was filmed from)
  const place0 = timesT(first.R, first.t).map((v) => -v);
  let front = [0, 1, 2].map((i) => place0[i] - middle[i]);
  const lift = dot(front, up);
  front = unit(front.map((v, i) => v - lift * up[i]));
  const right = cross(up, front);
  // A part seen from one place only is somewhere along that one line of sight. How far along: as far from that
  // camera as the placed parts nearest it in that camera's picture (what looks close together on a solid thing is
  // about as far away). Failing those, where the wire, running between the placed parts either side, comes nearest.
  //
  // Where films check each other, a part seen from one place only has had no check, and may be a misreading. It
  // is believed only if its line of sight passes where the wire has room for the part: near the straight run
  // between the placed parts either side of it on the wire.
  const along = fillGaps(Array.from({ length: P }, (_, k) => state.points.get(k) || null), P), once = new Map();
  const placedCams = new Set(sightings.map((s) => s.v));
  const lone = sightings.filter((s) => count[s.id] === 1 && placedCams.has(s.v)).map((s) => [s, checked]);
  const roomFor = (id) => {                                        // how far apart the placed parts either side of it on the wire are
    let a = id - 1, b = id + 1;
    while (a >= 0 && !state.points.has(a)) { a--; }
    while (b < P && !state.points.has(b)) { b++; }
    return a >= 0 && b < P ? Math.hypot(...state.points.get(a).map((v, i) => v - state.points.get(b)[i])) : 0.25 * size;
  };
  // Or, where a whole stretch of the wire is seen from one place only (the side of a solid thing that only one film
  // faces), so that the wire's straight run between the placed parts either side cuts through the thing and says
  // nothing: it is believed if it sits where the wire runs in its own film's picture, close to a part next to it
  // on the wire that the same film shows. A misreading lands anywhere in the picture, not beside its neighbors.
  const inFilm = views.map(() => new Map());
  for (const s of sightings) { inFilm[s.v].set(s.id, s); }
  const stride = inFilm.map((map) => { const gaps = []; for (const [id, a] of map) { const b = map.get(id + 1); if (b) { gaps.push(Math.hypot(a.x - b.x, a.y - b.y)); } } return percentile(gaps, 0.5) || 0; });
  const besideWire = (s) => {
    if (!stride[s.v]) { return false; }
    for (let step = 1; step <= 3; step++) {
      for (const id of [s.id - step, s.id + step]) { const o = inFilm[s.v].get(id); if (o && Math.hypot(o.x - s.x, o.y - s.y) <= 3 * stride[s.v] * step) { return true; } }
    }
    return false;
  };
  for (const [s, doubt] of lone) {
    if (state.points.has(s.id) || once.has(s.id)) { continue; }
    const cam = state.cams[s.v], place = timesT(cam.R, cam.t).map((v) => -v), d = unit(timesT(cam.R, [s.x / state.f, s.y / state.f, 1]));
    if (doubt) {
      if (along[s.id]) {
        const reach = dot(along[s.id].map((v, i) => v - place[i]), d), foot = place.map((v, i) => v + reach * d[i]);
        const off = Math.hypot(...foot.map((v, i) => v - along[s.id][i]));
        if (reach > 0.05 && off <= 0.6 * roomFor(s.id) + 0.03 * size) { once.set(s.id, foot); continue; }
      }
      if (!besideWire(s)) { continue; }
      // (how far off: as far from this camera as the wire is there, going by the placed parts either side of it on
      // the wire. The wire's own depth, not that of whatever is beside it in the picture: a string hung about a
      // room has near strands in front of far ones.)
      let a = s.id - 1, b = s.id + 1;
      while (a >= 0 && !state.points.has(a)) { a--; }
      while (b < P && !state.points.has(b)) { b++; }
      const depthOf = (id) => dot(cam.R[2], state.points.get(id)) + cam.t[2];
      const depth = a >= 0 && b < P ? depthOf(a) + (depthOf(b) - depthOf(a)) * (s.id - a) / (b - a) : a >= 0 ? depthOf(a) : b < P ? depthOf(b) : 0;
      if (depth > 0.05) { once.set(s.id, place.map((v, i) => v + depth / dot(cam.R[2], d) * d[i])); }
      continue;
    }
    const beside = [];
    for (const o of sightings) {
      if (o.v !== s.v || !state.points.has(o.id)) { continue; }
      beside.push([Math.hypot(o.x - s.x, o.y - s.y), dot(cam.R[2], state.points.get(o.id)) + cam.t[2]]);
    }
    beside.sort((a, b) => a[0] - b[0]);
    let far = 0;
    if (beside.length >= 3) {
      let sum = 0, total = 0;
      for (const [gap, depth] of beside.slice(0, 4)) { const w = 1 / (gap + 0.01); sum += w * depth; total += w; }
      far = sum / total / dot(cam.R[2], d);                        // that depth, reached along this line of sight
    } else if (along[s.id]) {
      far = dot(along[s.id].map((v, i) => v - place[i]), d);
    }
    if (far > 0.05) { once.set(s.id, place.map((v, i) => v + far * d[i])); }
  }
  const points = new Array(P).fill(null);
  for (const [id, X] of [...state.points, ...once]) { const d = X.map((v, i) => v - middle[i]); points[id] = [dot(d, right), dot(d, up), dot(d, front)]; }
  const layout = toLayout(points);
  // how far round each camera stood from the first, as the answer has it (for the person to check against what they did)
  const bearings = state.cams.map((c) => { if (c.none) { return NaN; } const place = timesT(c.R, c.t).map((v, i) => -v - middle[i]); return Math.atan2(dot(place, right), dot(place, front)) * 180 / Math.PI; });
  const stood = bearings.filter((b) => !isNaN(b)), moves = stood.length > 1 ? stood.slice(1).map((b, i) => ((b - stood[i] + 540) % 360) - 180) : [0];
  const turn = moves.reduce((s, m) => s + m, 0) / moves.length;
  return { ok: true, problem: '', coords: layout.coords, tall: layout.tall, found: ids.length, once: once.size, parts: P, points, miss: end.miss, worst: end.worst,
    check, left, built: !!(best.guess && best.guess.built), places: state.cams.map((c) => { if (c.none) { return null; } const d = timesT(c.R, c.t).map((v, i) => -v - middle[i]); return [dot(d, right), dot(d, up), dot(d, front)]; }),
    lens: state.f, turn: Math.abs(turn), way: turn >= 0 ? 1 : -1, bearings, guess: best.guess, unsure: views.length < 3 && !options.turn, runnerUp: tried[1] ? told(tried[1]) / Math.max(1e-9, told(best)) : Infinity };
}
