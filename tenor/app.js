import { barChart, fillTable, niceDomain, onResize, percent } from '../js/charts.js';
import { after, CURVE, judge, LIMITS, MOVES, plans, POSITIONS, START, TIER1 } from './bank.js';
import { incomeChange, PREPAY, SCENARIOS, shocked, worth } from './engine.js';
import { memo } from './memo.js';

const $ = (id) => document.getElementById(id);
const [LIVE, MUTED] = ['#22a9d0', '#4a5063'];
const owes = ({ type, side }) => type === 'deposits' || side === 'liability';
const dollars = (x, signed) => `${x < 0 ? '−' : signed && x > 0 ? '+' : ''}$${Math.abs(x / 1e6).toFixed(1)}m`;
const name = (s) => s[0].toUpperCase() + s.slice(1);
const lower = (s) => (/^Swap/.test(s) ? 'the swap' : /^(Home Loan|Treasury)/.test(s) ? `the ${s}` : s[0].toLowerCase() + s.slice(1));

/** Each shock, said plainly. */
const PLAIN = {
  'parallel up': 'every rate rises two points', 'parallel down': 'every rate falls two points', steepener: 'short rates fall and long ones rise',
  flattener: 'short rates rise and long ones fall', 'short up': 'short rates rise three points', 'short down': 'short rates fall three points',
};
const MOVE = { '-0.02': 'Down 2 points', '-0.01': 'Down 1 point', 0.01: 'Up 1 point', 0.02: 'Up 2 points' };

let plan = { ...START };
let pick = 'parallel up'; // a shock, or one of the moves in rates
let bank;
let now;

