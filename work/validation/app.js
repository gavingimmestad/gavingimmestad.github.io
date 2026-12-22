import { barChart, fillTable, lineChart, niceDomain, onResize, percent } from '../../js/charts.js';
import results from './results.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE, THIRD, MUTED] = ['#22a9d0', '#9b7bff', '#e0518f', '#4a5063'];
const name = (s) => s[0].toUpperCase() + s.slice(1);
/** What each change is called on the page. */
const CHANGES = {
  'as built': 'As built', 'losses worse in bad years': 'Less back in bad years', 'fatter tails': 'Fatter tails', 'every default chance up a quarter': 'Every chance of failing up a quarter',
  'sectors half as linked': 'Industries half as linked', 'sectors in lockstep': 'Industries in lockstep', 'mortgages as linked as they really were': 'Mortgages as linked as they really were',
};

fillTable($('benchmark'), results.benchmark.map(({ together, model, exact }) => [
  together === 0 ? 'Not at all' : together === 1 ? 'In lockstep' : `${together}${together === 0.5 ? ', as built' : ''}`,
  ...[1, 2].flatMap((i) => [model[i].toFixed(1), exact[i].toFixed(1), percent(model[i] / exact[i] - 1, 1, true)]),
]));

fillTable($('outcome-table'), results.outcomes.map((o) => [name(o.name), String(o.years), percent(o.average, 2),
  String(o.over95), (o.years * 0.05).toFixed(1), String(o.over99), (o.years * 0.01).toFixed(1), o.assumed.toFixed(2), o.implied.toFixed(2)]));

let kind = 0;
const chips = results.outcomes.map((o, i) => {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.textContent = name(o.name);
  chip.addEventListener('click', () => { kind = i; draw(); });
  return chip;
});
$('kinds').append(...chips);

function draw() {
  const o = results.outcomes[kind];
  const years = o.line.map((_, i) => o.from + i);
  const last = years.at(-1);
  const [twenty, hundred] = o.limits.map((limit) => years.map(() => limit));
  chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(i === kind)));
  $('history-title').textContent = `${name(o.name)}: losses each year, as a share of what was lent`;
  lineChart($('history'), {
    height: 290, left: 44, xs: years,
    x: { domain: [o.from, last], ticks: years.filter((y) => y % 5 === 0), format: String },
    y: { ...niceDomain(Math.min(0, ...o.line), Math.max(...o.line, o.limits[1]), 5), format: (v) => `${v}%`.replace('-', '−') },
    series: [{ color: REFERENCE, values: twenty }, { color: THIRD, values: hundred }, { color: LIVE, values: o.line }],
    tooltip: (i) => ({ title: String(years[i]), rows: [{ color: LIVE, value: `${o.line[i].toFixed(2)}%`, name: 'written off' }, { color: REFERENCE, value: `${o.limits[0].toFixed(2)}%`, name: 'one in 20' }, { color: THIRD, value: `${o.limits[1].toFixed(2)}%`, name: 'one in 100' }] }),
  });
  const [built, ...changed] = results.changes;
  const rows = [built, ...changed.sort((a, b) => a.loss[1] - b.loss[1])];
  barChart($('changes'), {
    rows: rows.map((r) => ({ label: CHANGES[r.name], value: r.loss[1], selected: r === built })),
    domain: [0, 100], ticks: [0, 25, 50, 75, 100], height: 290, left: 290, format: (v) => `$${v}m`, valueFormat: (v) => `$${v.toFixed(1)}m`, color: LIVE, muted: MUTED,
    threshold: { value: built.loss[1], label: '', className: 'marker' },
    onPick: () => {},
    tooltip: (i) => ({ title: CHANGES[rows[i].name], rows: [{ value: percent(rows[i].loss[1] / built.loss[1] - 1, 0, true), name: 'against as built' }, { value: `$${rows[i].loss[0].toFixed(1)}m`, name: 'average loss' }] }),
  });
}
onResize($('history'), draw);
draw();
