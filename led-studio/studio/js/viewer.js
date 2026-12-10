// 3D view of the tree: every LED is a glowing point, drawn with plain WebGL (no libraries).

const POINT_VS = `
attribute vec3 aPos;
attribute vec3 aCol;
attribute float aScale;  // this light's own size, as a share of the usual one (1 unless setScales says otherwise)
uniform mat4 uMVP;
uniform float uSize;
uniform vec2 uTrunk;     // where the trunk is (x, z)
uniform vec2 uEye;       // where the camera is (x, z)
uniform float uHideFar;  // 1 = dim the LEDs on the far side, as branches do on a real tree
uniform vec2 uClamp;     // the smallest and the largest a dot is drawn, in pixels
varying vec3 vCol;
varying float vFace;
void main() {
  vec4 p = uMVP * vec4(aPos, 1.0);
  gl_Position = aScale > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);      // no size: no dot (its model shows its color)
  gl_PointSize = clamp(uSize * aScale / p.w, uClamp.x, uClamp.y);
  vCol = aCol;
  vec2 out2 = aPos.xz - uTrunk;
  float away = length(out2);
  float facing = away > 0.001 ? dot(out2 / away, normalize(uEye - uTrunk)) : 1.0;
  float seen = 0.12 + 0.88 * smoothstep(-0.45, 0.35, facing);
  vFace = mix(1.0, mix(1.0, seen, smoothstep(0.15, 0.4, away)), uHideFar);   // LEDs right at the trunk (the star) stay lit
}`;

const POINT_FS = `
precision mediump float;
varying vec3 vCol;
varying float vFace;
uniform float uExposure;
uniform float uOff;
uniform float uHalo;      // how much glow there is round each light
uniform float uPlain;     // 1 = drawn as the Scene Builder draws a light: a plain dot of its own color
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(mix(0.34, 0.38, uPlain), 0.20, d);
  float halo = pow(1.0 - d, 2.6) * mix(uHalo, 0.45, uPlain);
  vec3 c = vCol * uExposure * vFace;
  float peak = max(max(c.r, c.g), c.b);
  vec3 lit = c * (core + halo) + vec3(core * peak * 0.6 * uHalo) * (1.0 - uPlain);
  vec3 unlit = vec3(0.085, 0.09, 0.10) * core * uOff * vFace;
  gl_FragColor = vec4(lit + unlit, 1.0);
}`;

const LINE_VS = `
attribute vec3 aPos;
uniform mat4 uMVP;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); }`;

const LINE_FS = `
precision mediump float;
uniform vec3 uColor;
void main() { gl_FragColor = vec4(uColor, 1.0); }`;

export function compile(gl, vs, fs) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(s)); }
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { throw new Error(gl.getProgramInfoLog(p)); }
  return p;
}

// Column-major 4x4 helpers.
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
export function lookAt(eye, target) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = zz, xy = 0, xz = -zx; // up(0,1,0) x z
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
}
export function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

// How large a light is drawn in the 3D pictures, against the size they were first made at (a quarter larger, and a
// quarter larger again: easier to see). The flat pictures on the cards have their own sizes.
const LIGHT_SIZE = 1.5625;

