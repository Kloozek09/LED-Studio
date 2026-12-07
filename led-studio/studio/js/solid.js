// Draws the 3D models of lights that LED Studio knows (models.js), for the Scene Builder and for the Effect
// Wizard's picture of the whole scene. A model's body is drawn as a shaded solid; its lit parts are filled with
// the colors of the light's own sections, so the light looks like the thing on the wall and not like a few dots:
//   panels   a part that is one section (a large light), filled with that section's color
//   strips   a part cut along its length into sections, a small block for each, as the maker's own app draws them
import { compile, multiply } from './viewer.js';
import { loadGlb } from './glb.js';
import { MODELS } from './models.js';

const MESH_VS = `
attribute vec3 aPos;
attribute vec3 aNor;
uniform mat4 uMVP;
uniform mat3 uTurn;
varying vec3 vNor;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); vNor = uTurn * aNor; }`;

const MESH_FS = `
precision mediump float;
varying vec3 vNor;
uniform vec3 uColor;
uniform float uLit;
void main() {
  float facing = max(dot(normalize(vNor), normalize(vec3(0.35, 0.8, 0.5))), 0.0);
  gl_FragColor = vec4(uColor * mix(0.4 + 0.6 * facing, 1.0, uLit), 1.0);
}`;

// Does this model fill in its own lights (so that no dots need drawing for them)?
export const fillsItself = (name) => !!(MODELS[name] && (MODELS[name].strips || MODELS[name].panels));

