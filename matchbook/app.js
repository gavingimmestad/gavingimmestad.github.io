import { BUY, SELL } from './engine.js';
import { MAKER, Market, TICK, YOU } from './market.js';
import { Tape } from './view.js';

const SIZE = 100;
const market = new Market(Date.now());
market.run(64); // fill the picture before anyone sees it
for (const account of market.accounts) Object.assign(account, { shares: 0, cash: 0 });
market.volume.fill(0);

const canvas = document.getElementById('tape');
const tape = new Tape(canvas);
const button = Object.fromEntries([...document.querySelectorAll('[data-do]')].map((b) => [b.dataset.do, b]));
const tile = Object.fromEntries([...document.querySelectorAll('[data-tile]')].map((t) => [t.dataset.tile, t]));
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
let speed = 1;

const dollars = (x) => `${x < -0.005 ? '−' : x > 0.005 ? '+' : ''}$${Math.abs(x).toFixed(2)}`;
const whole = (x) => x.toLocaleString('en-US');

function showProfit(node, x) {
  node.textContent = dollars(x);
  node.className = `value ${x > 0.005 ? 'good' : x < -0.005 ? 'bad' : ''}`;
}

function report() {
  const { best, resting } = market.book;
  const you = market.accounts[YOU];
  tile.price.textContent = `$${(market.mid * TICK).toFixed(3)}`;
  tile.spread.textContent = `spread ${best[SELL] - best[BUY]}¢`;
  tile.shares.textContent = whole(you.shares);
  tile.waiting.textContent = market.mine.size ? `${market.mine.size} order${market.mine.size > 1 ? 's' : ''} waiting` : 'no orders waiting';
  showProfit(tile.profit, market.profit(YOU));
  showProfit(tile.maker, market.profit(MAKER));
  tile.inventory.textContent = `holding ${whole(market.accounts[MAKER].shares)} shares`;
  tile.volume.textContent = whole(market.volume.reduce((a, b) => a + b, 0) / 2);
  tile.resting.textContent = `${whole(resting[BUY] + resting[SELL])} orders waiting`;
  button.cancel.disabled = !market.mine.size;
}

function setPaused(on) {
  paused = on;
  button.pause.textContent = on ? 'Play' : 'Pause';
  button.pause.setAttribute('aria-pressed', String(on));
}

const actions = {
  buy: () => market.send(BUY, SIZE),
  sell: () => market.send(SELL, SIZE),
  bid: () => market.place(BUY, market.book.best[BUY], SIZE),
  offer: () => market.place(SELL, market.book.best[SELL], SIZE),
  cancel: () => market.cancelMine(),
  good: () => market.news(40),
  bad: () => market.news(-40),
  fast: () => { speed = speed === 1 ? 5 : 1; button.fast.setAttribute('aria-pressed', String(speed > 1)); },
  pause: () => setPaused(!paused),
};
function act(name) {
  actions[name]();
  report();
  tape.draw(market);
}
for (const name of Object.keys(actions)) button[name].addEventListener('click', () => act(name));
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('button, a')) return;
  const name = { b: 'buy', s: 'sell', ' ': 'pause' }[e.key];
  if (!name) return;
  e.preventDefault();
  act(name);
});

/** Over the book on the right, the pointer picks a price. */
const overBook = (e) => e.offsetX > canvas.clientWidth - Math.min(tape.ladder, canvas.clientWidth * 0.34);
canvas.addEventListener('pointermove', (e) => {
  tape.pointer = overBook(e) ? e.offsetY : null;
  canvas.style.cursor = tape.pointer === null ? '' : 'pointer';
  if (paused) tape.draw(market);
});
canvas.addEventListener('pointerleave', () => { tape.pointer = null; });
canvas.addEventListener('click', (e) => {
  if (!overBook(e)) return;
  const price = tape.priceAt(e.offsetY);
  market.place(price < market.mid ? BUY : SELL, price, SIZE);
  report();
  tape.draw(market);
});

let last = performance.now();
let reported = 0;
let visible = true;
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (paused || !visible) return;
  market.run(dt * speed);
  tape.draw(market, dt);
  if (now - reported > 200) { reported = now; report(); }
}
setPaused(paused);
report();
tape.draw(market);
requestAnimationFrame(frame);
addEventListener('resize', () => tape.draw(market));

const benchButton = document.getElementById('bench');
const result = document.getElementById('bench-result');
benchButton.addEventListener('click', () => {
  benchButton.disabled = true;
  result.textContent = 'Running…';
  const worker = new Worker(new URL('bench.js', import.meta.url), { type: 'module' });
  const finish = (text) => { result.textContent = text; benchButton.disabled = false; worker.terminate(); };
  worker.onmessage = ({ data: { count, trades, ms } }) => finish(
    `${(count / ms / 1000).toFixed(1)} million orders a second: ${Math.round((ms * 1e6) / count)} nanoseconds each, with ${whole(trades)} trades along the way.`);
  worker.onerror = () => finish('The test could not run in this browser.');
  worker.postMessage(null);
});
