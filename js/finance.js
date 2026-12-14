// The banking section: bank-alm's rate shocks and credit-risk's loss tail, drawn from
// finance.json, which tools/finance.py writes from the real tools.
import { barChart, lineChart, money, niceDomain, percent } from './charts.js';

const LIVE = '#22a9d0'; // validated against the panel surface with the violet below
const REF = '#9b7bff';
const MUTED = '#4a5063';
const OUTLIER = -0.15;

function cell(row, text) {
  const td = document.createElement(row.children.length ? 'td' : 'th');
  td.textContent = text;
  row.append(td);
}

function table(panel, rows) {
  const body = panel.querySelector('tbody');
  body.replaceChildren();
  for (const values of rows) {
    const row = document.createElement('tr');
    for (const v of values) cell(row, v);
    body.append(row);
  }
}

/** Redraws on resize, once a frame at most. */
function onResize(target, draw) {
  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }).observe(target);
}

function rates(panel, bank) {
  const controls = panel.querySelector('.fin-controls');
  const curve = panel.querySelector('.curve');
  const eve = panel.querySelector('.eve');
  const tiles = Object.fromEntries([...panel.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
  const rates = [bank.today, ...bank.scenarios.map((s) => s.curve)].flat();
  const y = niceDomain(Math.min(...rates), Math.max(...rates), 5);
  const reach = Math.max(...bank.scenarios.map((s) => Math.abs(s.share)), -OUTLIER) * 1.35;
  const x = niceDomain(-reach, reach, 4);
  let pick = 0;

  const buttons = bank.scenarios.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = s.name;
    b.addEventListener('click', () => { pick = i; draw(); });
    controls.append(b);
    return b;
  });

  function draw() {
    const s = bank.scenarios[pick];
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === pick)));
    panel.querySelector('.shock-name').textContent = s.name;
    lineChart(curve, {
      xs: bank.t,
      x: { domain: [0, 30], ticks: [0, 5, 10, 15, 20, 25, 30], format: (t) => `${t}y` },
      y: { ...y, format: (v) => percent(v, 0) },
      series: [{ color: REF, values: bank.today }, { color: LIVE, values: s.curve }],
      tooltip: (i) => ({
        title: `${bank.t[i].toFixed(1)} years`,
        rows: [{ color: REF, value: percent(bank.today[i], 2), name: 'today' },
          { color: LIVE, value: percent(s.curve[i], 2), name: `after ${s.name}` }],
      }),
    });
    barChart(eve, {
      rows: bank.scenarios.map((r, i) => ({ label: r.name, value: r.share, warn: r.share < OUTLIER, selected: i === pick })),
      ...x,
      format: (v) => percent(v, 0),
      valueFormat: (v) => percent(v, 1, true),
      color: LIVE,
      muted: MUTED,
      threshold: { value: OUTLIER, label: '−15% outlier line' },
      onPick: (i) => { pick = i; draw(); },
      tooltip: (i) => {
        const r = bank.scenarios[i];
        return { title: r.name, rows: [
          { value: money(r.delta_eve, true), name: 'equity value' },
          { value: percent(r.share, 1, true), name: 'of Tier 1 capital' },
          { value: r.share < OUTLIER ? '⚠ fails' : '✓ passes', name: 'the 15% test' }] };
      },
    });
    tiles.eve.textContent = money(s.delta_eve, true);
    tiles.share.textContent = percent(s.share, 1, true);
    const fails = s.share < OUTLIER;
    tiles.test.textContent = fails ? '⚠ Fails' : '✓ Passes';
    tiles.test.classList.toggle('fail', fails);
  }

  table(panel, bank.scenarios.map((s) => [s.name, money(s.delta_eve, true), percent(s.share, 1, true),
    s.share < OUTLIER ? 'fails' : 'passes']));
  draw();
  onResize(panel, draw);
}

function credit(panel, c) {
  const slider = panel.querySelector('input[type=range]');
  const output = panel.querySelector('output');
  const figure = panel.querySelector('.tail');
  const tiles = Object.fromEntries([...panel.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
  const years = c.chance.map((p) => 1 / p);
  const y = niceDomain(0, Math.max(...c.formula.loss, ...c.runs.flatMap((r) => r.loss)), 5);
  slider.max = String(c.runs.length - 1);
  const label = (r) => r.corr.toFixed(2);

  function draw() {
    const run = c.runs[+slider.value];
    output.textContent = label(run);
    slider.setAttribute('aria-valuetext', `sector correlation ${label(run)}`);
    lineChart(figure, {
      xs: years,
      x: { log: true, domain: [2, 10000], ticks: [2, 10, 100, 1000, 10000], format: (n) => n.toLocaleString('en-US'),
        title: 'once in this many years' },
      y: { ...y, format: (v) => `${v / 1e6}m` },
      series: [{ color: REF, values: c.formula.loss }, { color: LIVE, values: run.loss }],
      marker: { x: 1000, label: '99.9%, the Basel line' },
      points: [{ x: 1000, y: c.formula.var, color: REF }, { x: 1000, y: run.var, color: LIVE }],
      tooltip: (i) => ({
        title: `A 1-in-${Math.round(years[i]).toLocaleString('en-US')}-year loss`,
        rows: [{ color: LIVE, value: money(run.loss[i]), name: 'simulated' },
          { color: REF, value: money(c.formula.loss[i]), name: "the formula's world" }],
      }),
    });
    tiles.var.textContent = money(run.var);
    tiles.capital.textContent = money(run.capital);
    tiles.versus.textContent = percent(run.capital / c.formula.capital - 1, 0, true);
  }

  slider.addEventListener('input', draw);
  table(panel, c.runs.map((r) => [label(r), money(r.el), money(r.var), money(r.es), money(r.capital),
    percent(r.capital / c.formula.capital - 1, 0, true)]));
  draw();
  onResize(panel, draw);
}

export async function startFinance(section) {
  if (!section) return;
  try {
    const data = await (await fetch('finance.json')).json();
    rates(section.querySelector('#rates'), data.bank);
    credit(section.querySelector('#credit'), data.credit);
  } catch (error) {
    for (const p of section.querySelectorAll('.fin-error')) p.hidden = false;
    console.error(error);
  }
}
