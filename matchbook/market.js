// A small market on the order book: noise traders, informed traders, a market maker, and you.
// The stock has a hidden value that only the informed traders know. They push the price towards it,
// the market maker has to work it out from the orders it sees.
import { normal, random } from '../js/random.js';
import { BUY, Book, SELL } from './engine.js';

export const [NOISE, YOU, MAKER, INFORMED] = [0, 1, 2, 3];
export const TICK = 0.01; // dollars
export const COLUMN = 0.1; // seconds of market in one column of the history
export const COLUMNS = 640;
export const REACH = 120; // ticks recorded either side of the middle

const START = 10_000; // $100.00
const STEP = 0.02; // seconds between decisions
const WHEEL = 1024; // the noise orders to cancel, filed under the column they expire in

export class Market {
  /** `informed` is how many times a second somebody who knows what the stock is worth looks for a wrong price. */
  constructor(seed = 1, { informed = 8 } = {}) {
    this.rand = random(seed);
    this.informed = informed;
    this.time = 0;
    this.owed = 0; // time asked for but not yet run
    this.value = START;
    this.last = START;
    this.accounts = [0, 1, 2, 3].map(() => ({ shares: 0, cash: 0 })); // cash in ticks, so sums stay exact
    this.volume = [0, 0, 0, 0];
    this.mine = new Map(); // your resting orders: id -> { side, price }
    this.trades = [];
    this.columns = [];
    this.ticks = 0;
    this.wheel = Array.from({ length: WHEEL }, () => []);
    this.quotes = [];
    this.flow = 0; // recent buying less selling, which is all the market maker can go on
    this.book = new Book();
    this.book.onTrade = (...trade) => this.#traded(...trade);
    for (let i = 0; i < 260; i++) this.#noiseOrder();
    this.run(2);
  }

  /** Halfway between the best bid and the best ask, in ticks. */
  get mid() {
    const { best, resting } = this.book;
    return resting[BUY] && resting[SELL] ? (best[BUY] + best[SELL]) / 2 : this.last;
  }

  /** What an account has made, in dollars, with its shares valued at the middle price. */
  profit(who) {
    const { shares, cash } = this.accounts[who];
    return (cash + shares * this.mid) * TICK;
  }

  /** Your market order. Returns how many shares traded. */
  send(side, qty) { return this.book.market(side, qty, YOU); }

  /** Your limit order. */
  place(side, price, qty) {
    const id = this.book.limit(side, price, qty, YOU);
    if (id) this.mine.set(id, { side, price });
    return id;
  }

  cancelMine() {
    for (const id of this.mine.keys()) this.book.cancel(id);
    this.mine.clear();
  }

  /** News moves what the stock is worth. Only the informed traders hear it. */
  news(ticks) { this.value += ticks; }

  run(seconds) {
    for (this.owed += seconds; this.owed > STEP - 1e-9; this.owed -= STEP) this.#step();
  }

  /** The time to draw at: it moves smoothly between steps. */
  get now() { return this.time + this.owed; }

  #step() {
    this.ticks++;
    this.time = this.ticks * STEP;
    const { rand, book } = this;
    this.value += 4.5 * Math.sqrt(STEP) * normal(rand) + (START - this.value) * 0.003 * STEP;
    this.flow *= 1 - STEP / 0.8;

    for (let n = this.#arrivals(60); n > 0; n--) this.#noiseOrder();
    for (let n = this.#arrivals(9); n > 0; n--) book.market(rand() < 0.5 ? BUY : SELL, this.#size(4), NOISE);
    if (rand() < this.informed * STEP) this.#informed();
    if (this.ticks % 10 === 0) this.#quote();
    if (this.ticks % Math.round(COLUMN / STEP)) return;
    const due = this.wheel[(this.ticks * STEP / COLUMN + 0.5 | 0) % WHEEL];
    for (const id of due) book.cancel(id);
    due.length = 0;
    this.#record();
  }

  /** A Poisson number of events for one step, at `rate` a second. */
  #arrivals(rate) {
    const stop = Math.exp(-rate * STEP);
    let n = 0;
    for (let p = this.rand(); p > stop; p *= this.rand()) n++;
    return n;
  }

