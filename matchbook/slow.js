// An order book with nothing clever in it, to check the fast one against.
import { BUY } from './engine.js';

/** The obvious, slow order book: a list, sorted afresh for every trade. */
export class SlowBook {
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
