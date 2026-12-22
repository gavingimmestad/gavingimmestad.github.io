// Every function the language has. A NULL argument makes the answer NULL, except where `nulls` is set.

import { SqlError } from './parse.js';
import { compare } from './tree.js';

/** How a value reads as text. REAL numbers get 15 digits, and whole ones keep their .0, as in SQLite. */
export function textOf(v, type) {
  if (v === null || type !== 'real') return v === null ? null : String(v);
  if (!Number.isFinite(v)) return v > 0 ? 'Inf' : '-Inf';
  const [digits, e] = v.toExponential(14).split('e');
  const point = (s) => (s.includes('.') ? s : `${s}.0`);
  if (e < -4 || e >= 15) return `${point(String(Number(digits)))}e${e[0]}${e.slice(1).padStart(2, '0')}`;
  return point(String(Number(v.toPrecision(15))));
}

// ---- dates are text like 2026-03-31, so they sort and compare as they are
const DAY = 86400000;
function readDay(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?$/.exec(s);
  if (!m || m[2] < 1 || m[2] > 12 || m[3] < 1 || m[3] > 31) return null;
  return new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)));
}
function shift(when, change) {
  const m = /^([+-]?\d+) (day|month|year)s?$/i.exec(change);
  const unit = m?.[2].toLowerCase();
  if (unit === 'day') when.setUTCDate(when.getUTCDate() + Number(m[1]));
  else if (unit === 'month') when.setUTCMonth(when.getUTCMonth() + Number(m[1]));
  else if (unit === 'year') when.setUTCFullYear(when.getUTCFullYear() + Number(m[1]));
  else if (/^start of (month|year)$/i.test(change)) when.setTime(Date.UTC(when.getUTCFullYear(), /month$/i.test(change) ? when.getUTCMonth() : 0, 1));
  else throw new SqlError(`“${change}” isn't a change to a date. Try '+7 days', '-1 month' or 'start of year'.`);
}
const two = (n) => String(n).padStart(2, '0');
const date = (s, ...changes) => {
  const when = readDay(s);
  if (!when) return null;
  for (const c of changes) shift(when, c);
  return when.toISOString().slice(0, 10);
};
function strftime(format, s) {
  const when = readDay(s);
  if (!when) return null;
  const year = Date.UTC(when.getUTCFullYear(), 0, 1);
  const part = { Y: () => when.getUTCFullYear(), m: () => two(when.getUTCMonth() + 1), d: () => two(when.getUTCDate()), w: () => when.getUTCDay(), j: () => String(Math.floor((when - year) / DAY) + 1).padStart(3, '0'), '%': () => '%' };
  return format.replace(/%(.)/g, (all, c) => (part[c] ?? (() => { throw new SqlError(`strftime doesn't know ${all} here. It has %Y, %m, %d, %w and %j.`); }))());
}

function substr(s, start, count = Infinity) {
  const chars = [...s];
  let from = start > 0 ? start - 1 : start < 0 ? chars.length + start : 0;
  let many = start === 0 && count > 0 ? count - 1 : count;
  if (many < 0) { from += many; many = -many; }
  if (from < 0) { many += from; from = 0; }
  return many <= 0 ? '' : chars.slice(from, from + many).join('');
}
function round(x, places = 0) {
  if (places <= 0) return Math.trunc(x + (x < 0 ? -0.5 : 0.5)) + 0;
  return Math.abs(x) > 1e15 ? x : Number(x.toFixed(Math.min(30, places))) + 0;
}
const real = (fn) => (...xs) => { const v = fn(...xs); return Number.isNaN(v) ? null : v; };
const same = ([type]) => type;
const widest = (types) => (types.includes('text') ? 'text' : types.includes('real') ? 'real' : types.find(Boolean) ?? null);

