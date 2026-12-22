// The sums behind sieve: what a company's filings say about it, what a price says, and how to sort a few thousand of them.
// Money is in millions of dollars. null means the company didn't report it, and nothing here turns that into a 0 or a pass.

export const unpack = ({ keys, rows }) => rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i]])));

const both = (...values) => values.every((v) => v !== null && v !== undefined);
const over = (a, b) => (both(a, b) && b > 0 ? a / b : null);
const less = (a, b) => (both(a, b) ? a - b : null);
const back = (list, n = 0) => list[list.length - 1 - n] ?? null;
const yearly = (now, then, years) => (both(now, then) && now > 0 && then > 0 ? (now / then) ** (1 / years) - 1 : null);

export function measure(c) {
  const now = (field, n = 0) => back(c[field], n);
  const shares = c.shares.slice(-4);
  // a count that jumps by half or more in a year is nearly always a split or a merger, and the filings don't say which
  const steady = shares.length === 4 && shares.every(both) && shares.every((n, i) => !i || (n / shares[i - 1] < 1.5 && n / shares[i - 1] > 0.6));
  return {
    gross: over(now('gross'), now('assets')),
    capital: over(now('operating'), less(now('assets'), now('due'))),
    margin: over(less(now('cash_in'), now('spent')), now('sales')),
    owes: over(now('owed'), now('assets')),
    cover: over(now('operating'), now('interest')),
    backed: over(less(now('cash_in'), now('net')), now('assets')),
    growth: yearly(now('sales'), now('sales', 3), 3),
    quarter: c.quarter && over(c.quarter[1], c.quarter[2]) !== null ? c.quarter[1] / c.quarter[2] - 1 : null,
    dilution: steady ? yearly(shares[3], shares[0], 3) : null,
    profits: c.net.filter((n) => n > 0).length,
    size: c.float,
    passed: checks(c).filter((x) => x.ok).length,
  };
}

/** Joseph Piotroski's nine yes-or-no checks, from 2000: is it making money, is it on firmer ground than last year, is it run better than last year? */
export function checks(c) {
  const now = (field) => back(c[field]);
  const then = (field) => back(c[field], 1);
  const more = (a, b) => (both(a, b) ? a > b : null);
  const share = (field, by, when) => over(when(field), when(by));
  // owing nothing is as good as owing less
  const debt = now('debt') === 0 && both(then('debt')) ? true : more(share('debt', 'assets', then), share('debt', 'assets', now));
  return [
    ['profit', 'Made a profit', more(now('net'), 0)],
    ['cash', 'Brought in cash', more(now('cash_in'), 0)],
    ['better', 'Earned more on its assets than the year before', more(share('net', 'assets', now), share('net', 'assets', then))],
    ['real', 'Brought in more cash than it called profit', more(now('cash_in'), now('net'))],
    ['debt', 'Has less long-term debt for its size', debt],
    ['bills', "Has more set aside for this year's bills", more(share('current', 'due', now), share('current', 'due', then))],
    // options and rounding move the count a little every year
    ['shares', "Didn't issue shares", both(now('shares'), then('shares')) ? now('shares') <= then('shares') * 1.005 : null],
    ['gross', 'Keeps more of each sale', more(share('gross', 'sales', now), share('gross', 'sales', then))],
    ['busy', 'Sells more for each dollar of assets', more(share('sales', 'assets', now), share('sales', 'assets', then))],
  ].map(([id, name, ok]) => ({ id, name, ok }));
}

/** Seven things that have sunk companies before, worst first: [id, whether it's so, what to say]. null means it didn't report enough to tell. */
function warnings(c) {
  const m = measure(c);
  const now = (field) => back(c[field]);
  const years = c.net.slice(-4);
  const lost = years.filter((n) => n < 0).length;
  const free = less(now('cash_in'), now('spent'));
  const when = (known, so) => (known ? so : null);
  return [
    ['losses', when(lost >= 2 || lost + years.filter((n) => n === null).length < 2, lost >= 2), `Lost money in ${lost} of the last ${years.length} years`],
    ['cash', when(both(free) && (free >= 0 || both(now('cash'))), free < 0 && now('cash') < -2 * free), `Has cash for about ${Math.max(1, Math.round((now('cash') / -free) * 12))} months at the rate it spent last year`],
    ['burning', when(both(now('net'), now('cash_in')), now('net') > 0 && now('cash_in') < now('net') / 2), 'Reports a profit, but less than half of it arrived as cash'],
    ['shares', when(both(m.dilution), m.dilution > 0.05), `Prints shares: ${(m.dilution * 100).toFixed(0)}% more each year`],
    ['interest', when(both(now('operating'), now('interest')), m.cover !== null && m.cover < 2), "Its profit from the business barely covers its interest, or doesn't"],
    ['owes', when(both(m.owes), m.owes > 1), 'Owes more than everything it owns'],
    ['shrinking', when(both(m.quarter), m.quarter < -0.1), `Sales fell ${(-m.quarter * 100).toFixed(0)}% in the latest quarter`],
  ];
}
export const flags = (c) => warnings(c).filter(([, so]) => so).map(([id, , text]) => ({ id, text }));
export const unchecked = (c) => warnings(c).filter(([, so]) => so === null).map(([id]) => id);

