// A price-time priority limit order book: the core of an exchange.
//
// Prices are whole ticks. A resting order is a slot in some typed arrays, linked into the queue at
// its price, so adding, matching and cancelling allocate nothing, and a cancel goes straight to its
// order. Only finding the next best price walks anything: the empty levels up to it.

export const BUY = 0;
export const SELL = 1;

const SLOTS = 2 ** 22; // an id is generation * SLOTS + slot, so an old id can't cancel whoever has its slot now

export class Book {
  constructor({ levels = 20_000, capacity = 65_536 } = {}) {
    this.levels = levels;
    this.price = new Int32Array(capacity);
    this.qty = new Int32Array(capacity);
    this.side = new Uint8Array(capacity);
    this.owner = new Int32Array(capacity);
    this.generation = new Int32Array(capacity);
    this.next = new Int32Array(capacity); // slot 0 is never used, so 0 means "none"
    this.prev = new Int32Array(capacity);
    this.head = [new Int32Array(levels), new Int32Array(levels)];
    this.tail = [new Int32Array(levels), new Int32Array(levels)];
    this.depth = [new Int32Array(levels), new Int32Array(levels)]; // shares waiting at each price
    this.best = [-1, levels]; // the best bid and the best ask
    this.resting = [0, 0]; // orders on each side
    this.free = new Int32Array(capacity);
    this.freeCount = 0;
    for (let slot = capacity - 1; slot > 0; slot--) this.free[this.freeCount++] = slot;
    this.onTrade = null; // (price, qty, maker, taker, takerSide, makerId); it must not send orders
  }

  /** Trades what it can at `price` or better, then rests. Returns the resting order's id, or 0. */
  limit(side, price, qty, owner = 0) {
    this.#check(price, qty);
    const left = this.#match(side, price, qty, owner);
    return left ? this.#rest(side, price, left, owner) : 0;
  }

  /** Like `limit`, but never rests (immediate-or-cancel). Returns how much traded. */
  take(side, price, qty, owner = 0) {
    this.#check(price, qty);
    return qty - this.#match(side, price, qty, owner);
  }

  /** Trades at any price until it is filled or the other side is empty. Returns how much traded. */
  market(side, qty, owner = 0) {
    return this.take(side, side === BUY ? this.levels - 1 : 0, qty, owner);
  }

  /** Returns false if the order has already traded or been cancelled. */
  cancel(id) {
    if (!this.remaining(id)) return false;
    this.#remove(id % SLOTS);
    return true;
  }

  /** How much of an order is still waiting. */
  remaining(id) {
    const slot = id % SLOTS;
    return this.generation[slot] === (id - slot) / SLOTS ? this.qty[slot] : 0;
  }

  #check(price, qty) {
    if (!Number.isInteger(price) || price < 0 || price >= this.levels) throw new RangeError(`no price level ${price}`);
    if (!Number.isInteger(qty) || qty <= 0) throw new RangeError(`can't trade ${qty} shares`);
  }

  #match(side, limit, qty, owner) {
    const other = side ^ 1;
    while (qty && this.resting[other]) {
      const price = this.best[other];
      if (side === BUY ? price > limit : price < limit) break;
      const slot = this.head[other][price]; // best price first, and the longest wait first within it
      const traded = Math.min(qty, this.qty[slot]);
      const maker = this.owner[slot];
      const id = this.generation[slot] * SLOTS + slot;
      qty -= traded;
      if (traded === this.qty[slot]) {
        this.#remove(slot);
      } else {
        this.qty[slot] -= traded;
        this.depth[other][price] -= traded;
      }
      if (this.onTrade) this.onTrade(price, traded, maker, owner, side, id);
    }
    return qty;
  }

  #rest(side, price, qty, owner) {
    if (!this.freeCount) throw new Error('the book is full');
    const slot = this.free[--this.freeCount];
    const last = this.tail[side][price];
    this.price[slot] = price;
    this.qty[slot] = qty;
    this.side[slot] = side;
    this.owner[slot] = owner;
    this.prev[slot] = last;
    this.next[slot] = 0;
    if (last) this.next[last] = slot;
    else this.head[side][price] = slot;
    this.tail[side][price] = slot;
    this.depth[side][price] += qty;
    if (!this.resting[side]++ || (side === BUY ? price > this.best[BUY] : price < this.best[SELL])) this.best[side] = price;
    return this.generation[slot] * SLOTS + slot;
  }

  #remove(slot) {
    const side = this.side[slot];
    const price = this.price[slot];
    const before = this.prev[slot];
    const after = this.next[slot];
    if (before) this.next[before] = after;
    else this.head[side][price] = after;
    if (after) this.prev[after] = before;
    else this.tail[side][price] = before;
    this.depth[side][price] -= this.qty[slot];
    this.qty[slot] = 0;
    this.generation[slot]++;
    this.free[this.freeCount++] = slot;
    this.resting[side]--;
    if (price !== this.best[side] || this.head[side][price]) return;
    const step = side === BUY ? -1 : 1;
    let p = price;
    if (this.resting[side]) while (!this.head[side][p]) p += step;
    else p = side === BUY ? -1 : this.levels;
    this.best[side] = p;
  }
}
