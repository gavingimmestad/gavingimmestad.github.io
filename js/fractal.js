// Live deep zoom on the GPU. The view centre is a pair of BigInts; its orbit is worked out
// here in JavaScript and handed to the shader as a texture, and each pixel then follows only
// its tiny difference from that orbit, in float32 (perturbation, see math.js). Plain float32 maths
// would turn to mush near 10^5x. Past 10^14x the differences carry an exponent too, down to 10^280x.
// Nothing is ever read back from the GPU, ASCII mode included: waiting for it costs more than the maths.

import { BAILOUT, FORMULAS, PALETTES, RAMPS, iterationsFor, jumpTable, num, placeIn, referenceOrbit } from './math.js';

const ROW = 1024; // texels in a row of the orbit and jump textures
const SHALLOW = 2e-6; // pixels wider than this need no reference orbit: float32 can place them
const ABYSS = 1e-18; // in views with pixels narrower than this, the differences start out too small for float32
const BINS = 2048; // of the escape-time histogram behind ASCII mode
const MONO = 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

const PALETTE = `
uniform vec3 u_pa;
uniform vec3 u_pb;
uniform vec3 u_pc;
uniform vec3 u_pd;
uniform float u_cycle;
vec3 palette(float t) { return clamp(u_pa + u_pb * cos(6.2831853 * (u_pc * (t + u_cycle) + u_pd)), 0.0, 1.0); }
`;

const OUT = `(r2 > ${BAILOUT.toFixed(1)})`;
// Less than a hundredth of a pixel from the set, so it's drawn as dark as a pixel gets, whatever its escape time.
const DARK = '(u_encode == 0 && dot(der, der) > 1e5 * (r2 + 1.0))';

// The loop, one step at a time: the same folds as perturb() in math.js.
const stepping = (fold, imag, deep) => `
  ${deep ? '' : 'const '}vec3 Z = vec3(0.0); // the reference: x, y, and x^2 - y^2 for the folds
  int m = 0;
  while (i < limit) {
    squeeze *= 4.0 * r2;
${!fold && !imag ? `
    der = 2.0 * mul(z, der) + vec2(u_pixel.x, 0.0);
    d = mul(d, d) + c;` : `
    float cross = Z.x * d.y + Z.y * d.x + d.x * d.y;
    float nx = (2.0 * Z.x + d.x) * d.x - (2.0 * Z.y + d.y) * d.y;
    ${[
      'float ny = 2.0 * cross;',
      'float ny = 2.0 * diffabs(Z.x * Z.y, cross);',
      'float ny = -2.0 * cross;',
      'float D = diffabs(Z.y, d.y); float ny = -2.0 * (Z.x * D + d.x * (abs(Z.y) + D));',
    ][imag]}
    d = vec2(${fold ? 'diffabs(Z.z, nx)' : 'nx'}, ny) + ${deep ? 'dc' : 'c'};`}
    i++;
    ${deep ? 'm++; Z = texel(u_orbit, m).xyz;' : ''}
    z = Z.xy + d;
    r2 = dot(z, z);
    if (${OUT} || squeeze < 1e-18) break;
    ${deep ? 'if (r2 < dot(d, d) || m >= u_len - 1) { d = z; m = 0; Z = vec3(0.0); }' : ''}
  }`;

