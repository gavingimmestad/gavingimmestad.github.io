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

// Where a view is takes more digits than a double has, so its centre is a pair of BigInts, in units of 2^-PLACES.
// Everything else is a difference between two nearby points, and a double does for that.
const PLACES = 1100;

/** A coordinate from a number or a decimal such as "-0.7436" or "3e-200". Null if it isn't one. */
export function fix(x) {
  const m = /^(-?)(\d{0,400})\.?(\d{0,400})(?:e([+-]?\d{1,3}))?$/i.exec(x);
  if (!m || !(m[2] + m[3])) return null;
  const tens = Number(m[4] ?? 0) - m[3].length;
  const digits = BigInt(m[1] + m[2] + m[3]) << BigInt(PLACES);
  return tens < 0 ? digits / 10n ** BigInt(-tens) : digits * 10n ** BigInt(tens);
}

/** The nearest double to a coordinate, or to the difference between two. */
export function num(b) {
  const big = b >> 1000n; // Number() overflows at 2^1024
  return big > 0n || big < -1n ? Number(b >> 100n) / 2 ** 1000 : Number(b) / 2 ** 1000 / 2 ** 100;
}

/** A coordinate as a decimal, cut off after so many places. */
export function decimal(b, places) {
  const digits = String(((b < 0n ? -b : b) * 10n ** BigInt(places)) >> BigInt(PLACES)).padStart(places + 1, '0');
  return `${b < 0n ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

/** One step z -> f(z) + c of a formula, in doubles, as [x, y]. */
function step(x, y, cre, cim, { fold, imag }) {
  const re = x * x - y * y;
  const im = imag === ABS_XY ? 2 * Math.abs(x * y) : imag === NEG_XY ? -2 * x * y : imag === X_ABS_Y ? -2 * x * Math.abs(y) : 2 * x * y;
  return [(fold ? Math.abs(re) : re) + cre, im + cim];
}

/**
 * Reference orbit Z_0 = 0, Z_k+1 = f(Z_k) + C at the view centre, as doubles, but worked out to `bits` binary
 * places: a deep view needs about as many as its pixels take to tell apart. Stops four steps after maxIter,
 * or after |Z|^2 passes BAILOUT: the GPU takes steps four at a time, so it can look that far past the end.
 * Returns [re0, im0, q0, re1, im1, q1, ...]
 * with q = re^2 - im^2 for the folds, worked out here in doubles: the GPU's float32 re and im
 * would lose it to cancellation near re = ±im, which is exactly where the fold needs it.
 */
export function referenceOrbit(cre, cim, maxIter, formula = 'mandelbrot', bits = 80) {
  const { fold, imag } = FORMULAS[formula];
  const abs = (v) => (v < 0n ? -v : v);
  const places = BigInt(bits);
  const [cx, cy] = [cre, cim].map((v) => (typeof v === 'bigint' ? v : fix(v)) >> (BigInt(PLACES) - places));
  const unit = 2 ** -bits;
  const out = [0, 0, 0];
  let [x, y, q] = [0n, 0n, 0n];
  let end = maxIter + 4;
  for (let k = 0; k < end; k++) {
    const xy = imag === X_ABS_Y ? -x * abs(y) : imag === ABS_XY ? abs(x * y) : imag === NEG_XY ? -x * y : x * y;
    x = (fold ? abs(q) : q) + cx;
    y = (xy >> (places - 1n)) + cy;
    q = (x * x - y * y) >> places;
    const [re, im] = [Number(x) * unit, Number(y) * unit];
    out.push(re, im, Number(q) * unit);
    if (re * re + im * im > BAILOUT) end = Math.min(end, k + 5);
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
// Jumps that multiply d by more than this are left to `far`: float32 has no room for them.
const JUMP_MOST = 1e30;
const NEVER = -1e4; // the logarithm of a limit no d is below

/**
 * Shortcuts along a Mandelbrot reference orbit. While d is small, the n steps from Z_m to Z_m+n
 * come to d -> A d + C d^2 + B dc, so one jump does the work of all of them (bilinear
 * approximation, with the square kept: it doubles the digits d may grow by before it's too big).
 * Jumps are 4, 8, 16... steps long and start at m = 1 plus a multiple of their length, so they
 * form a binary tree: node k's two halves are nodes 2k and 2k + 1, and the jump of 4 from m is
 * node (leaves + m - 1) / 4. `reach` is the largest |dc| in the view.
 * Returns eight floats a node, A, B, C and Z_m+n, and four more in `limits`: the |d|^2 it holds
 * below, then the same for the jumps 2, 4 and 8 times as long from the same step (0 when there's none).
 * A deep view starts with d far below what float32 can hold. For it there's `far`, with the jumps of 1 and 2 as well,
 * so that the jump of 1 from m is node leaves + m - 1: sixteen floats a node, A, B, C and Z_m+n to be multiplied by
 * two to the power of the next four, and the logarithm to base 2 of the |d| it holds below. A jump of 1 always holds.
 */
export function jumpTable(orbit, reach, deep = false) {
  const steps = orbit.length / 3 - 2;
  let leaves = 4;
  while (leaves < steps) leaves *= 2;
  const nodes = new Float32Array(leaves * 4);
  const own = new Float32Array(leaves / 2);
  const limits = new Float32Array(leaves * 2);
  const far = deep ? new Float32Array(leaves * 32) : null;
  for (let k = 12; k < far?.length; k += 16) far[k] = NEVER; // some jumps would run past the end, and stay blank
  const t = new Float64Array(Math.max(0, steps) * 7); // A, B, C and the limit on |d|, for every jump of one length
  for (let j = 0; j < steps; j++) {
    const x = orbit[3 * j + 3];
    const y = orbit[3 * j + 4];
    t[7 * j] = 2 * x;
    t[7 * j + 1] = 2 * y;
    t[7 * j + 2] = t[7 * j + 4] = 1;
    t[7 * j + 6] = x * x + y * y > BAILOUT ? 0 : JUMP_NEAR * Math.sqrt(x * x + y * y); // none past the escape
    if (far) farNode(far, leaves + j, t, 7 * j, orbit[3 * j + 6], orbit[3 * j + 7]);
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
      const k = leaves / n + j;
      const x = orbit[3 * (n * j + n + 1)];
      const y = orbit[3 * (n * j + n + 1) + 1];
      if (far) farNode(far, k, t, o, x, y);
      if (n < 4) continue;
      for (let f = 0; f < 6; f++) nodes[8 * k + f] = t[o + f];
      nodes[8 * k + 6] = x;
      nodes[8 * k + 7] = y;
      const most = Math.max(Math.abs(t[o]), Math.abs(t[o + 1]), Math.abs(t[o + 2]), Math.abs(t[o + 3]), Math.abs(t[o + 4]), Math.abs(t[o + 5]));
      own[k] = most < JUMP_MOST ? t[o + 6] ** 2 : 0;
    }
  }
  for (let k = 1; k < leaves / 2; k++) {
    for (let up = 0; up < 4 && k % 2 ** up === 0; up++) limits[4 * k + up] = own[k >> up];
  }
  return { leaves, nodes, limits, far };
}

/** Write node k of `far`: the jump at t[o], landing on x + iy. */
function farNode(far, k, t, o, x, y) {
  for (let v = 0; v < 4; v++) {
    const re = v < 3 ? t[o + 2 * v] : x;
    const im = v < 3 ? t[o + 2 * v + 1] : y;
    const e = Math.max(-1e4, Math.floor(Math.log2(Math.max(Math.abs(re), Math.abs(im)))));
    far[16 * k + 2 * v] = re / 2 ** e || 0;
    far[16 * k + 2 * v + 1] = im / 2 ** e || 0;
    far[16 * k + 8 + v] = e;
  }
  far[16 * k + 12] = Math.max(NEVER, Math.log2(t[o + 6]));
}

/**
 * Where the pixels of a W x H canvas showing `view` fall in a picture, w x h, of another view: pixel p is at
 * (x, y) + k p. Null when that picture can't stand in for the view: it's of something else, or too far away.
 */
export function placeIn({ view: from, w, h }, view, W, H) {
  const pixel = from.width / w;
  const k = view.width / W / pixel;
  const x = w / 2 + num(view.re - from.re) / pixel - (W / 2) * k;
  const y = h / 2 + (FORMULAS[view.formula].flip * num(view.im - from.im)) / pixel - (H / 2) * k;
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
  return Math.round(Math.max(20 * depth, Math.min(6000, 220 + 34 * depth + 1.1 * depth * depth)));
}

// How far in a view can go: as far as doubles can still tell a deep view's pixels apart. The folded formulas
// have no jumps, so their differences have to fit in float32 from the first step.
export const narrowest = (formula) => (formula === 'mandelbrot' ? 1e-280 : 1e-26);

// Where the autopilot dives. The first four are Misiurewicz points, which look alike at every depth, so a dive into
// one never runs out of things to see. They're given to 300 digits. The rest end where there's nothing more to come.
// The ship's relatives keep small copies of themselves on the antenna, left of -1.75.
export const DIVES = [
  {
    name: 'Seahorse Valley', width: narrowest('mandelbrot'), palette: 'ocean',
    re: '-0.745158063801619555274971330452363428857670791812238931828818530182813826193743252008126139293741048749955468103252542853741406532273675967330176109867919681520571026837754659841908467615140898975418170576957585722243017476474355798405325528852108919279804041844652791650854190659734081018028413904992',
    im: '0.112574916205416521177136874737244801679796793331864536857177583799364691738148383664122185137633701288504782922861955900009816486052875104904162930006788794947039305432020025650462111158358760528786851109767386900027437712540027671618392646606811701809595148777310390236442863981864700319611365816280',
  },
  {
    name: 'Double spiral', width: narrowest('mandelbrot'), palette: 'electric',
    re: '-0.775683768009053797469483503934741045728246504615800394794952001400666017222819589894883159368782255028252296689050972508942991790804637379375064948277466851397737639988597830060096399129865894739475697095406364503221246672424856704985538399732979983625775760983818477478281146623356755410282100970882',
    im: '0.136467368294690124733274409617848765197772111592467696407800195400835665974815500875448611244178656625706823059759836009902469392551108149827753781145286649993814296666641015839865443932434240927700827323224648372086850408983014272362032382603194379430368984828366221324643855381738246127277999868022',
  },
  {
    name: 'Triple junction', width: narrowest('mandelbrot'), palette: 'vapor',
    re: '-0.101096363845622161025785445738622565463805442826253483876931177660780840740470584274821219810516779033404531908556741193971546144260911882355703907680301615758418143435454482306810666402941937826741189160781952644899539699533446682339312669900981755715042520653886699186134433396160061056277538514426',
    im: '0.956286510809141500771096057729977435809833336510529170034314321500524659065716732526978410787339807204344472492646928436675240656746572265620081571974155131383122805488444381057167787020373839505547727930954831195319038517002487791767011310564946205455348585993061500442739744776204598008597391597760',
  },
  {
    name: 'Quad junction', width: narrowest('mandelbrot'), palette: 'aurora',
    re: '0.366362983422764341328932730797849058049853857302798581020042294955577332518413468412047703920294463751775862985570364430870422389781824238035327279554166809054396640210819264322642287304844582906302727569064033522334197999852200606052235880592047169858286486114914120723102101016792835633474465731813',
    im: '0.591533773261445227577493493716541981153545720382641121464347350418803619778012356652881811320323944548891548753811867677719460529594298003643656427366717980379532346172581896823117703019389221748711907629210726128812645671547767596790199531212372306712616418045774048634210183512386013412230933506962',
  },
  { name: 'Feigenbaum point', re: -1.4011551890920506, im: 0, width: 3e-4, palette: 'gold' },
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
