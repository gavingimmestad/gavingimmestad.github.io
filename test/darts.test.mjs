// darts gets the random numbers monte-carlo-sim used, and has to give its answers: test/darts.json, from tools/lab_check.py.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { coverage, estimate, METHODS, typicalError } from '../darts/engine.js';
import { random } from '../js/random.js';

const theirs = JSON.parse(readFileSync(new URL('darts.json', import.meta.url), 'utf8'));

test('the same random numbers give the same answer, all seven ways', () => {
  assert.deepEqual([...new Set(theirs.map((row) => row.method))], METHODS.map((m) => m.id));
  for (const row of theirs) {
    const left = [...row.random];
    const mine = estimate(row.method, row.n, () => left.shift());
    assert.equal(left.length, 0, `${row.method} used them all`);
    assert.ok(Math.abs(mine.mean - row.mean) < 1e-12 && Math.abs(mine.error - row.error) < 1e-12, `${row.method} at ${row.n}: ${JSON.stringify(mine)}, not ${row.mean}, ${row.error}`);
  }
});

test('errors shrink at the rates the study found', () => {
  const slope = (id) => {
    const [few, many] = [256, 16384].map((n) => typicalError(id, n, 60, random(5)));
    return Math.log(many / few) / Math.log(64);
  };
  for (const id of ['hit-or-miss', 'mean-value', 'antithetic', 'control-variate', 'importance']) assert.ok(Math.abs(slope(id) + 0.5) < 0.1, `${id}: ${slope(id)}`);
  assert.ok(Math.abs(slope('quasi-random') + 1) < 0.2, `quasi-random: ${slope('quasi-random')}`);
  assert.ok(Math.abs(slope('stratified') + 1.5) < 0.15, `stratified: ${slope('stratified')}`);
});

test('a 95% interval holds pi about 95% of the time', () => {
  for (const id of ['hit-or-miss', 'mean-value', 'importance']) assert.ok(Math.abs(coverage(id, 1000, 1000, random(3)) - 0.95) < 0.025, id);
});
