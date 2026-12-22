// The programs at the top of the page, and on the tour. Each preview runs on the program's own engine,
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
function bars(canvas, still, { views, limits, from, to, hold = 3.5 }) {
  let turn = 0;
  let since = 0;
  let before = views[0].values.map(() => 0);
  let settled = false;
  return (dt) => {
    since += dt;
    if (!still && since > hold) { before = views[turn].values; turn = (turn + 1) % views.length; since = 0; settled = false; }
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

async function svb(canvas, still) {
  const { EQUITY, QUARTERS } = await import('../work/svb/filed.js');
  const lost = QUARTERS.map((q) => (q.held - q.heldWorth) / 1000);
  const views = lost.map((_, now) => ({
    words: `${new Date(QUARTERS[now].end).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: $${lost[now].toFixed(1)}bn lost, $${(EQUITY[now] / 1000).toFixed(1)}bn of equity`,
    values: lost.map((v, i) => (i <= now ? v : 0)),
  }));
  return bars(canvas, still, { views: still ? [views[3]] : views, limits: EQUITY.map((e) => e / 1000), from: 0, to: 18, hold: 1.8 });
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

const PREVIEWS = { matchbook, contagion, tenor, covenant, ballast, recalc, joinery, lookout, svb };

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
