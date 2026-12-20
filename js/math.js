// The maths behind the site's fractals. No DOM in here, so the tests can run it in Node.
// The GPU shader in fractal.js runs the same perturbation loop as perturb() below, with jumpTable()'s
// shortcuts through it.

// Cosine palettes, colour(t) = a + b cos(2 pi (c t + d)), after Inigo Quilez.
// The same fifteen schemes as the terminal explorer.
export const PALETTES = {
  rainbow: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.33, 0.67] },
  sunset: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.1, 0.2] },
  ocean: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 0.7, 0.4], d: [0, 0.15, 0.2] },
  electric: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [2, 1, 0], d: [0.5, 0.2, 0.25] },
  lava: { a: [0.8, 0.5, 0.4], b: [0.2, 0.4, 0.2], c: [2, 1, 1], d: [0, 0.25, 0.25] },
  ice: { a: [0.4, 0.6, 0.8], b: [0.4, 0.4, 0.3], c: [1, 1, 1], d: [0.5, 0.5, 0.5] },
  matrix: { a: [0.05, 0.5, 0.15], b: [0.05, 0.5, 0.15], c: [1, 1, 1], d: [0, 0, 0] },
  vapor: { a: [0.7, 0.5, 0.8], b: [0.3, 0.4, 0.2], c: [1, 1, 1], d: [0, 0.5, 0.25] },
  mono: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0, 0] },
  gold: { a: [0.6, 0.45, 0.15], b: [0.4, 0.35, 0.15], c: [1, 1, 1], d: [0, 0.05, 0.1] },
  neon: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 0.5], d: [0.8, 0.9, 0.3] },
  forest: { a: [0.25, 0.45, 0.2], b: [0.2, 0.35, 0.15], c: [1, 1, 1], d: [0.1, 0.2, 0.4] },
  blood: { a: [0.5, 0.06, 0.08], b: [0.5, 0.06, 0.08], c: [1, 1, 1], d: [0, 0, 0] },
  candy: { a: [0.8, 0.62, 0.75], b: [0.2, 0.3, 0.25], c: [1, 1, 1], d: [0, 0.33, 0.67] },
  aurora: { a: [0.3, 0.6, 0.5], b: [0.3, 0.4, 0.4], c: [1, 1, 1], d: [0.6, 0.1, 0.3] },
};
export const PALETTE_NAMES = Object.keys(PALETTES);

// Escape when |z|^2 passes this. Far beyond 4, so the smooth colouring has no seams.
export const BAILOUT = 1e6;

// Every formula is z -> f(z) + c from z = 0, where f squares z = x + iy and then may fold it:
// `fold` takes |x^2 - y^2| for the real part, and `imag` says how the imaginary part is made.
const XY = 0; // 2xy, as z^2 has it
const ABS_XY = 1; // 2|xy|, the Burning Ship's fold
const NEG_XY = 2; // -2xy, the Tricorn (z-bar squared)
const X_ABS_Y = 3; // -2x|y|, the perpendicular ship

// Flipped formulas are drawn with the imaginary axis pointing down, so the ships sail upright.
export const FORMULAS = {
  mandelbrot: { label: 'Mandelbrot', home: { re: -0.6, im: 0, width: 3.6 }, flip: 1, fold: false, imag: XY },
  ship: { label: 'Burning Ship', home: { re: -0.45, im: -0.5, width: 3.6 }, flip: -1, fold: false, imag: ABS_XY },
  celtic: { label: 'Celtic', home: { re: -0.84, im: 0, width: 5.3 }, flip: 1, fold: true, imag: XY },
  buffalo: { label: 'Buffalo', home: { re: -0.82, im: -0.62, width: 4.4 }, flip: -1, fold: true, imag: ABS_XY },
  perp: { label: 'Perpendicular Ship', home: { re: -0.5, im: 0.1, width: 4.4 }, flip: 1, fold: false, imag: X_ABS_Y },
  tricorn: { label: 'Tricorn', home: { re: -0.5, im: 0, width: 5.4 }, flip: 1, fold: false, imag: NEG_XY },
};