/** What today's price says. The count is the one on the front of the latest report. */
export function value(c, price) {
  const now = (field) => back(c[field]);
  const count = c.count ?? now('shares');
  if (!(price > 0) || !count) return null;
  const size = price * count;
  const free = less(now('cash_in'), now('spent'));
  return {
    size,
    pe: now('net') > 0 ? size / now('net') : null,
    free: over(free, size),
    ebit: now('operating') > 0 && both(now('debt'), now('cash')) ? (size + now('debt') - now('cash')) / now('operating') : null,
    cash: free,
  };
}

/** What `cash` a year is worth if it grows at `growth` for ten years, then at `after` for ever, to somebody who wants `wanted` a year. */
export function worth(cash, growth, wanted, after = 0.025) {
  let total = 0;
  for (let year = 1; year <= 10; year += 1) total += (cash * (1 + growth) ** year) / (1 + wanted) ** year;
  return total + (cash * (1 + growth) ** 10 * (1 + after)) / (wanted - after) / (1 + wanted) ** 10;
}

/** The growth for ten years that makes `size` a fair price: what somebody paying it is counting on. */
export function promised(size, cash, wanted) {
  if (!(cash > 0) || !(size > 0)) return null;
  let [low, high] = [-0.9, 2];
  if (worth(cash, high, wanted) < size) return null;
  for (let i = 0; i < 80; i += 1) {
    const middle = (low + high) / 2;
    if (worth(cash, middle, wanted) < size) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/** The largest company the list shows, in millions. Everybody already watches the ones above it. `big` marks those that have grown past it since they filed. */
export const LARGEST = 100000;

// What a ranking can be built from. `up` is whether more is better. The last one needs prices.
export const QUALITIES = [
  { id: 'gross', up: true }, { id: 'capital', up: true }, { id: 'margin', up: true }, { id: 'backed', up: true },
  { id: 'growth', up: true }, { id: 'dilution', up: false }, { id: 'owes', up: false }, { id: 'passed', up: true }, { id: 'free', up: true },
];

/** Whether a company meets every rule, each { least } or { most }. What it didn't report can't meet one. */
export const fits = (m, rules) => Object.entries(rules).every(([id, { least = -Infinity, most = Infinity }]) => both(m[id]) && m[id] >= least - 1e-12 && m[id] <= most + 1e-12);

/**
 * Best first: each company's average place, from 0 to 1, over the qualities asked for. One missing more than a third of them
 * isn't scored, and goes last. `paid` is a Map of ticker to price, and may be empty.
 */
export function rank(companies, ids, paid = new Map()) {
  const wanted = QUALITIES.filter((q) => ids.includes(q.id) && (q.id !== 'free' || paid.size));
  const rows = companies.map((company) => {
    const v = paid.has(company.ticker) ? value(company, paid.get(company.ticker)) : null;
    return { company, m: { ...measure(company), size: v?.size ?? company.float, free: v?.free ?? null }, v, places: {} };
  }).filter((r) => both(r.m.size) && r.m.size <= LARGEST && (r.v || !r.company.big));
  for (const { id, up } of wanted) {
    const known = rows.filter((r) => r.m[id] !== null).sort((a, b) => a.m[id] - b.m[id]);
    for (let i = 0; i < known.length;) { // equal values share a place
      let j = i;
      while (j < known.length && known[j].m[id] === known[i].m[id]) j += 1;
      const place = known.length > 1 ? (i + j - 1) / 2 / (known.length - 1) : 0.5;
      for (; i < j; i += 1) known[i].places[id] = up ? place : 1 - place;
    }
  }
  for (const r of rows) {
    const places = Object.values(r.places);
    r.score = wanted.length && places.length >= (wanted.length * 2) / 3 ? places.reduce((a, b) => a + b, 0) / places.length : null;
  }
  return rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.company.ticker.localeCompare(b.company.ticker));
}

const COLUMNS = [['ticker', (r) => r.company.ticker], ['name', (r) => r.company.name], ['sector', (r) => r.company.sector], ['year_end', (r) => r.company.end], ['score', (r) => r.score],
  ['size_musd', (r) => r.m.size], ...['capital', 'gross', 'margin', 'growth', 'quarter', 'owes', 'dilution', 'backed', 'passed', 'profits'].map((id) => [id, (r) => r.m[id]]),
  ['price_earnings', (r) => r.v?.pe], ['cash_yield', (r) => r.v?.free]];
const cell = (v) => (typeof v === 'number' ? String(Number(v.toFixed(4))) : /[",\r\n]/.test(v ?? '') ? `"${v.replaceAll('"', '""')}"` : v ?? '');
export const toCSV = (rows) => [COLUMNS.map(([name]) => name), ...rows.map((r) => COLUMNS.map(([, get]) => cell(get(r))))].map((line) => line.join(',')).join('\r\n') + '\r\n';

/** 1,234.50, 31,50 or 1.234,50. A comma before three digits splits thousands, and any other is a decimal. */
function amount(text) {
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text)) return Number(text.replaceAll(',', ''));
  if (/^(\d+|[1-9]\d{0,2}(\.\d{3})+),\d+$/.test(text)) return Number(text.replaceAll('.', '').replace(',', '.'));
  return /^(\d+(\.\d+)?|\.\d+)$/.test(text) ? Number(text) : 0;
}

/** Tickers and prices out of whatever was pasted: two columns of a spreadsheet, a CSV, or one a line. */
export function prices(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/"/g, '').match(/^\s*([A-Za-z][A-Za-z.\-/]{0,7})[\s,;]+\$?\s*([\d.][\d.,]*)\s*$/);
    if (m && amount(m[2]) > 0) out.set(m[1].toUpperCase().replace(/[./]/g, '-'), amount(m[2]));
  }
  return out;
}
