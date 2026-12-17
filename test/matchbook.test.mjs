import assert from 'node:assert/strict';
import { test } from 'node:test';

import { random } from '../js/random.js';
import { bench } from '../matchbook/bench.js';
import { BUY, Book, SELL } from '../matchbook/engine.js';
import { INFORMED, MAKER, Market, NOISE, YOU } from '../matchbook/market.js';

/** The obvious, slow order book: a list, sorted afresh for every trade. */
class SlowBook {
  orders = [];
  trades = [];
  seq = 0;
  send(side, price, qty, owner, rests) {
    for (;;) {
      const [best] = this.orders
        .filter((o) => o.side !== side && (side === BUY ? o.price <= price : o.price >= price))
        .sort((a, b) => (side === BUY ? a.price - b.price : b.price - a.price) || a.seq - b.seq);
      if (!best || !qty) break;
      const traded = Math.min(qty, best.qty);
      this.trades.push([best.price, traded, best.owner, owner, side]);
      qty -= traded;
      best.qty -= traded;
      if (!best.qty) this.orders.splice(this.orders.indexOf(best), 1);
    }
    if (!qty || !rests) return null;
    const order = { side, price, qty, owner, seq: this.seq++ };
    this.orders.push(order);
    return order;
  }
}

test('trades at the best price first, and the longest wait first within a price', () => {
  const book = new Book({ levels: 100, capacity: 16 });
  const trades = [];
  book.onTrade = (price, qty, maker) => trades.push([price, qty, maker]);
  book.limit(SELL, 52, 10, 1);
  book.limit(SELL, 51, 10, 2);
  book.limit(SELL, 51, 10, 3);
  assert.deepEqual(book.best, [-1, 51]);
  assert.notEqual(book.limit(BUY, 52, 35, 4), 0, 'the 5 shares left over rest as a bid');
  assert.deepEqual(trades, [[51, 10, 2], [51, 10, 3], [52, 10, 1]]);
  assert.deepEqual(book.best, [52, 100]);
  assert.equal(book.depth[BUY][52], 5);
});

test('an old id cannot cancel the order that reused its slot', () => {
  const book = new Book({ levels: 10, capacity: 2 });
  const first = book.limit(BUY, 4, 1);
  assert.throws(() => book.limit(BUY, 4, 1), /full/);
  assert.equal(book.cancel(first), true);
  const second = book.limit(BUY, 5, 7);
  assert.equal(book.cancel(first), false);
  assert.equal(book.remaining(second), 7);
  assert.throws(() => book.limit(BUY, 10, 1), RangeError);
  assert.throws(() => book.limit(BUY, 4, 0), RangeError);
  assert.equal(book.market(SELL, 10), 7, 'a market order fills what is there');
});

test('agrees with a slow, obvious book on 30,000 random orders', () => {
  const rand = random(42);
  const fast = new Book({ levels: 60, capacity: 4096 });
  const slow = new SlowBook();
  const trades = [];
  fast.onTrade = (...t) => trades.push(t.slice(0, 5));
  const live = [];
  for (let i = 0; i < 30_000; i++) {
    const side = rand() < 0.5 ? BUY : SELL;
    const price = Math.floor(rand() * 60);
    const qty = 1 + Math.floor(rand() * 30);
    const u = rand();
    if (u < 0.5) {
      live.push([fast.limit(side, price, qty, i), slow.send(side, price, qty, i, true)]);
    } else if (u < 0.9 && live.length) {
      const [id, order] = live.splice(Math.floor(rand() * live.length), 1)[0];
      const at = slow.orders.indexOf(order);
      assert.equal(fast.cancel(id), at >= 0);
      if (at >= 0) slow.orders.splice(at, 1);
    } else {
      fast.take(side, price, qty, i);
      slow.send(side, price, qty, i, false);
    }
    if (i % 50) continue;
    for (const s of [BUY, SELL]) {
      const want = new Int32Array(60);
      for (const o of slow.orders) if (o.side === s) want[o.price] += o.qty;
      assert.deepEqual(fast.depth[s], want, `depth after order ${i}`);
    }
    const prices = (s) => slow.orders.filter((o) => o.side === s).map((o) => o.price);
    assert.deepEqual(fast.best, [Math.max(-1, ...prices(BUY)), Math.min(60, ...prices(SELL))]);
  }
  assert.ok(trades.length > 5000);
  assert.deepEqual(trades, slow.trades);
});

test('the market conserves shares and cash, and its price follows the hidden value', () => {
  const market = new Market(3);
  let gap = 0;
  let spread = 0;
  for (let i = 0; i < 600; i++) {
    market.run(0.2);
    if (i === 100) { market.send(BUY, 300); market.place(SELL, Math.ceil(market.mid) + 6, 100); }
    if (i === 300) market.news(40);
    gap += Math.abs(market.mid - market.value) / 600;
    spread += (market.book.best[SELL] - market.book.best[BUY]) / 600;
    assert.ok(market.book.best[BUY] < market.book.best[SELL], 'the book never stays crossed');
  }
  const sum = (key) => market.accounts.reduce((a, x) => a + x[key], 0);
  assert.equal(sum('shares'), 0);
  assert.equal(sum('cash'), 0);
  assert.ok(market.accounts[YOU].shares >= 200);
  assert.ok(gap < 8, `average gap ${gap} ticks`);
  assert.ok(spread < 4, `average spread ${spread} ticks`);
  for (const who of [NOISE, MAKER, INFORMED]) assert.ok(market.volume[who] > 1000);
});

test('the benchmark trades and finishes', () => {
  const { count, trades, ms } = bench(50_000);
  assert.ok(count === 50_000 && trades > 1000 && ms > 0);
});