// takes: one letter an argument, n for a number, t for text, a for anything. After / they're optional, and * repeats the last.
const f = (group, takes, type, run, say, example, extra) => ({ group, takes, type, run, say, example, ...extra });
export const FUNCTIONS = {
  abs: f('Numbers', 'n', same, (x) => Math.abs(x), 'The size of a number, without its sign.', 'SELECT abs(-5)'),
  round: f('Numbers', 'n/n', 'real', round, 'Rounds to so many decimal places.', 'SELECT round(2.71828, 2)'),
  floor: f('Numbers', 'n', same, (x) => Math.floor(x), 'The whole number at or below it.', 'SELECT floor(9.7)'),
  ceil: f('Numbers', 'n', same, (x) => Math.ceil(x) + 0, 'The whole number at or above it.', 'SELECT ceil(9.2)'),
  sqrt: f('Numbers', 'n', 'real', real(Math.sqrt), 'The square root.', 'SELECT sqrt(2)'),
  power: f('Numbers', 'nn', 'real', real(Math.pow), 'The first number to the power of the second.', 'SELECT power(1.05, 10)'),
  exp: f('Numbers', 'n', 'real', real(Math.exp), 'e to this power.', 'SELECT exp(1)'),
  ln: f('Numbers', 'n', 'real', (x) => (x > 0 ? Math.log(x) : null), 'The natural logarithm.', 'SELECT ln(10)'),
  length: f('Text', 't', 'int', (s) => [...s].length, 'How many characters.', "SELECT length('ledger')"),
  upper: f('Text', 't', 'text', (s) => s.toUpperCase(), 'In capitals.', "SELECT upper('ledger')"),
  lower: f('Text', 't', 'text', (s) => s.toLowerCase(), 'In small letters.', "SELECT lower('LEDGER')"),
  trim: f('Text', 't', 'text', (s) => s.replace(/^ +| +$/g, ''), 'Without spaces at either end.', "SELECT trim('  ledger ')"),
  substr: f('Text', 'tn/n', 'text', substr, 'Part of some text: where to start, counting from 1, and how many characters.', "SELECT substr('2026-03-31', 1, 7)"),
  replace: f('Text', 'ttt', 'text', (s, from, to) => (from ? s.replaceAll(from, () => to) : s), 'Swaps every copy of one thing for another.', "SELECT replace('a-b-c', '-', '+')"),
  instr: f('Text', 'tt', 'int', (s, part) => { const at = s.indexOf(part); return at < 0 ? 0 : [...s.slice(0, at)].length + 1; }, 'Where one text first appears in another, or 0.', "SELECT instr('ledger', 'dg')"),
  coalesce: f('Missing values', 'aa*', widest, (...xs) => xs.find((x) => x !== null) ?? null, "The first value that isn't NULL.", "SELECT coalesce(NULL, NULL, 'this one')", { nulls: true }),
  ifnull: f('Missing values', 'aa', widest, (a, b) => a ?? b, "The first value, or the second if it's NULL.", 'SELECT ifnull(NULL, 0)', { nulls: true }),
  nullif: f('Missing values', 'aa', same, (a, b) => (a === b ? null : a), 'NULL if the two are equal, otherwise the first.', 'SELECT nullif(0, 0)', { nulls: true }),
  iif: f('Missing values', 'naa', ([, a, b]) => widest([a, b]), (test, a, b) => (test ? a : b), 'One value if the condition holds, another if not.', "SELECT iif(3 > 2, 'yes', 'no')", { nulls: true }),
  date: f('Dates', 't/t*', 'text', date, 'A date, moved if you like: days, months, years, or back to the start of one.', "SELECT date('2026-01-31', 'start of month', '+1 month')"),
  julianday: f('Dates', 't', 'real', (s) => { const when = readDay(s); return when && 2440587.5 + when / DAY; }, 'Days on one long count, so two dates can be subtracted.', "SELECT julianday('2026-12-25') - julianday('2026-12-17')"),
  strftime: f('Dates', 'tt', 'text', strftime, 'Parts of a date: %Y year, %m month, %d day, %w weekday, %j day of the year.', "SELECT strftime('%Y week day %w', '2026-12-17')"),
};
FUNCTIONS.ceiling = FUNCTIONS.ceil;
FUNCTIONS.pow = FUNCTIONS.power;
// MIN and MAX of several values in one row. With a single argument they're aggregates.
export const LEAST = {
  min: f('Numbers', 'aa*', widest, (...xs) => xs.reduce((a, b) => (compare(b, a) < 0 ? b : a))),
  max: f('Numbers', 'aa*', widest, (...xs) => xs.reduce((a, b) => (compare(b, a) > 0 ? b : a))),
};

