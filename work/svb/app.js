import { fillTable, lineChart, onResize, percent } from '../../js/charts.js';
import { EQUITY, FILED, hedged, QUARTERS, replay, shock } from './filed.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE] = ['#22a9d0', '#9b7bff'];
const billions = (x) => `$${(x / 1000).toFixed(1)}bn`;
const NAMES = QUARTERS.map((q) => new Date(q.end).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }));

const LIVES = Array.from({ length: 17 }, (_, i) => 1 + i / 4); // whole months, or the line wobbles
const bare = LIVES.map((life) => shock(life) / FILED.equity);
const each = hedged(1000) / FILED.equity; // what $1bn of the swap saves, as a share of equity
let stay = 3;
let swap = 0;

function show() {
  const i = (stay - 1) * 4;
  const [before, after] = [bare[i], bare[i] + swap * each];
  const loss = (x) => (x < 0 ? `takes ${billions(-x * FILED.equity)} off what the bank is worth, ${percent(-x, 0)} of its equity` : `adds ${billions(x * FILED.equity)}`);
  $('story').textContent = `If its deposits stay ${stay} year${stay === 1 ? '' : 's'} on average, two points on every rate ${loss(before)}.${swap ? ` With a $${swap}bn swap, it ${loss(after)}.` : ''}`;
  $('stay').value = stay;
  $('swap').value = swap;
  $('stay-out').textContent = `${stay} years`;
  $('swap-out').textContent = `$${swap}bn`;
  $('hedge-it').textContent = swap ? 'Take the swap away' : 'Add a $20bn swap';
  for (const b of document.querySelectorAll('[data-stay]')) b.setAttribute('aria-pressed', String(+b.dataset.stay === stay));
  const with_ = bare.map((v) => v + swap * each);
  lineChart($('life'), {
    height: 320, left: 46, xs: LIVES,
    x: { domain: [1, 5], ticks: [1, 2, 3, 4, 5], format: String, title: 'years a deposit stays, on average' },
    y: { domain: [-0.8, 0.4], ticks: [-0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4], format: (v) => percent(v, 0) },
    series: [{ color: REFERENCE, values: bare }, { color: LIVE, values: with_ }],
    points: [{ x: stay, y: after, color: LIVE }],
    hline: { y: -0.15, label: "Basel's line, −15%", start: true },
    tooltip: (k) => ({ title: `${LIVES[k]} years`, rows: [{ color: LIVE, value: percent(with_[k], 0), name: 'with the swap' }, { color: REFERENCE, value: percent(bare[k], 0), name: 'as it was' }] }),
  });
}

const quarters = { domain: [0, 4], ticks: [0, 1, 2, 3, 4], format: (i) => NAMES[i] };
const reported = QUARTERS.map((q) => q.heldWorth / q.held - 1);
const model = replay();
const hole = QUARTERS.map((q) => q.held - q.heldWorth);

function drawRest() {
  lineChart($('replay'), {
    height: 280, left: 46, xs: [0, 1, 2, 3, 4], x: quarters,
    y: { domain: [-0.2, 0], ticks: [-0.2, -0.15, -0.1, -0.05, 0], format: (v) => percent(v, 0) },
    series: [{ color: REFERENCE, values: reported }, { color: LIVE, values: model }],
    tooltip: (i) => ({ title: `End of ${NAMES[i]}`, rows: [{ color: LIVE, value: percent(model[i], 1), name: 'the model' }, { color: REFERENCE, value: percent(reported[i], 1), name: 'reported' }] }),
  });
  lineChart($('gap'), {
    height: 280, left: 46, xs: [0, 1, 2, 3, 4], x: quarters,
    y: { domain: [0, 20000], ticks: [0, 5000, 10000, 15000, 20000], format: (v) => `$${v / 1000}bn` },
    series: [{ color: REFERENCE, values: EQUITY }, { color: LIVE, values: hole }],
    tooltip: (i) => ({ title: `End of ${NAMES[i]}`, rows: [{ color: REFERENCE, value: billions(EQUITY[i]), name: 'equity' }, { color: LIVE, value: billions(hole[i]), name: 'loss in the notes' }] }),
  });
}

fillTable($('replay-table'), QUARTERS.map((q, i) => [NAMES[i], billions(q.held), billions(q.heldWorth), percent(reported[i], 1), percent(model[i], 1)]));
fillTable($('gap-table'), QUARTERS.map((q, i) => [NAMES[i], billions(EQUITY[i]), billions(hole[i]), percent(hole[i] / EQUITY[i], 0)]));
$('stay').addEventListener('input', (e) => { stay = +e.target.value; show(); });
$('swap').addEventListener('input', (e) => { swap = +e.target.value; show(); });
$('hedge-it').addEventListener('click', () => { swap = swap ? 0 : 20; show(); });
for (const b of document.querySelectorAll('[data-stay]')) b.addEventListener('click', () => { stay = +b.dataset.stay; show(); });
show();
drawRest();
onResize($('deposits'), () => { show(); drawRest(); });
