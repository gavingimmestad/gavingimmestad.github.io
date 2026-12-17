// Times the engine on a realistic mix: most orders on a real exchange are cancelled, not traded.
import { random } from '../js/random.js';
import { BUY, SELL, Book } from './engine.js';

const MID = 10_000;
const RECENT = 4096; // cancels pick from the last few thousand orders

/** 45% new orders, 45% cancels, 10% that trade, all drawn up before the clock starts. The fastest of five runs, the one least disturbed. */
export function bench(count = 2_000_000, seed = 1) {
  const rand = random(seed);
  const kind = new Uint8Array(count);
  const side = new Uint8Array(count);
  const price = new Int32Array(count);
  const qty = new Int32Array(count);
  const pick = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    const u = rand();
    kind[i] = u < 0.45 ? 0 : u < 0.9 ? 1 : 2;
    side[i] = rand() < 0.5 ? BUY : SELL;
    const away = 1 + Math.floor((rand() ** -0.6 - 1) * 4);
    price[i] = side[i] === BUY ? Math.max(0, MID - away) : Math.min(19_999, MID + away);
    qty[i] = 1 + Math.floor(rand() * 100);
    pick[i] = Math.floor(rand() * RECENT);
  }
  const run = () => {
    const book = new Book({ capacity: 1 << 21 });
    const ids = new Float64Array(RECENT);
    let trades = 0;
    book.onTrade = () => { trades++; };
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      if (kind[i] === 0) ids[i % RECENT] = book.limit(side[i], price[i], qty[i]);
      else if (kind[i] === 1) book.cancel(ids[pick[i]]);
      else book.market(side[i], qty[i]);
    }
    return { count, trades, ms: performance.now() - start };
  };
  const runs = Array.from({ length: 5 }, run);
  return runs.reduce((best, r) => (r.ms < best.ms ? r : best));
}

/** The obvious book: one sorted list a side. It finds its place quickly, but everything behind has to shuffle along. */
export class ListBook {
  constructor() {
    this.sides = [[], []];
    this.orders = new Map();
    this.last = 0;
  }
  #place(list, key) { // how many orders go before this one
    let [lo, hi] = [0, list.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] < key) lo = mid + 1; else hi = mid;
    }
    return lo;
  }
  limit(side, price, qty) {
    const id = ++this.last;
    const key = (side === BUY ? -price : price) * 2 ** 32 + id; // best price first, then first come
    const list = this.sides[side];
    list.splice(this.#place(list, key), 0, key);
    this.orders.set(id, { side, key, qty });
    return id;
  }
  cancel(id) {
    const order = this.orders.get(id);
    if (!order) return false;
    this.orders.delete(id);
    const list = this.sides[order.side];
    list.splice(this.#place(list, order.key), 1);
    return true;
  }
}

export const WAITING = [100, 1000, 10_000, 100_000];

/** Nanoseconds for a new order or a cancel while `waiting` orders sit in the book, none of them trading. */
export function growth(book, waiting, steps) {
  const rand = random(1);
  const draw = () => { const side = rand() < 0.5 ? BUY : SELL; return [side, side === BUY ? MID - 1 - Math.floor(rand() * 2000) : MID + 1 + Math.floor(rand() * 2000)]; };
  const first = Array.from({ length: waiting }, draw).sort((a, b) => Math.abs(a[1] - MID) - Math.abs(b[1] - MID)); // best prices first, so the list fills from the front
  const ids = first.map(([side, price]) => book.limit(side, price, 100));
  const next = Array.from({ length: steps }, () => [Math.floor(rand() * waiting), ...draw()]);
  const run = (from, to) => {
    for (let i = from; i < to; i++) {
      const [k, side, price] = next[i];
      book.cancel(ids[k]);
      ids[k] = book.limit(side, price, 100);
    }
  };
  const part = Math.floor(steps / 6);
  let best = Infinity; // the fastest sixth
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    run(i * part, (i + 1) * part);
    best = Math.min(best, performance.now() - start);
  }
  return (best * 1e6) / part / 2;
}

if (globalThis.WorkerGlobalScope) {
  self.onmessage = () => {
    self.postMessage(bench());
    for (const book of [new Book(), new ListBook()]) growth(book, WAITING[0], 60_000); // warm up the compiler
    WAITING.forEach((waiting, row) => self.postMessage({ row, times: [
      growth(new Book({ capacity: 1 << 18 }), waiting, 600_000), growth(new ListBook(), waiting, 60_000)] }));
    self.postMessage({ done: true });
  };
}
