// The page: an option to set up, a chart of what it's worth, and 2,000 lives of selling it.
import { fillTable, lineChart, niceDomain, onResize, percent } from '../js/charts.js';
import { early, greeks, hedge, payoff, price, spread, tree } from './engine.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE] = ['#22a9d0', '#9b7bff'];
const RUNS = 2000;
const dollars = (x, signed = false) => `${x < -0.004 ? '−' : signed && x > 0.004 ? '+' : ''}$${Math.abs(x).toFixed(2)}`;
const START = { kind: 'call', spot: 100, strike: 100, months: 6, vol: 20, rate: 4, real: 20, often: 'weekly' };
const OFTEN = [['never', 'Never', () => 0], ['once', 'Once, on day one', () => 1], ['monthly', 'Every month', (t) => Math.round(t * 12)], ['weekly', 'Every week', (t) => Math.round(t * 52)], ['daily', 'Every trading day', (t) => Math.round(t * 252)]];

let set = { ...START };
const deal = () => ({ kind: set.kind, spot: set.spot, strike: set.strike, t: set.months / 12, vol: set.vol / 100, rate: set.rate / 100 });

function story(d, cost) {
  const call = d.kind === 'call';
  const now = payoff(d, d.spot);
  const even = call ? d.strike + cost : d.strike - cost;
  const using = now ? `Used today it would make ${dollars(now)}` : 'Used today it would make nothing';
  return `The right to ${call ? 'buy' : 'sell'} at $${d.strike} costs ${dollars(cost)}. ${using}, and the rest is the price of what might happen. To come out ahead, the stock has to end ${call ? 'above' : 'below'} ${dollars(even)}.`;
}

function drawWorth(d) {
  const spots = Array.from({ length: 111 }, (_, i) => 40 + i);
  const today = spots.map((spot) => price({ ...d, spot }));
  const end = spots.map((spot) => payoff(d, spot));
  lineChart($('worth'), {
    height: 300, left: 44, xs: spots,
    x: { domain: [40, 150], ticks: [50, 75, 100, 125, 150], format: (v) => `$${v}`, title: '' },
    y: { ...niceDomain(0, Math.max(20, ...today), 5), format: (v) => `$${v}` },
    series: [{ color: REFERENCE, values: end }, { color: LIVE, values: today }],
    points: [{ x: d.spot, y: price(d), color: LIVE }],
    tooltip: (i) => ({ title: `Stock at $${spots[i]}`, rows: [{ color: LIVE, value: dollars(today[i]), name: 'today' }, { color: REFERENCE, value: dollars(end[i]), name: 'on its last day' }] }),
  });
}

function drawTree(d, cost) {
  const rows = [1, 2, 5, 10, 50, 200, 1000].flatMap((steps) => {
    try { return [[steps.toLocaleString('en-US'), dollars(tree(d, steps)), dollars(tree(d, steps) - cost, true), dollars(tree(d, steps, true))]]; } catch { return []; }
  });
  fillTable($('tree'), [...rows, ['The formula', dollars(cost), '', 'it has no answer']]);
}

/** The share of lives that end in each strip of profit. Both ends take in everything beyond them. */
function shares(lives, low, width, count) {
  const bins = new Array(count).fill(0);
  for (const v of lives) bins[Math.min(count - 1, Math.max(0, Math.floor((v - low) / width)))] += 1 / lives.length;
  return bins;
}

