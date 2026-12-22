import { barChart, fillTable, lineChart, niceDomain, onResize, percent } from '../js/charts.js';
import { ASKED, BANK, COMPANY, cushion, price, rules, simulate, year } from './engine.js';
import { memo } from './memo.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE, MUTED] = ['#22a9d0', '#9b7bff', '#4a5063'];
const millions = (thousands) => `$${(thousands / 1000).toFixed(2).replace(/0$/, '')}m`;
const times = (x) => `${x.toFixed(2)}×`;

/** Everything the page says about a loan. */
function study(loan) {
  const risk = simulate(COMPANY, loan);
  const list = rules(COMPANY, loan, risk);
  return { loan, risk, rules: list, price: price(loan, risk), year: year(COMPANY, loan), room: cushion(COMPANY, loan), ok: list.every((r) => r.ok) };
}

const RULES = {
  cover: ['Makes enough to pay', times, (v) => `at least ${times(v)}`],
  cushion: ['Sales can fall and it still pays', (v) => percent(v, 1), (v) => `at least ${percent(v, 0)}`],
  leverage: ["Debt, in years of profit", times, (v) => `at most ${v}×`],
  advance: ['Loan against what secures it', (v) => percent(v, 0), (v) => `at most ${percent(v, 0)}`],
  chance: ['Chance it fails in a year', (v) => percent(v, 2), (v) => `at most ${percent(v, 0)}`],
  rate: ['Rate', (v) => percent(v, 2), (v) => `at least ${percent(v, 2)}`],
};
/** What to say about a broken rule. */
const BROKEN = {
  cover: (s) => `it makes only ${times(s.year.cover)} what it owes`,
  cushion: (s) => (s.room ? `a ${percent(s.room, 1)} fall in sales leaves it short` : "it can't pay even in an ordinary year"),
  leverage: (s) => `it would owe ${times(s.year.leverage)} its yearly profit`,
  advance: () => 'the loan is too big for what secures it',
  chance: (s) => `it fails in ${percent(s.risk.ever, 0)} of its simulated lives`,
  rate: (s) => `the rate doesn't pay for the risk, which needs ${percent(s.price.needed, 2)}`,
};
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

const asked = study(ASKED);
let loan = { ...ASKED };
let now = asked;

function story() {
  if (now.ok) return `It keeps all six rules. The bank earns ${percent(now.price.earns, 0)} on the capital behind it, against the ${percent(BANK.hurdle, 0)} its owners want. The memo is ready.`;
  const bad = now.rules.filter((r) => !r.ok);
  return `${COUNT[bad.length]} rule${bad.length > 1 ? 's' : ''} broken: ${list(bad.map((r) => BROKEN[r.id](now)))}.`;
}

const FALLS = Array.from({ length: 61 }, (_, i) => -0.2 + i * 0.005);
const cover = (deal, change) => Math.max(0, year(COMPANY, deal, COMPANY.sales.at(-1) * (1 + change)).cover);

function drawSales() {
  const [mine, theirs] = [loan, ASKED].map((deal) => FALLS.map((f) => cover(deal, f)));
  lineChart($('sales'), {
    height: 300, left: 40, xs: FALLS,
    x: { domain: [-0.2, 0.1], ticks: [-0.2, -0.1, 0, 0.1], format: (v) => percent(v, 0, true), title: 'change in sales' },
    y: { ...niceDomain(0, Math.max(...mine, ...theirs), 4), format: (v) => `$${v}` },
    series: [{ color: REFERENCE, values: theirs }, { color: LIVE, values: mine }],
    points: [{ x: 0, y: now.year.cover, color: LIVE }],
    hline: { y: 1, label: 'it can only just pay' },
    tooltip: (i) => ({ title: `Sales ${percent(FALLS[i], 1, true)}`, rows: [{ color: LIVE, value: `$${mine[i].toFixed(2)}`, name: 'this loan' }, { color: REFERENCE, value: `$${theirs[i].toFixed(2)}`, name: 'as it asked' }] }),
  });
}

function drawParts() {
  const { parts, needed } = now.price;
  const rows = [['Borrowing the money', parts.funding], ['Looking after it', parts.running], ['Losses it expects', parts.losses], ['Paying for the capital', parts.capital], ['Altogether', needed]];
  $('rate-about').textContent = `This one needs ${percent(needed, 2)} and charges ${percent(loan.rate, 2)}. ${loan.rate >= needed ? `What's left over takes the bank's return on its capital to ${percent(now.price.earns, 0)}.` : "The bank would be paying for the privilege."}`;
  barChart($('parts'), {
    rows: rows.map(([label, value], i) => ({ label, value, selected: i === 4, warn: i === 4 && value > loan.rate })),
    ...niceDomain(0, 0.08, 4), height: 220, left: 170, format: (v) => percent(v, 0), valueFormat: (v) => percent(v, 2), color: LIVE, muted: MUTED,
    threshold: { value: loan.rate, label: `it charges ${percent(loan.rate, 2)}`, className: 'marker' },
    onPick: () => {},
    tooltip: (i) => ({ title: rows[i][0], rows: [{ value: `$${Math.round(rows[i][1] * loan.amount)},000`, name: 'in the first year' }] }),
  });
}

