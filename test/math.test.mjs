import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAILOUT, DIVES, FORMULAS, PALETTE_NAMES, decimal, diffabs, direct, fix, formatZoom, iterationsFor, jumpTable, narrowest, num, perturb, placeIn, referenceOrbit, smoothIter } from '../js/math.js';

// A seeded generator, so a failure repeats exactly.
function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/**
 * Compare perturbation with plain iteration on random points around (re, im).
 * Points near the set are chaotic: any rounding difference changes how long they take to
 * escape, whichever method is right. So points that escape quickly must agree exactly, and
 * the rest only to within 2%.
 */
function agreement(re, im, width, formula, maxIter, iterate = perturb) {
  const orbit = referenceOrbit(re, im, maxIter, formula);
  const rand = rng(7);
  let close = 0;
  let quick = 0;
  let quickSame = 0;
  const n = 400;
  for (let k = 0; k < n; k++) {
    const dx = (rand() - 0.5) * width;
    const dy = (rand() - 0.5) * width;
    const a = iterate(orbit, dx, dy, maxIter, formula);
    const b = direct(re + dx, im + dy, maxIter, formula);
    if ((a < 0 && b < 0) || (a >= 0 && b >= 0 && Math.abs(a - b) <= 0.02 * b + 0.05)) close++;
    if (b >= 0 && b < 100) {
      quick++;
      if (Math.abs(a - b) < 0.05) quickSame++;
    }
  }
  return { close: close / n, quick: quick ? quickSame / quick : 1 };
}

// The shader's loop with float32 arithmetic, as the GPU runs it (the orbit is uploaded as float32).
function perturb32(orbit64, dcre, dcim, maxIter, formula = 'mandelbrot') {
  const f = Math.fround;
  const orbit = Float32Array.from(orbit64);
  const { fold, imag } = FORMULAS[formula];
  const len = orbit.length / 3;
  let dx = 0;
  let dy = 0;
  let m = 0;
  dcre = f(dcre);
  dcim = f(dcim);
  for (let i = 0; i < maxIter; i++) {
    const X = orbit[3 * m];
    const Y = orbit[3 * m + 1];
    const nx = f(f(f(f(2 * X) + dx) * dx) - f(f(f(2 * Y) + dy) * dy));
    const cross = f(f(f(X * dy) + f(Y * dx)) + f(dx * dy));
    let ny = f(2 * cross);
    if (imag === 1) ny = f(2 * f(diffabs(f(X * Y), cross))); // 2|xy|
    else if (imag === 2) ny = -ny; // -2xy
    else if (imag === 3) { // -2x|y|
      const D = f(diffabs(Y, dy));
      ny = f(-2 * f(f(X * D) + f(dx * f(Math.abs(Y) + D))));
    }
    dx = f((fold ? f(diffabs(orbit[3 * m + 2], nx)) : nx) + dcre);
    dy = f(ny + dcim);
    m++;
    const zx = f(orbit[3 * m] + dx);
    const zy = f(orbit[3 * m + 1] + dy);
    const r2 = f(f(zx * zx) + f(zy * zy));
    if (r2 > BAILOUT) return smoothIter(i, r2);
    if (r2 < f(f(dx * dx) + f(dy * dy)) || m >= len - 1) {
      dx = zx;
      dy = zy;
      m = 0;
    }
  }
  return -1;
}

/**
 * The deep Mandelbrot shader's loop (JUMPING in fractal.js) in float32: jumps where the table has one
 * that's good for this d, and otherwise four steps at a time, until the point is out or squeezed into a
 * cycle. Returns the escape time and the loop's turns.
 */