/** |c + d| - |c|, without losing d to rounding when c is much bigger (for the folds' abs()). */
export function diffabs(c, d) {
  const cd = c + d;
  if (c >= 0) return cd >= 0 ? d : -d - 2 * c;
  return cd > 0 ? d + 2 * c : -d;
}

/** One step z -> f(z) + c of a formula, in doubles, as [x, y]. */
function step(x, y, cre, cim, { fold, imag }) {
  const re = x * x - y * y;
  const im = imag === ABS_XY ? 2 * Math.abs(x * y) : imag === NEG_XY ? -2 * x * y : imag === X_ABS_Y ? -2 * x * Math.abs(y) : 2 * x * y;
  return [(fold ? Math.abs(re) : re) + cre, im + cim];
}

/**
 * Reference orbit Z_0 = 0, Z_k+1 = f(Z_k) + C at the view centre, in doubles.
 * Stops four steps after maxIter, or after |Z|^2 passes BAILOUT: the GPU takes steps four at a time,
 * so it can look that far past the end. Returns [re0, im0, q0, re1, im1, q1, ...]
 * with q = re^2 - im^2 for the folds, worked out here in doubles: the GPU's float32 re and im
 * would lose it to cancellation near re = ±im, which is exactly where the fold needs it.
 */
export function referenceOrbit(cre, cim, maxIter, formula = 'mandelbrot') {
  const f = FORMULAS[formula];
  const out = [0, 0, 0];
  let x = 0;
  let y = 0;
  let end = maxIter + 4;
  for (let k = 0; k < end; k++) {
    [x, y] = step(x, y, cre, cim, f);
    out.push(x, y, x * x - y * y);
    if (x * x + y * y > BAILOUT) end = Math.min(end, k + 5);
  }
  return Float64Array.from(out);
}

/** Smooth (continuous) iteration count from the step it escaped on and |z|^2 there. */
export const smoothIter = (i, r2) => i + 1 - Math.log2(0.5 * Math.log(r2));

/**
 * Escape time of the point C + dc, following only its difference d from the reference orbit
 * (perturbation theory). With rebasing (Zhuoran, 2021): when |Z + d| drops below |d|, or the
 * reference runs out, carry on from d = Z + d at the start of the orbit. That replaces the
 * usual glitch detection. Returns the smooth iteration count, or -1 if it never escaped.
 */
export function perturb(orbit, dcre, dcim, maxIter, formula = 'mandelbrot') {
  const { fold, imag } = FORMULAS[formula];
  const len = orbit.length / 3;
  let dx = 0;
  let dy = 0;
  let m = 0;
  for (let i = 0; i < maxIter; i++) {
    const X = orbit[3 * m];
    const Y = orbit[3 * m + 1];
    const t = (2 * X + dx) * dx - (2 * Y + dy) * dy; // how x^2 - y^2 moves
    const cross = X * dy + Y * dx + dx * dy; // how xy moves
    let ny = 2 * cross;
    if (imag === ABS_XY) ny = 2 * diffabs(X * Y, cross);
    else if (imag === NEG_XY) ny = -ny;
    else if (imag === X_ABS_Y) {
      const D = diffabs(Y, dy); // how |y| moves
      ny = -2 * (X * D + dx * (Math.abs(Y) + D));
    }
    dx = (fold ? diffabs(orbit[3 * m + 2], t) : t) + dcre;
    dy = ny + dcim;
    m++;
    const zx = orbit[3 * m] + dx;
    const zy = orbit[3 * m + 1] + dy;
    const r2 = zx * zx + zy * zy;
    if (r2 > BAILOUT) return smoothIter(i, r2);
    if (r2 < dx * dx + dy * dy || m >= len - 1) {
      dx = zx;
      dy = zy;
      m = 0;
    }
  }
  return -1;
}

// A jump may be off by this fraction of d: a tenth of a pixel or so at the edge of a 2400-pixel view.
const JUMP_ERROR = 2 ** -14;
// And d has to stay this much smaller than Z all the way, so that no jump skips a rebase.
const JUMP_NEAR = 2 ** -4;