const tiles = Object.fromEntries([...document.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
const worstOf = (value) => SCENARIOS.reduce((a, b) => (value[b] < value[a] ? b : a));

function story() {
  const shock = worstOf(now.value);
  const hurts = `${percent(-now.worst, 1)} of the bank's capital if ${PLAIN[shock]}`;
  const down = now.earnings[0] === now.least;
  if (now.ok.value && now.ok.income) return `Both limits kept. The worst it can lose is ${hurts}, and a two-point ${down ? 'fall' : 'rise'} in rates takes ${percent(-now.least, 1)} off a year's income. The memo is ready.`;
  const income = `a two-point ${down ? 'fall' : 'rise'} in rates would take ${percent(-now.least, 1)} off a year's income, and the limit is 10%`;
  if (now.ok.value) return `Value is safe now, but ${income}.`;
  const value = `it would lose ${hurts}. The limit is 15%`;
  const first = JSON.stringify(plan) === JSON.stringify(START) ? 'As it stands' : now.ok.income ? 'Income is safe, but' : 'Not there yet:';
  return `${first}${first === 'As it stands' ? ',' : ''} ${value}.${now.ok.income ? '' : ` And ${income}.`}`;
}

const VALUE = niceDomain(-0.45, 0.45, 5);
const INCOME = niceDomain(-0.2, 0.2, 4);

function drawBars() {
  const chosen = (key) => { pick = key; drawBars(); drawParts(); };
  barChart($('value'), {
    rows: SCENARIOS.map((s) => ({ label: name(s), value: now.value[s], warn: now.value[s] < -LIMITS.value, selected: s === pick })),
    ...VALUE, format: (v) => percent(v, 0), valueFormat: (v) => percent(v, 1, true), color: LIVE, muted: MUTED,
    threshold: { value: -LIMITS.value, label: '−15% limit' },
    onPick: (i) => chosen(SCENARIOS[i]),
    tooltip: (i) => ({ title: name(PLAIN[SCENARIOS[i]]), rows: [{ value: dollars(now.value[SCENARIOS[i]] * TIER1, true), name: 'value' }, { value: percent(now.value[SCENARIOS[i]], 1, true), name: 'of Tier 1 capital' }] }),
  });
  barChart($('income'), {
    rows: MOVES.map((m, i) => ({ label: MOVE[m], value: now.earnings[i], warn: now.earnings[i] < -LIMITS.income, selected: m === pick })),
    ...INCOME, format: (v) => percent(v, 0), valueFormat: (v) => percent(v, 1, true), color: LIVE, muted: MUTED,
    threshold: { value: -LIMITS.income, label: '−10% limit' },
    onPick: (i) => chosen(MOVES[i]),
    tooltip: (i) => ({ title: `Every rate ${MOVE[MOVES[i]].toLowerCase()}`, rows: [{ value: dollars(now.earnings[i] * now.earns, true), name: "on a year's income" }] }),
  });
}

/** What one position adds to, or takes off, the bank in the shock that's picked. */
function part(p) {
  const sign = owes(p) ? -1 : 1;
  if (typeof pick === 'number') return incomeChange([p], pick);
  return sign * (worth(p, shocked(CURVE, pick), PREPAY[pick]) - worth(p, CURVE));
}

function drawParts() {
  const rows = bank.map((p) => ({ ...p, change: part(p) }));
  const shown = rows.filter((r) => Math.abs(r.change) >= 5e4).sort((a, b) => a.change - b.change);
  const total = rows.reduce((sum, r) => sum + r.change, 0);
  const move = typeof pick === 'number';
  $('parts-title').textContent = move ? `Change in a year's income if every rate goes ${MOVE[pick].toLowerCase()}, by where it comes from` : `Change in value if ${PLAIN[pick]}, by where it comes from`;
  const [least, most] = [shown[0], shown.at(-1)];
  $('source-about').textContent = [`${move ? `Rates ${MOVE[pick].toLowerCase()}` : name(pick)}: ${dollars(total, true)} altogether.`,
    least.change < 0 && `The most harm comes from ${lower(least.name)}, at ${dollars(least.change, true)}.`,
    most.change > 0 && `The most help comes from ${lower(most.name)}, at ${dollars(most.change, true)}.`].filter(Boolean).join(' ');
  const reach = Math.max(...shown.map((r) => Math.abs(r.change))) * 1.3;
  barChart($('parts'), {
    rows: shown.map((r) => ({ label: r.name, value: r.change, selected: true })),
    ...niceDomain(-reach, reach, 4), height: 60 + shown.length * 30, left: 210, format: (v) => dollars(v).replace('.0m', 'm'), valueFormat: (v) => dollars(v, true), color: LIVE, muted: MUTED,
    onPick: () => {},
    tooltip: (i) => ({ title: shown[i].name, rows: [{ value: dollars(shown[i].change, true), name: owes(shown[i]) ? 'on what it owes' : 'on what it owns' }] }),
  });
  fillTable($('parts-table'), rows.map((r) => [r.name, dollars(owes(r) ? -r.balance : r.balance), percent(r.rate, 2), dollars(r.change, true)]));
}

function show() {
  bank = after(plan);
  now = judge(bank);
  const kept = now.ok.value && now.ok.income;
  $('swap').value = plan.swap / 1e6;
  $('sold').value = plan.sold / 1e6;
  $('swap-out').textContent = `$${plan.swap / 1e6}m`;
  $('sold-out').textContent = `$${plan.sold / 1e6}m`;
  for (const b of document.querySelectorAll('[data-length]')) b.setAttribute('aria-pressed', String(+b.dataset.length === plan.length));
  for (const b of document.querySelectorAll('[data-borrow]')) b.setAttribute('aria-pressed', String(+b.dataset.borrow === plan.borrow));
  $('story').textContent = story();
  tiles.worst.textContent = percent(now.worst, 1);
  tiles.least.textContent = percent(now.least, 1);
  tiles.earns.textContent = dollars(now.earns);
  const cost = now.earns - before.earns;
  tiles.cost.textContent = Math.abs(cost) < 5e3 ? 'the same as before' : `${dollars(Math.abs(cost)).replace('.0m', 'm')} ${cost < 0 ? 'less' : 'more'} than before`;
  tiles.ok.textContent = kept ? '✓ Kept' : '⚠ Broken';
  tiles.ok.classList.toggle('fail', !kept);
  $('paper').replaceChildren(...memo(plan, before, now));
  $('print').disabled = !kept;
  drawBars();
  drawParts();
}

const set = (change) => { plan = { ...plan, ...change }; show(); };
$('swap').addEventListener('input', (e) => set({ swap: e.target.value * 1e6 }));
$('sold').addEventListener('input', (e) => set({ sold: e.target.value * 1e6 }));
for (const b of document.querySelectorAll('[data-length]')) b.addEventListener('click', () => set({ length: +b.dataset.length }));
for (const b of document.querySelectorAll('[data-borrow]')) b.addEventListener('click', () => set({ borrow: +b.dataset.borrow }));
$('reset').addEventListener('click', () => set(START));
$('print').addEventListener('click', () => print());

let good;
let turn = 0;
$('solve').addEventListener('click', () => {
  good ??= [...plans()].filter((p) => p.borrow === 10 && p.length === 10 && p.swap && ((j) => j.ok.value && j.ok.income)(judge(after(p))));
  set(good[turn++ % good.length]);
});

const before = judge(POSITIONS);
const ALONE = [
  ['Nothing', {}], ['Sell all $200m of the bonds', { sold: 200e6 }], ['Swap $200m for 2 years', { swap: 200e6, length: 2 }], ['Swap $200m for 5 years', { swap: 200e6, length: 5 }],
  ['Swap $200m for 10 years', { swap: 200e6, length: 10 }], ['Swap $300m for 10 years', { swap: 300e6, length: 10 }], ['Borrow for 5 years', { borrow: 5 }], ['Borrow for 10 years', { borrow: 10 }],
];
fillTable($('alone'), ALONE.map(([label, change]) => {
  const j = judge(after({ ...START, ...change }));
  return [label, `${percent(j.worst, 1)}${j.ok.value ? ' ✓' : ''}`, name(worstOf(j.value)), `${percent(j.earnings[0], 1)}${j.ok.income ? ' ✓' : ''}`];
}));
show();
onResize($('program'), () => { drawBars(); drawParts(); });