function jump32(orbit64, { leaves, nodes, limits }, dcre, dcim, maxIter) {
  const f = Math.fround;
  const orbit = Float32Array.from(orbit64);
  const c = [f(dcre), f(dcim)];
  const add = (a, b) => [f(a[0] + b[0]), f(a[1] + b[1])];
  const mul = (a, b) => [f(f(a[0] * b[0]) - f(a[1] * b[1])), f(f(a[0] * b[1]) + f(a[1] * b[0]))];
  const size = (a) => f(f(a[0] * a[0]) + f(a[1] * a[1]));
  const at = (table, k) => [table[k], table[k + 1]];
  let [z, d, Z] = [[0, 0], [0, 0], [0, 0]];
  let [r2, dd, squeeze, i, j, turns] = [0.25, 0, 1, 0, 0, 0];
  const land = (next) => {
    Z = next;
    z = add(Z, d);
    r2 = size(z);
    dd = size(d);
  };
  while (i < maxIter && squeeze > 1e-18 && r2 <= BAILOUT) {
    turns++;
    if (r2 < dd || i === 0) {
      squeeze *= 4 * r2;
      d = add(mul(z, z), c);
      land(at(orbit, 3));
      i++;
      j = 0;
      if (r2 > BAILOUT || r2 < dd) continue;
    }
    let node = leaves / 4 + j;
    if (dd < limits[4 * node]) {
      let n = 1;
      for (; dd < limits[4 * node + 1]; n *= 2) node >>= 1;
      const a = at(nodes, 8 * node);
      const cd = mul(at(nodes, 8 * node + 4), d);
      squeeze *= size(add(add(a, cd), cd));
      d = add(mul(add(a, cd), d), mul(at(nodes, 8 * node + 2), c));
      land(at(nodes, 8 * node + 6));
      i += 4 * n;
      j += n;
    } else {
      for (let k = 0; k < 4 && (k === 0 || (r2 <= BAILOUT && r2 >= dd)); k++) {
        squeeze *= 4 * r2;
        d = add(mul(add(Z, z), d), c);
        land(at(orbit, 3 * (4 * j + 2 + k)));
        i++;
      }
      j++;
    }
  }
  return [r2 > BAILOUT ? smoothIter(i - 1, r2) : -1, turns];
}

// Near the set the slightest shift changes a point's escape time, so the yardstick is the exact method itself
// with the point moved by a tenth of a pixel: the jumps have to agree with it about as often as that does.
// The second time the orbit is one left over from a view nearby, as it mostly is in ASCII.
test('jumping along the orbit is a tenth of a pixel out at most, in far fewer turns', () => {
  for (const dive of DIVES) {
    const { name, formula } = dive;
    if (formula) continue; // only the Mandelbrot has jumps
    const [re, im] = [fix(dive.re), fix(dive.im)];
    for (const [width, aside, slack] of [1e-3, 1e-5, 1e-8, 4e-12].flatMap((w) => [[w, 0, 1], [w, 0.05 * w, 1.1]])) {
      const maxIter = iterationsFor(width);
      const exact = referenceOrbit(re, im, maxIter);
      const orbit = referenceOrbit(re + fix(aside), im, maxIter + 50);
      const table = jumpTable(orbit, slack * width * Math.SQRT1_2);
      const rand = rng(3);
      let [close, moved, turns, steps] = [0, 0, 0, 0];
      const n = 400;
      for (let k = 0; k < n; k++) {
        const dx = (rand() - 0.5) * width;
        const dy = (rand() - 0.5) * width;
        const [a, t] = jump32(orbit, table, dx - aside, dy, maxIter);
        const b = perturb(exact, dx, dy, maxIter);
        const same = (v) => v < 0 === b < 0 && Math.abs(v - b) <= 0.02 * b + 0.05;
        if (same(a)) close++;
        if (same(perturb(exact, dx + width / 24000, dy, maxIter))) moved++;
        turns += t;
        steps += b < 0 ? maxIter : b;
      }
      assert.ok(close > moved - 0.04 * n, `${name} at ${width}, ${aside} aside: ${close} of ${n} agree, or ${moved} a tenth of a pixel away`);
      if (width < 1e-7) assert.ok(turns < steps / 5, `${name} at ${width}, ${aside} aside: ${turns} turns for ${steps} steps`);
    }
  }
});

