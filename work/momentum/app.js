import results from '../../ballast/results.js';
import { barChart, fillTable, lineChart, onResize, percent } from '../../js/charts.js';

const $ = (id) => document.getElementById(id);
const [LIVE, MUTED] = ['#22a9d0', '#4a5063'];
const at = results.costs.indexOf(results.cost);
const { momentum, equal } = results.methods;
const signed = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`;

const years = momentum.growth[at].map((_, i) => results.years[0] + i);
const ratio = years.map((_, i) => momentum.growth[at][i] / equal.growth[at][i]);
const leads = results.costs.map((cost, i) => ({ cost, lead: momentum.scores[i][2] - equal.scores[i][2] }));

const SAYS = [['Return a year', (v) => percent(v, 1)], ['Volatility', (v) => percent(v, 1)], ['Sharpe ratio', (v) => v.toFixed(2)], ['Worst fall', (v) => percent(v, 0)]];
fillTable($('split'), SAYS.map(([label, say], i) => [label, ...[results.before, results.after].flatMap((then) => [say(then.momentum[i]), say(then.equal[i])])]));

function draw() {
  lineChart($('ratio'), {
    height: 260, left: 40, xs: years,
    x: { domain: results.years, ticks: [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020], format: String },
    y: { domain: [0, 14], ticks: [0, 2, 4, 6, 8, 10, 12, 14], format: (v) => `$${v}` },
    series: [{ color: LIVE, values: ratio }],
    marker: { x: results.published, label: 'published, 1999' },
    tooltip: (i) => ({ title: `End of ${years[i]}`, rows: [{ value: `$${ratio[i].toFixed(2)}`, name: 'for each $1 of the even split' }] }),
  });
  barChart($('cost'), {
    rows: leads.map(({ cost, lead }) => ({ label: cost ? `${percent(cost, 2)} a trade` : 'Free', value: lead, selected: cost === results.cost })),
    domain: [-0.1, 0.25], ticks: [-0.1, 0, 0.1, 0.2], height: 210, format: (v) => (v ? signed(v) : '0'), valueFormat: signed, color: LIVE, muted: MUTED,
    onPick: () => {},
    tooltip: (i) => ({ title: leads[i].cost ? `${percent(leads[i].cost, 2)} a trade` : 'Free trades', rows: [{ value: momentum.scores[i][2].toFixed(2), name: 'momentum' }, { value: equal.scores[i][2].toFixed(2), name: 'even split' }] }),
  });
}
draw();
onResize($('ratio'), draw);
