// Turns spreadsheet formulas into functions. A formula is split into tokens, parsed with Excel's
// operator precedence, and compiled to closures, so recalculating a cell never parses it again.

export const ROWS = 400;
export const COLS = 14;

/** An error value, like #DIV/0!. Formulas throw it, and the cell that catches it shows it. */
export class CellError extends Error {
  constructor(code, message = '') {
    super(message);
    this.code = code;
  }
}
const fail = (code, message) => { throw new CellError(code, message); };

export const colName = (c) => String.fromCharCode(65 + c);
export const cellName = (r, c) => colName(c) + (r + 1);

const TOKEN = /(\s*)(?:(\$?[A-Za-z]{1,3}\$?[1-9]\d*(?![\w.(]))|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|("(?:[^"]|"")*")|([A-Za-z_][\w.]*)|(#(?:DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A))|(<=|>=|<>|[-+*/^&=<>%(),:]))/y;
const KINDS = ['ref', 'num', 'str', 'name', 'err', 'op'];

export function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (let at = 0; at < source.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(source);
    if (!m) {
      if (!source.slice(at).trim()) break;
      fail('#ERROR!', `I can't read "${source.slice(at).trim()}"`);
    }
    const k = m.slice(2).findIndex((x) => x !== undefined);
    tokens.push({ space: m[1], kind: KINDS[k], text: m[k + 2] });
  }
  return tokens;
}

function readRef(text) {
  const [, fixedCol, letters, fixedRow, digits] = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(text);
  let col = 0;
  for (const ch of letters.toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64;
  return { r: digits - 1, c: col - 1, fixedRow, fixedCol };
}
const onSheet = ({ r, c }) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

/** A formula copied `dr` rows down and `dc` columns across: references move unless pinned with $. */
export function shift(source, dr, dc) {
  if (!source.startsWith('=')) return source;
  let tokens;
  try { tokens = tokenize(source.slice(1)); } catch { return source; }
  return `=${tokens.map(({ space, kind, text }) => {
    if (kind !== 'ref') return space + text;
    const ref = readRef(text);
    if (!ref.fixedRow) ref.r += dr;
    if (!ref.fixedCol) ref.c += dc;
    return space + (onSheet(ref) ? ref.fixedCol + colName(ref.c) + ref.fixedRow + (ref.r + 1) : '#REF!');
  }).join('')}`;
}

// ---- values ---------------------------------------------------------------------------------
/** A block of cells, read through the sheet so it always sees the latest values. */
export class Range {
  constructor(sheet, { r0, c0, r1, c1 }) { Object.assign(this, { sheet, r0, c0, rows: r1 - r0 + 1, cols: c1 - c0 + 1 }); }
  raw(r, c) { return this.sheet.value(this.r0 + r, this.c0 + c); }
  at(r, c) {
    const v = this.raw(r, c);
    if (v instanceof CellError) throw v;
    return v;
  }
  /** Every value, row by row, with errors left in. */
  raws() {
    const out = [];
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) out.push(this.raw(r, c));
    return out;
  }
  /** Every value, row by row. Stops at an error. */
  all() {
    const out = [];
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) out.push(this.at(r, c));
    return out;
  }
}

export const scalar = (v) => (v instanceof Range ? (v.rows * v.cols === 1 ? v.at(0, 0) : fail('#VALUE!', 'a range where one value belongs')) : v);

function num(value) {
  const v = scalar(value);
  if (typeof v === 'number') return v;
  if (v === null) return 0;
  if (typeof v === 'boolean') return +v;
  const n = v.trim() === '' ? NaN : Number(v);
  return Number.isNaN(n) ? fail('#VALUE!', `"${v}" is not a number`) : n;
}
const finite = (x) => (Number.isFinite(x) ? x : fail('#NUM!'));

