// Writes ballast/market.js and ballast/results.js: what every method did with eighty years of real returns.
//
//   node tools/ballast.mjs ../french
//
// The folder needs 30_Industry_Portfolios.csv and F-F_Research_Data_Factors.csv, unzipped, from Kenneth French's
// data library (https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html). He lets people publish
// statistics and charts made from the data but not the data itself, so only results are kept here. The thousand
// shuffles take two or three minutes.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { byYear, estimate, growth, HOLD, METHODS, MONTHS, score, walk } from '../ballast/engine.js';
import { realityCheck, shuffled } from '../ballast/luck.js';

const NAMES = ['Food', 'Drink', 'Tobacco', 'Leisure', 'Publishing', 'Household', 'Clothes', 'Health', 'Chemicals', 'Textiles',
  'Building', 'Steel', 'Machinery', 'Electrical', 'Cars', 'Planes, ships', 'Mining', 'Coal', 'Oil', 'Utilities',
  'Telecoms', 'Services', 'Computers', 'Paper', 'Transport', 'Wholesale', 'Shops', 'Restaurants', 'Finance', 'Other'];
const COSTS = [0, 0.001, 0.0025, 0.005, 0.01];
const COST = 0.0025;
const SHUFFLES = 1000;
const PUBLISHED = 1999; // Moskowitz and Grinblatt, "Do industries explain momentum?"

/** The first table under a title in one of French's files, as rows of numbers that start with the month. */
function table(file, title) {
  const lines = readFileSync(file, 'latin1').split(/\r?\n/);
  let at = title ? lines.findIndex((line) => line.includes(title)) : 0;
  while (!lines[at].startsWith(',')) at++;
  const width = lines[at].split(',').filter((name) => name.trim()).length + 1;
  const rows = [];
  for (at++; /^\s*\d{6}\s*,/.test(lines[at]); at++) rows.push(lines[at].split(',').slice(0, width).map(Number));
  return rows;
}

function load(folder) {
  const industries = table(join(folder, '30_Industry_Portfolios.csv'), 'Average Value Weighted Returns -- Monthly');
  const factors = table(join(folder, 'F-F_Research_Data_Factors.csv'));
  const returns = Float64Array.from(industries.flatMap((row) => row.slice(1).map((r) => r / 100)));
  if (industries.some((row, t) => row[0] !== factors[t]?.[0]) || returns.length !== industries.length * NAMES.length || returns.some((r) => r <= -0.99)) {
    throw new Error('The two files should cover the same months, with a return for every industry.');
  }
  return { months: industries.map((row) => row[0]), n: NAMES.length, returns, cash: Float64Array.from(factors, (row) => row.at(-1) / 100), start: industries.length - MONTHS };
}

const usual = METHODS.map(({ id, history, usual: u }) => ({ method: id, history: history[u] }));
const others = usual.slice(1);
const run = (market, options) => [...walk(market, options)];
const edges = (market) => {
  const [even, ...rest] = usual.map((options) => score(run(market, options), market.cash, COST).sharpe);
  return rest.map((sharpe) => sharpe - even);
};