// The deep Mandelbrot's loop. What holds the GPU up here is reading textures, not the sums, so it takes
// steps in fours, or all at once where jumpTable() in math.js has a jump that's good for this d.
// Point Z_1 is c itself; after it, texel 2j of the orbit holds Z_4j+2 and Z_4j+3, and 2j + 1 the next two.
const jumping = (abyss) => `
  vec2 Z = vec2(0.0);
  int j = 0;
  float least = 1e-18;
  float grown = 0.0; // log2 |dz_i / dz_1| from before squeeze was last set to 1
  while (i < limit && squeeze > least && !${OUT} && !${DARK}) {
    ${abyss ? FAR : ''}
    if (r2 < dd || i == 0) { // the start, or a rebase: step from 0 to Z_1
      squeeze *= 4.0 * r2;
      der = 2.0 * mul(z, der) + vec2(u_pixel.x, 0.0);
      d = mul(z, z) + dc;
      Z = u_center;
      z = Z + d;
      r2 = dot(z, z);
      dd = dot(d, d);
      i++;
      j = 0;
      if (${OUT} || r2 < dd) continue;
    }
    int node = u_leaves + j;
    vec4 most = texel(u_limits, node);
    if (dd < most.x) {
      int up = 0; // levels of the tree
      while (dd < most.w) {
        up += 3;
        most = texel(u_limits, node >> up);
      }
      up += int(dd < most.y) + int(dd < most.z);
      int n = 1 << up;
      node >>= up;
      vec4 ab = texel(u_jumps, 2 * node);
      vec4 cz = texel(u_jumps, 2 * node + 1);
      vec2 cd = mul(cz.xy, d);
      vec2 slope = ab.xy + 2.0 * cd;
      squeeze *= dot(slope, slope);
      der = mul(slope, der) + ab.zw * u_pixel.x;
      d = mul(ab.xy + cd, d) + mul(ab.zw, dc);
      Z = cz.zw;
      z = Z + d;
      r2 = dot(z, z);
      dd = dot(d, d);
      i += 4 * n;
      j += n;
    } else {
      vec4 a = texel(u_orbit, 2 * j);
      vec4 b = texel(u_orbit, 2 * j + 1);
      bool go = true; // not a break: this way the compiler can unroll the loop
      for (int k = 0; k < 4; k++) if (go) {
        squeeze *= 4.0 * r2;
        der = 2.0 * mul(z, der) + vec2(u_pixel.x, 0.0);
        d = mul(Z + z, d) + dc;
        Z = a.xy;
        z = Z + d;
        r2 = dot(z, z);
        dd = dot(d, d);
        i++;
        go = !${OUT} && r2 >= dd;
        a = vec4(a.zw, b.xy);
        b.xy = b.zw;
      }
      j++;
    }
  }`;

// While z or d is too small for float32 to square, d is kept as d * 2^e, and every turn is a jump from `far` in math.js.
// That's how a view in the abyss starts out, and it happens again whenever a point comes back that close to 0.
const FAR = `
    if (i == 0 || dd < 1e-26 || r2 < 1e-26) {
      vec2 start = (gl_FragCoord.xy - 0.5 * u_res) * u_unit + u_aside; // dc, over 2^u_exp
      int e = 0, eZ = 0, m = 4 * j + 1;
      grown += 0.5 * log2(squeeze);
      if (i == 0) { // Z_1 is c, so the first difference is dc
        d = start;
        der = vec2(u_unit.x, 0.0);
        e = u_exp;
        Z = u_center;
        i = 1;
      }
      do {
        int k = max(-60, int(floatBitsToUint(max(abs(d.x), abs(d.y))) >> 23) - 127);
        d *= two(-k);
        der *= two(-k);
        e += k;
        z = Z * two(eZ - e) + d;
        // the new d is d * 2^up + add * dc
        vec2 slope, add;
        int up, from = u_exp;
        if (dot(z, z) < dot(d, d)) { // a rebase: step from 0 to Z_1
          slope = 2.0 * z;
          d = mul(z, z);
          add = vec2(1.0, 0.0);
          up = 2 * e;
          grown += 0.5 * log2(dot(slope, slope)) + float(e);
          Z = u_center;
          eZ = 0;
          m = 1;
          i++;
        } else {
          int node = 4 * u_leaves + m - 1, n = 1;
          float size = float(e) + 0.5 * log2(dot(d, d));
          while ((node & 1) == 0 && size < texel(u_far, 2 * node + 3).x) { // the node above has a jump twice as long
            node >>= 1;
            n <<= 1;
          }
          vec4 ab = texel(u_far, 4 * node);
          vec4 cz = texel(u_far, 4 * node + 1);
          ivec4 by = ivec4(texel(u_far, 4 * node + 2));
          int most = max(by.x, by.z + e); // A may be 0, or next to it
          vec2 a = ab.xy * two(by.x - most);
          vec2 cd = mul(cz.xy, d) * two(by.z + e - most);
          slope = a + 2.0 * cd;
          d = mul(a + cd, d);
          add = ab.zw;
          up = most + e;
          from += by.y;
          grown += 0.5 * log2(dot(slope, slope)) + float(most);
          Z = cz.zw;
          eZ = by.w;
          m += n;
          i += n;
        }
        e = max(up, from);
        d = d * two(up - e) + mul(add, start) * two(from - e);
        der = mul(slope, der) * two(up - e) + add * u_unit.x * two(from - e);
      } while (i < limit && eZ < 10 && grown > -30.0 && (e < -40 || (m & 3) != 1));
      j = m >> 2;
      Z *= two(eZ);
      d *= two(e);
      der *= two(e);
      z = Z + d;
      r2 = dot(z, z);
      dd = dot(d, d);
      squeeze = 1.0;
      least = exp2(min(100.0, -60.0 - 2.0 * grown));
      continue;
    }`;

