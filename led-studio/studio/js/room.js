// The whole scene as one list of lights: every scene's lights, standing where the Scene Builder has them.
// The Effect Wizard draws a whole-scene effect over this list in one go, and each scene is then given its own
// part of the result.

import { shapeOf, rowOf, turnOf, placeFor, sceneTall, sceneDeep, canBend, stringGap, stringShape, perOf } from './builder.js';
import { standing, fillsItself } from './solid.js';
import { MODELS } from './models.js';
import { multiply } from './viewer.js';

// What kind of shape a set of lights makes, so that a layer given "its own copy on each set" is laid out to suit:
// one long run, something flat (a wall, a curtain, a window), or something upright with lights all round it.
function layOf(coords) {
  const n = Math.floor(coords.length / 3), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], coords[3 * i + a]); hi[a] = Math.max(hi[a], coords[3 * i + a]); }
  }
  const ex = hi[0] - lo[0], ey = hi[1] - lo[1], ez = hi[2] - lo[2], sorted = [ex, ey, ez].sort((a, b) => b - a);
  if (n < 3 || sorted[1] < 0.12 * sorted[0]) { return 'line'; }
  if (Math.min(ex, ez) < 0.18 * Math.max(ex, ez, ey)) { return 'flat'; }
  return 'cone';
}