/**
 * Shortcuts along a Mandelbrot reference orbit. While d is small, the n steps from Z_m to Z_m+n
 * come to d -> A d + C d^2 + B dc, so one jump does the work of all of them (bilinear
 * approximation, with the square kept: it doubles the digits d may grow by before it's too big).
 * Jumps are 4, 8, 16... steps long and start at m = 1 plus a multiple of their length, so they
 * form a binary tree: node k's two halves are nodes 2k and 2k + 1, and the jump of 4 from m is
 * node (leaves + m - 1) / 4. `reach` is the largest |dc| in the view.
 * Returns eight floats a node, A, B, C and Z_m+n, and four more in `limits`: the |d|^2 it holds
 * below, then the same for the jumps 2, 4 and 8 times as long from the same step (0 when there's none).
 */
export function jumpTable(orbit, reach) {
  const steps = orbit.length / 3 - 2;
  let leaves = 4;
  while (leaves < steps) leaves *= 2;
  const nodes = new Float32Array(leaves * 4);
  const own = new Float32Array(leaves / 2);
  const limits = new Float32Array(leaves * 2);
  const t = new Float64Array(Math.max(0, steps) * 7); // A, B, C and the limit on |d|, for every jump of one length
  for (let j = 0; j < steps; j++) {
    const x = orbit[3 * j + 3];
    const y = orbit[3 * j + 4];
    t[7 * j] = 2 * x;
    t[7 * j + 1] = 2 * y;
    t[7 * j + 2] = t[7 * j + 4] = 1;
    t[7 * j + 6] = x * x + y * y > BAILOUT ? 0 : JUMP_NEAR * Math.sqrt(x * x + y * y); // none past the escape
  }
  for (let n = 2, count = steps >> 1; count > 0; n *= 2, count >>= 1) {
    for (let j = 0; j < count; j++) {
      // the first half, p, then the second, q; the result goes where only finished ones are read from
      const i = 14 * j;
      const ax = t[i], ay = t[i + 1], bx = t[i + 2], by = t[i + 3], cx = t[i + 4], cy = t[i + 5], rp = t[i + 6];
      const Ax = t[i + 7], Ay = t[i + 8], Bx = t[i + 9], By = t[i + 10], Cx = t[i + 11], Cy = t[i + 12], rq = t[i + 13];
      const a = Math.sqrt(ax * ax + ay * ay);
      const b = Math.sqrt(bx * bx + by * by) * reach;
      const c = Math.sqrt(cx * cx + cy * cy);
      const A = Math.sqrt(Ax * Ax + Ay * Ay) * JUMP_ERROR;
      const C = Math.sqrt(Cx * Cx + Cy * Cy) * 2;
      // p's limit, then q's seen through p, then where the d^3 left out would show; dc's share must stay small too
      const r = C * b > A ? 0 : Math.min(rp, (rq - b) / (a + c * rp), Math.sqrt(A / (C * c)));
      const ux = ax * ax - ay * ay;
      const uy = 2 * ax * ay;
      const o = 7 * j;
      t[o] = ax * Ax - ay * Ay;
      t[o + 1] = ax * Ay + ay * Ax;
      t[o + 2] = Ax * bx - Ay * by + Bx;
      t[o + 3] = Ax * by + Ay * bx + By;
      t[o + 4] = Ax * cx - Ay * cy + Cx * ux - Cy * uy;
      t[o + 5] = Ax * cy + Ay * cx + Cx * uy + Cy * ux;
      t[o + 6] = r > 0 ? r : 0; // also turns the NaN of an overflow into "never"
      if (n < 4) continue;
      const k = leaves / n + j;
      for (let f = 0; f < 6; f++) nodes[8 * k + f] = t[o + f];
      nodes[8 * k + 6] = orbit[3 * (n * j + n + 1)];
      nodes[8 * k + 7] = orbit[3 * (n * j + n + 1) + 1];
      own[k] = t[o + 6] ** 2;
    }
  }
  for (let k = 1; k < leaves / 2; k++) {
    for (let up = 0; up < 4 && k % 2 ** up === 0; up++) limits[4 * k + up] = own[k >> up];
  }
  return { leaves, nodes, limits };
}