// One triangle over the whole target, made from the vertex numbers alone.
const COVER = `${HEAD}
void main() { gl_Position = vec4(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0, 0.0, 1.0); }`;

/**
 * A program for each formula and depth, so that no pixel stops to ask, every step, which one it's on.
 * The deep ones follow the difference d from the reference orbit Z. The shallow ones are the same loop
 * with a reference that stays at 0, so that d is z itself and there's no texture to read.
 */
function fractal({ fold, imag }, deep, abyss = false) {
  const mandelbrot = !fold && !imag; // the only one with jumps, and with a derivative to shade by
  return `${HEAD}${PALETTE}
uniform highp sampler2D u_orbit;
uniform highp sampler2D u_jumps;
uniform highp sampler2D u_limits;
uniform highp sampler2D u_far;
uniform vec2 u_unit; // u_pixel and u_offset over 2^u_exp, for views they're too small for
uniform vec2 u_aside;
uniform int u_exp;
uniform int u_len;
uniform int u_leaves;
uniform int u_maxIter;
uniform vec2 u_res;
uniform vec2 u_pixel;
uniform vec2 u_center;
uniform vec2 u_offset;
uniform int u_encode;
out vec4 outColor;

// shifts, not % and /: integer division is slow on GPUs, and indices are never negative
vec4 texel(highp sampler2D t, int k) { return texelFetch(t, ivec2(k & ${ROW - 1}, k >> ${Math.log2(ROW)}), 0); }
float two(int e) { return uintBitsToFloat(uint(clamp(e + 127, 0, 254)) << 23); } // 2^e, or 0 when that's too small
vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }

float diffabs(float c, float d) {
  float cd = c + d;
  if (c >= 0.0) return cd >= 0.0 ? d : -d - 2.0 * c;
  return cd > 0.0 ? d + 2.0 * c : -d;
}

vec2 dc, c;
vec2 z = vec2(0.0);
vec2 d = vec2(0.0);
vec2 der = vec2(0.0); // dz/dc, per pixel: per unit of the plane it would overflow when deep
float r2 = 0.25; // |z|^2, or what makes the first step's squeeze 1
float dd = 0.0; // |d|^2
float squeeze = 1.0; // |dz_i / dz_1|^2
int i = 0;

void main() {
  dc = (gl_FragCoord.xy - 0.5 * u_res) * u_pixel + u_offset;
  c = u_center + dc;
  int limit = u_maxIter;
${mandelbrot ? `
  if (u_res.x * u_pixel.x > 1e-3) {
    // the main cardioid and the period-2 bulb are in the set: no need to iterate them.
    // Only while float32 can still place c, so only zoomed out.
    float x = c.x - 0.25, q = x * x + c.y * c.y;
    if (q * (q + x) <= 0.25 * c.y * c.y || (c.x + 1.0) * (c.x + 1.0) + c.y * c.y <= 0.0625) limit = 0;
  }` : ''}
  // Once the steps have squeezed everything near z_1 together, the point is falling into a cycle: it's inside.
  // Just outside a cusp the squeeze reaches about i^-4 before the point gets away, so the limit stays clear of that.
  ${mandelbrot && deep ? jumping(abyss) : stepping(fold, imag, deep)}
  if (!${OUT}${mandelbrot && deep ? ` && !${DARK}` : ''}) {
    outColor = vec4(0.0, 0.0, float(u_encode), 1.0);
    return;
  }
  float nu = float(i) - log2(0.5 * log(max(r2, 8.0))); // a dark one hasn't got out yet
  if (u_encode == 1) {
    float v = floor(clamp(nu / float(u_maxIter), 0.0, 1.0) * 65535.0);
    outColor = vec4(floor(v / 256.0) / 255.0, mod(v, 256.0) / 255.0, 0.0, 1.0);
    return;
  }
  vec3 col = palette(sqrt(max(nu, 0.0)) * 0.22);
${mandelbrot ? `
  // distance to the set in pixels: filaments thinner than a pixel still show as dark lines
  float px = sqrt(r2) * 0.5 * log(r2) / max(length(der), 1e-30);
  col *= mix(0.08, 1.0, smoothstep(0.0, 1.0, pow(clamp(px * 0.35, 0.0, 1.0), 0.6)));` : ''}
  outColor = vec4(col, 1.0);
}`;
}

