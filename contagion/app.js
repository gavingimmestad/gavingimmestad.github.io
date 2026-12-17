import { barChart, percent } from '../js/charts.js';
import { cascade, fragility, makeStructure, makeSystem } from './model.js';
import { apply, REMEDIES } from './remedies.js';
import { startStudy } from './study.js';
import { Network } from './view.js';

const $ = (id) => document.getElementById(id);
const tile = Object.fromEntries([...document.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('network');
const network = new Network(canvas);
const billions = (x) => `$${x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString('en-US')}bn`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let seed = 3;
let structure;
let system;
let failed = -1; // the bank that went first
const settings = () => ({ capital: $('capital').value / 100, interbank: $('interbank').value / 100 });
const rules = () => ({ fireSale: $('fire').value / 100 });
const remedy = () => Number($('remedy').value);
const options = () => ({ ...rules(), ...REMEDIES[remedy()].rules });

function fail(i) {
  failed = i;
  const result = cascade(system, i, options());
  network.play(result);
  if (reduceMotion) network.finish();
  report(result);
  drawDanger();
  wake();
}

function reset() {
  failed = -1;
  network.setSystem(system);
  report(null);
  drawDanger();
  wake();
}

function report(result) {
  const others = result ? result.failures - 1 : 0;
  const rounds = result ? result.rounds.length - 1 : 0;
  const lost = result ? result.depositLoss.reduce((a, b) => a + b, 0) : 0;
  const drop = result ? 1 - result.rounds.at(-1).price : 0;
  tile.failed.textContent = result ? result.failures : 0;
  tile.share.textContent = percent(result ? result.failedShare : 0, 0);
  tile.rounds.textContent = result ? `over ${plural(rounds, 'round')}` : 'no rounds yet';
  tile.deposits.textContent = billions(lost);
  tile.price.textContent = percent(drop, 1);
  drawWhy(result);
  if (!result) { $('story').textContent = 'Pick a bank.'; return; }
  const { name, size } = system.banks[failed];
  $('story').textContent = `${name}, with ${billions(size)} of assets, fails. ${others === 0 ? 'Nobody follows it.'
    : others === 39 ? 'Every other bank follows it.' : `${plural(others, 'other bank')} follow${others === 1 ? 's' : ''} it.`}`;
}

// ---- what sank each bank, a round at a time ------------------------------------------------
const CAUSES = [['own', 'its own bad loans', '#e0518f'], ['banks', 'loans to banks that failed', '#22a9d0'], ['prices', 'falling loan prices', '#9b7bff']];

function drawWhy(result) {
  const { banks } = system;
  $('rounds').replaceChildren(...(result ? result.rounds.slice(0, -1) : []).map(({ failed }, round) => {
    const lost = CAUSES.map(([key]) => failed.reduce((sum, i) => sum + result.why[i][key], 0));
    const all = lost.reduce((a, b) => a + b, 0);
    const row = document.createElement('li');
    const head = document.createElement('p');
    const title = document.createElement('strong');
    title.textContent = `Round ${round + 1}: ${plural(failed.length, 'bank')}`;
    head.append(title, ` ${failed.map((i) => banks[i].name).join(', ')}`);
    const bar = document.createElement('div');
    bar.className = 'parts';
    bar.setAttribute('role', 'img');
    const said = [];
    lost.forEach((loss, k) => {
      const share = loss / all;
      if (share < 0.002) return;
      const part = document.createElement('span');
      part.style.flexGrow = share;
      part.style.background = CAUSES[k][2];
      part.title = `${CAUSES[k][1]}: ${billions(loss)}, ${percent(share, 0)}`;
      if (share > 0.09) part.textContent = percent(share, 0);
      said.push(`${percent(share, 0)} ${CAUSES[k][1]}`);
      bar.append(part);
    });
    bar.setAttribute('aria-label', said.join(', '));
    row.append(head, bar);
    return row;
  }));
  const followers = result ? result.why.map((w, i) => [w, banks[i]]).filter(([w]) => w && !w.own) : [];
  const pushed = followers.filter(([w, b]) => w.banks < b.equity).length; // still standing but for the fall in prices
  $('why-note').textContent = !result ? 'Knock over a bank at the top and this fills in.'
    : !followers.length ? `Nobody follows ${banks[failed].name}, so there's nothing to explain.`
      : pushed ? `For ${pushed} of the ${followers.length} that followed, the unpaid loans alone weren't enough to finish them. Falling prices did the rest.`
        : `For every one of the ${followers.length} that followed, the unpaid loans were enough on their own.`;
}

function drawDanger() {
  const all = system.banks.map((b, i) => ({ i, bank: b, result: cascade(system, i, options()) }));
  const top = all.sort((a, b) => b.result.failedShare - a.result.failedShare || b.bank.size - a.bank.size).slice(0, 8);
  barChart(document.querySelector('.danger'), {
    rows: top.map(({ i, bank, result }) => ({ label: bank.name, value: result.failedShare, selected: i === failed })),
    domain: [0, 1.08], ticks: [0, 0.25, 0.5, 0.75, 1], height: 320, color: '#cc3e98', muted: '#5b4fa0',
    format: (v) => percent(v, 0), valueFormat: (v) => percent(v, 0),
    tooltip: (k) => ({ title: top[k].bank.name, rows: [
      { value: plural(top[k].result.failures, 'bank'), name: 'fail in all' },
      { value: percent(top[k].bank.size / system.banks.reduce((s, b) => s + b.size, 0), 0), name: 'of the system by itself' }] }),
    onPick: (k) => fail(top[k].i),
  });
}

// ---- the map of capital against lending, filled in a row at a time ------------------------
const CAPITAL = Array.from({ length: 13 }, (_, i) => 0.14 - 0.01 * i);
const LENDING = Array.from({ length: 17 }, (_, i) => 0.05 + 0.025 * i);
const STOPS = [[16, 19, 30], [70, 40, 120], [190, 55, 150], [255, 130, 190], [255, 235, 245]];
let cells = [];
let mapJob = 0;

const colour = (v) => {
  const t = Math.min(0.9999, Math.max(0, v)) * (STOPS.length - 1);
  const k = Math.floor(t);
  return `rgb(${STOPS[k].map((a, c) => Math.round(a + (STOPS[k + 1][c] - a) * (t - k))).join(',')})`;
};

function mapBox() {
  const map = $('map');
  const left = 44;
  return { map, left, w: (map.clientWidth - left) / LENDING.length, h: 24 };
}

function drawMap() {
  const { map, left, w, h } = mapBox();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const height = h * CAPITAL.length + 40;
  map.style.height = `${height}px`;
  [map.width, map.height] = [Math.round(map.clientWidth * dpr), Math.round(height * dpr)];
  const ctx = map.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  CAPITAL.forEach((c, y) => {
    LENDING.forEach((_, x) => {
      ctx.fillStyle = cells[y]?.[x] === undefined ? 'rgba(255,255,255,0.03)' : colour(cells[y][x]);
      ctx.fillRect(left + x * w + 1, y * h + 1, w - 2, h - 2);
    });
    ctx.fillStyle = '#a6acbf';
    ctx.textAlign = 'right';
    if (y % 2 === 0) ctx.fillText(percent(c, 0), left - 8, (y + 0.5) * h);
  });
  ctx.textAlign = 'center';
  LENDING.forEach((v, x) => { if (x % 4 === 0) ctx.fillText(percent(v, 0), left + (x + 0.5) * w, h * CAPITAL.length + 12); });
  ctx.textAlign = 'left';
  ctx.fillText('capital ↑   lent to other banks →', left, h * CAPITAL.length + 30);
  const { capital, interbank } = settings();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(left + ((interbank - 0.05) / 0.025 + 0.5) * w, ((0.14 - capital) / 0.01 + 0.5) * h, 8, 0, 7);
  ctx.stroke();
}

function fillMap() {
  const job = ++mapJob;
  cells = [];
  const next = (y) => {
    if (job !== mapJob || y === CAPITAL.length) return;
    cells[y] = LENDING.map((interbank) => fragility(apply(REMEDIES[remedy()], makeSystem(structure, { capital: CAPITAL[y], interbank })), options()));
    drawMap();
    setTimeout(() => next(y + 1));
  };
  next(0);
}

$('map').addEventListener('click', (e) => {
  const { left, w, h } = mapBox();
  const x = Math.floor((e.offsetX - left) / w);
  const y = Math.floor(e.offsetY / h);
  if (!LENDING[x] || !CAPITAL[y]) return;
  $('capital').value = CAPITAL[y] * 100;
  $('interbank').value = LENDING[x] * 100;
  $('map-note').textContent = `${percent(CAPITAL[y], 0)} capital and ${percent(LENDING[x], 1)} lent to other banks: when a big bank fails, ${percent(cells[y]?.[x] ?? 0, 0)} of the others follow on average.`;
  rebuild();
});

// ---- controls -----------------------------------------------------------------------------
function rebuild() {
  $('capital-out').textContent = percent(settings().capital, 1);
  $('interbank-out').textContent = percent(settings().interbank, 1);
  $('fire-out').textContent = percent(rules().fireSale, 0);
  system = apply(REMEDIES[remedy()], makeSystem(structure, settings()));
  const was = failed;
  network.setSystem(system);
  if (was >= 0) { // keep the same failure on show, so a slider shows its effect at once
    const result = cascade(system, was, options());
    network.play(result);
    network.finish();
    report(result);
  } else report(null);
  drawDanger();
  drawMap();
  wake();
}

function newBanks() {
  structure = makeStructure(seed);
  network.setStructure(structure);
  failed = -1;
  rebuild();
  fillMap();
}

function useRemedy() {
  rebuild();
  fillMap();
  study.draw();
}

const study = startStudy({
  now: () => ({ settings: settings(), rules: rules() }),
  remedy,
  use: (i) => { $('remedy').value = i; useRemedy(); },
  show: (nextSeed, bank) => {
    seed = nextSeed;
    $('remedy').value = 0;
    newBanks();
    study.draw();
    fail(bank);
    $('program').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
  },
});
for (const id of ['capital', 'interbank']) $(id).addEventListener('input', () => { rebuild(); study.run(); });
$('fire').addEventListener('input', () => { rebuild(); fillMap(); study.run(); });
$('remedy').append(...REMEDIES.map(({ name }, i) => new Option(i ? name : 'Remedy: none', i)));
$('remedy').addEventListener('change', useRemedy);
$('reset').addEventListener('click', reset);
$('shuffle').addEventListener('click', () => { seed++; newBanks(); });

const tip = $('tip');
function hover(e) {
  const i = e ? network.at(e.offsetX, e.offsetY) : -1;
  if (i !== network.hover) { network.hover = i; wake(); }
  canvas.style.cursor = i < 0 ? '' : 'pointer';
  tip.hidden = i < 0;
  if (i < 0) return;
  const b = system.banks[i];
  tip.replaceChildren(...[[b.name, ''], [billions(b.size), 'of assets'], [percent(b.equity / b.size, 1), 'of them capital'],
    [billions(b.lent), 'lent to other banks'], [billions(b.borrowed), 'borrowed from them']].map(([strong, span]) => {
    const p = document.createElement('p');
    const [s, t] = [document.createElement('strong'), document.createElement('span')];
    s.textContent = strong;
    t.textContent = span;
    p.append(s, t);
    return p;
  }));
  const spot = network.place(i);
  const flip = spot.x + spot.r + 14 + tip.offsetWidth > canvas.clientWidth;
  tip.style.left = `${Math.max(4, flip ? spot.x - spot.r - 14 - tip.offsetWidth : spot.x + spot.r + 14)}px`;
  tip.style.top = `${Math.min(canvas.clientHeight - tip.offsetHeight - 4, Math.max(4, spot.y - tip.offsetHeight / 2))}px`;
}
canvas.addEventListener('pointermove', hover);
canvas.addEventListener('pointerleave', () => hover(null));
canvas.addEventListener('click', (e) => { const i = network.at(e.offsetX, e.offsetY); if (i >= 0) fail(i); });

// Only draws while something is moving.
let awake = false;
let last = 0;
function wake() {
  if (awake) return;
  awake = true;
  last = performance.now();
  requestAnimationFrame(frame);
}
function frame(now) {
  network.draw(Math.min(0.05, Math.max(0, now - last) / 1000)); // a frame can be stamped before wake() ran
  last = now;
  awake = network.playing;
  if (awake) requestAnimationFrame(frame);
}

newBanks();
let width = innerWidth;
addEventListener('resize', () => { wake(); if (innerWidth !== width) { width = innerWidth; drawDanger(); drawMap(); } });
const biggest = system.banks.reduce((best, b, i) => (b.size > system.banks[best].size ? i : best), 0);
if (!reduceMotion) setTimeout(() => { if (failed < 0) fail(biggest); }, 1400);