test('no jump passes the point where the reference escapes', () => {
  const orbit = referenceOrbit(0.26, 0, 3000);
  const escape = orbit.findIndex((x, k) => k % 3 === 0 && Math.hypot(x, orbit[k + 1]) ** 2 > BAILOUT) / 3;
  assert.equal(orbit.length / 3 - 1, escape + 4, 'the orbit goes on for the four steps the GPU may look ahead');
  const { leaves, limits } = jumpTable(orbit, 1e-9);
  for (let node = 1; node < leaves / 2; node++) {
    const n = leaves / 2 ** Math.floor(Math.log2(node)); // steps in a jump on this level of the tree
    const end = 1 + (node * n - leaves) + n;
    if (end > escape) assert.equal(limits[4 * node], 0, `node ${node} ends at ${end}`);
    for (let up = 1; up < 4; up++) {
      const longer = node % 2 ** up ? 0 : limits[4 * (node >> up)]; // only a jump from the same step counts
      assert.equal(limits[4 * node + up], longer, `node ${node}, ${up} up`);
      assert.ok(longer <= limits[4 * node + up - 1], 'a longer jump is never good for more');
    }
  }
  assert.ok(limits.some((r) => r > 0));
});

test('perturbation matches plain iteration around Seahorse Valley', () => {
  const { close, quick } = agreement(-0.7453, 0.1127, 0.012, 'mandelbrot', 2000);
  assert.equal(quick, 1);
  assert.ok(close > 0.97, `close ${close}`);
});

test('rebasing copes with a reference that escapes early', () => {
  // just right of the cardioid's cusp: the centre escapes, but half the points never do
  const orbit = referenceOrbit(0.26, 0, 3000);
  assert.ok(orbit.length / 3 < 3000, 'the reference escaped');
  const { close, quick } = agreement(0.26, 0, 0.05, 'mandelbrot', 3000);
  assert.equal(quick, 1);
  assert.ok(close > 0.97, `close ${close}`);
  assert.equal(perturb(orbit, -0.3, 0, 3000), -1, 'a point inside the cardioid never escapes');
});

test('the Burning Ship perturbs exactly through its abs() folds', () => {
  const { close, quick } = agreement(-1.7626, -0.012, 0.075, 'ship', 2000);
  assert.ok(quick > 0.98, `quick ${quick}`);
  assert.ok(close > 0.93, `close ${close}`);
  assert.equal(diffabs(3, -1), -1); // |2| - |3|
  assert.equal(diffabs(1, -3), 1); // |-2| - |1|
  assert.equal(diffabs(-1, 3), 1); // |2| - |-1|
  assert.equal(diffabs(-3, 1), -1); // |-2| - |-3|
});

test("the ship's relatives perturb exactly through their folds", () => {
  // The small copy on the antenna, which the whole family shares (on the real axis each one
  // iterates x^2 + c), then a spot on each one's edge 10^6 times closer.
  for (const [formula, re, im, width] of [
    ['celtic', -1.7548776662466927, 0.004, 0.02],
    ['celtic', -1.7540035398391007, 0.0050680832638508363, 1e-6],
    ['buffalo', -1.7548776662466927, 0.004, 0.02],
    ['buffalo', -1.7544734809425624, 0.0023434193928554012, 1e-6],
    ['perp', -1.7548776662466927, 0.004, 0.02],
    ['perp', -0.30944546703770548, 0.12249285973456331, 1e-6],
    ['tricorn', -1.7548776662466927, 0.004, 0.02],
    ['tricorn', -1.7543451823131913, 0.0030872799268049692, 1e-6],
  ]) {
    const { close, quick } = agreement(re, im, width, formula, 2000);
    assert.ok(quick > 0.98, `${formula} at ${width}: quick ${quick}`);
    assert.ok(close > 0.95, `${formula} at ${width}: close ${close}`);
  }
});

test('the GPU version in float32 still holds at a 10^11 zoom', () => {
  // Plain float32 iteration would be a blur of identical pixels here; the perturbed one is not.
  const width = 3.6e-11;
  const [re, im] = [-0.7436438870371587, 0.13182590420531197]; // in Seahorse Valley
  const maxIter = iterationsFor(width);
  const { close } = agreement(re, im, width, 'mandelbrot', maxIter, perturb32);
  assert.ok(close > 0.9, `close ${close}`);
  const orbit = referenceOrbit(re, im, maxIter);
  const values = new Set();
  for (let k = 0; k < 50; k++) values.add(Math.round(perturb32(orbit, ((k % 10) - 5) * width / 10, (Math.floor(k / 10) - 2) * width / 10, maxIter) * 10));
  assert.ok(values.size > 10, 'neighbouring pixels differ');
  // |x^2 - y^2| in float32 leans on the q channel: check it at the antenna's tip, -2, shared by the family
  for (const formula of ['celtic', 'buffalo']) {
    const r = agreement(-1.99999999999, 3e-11, width, formula, maxIter, perturb32);
    assert.ok(r.close > 0.9 && r.quick > 0.98, `${formula}: ${JSON.stringify(r)}`);
  }
});