// ASCII mode ranks each cell among the frame's escape times (histogram equalisation), the way the
// terminal explorer does, and the rank picks both its character and its colour. TALLY counts, for
// each row of cells, how many escape before each of BINS evenly spaced times; SUM adds up the rows;
// then every cell looks its own time up there.
const CELLS = `
uniform highp sampler2D u_grid;
uniform ivec2 u_cells;
// a cell's escape time in bins, or -1 inside the set
float time(ivec2 at) {
  vec4 g = texelFetch(u_grid, at, 0);
  return g.b > 0.5 ? -1.0 : (g.r * 256.0 + g.g) * ${((255 * BINS) / 65536).toFixed(8)};
}
`;

const TALLY = `${HEAD}${CELLS}
out uvec4 count;
void main() {
  vec4 ends = floor(gl_FragCoord.x) * 4.0 + vec4(1.0, 2.0, 3.0, 4.0); // four bins to a texel
  count = uvec4(0u);
  for (int x = 0; x < u_cells.x; x++) {
    float t = time(ivec2(x, gl_FragCoord.y));
    if (t >= 0.0) count += uvec4(lessThan(vec4(t), ends));
  }
}`;

const SUM = `${HEAD}
uniform highp usampler2D u_tally;
uniform ivec2 u_cells;
out uvec4 count;
void main() {
  count = uvec4(0u);
  for (int y = 0; y < u_cells.y; y++) count += texelFetch(u_tally, ivec2(gl_FragCoord.x, y), 0);
}`;

// Each cell is a small rectangle cut from a strip of the ramp's characters, no taller than the character itself:
// empty pixels cost as much as full ones. Blank ones aren't drawn.
const GLYPHS = `${HEAD}${CELLS}${PALETTE}
uniform highp usampler2D u_ranks;
uniform vec2 u_cell;
uniform vec2 u_ink[${RAMPS.classic.length}]; // where each character starts and ends, in pixels from the top of its cell
flat out vec3 v_col;
out vec2 v_at;
float before(int bin) { return bin < 0 ? 0.0 : float(texelFetch(u_ranks, ivec2(bin >> 2, 0), 0)[bin & 3]); }
void main() {
  ivec2 at = ivec2(gl_InstanceID % u_cells.x, gl_InstanceID / u_cells.x);
  float t = time(at);
  int bin = int(t);
  float rank = mix(before(bin - 1), before(bin), fract(t)) / max(before(${BINS - 1}), 1.0);
  int glyph = min(int(rank * ${RAMPS.classic.length}.0), ${RAMPS.classic.length - 1});
  v_at = vec2((gl_VertexID & 1) * int(u_cell.x), u_ink[glyph][gl_VertexID >> 1]);
  vec2 corner = vec2(v_at.x, u_cell.y - v_at.y) / u_cell;
  v_at.x += float(glyph) * u_cell.x;
  v_col = palette(rank) * (0.35 + 0.65 * rank);
  gl_Position = t < 0.0 || glyph == 0 ? vec4(2.0) : vec4((vec2(at) + corner) / vec2(u_cells) * 2.0 - 1.0, 0.0, 1.0);
}`;

const INK = `${HEAD}
uniform highp sampler2D u_glyphs;
flat in vec3 v_col;
in vec2 v_at;
out vec4 outColor;
void main() { outColor = vec4(v_col * texelFetch(u_glyphs, ivec2(v_at), 0).a, 1.0); }`;

// A finished picture, moved and scaled to where the view is now.
const SHOW = `${HEAD}
uniform highp sampler2D u_picture;
uniform vec2 u_size; // the picture may fill only a corner of its texture
uniform vec2 u_from;
uniform float u_step;
out vec4 outColor;
void main() {
  vec2 at = clamp(u_from + gl_FragCoord.xy * u_step, vec2(0.5), u_size - 0.5);
  outColor = vec4(texture(u_picture, at / vec2(textureSize(u_picture, 0))).rgb, 1.0);
}`;

