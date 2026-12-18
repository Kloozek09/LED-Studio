// Scene Builder: every scene's lights stand in one room, where each can be moved and turned into place, so the
// picture matches what you see in person. It is only a picture: nothing here is sent to the lights.

import { compile, perspective, lookAt, multiply } from './viewer.js';
import { createSolids, standing, fillsItself } from './solid.js';
import { MODELS } from './models.js';
import { loadRoom, partsFor, sliceOf, deviceData } from './room.js';
import { proportions, knownTall } from './shape.js';
import { ask, askText, tell } from './dialogs.js';

const $ = (s) => document.querySelector(s);
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M10 5.7a9.4 9.4 0 0 1 2-.2c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.6M6.4 7.5A16.5 16.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 3.4-.7"/></svg>';

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  Object.assign(node, props || {});
  for (const k of kids) { node.append(k); }
  return node;
}

const POINT_VS = `
attribute vec3 aPos;
attribute vec3 aCol;
attribute float aSize;
uniform mat4 uMVP;
uniform float uSize;
varying vec3 vCol;
void main() {
  vec4 p = uMVP * vec4(aPos, 1.0);
  gl_Position = aSize > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);       // no size: no dot (its model shows its color)
  gl_PointSize = clamp(uSize * aSize / p.w, 3.0, 96.0);
  vCol = aCol;
}`;

const POINT_FS = `
precision mediump float;
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.38, 0.2, d);
  float halo = pow(1.0 - d, 2.6) * 0.45;
  gl_FragColor = vec4(vCol * (core + halo), 1.0);
}`;

const LINE_VS = `
attribute vec3 aPos;
uniform mat4 uMVP;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); }`;

const LINE_FS = `
precision mediump float;
uniform vec3 uColor;
void main() { gl_FragColor = vec4(uColor, 1.0); }`;

const FOV = 0.7, DEG = Math.PI / 180;
const AXIS_COLOR = ['#ff6b6b', '#5fd38d', '#6aa8ff'], AXIS_NAME = ['X', 'Y', 'Z'];
const MOVE_KEYS = ['x', 'y', 'z'], TURN_KEYS = ['rx', 'ry', 'rz'];
const LIMITS = { x: [-50, 50], y: [-50, 50], z: [-50, 50], size: [0.05, 20], tall: [0.02, 6] };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (deg) => { const d = ((deg + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : d; };
const tidy = (v) => Math.round(v * 1000) / 1000;

// 3x3 turns, written row by row.
function mul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) { o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; }
  }
  return o;
}
const rotX = (d) => { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const rotY = (d) => { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rotZ = (d) => { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const turn = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
// The lights are turned about Z first, then X, then Y (the turn you see from above is always about straight up).
export const turnOf = (p) => mul3(mul3(rotY(p.ry), rotX(p.rx)), rotZ(p.rz));
// The direction each of the three rotations really turns about, given the other two.
const turnAxes = (p) => { const y = rotY(p.ry); return [turn(y, [1, 0, 0]), [0, 1, 0], turn(mul3(y, rotX(p.rx)), [0, 0, 1])]; };

// The range most of the values lie in: a few stray lights must not decide where the middle or the floor is.
function span(values) {
  const s = Float64Array.from(values).sort(), n = s.length;
  return n < 10 ? [s[0], s[n - 1]] : [s[Math.floor(n * 0.02)], s[Math.ceil(n * 0.98) - 1]];
}

// A map's lights as a shape about 1 across, standing on its base at the middle. The map's own axes are kept:
// x left/right, y up, z depth (drawn the same way round as everywhere else in LED Studio).
export function shapeOf(coords, deep) {
  const n = Math.floor(coords.length / 3), xs = [], ys = [], zs = [];
  for (let i = 0; i < n; i++) { xs.push(coords[3 * i]); ys.push(coords[3 * i + 1]); zs.push(coords[3 * i + 2] * (deep || 1)); }
  const [x0, x1] = span(xs), [y0, y1] = span(ys), [z0, z1] = span(zs);
  const across = Math.max(x1 - x0, y1 - y0, z1 - z0) || 1, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const unit = new Float32Array(n * 3), lo = [0, 0, 0], hi = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const p = [(xs[i] - cx) / across, (ys[i] - y0) / across, -(zs[i] - cz) / across];
    for (let a = 0; a < 3; a++) {
      unit[3 * i + a] = p[a];
      lo[a] = i ? Math.min(lo[a], p[a]) : p[a];
      hi[a] = i ? Math.max(hi[a], p[a]) : p[a];
    }
  }
  return { unit, n, lo, hi, norm: { cx, y0, cz, across } };
}

// Lights with no map of their own: a straight row.
export function rowOf(count) {
  const n = clamp(count || 1, 1, 4000), coords = [];
  for (let i = 0; i < n; i++) { coords.push(n > 1 ? i / (n - 1) * 2 - 1 : 0, 0, 0); }
  return coords;
}

// ---------- bending a string ----------
// A string of lights that has no real map (lights LED Studio could not read a map from, or a Govee strip, whose
// shape was only picked from a list) can be bent in the Scene Builder to run as the real one does. The bend is a
// path of points in the string's own space (about one unit across, as shapeOf() leaves a map); the lights are
// spread evenly along it. It belongs to the arrangement, so saved scenes and effects for the whole scene use it.

// Can this scene's lights be bent? Not ones with a real map, nor a light drawn as its 3D model.
export function canBend(scene, mapped, model, source, bend) {
  // Camera maps take precedence over a strip's default straight line.
  if (mapped && source === 'studio' && !(Array.isArray(bend) && bend.length > 1)) { return false; }
  const devices = scene.devices || [];
  // (not a Govee light with a shape of its own, such as a net over a shrub: it is drawn as it is made)
  return !model && (!mapped || (devices.length > 0 && devices.every((d) => d.type === 'govee' && !d.shaped)));
}

// n lights spread evenly along a path, as a shape like shapeOf()'s (with nothing more to scale or centre).
export function bentShape(n, path) {
  const lens = [0];
  for (let i = 1; i < path.length; i++) { lens.push(lens[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2])); }
  const total = lens[lens.length - 1], unit = new Float32Array(n * 3), lo = [0, 0, 0], hi = [0, 0, 0];
  let seg = 1;
  for (let i = 0; i < n; i++) {
    const want = n > 1 ? total * i / (n - 1) : total / 2;
    while (seg < path.length - 1 && lens[seg] < want) { seg++; }
    const span = lens[seg] - lens[seg - 1], t = span > 0 ? (want - lens[seg - 1]) / span : 0;
    for (let a = 0; a < 3; a++) {
      const v = path[seg - 1][a] + (path[seg][a] - path[seg - 1][a]) * t;
      unit[3 * i + a] = v;
      lo[a] = i ? Math.min(lo[a], v) : v;
      hi[a] = i ? Math.max(hi[a], v) : v;
    }
  }
  return { unit, n, lo, hi, norm: { cx: 0, y0: 0, cz: 0, across: 1 } };
}

// How far apart a scene's lights are, in metres, when it is a string that can be bent: what its device says (a
// kind LED Studio knows, or what the Setup Wizard was told), or 8 cm for a string of the usual fairy lights that
// has no map. 0 when it is not known yet, and then it has to be asked for.
// How many LEDs each light of a set really is (a strip driven in sections of six LEDs: 6). A bendable string is
// drawn LED by LED, so that it looks like the thing itself and can be bent at any LED, not only between sections;
// every LED of a section shows that section's color.
export const perOf = (scene) => { const d = (scene.devices || [])[0]; return d && d.per > 1 && (scene.devices || []).length === 1 ? Math.min(60, Math.round(d.per)) : 1; };

export function stringGap(scene, mapped) {
  const devices = scene.devices || [], told = devices.length ? Number(devices[0].spacing) || 0 : 0;
  if (told > 0) { return told / 100; }
  return !mapped && devices.every((d) => !d.type || d.type === 'twinkly') ? 0.08 : 0;
}

// A string of n lights, `gap` apart, lying straight: the path it runs along before anyone has bent it. One unit
// of a string's own space is a metre, so the string is drawn at its real length.
export const straightPath = (n, gap) => { const half = Math.max(1, n - 1) * gap / 2; return [[-half, 0, 0], [half, 0, 0]]; };

// A path made the string's real length: each stretch keeps its direction and its share of the whole. A string
// does not stretch, so a path that is too long or too short (one drawn before the gap was known) is put right.
export function fitPath(path, n, gap) {
  const want = Math.max(1, n - 1) * gap;
  let total = 0;
  for (let i = 1; i < path.length; i++) { total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]); }
  if (!(total > 1e-6) || Math.abs(total - want) < 1e-4) { return path; }
  const k = want / total, out = [path[0].slice()];
  for (let i = 1; i < path.length; i++) { out.push([0, 1, 2].map((a) => out[i - 1][a] + (path[i][a] - path[i - 1][a]) * k)); }
  return out;
}

// The shape of a bendable string: along its bend if it has one, else straight; always at its real length.
export function stringShape(n, gap, bend) {
  return bentShape(n, bend && bend.length > 1 ? fitPath(bend, n, gap) : straightPath(n, gap));
}

function nearSegment(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t);
}

// How tall a scene's lights are drawn for their width, when LED Studio already knows (shape.js: the height kept
// with the scene's map, or 1 for lights whose spacing says they are not a tree). Nothing when it does not know.
export function sceneTall(id, coords, strings, kept) {
  return knownTall(coords, strings, kept);
}
// How deep its lights are drawn for their width: a map makes everything as deep as it is wide. 1 for no change.
export function sceneDeep(coords, strings) {
  const worked = proportions(coords, strings);
  return worked ? worked.deep : 1;
}
// A place for a scene as it is used: the saved one, except that a scene now known to be flat or to have a Height
// of its own does not keep the tree's stretch it was first given.
export function placeFor(saved, o, index, count) {
  const place = saved ? Object.assign({}, saved) : startPlace(o, index, count);
  if (saved && o.tall !== undefined && saved.tall === 2.6) { place.tall = clamp(o.tall, ...LIMITS.tall); }
  return place;
}

// Where an object stands before anyone has moved it: in a row, left to right, on the floor.
export function startPlace(o, index, count) {
  const strings = o.strings, known = o.model && MODELS[o.model];
  return { x: (index - (count - 1) / 2) * 3, y: 0, z: 0, rx: 0, ry: 0, rz: 0, size: known ? known.size : strings ? 1.5 : 1, tall: o.tall !== undefined ? clamp(o.tall, ...LIMITS.tall) : strings && o.mapped ? 2.6 : 1 };
}

// Loading a kept scene replaces the arrangement in use. If that arrangement has changes that are not kept under any
// name, they would be lost for good: so it is asked first. True if the scene may be loaded.
export async function okToLoad(name) {
  let built = null;
  try { built = await (await fetch('api/builder')).json(); } catch (err) { return true; }      // the load itself will say what is wrong
  if (!built || !built.unsaved) { return true; }
  return ask(`Load "${name}"? The arrangement in the Scene Builder has changes that are not saved as a scene. They will be replaced.`, { yes: 'Load' });
}