/** A number inside text: 15 digits, written out in full if that takes 20 characters or fewer, as in Excel. */
function digits(v) {
  const [, sign, first, rest = '', power] = /^(-?)(\d)\.?(\d*)e(.+)$/.exec(Number(v.toPrecision(15)).toExponential());
  const [all, e] = [first + rest, Number(power)];
  const full = e < 0 ? `0.${'0'.repeat(-e - 1)}${all}`
    : all.length > e + 1 ? `${all.slice(0, e + 1)}.${all.slice(e + 1)}` : all.padEnd(e + 1, '0');
  if (full.length <= 20) return sign + full;
  return `${sign}${first}${rest && `.${rest}`}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
}

export function text(value) {
  const v = scalar(value);
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return typeof v === 'number' ? digits(v) : v;
}

export function truth(value) {
  const v = scalar(value);
  if (typeof v !== 'string') return Boolean(v);
  return /^true$/i.test(v) || (!/^false$/i.test(v) && fail('#VALUE!', `"${v}" is not TRUE or FALSE`));
}

/**
 * Excel's order: numbers, then text, then FALSE and TRUE. Text ignores case, and a blank fits in anywhere.
 * Numbers that agree to 15 digits are equal, so 0.1+0.2=0.3 is TRUE. Only the lookups compare exactly.
 */
function compare(x, y, exact = false) {
  let [a, b] = [scalar(x), scalar(y)];
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (typeof a !== typeof b) {
    const rank = { number: 0, string: 1, boolean: 2 };
    return rank[typeof a] - rank[typeof b];
  }
  if (typeof a === 'string') [a, b] = [a.toLowerCase(), b.toLowerCase()];
  else if (typeof a === 'number' && !exact && a !== b) [a, b] = [Number(a.toPrecision(15)), Number(b.toPrecision(15))];
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Every number in the arguments. Inside a range, text and blanks are skipped, as in Excel. */
function numbers(args) {
  const out = [];
  for (const a of args) {
    if (!(a instanceof Range)) { out.push(num(a)); continue; }
    for (let r = 0; r < a.rows; r++) {
      for (let c = 0; c < a.cols; c++) {
        const v = a.at(r, c);
        if (typeof v === 'number') out.push(v);
      }
    }
  }
  return out;
}

// ---- functions ------------------------------------------------------------------------------
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
/** A total that should have cancelled out but for the last bit, as in 0.1+0.2-0.3, is 0. */
const tidy = (total, size) => (Math.abs(total) < 1e-15 * Math.abs(size) ? 0 : total);
const mean = (xs) => (xs.length ? sum(xs) / xs.length : fail('#DIV/0!'));
function variance(xs) {
  if (xs.length < 2) fail('#DIV/0!');
  const m = mean(xs);
  return sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1);
}
function median(xs) {
  if (!xs.length) fail('#NUM!');
  const s = xs.sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
}

/** Rounds by moving the decimal point in the number's text, so 1.005 to two places is 1.01. */
function roundWith(how, value, places = 0) {
  const x = num(value);
  const d = Math.trunc(num(places));
  const move = (n, by) => { const [m, e = 0] = String(n).split('e'); return Number(`${m}e${Number(e) + by}`); };
  return Math.sign(x) * move(how(move(Math.abs(x), d)), -d);
}

/** Pairs of numbers from two ranges of the same shape. */
function pairs(a, b) {
  if (!(a instanceof Range && b instanceof Range) || a.rows * a.cols !== b.rows * b.cols) fail('#N/A');
  const ys = b.all();
  return a.all().map((x, i) => [x, ys[i]]).filter(([x, y]) => typeof x === 'number' && typeof y === 'number');
}
function correl(a, b) {
  const ps = pairs(a, b);
  const [mx, my] = [mean(ps.map((p) => p[0])), mean(ps.map((p) => p[1]))];
  const part = (f) => sum(ps.map(([x, y]) => f(x - mx, y - my)));
  const below = Math.sqrt(part((x) => x * x) * part((_, y) => y * y));
  return below ? part((x, y) => x * y) / below : fail('#DIV/0!');
}

/** The normal distribution to about 15 digits: Hart's approximation, as given by West (2005). */
export function normalCdf(x) {
  const a = Math.abs(x);
  if (a > 37) return x > 0 ? 1 : 0;
  const e = Math.exp((-a * a) / 2);
  const poly = (ks) => ks.reduce((acc, k) => acc * a + k, 0);
  const tail = a < 7.07106781186547
    ? (e * poly([0.0352624965998911, 0.700383064443688, 6.37396220353165, 33.912866078383, 112.079291497871, 221.213596169931, 220.206867912376]))
      / poly([0.0883883476483184, 1.75566716318264, 16.064177579207, 86.7807322029461, 296.564248779674, 637.333633378831, 793.826512519948, 440.413735824752])
    : e / (a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))))) / 2.506628274631;
  return x > 0 ? 1 - tail : tail;
}
const normalPdf = (x) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);

/** The rate that makes f zero: Newton's method, then halving wherever the sign changes if that fails. */
function solveRate(f, guess) {
  let x = guess;
  for (let i = 0; i < 50 && x > -1; i++) {
    const h = 1e-6 * Math.max(1, Math.abs(x));
    const step = f(x) / ((f(x + h) - f(x - h)) / (2 * h));
    if (!Number.isFinite(step)) break;
    x -= step;
    if (Math.abs(step) < 1e-13 * Math.max(1, Math.abs(x))) return x;
  }
  let lo = -0.9999;
  for (let hi = -0.99; hi < 1e4; lo = hi, hi += 0.01 * Math.max(1, Math.abs(hi) * 5)) {
    if (f(lo) * f(hi) > 0) continue;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }
  return fail('#NUM!', 'no rate works');
}
const presentValue = (rate, flows) => flows.reduce((total, v, i) => total + v / (1 + rate) ** i, 0);

// Excel's loan functions all solve one equation: pv(1+r)^n + pmt(1 + r·due)((1+r)^n − 1)/r + fv = 0.
const annuity = (r, n, due) => (r === 0 ? n : ((1 + r * due) * Math.expm1(n * Math.log1p(r))) / r);
const pmt = (r, n, pv, fv = 0, due = 0) => (n === 0 ? fail('#NUM!') : -(pv * (1 + r) ** n + fv) / annuity(r, n, due));
const fv = (r, n, p, pv = 0, due = 0) => -(pv * (1 + r) ** n + p * annuity(r, n, due));
const pv = (r, n, p, f = 0, due = 0) => -(f + p * annuity(r, n, due)) / (1 + r) ** n;
function ipmt(r, k, n, loan, f = 0, due = 0) {
  if (k < 1 || k >= n + 1) fail('#NUM!');
  if (due && k === 1) return 0;
  const interest = fv(r, k - 1, pmt(r, n, loan, f, due), loan, due) * r;
  return due ? interest / (1 + r) : interest;
}
function nper(r, p, loan, f = 0, due = 0) {
  if (r === 0) return p === 0 ? fail('#NUM!') : -(loan + f) / p;
  const k = (p * (1 + r * due)) / r;
  return finite(Math.log((k - f) / (k + loan)) / Math.log(1 + r));
}

/** A COUNTIF test such as ">0", "<>done" or 5. */
function criterion(value) {
  const want = scalar(value) ?? 0;
  if (typeof want !== 'string') return (v) => typeof v === typeof want && compare(v, want) === 0;
  const [, op = '=', rest] = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(want);
  const n = rest.trim() === '' ? NaN : Number(rest);
  const test = { '=': (d) => d === 0, '<>': (d) => d !== 0, '<': (d) => d < 0, '>': (d) => d > 0, '<=': (d) => d <= 0, '>=': (d) => d >= 0 }[op];
  if (!Number.isNaN(n)) return (v) => (typeof v === 'number' ? test(compare(v, n)) : op === '<>');
  return (v) => (typeof v === 'string' || (v === null && rest === '') ? test(compare(v ?? '', rest)) : op === '<>');
}
function sumif(range, want, target = range) {
  if (!(range instanceof Range && target instanceof Range)) fail('#VALUE!');
  const test = criterion(want);
  let total = 0;
  for (let r = 0; r < range.rows; r++) {
    for (let c = 0; c < range.cols; c++) {
      if (!test(range.raw(r, c))) continue;
      const v = target.at(r, c);
      if (typeof v === 'number') total += v;
    }
  }
  return total;
}

function index(range, row, col) {
  if (!(range instanceof Range)) fail('#VALUE!');
  let [r, c] = [Math.trunc(num(row)), col === undefined ? 1 : Math.trunc(num(col))];
  if (col === undefined && range.rows === 1) [r, c] = [1, r];
  return r < 1 || c < 1 || r > range.rows || c > range.cols ? fail('#REF!') : range.at(r - 1, c - 1);
}
/** Position of a value: 0 for an exact match, 1 for the last one not above it, -1 for the last not below. */
function match(want, list, kind = 1) {
  if (!(list instanceof Range) || (list.rows > 1 && list.cols > 1)) fail('#N/A');
  const values = list.raws();
  const k = num(kind);
  if (k === 0) {
    const i = values.findIndex((v) => v !== null && !(v instanceof CellError) && compare(v, want, true) === 0);
    return i < 0 ? fail('#N/A') : i + 1;
  }
  let found = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] === null || typeof values[i] !== typeof scalar(want)) continue;
    if (compare(values[i], want, true) * Math.sign(k) > 0) break;
    found = i + 1;
  }
  return found || fail('#N/A');
}
function vlookup(want, table, col, near = true) {
  if (!(table instanceof Range)) fail('#VALUE!');
  const c = Math.trunc(num(col));
  if (c < 1) fail('#VALUE!');
  const first = new Range(table.sheet, { r0: table.r0, c0: table.c0, r1: table.r0 + table.rows - 1, c1: table.c0 });
  const row = match(want, first, truth(near) ? 1 : 0) - 1;
  return c > table.cols ? fail('#REF!') : table.at(row, c - 1);
}

const plain = (fn) => (env, ...args) => fn(...args.map((a) => a(env)));
const maths = (fn) => plain((...args) => finite(fn(...args.map(num))));
const list = (fn) => plain((...args) => finite(fn(numbers(args))));
/** The value, or the error it ends in. */
export function attempt(f) {
  try { return f(); } catch (e) {
    if (e instanceof CellError) return e;
    throw e;
  }
}
/** Counts the cells, and the plain arguments, that pass a test. An error is just another value here. */
const tally = (inCells, alone) => (env, ...args) => args.reduce((n, a) => {
  const v = attempt(() => a(env));
  return n + (v instanceof Range ? v.raws().filter(inCells).length : Number(alone(v)));
}, 0);
const some = (n, v) => (n < 0 ? fail('#VALUE!') : v);

/** name: [fewest arguments, most, function]. */
export const FUNCTIONS = {
  SUM: [1, 99, list((xs) => tidy(sum(xs), Math.max(0, ...xs.map(Math.abs))))],
  PRODUCT: [1, 99, list((xs) => (xs.length ? xs.reduce((a, b) => a * b, 1) : 0))],
  AVERAGE: [1, 99, list(mean)],
  MEDIAN: [1, 99, list(median)],
  MIN: [1, 99, list((xs) => (xs.length ? Math.min(...xs) : 0))],
  MAX: [1, 99, list((xs) => (xs.length ? Math.max(...xs) : 0))],
  VAR: [1, 99, list(variance)],
  STDEV: [1, 99, list((xs) => Math.sqrt(variance(xs)))],
  CORREL: [2, 2, plain(correl)],
  COUNT: [1, 99, tally((v) => typeof v === 'number', (v) => !(v instanceof CellError || attempt(() => num(v)) instanceof CellError))],
  COUNTA: [1, 99, tally((v) => v !== null, () => true)],
  COUNTIF: [2, 2, plain((range, want) => (range instanceof Range ? range.raws().filter(criterion(want)).length : fail('#VALUE!')))],
  SUMIF: [2, 3, plain(sumif)],
  SUMPRODUCT: [1, 9, plain((...ranges) => {
    if (ranges.some((x) => !(x instanceof Range) || x.rows !== ranges[0].rows || x.cols !== ranges[0].cols)) fail('#VALUE!');
    const lists = ranges.map((x) => x.all());
    return finite(sum(lists[0].map((_, i) => lists.reduce((p, l) => p * (typeof l[i] === 'number' ? l[i] : 0), 1))));
  })],
  ABS: [1, 1, maths(Math.abs)],
  SQRT: [1, 1, maths(Math.sqrt)],
  EXP: [1, 1, maths(Math.exp)],
  LN: [1, 1, maths((x) => (x > 0 ? Math.log(x) : fail('#NUM!')))],
  LOG: [1, 2, maths((x, base = 10) => (x <= 0 || base <= 0 ? fail('#NUM!') : base === 10 ? Math.log10(x) : base === 1 ? fail('#DIV/0!') : Math.log(x) / Math.log(base)))],
  LOG10: [1, 1, maths((x) => (x > 0 ? Math.log10(x) : fail('#NUM!')))],
  POWER: [2, 2, maths(power)],
  MOD: [2, 2, maths((n, d) => (d === 0 ? fail('#DIV/0!') : n - d * Math.floor(n / d)))],
  INT: [1, 1, maths(Math.floor)],
  ROUND: [2, 2, plain((x, d) => finite(roundWith(Math.round, x, d)))],
  ROUNDUP: [2, 2, plain((x, d) => finite(roundWith(Math.ceil, x, d)))],
  ROUNDDOWN: [2, 2, plain((x, d) => finite(roundWith(Math.floor, x, d)))],
  PI: [0, 0, () => Math.PI],
  'NORM.S.DIST': [2, 2, plain((z, cumulative) => (truth(cumulative) ? normalCdf(num(z)) : normalPdf(num(z))))],
  NORMSDIST: [1, 1, maths(normalCdf)],
  IF: [2, 3, (env, test, yes, no) => (truth(test(env)) ? scalar(yes(env)) ?? 0 : no ? scalar(no(env)) ?? 0 : false)],
  IFERROR: [2, 2, (env, value, other) => {
    try { return scalar(value(env)) ?? 0; } catch (e) {
      if (!(e instanceof CellError)) throw e;
      return scalar(other(env)) ?? 0;
    }
  }],
  AND: [1, 99, plain((...args) => truths(args).every(Boolean))],
  OR: [1, 99, plain((...args) => truths(args).some(Boolean))],
  NOT: [1, 1, plain((x) => !truth(x))],
  INDEX: [2, 3, plain(index)],
  MATCH: [2, 3, plain(match)],
  VLOOKUP: [3, 4, plain(vlookup)],
  LEN: [1, 1, plain((s) => text(s).length)],
  LEFT: [1, 2, plain((s, n = 1) => some(num(n), text(s).slice(0, num(n))))],
  RIGHT: [1, 2, plain((s, n = 1) => some(num(n), num(n) ? text(s).slice(-num(n)) : ''))],
  MID: [3, 3, plain((s, at, n) => some(Math.min(num(at) - 1, num(n)), text(s).slice(num(at) - 1, num(at) - 1 + num(n))))],
  UPPER: [1, 1, plain((s) => text(s).toUpperCase())],
  LOWER: [1, 1, plain((s) => text(s).toLowerCase())],
  TRIM: [1, 1, plain((s) => text(s).trim().replace(/ +/g, ' '))],
  CONCAT: [1, 99, plain((...args) => args.map((a) => (a instanceof Range ? a.all().map(text).join('') : text(a))).join(''))],
  NPV: [2, 99, plain((rate, ...flows) => finite(presentValue(num(rate), [0, ...numbers(flows)])))],
  IRR: [1, 2, plain((flows, guess = 0.1) => {
    const xs = numbers([flows]);
    if (!xs.some((x) => x > 0) || !xs.some((x) => x < 0)) fail('#NUM!', 'needs money going in and coming out');
    return solveRate((r) => presentValue(r, xs), num(guess));
  })],
  PMT: [3, 5, maths(pmt)],
  FV: [3, 5, maths(fv)],
  PV: [3, 5, maths(pv)],
  NPER: [3, 5, maths(nper)],
  IPMT: [4, 6, maths(ipmt)],
  PPMT: [4, 6, maths((r, k, n, loan, f = 0, due = 0) => pmt(r, n, loan, f, due) - ipmt(r, k, n, loan, f, due))],
  RATE: [3, 6, maths((n, p, loan, f = 0, due = 0, guess = 0.1) => solveRate((r) => fv(r, n, p, loan, due) - f, guess))],
};

/** What AND and OR look at: text and blank cells are skipped, though "true" and "false" as arguments count. */
function truths(args) {
  const out = args.flatMap((a) => (a instanceof Range ? a.all().filter((v) => v !== null && typeof v !== 'string')
    : typeof a === 'string' && !/^(true|false)$/i.test(a) ? [] : [truth(a)]));
  return out.length ? out : fail('#VALUE!');
}

function power(a, b) {
  if (a === 0 && b < 0) fail('#DIV/0!');
  if (a === 0 && b === 0) fail('#NUM!');
  const root = Math.round(1 / b); // Excel takes odd roots of negative numbers: (-8)^(1/3) is -2
  if (a < 0 && !Number.isInteger(b) && root % 2 !== 0 && compare(1 / b, root) === 0) return -((-a) ** b);
  return a ** b;
}

// ---- parser ---------------------------------------------------------------------------------
// Excel binds a minus sign tighter than a power, so -2^2 is 4, and takes powers left to right.
const BINDS = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5, '%': 6 };
const SIGN = 7;
const arithmetic = (fn) => (a, b) => (env) => finite(fn(num(a(env)), num(b(env))));
const comparison = (fn) => (a, b) => (env) => fn(compare(a(env), b(env)));
const OPERATORS = {
  '+': arithmetic((a, b) => tidy(a + b, a)), '-': arithmetic((a, b) => tidy(a - b, a)), '*': arithmetic((a, b) => a * b),
  '/': arithmetic((a, b) => (b === 0 ? fail('#DIV/0!') : a / b)), '^': arithmetic(power),
  '&': (a, b) => (env) => text(a(env)) + text(b(env)),
  '=': comparison((d) => d === 0), '<>': comparison((d) => d !== 0), '<': comparison((d) => d < 0),
  '>': comparison((d) => d > 0), '<=': comparison((d) => d <= 0), '>=': comparison((d) => d >= 0),
};

/** A piece of a formula: what it says, how to work it out, and the pieces it is made from. One that reads cells has a `box` too. */
const piece = (label, run, parts = []) => ({ label, run, parts });

/**
 * Compiles a formula, without its leading "=". Returns `run(sheet)`, which gives the value or throws a
 * CellError; `refs`, the blocks of cells it reads; and `tree`, its pieces.
 */
export function compile(source) {
  const tokens = tokenize(source);
  const refs = [];
  let at = 0;
  const peek = () => tokens[at]?.text;
  const expect = (what) => (peek() === what ? at++ : fail('#ERROR!', `I expected "${what}" ${tokens[at] ? `before "${peek()}"` : 'at the end'}`));

  function reference(first) {
    const a = readRef(first);
    let b = a;
    let label = first.toUpperCase();
    const isRange = peek() === ':';
    if (isRange) {
      at++;
      if (tokens[at]?.kind !== 'ref') fail('#ERROR!', 'I expected a cell after ":"');
      label += `:${peek().toUpperCase()}`;
      b = readRef(tokens[at++].text);
    }
    if (!onSheet(a) || !onSheet(b)) return piece(label, () => fail('#REF!', 'that cell is off the sheet'));
    const box = { r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) };
    refs.push(box);
    const block = (sheet) => new Range(sheet, box);
    if (isRange) return { ...piece(label, block), box };
    const { r, c } = a;
    // `block` is what a function is given, because SUM and AND skip text in a cell but not in an argument
    return { ...piece(label, (sheet) => {
      const v = sheet.value(r, c);
      if (v instanceof CellError) throw v;
      return v;
    }), block, box };
  }

  function call(name) {
    at++; // the bracket
    const args = [];
    if (peek() === ')') at++;
    else {
      for (;;) {
        args.push(peek() === ',' || peek() === ')' ? piece('blank', () => null) : expression(0));
        if (peek() === ',') at++; else { expect(')'); break; }
      }
    }
    const known = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null;
    if (!known) return piece(name, () => fail('#NAME?', `there is no function called ${name}`), args);
    const [least, most, run] = known;
    if (args.length < least || args.length > most) {
      fail('#ERROR!', `${name} takes ${least === most ? least : most === 99 ? `at least ${least}` : `${least} to ${most}`} argument${most === 1 ? '' : 's'}`);
    }
    const inputs = args.map((a) => a.block ?? a.run);
    return piece(name, (env) => run(env, ...inputs), args);
  }

  function operand() {
    const token = tokens[at++];
    if (!token) return fail('#ERROR!', 'something is missing at the end');
    const { kind, text: t } = token;
    if (kind === 'num') { const v = Number(t); return piece(t, () => v); }
    if (kind === 'str') { const v = t.slice(1, -1).replaceAll('""', '"'); return piece(t, () => v); }
    if (kind === 'err') return piece(t, () => fail(t));
    if (kind === 'ref') return reference(t);
    if (kind === 'name') {
      const name = t.toUpperCase();
      if (peek() === '(') return call(name);
      if (name === 'TRUE' || name === 'FALSE') return piece(name, () => name === 'TRUE');
      return piece(t, () => fail('#NAME?', `I don't know what ${t} is`));
    }
    if (t === '(') { const inner = expression(0); expect(')'); return { ...inner, block: undefined }; }
    if (t === '-') { const x = expression(SIGN); return piece('minus', (env) => -num(x.run(env)), [x]); }
    if (t === '+') return { ...expression(SIGN), block: undefined };
    return fail('#ERROR!', `I didn't expect "${t}" there`);
  }

  function expression(above) {
    let left = operand();
    while (tokens[at]?.kind === 'op' && BINDS[peek()] > above) {
      const op = tokens[at++].text;
      const a = left;
      if (op === '%') { left = piece('%', (env) => num(a.run(env)) / 100, [a]); continue; }
      const b = expression(BINDS[op]);
      left = piece(op, OPERATORS[op](a.run, b.run), [a, b]);
    }
    return left;
  }

  const tree = expression(0);
  if (at < tokens.length) fail('#ERROR!', `I didn't expect "${peek()}" there`);
  return { refs, tree, run: (sheet) => scalar(tree.run(sheet)) ?? 0 };
}
