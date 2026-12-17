// One order at a time: the same engine as the live market, with few enough orders in it to follow.
import { BUY, Book, SELL } from './engine.js';

const LEVELS = 6; // 10.00 to 10.05
const price = (level) => (10 + level / 100).toFixed(2);
const letter = (owner) => String.fromCharCode(64 + owner);
const owner = (name) => name.charCodeAt(0) - 64;
const SOMEONE = 0;

const START = [[SELL, 3, 100, 'A'], [SELL, 4, 200, 'B'], [SELL, 4, 50, 'C'], [SELL, 5, 300, 'D'],
  [BUY, 1, 150, 'E'], [BUY, 1, 100, 'F'], [BUY, 0, 200, 'G']];

const STEPS = [
  { name: 'The book', say: 'Blue orders want to buy and pink ones want to sell. Nothing trades yet: the best buyer will pay 10.01 and the best seller wants 10.03. The gap is the spread.' },
  { name: 'H bids 100 at 10.01', send: [BUY, 1, 100, 'H'], say: 'H joins the back of the queue at 10.01. E and F bid the same price but were there first, so they will trade first.' },
  { name: 'Someone buys 150 now', buy: 150, say: "The best price goes first: all 100 of A's, then 50 of B's. C asks the same as B but came later, so C is still waiting." },
  { name: 'E cancels', cancel: 'E', say: "E's order number says exactly where it is, so there is nothing to search. The orders on either side close the gap, and F is first in line." },
  { name: 'J sells 400, for 10.01 or more', send: [SELL, 1, 400, 'J'], say: 'F and H are both filled. G only bids 10.00, which is too low for J, so the last 200 shares wait at 10.01 and become the best offer.' },
  { name: 'K bids 50 at 10.02', send: [BUY, 2, 50, 'K'], say: 'K would have paid 10.02 but gets them for 10.01. Whoever was waiting sets the price.' },
];

/** Every order in the book, first in line first. */
function queues(book) {
  const out = new Map();
  for (const side of [BUY, SELL]) {
    for (let level = 0; level < LEVELS; level++) {
      for (let slot = book.head[side][level]; slot; slot = book.next[slot]) out.set(letter(book.owner[slot]), { side, level, qty: book.qty[slot] });
    }
  }
  return out;
}

/** The book before and after step `n`, and the trades the step made. */
export function replay(n) {
  const book = new Book({ levels: LEVELS, capacity: 32 });
  const ids = {};
  const trades = [];
  const send = ([side, level, qty, name]) => { ids[name] = book.limit(side, level, qty, owner(name)); };
  START.forEach(send);
  book.onTrade = (level, qty, maker) => trades.push({ level, qty, with: letter(maker) });
  let before = queues(book);
  for (const step of STEPS.slice(0, n + 1)) {
    before = queues(book);
    trades.length = 0;
    if (step.send) send(step.send);
    if (step.buy) book.market(BUY, step.buy, SOMEONE);
    if (step.cancel) book.cancel(ids[step.cancel]);
  }
  return { before, after: queues(book), trades };
}

export function startSteps(root) {
  const [controls, rows, say, list] = ['.fin-controls', '.book', '.lede', '.book-trades'].map((s) => root.querySelector(s));
  const block = (name, { side, qty }, look = '') => {
    const node = document.createElement('span');
    node.className = `order ${side === BUY ? 'bid' : 'ask'} ${look}`;
    node.style.flexBasis = `${qty / 5}%`;
    node.textContent = `${name} ${qty}`;
    return node;
  };
  const draw = (n) => {
    const { before, after, trades } = replay(n);
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
    rows.replaceChildren(...Array.from({ length: LEVELS }, (_, i) => {
      const level = LEVELS - 1 - i;
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'book-price';
      label.textContent = price(level);
      row.append(label);
      const here = new Set([...before, ...after].filter(([, o]) => o.level === level).map(([name]) => name));
      for (const name of here) {
        const [was, now] = [before.get(name), after.get(name)];
        const gone = (was?.qty ?? 0) - (now?.qty ?? 0);
        if (gone > 0) row.append(block(name, { ...was, qty: gone }, 'gone'));
        if (now) row.append(block(name, now, was ? '' : 'new'));
      }
      return row;
    }));
    say.textContent = STEPS[n].say;
    const total = trades.reduce((s, t) => s + t.qty, 0);
    list.textContent = total ? `${trades.map((t) => `${t.qty} with ${t.with} at ${price(t.level)}`).join(' · ')} · average ${(10 + trades.reduce((s, t) => s + t.qty * t.level, 0) / total / 100).toFixed(4)}` : 'No trade.';
  };
  const buttons = STEPS.map(({ name }, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = `${i ? `${i}. ` : ''}${name}`;
    b.addEventListener('click', () => draw(i));
    return b;
  });
  controls.append(...buttons);
  draw(2);
}