export class TreeViewer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) { throw new Error('WebGL is not available in this browser.'); }
    this.gl = gl;
    this.points = compile(gl, POINT_VS, POINT_FS);
    this.lines = compile(gl, LINE_VS, LINE_FS);
    this.posBuf = gl.createBuffer();
    this.colBuf = gl.createBuffer();
    this.scaleBuf = gl.createBuffer();
    this.count = 0;
    this.strings = [];
    this.opts = { zScale: 1, yScale: 2.6, mirror: false, size: 0.3, exposure: 1, showOff: true, showWire: false, autoRotate: true, hideFar: true, halo: 0.5 };
    this.yaw = 0.6; this.pitch = 0.12; this.dist = 0;
    this.pan = [0, 0, 0];           // how far the view has been slid sideways and up (middle mouse button)
    this.mvp = null;
    this._bindInput();
  }

  setLayout(coords, strings) {
    // A handful of lamps in a room would be specks at the size that suits a tree of a thousand: draw them bigger.
    const count = coords.length / 3;
    this.of = null; this.wide = null; this.plain = 0;       // (setRoom says otherwise)
    this.few = count <= 30 ? 5 : count <= 120 ? 3 : count <= 400 ? 1.6 : 1;
    this.coords = coords;
    this.count = coords.length / 3;
    this.strings = strings || [[0, this.count]];
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(this.count * 3), gl.DYNAMIC_DRAW);
    this.setScales(null);
    this.rebuild();
  }

  // A whole scene (room.js), drawn as the Scene Builder draws it: every LED a plain dot, all of one set the same
  // size, a strip that is driven in sections shown LED by LED. Colors are still given a light at a time (setColors),
  // and pick() still answers with a light.
  setRoom(room) {
    this.setLayout(room.dots, null);
    this.setScales(room.sizes);
    this.of = room.of;
    this.wide = new Uint8Array(room.of.length * 3);
    this.plain = room.unit;                                 // the Scene Builder's size when the size option is at its usual 0.3
  }

  // Gives each light a size of its own (1 = the usual size), for a picture holding sets of lights that are far
  // more tightly packed than others. null puts them all back to the usual size.
  setScales(scales) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.scaleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, scales && scales.length === this.count ? scales : new Float32Array(this.count).fill(1), gl.STATIC_DRAW);
  }

  // Twinkly: x left/right, y 0 (bottom) to 1 (top), z depth. The tree is drawn taller than its 0..1 height.
  rebuild() {
    const { yScale, mirror } = this.opts, zScale = this.opts.zScale || 1, c = this.coords, n = this.count;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[3 * i] = c[3 * i];
      pos[3 * i + 1] = c[3 * i + 1] * yScale;
      pos[3 * i + 2] = (mirror ? c[3 * i + 2] : -c[3 * i + 2]) * zScale;
    }
    this.pos = pos;
    // The trunk: the middle LED position, so a few stray LEDs do not pull it sideways.
    const xs = [], zs = [];
    for (let i = 0; i < n; i++) { xs.push(pos[3 * i]); zs.push(pos[3 * i + 2]); }
    xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
    this.trunk = [xs[n >> 1] || 0, zs[n >> 1] || 0];
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    if (!this.dist) { this.resetCamera(); }
  }

  resetCamera() {
    this.yaw = 0.6; this.pitch = 0.12; this.pan = [0, 0, 0];
    // Far enough back to fit the tree's height and its width in the current canvas shape.
    const aspect = (this.canvas.clientWidth || 1) / (this.canvas.clientHeight || 1);
    this.refit = !(this.canvas.clientWidth > 1);
    const t = Math.tan(0.35);
    this.dist = Math.max(this.opts.yScale * 0.5 * 1.45 / t, 1.35 / (t * aspect));
  }

  setOption(key, value) {
    this.opts[key] = value;
    if (key === 'yScale' || key === 'zScale' || key === 'mirror') { this.rebuild(); }
    if (key === 'yScale') { this.resetCamera(); }
  }

  setColors(rgb) {
    const gl = this.gl;
    if (this.of) {                                          // a dot for every LED: each shows its light's color
      const of = this.of, wide = this.wide;
      for (let i = 0; i < of.length; i++) { const at = 3 * of[i]; wide[3 * i] = rgb[at]; wide[3 * i + 1] = rgb[at + 1]; wide[3 * i + 2] = rgb[at + 2]; }
      rgb = wide;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rgb);
  }

  render(dt) {
    const gl = this.gl, canvas = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (this.refit && canvas.clientWidth > 1) {
      // The camera was set while the picture was not on screen, so its shape was not known: fit it again now,
      // looking the same way.
      const yaw = this.yaw, pitch = this.pitch;
      this.refit = false;
      this.resetCamera();
      this.yaw = yaw; this.pitch = pitch;
    }
    if (this.opts.autoRotate && !this.dragging) { this.yaw += dt * 0.25; }

    const ty = this.opts.yScale * 0.5;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const at = [this.pan[0], ty + this.pan[1], this.pan[2]];
    const eye = [at[0] + Math.sin(this.yaw) * cp * this.dist, at[1] + sp * this.dist, at[2] + Math.cos(this.yaw) * cp * this.dist];
    this.mvp = multiply(perspective(0.7, w / h, 0.1, 100), lookAt(eye, at));

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.016, 0.02, 0.028, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Solid things to draw behind the lights (the 3D models of lights, in the Effect Wizard's picture of a scene).
    const behind = this.solids ? this.solids(this.mvp) : false;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (!this.count) { return; }

    if (this.opts.showWire) {
      gl.useProgram(this.lines);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lines, 'uMVP'), false, this.mvp);
      gl.uniform3f(gl.getUniformLocation(this.lines, 'uColor'), 0.05, 0.085, 0.07);
      const a = gl.getAttribLocation(this.lines, 'aPos');
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
      for (const [first, len] of this.strings) { gl.drawArrays(gl.LINE_STRIP, first, len); }
    }

    // Lights behind a solid are hidden by it: tested against the depth it left, writing none of their own.
    if (behind) { gl.enable(gl.DEPTH_TEST); gl.depthMask(false); }
    gl.useProgram(this.points);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.points, 'uMVP'), false, this.mvp);
    gl.uniform1f(gl.getUniformLocation(this.points, 'uSize'), LIGHT_SIZE * (this.plain ? this.plain * (this.opts.size / 0.3) * h : 0.085 * this.opts.size * (this.few || 1) * h));
    gl.uniform1f(gl.getUniformLocation(this.points, 'uPlain'), this.plain ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this.points, 'uClamp'), LIGHT_SIZE * (this.plain ? 3 : 2), LIGHT_SIZE * (this.plain ? 96 : 256));
    gl.uniform1f(gl.getUniformLocation(this.points, 'uExposure'), this.opts.exposure);
    gl.uniform1f(gl.getUniformLocation(this.points, 'uHalo'), this.opts.halo);
    gl.uniform1f(gl.getUniformLocation(this.points, 'uOff'), this.opts.showOff ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this.points, 'uTrunk'), this.trunk[0], this.trunk[1]);
    gl.uniform2f(gl.getUniformLocation(this.points, 'uEye'), eye[0], eye[2]);
    gl.uniform1f(gl.getUniformLocation(this.points, 'uHideFar'), this.opts.hideFar ? 1 : 0);
    const aPos = gl.getAttribLocation(this.points, 'aPos'), aCol = gl.getAttribLocation(this.points, 'aCol'), aScale = gl.getAttribLocation(this.points, 'aScale');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.scaleBuf);
    gl.enableVertexAttribArray(aScale);
    gl.vertexAttribPointer(aScale, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.enableVertexAttribArray(aCol);
    gl.vertexAttribPointer(aCol, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.drawArrays(gl.POINTS, 0, this.count);
    if (behind) { gl.disable(gl.DEPTH_TEST); gl.depthMask(true); }
    gl.disableVertexAttribArray(aScale);
  }

  // Index of the LED nearest to a mouse position (CSS pixels inside the canvas), or -1.
  pick(mx, my) {
    const m = this.mvp, pos = this.pos;
    if (!m || !pos) { return -1; }
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    let best = -1, bestD = 14 * 14;
    for (let i = 0; i < this.count; i++) {
      const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 0) { continue; }
      const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * w;
      const sy = (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5 + 0.5)) * h;
      const d = (sx - mx) * (sx - mx) + (sy - my) * (sy - my);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best >= 0 && this.of ? this.of[best] : best;        // a light, whichever of its dots was nearest
  }

  _bindInput() {
    const c = this.canvas;
    let lastX = 0, lastY = 0;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true; lastX = e.clientX; lastY = e.clientY;
      this.sliding = e.button === 1;                  // the middle button slides the view; the others turn it
      if (this.sliding) { e.preventDefault(); }
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); } });      // not the browser's own scrolling
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) { return; }
      if (this.sliding) {
        // Along the screen: sideways is square to where the camera looks, up is the camera's own up.
        const cp = Math.cos(this.pitch), z = [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
        const xl = Math.hypot(z[2], z[0]) || 1, x = [z[2] / xl, 0, -z[0] / xl];
        const y = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]];
        const k = this.dist * Math.tan(0.35) * 2 / (c.clientHeight || 1), dx = e.clientX - lastX, dy = e.clientY - lastY;
        this.pan = this.pan.map((v, a) => Math.max(-6, Math.min(6, v - x[a] * dx * k + y[a] * dy * k)));
        lastX = e.clientX; lastY = e.clientY;
        return;
      }
      this.yaw -= (e.clientX - lastX) * 0.008;
      this.pitch = Math.max(-1.2, Math.min(1.4, this.pitch + (e.clientY - lastY) * 0.006));
      lastX = e.clientX; lastY = e.clientY;
    });
    const end = () => { this.dragging = false; this.sliding = false; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = Math.max(this.opts.closest || 1.2, Math.min(20, this.dist * Math.exp(e.deltaY * 0.001)));
    }, { passive: false });
    c.addEventListener('dblclick', () => this.resetCamera());
  }
}