const PICTURES = ['picture 1', 'picture 2'];
const TEXTURES = ['u_orbit', 'u_jumps', 'u_limits', 'u_far', 'u_grid', 'u_tally', 'u_ranks', 'u_glyphs', ...PICTURES]; // each keeps its own unit

export class FractalRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.programs = {};
    this.textures = {};
    this.fbos = {};
    for (const [unit, name] of TEXTURES.entries()) {
      this.textures[name] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
      const filter = PICTURES.includes(name) ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    this.image('u_ranks', gl.RGBA32UI, BINS / 4, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT);
    this.orbit = {};
    this.gridKey = '';
    this.cells = '';
    this.ink = new Float32Array(2 * RAMPS.classic.length);
    this.size = '';
    // Asked for all at once, they're built side by side: what the first picture needs, and the deep one for later.
    this.build('mandelbrot', COVER, fractal(FORMULAS.mandelbrot, false));
    this.build('tally', COVER, TALLY);
    this.build('sum', COVER, SUM);
    this.build('glyphs', GLYPHS, INK);
    this.build('mandelbrot deep', COVER, fractal(FORMULAS.mandelbrot, true));
    this.use('mandelbrot'); // fail here, not mid-frame, if shaders don't work
  }

  /** Start building a program. It happens in the background, as long as nobody asks how it went. */
  build(name, vertex, fragment) {
    const gl = this.gl;
    const program = gl.createProgram();
    const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    });
    gl.linkProgram(program);
    return (this.programs[name] = { program, shaders, u: null });
  }

  /** Switch to a program, built now if it wasn't already, and return its uniforms. */
  use(name, vertex, fragment) {
    const gl = this.gl;
    const p = this.programs[name] ?? this.build(name, vertex, fragment);
    gl.useProgram(p.program);
    if (!p.u) {
      if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) throw new Error(p.shaders.map((s) => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(p.program) || 'shader failed to link');
      p.u = {};
      for (let k = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); k--; ) {
        const u = gl.getActiveUniform(p.program, k).name;
        p.u[u] = gl.getUniformLocation(p.program, u);
      }
      for (const [unit, t] of TEXTURES.entries()) gl.uniform1i(p.u[t], unit);
    }
    return p.u;
  }

  /** Give one of the textures a size, and data if there is any. */
  image(name, internal, w, h, format, type, data = null) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + TEXTURES.indexOf(name));
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  }

  /** Fill one of the textures with floats, three or four to a texel. */
  table(name, values, channels) {
    const gl = this.gl;
    const rows = Math.ceil(values.length / channels / ROW);
    const data = new Float32Array(ROW * rows * channels);
    data.set(values);
    this.image(name, channels === 4 ? gl.RGBA32F : gl.RGB32F, ROW, rows, channels === 4 ? gl.RGBA : gl.RGB, gl.FLOAT, data);
  }

  /** Draw into one of the textures, or onto the canvas. */
  target(name) {
    const gl = this.gl;
    if (name && !this.fbos[name]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, (this.fbos[name] = gl.createFramebuffer()));
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textures[name], 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, name ? this.fbos[name] : null);
  }

  /**
   * Have a reference orbit for a view on the GPU, and the jumps along it. `reach` is how far the view's corners are
   * from its centre. Making them is most of what a frame asks of the processor, and any orbit nearby will do, so with
   * `slack` over 1 they're made for that much more and kept for the views that follow. Not for long, though: jumps
   * made for too wide a view are shorter than they could be. The orbit itself is good for as long as it starts inside
   * the view, and has the digits. Sets this.orbit, which says where that is.
   */
  setOrbit({ re, im, formula }, maxIter, reach, slack, abyss = false) {
    const old = this.orbit;
    const aside = old.formula === formula ? Math.hypot(num(re - old.re), num(im - old.im)) : Infinity;
    const bits = Math.ceil(32 - Math.log2(reach));
    const same = aside <= reach && maxIter <= old.maxIter && bits <= old.bits;
    if (same && aside + reach <= old.reach && (aside + reach) * slack ** 2 >= old.reach && abyss === old.abyss) return;
    this.orbit = same ? { ...old, abyss, reach: (aside + reach) * slack } : { re, im, formula, abyss, maxIter: Math.round(maxIter * 1.1) + 50, bits: Math.min(1000, bits + 64), reach: reach * slack };
    if (!same) this.orbit.points = referenceOrbit(re, im, this.orbit.maxIter, formula, this.orbit.bits);
    const orbit = this.orbit.points;
    this.len = orbit.length / 3;
    if (formula !== 'mandelbrot') return this.table('u_orbit', orbit, 3);
    const { leaves, nodes, limits, far } = jumpTable(orbit, this.orbit.reach, abyss);
    this.leaves = leaves / 4;
    if (abyss) this.table('u_far', far, 4);
    this.table('u_jumps', nodes, 4);
    this.table('u_limits', limits, 4);
    const pairs = new Float32Array((this.len - 2) * 2);
    for (let m = 2; m < this.len; m++) {
      pairs[2 * m - 4] = orbit[3 * m];
      pairs[2 * m - 3] = orbit[3 * m + 1];
    }
    this.table('u_orbit', pairs, 4);
  }

  setPalette(u, view, cycle) {
    const gl = this.gl;
    const p = PALETTES[view.palette] ?? PALETTES.rainbow;
    gl.uniform3fv(u.u_pa, p.a);
    gl.uniform3fv(u.u_pb, p.b);
    gl.uniform3fv(u.u_pc, p.c);
    gl.uniform3fv(u.u_pd, p.d);
    gl.uniform1f(u.u_cycle, cycle);
  }

  /** Run the fractal over a W x H target whose pixels are `aspect` times as tall as wide. */
  iterate(view, maxIter, W, H, aspect, cycle, encode) {
    const gl = this.gl;
    const name = view.formula in FORMULAS ? view.formula : 'mandelbrot';
    const pixel = view.width / W;
    const deep = pixel < SHALLOW;
    const abyss = pixel < ABYSS && name === 'mandelbrot';
    if (deep && name === 'mandelbrot' && !this.programs['mandelbrot abyss']) this.build('mandelbrot abyss', COVER, fractal(FORMULAS.mandelbrot, true, true)); // long before it's needed
    const u = this.use(abyss ? 'mandelbrot abyss' : deep ? `${name} deep` : name, COVER, fractal(FORMULAS[name], deep));
    if (deep) {
      this.setOrbit(view, maxIter, 0.5 * pixel * Math.hypot(W, H * aspect), abyss ? 8 : encode ? 1.1 : 1, abyss);
      gl.uniform1i(u.u_len, this.len);
      gl.uniform1i(u.u_leaves, this.leaves);
    }
    this.setPalette(u, view, cycle);
    gl.uniform1i(u.u_maxIter, maxIter);
    const { re, im } = deep ? this.orbit : view;
    const offset = [num(view.re - re), num(view.im - im)];
    gl.uniform2f(u.u_center, num(re), num(im));
    gl.uniform2f(u.u_offset, ...offset);
    gl.uniform2f(u.u_res, W, H);
    gl.uniform2f(u.u_pixel, pixel, FORMULAS[name].flip * pixel * aspect);
    if (abyss) {
      const e = Math.floor(Math.log2(pixel));
      gl.uniform1i(u.u_exp, e);
      gl.uniform2f(u.u_unit, pixel / 2 ** e, (pixel * aspect) / 2 ** e);
      gl.uniform2f(u.u_aside, offset[0] / 2 ** e, offset[1] / 2 ** e);
    }
    gl.uniform1i(u.u_encode, encode);
    gl.viewport(0, 0, W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Show the view, filling the canvas. A deep picture takes longer than a frame, so the last finished one is
   * shown, moved and scaled to fit, while the next is drawn, `load` pixels a frame. plan(atOnce) describes that
   * next one: { view, cycle, w, h, still }. `atOnce` is true when nothing can stand in, so it can only take one
   * frame; a still one is dropped once the view moves again.
   * Returns whether the screen shows exactly this view, as sharp as it gets.
   */
  draw(view, load, plan) {
    const gl = this.gl;
    const { width: W, height: H } = this.canvas;
    if (this.size !== `${W},${H}`) {
      this.size = `${W},${H}`;
      for (const name of PICTURES) this.image(name, gl.RGBA8, W, H, gl.RGBA, gl.UNSIGNED_BYTE);
      this.shown = this.next = null;
    }
    let at = this.shown && placeIn(this.shown, view, W, H);
    if (!at || (this.next?.still && this.next.view !== view)) this.next = null;
    if (!at) {
      this.slice(plan(true), Infinity);
      at = placeIn(this.shown, view, W, H);
    }
    this.target(null);
    const u = this.use('show', COVER, SHOW);
    gl.uniform1i(u.u_picture, TEXTURES.indexOf(this.shown.name));
    gl.uniform2f(u.u_size, this.shown.w, this.shown.h);
    gl.uniform2f(u.u_from, at.x, at.y);
    gl.uniform1f(u.u_step, at.k);
    gl.viewport(0, 0, W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const done = this.shown.view === view && this.shown.w === W;
    if (!done) {
      const next = this.next ?? plan(false);
      this.slice(next, next.still ? 4 * load : load); // with nothing moving, nobody sees a late frame
    }
    return done;
  }

  /** Draw the next rows of a picture, `load` pixels of them. Once it's finished, it's the one to show. */
  slice(p, load) {
    const gl = this.gl;
    this.next = p;
    p.name ??= PICTURES.find((name) => name !== this.shown?.name);
    p.drawn ??= 0;
    const rows = Math.min(p.h - p.drawn, Math.ceil(load / p.w));
    this.target(p.name);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, p.drawn, p.w, rows);
    this.iterate(p.view, iterationsFor(p.view.width), p.w, p.h, 1, p.cycle, 0);
    gl.disable(gl.SCISSOR_TEST);
    p.drawn += rows;
    if (p.drawn < p.h) return;
    this.shown = p;
    this.next = null;
  }

  /** Draw the view as coloured characters, in cells of w x h canvas pixels. */
  drawAscii(view, maxIter, cycle, w, h) {
    const gl = this.gl;
    const { width: W, height: H } = this.canvas;
    const cols = Math.max(10, Math.floor(W / w));
    const rows = Math.max(5, Math.floor(H / h));
    const cells = `${cols},${rows},${w},${h}`;
    if (cells !== this.cells) {
      this.cells = cells;
      this.gridKey = '';
      this.image('u_grid', gl.RGBA8, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE);
      this.image('u_tally', gl.RGBA16UI, BINS / 4, rows, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT);
      this.image('u_glyphs', gl.RGBA8, w * RAMPS.classic.length, h, gl.RGBA, gl.UNSIGNED_BYTE, strip(w, h, this.ink));
    }
    const key = `${view.re},${view.im},${view.width},${view.formula},${maxIter}`;
    if (key !== this.gridKey) {
      this.gridKey = key;
      this.target('u_grid');
      this.iterate(view, maxIter, cols, rows, h / w, 0, 1);
      for (const [texture, name, source, h] of [['u_tally', 'tally', TALLY, rows], ['u_ranks', 'sum', SUM, 1]]) {
        this.target(texture);
        gl.uniform2i(this.use(name, COVER, source).u_cells, cols, rows);
        gl.viewport(0, 0, BINS / 4, h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    this.target(null);
    const u = this.use('glyphs', GLYPHS, INK);
    this.setPalette(u, view, cycle);
    gl.uniform2i(u.u_cells, cols, rows);
    gl.uniform2f(u.u_cell, w, h);
    gl.uniform2fv(u['u_ink[0]'], this.ink);
    gl.viewport((W - cols * w) >> 1, (H - rows * h) >> 1, cols * w, rows * h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cols * rows);
  }
}

/** The ramp's characters side by side, each in a cell of w x h pixels. Puts the rows each one covers in `ink`. */
function strip(w, h, ink) {
  const canvas = document.createElement('canvas');
  canvas.width = w * RAMPS.classic.length;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  // size the font so one character advances exactly one cell, whatever monospace font we get
  ctx.font = `100px ${MONO}`;
  ctx.font = `${((100 * w) / ctx.measureText('M').width).toFixed(2)}px ${MONO}`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  [...RAMPS.classic].forEach((c, k) => {
    ctx.fillText(c, k * w, 0);
    // measured, not read back from the pixels: that's what trackers do, and browsers and blockers treat it as such
    const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(c);
    ink[2 * k] = Math.max(0, Math.floor(-up) - 1); // a row to spare, for soft edges
    ink[2 * k + 1] = Math.min(h, Math.ceil(down) + 1);
  });
  return canvas;
}

export { iterationsFor };