function drawLives(d, cost) {
  const often = OFTEN.find(([id]) => id === set.often);
  const [lives, bare] = [often[2](d.t), 0].map((times) => hedge(d, { real: set.real / 100, times, runs: RUNS }));
  const [mine, theirs] = [spread(lives), spread(bare)];
  const high = Math.ceil(cost * 1.2) + 1;
  const low = -2 * high;
  const [count, width] = [45, (high - low) / 45];
  const xs = Array.from({ length: count }, (_, i) => low + i * width);
  const [a, b] = [lives, bare].map((v) => shares(v, low, width, count));
  const between = (i) => (i === 0 ? `${dollars(xs[1])} or worse` : i === count - 1 ? `${dollars(xs[i], true)} or better` : `${dollars(xs[i], true)} to ${dollars(xs[i] + width, true)}`);
  lineChart($('lives'), {
    height: 280, left: 44, xs,
    x: { domain: [low, high], ticks: niceDomain(low, high, 5).ticks.filter((v) => v >= low && v <= high), format: (v) => dollars(v).replace('.00', ''), title: 'profit' },
    y: { ...niceDomain(0, Math.max(0.1, ...a, ...b), 4), format: (v) => percent(v, 0) },
    marker: { x: 0, label: 'even' },
    series: [{ color: REFERENCE, values: b, step: true }, { color: LIVE, values: a, step: true }],
    tooltip: (i) => ({ title: between(i), rows: [{ color: LIVE, value: percent(a[i], 1), name: often[1].toLowerCase() }, { color: REFERENCE, value: percent(b[i], 1), name: 'never hedged' }] }),
  });
  $('average').textContent = dollars(mine.average, true);
  $('average-note').textContent = `give or take ${dollars(2 * mine.error)}`;
  $('miss').textContent = dollars(mine.deviation);
  $('miss-note').textContent = `${dollars(theirs.deviation)} if you never hedge`;
  $('bad').textContent = dollars(mine.bad, true);
  $('bad-note').textContent = `${dollars(theirs.bad, true)} if you never hedge`;
  const fair = (cost - price({ ...d, vol: set.real / 100 })) * Math.exp(d.rate * d.t);
  $('sell-about').textContent = set.real === set.vol
    ? `You sold it as if the stock moves ${set.vol}% a year, and it does. So on average you end up even, whatever you do. Move the slider to be wrong about it.`
    : `You sold it as if the stock moves ${set.vol}% a year, and it really moves ${set.real}%. That's worth ${dollars(Math.abs(fair))} to ${fair > 0 ? 'you' : 'whoever bought it'} on average. Hedging can't change that, only how sure it is.`;
}

function show() {
  const d = deal();
  const cost = price(d);
  const g = greeks(d);
  for (const id of ['spot', 'strike', 'months', 'vol', 'rate', 'real']) $(id).value = set[id];
  $('spot-out').textContent = `$${set.spot}`;
  $('strike-out').textContent = `$${set.strike}`;
  $('months-out').textContent = set.months === 1 ? '1 month' : `${set.months} months`;
  $('vol-out').textContent = `${set.vol}%`;
  $('rate-out').textContent = `${set.rate}%`;
  $('real-out').textContent = `${set.real}%`;
  for (const kind of ['call', 'put']) $(kind).setAttribute('aria-pressed', String(set.kind === kind));
  for (const chip of $('often').children) chip.setAttribute('aria-pressed', String(chip.dataset.id === set.often));
  $('story').textContent = story(d, cost);
  $('cost').textContent = dollars(cost);
  $('cost-note').textContent = `${percent(cost / d.spot, 1)} of the stock's price`;
  $('delta').textContent = dollars(g.delta, true);
  $('delta-note').textContent = `delta: ${Math.abs(g.delta).toFixed(2)} shares cancel it out`;
  $('theta').textContent = dollars(g.theta / 365, true);
  $('theta-note').textContent = 'theta, with nothing else changing';
  $('vega').textContent = dollars(g.vega / 100, true);
  $('vega-note').textContent = `vega: at ${set.vol + 1}% a year, not ${set.vol}%`;
  const more = early(d);
  $('early').textContent = dollars(cost + more);
  $('early-note').textContent = more >= 0.005 ? `${dollars(more)} more` : d.kind === 'call' || !d.rate ? "no more: it's never worth using early" : 'less than a cent more';
  drawWorth(d);
  drawTree(d, cost);
  drawLives(d, cost);
}

let queued = false;
const change = (some) => {
  set = { ...set, ...some };
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; show(); });
};
for (const [id, name] of OFTEN) {
  const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: name });
  chip.dataset.id = id;
  chip.addEventListener('click', () => change({ often: id }));
  $('often').append(chip);
}
for (const id of ['spot', 'strike', 'months', 'rate', 'real']) $(id).addEventListener('input', (e) => change({ [id]: +e.target.value }));
$('vol').addEventListener('input', (e) => change({ vol: +e.target.value, real: +e.target.value }));
for (const kind of ['call', 'put']) $(kind).addEventListener('click', () => change({ kind }));
$('reset').addEventListener('click', () => change(START));
show();
onResize($('worth'), show);