/**
 * Where the pixels of a W x H canvas showing `view` fall in a picture, w x h, of another view: pixel p is at
 * (x, y) + k p. Null when that picture can't stand in for the view: it's of something else, or too far away.
 */
export function placeIn({ view: from, w, h }, view, W, H) {
  const pixel = from.width / w;
  const k = view.width / W / pixel;
  const x = w / 2 + (view.re - from.re) / pixel - (W / 2) * k;
  const y = h / 2 + (FORMULAS[view.formula].flip * (view.im - from.im)) / pixel - (H / 2) * k;
  const edge = 0.06 * w; // of the view may be missing, or it would lag behind every quick drag
  const covers = Math.min(x, y) > -edge && x + W * k < w + edge && y + H * k < h + edge;
  const same = from.formula === view.formula && from.palette === view.palette;
  return same && covers && W * k > w / 2 ? { x, y, k } : null;
}

/** Plain iteration of C in doubles: the slow, obvious version, for checking perturb(). */
export function direct(cre, cim, maxIter, formula = 'mandelbrot') {
  const f = FORMULAS[formula];
  let x = 0;
  let y = 0;
  for (let i = 0; i < maxIter; i++) {
    [x, y] = step(x, y, cre, cim, f);
    const r2 = x * x + y * y;
    if (r2 > BAILOUT) return smoothIter(i, r2);
  }
  return -1;
}

/** Iteration limit for a view of this width: more detail needs more steps the deeper you go. */
export function iterationsFor(width) {
  const depth = Math.max(0, Math.log2(3.6 / width));
  return Math.round(Math.min(6000, 220 + 34 * depth + 1.1 * depth * depth));
}

// Where the autopilot dives. The spiral and junction centres are Misiurewicz points,
// which look alike at every depth; the rest stop where the picture is best.
// Doubles run out of digits near widths of 1e-13, so no dive goes deeper than that.
// The ship's relatives keep small copies of themselves on the antenna, left of -1.75.
export const DIVES = [
  { name: 'Seahorse Valley', re: -0.7436438870371587, im: 0.13182590420531197, width: 4e-12, palette: 'ocean' },
  { name: 'Double spiral', re: -0.7756837680090538, im: 0.1364673682946901, width: 4e-12, palette: 'electric' },
  { name: 'Triple junction', re: -0.10109636384562212, im: 0.95628651080914151, width: 4e-12, palette: 'vapor' },
  { name: 'Feigenbaum point', re: -1.4011551890920506, im: 0, width: 3e-4, palette: 'gold' },
  { name: 'Quad junction', re: 0.36636298342276435, im: 0.59153377326144518, width: 4e-12, palette: 'aurora' },
  { name: 'A mini Mandelbrot', re: -1.7548776662466927, im: 0, width: 0.04, palette: 'lava' },
  { name: 'Burning Ship', formula: 'ship', re: -1.7626, im: -0.012, width: 0.075, palette: 'sunset' },
  { name: 'A small Celtic', formula: 'celtic', re: -1.7548776662466927, im: 0, width: 0.085, palette: 'vapor' },
  { name: 'A small Perpendicular Ship', formula: 'perp', re: -1.9407998065294848, im: 0, width: 0.004, palette: 'neon' },
];

/** Characters for ASCII mode, sparse to dense, as in the terminal explorer. */
export const RAMPS = { classic: ' .:-=+*#%@' };

/** "2.4 × 10^12" style magnification for a view width. */
export function formatZoom(width, home = 3.6) {
  const z = home / width;
  if (z < 1000) return `${z < 10 ? z.toFixed(1) : Math.round(z)}×`;
  const e = Math.floor(Math.log10(z));
  return `${(z / 10 ** e).toFixed(1)} × 10^${e}`;
}
