// Live deep zoom on the GPU. The view centre is a pair of doubles; its orbit is worked out
// here in JavaScript and handed to the shader as a texture, and each pixel then follows only
// its tiny difference from that orbit, in float32 (perturbation, see math.js). That reaches
// about 10^12x, where plain float32 maths would turn to mush near 10^5x.

import { BAILOUT, FORMULAS, PALETTES, iterationsFor, paletteColor, ranks, referenceOrbit } from './math.js';

const ORBIT_W = 1024;

const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_orbit;
uniform int u_len;
uniform int u_maxIter;
uniform vec2 u_res;
uniform vec2 u_pixel;
uniform vec2 u_center;
uniform int u_fold;
uniform int u_imag;
uniform vec3 u_pa;
uniform vec3 u_pb;
uniform vec3 u_pc;
uniform vec3 u_pd;
uniform float u_cycle;
uniform int u_encode;
out vec4 outColor;

// x, y and x^2 - y^2 of the reference at step m
// shifts, not % and /: integer division is slow on GPUs, and m is never negative
vec3 orbit(int m) { return texelFetch(u_orbit, ivec2(m & ${ORBIT_W - 1}, m >> ${Math.log2(ORBIT_W)}), 0).xyz; }

float diffabs(float c, float d) {
  float cd = c + d;
  if (c >= 0.0) return cd >= 0.0 ? d : -d - 2.0 * c;
  return cd > 0.0 ? d + 2.0 * c : -d;
}