// The model -> room matrix for a set of lights standing at `place`, whose map shapeOf() turned into `norm`, turned
// by `m` (turnOf(place)): model -> the light's map (divide by the model's height) -> the shape about 1 across ->
// sized, turned and stood in the room, exactly as the lights are. Returns { world (4x4), turn (3x3) }.
export function standing(name, place, norm, m) {
  const p = place, k = norm, a = 1 / (MODELS[name].height * k.across);
  const s = [p.size * a, p.size * p.tall * a, p.size * a], b = [-k.cx / k.across * p.size, -k.y0 / k.across * p.size * p.tall, k.cz / k.across * p.size];
  return {
    world: [m[0] * s[0], m[3] * s[0], m[6] * s[0], 0, m[1] * s[1], m[4] * s[1], m[7] * s[1], 0, m[2] * s[2], m[5] * s[2], m[8] * s[2], 0,
      m[0] * b[0] + m[1] * b[1] + m[2] * b[2] + p.x, m[3] * b[0] + m[4] * b[1] + m[5] * b[2] + p.y, m[6] * b[0] + m[7] * b[1] + m[8] * b[2] + p.z, 1],
    turn: [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
  };
}

export function createSolids(gl) {
  const program = compile(gl, MESH_VS, MESH_FS), meshes = {};
  let cube = null, cubeNor = null;

  // Loads a model once; `then` is called when it is ready to draw.
  function want(name, then) {
    if (!MODELS[name] || meshes[name] !== undefined) { return; }
    meshes[name] = null;
    loadGlb(MODELS[name].file).then((parts) => {
      // A part that is two lights, one above the other, each with a section of its own (a panel with `low` and
      // `high`): cut in two at half its height, triangle by triangle, so that each can take its own color.
      const pieces = [];
      for (const part of parts) {
        const panel = (MODELS[name].panels || []).find((q) => q.part === part.name && q.low !== undefined);
        if (!panel) { pieces.push(part); continue; }
        const v = part.positions, n = part.normals;
        let lo = Infinity, hi = -Infinity;
        for (let i = 1; i < v.length; i += 3) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
        const mid = (lo + hi) / 2, cut = { low: [[], []], high: [[], []] };
        for (let i = 0; i + 8 < v.length; i += 9) {
          const half = cut[(v[i + 1] + v[i + 4] + v[i + 7]) / 3 < mid ? 'low' : 'high'];
          for (let k = 0; k < 9; k++) { half[0].push(v[i + k]); half[1].push(n[i + k]); }
        }
        for (const which of ['low', 'high']) {
          if (cut[which][0].length) { pieces.push(Object.assign({}, part, { positions: new Float32Array(cut[which][0]), normals: new Float32Array(cut[which][1]), section: panel[which] })); }
        }
      }
      meshes[name] = pieces.map((part) => {
        const pos = gl.createBuffer(), nor = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, pos); gl.bufferData(gl.ARRAY_BUFFER, part.positions, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, nor); gl.bufferData(gl.ARRAY_BUFFER, part.normals, gl.STATIC_DRAW);
        // The box round each piece of a part that is drawn as a strip of sections.
        const boxes = {};
        for (const s of MODELS[name].strips || []) {
          if (s.part !== part.name) { continue; }
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], v = part.positions;
          for (let i = 0; i < v.length; i += 3) {
            if (Math.sign(v[i]) !== s.side) { continue; }
            for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], v[i + c]); hi[c] = Math.max(hi[c], v[i + c]); }
          }
          if (lo[0] <= hi[0]) { boxes[s.side] = { lo, hi }; }
        }
        return { pos, nor, count: part.positions.length / 3, color: part.color, lit: part.lit, name: part.name, boxes, section: part.section };
      });
      if (then) { then(); }
    }).catch(() => { meshes[name] = false; });
  }

  const ready = (name) => !!meshes[name];

  // items: [{ name, world, turn, shade(section) -> [r, g, b] 0..1, body: how bright the unlit body is drawn }]
  // Drawn with depth, over whatever is there; blending is left off for the caller to put back.
  function draw(mvp, items) {
    const having = items.filter((it) => meshes[it.name]);
    if (!having.length) { return false; }
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
    gl.useProgram(program);
    const aPos = gl.getAttribLocation(program, 'aPos'), aNor = gl.getAttribLocation(program, 'aNor');
    const uMVP = gl.getUniformLocation(program, 'uMVP'), uColor = gl.getUniformLocation(program, 'uColor'), uLit = gl.getUniformLocation(program, 'uLit');
    gl.enableVertexAttribArray(aPos); gl.enableVertexAttribArray(aNor);
    if (!cube) {
      const f = [[0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1], [1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], [0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0],
        [1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1], [0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0], [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1]];
      const facing = [[0, 0, 1], [0, 0, -1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]];
      cube = gl.createBuffer(); cubeNor = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cube); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(f.flat()), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, cubeNor); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(facing.flatMap((n) => [n, n, n, n, n, n]).flat()), gl.STATIC_DRAW);
    }
    for (const it of having) {
      const known = MODELS[it.name], full = multiply(mvp, it.world), body = it.body || 2.1;
      gl.uniformMatrix3fv(gl.getUniformLocation(program, 'uTurn'), false, it.turn);
      gl.uniformMatrix4fv(uMVP, false, full);
      for (const part of meshes[it.name]) {
        if ((known.strips || []).some((s) => s.part === part.name && part.boxes[s.side])) { continue; }      // drawn below, a section at a time
        const panel = (known.panels || []).find((q) => q.part === part.name);
        const c = part.section !== undefined ? it.shade(part.section) : panel ? it.shade(panel.section) : part.lit ? [0.34, 0.31, 0.27] : part.color.map((v) => v * body + 0.06);
        gl.uniform3f(uColor, c[0], c[1], c[2]);
        gl.uniform1f(uLit, part.lit ? 1 : 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, part.pos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, part.nor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, part.count);
      }
      // Strips: a block for every section, standing where that stretch of the strip is, a hair proud of it and
      // with a sliver of a gap to the next.
      gl.uniform1f(uLit, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, cube); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, cubeNor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
      for (const part of meshes[it.name]) {
        for (const st of (known.strips || []).filter((q) => q.part === part.name && part.boxes[q.side])) {
          const { lo, hi } = part.boxes[st.side], step = (hi[1] - lo[1]) / st.count, proud = 0.0004;
          for (let k = 0; k < st.count; k++) {
            const c = it.shade(st.first + k);
            const block = [hi[0] - lo[0] + 2 * proud, 0, 0, 0, 0, step * 0.86, 0, 0, 0, 0, hi[2] - lo[2] + 2 * proud, 0, lo[0] - proud, lo[1] + step * (k + 0.07), lo[2] - proud, 1];
            gl.uniformMatrix4fv(uMVP, false, multiply(full, block));
            gl.uniform3f(uColor, c[0], c[1], c[2]);
            gl.drawArrays(gl.TRIANGLES, 0, 36);
          }
        }
      }
    }
    gl.disableVertexAttribArray(aNor);
    gl.disable(gl.DEPTH_TEST);
    return true;
  }

  return { want, ready, draw };
}