/** The chance it has failed by the end of each year. A paid-off loan can't fail, so its line stops. */
const failedBy = (s) => s.risk.byYear.reduce((sums, p) => [...sums, sums.at(-1) + p], [0]);

function drawLives() {
  const [mine, theirs] = [failedBy(now), failedBy(asked)];
  const years = Array.from({ length: Math.max(mine.length, theirs.length) }, (_, i) => i);
  const held = (line, i) => line[Math.min(i, line.length - 1)];
  lineChart($('failed'), {
    height: 260, left: 44, xs: years,
    x: { domain: [0, years.at(-1)], ticks: years, format: String, title: 'years' },
    y: { ...niceDomain(0, Math.max(0.2, ...mine), 4), format: (v) => percent(v, 0) },
    series: [{ color: REFERENCE, values: years.map((i) => held(theirs, i)) }, { color: LIVE, values: years.map((i) => held(mine, i)) }],
    tooltip: (i) => ({ title: i ? `By the end of year ${i}` : 'Day one', rows: [{ color: LIVE, value: percent(held(mine, i), 1), name: 'this loan' }, { color: REFERENCE, value: percent(held(theirs, i), 1), name: 'as it asked' }] }),
  });
  fillTable($('failed-table'), years.slice(1).map((i) => [String(i), ...[mine, theirs].map((line) => (i < line.length ? percent(line[i], 1) : 'paid off'))]));
  $('lives-about').textContent = `As it asked, it fails in ${percent(asked.risk.ever, 0)} of them, nearly one in five. ${now.loan === ASKED ? '' : `This loan fails in ${percent(now.risk.ever, 0)}. `}When this one goes wrong the bank gets back ${percent(1 - now.risk.lost, 0)} of what it's still owed.`;
}

function show() {
  now = Object.keys(ASKED).every((k) => loan[k] === ASKED[k]) ? asked : study(loan);
  for (const [id, value] of [['amount', loan.amount], ['years', loan.years], ['price', loan.rate * 100], ['keep', loan.keep]]) $(id).value = value;
  $('amount-out').textContent = millions(loan.amount);
  $('years-out').textContent = `${loan.years} years`;
  $('rate-out').textContent = percent(loan.rate, 2);
  $('keep-out').textContent = `${millions(loan.keep)}`;
  $('story').textContent = story();
  fillTable($('rules'), now.rules.map((r) => { const [label, value, limit] = RULES[r.id]; return [label, value(r.value), limit(r.limit), r.ok ? '✓' : '⚠']; }));
  $('rules').querySelectorAll('tbody tr').forEach((tr, i) => {
    tr.classList.toggle('fail', !now.rules[i].ok);
    tr.lastChild.setAttribute('aria-label', now.rules[i].ok ? 'kept' : 'broken');
  });
  $('paper').replaceChildren(...memo(now, asked));
  $('print').disabled = !now.ok;
  draw();
}
function draw() {
  drawSales();
  drawParts();
  drawLives();
}

const set = (change) => { loan = { ...loan, ...change }; show(); };
$('amount').addEventListener('input', (e) => set({ amount: +e.target.value }));
$('years').addEventListener('input', (e) => set({ years: +e.target.value }));
$('price').addEventListener('input', (e) => set({ rate: +(e.target.value / 100).toFixed(4) }));
$('keep').addEventListener('input', (e) => set({ keep: +e.target.value }));
$('reset').addEventListener('click', () => set(ASKED));
$('print').addEventListener('click', () => print());

const WORKS = [{ ...ASKED, years: 10, keep: 1900 }, { ...ASKED, amount: 4500 }, { ...ASKED, years: 10, rate: 0.055, keep: 2500 }];
let turn = 0;
$('solve').addEventListener('click', () => set(WORKS[turn++ % WORKS.length]));

const DEALS = [['As it asked', {}], ['Ten years instead of seven', { years: 10 }], ['Ten years at 6.5%', { years: 10, rate: 0.065 }], ['Ten years, holding $2.5m of cash', { years: 10, keep: 2500 }]];
fillTable($('ways'), DEALS.map(([label, change]) => {
  const s = study({ ...ASKED, ...change });
  const bad = s.rules.filter((r) => !r.ok).length;
  return [label, percent(s.room, 1), percent(s.risk.chance, 2), percent(s.risk.lost, 0), percent(s.price.needed, 2), bad ? `⚠ breaks ${bad}` : '✓ all six'];
}));
show();
onResize($('program'), draw);