if (!isMainThread) {
  for (let seed = workerData.from; seed < workerData.to; seed++) parentPort.postMessage(edges(shuffled(workerData.market, seed)));
} else {
  const { months, ...market } = load(process.argv[2]);
  const { n, returns, cash, start } = market;
  const round = (x, places) => Number(x.toFixed(places));
  const scores = (steps, cost) => { const s = score(steps, cash, cost); return [round(s.annual, 5), round(s.volatility, 5), round(s.sharpe, 4), round(s.worst, 4)]; };
  const over = (steps) => Float64Array.from(steps, ({ t, growth, traded }) => growth * (1 - COST * traded) - 1 - cash[t]);

  // what the thirty have been like, for making up markets that resemble them
  const { mean, plain: cov } = estimate(returns.map((r, k) => r - cash[Math.floor(k / n)]), n, start, months.length);
  const volatility = Array.from(mean, (_, i) => Math.sqrt(cov[i * n + i]));
  const correlation = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) correlation.push(round(cov[i * n + j] / (volatility[i] * volatility[j]), 3));
  const made = `// Written by tools/ballast.mjs: monthly statistics of Kenneth French's 30 industry portfolios, ${months[start]} to ${months.at(-1)}.\n`
    + '// `mean` is over cash, and `correlation` goes row by row under the diagonal.\n';
  writeFileSync(new URL('../ballast/market.js', import.meta.url), `${made}export default ${JSON.stringify({
    names: NAMES, cash: round(cash.subarray(start).reduce((a, b) => a + b, 0) / MONTHS, 6), mean: Array.from(mean, (m) => round(m, 6)),
    volatility: volatility.map((v) => round(v, 5)), correlation,
  }).replace(/,"/g, ',\n  "')};\n`);

  // every method the usual way: what it held each year, what a dollar came to, and how it scored
  const methods = {};
  const steps = {};
  for (const options of usual) {
    const years = [...byYear(market, options)];
    const mine = (steps[options.method] = years.flatMap((y) => y.steps));
    methods[options.method] = {
      traded: round(score(mine, cash).traded, 2),
      scores: COSTS.map((cost) => scores(mine, cost)),
      growth: COSTS.map((cost) => growth(years, cost).map((v) => Number(v.toPrecision(4)))),
      held: years.map(({ held }) => Array.from(held, (w) => Math.round(w * 1000).toString(36).padStart(2, '0')).join('')).join(''),
    };
  }

  // every version tried, so the best can be judged as the best of them all. Each method's main version comes first.
  const kinds = { inverse: [{}], hrp: [{ shrink: false }, { shrink: true }], momentum: [{ hold: HOLD }, { hold: 3 }, { hold: 10 }] };
  const tried = METHODS.slice(1).flatMap(({ id, history }) => history.flatMap((h) => (kinds[id] ?? [{ shrink: true }, { shrink: false }]).map((kind, k) => ({ method: id, history: h, ...kind, main: !k }))));
  const all = tried.map((options) => run(market, options));
  const check = realityCheck(all.map(over), over(steps.equal), { draws: 5000 });
  const best = check.reduce((a, b, i) => (b.edge > check[a].edge ? i : a), 0);
  const where = ({ method, history }, main = true) => tried.findIndex((v) => v.method === method && v.history === history && v.main === main);
  const versions = tried.flatMap(({ method, history, main }, i) => (main ? [[method, history, ...scores(all[i], COST)]] : []));
  const flipped = Object.fromEntries(others.slice(1, 5).map((options) => [options.method, scores(all[where(options, false)], COST)]));
  const split = months.slice(start).findIndex((month) => month > PUBLISHED * 100 + 12);

  // the same months in random orders, from ten years before the start
  const recent = { n, start: 120, returns: returns.slice((start - 120) * n), cash: cash.slice(start - 120) };
  const real = edges(recent);
  const workers = Math.min(6, availableParallelism());
  const dealt = [];
  await Promise.all(Array.from({ length: workers }, (_, k) => new Promise((resolve, reject) => {
    const from = 1 + Math.round((k * SHUFFLES) / workers);
    const worker = new Worker(new URL(import.meta.url), { workerData: { market: recent, from, to: 1 + Math.round(((k + 1) * SHUFFLES) / workers) } });
    worker.on('message', (e) => { dealt.push(e); if (dealt.length % 100 === 0) console.log(`${dealt.length} of ${SHUFFLES} shuffles`); });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
  const luck = Object.fromEntries(others.map((options, i) => {
    const all = dealt.map((e) => e[i]).sort((a, b) => a - b);
    const at = (p) => round(all[Math.round(p * (all.length - 1))], 4);
    const { alone, among } = check[where(options)];
    return [options.method, { edge: round(real[i], 4), average: round(all.reduce((a, b) => a + b, 0) / all.length, 4), least: at(0), low: at(0.05), high: at(0.95), most: at(1), asGood: all.filter((e) => e >= real[i]).length, alone, among }];
  }));

  const data = {
    years: [Math.floor(months[start] / 100), Math.floor(months.at(-1) / 100)], months: [months[start], months.at(-1)], costs: COSTS, cost: COST, methods,
    versions, flipped, shuffles: SHUFFLES, luck, tried: tried.length, best: { ...tried[best], ...check[best], edge: round(check[best].edge, 4) },
    published: PUBLISHED, before: Object.fromEntries(usual.map(({ method }) => [method, scores(steps[method].slice(0, split), COST)])),
    after: Object.fromEntries(usual.map(({ method }) => [method, scores(steps[method].slice(split), COST)])),
  };
  const note = '// Written by tools/ballast.mjs from Kenneth French\'s 30 industry portfolios. Scores are [a year, volatility, Sharpe ratio, worst fall],\n'
    + '// `growth` is what $1 came to at each year\'s end for each cost, and `held` is each year\'s average weights in thousandths, two base-36 digits each.\n';
  writeFileSync(new URL('../ballast/results.js', import.meta.url), `${note}export default ${JSON.stringify(data).replace(/,"(\w+)":(?=[[{])/g, ',\n  "$1":')};\n`);
  console.log(JSON.stringify({ luck, best: data.best, before: data.before, after: data.after, flipped }, null, 1));
}