test('a picture stands in for a nearby view with every point where it belongs', () => {
  const rand = rng(5);
  for (const formula of ['mandelbrot', 'ship']) { // the ship is drawn upside down
    const { flip } = FORMULAS[formula];
    const from = { re: fix(-0.7), im: fix(0.2), width: 1e-6, formula, palette: 'ice' };
    const picture = { view: from, w: 900, h: 450 };
    const [W, H] = [1600, 800];
    const same = placeIn({ view: from, w: W, h: H }, from, W, H);
    assert.ok(Math.abs(same.x) < 1e-6 && Math.abs(same.y) < 1e-6 && Math.abs(same.k - 1) < 1e-9, 'its own view, pixel for pixel');
    for (let n = 0; n < 50; n++) {
      const width = from.width * (0.6 + 0.3 * rand());
      const [right, up] = [(rand() - 0.5) * 0.1 * width, (rand() - 0.5) * 0.05 * width];
      const view = { ...from, width, re: from.re + fix(right), im: from.im + fix(up) };
      const at = placeIn(picture, view, W, H);
      const [px, py] = [rand() * W, rand() * H];
      const re = right + ((px - W / 2) * view.width) / W; // of the point there, from the picture's centre
      const im = up + (flip * (py - H / 2) * view.width) / W;
      assert.ok(Math.abs(at.x + at.k * px - (450 + (re * 900) / from.width)) < 0.01);
      assert.ok(Math.abs(at.y + at.k * py - (225 + (flip * im * 900) / from.width)) < 0.01);
    }
    const stands = (change) => placeIn(picture, { ...from, ...change }, W, H) !== null;
    assert.ok(stands({ re: from.re + fix(0.05e-6) }) && stands({ width: 0.55e-6 }));
    assert.ok(!stands({ re: from.re + fix(0.1e-6) }), 'too far to the side');
    assert.ok(!stands({ width: 1.3e-6 }) && !stands({ width: 0.45e-6 }), 'too far out, or in');
    assert.ok(!stands({ palette: 'ocean' }) && !stands({ formula: 'celtic' }), 'of something else');
  }
});

test('every dive target is a real view', () => {
  for (const dive of DIVES) {
    assert.ok(Math.hypot(num(fix(dive.re)), num(fix(dive.im))) < 2, dive.name);
    assert.ok(dive.width >= narrowest(dive.formula ?? 'mandelbrot') && dive.width < 1, dive.name);
    assert.ok(PALETTE_NAMES.includes(dive.palette), dive.name);
    assert.ok(!dive.formula || dive.formula in FORMULAS, dive.name);
  }
});

// Escape time by the jumps in `far` alone, in doubles: they hold what the shader keeps as a float and an exponent.
function farJumps(orbit, { leaves, far }, dc, maxIter) {
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  let [d, Z, i, m, turns] = [dc, [orbit[3], orbit[4]], 1, 1, 0];
  for (; i < maxIter; turns++) {
    const z = add(Z, d);
    if (Math.hypot(...z) ** 2 > BAILOUT) return [smoothIter(i - 1, Math.hypot(...z) ** 2), turns];
    if (Math.hypot(...z) < Math.hypot(...d)) {
      d = add(mul(z, z), dc);
      Z = [orbit[3], orbit[4]];
      m = 1;
      i++;
      continue;
    }
    let [node, n] = [leaves + m - 1, 1];
    for (; node % 2 === 0 && Math.log2(Math.hypot(...d)) < far[8 * node + 12]; n *= 2) node /= 2;
    const [A, B, C, next] = [0, 1, 2, 3].map((v) => [0, 1].map((k) => far[16 * node + 2 * v + k] * 2 ** far[16 * node + 8 + v]));
    d = add(mul(add(A, mul(C, d)), d), mul(B, dc));
    Z = next;
    m += n;
    i += n;
  }
  return [-1, turns];
}

