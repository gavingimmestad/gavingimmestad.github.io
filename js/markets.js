// The markets section: options-pricer's volatility smiles and backtest-lab's strategies,
// from markets.json, which tools/markets.py writes from the real tools.
import { lineChart, niceDomain, percent } from './charts.js';

const LIVE = '#22a9d0';
const REF = '#9b7bff';

function onResize(target, draw) {
  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }).observe(target);
}

function rows(panel, data) {
  const body = panel.querySelector('tbody');
  for (const values of data) {
    const row = document.createElement('tr');
    for (const v of values) {
      const td = document.createElement(row.children.length ? 'td' : 'th');
      td.textContent = v;
      row.append(td);
    }
    body.append(row);
  }
}

const tile = (panel, name, value, note) => {
  const t = panel.querySelector(`[data-tile="${name}"]`);
  t.querySelector('.value').textContent = value;
  if (note !== undefined) t.querySelector('.note').textContent = note;
};

function smile(panel, s) {
  const slider = panel.querySelector('input[type=range]');
  const output = panel.querySelector('output');
  const figure = panel.querySelector('.smile');
  slider.max = String(s.heston.length - 1);
  const all = [...s.merton, ...s.heston.flatMap((h) => h.vols), s.flat];
  const y = niceDomain(Math.min(...all), Math.max(...all), 5);
  const at = (k) => s.strikes.indexOf(k);
  const vp = (x) => `${(x * 100).toFixed(1)}`;

  function draw() {
    const h = s.heston[+slider.value];
    output.textContent = h.rho.toFixed(1);
    slider.setAttribute('aria-valuetext', `correlation ${h.rho.toFixed(1)}`);
    lineChart(figure, {
      xs: s.strikes,
      x: { domain: [s.strikes[0], s.strikes.at(-1)], ticks: [70, 80, 90, 100, 110, 120, 130], format: String,
        title: `strike, with the stock at ${s.spot}` },
      y: { ...y, format: (v) => percent(v, 0) },
      series: [{ color: REF, values: s.merton }, { color: LIVE, values: h.vols }],
      hline: { y: s.flat, label: 'Black-Scholes: flat', className: 'marker' },
      tooltip: (i) => ({
        title: `Strike ${s.strikes[i]}, ${s.strikes[i] < s.spot ? 'put' : 'call'} side`,
        rows: [{ color: LIVE, value: percent(h.vols[i], 1), name: 'Heston' },
          { color: REF, value: percent(s.merton[i], 1), name: 'Merton jumps' }],
      }),
    });
    tile(panel, 'low', percent(h.vols[at(80)], 1));
    tile(panel, 'high', percent(h.vols[at(120)], 1));
    const skew = (h.vols[at(80)] - h.vols[at(120)]) * 100;
    tile(panel, 'skew', `${skew >= 0 ? '+' : '−'}${Math.abs(skew).toFixed(1)}`,
      skew >= 0 ? 'vol points dearer on the downside' : 'vol points dearer on the upside');
  }
  slider.addEventListener('input', draw);
  draw();
  onResize(panel, draw);
  rows(panel, s.strikes.filter((_, i) => i % 4 === 0).map((k) => [String(k), ...s.heston.map((h) => vp(h.vols[at(k)])), vp(s.merton[at(k)])]));
}

function backtest(panel, b) {
  const controls = panel.querySelector('.fin-controls');
  const figure = panel.querySelector('.equity');
  const [hold, ...rest] = b.strategies;
  const y = niceDomain(Math.min(...b.strategies.flatMap((s) => s.equity)), Math.max(...b.strategies.flatMap((s) => s.equity)), 5);
  let pick = Math.max(0, rest.findIndex((s) => s.name === 'SMA crossover')); // a trend rule, as the text says
  const buttons = rest.map((s, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = s.name;
    button.addEventListener('click', () => { pick = i; draw(); });
    controls.append(button);
    return button;
  });
  const first = Math.ceil(b.years[0]);
  const ticks = [];
  for (let year = first; year <= b.years.at(-1); year += 2) ticks.push(year);

  function draw() {
    const s = rest[pick];
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === pick)));
    panel.querySelector('.strategy-name').textContent = s.name;
    lineChart(figure, {
      xs: b.years,
      x: { domain: [b.years[0], b.years.at(-1)], ticks, format: String },
      y: { ...y, format: (v) => `$${(v / 1000).toFixed(0)}k` },
      series: [{ color: REF, values: hold.equity }, { color: LIVE, values: s.equity }],
      tooltip: (i) => ({
        title: b.dates[i],
        rows: [{ color: LIVE, value: `$${Math.round(s.equity[i]).toLocaleString('en-US')}`, name: s.name },
          { color: REF, value: `$${Math.round(hold.equity[i]).toLocaleString('en-US')}`, name: 'buy and hold' }],
      }),
    });
    tile(panel, 'cagr', percent(s.cagr, 1), `buy and hold ${percent(hold.cagr, 1)}`);
    tile(panel, 'sharpe', s.sharpe.toFixed(2), `buy and hold ${hold.sharpe.toFixed(2)}`);
    tile(panel, 'drawdown', percent(s.max_drawdown, 1), `buy and hold ${percent(hold.max_drawdown, 1)}`);
  }
  draw();
  onResize(panel, draw);
  rows(panel, b.strategies.map((s) => [s.name, percent(s.cagr, 1), percent(s.volatility, 1), s.sharpe.toFixed(2),
    percent(s.max_drawdown, 1)]));
}

export async function startMarkets(section) {
  if (!section) return;
  try {
    const data = await (await fetch('markets.json')).json();
    smile(section.querySelector('#smile'), data.smile);
    backtest(section.querySelector('#backtest'), data.backtest);
  } catch (error) {
    for (const p of section.querySelectorAll('.fin-error')) p.hidden = false;
    console.error(error);
  }
}
