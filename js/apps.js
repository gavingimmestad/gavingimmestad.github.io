// The programs at the top of the page. Each preview runs on the program's own engine,
// loads only when its section is near, and stops when it's off screen.

async function matchbook(canvas) {
  const [{ Market }, { Tape }] = await Promise.all([import('../matchbook/market.js'), import('../matchbook/view.js')]);
  const market = new Market(Date.now());
  market.run(25);
  const tape = new Tape(canvas, { ladder: 0 });
  return (dt) => {
    market.run(dt);
    tape.draw(market, dt);
  };
}

async function contagion(canvas, still) {
  const [{ cascade, makeStructure, makeSystem }, { Network }] = await Promise.all([import('../contagion/model.js'), import('../contagion/view.js')]);
  const structure = makeStructure(3);
  const system = makeSystem(structure, { capital: 0.07 });
  const network = new Network(canvas, { labels: false });
  network.setStructure(structure);
  network.setSystem(system);
  let next = 0;
  let wait = 1;
  const fail = () => {
    network.play(cascade(system, next));
    next = (next + 1) % 6; // the six big banks take turns
    wait = 2.5;
  };
  if (still) { fail(); network.finish(); }
  return (dt) => {
    network.draw(dt);
    if (network.playing || (wait -= dt) > 0) return;
    if (network.result) { network.setSystem(system); wait = 1.2; } else fail();
  };
}

async function ballast(canvas, still) {
  const [{ byYear, grouping, madeUp, truth }, { default: market }, { brightness, HeatMap }] = await Promise.all([import('../ballast/engine.js'), import('../ballast/market.js'), import('../ballast/view.js')]);
  const real = truth(market);
  const order = grouping(real.cov, market.names.length);
  const map = new HeatMap(canvas, { rows: order.length, columns: 81 });
  const methods = [['variance', 120], ['momentum', 12], ['sharpe', 120]]; // each gets a new made-up market
  let turn = 0;
  let years;
  let wait = 0;
  const start = () => {
    const [method, history] = methods[turn++ % methods.length];
    years = byYear(madeUp(real, turn), { method, history });
    map.cells = [];
  };
  const year = () => {
    const { value } = years.next();
    if (value) map.cells.push(order.map((i) => brightness(value.held[i])));
    return value;
  };
  start();
  if (still) while (year());
  return (dt) => {
    if ((wait -= dt) > 0) return;
    if (still || year()) wait = 0.04; else { wait = 2.5; start(); return; }
    map.draw();
  };
}

async function recalc(root, still) {
  const [{ EXAMPLES }, { Sheet, keyOf }, { show }] = await Promise.all([import('../recalc/examples.js'), import('../recalc/sheet.js'), import('../recalc/show.js')]);
  const sheet = new Sheet(EXAMPLES[0].cells);
  const cells = new Map();
  const table = document.createElement('table');
  const row = (...parts) => {
    const tr = table.insertRow();
    for (const [r, c, format, span = 1] of parts) {
      const td = tr.insertCell();
      td.colSpan = span;
      if (typeof r === 'string') { td.textContent = r; td.className = 'say'; } else cells.set(keyOf(r, c), { td, r, c, format });
    }
  };
  row(['Sales growth', 0, '', 2], [4, 1, 'percent'], ['each share', 0, '', 2], [8, 6, 'cents']);
  for (let r = 29; r < 35; r++) row(...Array.from({ length: 6 }, (_, c) => (r === 29 && c === 0 ? ['', 0, ''] : [r, c, c === 0 || r === 29 ? 'percent' : 'cents'])));
  root.append(table);
  const paint = () => { for (const { td, r, c, format } of cells.values()) td.textContent = show(sheet.value(r, c), format); };
  paint();
  const growth = ['11%', '14%', '9%', '5%', '2%', '8%'];
  let next = 0;
  let wait = 1.5;
  return (dt) => {
    if (still || (wait -= dt) > 0) return;
    wait = 2.6;
    const order = sheet.set([[4, 1, growth[next++ % growth.length]]]);
    paint();
    [keyOf(4, 1), ...order].filter((key) => cells.has(key)).forEach((key, i) => cells.get(key).td.animate(
      [{ backgroundColor: 'rgba(155, 123, 255, 0.8)' }, { backgroundColor: 'rgba(155, 123, 255, 0)' }], { duration: 900, delay: i * 28, easing: 'ease-out' }));
  };
}