export async function loadRoom() {
  const listed = await (await fetch('api/scenes')).json();
  const saved = await (await fetch('api/builder')).json();
  const left = Array.isArray(saved.out) ? saved.out : [];            // taken out of the scene in the Scene Builder
  const every = listed.scenes.filter((s) => s.setup);                // a set's usual place goes by its turn among them all, as in the Scene Builder
  const ready = every.filter((s) => !left.includes(s.id));
  const parts = [], world = [];
  // The picture's own dots. The Scene Builder draws every LED of a strip that is driven in sections, and one size
  // of dot for each set; the pictures made from this list are drawn the same way (dots, of, sizes below).
  const dotWorld = [], dotOf = [], dotSize = [];
  let first = 0;
  for (let i = 0; i < ready.length; i++) {
    const s = ready[i];
    let layout = null;
    try {
      const res = await fetch('data/layout.json?t=' + Date.now(), { headers: { 'X-Scene': s.id } });
      const got = res.ok ? await res.json() : null;
      if (got && Array.isArray(got.coords) && got.coords.length >= 3 && got.coords.length === got.ledCount * 3 && got.coords.every((v) => typeof v === 'number' && Number.isFinite(v))) { layout = got; }
    } catch (err) { /* drawn as a row instead */ }
    const own = layout ? layout.coords : rowOf(s.leds);
    const wires = layout ? layout.strings : null;
    const count = own.length / 3;
    // A string bent in the Scene Builder runs along its bend here too.
    const known = (s.devices || []).length === 1 && MODELS[s.devices[0].model] ? s.devices[0].model : null;
    const gap = canBend(s, !!layout, known) ? stringGap(s, !!layout) : 0;         // a string that can be bent is drawn at its real length
    const bend = gap && saved.bends && Array.isArray(saved.bends[s.id]) && saved.bends[s.id].length > 1 ? saved.bends[s.id] : null;
    let shape = gap ? stringShape(count, gap, bend) : shapeOf(own, layout ? sceneDeep(own, wires) : 1);
    const per = gap ? perOf(s) : 1;
    let fine = null;
    if (per > 1) {
      // Drawn LED by LED in the Scene Builder (and bent there at any LED): each light here is the middle of its LEDs.
      fine = stringShape(count * per, gap / per, bend);
      const unit = new Float32Array(count * 3);
      for (let k = 0; k < count; k++) {
        for (let j = 0; j < per; j++) { for (let a = 0; a < 3; a++) { unit[3 * k + a] += fine.unit[3 * (k * per + j) + a] / per; } }
      }
      shape = { unit, norm: fine.norm, n: count };
    }
    const strings = (s.devices || []).every((d) => !d.type || d.type === 'twinkly');
    const p = placeFor(saved.objects[s.id], { strings, mapped: !!layout, tall: sceneTall(s.id, own, wires, layout ? layout.tall : 0) }, every.indexOf(s), every.length), m = turnOf(p);
    if (gap) { p.size = 1; p.tall = 1; }                             // a string drawn at its real length is neither scaled nor stretched
    let cx = 0;
    for (let k = 0; k < count; k++) {
      const lx = shape.unit[3 * k] * p.size, ly = shape.unit[3 * k + 1] * p.size * p.tall, lz = shape.unit[3 * k + 2] * p.size;
      const x = m[0] * lx + m[1] * ly + m[2] * lz + p.x;
      world.push(x, m[3] * lx + m[4] * ly + m[5] * lz + p.y, m[6] * lx + m[7] * ly + m[8] * lz + p.z);
      cx += x / count;
    }
    // One light of a kind there is a 3D model of: the model is drawn with it, standing as the light does.
    const model = (s.devices || []).length === 1 && MODELS[s.devices[0].model] ? s.devices[0].model : null;
    // Its dots, as the Scene Builder has them: every LED, at a size that goes by how many there are.
    const seen = fine || shape, dots = fine ? count * per : count;
    const few = dots <= 30 ? 3.2 : dots <= 120 ? 2.2 : dots <= 400 ? 1.4 : 1;
    for (let k = 0; k < dots; k++) {
      const lx = seen.unit[3 * k] * p.size, ly = seen.unit[3 * k + 1] * p.size * p.tall, lz = seen.unit[3 * k + 2] * p.size;
      dotWorld.push(m[0] * lx + m[1] * ly + m[2] * lz + p.x, m[3] * lx + m[4] * ly + m[5] * lz + p.y, m[6] * lx + m[7] * ly + m[8] * lz + p.z);
      dotOf.push(first + (fine ? Math.floor(k / per) : k));
      dotSize.push(model ? (fillsItself(model) ? 0 : 0.55) : few);
    }
    parts.push({ id: s.id, name: s.name, first, count, lay: layOf(own), own, layout, cx, group: s.group || 0, model, stands: model ? standing(model, p, shape.norm, m) : null,
      capacity: layout ? Math.min(...layout.devices.map((d) => d.movieCapacity || 2000)) : 2000 });
    first += count;
  }
  // Left to right across the room: the order a layer runs through the sets when each starts after the last.
  parts.slice().sort((a, b) => a.cx - b.cx).forEach((p, rank) => { p.rank = rank; });

  // For the picture: the room shrunk to fit the viewer, which expects about -1..1 across and 0..1 up.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < first; i++) {
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], world[3 * i + a]); hi[a] = Math.max(hi[a], world[3 * i + a]); }
  }
  const scale = Math.max((hi[0] - lo[0]) / 2, (hi[2] - lo[2]) / 2, hi[1] - lo[1]) || 1, view = new Float64Array(first * 3);
  for (let i = 0; i < first; i++) {
    view[3 * i] = (world[3 * i] - (lo[0] + hi[0]) / 2) / scale;
    view[3 * i + 1] = (world[3 * i + 1] - lo[1]) / scale;
    view[3 * i + 2] = -(world[3 * i + 2] - (lo[2] + hi[2]) / 2) / scale;
  }
  const dots = new Float64Array(dotWorld.length);
  for (let i = 0; i < dotOf.length; i++) {
    dots[3 * i] = (dotWorld[3 * i] - (lo[0] + hi[0]) / 2) / scale;
    dots[3 * i + 1] = (dotWorld[3 * i + 1] - lo[1]) / scale;
    dots[3 * i + 2] = -(dotWorld[3 * i + 2] - (lo[2] + hi[2]) / 2) / scale;
  }
  // A model stands in the picture as its lights do: the room -> picture step above, as a matrix (the viewer turns
  // depth round again as it draws, so here depth is not turned).
  const into = [1 / scale, 0, 0, 0, 0, 1 / scale, 0, 0, 0, 0, 1 / scale, 0, -(lo[0] + hi[0]) / 2 / scale, -lo[1] / scale, -(lo[2] + hi[2]) / 2 / scale, 1];
  for (const p of parts) { if (p.stands) { p.solid = { name: p.model, world: multiply(into, p.stands.world), turn: p.stands.turn }; } }
  // How big to draw each light. The viewer's usual size suits a tree filling the picture, where a light's nearest
  // neighbour is about 0.035 away. Here each set gets a size to match how closely its own lights are packed in
  // this picture: a tree that is a small part of it gets small dots, a roofline's well-spaced lights bigger ones.
  const scales = new Float32Array(first);
  for (const p of parts) {
    const gaps = [], step = Math.max(1, Math.floor(p.count / 150));
    for (let i = p.first; i < p.first + p.count; i += step) {
      let best = Infinity;
      for (let j = p.first; j < p.first + p.count; j++) {
        if (j === i) { continue; }
        const d = (view[3 * i] - view[3 * j]) ** 2 + (view[3 * i + 1] - view[3 * j + 1]) ** 2 + (view[3 * i + 2] - view[3 * j + 2]) ** 2;
        if (d < best && d > 1e-12) { best = d; }
      }
      if (best < Infinity) { gaps.push(Math.sqrt(best)); }
    }
    gaps.sort((x, y) => x - y);
    const typical = gaps.length ? gaps[gaps.length >> 1] : 0.035;
    // No dots for a light whose model is filled in with its sections' colors.
    scales.fill(p.model && fillsItself(p.model) ? 0 : Math.max(0.07, Math.min(1.2, typical / 0.035)), p.first, p.first + p.count);
  }
  const groups = new Set(parts.map((p) => p.group));
  return {
    parts, count: first, coords: Float64Array.from(world), view, high: (hi[1] - lo[1]) / scale || 0, scales, strings: parts.map((p) => [p.first, p.count]),
    // For a picture drawn as the Scene Builder's is (viewer.setRoom): where each dot is, which light it shows, its
    // size, and the Scene Builder's own dot size brought into this picture's scale.
    dots, of: Uint32Array.from(dotOf), sizes: Float32Array.from(dotSize), unit: 0.03 / scale,
    capacity: Math.min(2000, ...parts.map((p) => p.capacity)), current: listed.current,
    together: parts.length < 2 || (groups.size === 1 && !groups.has(0)),       // one sync group: it plays on everything at once
    key: JSON.stringify([parts.map((p) => [p.id, p.count]), saved.objects, saved.bends || null])
  };
}

// What the effect's worker needs to know about the sets of lights.
export const partsFor = (room) => room.parts.map((p) => ({ id: p.id, first: p.first, count: p.count, lay: p.lay, own: p.own, rank: p.rank }));

// One scene's own part of a drawing of the whole scene, or null if that scene is not in it.
export function sliceOf(room, a, sceneId) {
  const part = room.parts.find((p) => p.id === sceneId), n = room.count;
  if (!part || a.data.length !== a.frameCount * n * 4) { return null; }
  const data = new Uint8Array(a.frameCount * part.count * 4);
  for (let f = 0; f < a.frameCount; f++) {
    const from = (f * n + part.first) * 4;
    data.set(a.data.subarray(from, from + part.count * 4), f * part.count * 4);
  }
  return { fps: a.fps, frameCount: a.frameCount, ledCount: part.count, data };
}
