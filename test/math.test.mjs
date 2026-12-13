import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAILOUT, DIVES, PALETTE_NAMES, diffabs, direct, formatZoom, iterationsFor, paletteColor, perturb, ranks, referenceOrbit, smoothIter } from '../js/math.js';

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
function perturb32(orbit64, dcre, dcim, maxIter, formula) {
  const f = Math.fround;
  const orbit = Float32Array.from(orbit64);
  const ship = formula === 'ship';
  const len = orbit.length / 2;
  let dx = 0;
  let dy = 0;
  let m = 0;
  dcre = f(dcre);
  dcim = f(dcim);
  for (let i = 0; i < maxIter; i++) {
    const X = orbit[2 * m];
    const Y = orbit[2 * m + 1];
    const nx = f(f(f(f(2 * X) + dx) * dx) - f(f(f(2 * Y) + dy) * dy)) + dcre;
    const cross = f(f(f(X * dy) + f(Y * dx)) + f(dx * dy));
    dy = f((ship ? f(2 * diffabs(f(X * Y), cross)) : f(2 * cross)) + dcim);
    dx = f(nx);
    m++;
    const zx = f(orbit[2 * m] + dx);
    const zy = f(orbit[2 * m + 1] + dy);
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
  assert.ok(orbit.length / 2 < 3000, 'the reference escaped');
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
});

test('every dive target is a real view', () => {
  for (const dive of DIVES) {
    assert.ok(Number.isFinite(dive.re) && Number.isFinite(dive.im), dive.name);
    assert.ok(dive.width >= 1e-12 && dive.width < 1, dive.name);
    assert.ok(PALETTE_NAMES.includes(dive.palette), dive.name);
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
});

test('zoom reads like a person would write it', () => {
  assert.equal(formatZoom(3.6), '1.0×');
  assert.equal(formatZoom(0.036), '100×');
  assert.equal(formatZoom(3.6e-12), '1.0 × 10^12');
});
