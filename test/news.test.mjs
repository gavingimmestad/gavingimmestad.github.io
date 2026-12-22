import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { away, KINDS, next } from '../js/news.js';

process.env.TZ = 'America/New_York';
const at = (text) => Date.parse(text);

test('the calendar gives each release its next date, and keeps one that came out today', () => {
  const dates = {
    jobs: ['2027-01-08T13:30Z', '2027-02-05T13:30Z'],
    cpi: ['2027-01-13T13:30Z'],
    fed: ['2026-12-09T19:00Z'], // no more dates, so it drops off
  };
  const list = (now) => next(dates, at(now)).map(({ kind, time }) => `${kind} ${new Date(time).toISOString().slice(0, 10)}`);
  assert.deepEqual(list('2027-01-08T15:00-05:00'), ['jobs 2027-01-08', 'cpi 2027-01-13']);
  assert.deepEqual(list('2027-01-09T00:01-05:00'), ['cpi 2027-01-13', 'jobs 2027-02-05']);
  assert.deepEqual(list('2028-01-01T12:00-05:00'), []);
});

test('it counts days the way people do, by date and not by hours', () => {
  const jobs = at('2027-01-08T08:30-05:00');
  assert.equal(away(jobs, at('2027-01-07T23:00-05:00')), 'tomorrow');
  assert.equal(away(jobs, at('2027-01-08T08:29-05:00')), 'today');
  assert.equal(away(jobs, at('2027-01-08T08:30-05:00')), 'out today');
  assert.equal(away(at('2027-03-17T14:00-04:00'), at('2027-03-12T09:00-05:00')), 'in 5 days'); // the clocks change in between
});

test('news.json holds together', () => {
  const { checked, dates } = JSON.parse(readFileSync(new URL('../news.json', import.meta.url)));
  assert.match(checked, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(Object.keys(dates).sort(), Object.keys(KINDS).sort());
  for (const [kind, times] of Object.entries(dates)) {
    assert.ok(times.length && times.every((t, i) => !i || t > times[i - 1]), `${kind} in order`);
    for (const t of times) {
      const [day, clock] = new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }).split(/[ ,\u202f]+/);
      assert.ok(!['Sat', 'Sun'].includes(day), `${kind} ${t} is on a ${day}`);
      assert.equal(clock, kind === 'fed' ? '2:00' : '8:30', `${kind} ${t}`);
    }
    assert.match(KINDS[kind].url, /^https:\/\/[\w.]+\.gov\//);
  }
});