// host: what LED Studio's page lends it. confirmDelete(what) asks before a delete (and for the Preset Protection
// PIN when that is on); withPin(answer) makes the header that carries the PIN.
export function createBuilder(host) {
  const B = {
    kept: [], current: '', all: [], objects: [], selected: null, mode: 'move', snap: true, grid: 0.5, undo: [], hot: null, drag: null, marker: null,
    cam: { t: [0, 1, 0], yaw: 0.5, pitch: 0.32, dist: 9 }, mvp: null, floor: 6, loaded: false, visible: false, bound: false
  };
  let gl = null, points = null, lines = null, solids = null, posBuf = null, colBuf = null, sizeBuf = null, gridBuf = null, gridParts = null;
  let total = 0, raf = 0, saveTimer = 0, last = 0;

  const glCanvas = () => $('#sb-gl');
  const size = () => { const c = glCanvas(); return [Math.max(1, c.clientWidth), Math.max(1, c.clientHeight)]; };
  const chosen = () => B.objects.find((o) => o.id === B.selected) || null;

  // ---------- the camera ----------

  function view() {
    const c = B.cam, cp = Math.cos(c.pitch);
    const eye = [c.t[0] + Math.sin(c.yaw) * cp * c.dist, c.t[1] + Math.sin(c.pitch) * c.dist, c.t[2] + Math.cos(c.yaw) * cp * c.dist];
    let z = [eye[0] - c.t[0], eye[1] - c.t[1], eye[2] - c.t[2]];
    const zl = Math.hypot(z[0], z[1], z[2]); z = z.map((v) => v / zl);
    let x = [z[2], 0, -z[0]];
    const xl = Math.hypot(x[0], x[2]) || 1; x = [x[0] / xl, 0, x[2] / xl];
    const y = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]];
    return { eye, x, y, z };
  }

  function project(p) {
    const m = B.mvp, [w, h] = size();
    const cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (cw <= 0.0001) { return null; }
    return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / cw * 0.5 + 0.5) * w,
      (1 - ((m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / cw * 0.5 + 0.5)) * h];
  }

  // Where a line from the eye through a point on screen meets the level plane at height y.
  function onLevel(mx, my, y) {
    const [w, h] = size(), v = view(), th = Math.tan(FOV / 2);
    const nx = (mx / w * 2 - 1) * th * w / h, ny = (1 - my / h * 2) * th;
    const d = [0, 1, 2].map((a) => -v.z[a] + v.x[a] * nx + v.y[a] * ny);
    if (Math.abs(d[1]) < 1e-5) { return null; }
    const t = (y - v.eye[1]) / d[1];
    if (t <= 0) { return null; }
    const hit = [v.eye[0] + d[0] * t, y, v.eye[2] + d[2] * t];
    return Math.abs(hit[0]) > 50 || Math.abs(hit[2]) > 50 ? null : hit;
  }

  function fitAll() {
    let lo = [-1, 0, -1], hi = [1, 2, 1];
    if (B.objects.length) {
      lo = [Infinity, Infinity, Infinity]; hi = [-Infinity, -Infinity, -Infinity];
      for (const o of B.objects) {
        for (const c of corners(o)) { for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], c[a]); hi[a] = Math.max(hi[a], c[a]); } }
      }
    }
    const [w, h] = size(), r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    B.cam.t = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    B.cam.dist = clamp(r / Math.tan(FOV / 2) / Math.min(1, w / h) * 1.15, 3, 120);
  }

  function lookFrom(where) {
    if (where === 'front') { B.cam.yaw = 0; B.cam.pitch = 0.12; }
    else if (where === 'side') { B.cam.yaw = Math.PI / 2; B.cam.pitch = 0.12; }
    else if (where === 'top') { B.cam.yaw = 0; B.cam.pitch = 1.5; }
    else { B.cam.yaw = 0.5; B.cam.pitch = 0.32; }
    fitAll();
  }

  // ---------- the lights, as points in the room ----------

  const worldOf = (o, local) => {
    const p = o.place, r = turn(turnOf(p), [local[0] * p.size, local[1] * p.size * p.tall, local[2] * p.size]);
    return [r[0] + p.x, r[1] + p.y, r[2] + p.z];
  };

  // The eight corners of the box around an object, in the room. A flat or single-light object still gets a box to grab.
  function corners(o) {
    const pad = 0.04, out = [];
    for (let i = 0; i < 8; i++) {
      out.push(worldOf(o, [0, 1, 2].map((a) => {
        const thin = o.shape.hi[a] - o.shape.lo[a] < pad * 2;
        return (i >> a) & 1 ? o.shape.hi[a] + (thin ? pad : 0) : o.shape.lo[a] - (thin ? pad : 0);
      })));
    }
    return out;
  }

  function refresh() {
    const twinsOf = (o) => (o.model && MODELS[o.model] && MODELS[o.model].twins) || [];
    const filled = (o) => !!(o.model && solids && solids.ready(o.model) && fillsItself(o.model));
    total = B.objects.reduce((n, o) => n + o.shape.n + twinsOf(o).length, 0);
    const pos = new Float32Array(total * 3), col = new Uint8Array(total * 3), big = new Float32Array(total);
    let at = 0;
    for (const o of B.objects) {
      const p = o.place, m = turnOf(p), u = o.shape.unit, n = o.shape.n;
      const few = n <= 30 ? 3.2 : n <= 120 ? 2.2 : n <= 400 ? 1.4 : 1;
      const on = o.id === B.selected, shade = o.away ? [132, 144, 164] : on ? [255, 226, 184] : [214, 176, 134];
      o.first = at;
      for (let i = 0; i < n; i++, at++) {
        const lx = u[3 * i] * p.size, ly = u[3 * i + 1] * p.size * p.tall, lz = u[3 * i + 2] * p.size;
        pos[3 * at] = m[0] * lx + m[1] * ly + m[2] * lz + p.x;
        pos[3 * at + 1] = m[3] * lx + m[4] * ly + m[5] * lz + p.y;
        pos[3 * at + 2] = m[6] * lx + m[7] * ly + m[8] * lz + p.z;
        col[3 * at] = shade[0]; col[3 * at + 1] = shade[1]; col[3 * at + 2] = shade[2];
        big[at] = filled(o) ? 0 : o.model ? 0.55 : few;      // on a model the sections sit close together: small dots; none where the model itself is filled in
      }
      // The second light of a section that is two lights (models.js): a dot of its own, straight after the object's
      // sections, that copies its section's color.
      o.twins = [];
      for (const [of, where] of twinsOf(o)) {
        if (!(of < n)) { continue; }
        const k = o.shape.norm, q = [(where[0] - k.cx) / k.across, (where[1] - k.y0) / k.across, -(where[2] - k.cz) / k.across];
        const lx = q[0] * p.size, ly = q[1] * p.size * p.tall, lz = q[2] * p.size;
        pos[3 * at] = m[0] * lx + m[1] * ly + m[2] * lz + p.x;
        pos[3 * at + 1] = m[3] * lx + m[4] * ly + m[5] * lz + p.y;
        pos[3 * at + 2] = m[6] * lx + m[7] * ly + m[8] * lz + p.z;
        col[3 * at] = shade[0]; col[3 * at + 1] = shade[1]; col[3 * at + 2] = shade[2];
        big[at] = filled(o) ? 0 : 0.55;
        o.twins.push({ at, of: o.first + of });
        at++;
      }
    }
    B.pos = pos; B.col = col;
    if (!gl) { return; }
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, sizeBuf); gl.bufferData(gl.ARRAY_BUFFER, big, gl.DYNAMIC_DRAW);
    // The floor reaches a little past the farthest object.
    const reach = B.objects.reduce((r, o) => Math.max(r, Math.abs(o.place.x) + 2, Math.abs(o.place.z) + 2), 6);
    const floor = Math.min(50, Math.ceil(reach));
    if (floor !== B.floor || !gridParts) { B.floor = floor; drawFloor(); }
  }

  // The floor grid: fine lines every grid step, stronger ones every whole unit, and the X and Z lines through the middle.
  function drawFloor() {
    if (!gl) { return; }
    const f = B.floor, fine = [], whole = [], xLine = [-f, 0, 0, f, 0, 0], zLine = [0, 0, -f, 0, 0, f];
    const steps = Math.round(f / B.grid);
    for (let i = -steps; i <= steps; i++) {
      const v = i * B.grid, isWhole = Math.abs(v - Math.round(v)) < 1e-6;
      if (i === 0) { continue; }
      (isWhole ? whole : fine).push(v, 0, -f, v, 0, f, -f, 0, v, f, 0, v);
    }
    const all = new Float32Array([...fine, ...whole, ...xLine, ...zLine]);
    gridParts = { fine: fine.length / 3, whole: whole.length / 3 };
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
  }

  // ---------- drawing ----------

  function draw() {
    const canvas = glCanvas(), over = $('#sb-over');
    const dpr = Math.min(window.devicePixelRatio || 1, 2), [cw, ch] = size();
    const w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    for (const c of [canvas, over]) { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
    const v = view();
    B.mvp = multiply(perspective(FOV, w / h, 0.1, 400), lookAt(v.eye, B.cam.t));

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.016, 0.02, 0.028, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (gridParts) {
      const strong = B.mode === 'place' ? 1.9 : 1;
      gl.useProgram(lines);
      gl.uniformMatrix4fv(gl.getUniformLocation(lines, 'uMVP'), false, B.mvp);
      const a = gl.getAttribLocation(lines, 'aPos'), tint = gl.getUniformLocation(lines, 'uColor');
      gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
      gl.uniform3f(tint, 0.03 * strong, 0.036 * strong, 0.045 * strong);
      gl.drawArrays(gl.LINES, 0, gridParts.fine);
      gl.uniform3f(tint, 0.075 * strong, 0.088 * strong, 0.105 * strong);
      gl.drawArrays(gl.LINES, gridParts.fine, gridParts.whole);
      gl.uniform3f(tint, 0.34, 0.12, 0.12);
      gl.drawArrays(gl.LINES, gridParts.fine + gridParts.whole, 2);
      gl.uniform3f(tint, 0.12, 0.2, 0.36);
      gl.drawArrays(gl.LINES, gridParts.fine + gridParts.whole + 2, 2);
    }

    paintPlaying();
    const behind = drawModels();

    if (total) {
      // Lights behind a model are hidden by it: they are tested against the depth the models left, without
      // writing any of their own (they are glows, and add up).
      if (behind) { gl.enable(gl.DEPTH_TEST); gl.depthMask(false); }
      gl.useProgram(points);
      gl.uniformMatrix4fv(gl.getUniformLocation(points, 'uMVP'), false, B.mvp);
      gl.uniform1f(gl.getUniformLocation(points, 'uSize'), 0.03 * h);        // small, as lights are in every other picture
      const aPos = gl.getAttribLocation(points, 'aPos'), aCol = gl.getAttribLocation(points, 'aCol'), aSize = gl.getAttribLocation(points, 'aSize');
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 3, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, sizeBuf); gl.enableVertexAttribArray(aSize); gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, total);
      if (behind) { gl.disable(gl.DEPTH_TEST); gl.depthMask(true); }
      gl.disableVertexAttribArray(aCol); gl.disableVertexAttribArray(aSize);
    }
    drawOver(over, dpr);
  }

  // ---------- what each scene is playing, shown on its own lights ----------
  // Every few seconds each scene is asked what it is playing. An effect that is playing is drawn here for that
  // scene's lights (a whole-scene effect: for the whole scene, and this scene's part taken) and run on the picture.
  // It starts when the Scene Builder notices it, so it is not in step with the real lights to the frame.
  const playing = {};         // scene id -> a successfully drawn animation
  let playTimer = 0, playGeneration = 0, checking = false;

  function invalidatePlaying(wholeOnly = false) {
    playGeneration++;         // don't put a late worker result on a different map or arrangement
    for (const [id, p] of Object.entries(playing)) {
      if (!wholeOnly || p.whole) { delete playing[id]; }
    }
  }

  function drawScript(design, coords, parts, capacity, source) {
    return new Promise((resolve, reject) => {
      const w = new Worker('js/effect-worker.js');
      const giveUp = setTimeout(() => { w.terminate(); reject(new Error('too slow')); }, 20000);
      w.onmessage = (e) => {
        clearTimeout(giveUp); w.terminate();
        if (e.data.type === 'error') { reject(new Error(e.data.message)); }
        else { resolve({ fps: e.data.fps, frameCount: e.data.frameCount, ledCount: e.data.ledCount, data: new Uint8Array(e.data.data) }); }
      };
      w.onerror = (e) => { clearTimeout(giveUp); w.terminate(); reject(new Error(e.message)); };
      w.postMessage({ script: design.script, coords, maxFrameRate: source.playbackFps || design.fps || 12, movieCapacity: capacity || 2000,
        liveFps: source.playbackFps, liveSeconds: design.liveSeconds,
        profile: source.profile, overrides: design.settings || null, parts: parts || null, ...deviceData(source) });
    });
  }

  async function watchPlaying() {
    if (!B.visible || checking) { return; }
    checking = true;
    try { await checkPlaying(playGeneration); } finally { checking = false; }
  }

  async function playingJSON(path, headers) {
    // A stalled request for one device must not block polling all the others indefinitely.
    const attempt = new AbortController();
    const timer = setTimeout(() => attempt.abort(), 15000);
    try {
      const res = await fetch(path, { headers, signal: attempt.signal });
      return res.ok ? await res.json() : null;
    } finally { clearTimeout(timer); }
  }

  async function checkPlaying(generation) {
    let room;
    const whole = new Map();
    for (const o of B.objects.slice()) {
      if (!B.visible || generation !== playGeneration) { return; }
      try {
        const headers = { 'X-Scene': o.id };
        const s = await playingJSON('../api/state', headers);
        if (!s) { continue; }
        if (!B.visible || generation !== playGeneration) { return; }
        if (s.map && s.map !== o.map) {
          delete playing[o.id];
          if (await flush()) { await load(); }
          return;
        }
        const id = s.on && s.current ? s.current : null;
        const key = JSON.stringify([id, s.map, s.playingRevision]);
        if (id && s.playingRevision && playing[o.id]?.key === key) { continue; }
        delete playing[o.id];
        if (!id || !s.playingRevision) { continue; }
        // Use the script and choices published for these lights, including edits from the mobile view.
        const design = await playingJSON('../api/design/' + encodeURIComponent(id), headers);
        if (!design?.script || !B.visible || generation !== playGeneration) { continue; }
        const together = /^var composition = \{.*"room":true/m.test(design.script);
        let anim;
        if (together) {
          room = room || await loadRoom();
          const choices = JSON.stringify([design.script, design.settings, design.fps, design.liveSeconds]);
          if (!whole.has(choices)) { whole.set(choices, await drawScript(design, room.coords, partsFor(room), room.capacity, room)); }
          anim = sliceOf(room, whole.get(choices), o.id);
        } else {
          anim = await drawScript(design, Float64Array.from(o.coords), null, o.capacity, o);
        }
        if (B.visible && generation === playGeneration && anim?.ledCount === (o.lights || o.shape.n) && anim.frameCount > 0) {
          playing[o.id] = { key, whole: together, anim, started: performance.now() };
        }
      } catch (err) { /* this scene is shown plain */ }
    }
  }

  // Lays the colors of what is playing over the plain ones, for this moment.
  function paintPlaying() {
    if (!B.col || !gl) { return; }
    let any = false;
    const col = B.col.slice();
    for (const o of B.objects) {
      const p = playing[o.id];
      o.live = null;
      if (!p || !p.anim || o.first === undefined) { continue; }
      any = true;
      const a = p.anim, f = Math.floor((performance.now() - p.started) / 1000 * a.fps) % a.frameCount, from = f * a.ledCount * 4;
      const per = o.per || 1;                              // every LED of a light shows that light's color
      for (let i = 0; i < a.ledCount; i++) {
        const s = from + 4 * i, w = a.data[s + 3];
        const r = Math.max(16, Math.min(255, a.data[s] + w)), g = Math.max(16, Math.min(255, a.data[s + 1] + (w * 178 >> 8))), b = Math.max(16, Math.min(255, a.data[s + 2] + (w * 111 >> 8)));
        for (let k = 0; k < per; k++) { const at = 3 * (o.first + i * per + k); col[at] = r; col[at + 1] = g; col[at + 2] = b; }
      }
      o.live = col.subarray(3 * o.first, 3 * (o.first + a.ledCount));        // each section's color now, for the model's own parts
      for (const t of o.twins || []) { col[3 * t.at] = col[3 * t.of]; col[3 * t.at + 1] = col[3 * t.of + 1]; col[3 * t.at + 2] = col[3 * t.of + 2]; }
    }
    if (any || B.wasPlaying) {
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, any ? col : B.col, gl.DYNAMIC_DRAW);
    }
    B.wasPlaying = any;
  }

  // Turns the camera's attention to one object, near enough to see it properly (a wall light is small beside a tree).
  function focusOn(o) {
    const c = corners(o), mid = [0, 1, 2].map((a) => c.reduce((sum, p) => sum + p[a], 0) / c.length);
    const far = Math.max(...c.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2])));
    B.cam.t = mid;
    B.cam.dist = clamp(far * 4.6, 0.45, 120);
    redraw();
  }

  // The 3D models of the lights that have one, each standing where its object stands. They are solid, so they are
  // drawn with depth; the lights themselves are then drawn over them as glowing dots.
  function drawModels() {
    const items = B.objects.filter((o) => o.model && solids.ready(o.model)).map((o) => {
      // The lit parts take their sections' colors: what is playing, or a warm glow when nothing is.
      const idle = o.away ? [0.42, 0.46, 0.53] : o.id === B.selected ? [1, 0.89, 0.72] : [0.8, 0.66, 0.5];
      const at = standing(o.model, o.place, o.shape.norm, turnOf(o.place));
      return { name: o.model, world: at.world, turn: at.turn, body: o.id === B.selected ? 2.6 : 2.1,
        shade: (section) => (o.live && 3 * section + 2 < o.live.length ? [o.live[3 * section] / 255, o.live[3 * section + 1] / 255, o.live[3 * section + 2] / 255] : idle) };
    });
    const drew = solids.draw(B.mvp, items);
    if (drew) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
    return drew;
  }

  function wantModel(name) {
    if (gl) { solids.want(name, () => { refresh(); redraw(); }); }
  }

  // How long the arrows and how wide the rings are: the same on screen however far the camera is.
  const reach = () => B.cam.dist * 0.13;

  function arrowEnds(o) {
    const at = [o.place.x, o.place.y, o.place.z], l = reach();
    return [0, 1, 2].map((a) => [at, at.map((v, i) => v + (i === a ? l : 0))]);
  }

  function ringPoints(o, a) {
    const at = [o.place.x, o.place.y, o.place.z], axis = turnAxes(o.place)[a], r = reach() * 0.8;
    // Two directions square to the axis, to sweep a circle with.
    let u = Math.abs(axis[1]) < 0.9 ? [axis[2], 0, -axis[0]] : [0, axis[2], -axis[1]];
    const ul = Math.hypot(u[0], u[1], u[2]); u = u.map((x) => x / ul);
    const w = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2], axis[0] * u[1] - axis[1] * u[0]];
    const out = [];
    for (let i = 0; i <= 72; i++) {
      const t = i / 72 * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r;
      out.push(project([at[0] + u[0] * c + w[0] * s, at[1] + u[1] * c + w[1] * s, at[2] + u[2] * c + w[2] * s]));
    }
    return out;
  }

  function drawOver(over, dpr) {
    const g = over.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, over.width, over.height);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.font = '500 12px Geist, system-ui, sans-serif';
    g.textAlign = 'center';

    // Names: the chosen set's first, then the others wherever a name would not sit on top of one already written.
    const written = [];
    for (const o of B.objects.slice().sort((a, b) => (b.id === B.selected) - (a.id === B.selected))) {
      const on = o.id === B.selected, c = corners(o).map(project);
      if (on && o.bendable) {
        // A string is marked along its own run (a box round a bent one would take in far more than the string).
        if (B.mode !== 'bend') {
          g.strokeStyle = 'rgba(244, 245, 246, .38)'; g.lineWidth = 9; g.lineCap = 'round';
          g.beginPath();
          let pen = false;
          for (const q of pathOf(o)) { const s = project(worldOf(o, q)); if (!s) { pen = false; continue; } if (pen) { g.lineTo(s[0], s[1]); } else { g.moveTo(s[0], s[1]); pen = true; } }
          g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;
        }
      } else if (on && c.every(Boolean)) {
        g.strokeStyle = 'rgba(244, 245, 246, .38)'; g.lineWidth = 1; g.setLineDash([4, 4]);
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          for (const bit of [1, 2, 4]) { if (!(i & bit)) { g.moveTo(c[i][0], c[i][1]); g.lineTo(c[i | bit][0], c[i | bit][1]); } }
        }
        g.stroke(); g.setLineDash([]);
      }
      const foot = project([o.place.x, o.place.y, o.place.z]);
      if (foot && namesOn()) {
        const text = o.name + (o.away ? ' (not connected)' : '');
        g.fillStyle = 'rgba(8, 9, 10, .72)';
        const wide = g.measureText(text).width + 14, box = [foot[0] - wide / 2, foot[1] + 10, wide, 20];
        if (written.some((w) => box[0] < w[0] + w[2] && w[0] < box[0] + box[2] && box[1] < w[1] + w[3] && w[1] < box[1] + box[3])) { continue; }
        written.push(box);
        g.beginPath(); g.roundRect(foot[0] - wide / 2, foot[1] + 10, wide, 20, 10); g.fill();
        g.fillStyle = on ? '#f4f5f6' : '#9499a1';
        g.fillText(text, foot[0], foot[1] + 24);
      }
    }

    const o = chosen();
    if (o && B.mode === 'bend' && o.bendable) {
      // The path the string runs along, with a handle on each end and on each bend.
      const pts = pathOf(o).map((q) => project(worldOf(o, q)));
      g.strokeStyle = 'rgba(111, 227, 165, .55)'; g.lineWidth = 1.5; g.setLineDash([5, 4]);
      g.beginPath();
      let pen = false;
      for (const p of pts) { if (!p) { pen = false; continue; } if (pen) { g.lineTo(p[0], p[1]); } else { g.moveTo(p[0], p[1]); pen = true; } }
      g.stroke(); g.setLineDash([]);
      pts.forEach((p, i) => {
        if (!p) { return; }
        const hot = B.hot && B.hot.kind === 'bend' && B.hot.i === i, end = i === 0 || i === pts.length - 1;
        g.beginPath(); g.arc(p[0], p[1], hot ? 7 : 5.5, 0, Math.PI * 2);
        g.fillStyle = hot ? '#ffffff' : end ? '#6fe3a5' : '#f4f5f6'; g.fill();
        g.lineWidth = 2; g.strokeStyle = 'rgba(8, 9, 10, .85)'; g.stroke();
      });
      // The light under the mouse, faintly; and the light in hand: one ring, its number, and its arrows off to the side.
      if (B.hot && B.hot.kind === 'bendLight') {
        const p = project(lightPlace(o, B.hot.k));
        if (p) { g.beginPath(); g.arc(p[0], p[1], 8, 0, Math.PI * 2); g.lineWidth = 1.5; g.strokeStyle = 'rgba(244, 245, 246, .55)'; g.stroke(); }
      }
      const hand = jointInHand(), at = hand && project(hand.at);
      if (hand && at) {
        g.beginPath(); g.arc(at[0], at[1], 9, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = '#f4f5f6'; g.stroke();
        const arrows = bendArrows();
        if (arrows.length) {
          const c = arrows[0].p;
          g.strokeStyle = 'rgba(244, 245, 246, .35)'; g.lineWidth = 1; g.setLineDash([2, 3]);
          g.beginPath(); g.moveTo(at[0], at[1]); g.lineTo(c[0], c[1]); g.stroke(); g.setLineDash([]);
          g.font = '600 10px Geist, system-ui, sans-serif';
          for (const arrow of arrows) {
            const { p, q } = arrow, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (len < 8) { continue; }
            const hot = B.hot && B.hot.kind === 'bendAxis' && B.hot.a === arrow.a && B.hot.sign === arrow.sign;
            const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len, s = hot ? 8 : 6.5;
            g.strokeStyle = g.fillStyle = AXIS_COLOR[arrow.a];
            g.globalAlpha = hot ? 1 : arrow.sign > 0 ? 0.95 : 0.5;
            g.lineWidth = hot ? 3 : 2;
            g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
            g.beginPath(); g.moveTo(q[0] + ux * s, q[1] + uy * s); g.lineTo(q[0] - uy * s * 0.5, q[1] + ux * s * 0.5); g.lineTo(q[0] + uy * s * 0.5, q[1] - ux * s * 0.5); g.closePath(); g.fill();
            if (arrow.sign > 0) { g.fillText(AXIS_NAME[arrow.a], q[0] + ux * 15, q[1] + uy * 15 + 3); }
            g.globalAlpha = 1;
          }
          g.fillStyle = '#f4f5f6'; g.beginPath(); g.arc(c[0], c[1], 2.5, 0, Math.PI * 2); g.fill();
          g.font = '500 12px Geist, system-ui, sans-serif';
        }
        const text = `LED ${hand.k + 1} · ${(hand.k * o.gap).toFixed(2)} m`, wide = g.measureText(text).width + 12;
        g.fillStyle = 'rgba(8, 9, 10, .8)'; g.beginPath(); g.roundRect(at[0] - wide / 2, at[1] + 14, wide, 19, 9); g.fill();
        g.fillStyle = '#f4f5f6'; g.fillText(text, at[0], at[1] + 28);
      }
    }
    if (o && B.mode === 'move') {
      arrowEnds(o).forEach(([from, to], a) => {
        const p = project(from), q = project(to);
        if (!p || !q) { return; }
        const hot = B.hot && B.hot.kind === 'axis' && B.hot.i === a, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        g.strokeStyle = g.fillStyle = AXIS_COLOR[a];
        g.globalAlpha = len < 10 ? 0.35 : 1;
        g.lineWidth = hot ? 5 : 3;
        g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
        if (len >= 10) {
          const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len, s = hot ? 13 : 11;
          g.beginPath();
          g.moveTo(q[0] + ux * s, q[1] + uy * s);
          g.lineTo(q[0] - uy * s * 0.5, q[1] + ux * s * 0.5);
          g.lineTo(q[0] + uy * s * 0.5, q[1] - ux * s * 0.5);
          g.closePath(); g.fill();
          g.fillText(AXIS_NAME[a], q[0] + ux * 26, q[1] + uy * 26 + 4);
        }
        g.globalAlpha = 1;
      });
      const p = project([o.place.x, o.place.y, o.place.z]);
      if (p) { g.fillStyle = '#f4f5f6'; g.beginPath(); g.arc(p[0], p[1], 4.5, 0, Math.PI * 2); g.fill(); }
    }
    if (o && B.mode === 'rotate') {
      for (let a = 0; a < 3; a++) {
        const ring = ringPoints(o, a), hot = B.hot && B.hot.kind === 'ring' && B.hot.i === a;
        g.strokeStyle = g.fillStyle = AXIS_COLOR[a];
        g.lineWidth = hot ? 4.5 : 2.5;
        g.beginPath();
        let pen = false;
        for (const p of ring) {
          if (!p) { pen = false; continue; }
          if (pen) { g.lineTo(p[0], p[1]); } else { g.moveTo(p[0], p[1]); pen = true; }
        }
        g.stroke();
        const tag = ring[9];
        if (tag) { g.fillText(AXIS_NAME[a], tag[0], tag[1] - 8); }
      }
    }
    if (B.mode === 'place' && B.marker) {
      const p = project(B.marker);
      if (p) {
        g.strokeStyle = '#f4f5f6'; g.lineWidth = 2;
        g.beginPath(); g.arc(p[0], p[1], 8, 0, Math.PI * 2); g.moveTo(p[0] - 14, p[1]); g.lineTo(p[0] + 14, p[1]); g.moveTo(p[0], p[1] - 14); g.lineTo(p[0], p[1] + 14); g.stroke();
        g.fillStyle = '#f4f5f6';
        g.fillText('X ' + tidy(B.marker[0]) + '   Z ' + tidy(B.marker[2]), p[0], p[1] - 22);
      }
    }
  }

  function frame(now) {
    raf = 0;
    if (!B.visible) { return; }
    if (now - last > 30 || B.fresh) { last = now; B.fresh = false; draw(); }
    raf = requestAnimationFrame(frame);
  }
  const namesOn = () => { try { return localStorage.getItem('led-studio-builder-names') !== '0'; } catch (err) { return true; } };
  const redraw = () => { B.fresh = true; if (!raf && B.visible) { raf = requestAnimationFrame(frame); } };

  // ---------- what is under the mouse ----------

  function handleAt(mx, my) {
    const o = chosen();
    if (!o) { return null; }
    let best = null, bestD = 11;
    if (B.mode === 'move') {
      arrowEnds(o).forEach(([from, to], a) => {
        const p = project(from), q = project(to);
        if (!p || !q || Math.hypot(q[0] - p[0], q[1] - p[1]) < 10) { return; }
        const tip = [q[0] + (q[0] - p[0]) * 0.12, q[1] + (q[1] - p[1]) * 0.12];
        const d = nearSegment(mx, my, [p[0] + (q[0] - p[0]) * 0.12, p[1] + (q[1] - p[1]) * 0.12], tip);
        if (d < bestD) { bestD = d; best = { kind: 'axis', i: a }; }
      });
    } else if (B.mode === 'rotate') {
      for (let a = 0; a < 3; a++) {
        const ring = ringPoints(o, a);
        for (let i = 1; i < ring.length; i++) {
          if (!ring[i - 1] || !ring[i]) { continue; }
          const d = nearSegment(mx, my, ring[i - 1], ring[i]);
          if (d < bestD) { bestD = d; best = { kind: 'ring', i: a }; }
        }
      }
    }
    return best;
  }

  // The object whose lights are nearest the mouse; failing that, the one whose box the mouse is inside.
  function objectAt(mx, my) {
    let best = null, bestD = 16 * 16;
    for (const o of B.objects) {
      for (let i = o.first; i < o.first + o.shape.n; i++) {
        const p = project([B.pos[3 * i], B.pos[3 * i + 1], B.pos[3 * i + 2]]);
        if (!p) { continue; }
        const d = (p[0] - mx) * (p[0] - mx) + (p[1] - my) * (p[1] - my);
        if (d < bestD) { bestD = d; best = o; }
      }
    }
    if (best) { return best; }
    let area = Infinity;
    for (const o of B.objects) {
      if (!o.bendable) { continue; }
      const pts = pathOf(o).map((q) => project(worldOf(o, q)));
      for (let i = 1; i < pts.length; i++) { if (pts[i - 1] && pts[i] && nearSegment(mx, my, pts[i - 1], pts[i]) < 14) { return o; } }
    }
    for (const o of B.objects) {
      if (o.bendable) { continue; }
      const c = corners(o).map(project);
      if (!c.every(Boolean)) { continue; }
      const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1 && (x1 - x0) * (y1 - y0) < area) { area = (x1 - x0) * (y1 - y0); best = o; }
    }
    return best;
  }

  // ---------- bending ----------

  // The server keeps a path of at most MOST_POINTS points, none further than REACH from the middle of the string's
  // own space (tidy_bend in server.py). A bend that would not fit is not made, and the string stays as it was.
  const REACH = 500, MOST_POINTS = 16;
  function setBend(o, path) {
    let bend = path && path.length > 1 ? path.map((q) => q.map((v) => +Number(v).toFixed(4))) : null;
    if (bend) { bend = fitPath(bend, o.straight.n, o.gap).map((q) => q.map((v) => +v.toFixed(4))); }
    if (bend && bend.length > MOST_POINTS) { say(`A string can have ${MOST_POINTS - 2} bends at most.`, true); return false; }
    if (bend && bend.some((q) => q.some((v) => !(Math.abs(v) <= REACH)))) { say('That bend would take the string too far out.', true); return false; }
    o.bend = bend;
    o.shape = o.bendable ? stringShape(o.straight.n, o.gap, o.bend) : o.straight;
    return true;
  }
  // A few words under the buttons, gone again after a moment.
  function say(text, bad) {
    const note = $('#sb-note');
    note.textContent = text;
    note.classList.toggle('bad', !!bad);
    setTimeout(() => { if (note.textContent === text) { note.textContent = ''; note.classList.remove('bad'); } }, 3500);
  }
  const pathOf = (o) => o.bend || straightPath(o.straight.n, o.gap);
  // A point in the room, in the string's own space: worldOf() undone.
  function localOf(o, w) {
    const p = o.place, m = turnOf(p), d = [w[0] - p.x, w[1] - p.y, w[2] - p.z];
    return [(m[0] * d[0] + m[3] * d[1] + m[6] * d[2]) / p.size, (m[1] * d[0] + m[4] * d[1] + m[7] * d[2]) / (p.size * p.tall), (m[2] * d[0] + m[5] * d[1] + m[8] * d[2]) / p.size];
  }
  // Where a line from the eye through a point on screen meets the plane that faces the camera through `through`.
  function onFacing(mx, my, through) {
    const [w, h] = size(), v = view(), th = Math.tan(FOV / 2);
    const nx = (mx / w * 2 - 1) * th * w / h, ny = (1 - my / h * 2) * th;
    const d = [0, 1, 2].map((a) => -v.z[a] + v.x[a] * nx + v.y[a] * ny);
    const along = d[0] * v.z[0] + d[1] * v.z[1] + d[2] * v.z[2];
    if (Math.abs(along) < 1e-6) { return null; }
    const t = ((through[0] - v.eye[0]) * v.z[0] + (through[1] - v.eye[1]) * v.z[1] + (through[2] - v.eye[2]) * v.z[2]) / along;
    return t > 0 ? [v.eye[0] + d[0] * t, v.eye[1] + d[1] * t, v.eye[2] + d[2] * t] : null;
  }
  // The light in hand in Bend: the string bends there. It is only a mark until the string is actually bent at it;
  // then a joint is put into the path at that light. (B.joint is the light's number along the string, from 0.)
  const lightPlace = (o, k) => worldOf(o, [o.shape.unit[3 * k], o.shape.unit[3 * k + 1], o.shape.unit[3 * k + 2]]);
  function jointInHand() {
    const o = chosen();
    if (!o || !o.bendable || B.mode !== 'bend' || typeof B.joint !== 'number') { return null; }
    const k = clamp(B.joint, 0, Math.max(0, o.shape.n - 2));
    return { o, k, at: lightPlace(o, k) };
  }
  // The path with a joint at light k (put in if there is none), and where in the path that joint is.
  function jointAtLight(o, k) {
    const path = pathOf(o).map((q) => q.slice()), want = k * o.gap, near = o.gap * 0.25;
    let run = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (Math.abs(run - want) < near) { return { path, j: i - 1 }; }
      if (want < run + len - near) {
        path.splice(i, 0, [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * (want - run) / len));
        return { path, j: i };
      }
      run += len;
    }
    return { path, j: Math.max(0, path.length - 2) };
  }
  // A path without the joints where the string does not turn: only real bends are kept.
  function onlyBends(path) {
    const out = path.map((q) => q.slice());
    for (let i = out.length - 2; i > 0; i--) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
      const ul = Math.hypot(u[0], u[1], u[2]), vl = Math.hypot(v[0], v[1], v[2]);
      if (ul < 1e-6 || vl < 1e-6 || (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (ul * vl) > 0.99996) { out.splice(i, 1); }      // under half a degree
    }
    if (out.length > 2) { return out; }
    // One straight stretch is still a bend if the string no longer lies as an unbent one does: it was turned as a
    // whole, about its first light.
    const d = [out[1][0] - out[0][0], out[1][1] - out[0][1], out[1][2] - out[0][2]], len = Math.hypot(d[0], d[1], d[2]);
    return len > 1e-6 && d[0] / len < 0.99996 ? out : null;
  }
  // Which light a point of the path sits at.
  function lightOfPoint(o, path, i) {
    let run = 0;
    for (let k = 1; k <= i; k++) { run += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1], path[k][2] - path[k - 1][2]); }
    return clamp(Math.round(run / o.gap), 0, Math.max(0, o.shape.n - 2));
  }
  // Six small arrows for the light in hand, along the room's X, Y and Z both ways. They stand a little way off
  // the string (up and to the side on screen), so that they are never in the way of choosing a light on it.
  function bendArrows() {
    const hand = jointInHand();
    if (!hand) { return []; }
    const centre = project(hand.at);
    if (!centre) { return []; }
    // Where they stand: of sixteen places round the light, the one farthest from every light of the string, so
    // that wherever the string runs from here (it may well have been bent this way already) no light is under them.
    const o = hand.o, [w, h] = size(), dots = [];
    for (let k = 0; k < o.shape.n; k++) { const q = project(lightPlace(o, k)); if (q) { dots.push(q); } }
    let ARROWS_OFF = [34, -52], clear = -1;
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + i / 16 * Math.PI * 2, at = [centre[0] + Math.cos(a) * 92, centre[1] + Math.sin(a) * 92];      // straight up first: it wins a tie
      if (at[0] < 60 || at[1] < 60 || at[0] > w - 60 || at[1] > h - 60) { continue; }
      let near = Infinity;
      for (const q of dots) { near = Math.min(near, Math.hypot(q[0] - at[0], q[1] - at[1])); }
      if (near > clear + 0.5) { clear = near; ARROWS_OFF = [at[0] - centre[0], at[1] - centre[1]]; }
    }
    const l = reach() * 0.42, out = [];
    for (let a = 0; a < 3; a++) {
      for (const sign of [1, -1]) {
        const tip = project(hand.at.map((v, i) => v + (i === a ? l * sign : 0)));
        if (tip) { out.push({ a, sign, p: [centre[0] + ARROWS_OFF[0], centre[1] + ARROWS_OFF[1]], q: [tip[0] + ARROWS_OFF[0], tip[1] + ARROWS_OFF[1]] }); }
      }
    }
    return out;
  }
  function bendArrowAt(mx, my) {
    let best = null, bestD = 9;
    for (const arrow of bendArrows()) {
      const { p, q } = arrow;
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 8) { continue; }
      const d = nearSegment(mx, my, [p[0] + (q[0] - p[0]) * 0.3, p[1] + (q[1] - p[1]) * 0.3], [q[0] + (q[0] - p[0]) * 0.15, q[1] + (q[1] - p[1]) * 0.15]);
      if (d < bestD) { bestD = d; best = { kind: 'bendAxis', a: arrow.a, sign: arrow.sign }; }
    }
    return best;
  }
  // Points the stretch that leaves joint j along a direction in the room, keeping its length; the rest of the
  // string follows, each later stretch keeping the way it was heading.
  function aimStretch(o, path, j, dirW) {
    const pivot = path[j], next = path[j + 1], len = Math.hypot(next[0] - pivot[0], next[1] - pivot[1], next[2] - pivot[2]);
    const pw = worldOf(o, pivot), tip = localOf(o, [pw[0] + dirW[0], pw[1] + dirW[1], pw[2] + dirW[2]]);
    const dir = [tip[0] - pivot[0], tip[1] - pivot[1], tip[2] - pivot[2]], dl = Math.hypot(dir[0], dir[1], dir[2]);
    if (!(dl > 1e-9) || !(len > 1e-9)) { return path; }
    const was = [0, 1, 2].map((a) => (next[a] - pivot[a]) / len), now = dir.map((v) => v / dl);
    return path.map((q, k) => (k > j ? swing(q, pivot, was, now) : q.slice()));
  }
  // A point of the string swung about a joint, as the whole rest of a wire swings when it is bent at one place:
  // by the turn that takes the direction `was` to the direction `now`. Corners further along keep their shape.
  function swing(q, pivot, was, now) {
    const d = [q[0] - pivot[0], q[1] - pivot[1], q[2] - pivot[2]];
    let ax = [was[1] * now[2] - was[2] * now[1], was[2] * now[0] - was[0] * now[2], was[0] * now[1] - was[1] * now[0]];
    const sin = Math.hypot(ax[0], ax[1], ax[2]), cos = was[0] * now[0] + was[1] * now[1] + was[2] * now[2];
    if (sin < 1e-9) {
      if (cos > 0) { return q.slice(); }                  // the same way already
      // straight back on itself: half a turn about any line square to it
      const other = Math.abs(was[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      ax = [was[1] * other[2] - was[2] * other[1], was[2] * other[0] - was[0] * other[2], was[0] * other[1] - was[1] * other[0]];
      const l = Math.hypot(ax[0], ax[1], ax[2]);
      ax = ax.map((v) => v / l);
      const along = ax[0] * d[0] + ax[1] * d[1] + ax[2] * d[2];
      return [0, 1, 2].map((a) => pivot[a] + 2 * ax[a] * along - d[a]);
    }
    ax = ax.map((v) => v / sin);
    const along = ax[0] * d[0] + ax[1] * d[1] + ax[2] * d[2];
    const cross = [ax[1] * d[2] - ax[2] * d[1], ax[2] * d[0] - ax[0] * d[2], ax[0] * d[1] - ax[1] * d[0]];
    return [0, 1, 2].map((a) => pivot[a] + d[a] * cos + cross[a] * sin + ax[a] * along * (1 - cos));
  }

  // What is under the mouse in Bend. A light that is right under it comes first, then an arrow, then whatever of
  // the string is merely near: so an arrow can never keep a light from being picked.
  function bendPick(mx, my) {
    const o = chosen();
    if (!o || !o.bendable || B.mode !== 'bend') { return null; }
    const near = bendAt(mx, my, 5);
    return near || bendArrowAt(mx, my) || bendAt(mx, my);
  }

  // What of the chosen string is under the mouse: a handle of its path (an end, or a bend), or one of its lights.
  function bendAt(mx, my, within) {
    const o = chosen();
    if (!o || !o.bendable || B.mode !== 'bend') { return null; }
    let best = null, bestD = within || 10;
    pathOf(o).forEach((q, i) => { const p = project(worldOf(o, q)); if (p) { const d = Math.hypot(p[0] - mx, p[1] - my); if (d < bestD) { bestD = d; best = { kind: 'bend', i }; } } });
    if (best) { return best; }
    bestD = within || 12;
    for (let k = 0; k < o.shape.n; k++) {
      const p = project(lightPlace(o, k));
      if (!p) { continue; }
      const d = Math.hypot(p[0] - mx, p[1] - my);
      if (d < bestD) { bestD = d; best = { kind: 'bendLight', k: Math.min(k, Math.max(0, o.shape.n - 2)) }; }
    }
    return best;
  }

  // A string set up before LED Studio asked how far apart its lights are cannot be drawn at its real length, or
  // bent, until that is known: it is asked for the first time the string is chosen in Bend, and kept with the
  // device.
  let askingGap = false;
  async function wantGap() {
    const o = chosen();
    if (askingGap || B.mode !== 'bend' || !o || !o.needsGap) { return; }
    askingGap = true;
    try {
      const said = await askText(`Distance between lights on "${o.name}", in centimeters:`, '', { max: 6, yes: 'Save' });
      const cm = Number(String(said || '').replace(',', '.'));
      if (said === null) { return; }
      if (!(cm >= 0.2 && cm <= 200)) { await tell('Give the distance in centimeters, from the middle of one light to the middle of the next: a number from 0.2 to 200.'); return; }
      const res = await fetch('api/device/spacing', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Scene': o.id }, body: JSON.stringify({ target: o.needsGap.target, spacing: cm }) });
      if (res.status === 409) { await tell('The device changed. Reload and try again.'); return; }
      if (!res.ok) { await tell('That could not be saved. ' + (await res.text())); return; }
      B.all = [];
      await load();
    } catch (err) {
      await tell('That could not be saved: the server did not answer.');
    } finally { askingGap = false; }
  }

  // ---------- changing things ----------

  const snapTo = (v) => (B.snap ? Math.round(v / B.grid) * B.grid : v);
  const places = () => Object.assign(Object.fromEntries(B.objects.map((o) => [o.id, Object.assign({}, o.place)])), { bends: Object.fromEntries(B.objects.map((o) => [o.id, o.bend ? o.bend.map((q) => q.slice()) : null])) });

  function remember() {
    B.undo.push(JSON.stringify(places()));
    if (B.undo.length > 60) { B.undo.shift(); }
    $('#sb-undo').disabled = false;
  }

  function undo() {
    if (B.loading) { return; }
    const was = B.undo.pop();
    $('#sb-undo').disabled = !B.undo.length;
    if (!was) { return; }
    const old = JSON.parse(was);
    for (const o of B.objects) {
      if (old[o.id]) { o.place = old[o.id]; }
      if (old.bends && o.id in old.bends) { setBend(o, old.bends[o.id]); }
    }
    changed();
  }

  function changed() {
    for (const o of B.objects) {
      const p = o.place;
      for (const k of MOVE_KEYS) { p[k] = tidy(clamp(p[k], -50, 50)); }
      for (const k of TURN_KEYS) { p[k] = Math.round(wrap(p[k]) * 10) / 10; }
      p.size = tidy(clamp(p.size, LIMITS.size[0], LIMITS.size[1]));
      p.tall = +clamp(p.tall, ...LIMITS.tall).toFixed(4);
    }
    refresh(); showFields(); redraw();
    saveSoon();
  }

  // Changes are saved half a second after the last of them, one save at a time. flush() saves at once whatever is
  // still waiting (the page is being left, or the scene is about to be kept) and says whether everything is saved.
  let saving = Promise.resolve(true), saveFailed = false;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = 0; saving = saving.then(save); }, 500);
  }
  function flush() {
    if (saveTimer || saveFailed) { clearTimeout(saveTimer); saveTimer = 0; saving = saving.then(save); }      // (a save that failed is tried again)
    return saving;
  }

  async function save() {
    const note = $('#sb-note');
    // An object taken out before the delay ends still needs its last move or bend saved with that change.
    const all = B.all, sending = {}, bending = {}, out = {};
    for (const o of all) {
      if (JSON.stringify(o.place) !== o.kept) { sending[o.id] = { ...o.place }; }
      const bend = JSON.stringify(o.bend || null);
      if (bend !== o.keptBend) { bending[o.id] = JSON.parse(bend); }
      if (o.out !== o.keptOut) { out[o.id] = o.out; }
    }
    try {
      const res = await fetch('api/builder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ objects: sending, grid: B.grid, snap: B.snap, bends: bending, out }) });
      if (!res.ok) { throw new Error(await res.text()); }
      for (const o of all) {
        if (o.id in sending) { o.kept = JSON.stringify(sending[o.id]); }
        if (o.id in bending) { o.keptBend = JSON.stringify(bending[o.id]); }
        if (o.id in out) { o.keptOut = out[o.id]; }
      }
      if (note.classList.contains('bad')) { note.textContent = ''; }
      if (Object.keys(sending).length || Object.keys(bending).length || Object.keys(out).length) {
        B.moved = true;
        invalidatePlaying(true);
      }
      note.classList.remove('bad');
      saveFailed = false;
      return true;
    } catch (err) {
      note.textContent = 'This could not be saved: ' + (err.message || 'the server did not answer');
      note.classList.add('bad');
      saveFailed = true;
      return false;
    }
  }

  function select(id) {
    if (id !== B.selected) { B.joint = null; }
    B.selected = id;
    if (B.mode === 'bend' && !(chosen() && (chosen().bendable || chosen().needsGap))) { B.mode = 'move'; setMode('move'); }       // Bend is only for a string that can be bent
    refresh(); showList(); showFields(); redraw();
  }

  function setMode(mode) {
    B.mode = mode; B.hot = null; B.marker = null; B.joint = null;
    for (const b of document.querySelectorAll('#sb-modes button')) { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-pressed', b.dataset.mode === mode); }
    $('#sb-hint').textContent = '';
    glCanvas().style.cursor = mode === 'place' ? 'crosshair' : '';
    $('#sb-bend-go').classList.toggle('on', mode === 'bend');
    redraw();
    wantGap();
  }

  // ---------- the panel ----------

  // "Remove from scene" / "Add to scene": a set taken out keeps its place but is left out of the picture, and of
  // effects made for the whole scene, until it is added back.
  async function setOut(o, out) {
    o.out = out;
    B.objects = B.all.filter((x) => !x.out);
    if (out && B.selected === o.id) { B.selected = null; }
    refresh(); drawFloor(); showList(); showFields(); setMode(B.mode);
    saveSoon();
    return flush();
  }

  // ---------- saved scenes ----------
  // The arrangement can be kept under a name and brought back later. "Save scene" asks for the name (the one in
  // use is offered, and saving under it again replaces it); "Load scene" lists what has been kept.

  function popUnder(button, key, label) {
    const old = document.querySelector('.wz-pop');
    if (old) { if (old.shut) { old.shut(); } else { old.remove(); } if (old.dataset.k === key) { return null; } }
    const pop = el('div', { className: 'wz-pop sb-pop' });
    pop.dataset.k = key;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', label);
    const away = (e) => { if (!pop.contains(e.target) && e.target !== button) { pop.shut(); } };
    const onKey = (e) => { if (e.key === 'Escape') { pop.shut(); button.focus(); } };
    pop.shut = () => { pop.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', onKey); };
    pop.place = () => {
      const at = button.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, at.right - pop.offsetWidth)) + 'px';
      pop.style.top = (at.bottom + 6) + 'px';
    };
    document.body.append(pop);
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', onKey);
    return pop;
  }

  async function sceneAction(body, done, headers) {
    const note = $('#sb-note');
    try {
      if (!await flush()) { return false; }                 // what is on screen is what gets kept; it could not be saved, and says so
      const res = await fetch('api/builder', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body) });
      if (!res.ok) { throw new Error(await res.text()); }
      if (body.load) { B.all = []; B.undo = []; $('#sb-undo').disabled = true; B.moved = true; }      // the places on screen are dropped for the loaded ones
      await load();
      note.textContent = done;
      note.classList.remove('bad');
      setTimeout(() => { if (note.textContent === done) { note.textContent = ''; } }, 3500);       // said, then gone
      return true;
    } catch (err) {
      note.textContent = err.message || 'The server did not answer.';
      note.classList.add('bad');
      return false;
    }
  }

  function keepMenu(button) {
    const pop = popUnder(button, 'keep', 'Save scene');
    if (!pop) { return; }
    const name = el('input', { type: 'text', maxLength: 40, value: B.current, placeholder: 'Name this scene' });
    name.setAttribute('aria-label', 'Name of the scene');
    const go = el('button', { type: 'button', className: 'primary', textContent: 'Save' });
    const keep = async () => {
      const text = name.value.trim().replace(/\s+/g, ' ');
      if (!text) { name.focus(); return; }
      if (B.kept.includes(text) && text !== B.current && !await ask(`Replace the saved scene "${text}" with this one?`)) { return; }
      pop.shut();
      await sceneAction({ keep: text }, `Saved as "${text}"`);
    };
    go.addEventListener('click', keep);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { keep(); } });
    pop.append(el('div', { className: 'sb-pop-name' }, name, go));
    pop.place();
    name.focus(); name.select();
  }

  function loadMenu(button) {
    const pop = popUnder(button, 'load', 'Load scene');
    if (!pop) { return; }
    if (!B.kept.length) { pop.append(el('p', { className: 'empty-note', textContent: 'No saved scenes yet.' })); }
    for (const text of B.kept) {
      const open = el('button', { type: 'button', className: 'sb-pop-open' + (text === B.current ? ' on' : ''), textContent: text });
      open.addEventListener('click', async () => { pop.shut(); await flush(); if (await okToLoad(text)) { await sceneAction({ load: text }, `Loaded "${text}"`); } });
      const bin = el('button', { type: 'button', className: 'sb-pop-bin', title: 'Delete this saved scene', textContent: '\u00d7' });
      bin.setAttribute('aria-label', 'Delete the saved scene ' + text);
      bin.addEventListener('click', async () => {
        pop.shut();
        const sure = await host.confirmDelete(`the saved scene "${text}"`, 'The lights stay where they are now.');
        if (!sure) { return; }
        await sceneAction({ forget: text }, `Deleted "${text}"`, host.withPin(sure));
      });
      pop.append(el('div', { className: 'sb-pop-row' }, open, bin));
    }
    pop.place();
  }

  function showList() {
    const list = $('#sb-list');
    list.replaceChildren();
    for (const o of B.all) {
      const b = el('button', { type: 'button', className: 'sb-item' + (o.id === B.selected ? ' on' : '') + (o.out ? ' out' : ''), disabled: o.out },
        el('strong', { textContent: o.name }),
        el('span', { textContent: o.per > 1 ? `${o.shape.n.toLocaleString()} LEDs · ${o.lights} sections of ${o.per}`
          : o.shape.n.toLocaleString() + (o.shape.n === 1 ? ' light' : ' lights') + (o.mapped ? '' : ' · no map, shown as a row') }));
      if (o.away) { b.append(el('span', { className: 'dev-away', textContent: 'Not connected' })); }
      b.setAttribute('aria-pressed', o.id === B.selected);
      b.addEventListener('click', () => { const pick = o.id !== B.selected; select(pick ? o.id : null); if (pick) { focusOn(o); } });
      // The end of the card: green with an eye while the set is in the scene, grey with the eye struck out when not.
      const swap = el('button', { type: 'button', className: 'sb-swap' + (o.out ? '' : ' in'), title: o.out ? 'Add to scene' : 'Remove from scene' });
      swap.innerHTML = o.out ? EYE_OFF : EYE;
      swap.setAttribute('aria-label', (o.out ? 'Add to scene: ' : 'Remove from scene: ') + o.name);
      swap.setAttribute('aria-pressed', String(!o.out));
      swap.addEventListener('click', () => setOut(o, !o.out));
      list.append(el('div', { className: 'sb-row' + (o.id === B.selected ? ' on' : '') + (o.out ? ' out' : '') }, b, swap));
    }
  }

  function showFields() {
    const o = chosen();
    $('#sb-fields').hidden = !o;
    if (!o) { return; }
    $('#sb-name').textContent = o.name;
    // A string that can be bent is drawn at its real length, so it has no Size or Height to set; it has Bend instead.
    const strip = !!(o.bendable || o.needsGap);
    $('#sb-size-box').hidden = strip;
    $('#sb-bend-box').hidden = !strip;
    $('#sb-straight').hidden = !o.bend;
    const led = $('#sb-bend-led');
    led.max = Math.max(1, o.shape.n - 1);
    if (document.activeElement !== led) { led.value = (typeof B.joint === 'number' ? clamp(B.joint, 0, Math.max(0, o.shape.n - 2)) : 0) + 1; }
    for (const input of document.querySelectorAll('#sb-fields [data-field]')) {
      if (document.activeElement !== input) { input.value = o.place[input.dataset.field]; }
      if (MOVE_KEYS.includes(input.dataset.field)) { input.step = B.grid; }
    }
  }

  // ---------- the mouse ----------

  function bind() {
    const c = glCanvas();
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      const [mx, my] = at(e);
      c.setPointerCapture(e.pointerId);
      const d = { x: mx, y: my, lastX: mx, lastY: my, moved: false, kind: 'orbit', kept: false };
      B.drag = d;
      const first = e.button === 0 ? bendPick(mx, my) : null, arrow = first && first.kind === 'bendAxis' ? first : null;
      if (arrow) {
        const hand = jointInHand(), axis = [0, 1, 2].map((a) => (a === arrow.a ? arrow.sign : 0));
        const made = jointAtLight(hand.o, hand.k);
        d.kind = 'bendAxis'; d.was = JSON.stringify(places());
        // A click on an arrow sends the string straight along it from here on, a square bend that way (done when the
        // button comes up without the mouse having moved). A drag leans the stretch towards the arrow or away
        // from it, in the plane the two make.
        const pw = worldOf(hand.o, made.path[made.j]), tw = worldOf(hand.o, made.path[made.j + 1]);
        let dir = [tw[0] - pw[0], tw[1] - pw[1], tw[2] - pw[2]];
        const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        dir = dir.map((v) => v / dl);
        const dot = clamp(dir[0] * axis[0] + dir[1] * axis[1] + dir[2] * axis[2], -1, 1);
        let side = dir.map((v, a) => v - axis[a] * dot);
        let sl = Math.hypot(side[0], side[1], side[2]);
        if (sl < 1e-4) { const v = view(); side = v.x.map((val, a) => val - axis[a] * (v.x[0] * axis[0] + v.x[1] * axis[1] + v.x[2] * axis[2])); sl = Math.hypot(side[0], side[1], side[2]) || 1; }
        const p = project(pw), q = project(pw.map((v, a) => v + axis[a]));
        const pl = p && q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0;
        d.path = made.path; d.j = made.j; d.axis = axis; d.side = side.map((v) => v / sl); d.angle = Math.acos(dot);
        d.along = pl > 1 ? [(q[0] - p[0]) / pl, (q[1] - p[1]) / pl] : [1, 0];
        return;
      }
      if (e.button === 2 || e.button === 1 || e.shiftKey) { d.kind = 'pan'; return; }
      const bendHit = bendAt(mx, my);
      if (bendHit) {
        const o = chosen();
        if (bendHit.kind === 'bendLight') {              // a light of the string: it is the one in hand now
          d.kind = 'joint';
          B.joint = bendHit.k;
          showFields(); redraw();
          return;
        }
        // A handle (an end, or a bend): it can be swung about the joint before it. How long each stretch is is
        // kept as it is dragged: a string does not stretch.
        const path = pathOf(o).map((q) => q.slice());
        d.kind = 'bend'; d.was = JSON.stringify(places());
        d.path = path; d.i = bendHit.i;
        B.joint = lightOfPoint(o, path, bendHit.i);
        d.lens = path.map((q, i) => (i ? Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1], q[2] - path[i - 1][2]) : 0));
        showFields();
        return;
      }
      const handle = handleAt(mx, my), o = chosen();
      if (handle && o) {
        d.kind = handle.kind; d.i = handle.i; d.from = Object.assign({}, o.place);
        const origin = project([o.place.x, o.place.y, o.place.z]);
        if (handle.kind === 'axis') {
          const tip = project([0, 1, 2].map((a) => [o.place.x, o.place.y, o.place.z][a] + (a === handle.i ? 1 : 0)));
          d.per = origin && tip ? [tip[0] - origin[0], tip[1] - origin[1]] : null;      // pixels the mouse moves per unit
        } else {
          const axis = turnAxes(o.place)[handle.i], v = view();
          const toEye = [0, 1, 2].map((a) => v.eye[a] - [o.place.x, o.place.y, o.place.z][a]);
          const tl = Math.hypot(toEye[0], toEye[1], toEye[2]) || 1;
          const facing = (axis[0] * toEye[0] + axis[1] * toEye[1] + axis[2] * toEye[2]) / tl;
          d.centre = origin; d.sign = facing >= 0 ? 1 : -1; d.edgeOn = Math.abs(facing) < 0.25 || !origin;
          d.angle = origin ? Math.atan2(origin[1] - my, mx - origin[0]) : 0; d.sum = 0;
        }
        return;
      }
      const hit = objectAt(mx, my);
      if (hit) {
        if (hit.id !== B.selected) { select(hit.id); }
        d.kind = 'object';
        if (B.mode === 'move') {
          const floor = onLevel(mx, my, hit.place.y);
          if (floor) { d.kind = 'slide'; d.from = Object.assign({}, hit.place); d.off = [hit.place.x - floor[0], hit.place.z - floor[2]]; }
        }
      }
    });

    c.addEventListener('pointermove', (e) => {
      const [mx, my] = at(e), d = B.drag;
      if (!d) {
        const hot = bendPick(mx, my) || handleAt(mx, my);
        if (JSON.stringify(hot) !== JSON.stringify(B.hot)) { B.hot = hot; redraw(); }
        if (B.mode === 'place') {
          const floor = onLevel(mx, my, 0);
          B.marker = floor ? [Math.round(floor[0] / B.grid) * B.grid, 0, Math.round(floor[2] / B.grid) * B.grid] : null;
          redraw();
        } else {
          c.style.cursor = hot ? 'grab' : objectAt(mx, my) ? 'pointer' : '';
        }
        return;
      }
      const dx = mx - d.lastX, dy = my - d.lastY;
      d.lastX = mx; d.lastY = my;
      if (!d.moved && Math.hypot(mx - d.x, my - d.y) < 4) { return; }
      d.moved = true;
      const o = chosen();
      if (d.kind === 'orbit') {
        B.cam.yaw -= dx * 0.008;
        B.cam.pitch = clamp(B.cam.pitch + dy * 0.006, -0.2, 1.5);
      } else if (d.kind === 'pan') {
        const v = view(), k = B.cam.dist * Math.tan(FOV / 2) * 2 / size()[1];
        B.cam.t = B.cam.t.map((t, a) => clamp(t - v.x[a] * dx * k + v.y[a] * dy * k, -60, 60));
      } else if (o && d.kind === 'bendAxis') {
        // Towards the arrow closes the angle between the stretch and it; away opens it. 150 pixels is a quarter turn.
        let angle = clamp(d.angle - ((mx - d.x) * d.along[0] + (my - d.y) * d.along[1]) / 150 * (Math.PI / 2), 0, Math.PI);
        if (B.snap) { angle = Math.round(angle / (15 * DEG)) * 15 * DEG; }
        if (!d.kept) { d.kept = true; B.undo.push(d.was); $('#sb-undo').disabled = false; }
        setBend(o, onlyBends(aimStretch(o, d.path, d.j, [0, 1, 2].map((a) => d.axis[a] * Math.cos(angle) + d.side[a] * Math.sin(angle)))));
        changed();
        return;
      } else if (o && d.kind === 'bend') {
        // The stretch that ends at this handle swings about the joint at its other end, in the plane that faces
        // the camera through that joint, keeping its length. Everything after the handle moves with it, as a
        // wire does when it is bent at one place. (The first handle swings the first stretch about the second.)
        const first = d.i === 0, pivot = d.path[first ? 1 : d.i - 1], len = d.lens[first ? 1 : d.i];
        const pw = worldOf(o, pivot), hit = onFacing(mx, my, pw);
        if (hit && len > 1e-6) {
          const v = view();
          let ax = (hit[0] - pw[0]) * v.x[0] + (hit[1] - pw[1]) * v.x[1] + (hit[2] - pw[2]) * v.x[2], ay = (hit[0] - pw[0]) * v.y[0] + (hit[1] - pw[1]) * v.y[1] + (hit[2] - pw[2]) * v.y[2];
          if (Math.hypot(ax, ay) > 1e-6) {
            let angle = Math.atan2(ay, ax);
            if (B.snap) { angle = Math.round(angle / (15 * DEG)) * 15 * DEG; }       // with Snap on, by fifteen degrees: square corners are easy
            ax = Math.cos(angle); ay = Math.sin(angle);
            // That direction, in the string's own space, at the stretch's own length.
            const tip = localOf(o, [0, 1, 2].map((a) => pw[a] + v.x[a] * ax + v.y[a] * ay)), dir = [tip[0] - pivot[0], tip[1] - pivot[1], tip[2] - pivot[2]];
            const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1, to = [0, 1, 2].map((a) => pivot[a] + dir[a] / dl * len);
            if (!d.kept) { d.kept = true; B.undo.push(d.was); $('#sb-undo').disabled = false; }
            // Everything from the handle on swings with it about the joint, keeping its own corners.
            const from = d.path[d.i], fl = Math.hypot(from[0] - pivot[0], from[1] - pivot[1], from[2] - pivot[2]) || 1;
            const was = [0, 1, 2].map((a) => (from[a] - pivot[a]) / fl), now = [0, 1, 2].map((a) => (to[a] - pivot[a]) / len);
            for (let k = first ? 0 : d.i; k < (first ? 1 : d.path.length); k++) { d.path[k] = swing(d.path[k], pivot, was, now); }
            setBend(o, onlyBends(d.path));
            changed();
          }
        }
        return;
      } else if (o && (d.kind === 'axis' || d.kind === 'ring' || d.kind === 'slide')) {
        if (!d.kept) { d.kept = true; B.undo.push(JSON.stringify(Object.assign(places(), { [o.id]: d.from }))); $('#sb-undo').disabled = false; }
        if (d.kind === 'axis' && d.per) {
          const len = d.per[0] * d.per[0] + d.per[1] * d.per[1];
          if (len > 9) {
            const key = MOVE_KEYS[d.i];
            o.place[key] = snapTo(d.from[key] + ((mx - d.x) * d.per[0] + (my - d.y) * d.per[1]) / len);
          }
        } else if (d.kind === 'ring') {
          if (d.edgeOn) {
            d.sum += dx * 0.6;                         // seen from the side a ring is a line: left and right turns it
          } else {
            const now = Math.atan2(d.centre[1] - my, mx - d.centre[0]);
            let step = now - d.angle;
            if (step > Math.PI) { step -= Math.PI * 2; } else if (step < -Math.PI) { step += Math.PI * 2; }
            d.angle = now; d.sum += step / DEG * d.sign;
          }
          const key = TURN_KEYS[d.i], to = d.from[key] + d.sum;
          o.place[key] = B.snap ? Math.round(to / 15) * 15 : to;
        } else if (d.kind === 'slide') {
          // Seen from low down, a small move of the mouse is a long way across the floor: it is held to three
          // times what the same move would be worth facing the camera, so the lights cannot be flung out of sight.
          const floor = onLevel(mx, my, d.from.y);
          if (floor) {
            let gx = floor[0] + d.off[0] - d.from.x, gz = floor[2] + d.off[1] - d.from.z;
            const far = Math.hypot(gx, gz), most = Math.hypot(mx - d.x, my - d.y) * B.cam.dist * Math.tan(FOV / 2) * 2 / size()[1] * 3;
            if (far > most) { gx *= most / far; gz *= most / far; }
            o.place.x = snapTo(d.from.x + gx); o.place.z = snapTo(d.from.z + gz);
          }
        }
        changed();
        return;
      }
      redraw();
    });

    const end = (e) => {
      const d = B.drag;
      B.drag = null;
      if (d && d.kind === 'bend' && !d.moved) { redraw(); return; }           // a click on a handle only takes that joint in hand
      if (d && d.kind === 'bendAxis' && !d.moved && e.type !== 'pointercancel' && chosen()) {
        B.undo.push(d.was); $('#sb-undo').disabled = false;
        setBend(chosen(), onlyBends(aimStretch(chosen(), d.path, d.j, d.axis)));
        changed();
        return;
      }
      if (!d || d.moved || e.type === 'pointercancel' || d.kind === 'bend' || d.kind === 'joint' || d.kind === 'bendAxis') { return; }
      // A click that did not drag anything.
      const o = chosen();
      if (B.mode === 'place' && d.kind === 'orbit') {
        const floor = onLevel(d.x, d.y, 0);
        if (!o) { $('#sb-hint').textContent = 'Click a set of lights first, then the grid.'; return; }
        if (!floor) { return; }
        remember();
        o.place.x = Math.round(floor[0] / B.grid) * B.grid; o.place.y = 0; o.place.z = Math.round(floor[2] / B.grid) * B.grid;
        $('#sb-hint').textContent = '';
        changed();
      } else if (d.kind === 'orbit' && o) {
        select(null);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { if (!B.drag && B.marker) { B.marker = null; redraw(); } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      B.cam.dist = clamp(B.cam.dist * Math.exp(e.deltaY * 0.001), 0.4, 150);
      redraw();
    }, { passive: false });
    c.addEventListener('dblclick', (e) => {
      const [mx, my] = at(e), hit = bendAt(mx, my), o = chosen();
      if (hit && hit.kind === 'bend' && o && o.bend && o.bend.length > 2 && hit.i > 0 && hit.i < o.bend.length - 1) {
        remember();                                   // a double-click on a corner takes it out
        const path = o.bend.map((q) => q.slice()), a = path[hit.i - 1], b = path[hit.i], c = path[hit.i + 1];
        const l1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
        const to = [0, 1, 2].map((k) => b[k] + (b[k] - a[k]) / l1 * l2), by = [0, 1, 2].map((k) => to[k] - c[k]);
        for (let k = hit.i + 1; k < path.length; k++) { path[k] = path[k].map((val, q) => val + by[q]); }      // the rest of the string follows
        path.splice(hit.i, 1);
        setBend(o, path.length > 2 ? path : null);
        changed();
        return;
      }
      if (!hit && !objectAt(mx, my)) { lookFrom('reset'); redraw(); }
    });

    for (const b of document.querySelectorAll('#sb-modes button')) { b.addEventListener('click', () => setMode(b.dataset.mode)); }
    for (const b of document.querySelectorAll('#sb-views button')) { b.addEventListener('click', () => { lookFrom(b.dataset.view); redraw(); }); }
    $('#sb-undo').addEventListener('click', undo);
    $('#sb-keep').addEventListener('click', (e) => keepMenu(e.currentTarget));
    $('#sb-load').addEventListener('click', (e) => loadMenu(e.currentTarget));
    $('#sb-names').checked = namesOn();
    $('#sb-names').addEventListener('change', (e) => { try { localStorage.setItem('led-studio-builder-names', e.target.checked ? '1' : '0'); } catch (err) { /* private browsing */ } redraw(); });
    $('#sb-snap').addEventListener('change', (e) => { B.snap = e.target.checked; saveSoon(); });
    $('#sb-grid').addEventListener('change', (e) => {
      B.grid = Number(e.target.value);
      drawFloor(); showFields(); redraw();
      saveSoon();
    });
    for (const input of document.querySelectorAll('#sb-fields [data-field]')) {
      input.addEventListener('focus', () => { input.dataset.kept = ''; });
      input.addEventListener('input', () => {
        const o = chosen(), v = Number(input.value);
        if (!o || input.value.trim() === '' || !Number.isFinite(v)) { return; }
        if (!input.dataset.kept) { input.dataset.kept = '1'; remember(); }       // one step back per visit to a box
        o.place[input.dataset.field] = v;
        changed();
      });
      input.addEventListener('change', () => { if (chosen()) { input.value = chosen().place[input.dataset.field]; } });
      input.addEventListener('blur', showFields);
    }
    $('#sb-floor').addEventListener('click', () => {
      const o = chosen();
      if (!o) { return; }
      remember();
      o.place.y = 0; o.place.rx = 0; o.place.rz = 0;
      changed();
    });
    // "Starting LED" and "Bend": the light the string is to bend at, typed in (or clicked in the picture).
    const ledNow = () => { const o = chosen(); return o ? clamp(Math.round(Number($('#sb-bend-led').value) || 1), 1, Math.max(1, o.shape.n - 1)) - 1 : 0; };
    $('#sb-bend-go').addEventListener('click', () => {
      const o = chosen();
      if (!o) { return; }
      const k = ledNow();
      // Pressed again with the same light still in hand, it switches Bend off; with a new number typed in, it takes
      // that light in hand.
      if (B.mode === 'bend' && B.joint === k) { setMode('move'); showFields(); return; }
      if (B.mode !== 'bend') { setMode('bend'); }
      B.joint = k;
      showFields(); redraw();
    });
    $('#sb-bend-led').addEventListener('input', () => { if (B.mode === 'bend' && chosen()) { B.joint = ledNow(); redraw(); } });
    $('#sb-bend-led').addEventListener('keydown', (e) => { if (e.key === 'Enter') { $('#sb-bend-go').click(); } });
    $('#sb-straight').addEventListener('click', () => {
      const o = chosen();
      if (!o || !o.bend) { return; }
      remember();
      setBend(o, null);
      changed();
    });
    $('#sb-reset').addEventListener('click', () => {
      const o = chosen();
      if (!o) { return; }
      remember();
      o.place = startPlace(o, B.objects.indexOf(o), B.objects.length);
      if (o.bendable) { o.place.size = 1; o.place.tall = 1; }
      changed();
    });

    document.addEventListener('keydown', (e) => {
      if (!B.visible || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { return; }
      const o = chosen();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (e.key === 'Escape') { if (B.mode === 'place') { setMode('move'); } else if (o) { select(null); } return; }
      const nudge = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['z', -1], ArrowDown: ['z', 1], PageUp: ['y', 1], PageDown: ['y', -1] }[e.key];
      if (nudge && o) {
        e.preventDefault();
        remember();
        o.place[nudge[0]] += nudge[1] * B.grid;
        changed();
      }
    });
    window.addEventListener('resize', redraw);
  }

  // ---------- loading ----------

  async function load() {
    const empty = $('#sb-empty');
    // A scene can also be loaded by the wizard or the top bar. Hold Undo
    // until we know which arrangement and maps will be on screen.
    const job = B.loading = {};
    $('#sb-undo').disabled = true;
    let listed, saved;
    try {
      const scenes = await fetch('api/scenes');
      if (!scenes.ok) { throw new Error(); }
      listed = await scenes.json();
      const arrangement = await fetch('api/builder');
      if (!arrangement.ok) { throw new Error(); }
      saved = await arrangement.json();
    } catch (err) {
      if (B.loading !== job) { return; }
      B.undo = [];
      B.loading = null;
      empty.hidden = false;
      empty.textContent = 'The server did not answer. Try again in a moment.';
      return;
    }
    const ready = listed.scenes.filter((s) => s.setup);
    const objects = [];
    for (const s of ready) {
      if (B.loading !== job) { return; }
      let coords = null, wires = null, tallKept = 0, layout = null;
      try {
        const res = await fetch('data/layout.json?t=' + Date.now(), { headers: { 'X-Scene': s.id } });
        layout = res.ok ? await res.json() : null;
        wires = layout && layout.strings;
        tallKept = layout && layout.tall;
        if (layout && Array.isArray(layout.coords) && layout.coords.length >= 3 && layout.coords.every((v) => typeof v === 'number' && Number.isFinite(v))) { coords = layout.coords; }
      } catch (err) { /* shown as a row instead */ }
      const o = { id: s.id, name: s.name, away: !!s.away && s.away >= (s.devices || []).length, mapped: !!coords,
        strings: (s.devices || []).every((d) => !d.type || d.type === 'twinkly'), shape: shapeOf(coords || rowOf(s.leds), coords ? sceneDeep(coords, wires) : 1), coords: coords || rowOf(s.leds) };
      o.map = layout?.revision;
      o.playbackFps = layout?.playbackFps;
      o.tall = sceneTall(s.id, o.coords, wires, tallKept);
      // One light of a kind there is a 3D model of: the model is drawn with it.
      o.model = (s.devices || []).length === 1 && MODELS[s.devices[0].model] ? s.devices[0].model : null;
      if (o.model) { wantModel(o.model); }
      Object.assign(o, deviceData(layout));
      o.capacity = layout?.devices?.length ? Math.min(...layout.devices.map(d => d.movieCapacity || 2000)) : 2000;
      o.profile = layout?.devices?.some(d => d.profile === 'RGBW') ? 'rgbw' : 'rgb';
      const flexible = canBend(s, o.mapped, o.model, layout?.from, saved.bends?.[s.id]);
      o.gap = flexible ? stringGap(s, o.mapped) : 0;
      o.bendable = o.gap > 0;
      o.needsGap = flexible && !o.bendable ? (s.devices || [])[0] || null : null;      // a string whose gap has still to be asked for
      o.straight = o.shape;
      // A strip whose lights are several LEDs each is drawn LED by LED: `per` LEDs to a light, that much closer together.
      o.lights = s.leds;
      o.per = o.bendable ? perOf(s) : 1;
      if (o.per > 1) { o.gap /= o.per; o.straight = stringShape(s.leds * o.per, o.gap, null); o.shape = o.straight; }
      objects.push(o);
    }
    if (B.loading !== job) { return; }
    const current = saved.current || '';
    const previous = B.current === current ? B.all : [];
    let same = previous.length === objects.length;
    objects.forEach((o, i) => {
      const was = previous.find(x => x.id === o.id && x.map === o.map && x.lights === o.lights && x.gap === o.gap);
      o.keptOut = Array.isArray(saved.out) && saved.out.includes(o.id);
      o.out = B.loaded && was && was.out !== was.keptOut ? was.out : o.keptOut;
      const unsaved = B.loaded && was && JSON.stringify(was.place) !== was.kept;
      o.place = (unsaved && was.place) || placeFor(saved.objects[o.id], o, i, objects.length);
      // Its bend: the one on screen if that has not been saved yet, else the one kept with the arrangement.
      const bent = saved.bends && saved.bends[o.id], waiting = B.loaded && was && JSON.stringify(was.bend || null) !== was.keptBend;
      o.bend = !o.bendable ? null : waiting ? was.bend : Array.isArray(bent) && bent.length > 1 ? bent : null;
      if (o.bendable) { if (o.bend) { o.bend = fitPath(o.bend, o.straight.n, o.gap); } o.shape = stringShape(o.straight.n, o.gap, o.bend); o.place.size = 1; o.place.tall = 1; }
      // Default positions and fitted paths are not edits. Another open page may have since moved this set.
      o.kept = unsaved ? was.kept : JSON.stringify(o.place);
      o.keptBend = waiting ? was.keptBend : JSON.stringify(o.bend);
      // The same name can be loaded again with different placements or bends.
      if (!was || was.kept !== o.kept || was.keptBend !== o.keptBend || was.keptOut !== o.keptOut) { same = false; }
    });
    if (!same) {
      B.undo = [];
      B.drag = B.joint = B.marker = null;
    }
    B.loading = null;
    $('#sb-undo').disabled = !B.undo.length;
    B.kept = Array.isArray(saved.saved) ? saved.saved : [];
    B.current = current;
    invalidatePlaying();
    B.all = objects;
    B.objects = objects.filter((o) => !o.out);
    if (!B.loaded) {
      B.grid = saved.grid; B.snap = saved.snap;
      $('#sb-grid').value = String(B.grid); $('#sb-snap').checked = B.snap;
    }
    if (!B.objects.some((o) => o.id === B.selected)) { B.selected = null; }
    empty.hidden = objects.length > 0;
    empty.textContent = objects.length ? '' : 'No lights have been set up yet. Run the Setup Wizard, then come back here to place them.';
    refresh(); drawFloor(); showList(); showFields(); setMode(B.mode);
    document.dispatchEvent(new CustomEvent('led-scene', { detail: B.current }));        // the page's top bar names the scene
    if (!B.loaded) { lookFrom('reset'); }
    B.loaded = true;
    redraw();
  }

  function shown() {
    B.visible = true;
    if (!B.bound) {
      B.bound = true;
      try {
        gl = glCanvas().getContext('webgl', { antialias: true, alpha: false });
        if (!gl) { throw new Error('no WebGL'); }
        points = compile(gl, POINT_VS, POINT_FS);
        lines = compile(gl, LINE_VS, LINE_FS);
        solids = createSolids(gl);
        posBuf = gl.createBuffer(); colBuf = gl.createBuffer(); sizeBuf = gl.createBuffer(); gridBuf = gl.createBuffer();
      } catch (err) {
        gl = null;
        $('#sb-empty').hidden = false;
        $('#sb-empty').textContent = 'This browser cannot draw the 3D view (WebGL is not available).';
        return;
      }
      bind();
      $('#sb-undo').disabled = true;
    }
    if (!gl) { return; }
    load().then(watchPlaying);
    clearInterval(playTimer);
    playTimer = setInterval(watchPlaying, 4000);
    redraw();
  }

  // Leaving the page: what was still waiting to be saved is saved now. The answer comes when it is.
  function hidden() {
    B.visible = false;
    invalidatePlaying();
    clearInterval(playTimer);
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    return flush();
  }
  window.addEventListener('pagehide', () => { flush(); });

  // True once after something has been moved: effects drawn for the whole scene then need drawing again.
  const takeMoved = () => { const was = !!B.moved; B.moved = false; return was; };

  // openScene: a saved scene chosen from the top of the page (the builder is on screen by then).
  return { shown, hidden, takeMoved, sceneName: () => B.current, openScene: async (name) => { await flush(); return (await okToLoad(name)) ? sceneAction({ load: name }, `Loaded "${name}"`) : false; } };
}