test('far below what a double can place, the jumps and the exact steps agree with a point followed in BigInts', () => {
  const spiral = DIVES[1];
  // the second is a small copy of the whole set, where points keep coming back to within 1e-16 of 0
  for (const [re, im, width] of [
    [spiral.re, spiral.im, 1e-100],
    [spiral.re, spiral.im, 1e-280],
    ['-0.091269003598125702544440246514458140539894367138164', '0.653752177203535327052093810137519198348660407333211', 2e-32],
  ]) {
    const maxIter = iterationsFor(width);
    const bits = Math.min(1000, Math.ceil(50 - Math.log2(width)));
    const orbit = referenceOrbit(fix(re), fix(im), maxIter, 'mandelbrot', bits);
    const table = jumpTable(orbit, width, true);
    const rand = rng(4);
    let [close, turns, steps] = [0, 0, 0];
    const n = 100;
    for (let k = 0; k < n; k++) {
      const [dx, dy] = [(rand() - 0.5) * width, (rand() - 0.5) * width];
      const b = perturb(orbit, dx, dy, maxIter);
      const [a, t] = farJumps(orbit, table, [dx, dy], maxIter);
      if (a < 0 === b < 0 && Math.abs(a - b) <= 0.02 * b + 0.05) close++;
      turns += t;
      steps += b < 0 ? maxIter : b;
      if (k > 5) continue;
      const own = referenceOrbit(fix(re) + fix(dx), fix(im) + fix(dy), maxIter, 'mandelbrot', bits);
      const out = own.findIndex((x, j) => j % 3 === 0 && x * x + own[j + 1] ** 2 > BAILOUT);
      const c = out < 0 ? -1 : smoothIter(out / 3 - 1, own[out] ** 2 + own[out + 1] ** 2);
      assert.ok(b < 0 === c < 0 && Math.abs(b - c) <= 0.02 * c + 0.05, `${width}: ${b}, or ${c} in BigInts`);
    }
    assert.ok(close >= 0.93 * n, `${width}: ${close} of ${n} agree`);
    assert.ok(turns < steps / 3, `${width}: ${turns} turns for ${steps} steps`);
  }
});

test('the dives that go all the way have the digits for it', () => {
  const endless = DIVES.filter((d) => d.width === narrowest('mandelbrot'));
  assert.equal(endless.length, 4);
  for (const { name, re, im, width } of endless) {
    // a slip in the last digit that counts would throw the orbit off its cycle by the time the view is that small
    const orbit = referenceOrbit(fix(re), fix(im), iterationsFor(width), 'mandelbrot', 1000);
    let [m, grown] = [1, 0];
    for (; grown < -Math.log2(width); m++) grown += Math.log2(2 * Math.hypot(orbit[3 * m], orbit[3 * m + 1]));
    assert.ok(Math.hypot(orbit[3 * m] - orbit[3 * m - 6], orbit[3 * m + 1] - orbit[3 * m - 5]) < 1e-9, name);
  }
});

test('coordinates keep all their digits, and only take numbers', () => {
  assert.equal(num(fix(-0.7453)), -0.7453);
  assert.equal(num(fix('3e-290')), 3e-290);
  assert.equal(num(fix('-0.5') + fix(1e-200) - fix(-0.5)), 1e-200);
  assert.equal(decimal(fix('-0.05'), 3), '-0.049'); // cut off, not rounded
  for (const { re } of DIVES.slice(0, 4)) assert.equal(decimal(fix(re) + (fix(re) < 0n ? -1n : 1n), 300), re);
  for (const junk of ['', '-', '.', 'abc', '1.2.3', '1e', 'Infinity', NaN, undefined]) assert.equal(fix(junk), null, String(junk));
});

test('iteration limits grow with depth and stay bounded', () => {
  let last = 0;
  for (let w = 3.6; w > 1e-13; w /= 10) {
    const n = iterationsFor(w);
    assert.ok(n > last);
    last = n;
  }
  assert.ok(last <= 6000);
  assert.ok(iterationsFor(1e-280) > 18.25 * Math.log2(3.6 / 1e-280), 'the double spiral takes 18.25 a doubling');
});

test('zoom reads like a person would write it', () => {
  assert.equal(formatZoom(3.6), '1.0×');
  assert.equal(formatZoom(0.036), '100×');
  assert.equal(formatZoom(3.6e-12), '1.0 × 10^12');
});