void main() {
  vec2 dc = (gl_FragCoord.xy - 0.5 * u_res) * u_pixel;
  vec2 d = vec2(0.0);
  vec2 der = vec2(0.0);
  int m = 0;
  float r2 = 0.0;
  int i = 0;
  bool escaped = false;
  bool mandelbrot = u_fold == 0 && u_imag == 0;
  int limit = u_maxIter;
  if (mandelbrot && u_res.x * u_pixel.x > 1e-3) {
    // the main cardioid and the period-2 bulb are in the set: no need to iterate them.
    // Only while float32 can still place c, so only zoomed out.
    vec2 c = u_center + dc;
    float x = c.x - 0.25, q = x * x + c.y * c.y;
    if (q * (q + x) <= 0.25 * c.y * c.y || (c.x + 1.0) * (c.x + 1.0) + c.y * c.y <= 0.0625) limit = 0;
  }
  vec3 Z = vec3(0.0); // orbit(0): one texture read per step, carried over to the next
  for (; i < limit; i++) {
    if (mandelbrot) { // only the Mandelbrot's shading uses dz/dc
      vec2 z = Z.xy + d;
      der = 2.0 * vec2(z.x * der.x - z.y * der.y, z.x * der.y + z.y * der.x) + vec2(1.0, 0.0);
    }
    // the same folds as perturb() in math.js: 1 = 2|xy|, 2 = -2xy, 3 = -2x|y|
    float cross = Z.x * d.y + Z.y * d.x + d.x * d.y;
    float nx = (2.0 * Z.x + d.x) * d.x - (2.0 * Z.y + d.y) * d.y;
    float ny = 2.0 * cross;
    if (u_imag == 1) ny = 2.0 * diffabs(Z.x * Z.y, cross);
    else if (u_imag == 2) ny = -ny;
    else if (u_imag == 3) {
      float D = diffabs(Z.y, d.y);
      ny = -2.0 * (Z.x * D + d.x * (abs(Z.y) + D));
    }
    d = vec2(u_fold == 1 ? diffabs(Z.z, nx) : nx, ny) + dc;
    m++;
    Z = orbit(m);
    vec2 z = Z.xy + d;
    r2 = dot(z, z);
    if (r2 > ${BAILOUT.toFixed(1)}) { escaped = true; break; }
    if (r2 < dot(d, d) || m >= u_len - 1) { d = z; m = 0; Z = vec3(0.0); }
  }
  if (!escaped) {
    outColor = u_encode == 1 ? vec4(0.0, 0.0, 1.0, 1.0) : vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float nu = float(i) + 1.0 - log2(0.5 * log(r2));
  if (u_encode == 1) {
    float v = floor(clamp(nu / float(u_maxIter), 0.0, 1.0) * 65535.0);
    outColor = vec4(floor(v / 256.0) / 255.0, mod(v, 256.0) / 255.0, 0.0, 1.0);
    return;
  }
  float t = u_cycle + sqrt(max(nu, 0.0)) * 0.22;
  vec3 col = clamp(u_pa + u_pb * cos(6.2831853 * (u_pc * t + u_pd)), 0.0, 1.0);
  if (mandelbrot) {
    // distance to the set in pixels: filaments thinner than a pixel still show as dark lines
    float dist = sqrt(r2) * 0.5 * log(r2) / max(length(der), 1e-30);
    float px = dist / abs(u_pixel.x);
    col *= mix(0.08, 1.0, smoothstep(0.0, 1.0, pow(clamp(px * 0.35, 0.0, 1.0), 0.6)));
  }
  outColor = vec4(col, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'shader failed to compile');
  return shader;
}

/** The GPU half: draws a view, or encodes it into a small grid of escape times for ASCII. */
export class FractalRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'shader failed to link');
    this.program = program;
    gl.useProgram(program);
    this.u = {};
    for (const name of ['u_orbit', 'u_len', 'u_maxIter', 'u_res', 'u_pixel', 'u_center', 'u_fold', 'u_imag', 'u_pa', 'u_pb', 'u_pc', 'u_pd', 'u_cycle', 'u_encode']) {
      this.u[name] = gl.getUniformLocation(program, name);
    }

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.orbitTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.u.u_orbit, 0);
    this.orbitKey = '';

    this.gridTex = null;
    this.gridFbo = null;
    this.gridSize = [0, 0];
  }

  /** Upload the reference orbit for a view, unless it is the one already there. */
  setOrbit(view, maxIter) {
    const key = `${view.re},${view.im},${maxIter},${view.formula}`;
    if (key === this.orbitKey) return;
    this.orbitKey = key;
    const orbit = referenceOrbit(view.re, view.im, maxIter, view.formula);
    const len = orbit.length / 3;
    const rows = Math.ceil(len / ORBIT_W);
    const data = new Float32Array(ORBIT_W * rows * 3);
    data.set(orbit);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, ORBIT_W, rows, 0, gl.RGB, gl.FLOAT, data);
    gl.uniform1i(this.u.u_len, len);
  }

  setCommon(view, maxIter, cycle) {
    const gl = this.gl;
    const p = PALETTES[view.palette] ?? PALETTES.rainbow;
    gl.useProgram(this.program);
    this.setOrbit(view, maxIter);
    gl.uniform1i(this.u.u_maxIter, maxIter);
    gl.uniform2f(this.u.u_center, view.re, view.im);
    const f = FORMULAS[view.formula] ?? FORMULAS.mandelbrot;
    gl.uniform1i(this.u.u_fold, f.fold ? 1 : 0);
    gl.uniform1i(this.u.u_imag, f.imag);
    gl.uniform3fv(this.u.u_pa, p.a);
    gl.uniform3fv(this.u.u_pb, p.b);
    gl.uniform3fv(this.u.u_pc, p.c);
    gl.uniform3fv(this.u.u_pd, p.d);
    gl.uniform1f(this.u.u_cycle, cycle);
  }

  /** Draw the view filling the canvas, whose backing size is already set. */
  draw(view, maxIter, cycle = 0) {
    const gl = this.gl;
    const { width: W, height: H } = this.canvas;
    this.setCommon(view, maxIter, cycle);
    const flip = FORMULAS[view.formula]?.flip ?? 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.uniform2f(this.u.u_res, W, H);
    gl.uniform2f(this.u.u_pixel, view.width / W, (flip * view.width) / W);
    gl.uniform1i(this.u.u_encode, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Escape times on a cols x rows grid of character cells (aspect = cell height / width).
   * The grid is read back asynchronously so the page never waits on the GPU: this returns the
   * newest finished grid (a few frames behind, or null at first). Up to three grids are in flight,
   * because Chrome only reports a finished one a frame or more late; `pending` lists them.
   */
  encode(view, maxIter, cols, rows, aspect) {
    const gl = this.gl;
    if (this.gridSize[0] !== cols || this.gridSize[1] !== rows) {
      if (this.gridTex) gl.deleteTexture(this.gridTex);
      if (this.gridFbo) gl.deleteFramebuffer(this.gridFbo);
      this.gridTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.gridTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.gridFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.gridFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.gridTex, 0);
      this.gridSize = [cols, rows];
      this.gridData = new Uint8Array(cols * rows * 4);
      gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
      this.pbos ??= [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
      for (const b of this.pbos) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
        gl.bufferData(gl.PIXEL_PACK_BUFFER, cols * rows * 4, gl.STREAM_READ);
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      for (const p of this.pending ?? []) gl.deleteSync(p.fence);
      this.pending = [];
      this.free = [...this.pbos];
      this.grid = null;
      this.gridKey = '';
    }
    let done = null; // the newest finished grid; finished ones come back in order
    while (this.pending.length && gl.clientWaitSync(this.pending[0].fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
      if (done) this.free.push(done.pbo);
      done = this.pending.shift();
      gl.deleteSync(done.fence);
    }
    if (done) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, done.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.gridData);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.free.push(done.pbo);
      // rows come back bottom-up; turn each cell into a smooth iteration count, or -1 inside
      const { maxIter: it } = done;
      const g = this.gridData;
      const out = new Float32Array(cols * rows);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const k = ((rows - 1 - y) * cols + x) * 4;
          out[y * cols + x] = g[k + 2] > 127 ? -1 : ((g[k] * 256 + g[k + 1]) / 65535) * it;
        }
      }
      this.grid = out;
    }
    const key = `${view.re},${view.im},${view.width},${view.formula},${maxIter},${aspect}`;
    if (key !== this.gridKey && this.free.length) {
      this.gridKey = key;
      this.setCommon(view, maxIter, 0);
      const flip = FORMULAS[view.formula]?.flip ?? 1;
      const cell = view.width / cols;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.gridFbo);
      gl.viewport(0, 0, cols, rows);
      gl.uniform2f(this.u.u_res, cols, rows);
      gl.uniform2f(this.u.u_pixel, cell, flip * cell * aspect);
      gl.uniform1i(this.u.u_encode, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const pbo = this.free.pop();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.pending.push({ fence: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), maxIter, pbo });
      gl.flush();
    }
    return this.grid;
  }
}