  #size(tens) { return 10 * (1 + Math.floor(-Math.log(1 - this.rand()) * tens)); }

  /** Noise traders leave orders mostly near the price, sometimes far from it, and lose patience. */
  #noiseOrder() {
    const { rand, book } = this;
    const side = rand() < 0.5 ? BUY : SELL;
    const towards = side === BUY ? -1 : 1;
    const anchor = book.resting[side ^ 1] ? book.best[side ^ 1] : START;
    let price = anchor + towards * (1 + Math.floor(((1 - rand()) ** -0.65 - 1) * 14));
    let qty = this.#size(2);
    let life = -Math.log(1 - rand()) * 7;
    if (rand() < 0.006) { // now and then a big one waits at a round price
      price = 10 * Math.round((anchor + towards * (8 + 45 * rand())) / 10);
      qty = 400 + 100 * Math.floor(rand() * 9);
      life = 15 + 45 * rand();
      if ((price - anchor) * towards <= 0) return;
    }
    if (price < 1 || price >= book.levels - 1) return;
    const id = book.limit(side, price, qty, NOISE);
    const column = Math.round(this.time / COLUMN) + Math.max(1, Math.round(life / COLUMN));
    this.wheel[column % WHEEL].push(id);
  }

  /** Informed traders take any price that is wrong by more than it costs them. */
  #informed() {
    const { book, value } = this;
    const [bid, ask] = book.best;
    if (book.resting[SELL] && value > ask + 1.5) book.take(BUY, Math.floor(value - 1), Math.min(600, 10 * Math.ceil(5 * (value - ask))), INFORMED);
    else if (book.resting[BUY] && value < bid - 1.5) book.take(SELL, Math.ceil(value + 1), Math.min(600, 10 * Math.ceil(5 * (bid - value))), INFORMED);
  }

  /** The market maker quotes both sides, leaning its prices away from what it already holds. */
  #quote() {
    const { book, quotes } = this;
    for (const id of quotes) book.cancel(id);
    quotes.length = 0;
    const { shares } = this.accounts[MAKER];
    const centre = this.mid + this.flow * 0.004 - shares * 0.003;
    const half = 1.1 + Math.min(8, Math.abs(this.flow) * 0.006); // one-sided flow is a warning: stand back
    for (let level = 0; level < 4; level++) {
      const bid = Math.min(Math.floor(centre - half) - 2 * level, book.best[SELL] - 1);
      const ask = Math.max(Math.ceil(centre + half) + 2 * level, book.best[BUY] + 1);
      if (bid > 0 && shares < 3000) quotes.push(book.limit(BUY, bid, 50, MAKER));
      if (ask < book.levels && shares > -3000) quotes.push(book.limit(SELL, ask, 50, MAKER));
    }
  }

  #traded(price, qty, maker, taker, side, id) {
    const sign = side === BUY ? 1 : -1;
    this.accounts[taker].shares += sign * qty;
    this.accounts[taker].cash -= sign * qty * price;
    this.accounts[maker].shares -= sign * qty;
    this.accounts[maker].cash += sign * qty * price;
    this.volume[maker] += qty;
    this.volume[taker] += qty;
    this.flow += sign * qty;
    this.last = price;
    if (maker === YOU && !this.book.remaining(id)) this.mine.delete(id);
    this.trades.push({ time: this.time, price, qty, side, mine: maker === YOU || taker === YOU });
  }

  #record() {
    const { depth, best } = this.book;
    const base = Math.round(this.mid) - REACH;
    const cells = new Uint16Array(2 * REACH + 1);
    for (let i = 0; i < cells.length; i++) cells[i] = Math.min(65_535, (depth[BUY][base + i] | 0) + (depth[SELL][base + i] | 0));
    this.columns.push({ base, bid: best[BUY], ask: best[SELL], cells });
    if (this.columns.length > COLUMNS) this.columns.shift();
    const oldest = this.time - COLUMNS * COLUMN;
    if (this.trades[0]?.time < oldest) this.trades = this.trades.filter((t) => t.time >= oldest);
  }
}
