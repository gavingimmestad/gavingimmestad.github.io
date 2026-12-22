// The programs at the top of the page. Each preview runs on the program's own engine, loads
// only when the section is near, and stops when it's off screen.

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

const PREVIEWS = { matchbook, contagion, ballast, recalc };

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