// Adding up money the plain way loses a little to rounding each time. This keeps what was lost (Neumaier, 1974).
const precise = {
  start: () => ({ sum: 0, lost: 0, n: 0 }),
  add(s, v) {
    const t = s.sum + v;
    s.lost += Math.abs(s.sum) >= Math.abs(v) ? (s.sum - t) + v : (v - t) + s.sum;
    s.sum = t;
    s.n++;
    return s;
  },
};
const best = (wins) => () => ({ start: () => null, add: (s, v) => (s === null || wins(compare(v, s)) ? v : s), end: (s) => s });
const a = (takes, type, make, say, example) => ({ group: 'Groups', takes, type, make, say, example });
export const AGGREGATES = {
  count: a('a', 'int', () => ({ start: () => 0, add: (n) => n + 1, end: (n) => n }), "How many rows, or how many aren't NULL.", 'SELECT count(*) FROM customers'),
  sum: a('n', same, (type) => (type === 'real' ? { ...precise, end: (s) => (s.n ? s.sum + s.lost : null) } : { start: () => null, add: (s, v) => (s === null ? v : s + v), end: (s) => s }), 'Adds them up.', 'SELECT sum(amount) FROM cash'),
  avg: a('n', 'real', () => ({ ...precise, end: (s) => (s.n ? (s.sum + s.lost) / s.n : null) }), 'The average.', 'SELECT avg(income) FROM customers'),
  min: a('a', same, best((c) => c < 0), 'The smallest, or the earliest.', 'SELECT min(day) FROM cash'),
  max: a('a', same, best((c) => c > 0), 'The largest, or the latest.', 'SELECT max(amount) FROM cash'),
  group_concat: a('t/t', 'text', () => ({ start: () => null, add: (s, v, by = ',') => (s === null ? v : s + by + v), end: (s) => s }), 'Joins text together.', "SELECT group_concat(city, ', ') FROM branches"),
};

const w = (takes, type, run, say, example) => ({ group: 'Windows', takes, type, run, say, example });
/** run(i, n, peers, value, args): the answer for row i of a partition of n rows, already in order. */
export const WINDOWS = {
  row_number: w('', 'int', (i) => i + 1, 'Numbers the rows 1, 2, 3.', 'SELECT name, row_number() OVER (ORDER BY income DESC) FROM customers LIMIT 5'),
  rank: w('', 'int', (i, n, peers) => peers.from(i) + 1, 'The place in the order. Ties share one, and the next is skipped.', 'SELECT name, rank() OVER (ORDER BY joined) FROM customers LIMIT 5'),
  dense_rank: w('', 'int', (i, n, peers) => peers.number(i), 'The same, with no places skipped.', 'SELECT name, dense_rank() OVER (ORDER BY joined) FROM customers LIMIT 5'),
  ntile: w('n', 'int', (i, n, peers, value, [tiles]) => {
    const size = Math.floor(n / tiles);
    const big = n % tiles; // the first few groups are one bigger
    return i < big * (size + 1) ? Math.floor(i / (size + 1)) + 1 : big + Math.floor((i - big * (size + 1)) / size) + 1;
  }, 'Splits the rows into equal groups.', 'SELECT name, ntile(4) OVER (ORDER BY income) FROM customers LIMIT 5'),
  lag: w('a/na', same, (i, n, peers, value, [, by = 1, other = null]) => (i - by >= 0 && i - by < n ? value(i - by) : other), 'The value from the row before.', 'SELECT day, amount, lag(amount) OVER (ORDER BY day, id) FROM cash LIMIT 5'),
  lead: w('a/na', same, (i, n, peers, value, [, by = 1, other = null]) => (i + by >= 0 && i + by < n ? value(i + by) : other), 'The value from the row after.', 'SELECT day, amount, lead(amount) OVER (ORDER BY day, id) FROM cash LIMIT 5'),
  first_value: w('a', same, null, 'The first value in the frame.', 'SELECT day, first_value(amount) OVER (ORDER BY day, id) FROM cash LIMIT 5'),
  last_value: w('a', same, null, 'The last value in the frame.', 'SELECT day, last_value(amount) OVER (ORDER BY day, id) FROM cash LIMIT 5'),
};

/** Checks a call against what a function takes, and gives back the smallest and largest number of arguments. */
export function arity(takes) {
  const [must, may = ''] = takes.replace('*', '').split('/');
  return [must.length, takes.endsWith('*') ? Infinity : must.length + may.length, must + may];
}