/** Clears a canvas at the screen's resolution and writes a few words along the top. */
function begin(canvas, words) {
  const { clientWidth: w, clientHeight: h } = canvas;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(h * dpr)];
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = '#a6acbf';
  ctx.fillText(words, 18, 28);
  return { ctx, w, h };
}

/** Bars from a zero line that glide from one view to the next. A bar past its limit, drawn as dashes, turns pink. */
function bars(canvas, still, { views, limits, from, to }) {
  let turn = 0;
  let since = 0;
  let before = views[0].values.map(() => 0);
  let settled = false;
  return (dt) => {
    since += dt;
    if (!still && since > 3.5) { before = views[turn].values; turn = (turn + 1) % views.length; since = 0; settled = false; }
    if (settled && !still) return;
    const moved = still ? 1 : 1 - (1 - Math.min(1, since / 0.9)) ** 3;
    settled = moved === 1;
    const { ctx, w, h } = begin(canvas, views[turn].words);
    const y = (v) => 48 + ((to - v) / (to - from)) * (h - 66);
    const step = (w - 36) / limits.length;
    views[turn].values.forEach((value, i) => {
      const v = before[i] + (value - before[i]) * moved;
      ctx.fillStyle = v / limits[i] > 1 ? '#e0518f' : '#22a9d0';
      ctx.beginPath();
      ctx.roundRect(18 + (i + 0.18) * step, Math.min(y(v), y(0)), step * 0.64, Math.max(2, Math.abs(y(v) - y(0))), 4);
      ctx.fill();
    });
    ctx.fillStyle = '#4a5063';
    ctx.fillRect(18, y(0) - 0.5, w - 36, 1);
    ctx.strokeStyle = '#eceef6';
    ctx.setLineDash([5, 4]);
    limits.forEach((limit, i) => { ctx.beginPath(); ctx.moveTo(18 + i * step, y(limit)); ctx.lineTo(18 + (i + 1) * step, y(limit)); ctx.stroke(); });
  };
}

async function tenor(canvas, still) {
  const { after, judge, LIMITS, START } = await import('../tenor/bank.js');
  const swapped = { ...START, swap: 160e6, length: 10 };
  const views = [['Six shocks to interest rates, and the limit', START], ['Swap $160m for ten years', swapped], ['Then borrow for ten years too', { ...swapped, borrow: 10 }]]
    .map(([words, plan]) => ({ words, values: Object.values(judge(after(plan)).value) }));
  return bars(canvas, still, { views, limits: views[0].values.map(() => -LIMITS.value), from: -0.5, to: 0.5 });
}

