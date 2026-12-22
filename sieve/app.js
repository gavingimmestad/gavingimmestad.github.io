// The page: rules to sort a few thousand companies by, prices to paste in, and one company up close.
import { fillTable, lineChart, niceDomain, onResize, percent } from '../js/charts.js';
import { checks, fits, flags, LARGEST, measure, prices, promised, rank, toCSV, unchecked, unpack, value } from './engine.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE, OTHER] = ['#22a9d0', '#9b7bff', '#ff6ad5'];
const SHOWN = 50;
const LEFT_OUT = 'Banks, funds, landlords, foreign companies and very small ones are left out.';
const ABOUT = { losses: 'losses', cash: 'running out of cash', burning: 'profit that never became cash', shares: 'new shares', interest: 'interest', owes: 'debts', shrinking: 'falling sales' };
const pct = (x, places = 0) => (x === null || x === undefined ? '?' : percent(x, places));
const dollars = (m) => { // from millions
  if (m === null || m === undefined) return '?';
  if (!m) return '$0';
  const [size, unit] = Math.abs(m) >= 1e6 ? [1e6, 'tn'] : Math.abs(m) >= 1000 ? [1000, 'bn'] : [1, 'm'];
  const n = Math.abs(m) / size;
  return `${m < 0 ? '−' : ''}$${n.toFixed(n < 10 ? 1 : 0)}${unit}`;
};
// each rule's box, the measure it's about, which side it limits, and what one unit in the box is worth
const RULES = [['capital', 'capital', 'least', 0.01], ['margin', 'margin', 'least', 0.01], ['growth', 'growth', 'least', 0.01], ['owes', 'owes', 'most', 0.01], ['dilution', 'dilution', 'most', 0.01],
  ['passed', 'passed', 'least', 1], ['profits', 'profits', 'least', 1], ['smallest', 'size', 'least', 1000], ['largest', 'size', 'most', 1000]];
const START = { solid: { rules: { capital: 15, margin: 8, owes: 60, profits: 5, smallest: 0.3 }, by: ['gross', 'capital', 'margin'], calm: true },
  growing: { rules: { growth: 10, dilution: 1, margin: 0, capital: 8, smallest: 0.3 }, by: ['growth', 'capital', 'margin'], calm: true },
  better: { rules: { passed: 7, smallest: 0.3 }, by: ['passed', 'backed'], calm: true },
  buying: { rules: { dilution: -2, margin: 5, capital: 10, smallest: 0.3 }, by: ['dilution', 'margin'], calm: true },
  all: { rules: {}, by: ['capital'], calm: false } };

let companies = [];
let paid = new Map();
let rows = [];
let one = null;