/**
 * Paint escape times as coloured characters, the way the terminal explorer does: each cell's
 * rank among the frame's escape times (histogram equalisation) picks both its character and
 * its colour. Rows are drawn in white with one fillText each, then coloured in a single pass
 * by compositing a one-pixel-per-cell colour image over the glyphs, so a frame is cheap.
 */
const scratch = { canvas: null, ctx: null, img: null };

export function paintAscii(ctx, values, cols, rows, cellW, cellH, palette, ramp, cycle) {
  const rank = ranks(values);

  if (!scratch.canvas || scratch.canvas.width !== cols || scratch.canvas.height !== rows) {
    scratch.canvas = document.createElement('canvas');
    scratch.canvas.width = cols;
    scratch.canvas.height = rows;
    scratch.ctx = scratch.canvas.getContext('2d');
    scratch.img = scratch.ctx.createImageData(cols, rows);
  }
  const px = scratch.img.data;
  const N = ramp.length;
  const lut = new Float32Array(256 * 3); // the palette once per frame, not once per cell
  for (let k = 0; k < 256; k++) lut.set(paletteColor(palette, k / 255 + cycle), k * 3);
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const b = rank[i];
      if (b < 0) {
        line += ' ';
        continue;
      }
      line += ramp[Math.min(N - 1, Math.floor(b * N))];
      const gain = 255 * (0.35 + 0.65 * b);
      const c = Math.round(b * 255) * 3;
      px[i * 4] = lut[c] * gain;
      px[i * 4 + 1] = lut[c + 1] * gain;
      px[i * 4 + 2] = lut[c + 2] * gain;
      px[i * 4 + 3] = 255;
    }
    lines.push(line);
  }
  scratch.ctx.putImageData(scratch.img, 0, 0);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff';
  for (let y = 0; y < rows; y++) ctx.fillText(lines[y], 0, y * cellH);
  ctx.globalCompositeOperation = 'source-in';
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratch.canvas, 0, 0, cols * cellW, rows * cellH);
  ctx.globalCompositeOperation = 'source-over';
}

export { iterationsFor };