async function covenant(canvas, still) {
  const [{ ASKED, COMPANY, simulate }, { random }] = await Promise.all([import('../covenant/engine.js'), import('./random.js')]);
  const LIVES = 300;
  const terms = [['As it asked', ASKED], ['Ten years, more cash kept', { ...ASKED, years: 10, keep: 1900 }]].map(([name, loan]) => [name, simulate(COMPANY, loan).byYear]);
  const rand = random(7);
  let turn = 0;
  let words;
  let years;
  let failsIn; // the year each square fails, if it does. A square is one in 300 of the simulated lives
  let year;
  let wait;
  const start = () => {
    const [name, byYear] = terms[turn++ % terms.length];
    const places = Array.from({ length: LIVES }, (_, i) => [rand(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
    failsIn = Array(LIVES).fill(Infinity);
    let sofar = 0;
    byYear.forEach((share, y) => { for (sofar += share; LIVES - places.length < Math.round(sofar * LIVES);) failsIn[places.pop()] = y + 1; });
    [words, years, year, wait] = [name, byYear.length, still ? byYear.length : 0, 0];
  };
  start();
  return (dt) => {
    if ((wait -= dt) > 0) return;
    if (!still && year === years) start();
    else if (!still) year++;
    wait = year === years ? 3 : 0.55;
    const failed = failsIn.filter((y) => y <= year).length;
    const { ctx, w, h } = begin(canvas, year < years ? `${words}: year ${year} of ${years}, ${failed} of ${LIVES} failed` : `${words}: ${failed} of ${LIVES} failed`);
    const columns = Math.ceil(Math.sqrt((LIVES * (w - 36)) / (h - 60)));
    const size = Math.min((w - 36) / columns, (h - 60) / Math.ceil(LIVES / columns));
    failsIn.forEach((y, i) => {
      const small = y <= year ? 0.45 : 0.78; // smaller as well as pink
      ctx.fillStyle = y <= year ? '#e0518f' : '#22a9d0';
      ctx.fillRect((w - columns * size) / 2 + ((i % columns) + (1 - small) / 2) * size, 44 + (Math.floor(i / columns) + (1 - small) / 2) * size, small * size, small * size);
    });
  };
}

// A small shop's till, made with the database's own SQL, and three things to ask about it.
const TILL = `CREATE TABLE shops (id INTEGER PRIMARY KEY, name TEXT);
  INSERT INTO shops (name) VALUES ('Copper Kettle'), ('Velvet Anchor'), ('Paper Lantern'), ('Lucky Teapot'), ('Hollow Clock'), ('Salted Acorn');
  CREATE TABLE cash AS WITH RECURSIVE n (id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM n WHERE id < 900)
    SELECT id, 1 + id * 7 % 6 AS shop_id, date('2026-01-01', '+' || (id / 3) || ' days') AS day, 40 + id * 7919 % 4801 AS amount FROM n`;
const ASKS = [`SELECT name, sum(amount) AS taken
FROM shops
JOIN cash ON shop_id = shops.id
GROUP BY name
ORDER BY taken DESC
LIMIT 4`, `SELECT day, amount,
  sum(amount) OVER (ORDER BY cash.id)
    AS so_far
FROM cash
WHERE shop_id = 3
LIMIT 4`, `SELECT name, max(amount) AS best
FROM shops, cash
WHERE shop_id = shops.id
  AND day LIKE '2026-03%'
GROUP BY shops.id
HAVING best > 4600`];

async function joinery(root, still) {
  const [{ Database }, { paintSql }] = await Promise.all([import('../joinery/database.js'), import('../joinery/paint.js')]);
  const db = new Database();
  db.run(TILL);
  const [text, table] = [document.createElement('pre'), document.createElement('table')];
  root.append(text, table);
  let ask = 0;
  let typed = still ? Infinity : 0;
  let wait = 0;
  const type = () => {
    paintSql(text, ASKS[ask].slice(0, typed));
    if (typed < ASKS[ask].length) return;
    const [{ rows }] = db.run(ASKS[ask]);
    for (const [i, row] of rows.entries()) {
      const tr = table.insertRow();
      for (const v of row) tr.insertCell().textContent = typeof v === 'number' ? v.toLocaleString('en-US') : v;
      if (!still) tr.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: i * 90, fill: 'backwards' });
    }
    wait = 3.2;
  };
  if (still) type();
  return (dt) => {
    if (still) return;
    if (wait > 0) {
      wait -= dt;
      if (wait <= 0) { ask = (ask + 1) % ASKS.length; typed = 0; table.replaceChildren(); }
      return;
    }
    const before = Math.floor(typed);
    typed += dt * 60; // letters a second
    if (Math.floor(typed) > before) type();
  };
}

const PASTED = ['https://www.paypal.com.secure-login.ru/signin', 'https://www.xn--80ak6aa92e.com/', 'https://google.com@203.0.113.9/invoice.exe', 'https://www.nytimes.com/section/business'];

async function lookout(root, still) {
  const [{ look }, { show }] = await Promise.all([import('../lookout/link.js'), import('../lookout/view.js')]);
  const [text, finds] = [document.createElement('pre'), document.createElement('div')];
  finds.className = 'finds';
  root.append(text, finds);
  let [at, typed, wait] = [0, 0, 0];
  const type = () => {
    text.textContent = PASTED[at].slice(0, typed);
    if (typed < PASTED[at].length) return;
    show(finds, look(PASTED[at]).slice(0, 3));
    wait = 3.6;
  };
  if (still) { typed = Infinity; type(); }
  return (dt) => {
    if (still) return;
    if (wait > 0) {
      wait -= dt;
      if (wait <= 0) { at = (at + 1) % PASTED.length; typed = 0; finds.replaceChildren(); }
      return;
    }
    const before = Math.floor(typed);
    typed += dt * 40; // letters a second
    if (Math.floor(typed) > before) type();
  };
}

/** A line through points already in pixels. */
function curve(ctx, points, colour) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

async function strike(canvas, still) {
  const { payoff, price } = await import('../strike/engine.js');
  const deal = { kind: 'call', spot: 100, strike: 100, t: 1, vol: 0.25, rate: 0.04 };
  let time = 0;
  return (dt) => {
    time = still ? 6 : (time + dt * 1.6) % 14; // twelve months, then a rest
    const months = Math.max(0, 12 - time);
    const { ctx, w, h } = begin(canvas, months > 0.05 ? `The right to buy at $100, with ${Math.ceil(months)} ${Math.ceil(months) === 1 ? 'month' : 'months'} left` : 'Out of time: only what it pays is left');
    const at = (value) => Array.from({ length: 81 }, (_, i) => { const spot = 60 + i; return [18 + (i / 80) * (w - 36), h - 22 - (value({ ...deal, spot, t: months / 12 }) / 44) * (h - 70)]; });
    curve(ctx, at((d) => payoff(d, d.spot)), '#9b7bff');
    if (months > 0.05) curve(ctx, at(price), '#22a9d0');
  };
}

async function payoff(canvas, still) {
  const { comparePlans } = await import('../payoff/loan.js');
  const { plan, base, interestSaved } = comparePlans({ amount: 350000, ratePct: 6.5, years: 30, extraMonthly: 200 });
  let time = 0;
  return (dt) => {
    time = still ? 30 : (time + dt * 5) % 45; // thirty years, then a rest
    const now = Math.min(30, time);
    const { ctx, w, h } = begin(canvas, now < 30 ? `$350,000 at 6.5%: year ${Math.floor(now) + 1}` : `$200 a month extra saves $${Math.round(interestSaved).toLocaleString('en-US')}`);
    const x = (month) => 18 + (month / 360) * (w - 36);
    const y = (owed) => h - 18 - (owed / 350000) * (h - 66);
    ctx.fillStyle = '#4a5063';
    ctx.fillRect(18, h - 18.5, w - 36, 1);
    for (const [{ rows }, colour] of [[base, '#9b7bff'], [plan, '#22a9d0']]) curve(ctx, [[x(0), y(350000)], ...rows.filter((_, i) => i + 1 <= now * 12).map((row, i) => [x(i + 1), y(row.balance)])], colour);
  };
}

async function darts(canvas, still) {
  const { Board } = await import('../darts/board.js');
  const board = new Board(canvas);
  if (still) board.throw(9000);
  return (dt) => {
    if (!still) { if (board.thrown > 30000) board.clear(); board.throw(Math.ceil(dt * (120 + board.thrown * 0.35))); }
    board.draw();
  };
}

// sieve's "Good businesses", one rule at a time, and how many companies are left. test/front.test.mjs works these out again
const LEFT = [['US companies up to $100 billion, banks left out', 2155], ['Earn 15% on their capital', 346], ['…and keep 8% of sales as cash', 227], ['…and owe under 60% of what they own', 138],
  ['…and made money five years running', 108], ['…and are worth $300m, with no warnings', 96]];

async function sieve(canvas, still) {
  const { random } = await import('./random.js');
  const rand = random(5);
  const EACH = 8; // companies to a dot
  const dots = Array.from({ length: Math.round(LEFT[0][1] / EACH) }, () => rand());
  const order = dots.map((_, i) => i).sort((a, b) => dots[a] - dots[b]); // who goes first
  let step = still ? LEFT.length - 1 : 0;
  let wait = 2;
  return (dt) => {
    if (!still && (wait -= dt) < 0) { step = (step + 1) % LEFT.length; wait = step === LEFT.length - 1 ? 4 : 1.8; }
    const { ctx, w, h } = begin(canvas, `${LEFT[step][0]}: ${LEFT[step][1].toLocaleString('en-US')}`);
    const columns = Math.ceil(Math.sqrt((dots.length * (w - 36)) / (h - 62)));
    const size = Math.min((w - 36) / columns, (h - 62) / Math.ceil(dots.length / columns));
    const kept = new Set(order.slice(0, Math.round(LEFT[step][1] / EACH)));
    dots.forEach((_, i) => {
      const small = kept.has(i) ? 0.72 : 0.3;
      ctx.fillStyle = kept.has(i) ? '#22a9d0' : '#3a4055';
      ctx.fillRect(18 + ((i % columns) + (1 - small) / 2) * size, 44 + (Math.floor(i / columns) + (1 - small) / 2) * size, small * size, small * size);
    });
  };
}

async function chain(canvas, still) {
  const [{ Chain }, data] = await Promise.all([import('../chain/engine.js'), fetch(new URL('../chain/links.json', import.meta.url)).then((r) => r.json())]);
  const map = new Chain(data);
  const weight = (id) => map.company(id).suppliers.length + map.company(id).customers.length;
  const best = (links) => links.map((l) => l.id).sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1)).slice(0, 6);
  const turns = ['AAPL', 'BA', 'WMT', 'NVDA', 'TSM'].map((id) => { const c = map.company(id); return { id, left: best(c.suppliers), right: best(c.customers), words: `${c.name}: ${c.suppliers.length} suppliers, ${c.customers.length} customers` }; });
  let turn = 0;
  let since = 0;
  return (dt) => {
    since += dt;
    if (!still && since > 4.5) { turn = (turn + 1) % turns.length; since = 0; }
    const grown = still ? 1 : 1 - (1 - Math.min(1, since / 0.9)) ** 3;
    const { id, left, right, words } = turns[turn];
    const { ctx, w, h } = begin(canvas, words);
    ctx.font = '600 12px ui-monospace, Consolas, monospace';
    ctx.textBaseline = 'middle';
    const middle = 44 + (h - 60) / 2;
    for (const [ids, x, colour, align] of [[left, 78, '#9b7bff', 'right'], [right, w - 78, '#22a9d0', 'left']]) {
      ids.forEach((name, i) => {
        const y = 44 + ((i + 0.5) / ids.length) * (h - 60);
        const end = w / 2 + Math.sign(x - w / 2) * 34;
        ctx.globalAlpha = grown * 0.7;
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo((x + end) / 2, y, (x + end) / 2, middle, end, middle);
        ctx.stroke();
        ctx.globalAlpha = grown;
        ctx.fillStyle = '#d5d9e6';
        ctx.textAlign = align;
        ctx.fillText(name.length > 8 ? `${name.slice(0, 7)}…` : name, x + (align === 'right' ? -7 : 7), y);
      });
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0c0f17';
    ctx.strokeStyle = '#5ee7ff';
    ctx.beginPath();
    ctx.roundRect(w / 2 - 34, middle - 16, 68, 32, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eceef6';
    ctx.textAlign = 'center';
    ctx.font = '700 14px ui-monospace, Consolas, monospace';
    ctx.fillText(id, w / 2, middle + 1);
  };
}

const PREVIEWS = { matchbook, contagion, strike, sieve, chain, tenor, covenant, payoff, ballast, recalc, joinery, darts, lookout };

export function startApps(section) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const near = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    for (const root of section.querySelectorAll('[data-live]')) {
      PREVIEWS[root.dataset.live](root, still).then((frame) => play(root, frame, still));
    }
  }, { rootMargin: '400px' });
  near.observe(section);
}

function play(root, frame, still) {
  if (still) {
    frame(0);
    addEventListener('resize', () => frame(0));
    return;
  }
  let visible = false;
  let running = false;
  let last = 0;
  const step = (now) => {
    running = visible;
    if (!running) return;
    frame(Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
    requestAnimationFrame(step);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible || running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(step);
  }).observe(root);
}
