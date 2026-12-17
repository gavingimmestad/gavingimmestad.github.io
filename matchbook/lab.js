// The sections under the live market: one order at a time, what the experiments found, and the speed test.
import { barChart, fillTable, lineChart, onResize, percent } from '../js/charts.js';
import results from './results.js';
import { startSteps } from './steps.js';

const $ = (id) => document.getElementById(id);
const [BLUE, VIOLET] = ['#22a9d0', '#9b7bff'];
const cents = (x, places = 1) => `${x.toFixed(places)}¢`;
const dollars = (x) => `${x < 0 ? '−' : ''}$${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) < 1 ? 2 : 0 })}`;
const whole = (x) => x.toLocaleString('en-US');

startSteps($('steps'));

// ---- what news costs the market maker -----------------------------------------------------------
{
  const { news } = results;
  const root = $('news');
  let pick = 4;
  const name = (c) => (c ? `${c}¢ of news` : 'No news');
  const draw = () => {
    barChart(root.querySelector('.chart'), {
      rows: news.cents.map((c, i) => ({ label: name(c), value: news.maker[i], selected: i === pick })),
      domain: [-215, 25], ticks: [-200, -150, -100, -50, 0], height: 290, color: '#cc3e98', muted: '#5b4fa0',
      format: dollars, valueFormat: dollars,
      tooltip: (i) => ({ title: name(news.cents[i]), rows: [
        { value: dollars(news.maker[i]), name: 'market maker' }, { value: dollars(news.informed[i]), name: 'informed traders' }, { value: dollars(news.noise[i]), name: 'noise traders' }] }),
      onPick: (i) => { pick = i; draw(); },
    });
    root.querySelector('.lede').textContent = `${name(news.cents[pick])}: the market maker loses money in ${percent(news.loses[pick], 0)} of runs. `
      + `The informed traders make ${dollars(news.informed[pick])} on average, nearly all of it from the noise traders, and the spread reaches ${cents(news.widest[pick], 0)} at its widest.`;
  };
  fillTable(root, news.cents.map((c, i) => [name(c), dollars(news.maker[i]), `±${dollars(news.error[i])}`, percent(news.loses[i], 0), dollars(news.informed[i]), dollars(news.noise[i]), cents(news.widest[i])]));
  draw();
  onResize(root, draw);
}

// ---- what informed traders do to the spread, and to the price --------------------------------------
{
  const { informed } = results;
  const root = $('informed');
  const xs = informed.rate.map((_, i) => i);
  const chart = (figure, values, color, top, ticks, what, places) => lineChart(figure, {
    xs, height: 240,
    x: { domain: [0, xs.length - 1], ticks: xs, format: (i) => informed.rate[i], title: 'times a second they look for a wrong price' },
    y: { domain: [0, top], ticks, format: (v) => `${v}¢` },
    series: [{ color, values }],
    tooltip: (i) => ({ title: informed.rate[i] ? `${informed.rate[i]} look${informed.rate[i] > 1 ? 's' : ''} a second` : 'no informed traders', rows: [{ color, value: cents(values[i], places), name: what }] }),
  });
  const draw = () => {
    chart(root.querySelector('.spread'), informed.spread, BLUE, 3, [0, 1, 2, 3], 'average spread', 2);
    chart(root.querySelector('.off'), informed.off, VIOLET, 40, [0, 10, 20, 30, 40], 'away from what it is worth', 1);
  };
  fillTable(root, informed.rate.map((r, i) => [r, cents(informed.spread[i], 2), `±${cents(informed.error[i], 2)}`, cents(informed.off[i])]));
  draw();
  onResize(root, draw);
}

// ---- buying a lot of shares, quickly or slowly -----------------------------------------------------
{
  const { pieces, orders } = results.buying;
  const root = $('buying');
  let pick = orders.length - 1;
  const draw = () => {
    const { qty, impact, luck } = orders[pick];
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === pick)));
    lineChart(root.querySelector('.chart'), {
      xs: pieces, height: 290,
      x: { log: true, domain: [1, 60], ticks: [1, 2, 5, 10, 20, 60], format: String, title: 'pieces, one a second' },
      y: { domain: [0, 20], ticks: [0, 5, 10, 15, 20], format: (v) => `${v}¢` },
      series: [{ color: BLUE, values: impact }, { color: VIOLET, values: luck }],
      tooltip: (i) => ({ title: pieces[i] === 1 ? 'all at once' : `${pieces[i]} pieces, one a second`, rows: [
        { color: BLUE, value: cents(impact[i]), name: 'a share, from your own buying' }, { color: VIOLET, value: `±${cents(luck[i])}`, name: 'a share, from luck' }] }),
    });
    const ten = pieces.indexOf(10);
    root.querySelector('.lede').textContent = `${whole(qty)} shares all at once cost ${cents(impact[0])} a share more than the price you started from. `
      + `In ten pieces that falls to ${cents(impact[ten])}, but by then the price has typically wandered ${cents(luck[ten])} by itself, for you or against you.`;
    fillTable(root, pieces.map((n, i) => [n, cents(impact[i]), `±${cents(luck[i])}`]));
  };
  const buttons = orders.map(({ qty }, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = `${whole(qty)} shares`;
    b.addEventListener('click', () => { pick = i; draw(); });
    return b;
  });
  root.querySelector('.fin-controls').append(...buttons);
  draw();
  onResize(root, draw);
}

// ---- the speed test -------------------------------------------------------------------------------
const button = $('bench');
button.addEventListener('click', () => {
  const result = $('bench-result');
  const rows = [...$('growth').querySelectorAll('tbody tr')];
  button.disabled = true;
  result.textContent = 'Running…';
  $('growth-title').textContent = 'On your machine, nanoseconds for a new order or a cancel';
  for (const row of rows) for (const td of row.querySelectorAll('td')) td.textContent = '…';
  const worker = new Worker(new URL('bench.js', import.meta.url), { type: 'module' });
  const stop = () => { button.disabled = false; worker.terminate(); };
  worker.onmessage = ({ data }) => {
    if (data.ms) {
      result.textContent = `${(data.count / data.ms / 1000).toFixed(1)} million orders a second on your machine: ${Math.round((data.ms * 1e6) / data.count)} nanoseconds each, with ${whole(data.trades)} trades along the way.`;
    } else if (data.times) data.times.forEach((ns, i) => { rows[data.row].querySelectorAll('td')[i].textContent = whole(Math.round(ns)); });
    else stop();
  };
  worker.onerror = () => { result.textContent = 'The test could not run in this browser.'; stop(); };
  worker.postMessage(null);
});
