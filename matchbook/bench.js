// Times the engine on a realistic mix: most orders on a real exchange are cancelled, not traded.
import { random } from '../js/random.js';
import { BUY, SELL, Book } from './engine.js';

const MID = 10_000;
const RECENT = 4096; // cancels pick from the last few thousand orders

/** 45% new orders, 45% cancels, 10% that trade. The orders are drawn up before the clock starts. */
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
  run(); // once to warm up the compiler
  return run();
}

if (globalThis.WorkerGlobalScope) self.onmessage = () => self.postMessage(bench());
