// The page: a board to throw at, the seven ways compared, and a count of how often each one's range is right.
import { fillTable, lineChart, onResize, percent } from '../js/charts.js';
import { random } from '../js/random.js';
import { Board } from './board.js';
import { coverage, METHODS, typicalError } from './engine.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE, MUTED] = ['#22a9d0', '#9b7bff', '#4a5063'];
const count = (n) => n.toLocaleString('en-US');

// --- the board

const board = new Board($('board'));
let throwing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let path = []; // [darts, answer] at each step along the way
let next = 10;

function drawRunning() {
  if (path.length < 2) { $('running').querySelector('svg').replaceChildren(); return; }
  const xs = path.map(([n]) => n);
  const wide = (n) => (1.96 * Math.sqrt(Math.PI * (4 - Math.PI))) / Math.sqrt(n); // how far a fair answer strays
  const [low, high] = [2.6, 3.7];
  const held = (v) => Math.min(high, Math.max(low, v));
  const last = xs.at(-1);
  lineChart($('running'), {
    height: 300, left: 40, xs,
    x: { log: true, domain: [10, Math.max(100, last)], ticks: [10, 100, 1000, 10_000, 100_000, 1_000_000].filter((v) => v <= Math.max(100, last)), format: (v) => (v >= 1e6 ? '1m' : v >= 1000 ? `${v / 1000}k` : String(v)), title: 'darts' },
    y: { domain: [low, high], ticks: [2.75, 3, 3.25, 3.5], format: (v) => v.toFixed(2) },
    hline: { y: Math.PI, label: 'π', className: 'marker' },
    series: [{ color: REFERENCE, values: xs.map((n) => held(Math.PI + wide(n))) }, { color: REFERENCE, values: xs.map((n) => held(Math.PI - wide(n))) }, { color: LIVE, values: path.map(([, pi]) => held(pi)) }],
    tooltip: (i) => ({ title: `After ${count(xs[i])} darts`, rows: [{ color: LIVE, value: path[i][1].toFixed(4), name: 'the answer' }, { color: REFERENCE, value: `± ${wide(xs[i]).toFixed(4)}`, name: 'how far off is fair' }] }),
  });
}

function toss(darts) {
  const before = path.length;
  for (let left = darts; left > 0;) {
    const some = Math.min(left, Math.max(1, next - board.thrown));
    board.throw(some);
    left -= some;
    if (board.thrown >= next) { path.push([board.thrown, board.pi]); next = Math.ceil(next * 1.12); }
  }
  board.draw();
  $('story').textContent = `${count(board.thrown)} dart${board.thrown === 1 ? '' : 's'}, ${count(board.inside)} inside. That makes π about ${board.pi.toFixed(4)}, which is ${Math.abs(board.pi - Math.PI).toFixed(4)} off.`;
  if (path.length > before) drawRunning();
}

let seen = true;
let running = false;
function step() {
  running = throwing && seen && board.thrown < 1_000_000;
  if (!running) return;
  toss(Math.max(1, Math.round(board.thrown / 60))); // faster as it goes, since each new digit takes a hundred times as many
  requestAnimationFrame(step);
}
const start = () => { if (!running) step(); };
new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; start(); }).observe($('board'));
const keep = (on) => { throwing = on; $('go').setAttribute('aria-pressed', String(on)); start(); };
$('go').addEventListener('click', () => keep(!throwing));
$('one').addEventListener('click', () => { keep(false); toss(1); });
$('many').addEventListener('click', () => toss(10_000));
$('clear').addEventListener('click', () => { board.clear(); path = []; next = 10; toss(1); drawRunning(); start(); });
$('go').setAttribute('aria-pressed', String(throwing));
toss(throwing ? 1 : 2000);
onResize($('board'), () => { board.draw(); drawRunning(); });

// --- seven ways

const SIZES = [64, 256, 1024, 4096, 16384];
const errors = Object.fromEntries(METHODS.map(({ id }) => [id, SIZES.map((n) => typicalError(id, n, 40, random(2)))]));
let picked = 'stratified';
const short = (x) => (x < 1e-4 ? x.toExponential(1).replace('e-', ' × 10^−') : x.toFixed(x < 0.01 ? 4 : 3));
const SMALL = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const tidy = (x) => short(x).replace(/\^−(\d+)/, (_, digits) => `⁻${[...digits].map((d) => SMALL[d]).join('')}`);

function drawErrors() {
  const order = [...METHODS.filter(({ id }) => id !== picked && id !== 'hit-or-miss'), METHODS[0], ...METHODS.filter(({ id }) => id === picked && id !== 'hit-or-miss')];
  const colour = (id) => (id === picked ? LIVE : id === 'hit-or-miss' ? REFERENCE : MUTED);
  lineChart($('errors'), {
    height: 320, left: 66, xs: SIZES,
    x: { log: true, domain: [64, 16384], ticks: SIZES, format: count, title: 'points' },
    y: { domain: [-6, 0], ticks: [-6, -5, -4, -3, -2, -1, 0], format: (v) => (v ? (10 ** v).toFixed(-v) : '1') },
    series: order.map(({ id }) => ({ color: colour(id), values: errors[id].map(Math.log10) })),
    tooltip: (i) => ({ title: `${count(SIZES[i])} points`, rows: [...order].reverse().map(({ id, name }) => ({ color: colour(id), value: tidy(errors[id][i]), name })) }),
  });
  for (const chip of $('ways').children) chip.setAttribute('aria-pressed', String(chip.dataset.id === picked));
  const { about, id } = METHODS.find((m) => m.id === picked);
  const gain = errors['hit-or-miss'].at(-1) / errors[id].at(-1);
  $('way-about').textContent = `${about}${id === 'hit-or-miss' ? '' : ` At 16,384 points it's about ${gain >= 10 ? count(Number(gain.toPrecision(2))) : gain.toFixed(1)} times closer than the darts, which would need ${count(Number((gain ** 2).toPrecision(2)))} times the points to catch up.`}`;
}
for (const { id, name } of METHODS) {
  const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: name });
  chip.dataset.id = id;
  chip.addEventListener('click', () => { picked = id; drawErrors(); });
  $('ways').append(chip);
}
fillTable($('errors-table'), METHODS.map(({ id, name }) => [name, ...errors[id].map(tidy)]));
drawErrors();
onResize($('errors'), drawErrors);

// --- how sure

let seed = 2;
const recount = () => { const rand = random(seed++); fillTable($('coverage'), METHODS.map(({ id, name }) => [name, ...[100, 1000].map((n) => percent(coverage(id, n, 1000, rand), 1))])); };
$('count').addEventListener('click', recount);
// it takes about half a second, so it waits until someone is near
const near = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { near.disconnect(); recount(); } }, { rootMargin: '300px' });
near.observe($('coverage'));
