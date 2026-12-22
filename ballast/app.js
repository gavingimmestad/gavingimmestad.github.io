import { barChart, fillTable, hideTip, lineChart, percent } from '../js/charts.js';
import { byYear, grouping, growth, learn, madeUp, maximumSharpe, METHODS, score, trueSharpe, truth } from './engine.js';
import market from './market.js';
import results from './results.js';
import { brightness, HeatMap, luckChart } from './view.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const [LIVE, EVEN, TOLD, MUTED] = ['#22a9d0', '#9b7bff', '#e0518f', '#4a5063'];
const real = truth(market);
const { names } = market;
const n = names.length;
const order = grouping(real.cov, n); // what moves together sits together
const [FIRST, LAST] = results.years;
const COLUMNS = LAST - FIRST + 1;
const named = Object.fromEntries(METHODS.map((m) => [m.id, m]));
const signed = (x, places = 2) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(places)}`;
const dollars = (v) => `$${v < 100 ? v.toFixed(2) : Math.round(v).toLocaleString('en-US')}`;

const ABOUT = {
  equal: "A thirtieth in each industry, every month. There's nothing to estimate, so there's nothing to get wrong.",
  inverse: 'Less in whatever has swung about the most.',
  parity: 'Every industry brings the same share of the risk, once you count what moves together.',
  hrp: 'Sorts the industries into families that move together, then shares the risk out between families before sharing it inside them.',
  variance: 'The calmest mix the last ten years would have allowed. It piles into a few dull industries.',
  sharpe: 'The textbook answer: the best return for the risk, if the future were like the last ten years.',
  momentum: 'The six industries that grew the most over the last year, and nothing else.',
};

// ---- what's on show: a method, in real history or in a made-up market ----------------------
let pick = 'momentum';
let cost = results.costs.indexOf(results.cost);
let seed = 0; // 0 is real history
let dealt = 0; // made-up markets so far
let made; // the made-up market on show
let runs = {}; // what each method did in it

/** The real history was worked out beforehand, by tools/ballast.mjs. */
const recorded = Object.fromEntries(METHODS.map(({ id }) => {
  const { held, growth: grown, scores, traded } = results.methods[id];
  return [id, {
    held: Array.from({ length: COLUMNS }, (_, c) => Array.from({ length: n }, (_, i) => parseInt(held.slice(2 * (c * n + i), 2 * (c * n + i) + 2), 36) / 1000)),
    growth: () => grown[cost],
    score: () => { const [annual, volatility, sharpe, worst] = scores[cost]; return { annual, volatility, sharpe, worst, traded }; },
  }];
}));

const live = (years) => ({
  held: years.map((y) => y.held),
  growth: () => growth(years, results.costs[cost]),
  score: () => score(years.flatMap((y) => y.steps), made.cash, results.costs[cost]),
});
const options = (id) => ({ method: id, history: named[id].history[named[id].usual] });
const run = (id) => (seed ? runs[id] : recorded[id]);

const map = new HeatMap($('holdings'), { rows: n, columns: COLUMNS, names: order.map((i) => names[i]) });
const year = (c) => (seed ? `Year ${c + 1}` : String(FIRST + c));
map.listen($('holdings').parentElement, (r, c) => ({
  title: `${names[order[r]]}, ${seed ? `year ${c + 1}` : FIRST + c}`,
  rows: [{ value: percent(shown[c][order[r]], 1), name: 'of the money, on average' }],
}));

let shown = []; // the years drawn so far
let job = 0;

/** Draws the chosen method a year at a time, working the years out as it goes if the market is a made-up one. */
function sweep() {
  const mine = ++job;
  const done = run(pick);
  const years = done ? null : [];
  const columns = done ? done.held.values() : byYear(made, options(pick));
  shown = [];
  map.cells = [];
  map.over = null;
  hideTip($('holdings').parentElement);
  if (done) report();
  const began = performance.now();
  const frame = () => {
    if (mine !== job) return;
    const now = performance.now();
    const due = ((now - began) / 700) * COLUMNS; // the whole sweep takes 0.7 s, or as long as the working out does
    while (reduceMotion || (shown.length <= due && performance.now() < now + 8)) {
      const { value, done: over } = columns.next();
      if (over) {
        if (years) { runs[pick] = live(years); report(); }
        map.draw();
        return;
      }
      years?.push(value);
      const held = value.held ?? value;
      shown.push(held);
      map.cells.push(order.map((i) => brightness(held[i])));
    }
    map.draw();
    requestAnimationFrame(frame);
  };
  frame();
}

const tiles = Object.fromEntries([...document.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
const FACTS = {
  annual: (s) => percent(s.annual, 1), volatility: (s) => percent(s.volatility, 1), sharpe: (s) => s.sharpe.toFixed(2),
  worst: (s) => percent(s.worst, 0), traded: (s) => `${s.traded.toFixed(1)}×`,
};

function report() {
  const [mine, even] = [run(pick).score(), run('equal').score()];
  for (const [key, show] of Object.entries(FACTS)) {
    tiles[key].textContent = show(mine);
    tiles[key].nextElementSibling.textContent = pick === 'equal' ? 'the one to beat' : `equal weights ${show(even)}`;
  }
  $('story').textContent = `${ABOUT[pick]} ${seed ? 'In this made-up market it' : 'It'} made ${percent(mine.annual, 1)} a year${pick === 'equal' ? '.' : `, against ${percent(even.annual, 1)} for equal weights.`}`;
  drawGrowth();
}

const DECADES = [10, 20, 30, 40, 50, 60, 70, 80];
const YEARS = [FIRST + 0.5, ...Array.from({ length: COLUMNS - 1 }, (_, c) => FIRST + c + 1), LAST + 10 / 12];
function drawGrowth() {
  if (!run(pick)) return;
  const lines = (pick === 'equal' ? ['equal'] : ['equal', pick]).map((id) => ({ id, money: [1, ...run(id).growth()] }));
  const logs = lines.map(({ id, money }) => ({ color: id === 'equal' ? EVEN : LIVE, values: money.map(Math.log10) }));
  const all = logs.flatMap((l) => l.values);
  const top = Math.max(1, Math.ceil(Math.max(...all)));
  lineChart(document.querySelector('.growth'), {
    height: 230, left: map.box.left, xs: YEARS,
    x: { domain: [FIRST, LAST + 1], ticks: DECADES.map((k) => (seed ? FIRST + k : 1940 + k)), format: (y) => (seed ? (y === FIRST + 10 ? 'year 10' : y - FIRST) : y) },
    y: { domain: [Math.min(-0.08, ...all), top], ticks: Array.from({ length: top + 1 }, (_, k) => k), format: (v) => `$${(10 ** v).toLocaleString('en-US')}` },
    series: logs,
    tooltip: (i) => ({ title: i ? `End of ${year(i - 1).toLowerCase()}` : 'The start', rows: lines.map(({ id, money }) => ({ color: id === 'equal' ? EVEN : LIVE, value: dollars(money[i]), name: named[id].name.toLowerCase() })).reverse() }),
  });
  document.querySelector('.growth-name').hidden = pick === 'equal';
  document.querySelector('.growth-name').lastChild.textContent = named[pick].name;
}

// ---- controls -------------------------------------------------------------------------------
const buttons = METHODS.map(({ id, name }) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.textContent = name;
  button.addEventListener('click', () => choose(id));
  $('methods').append(button);
  return button;
});

function choose(id) {
  pick = id;
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(METHODS[i].id === id)));
  sweep();
  drawScores();
}

function goTo(next) {
  seed = next;
  runs = {};
  if (seed) {
    made = madeUp(real, seed);
    runs.equal = live([...byYear(made, options('equal'))]);
  }
  $('real').setAttribute('aria-pressed', String(!seed));
  $('made').setAttribute('aria-pressed', String(!!seed));
  $('made').textContent = seed ? 'Another made-up market' : 'A made-up market';
  sweep();
}
$('real').addEventListener('click', () => goTo(0));
$('made').addEventListener('click', () => goTo(++dealt));
$('cost').addEventListener('input', () => {
  cost = Number($('cost').value);
  $('cost-out').textContent = percent(results.costs[cost], 2);
  if (run(pick)) report();
  drawScores();
});

// ---- every method side by side, in real history --------------------------------------------
const sharpe = (id) => recorded[id].score().sharpe;
function drawScores() {
  barChart(document.querySelector('.scores'), {
    rows: METHODS.map(({ id, name }) => ({ label: name, value: sharpe(id), selected: id === pick })),
    domain: [0, 0.82], ticks: [0, 0.2, 0.4, 0.6, 0.8], height: 330, left: 170, color: LIVE, muted: MUTED,
    format: (v) => v.toFixed(1), valueFormat: (v) => v.toFixed(2),
    threshold: { value: sharpe('equal'), label: 'equal weights', className: 'even' },
    tooltip: (k) => { const s = recorded[METHODS[k].id].score(); return { title: METHODS[k].name, rows: [
      { value: percent(s.annual, 1), name: 'a year' }, { value: percent(s.volatility, 1), name: 'volatility' }, { value: percent(s.worst, 0), name: 'at its worst' }, { value: `${s.traded.toFixed(1)}×`, name: 'traded a year' }] }; },
    onPick: (k) => choose(METHODS[k].id),
  });
  $('scores-cost').textContent = percent(results.costs[cost], 2);
  fillTable($('scores-table'), METHODS.map(({ id, name }) => [name, ...Object.values(FACTS).map((show) => show(recorded[id].score()))]));
}
fillTable($('versions-table'), METHODS.slice(1).map(({ id, name, history }) => [id === 'momentum' ? 'Momentum (1, 3, 6, 12 months)' : name,
  ...history.map((h) => results.versions.find(([method, months]) => method === id && months === h)[4].toFixed(2))]));

// ---- luck ----------------------------------------------------------------------------------
const clever = METHODS.slice(1);
function drawLuck() {
  luckChart(document.querySelector('.luck'), {
    rows: clever.map(({ id, name }) => {
      const l = results.luck[id];
      return { label: name, title: name, real: l.edge, least: l.least, low: l.low, high: l.high, most: l.most, tips: [
        { color: LIVE, value: signed(l.edge), name: 'in real history' }, { value: signed(l.average), name: 'shuffled, on average' },
        { value: `${signed(l.low)} to ${signed(l.high)}`, name: 'the middle 90%' }, { value: `${l.asGood} of ${results.shuffles.toLocaleString('en-US')}`, name: 'did as well as the real one' }] };
    }),
    domain: [-0.26, 0.17], ticks: [-0.2, -0.1, 0, 0.1], format: (t) => (t ? signed(t, 1) : '0'), zero: 'equal weights', color: LIVE, even: EVEN,
  });
}
const oneIn = (p) => (p >= 0.995 ? 'always' : p > 0.5 ? percent(p, 0) : p ? `1 in ${Math.round(1 / p)}` : 'under 1 in 5,000');
fillTable($('luck-table'), clever.map(({ id, name }) => { const l = results.luck[id]; return [name, signed(l.edge), signed(l.average), String(l.asGood), oneIn(l.alone), oneIn(l.among)]; }));

function drawLead() {
  const at = results.costs.indexOf(results.cost);
  const lead = [1, ...results.methods.momentum.growth[at].map((v, c) => v / results.methods.equal.growth[at][c])];
  lineChart(document.querySelector('.lead'), {
    height: 230, xs: YEARS,
    x: { domain: [FIRST, LAST + 1], ticks: DECADES.map((k) => 1940 + k), format: String },
    y: { domain: [Math.log10(0.9), Math.log10(16)], ticks: [1, 2, 4, 8, 16].map(Math.log10), format: (v) => `${Math.round(10 ** v)}×` },
    series: [{ color: LIVE, values: lead.map(Math.log10) }],
    marker: { x: results.published + 0.6, label: `published, ${results.published}` },
    tooltip: (i) => ({ title: i ? `End of ${FIRST + i - 1}` : 'The start', rows: [{ color: LIVE, value: `${lead[i].toFixed(2)}×`, name: 'the money equal weights made' }] }),
  });
}

// ---- how much it takes to learn the averages -----------------------------------------------
const LEARN = [3, 5, 10, 20, 40, 80, 160];
const TRIES = 40;
const learned = LEARN.map(() => []);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function drawLearn() {
  const best = trueSharpe(maximumSharpe(real.cov, n, real.mean), real);
  const even = trueSharpe(new Float64Array(n).fill(1 / n), real);
  const known = learned.filter((tries) => tries.length);
  if (known.length < 2) return;
  const [guessed, told] = ['guessed', 'told'].map((key) => known.map((tries) => mean(tries.map((t) => t[key]))));
  lineChart(document.querySelector('.learn'), {
    height: 290, xs: LEARN.slice(0, known.length),
    x: { log: true, domain: [LEARN[0], LEARN.at(-1)], ticks: LEARN, format: String, title: 'years of returns to learn from' },
    y: { domain: [0.45, 0.75], ticks: [0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75], format: (v) => v.toFixed(2) },
    series: [{ color: EVEN, values: known.map(() => even) }, { color: TOLD, values: told }, { color: LIVE, values: guessed }],
    hline: { y: best, label: `the best there is: ${best.toFixed(2)}`, className: 'marker' },
    tooltip: (i) => ({ title: `${LEARN[i]} years`, rows: [{ color: TOLD, value: told[i].toFixed(2), name: 'told the true averages' }, { color: LIVE, value: guessed[i].toFixed(2), name: 'working them out' }, { color: EVEN, value: even.toFixed(2), name: 'equal weights' }] }),
  });
}
function startLearning() {
  let k = 0;
  const step = () => {
    const until = performance.now() + 10;
    while (k < LEARN.length * TRIES && performance.now() < until) {
      const at = Math.floor(k / TRIES);
      learned[at].push(learn(real, LEARN[at], k++));
    }
    if (k % TRIES === 0 || k === LEARN.length * TRIES) drawLearn();
    if (k < LEARN.length * TRIES) setTimeout(step); else drawLearn();
  };
  step();
}
new IntersectionObserver(([entry], seen) => { if (entry.isIntersecting) { seen.disconnect(); startLearning(); } }, { rootMargin: '300px' }).observe(document.querySelector('.learn'));

// ---- what moves together -------------------------------------------------------------------
const alike = (i, j) => real.cov[i * n + j] / Math.sqrt(real.cov[i * (n + 1)] * real.cov[j * (n + 1)]);
const least = Math.min(...market.correlation);
const grid = new HeatMap($('matrix'), { rows: n, columns: n });
let rows = order;
function drawMatrix() {
  grid.names = rows.map((i) => names[i]);
  grid.cells = rows.map((j) => rows.map((i) => (i === j ? 1 : (alike(i, j) - least) / (0.95 - least))));
  grid.draw();
  $('listed').setAttribute('aria-pressed', String(rows !== order));
  $('grouped').setAttribute('aria-pressed', String(rows === order));
}
grid.listen($('matrix').parentElement, (r, c) => ({
  title: r === c ? names[rows[r]] : `${names[rows[r]]} and ${names[rows[c]].toLowerCase()}`,
  rows: [r === c ? { value: '1', name: 'with itself, of course' } : { value: alike(rows[r], rows[c]).toFixed(2), name: 'correlation' }],
}));
$('listed').addEventListener('click', () => { rows = names.map((_, i) => i); drawMatrix(); });
$('grouped').addEventListener('click', () => { rows = order; drawMatrix(); });

choose(pick);
drawLuck();
drawLead();
drawMatrix();
let width = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === width) return; // a phone's address bar coming and going
  width = innerWidth;
  map.draw();
  for (const draw of [drawGrowth, drawScores, drawLuck, drawLead, drawLearn, drawMatrix]) draw();
});
