import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FractalRenderer } from '../js/fractal.js';
import { Pacer } from '../js/hero.js';
import { fix, iterationsFor, num } from '../js/math.js';

/**
 * Frames on a screen refreshing every `vsync` ms, with a GPU that needs `fixed` ms a frame and `each` ns a pixel.
 * It may fall one refresh behind before a frame comes late. Returns the last half's mean gap and load.
 */
function run(pacer, { vsync, fixed, each, seconds = 20, ascii = false }) {
  const frames = [];
  let behind = 0;
  for (let t = 0; t < seconds * 1000; ) {
    behind = Math.max(0, behind + fixed + (ascii ? 0 : (pacer.load * each) / 1e6) - vsync);
    const missed = Math.floor(behind / vsync);
    behind -= missed * vsync;
    const gap = vsync * (1 + missed);
    pacer.tick(gap, ascii ? 0 : 4.8e6);
    frames.push([gap, pacer.load]);
    t += gap;
  }
  const late = frames.slice(frames.length / 2);
  return [0, 1].map((k) => late.reduce((sum, f) => sum + f[k], 0) / late.length);
}

/** One that has seen the page start, in ASCII mode. */
function started(screen) {
  const pacer = new Pacer();
  run(pacer, { ...screen, seconds: 1, ascii: true });
  return pacer;
}

const AT_60 = { vsync: 16.7, fixed: 4, each: 40 }; // room for 317,000 pixels a frame
const AT_165 = { vsync: 6.06, fixed: 3.5, each: 50 }; // 70,000 pixels make 7 ms

test('the smooth picture gets what the GPU has to spare, and the screen keeps its pace', () => {
  const [gap, load] = run(started(AT_60), AT_60);
  assert.ok(gap < 16.7 * 1.05, `60 Hz: ${gap} ms a frame`);
  assert.ok(load > 220000 && load < 330000, `60 Hz: ${load} pixels a frame`);

  const [quick, some] = run(started(AT_165), AT_165);
  assert.ok(quick < 7.5, `165 Hz: ${quick} ms a frame`);
  assert.ok(some > 45000 && some < 85000, `165 Hz: ${some} pixels a frame`);
});

test('the pacer gets over heavy views, slower screens, slow GPUs and frames held up by something else', () => {
  const pacer = started(AT_165);
  const [steady, whole] = run(pacer, { ...AT_165, each: 1, seconds: 8 }); // a view so light that whole pictures are easy
  assert.ok(steady < 6.1, `no frame is late for the sake of more than enough pictures: ${steady} ms`);
  assert.ok(whole * (1000 / 6.06) > 15 * 4.8e6, `${(whole * 1000) / 6.06 / 4.8e6} whole pictures a second`);
  run(pacer, { ...AT_165, seconds: 1 });
  const [gap] = run(pacer, { ...AT_165, seconds: 2 });
  assert.ok(gap < 8, `a second after the view got 50 times heavier: ${gap} ms a frame`);

  const [, load] = run(pacer, AT_60);
  assert.ok(load > 220000, `after moving to a 60 Hz screen: ${load}`);

  const slow = { vsync: 16.7, fixed: 10, each: 600 };
  const [wait, least] = run(started(slow), slow);
  assert.ok(wait < 50 && least < 80000, `a slow GPU: ${wait} ms, ${least} pixels`);

  const [, held] = run(started(AT_165), { vsync: 6.06, fixed: 9, each: 0 });
  assert.ok(held >= 40000, `nothing to do with the picture: ${held}`);
});

test('ASCII frames share an orbit for a while, but only one that reaches all they show', () => {
  let made = 0;
  const table = (name) => { if (name === 'u_orbit') made++; };
  const renderer = Object.assign(Object.create(FractalRenderer.prototype), { orbit: {}, table });
  const frames = 1000;
  for (let k = 0; k < frames; k++) {
    const reach = 1e-6 * 0.995 ** (k < 600 ? k : 1200 - k); // in, and back out, with the centre drifting all the while
    const [re, im, maxIter] = [fix(-0.7436) + fix(0.3 * reach), fix(0.1318), iterationsFor(2 * reach)];
    renderer.setOrbit({ re, im, formula: 'mandelbrot' }, maxIter, reach, 1.1);
    const { orbit } = renderer;
    assert.ok(Math.hypot(num(re - orbit.re), num(im - orbit.im)) + reach <= orbit.reach && maxIter <= orbit.maxIter, `frame ${k}`);
    // it may start anywhere in the view, so twice the reach and the slack on top: measured, that costs the GPU nothing
    assert.ok(orbit.reach < 2.5 * reach, `frame ${k} has jumps made for a view ${orbit.reach / reach} times as wide`);
  }
  assert.ok(made < frames / 15, `${made} orbits for ${frames} frames`);
});

test('the page asks up front for the scripts that only other scripts import, so they need no round trip of their own', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const imports = (file) => [...read(`js/${file}`).matchAll(/^import .* from '\.\/(.+)';/gm)].map((m) => m[1]);
  const direct = imports('main.js');
  const late = new Set();
  const follow = (file) => imports(file).forEach((f) => { if (!direct.includes(f)) late.add(f); follow(f); });
  direct.forEach(follow);
  const asked = [...read('index.html').matchAll(/rel="modulepreload" href="js\/(.+?)"/g)].map((m) => m[1]);
  assert.ok(late.size > 0);
  assert.deepEqual(asked.sort(), [...late].sort());
});
