import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAILOUT, DIVES, FORMULAS, PALETTE_NAMES, diffabs, direct, formatZoom, iterationsFor, paletteColor, perturb, ranks, referenceOrbit, smoothIter } from '../js/math.js';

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
  const { re, im } = DIVES[0];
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

test('every dive target is a real view', () => {
  for (const dive of DIVES) {
    assert.ok(Number.isFinite(dive.re) && Number.isFinite(dive.im), dive.name);
    assert.ok(dive.width >= 1e-12 && dive.width < 1, dive.name);
    assert.ok(PALETTE_NAMES.includes(dive.palette), dive.name);
    assert.ok(!dive.formula || dive.formula in FORMULAS, dive.name);
  }
});

test('palettes stay in range', () => {
  for (const name of PALETTE_NAMES) {
    for (let t = -1; t <= 2; t += 0.05) {
      for (const v of paletteColor(name, t)) assert.ok(v >= 0 && v <= 1, name);
    }
  }
});

test('iteration limits grow with depth and stay bounded', () => {
  let last = 0;
  for (let w = 3.6; w > 1e-13; w /= 10) {
    const n = iterationsFor(w);
    assert.ok(n > last);
    last = n;
  }
  assert.ok(last <= 6000);
});

test('ranks spread escape times evenly and leave the inside alone', () => {
  assert.deepEqual([...ranks([900, -1, 3, 40, 2000])].map((v) => Math.round(v * 1000) / 1000), [0.667, -1, 0, 0.333, 1]);
  assert.deepEqual([...ranks([-1, -1])], [-1, -1]);
  assert.deepEqual([...ranks([7])], [1]);
  assert.deepEqual([...ranks([5, 9, 5])], [0, 1, 0], 'equal times share a rank');
});

test('zoom reads like a person would write it', () => {
  assert.equal(formatZoom(3.6), '1.0×');
  assert.equal(formatZoom(0.036), '100×');
  assert.equal(formatZoom(3.6e-12), '1.0 × 10^12');
});