function make(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

const chosen = () => [...document.querySelectorAll('#by [aria-pressed="true"]')].map((b) => b.dataset.by);

function typedRules() {
  const rules = {};
  for (const [box, id, side, unit] of RULES) {
    const text = $(box).value.trim();
    if (text !== '' && Number.isFinite(Number(text))) rules[id] = { ...rules[id], [side]: Number(text) * unit };
  }
  return rules;
}

function draw() {
  const rules = typedRules();
  const calm = $('calm').checked;
  const sector = $('sector').value;
  const all = rank(companies, chosen(), paid);
  rows = all.filter((r) => fits(r.m, rules) && (!sector || r.company.sector === sector) && (!calm || !flags(r.company).length));
  const rest = rows.length > SHOWN ? ` Here are the top ${SHOWN}. The CSV has them all.` : '';
  $('story').textContent = rows.length ? `${rows.length.toLocaleString('en-US')} of ${all.length.toLocaleString('en-US')} companies fit.${rest}` : `None of the ${all.length.toLocaleString('en-US')} companies fit. Loosen a rule, or clear its box.`;
  const priced = paid.size > 0;
  $('list').querySelectorAll('.priced').forEach((th) => { th.hidden = !priced; });
  $('list').querySelector('tbody').replaceChildren(...rows.slice(0, SHOWN).map((r) => {
    const row = make('tr');
    const head = make('th');
    const open = make('button', r.company.ticker, { type: 'button', 'aria-label': `Look at ${r.company.name}` });
    open.addEventListener('click', () => { look(r.company.ticker); $('one').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
    head.append(open, make('small', r.company.name));
    const cells = [r.company.sector, dollars(r.m.size), pct(r.m.capital), pct(r.m.margin), pct(r.m.growth), pct(r.m.owes), pct(r.m.dilution, 1), `${r.m.passed} of 9`];
    if (priced) cells.push(r.v?.pe ? r.v.pe.toFixed(1) : '–', r.v ? pct(r.v.free, 1) : '–');
    row.append(head, ...cells.map((c) => make('td', c)));
    return row;
  }));
  $('download').disabled = !rows.length;
}

function start(name) {
  const { rules, by, calm } = START[name];
  for (const [box] of RULES) $(box).value = rules[box] ?? '';
  $('largest').value = LARGEST / 1000;
  $('sector').value = '';
  $('calm').checked = calm;
  for (const b of document.querySelectorAll('#by button')) b.setAttribute('aria-pressed', by.includes(b.dataset.by));
  mark(name);
  draw();
}
const mark = (name) => document.querySelectorAll('#starts button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.start === name));

function drawYears() {
  const c = one;
  const xs = c.sales.map((_, i) => Number(c.end.slice(0, 4)) - c.sales.length + 1 + i); // by the year each one ended in
  const lines = [[LIVE, 'sales', c.sales], [REFERENCE, 'profit', c.net], [OTHER, 'cash left over', c.cash_in.map((v, i) => (v === null || c.spent[i] === null ? null : v - c.spent[i]))]];
  const known = lines.flatMap(([, , l]) => l).filter((v) => v !== null);
  // a year it didn't report is drawn level with the one before, and reads as a question mark. A line with nothing known isn't drawn.
  const filled = (l) => l.map((v, i) => v ?? l.slice(0, i).findLast((x) => x !== null) ?? l.find((x) => x !== null));
  lineChart($('years'), {
    height: 260, left: 62, xs,
    x: { domain: [xs[0], xs.at(-1)], ticks: xs, format: String },
    y: { ...niceDomain(Math.min(0, ...known), Math.max(...known), 4), format: dollars },
    series: lines.filter(([, , l]) => l.some((v) => v !== null)).map(([color, , l]) => ({ color, values: filled(l) })),
    tooltip: (i) => ({ title: String(xs[i]), rows: lines.map(([color, name, l]) => ({ color, value: dollars(l[i]), name })) }),
  });
}

function drawPrice() {
  const c = one;
  const price = Number($('price').value);
  const wanted = Number($('wanted').value) / 100;
  const v = value(c, price);
  $('price-tiles').hidden = !v;
  if (!v) { $('price-about').textContent = price > 0 ? "It doesn't say how many shares there are, so a price can't say much." : "Type today's price to see what it says. Prices aren't in the data: they aren't mine to give out."; return; }
  $('says-size').textContent = dollars(v.size);
  $('says-pe').textContent = v.pe ? v.pe.toFixed(1) : 'none';
  $('says-pe-note').textContent = v.pe ? "years of last year's profit" : "it didn't make a profit";
  $('says-free').textContent = pct(v.free, 1);
  $('says-ebit').textContent = v.ebit !== null ? v.ebit.toFixed(1) : c.operating.at(-1) !== null && c.operating.at(-1) <= 0 ? 'none' : '?';
  const { growth } = measure(c);
  const enough = wanted >= 0.04; // the sums have it growing 2.5% for ever, and that has to be well under this
  const need = enough ? promised(v.size, v.cash, wanted) : null;
  const did = growth === null ? '' : ` Its sales ${growth < 0 ? 'shrank' : 'grew'} ${percent(Math.abs(growth), 0)} a year over the last three.`;
  $('price-about').textContent = v.cash === null ? "It doesn't say how much cash it had left over, so there's nothing to work back from."
    : v.cash <= 0 ? 'It had no cash left over last year, so the whole price is a bet on that changing.'
      : !enough ? 'Type what you want to earn a year, 4% or more.'
      : need === null ? `To earn ${percent(wanted, 0)} a year at this price, its cash would have to more than triple every year for ten years.`
        : `At this price, earning ${percent(wanted, 0)} a year takes cash that ${need < 0 ? 'shrinks no faster than' : 'grows'} ${percent(Math.abs(need), 0)} a year for ten years, then 2.5% for ever.${did}`;
}

function look(ticker) {
  const c = companies.find((x) => x.ticker === ticker.toUpperCase());
  if (!c) return false;
  one = c;
  const m = measure(c);
  $('find').value = c.ticker;
  $('one-name').textContent = c.name;
  $('one-what').textContent = `${c.ticker} · ${c.what || c.sector} · year to ${new Date(`${c.end}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`;
  $('one-chain').href = `../chain/?at=${encodeURIComponent(c.ticker)}`;
  $('one-filings').href = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${c.cik}&type=10-K`;
  $('checks').replaceChildren(...checks(c).map(({ name, ok }) => {
    const li = make('li', undefined, { class: ok ? 'yes' : ok === null ? 'unknown' : 'no' });
    li.append(make('span', ok ? '✓' : ok === null ? '?' : '✗', { 'aria-label': ok ? 'Yes' : ok === null ? 'Not reported' : 'No', role: 'img' }), make('span', name));
    return li;
  }));
  $('passed-about').textContent = `${m.passed} of 9 checks passed`;
  const warnings = flags(c);
  const blind = unchecked(c).map((id) => ABOUT[id]).join(', ');
  const quiet = blind ? `${warnings.length ? 'These' : 'None of the seven went up, but these'} couldn't be checked: ${blind}.` : warnings.length ? '' : 'None of the seven went up.';
  $('flags').replaceChildren(...warnings.map((f) => make('li', f.text)), ...(quiet ? [make('li', quiet, { class: 'quiet' })] : []));
  const paidOut = [['buybacks', c.buybacks.at(-1)], ['dividends', c.dividends.at(-1)]].filter(([, v]) => v !== null);
  fillTable($('numbers'), [['Earns on its capital', pct(m.capital), 'operating profit ÷ (assets − bills due this year)'], ['Gross profit on assets', pct(m.gross), 'gross profit ÷ assets'], ['Cash kept from sales', pct(m.margin), '(cash from the business − equipment) ÷ sales'],
    ['Sales growth a year', pct(m.growth), 'over three years'], ['Sales in the latest quarter', m.quarter === null ? '?' : percent(m.quarter, 0, true), 'against the same quarter a year before'], ['Owes', pct(m.owes), 'everything owed ÷ everything owned'],
    ['Share count a year', m.dilution === null ? '?' : percent(m.dilution, 1, true), 'over three years. ? can mean a split or a merger'], ['Paid to shareholders', paidOut.length ? dollars(paidOut.reduce((sum, [, v]) => sum + v, 0)) : '?', paidOut.length ? `${paidOut.map(([name]) => name).join(' and ')}, last year` : 'buybacks and dividends, last year']]);
  $('price').value = paid.get(c.ticker) ?? '';
  drawYears();
  drawPrice();
  history.replaceState(null, '', `?at=${encodeURIComponent(c.ticker)}`);
  return true;
}

function search() {
  const text = $('find').value.trim().toLowerCase();
  if (!text) return;
  const hit = companies.find((c) => c.ticker.toLowerCase() === text) ?? companies.find((c) => c.name.toLowerCase().startsWith(text)) ?? companies.find((c) => c.name.toLowerCase().includes(text));
  $('find-about').textContent = hit && look(hit.ticker) ? '' : `"${$('find').value.trim()}" isn't here. ${LEFT_OUT}`;
}

for (const b of document.querySelectorAll('#starts button')) b.addEventListener('click', () => start(b.dataset.start));
for (const b of document.querySelectorAll('#by button')) b.addEventListener('click', () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); draw(); });
for (const id of [...RULES.map(([box]) => box), 'sector', 'calm']) $(id).addEventListener('input', () => { mark(null); draw(); });
$('largest').addEventListener('change', () => { if (!(Number($('largest').value) > 0 && Number($('largest').value) <= LARGEST / 1000)) { $('largest').value = LARGEST / 1000; draw(); } });
$('paste').addEventListener('input', () => {
  paid = prices($('paste').value);
  const known = companies.filter((c) => paid.has(c.ticker)).length;
  $('paste-about').textContent = !$('paste').value.trim() ? '' : known ? `${known} ${known === 1 ? 'price' : 'prices'} read. Price columns are in the table, and you can rank by what they cost.` : 'No tickers in there that I know. Put one company on each line: its ticker, then its price.';
  const cheap = document.querySelector('[data-by="free"]');
  cheap.disabled = !known;
  if (!known) cheap.setAttribute('aria-pressed', 'false');
  if (!known) paid = new Map();
  draw();
  if (one) { $('price').value = paid.get(one.ticker) ?? $('price').value; drawPrice(); }
});
$('download').addEventListener('click', () => {
  const a = make('a', undefined, { href: URL.createObjectURL(new Blob([toCSV(rows)], { type: 'text/csv' })), download: 'sieve.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
});
$('search').addEventListener('submit', (e) => { e.preventDefault(); search(); });
for (const id of ['price', 'wanted']) $(id).addEventListener('input', drawPrice);

try {
  const reply = await fetch('companies.json');
  if (!reply.ok) throw new Error(reply.status);
  companies = unpack(await reply.json());
  for (const s of [...new Set(companies.map((c) => c.sector))].sort()) $('sector').append(make('option', s));
  $('known').append(...companies.map((c) => make('option', c.name, { value: c.ticker })));
  start('solid');
  const asked = new URLSearchParams(location.search).get('at');
  if (asked && look(asked)) $('one').scrollIntoView();
  else {
    look(rows[0]?.company.ticker ?? companies[0].ticker);
    if (asked) { $('find').value = asked; $('find-about').textContent = `${asked} isn't here. ${LEFT_OUT}`; $('one').scrollIntoView(); }
  }
  onResize($('years'), drawYears);
} catch (error) {
  console.error(error);
  $('story').textContent = "The company data didn't load. Check your connection and try again.";
}
