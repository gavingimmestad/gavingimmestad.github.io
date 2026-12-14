// The hero: an autopilot that dives through famous places, and an explore mode you can steer.

import { FractalRenderer, paintAscii } from './fractal.js';
import { DIVES, FORMULAS, PALETTE_NAMES, RAMPS, formatZoom, iterationsFor } from './math.js';

const FORMULA_NAMES = Object.keys(FORMULAS);

const RATE = 0.9; // average doublings of zoom per second during a dive
const HOLD = 4; // seconds at the bottom of a dive before the next one
const FADE = 700; // ms, matches the CSS opacity transition
const MIN_WIDTH = 2e-13; // past this, doubles run out of digits for the centre
const CELL_W = 9; // ASCII cells in CSS pixels, twice as tall as wide
const CELL_H = 18;
const MONO = 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace';
const STILL = { re: -0.7453, im: 0.1127, width: 0.012, formula: 'mandelbrot', palette: 'ocean' };

export function startHero(hero) {
  const $ = (sel) => hero.querySelector(sel);
  const canvas = $('#fractal');
  const asciiCanvas = $('#fractal-ascii');
  const readout = $('#readout');
  const exploreButton = document.getElementById('explore');
  const autopilotButton = $('#autopilot');
  const asciiButton = $('#ascii');
  const paletteSelect = $('#palette');
  const formulaSelect = $('#formula');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new FractalRenderer(canvas);
  } catch {
    hero.classList.add('no-webgl');
    readout.textContent = 'The live fractal needs WebGL2, which this browser does not offer.';
    return;
  }
  for (const name of PALETTE_NAMES) paletteSelect.add(new Option(name, name));
  for (const [name, f] of Object.entries(FORMULAS)) formulaSelect.add(new Option(f.label, name));

  const state = {
    view: reduceMotion ? { ...STILL } : { ...FORMULAS.mandelbrot.home, formula: 'mandelbrot', palette: DIVES[0].palette },
    label: reduceMotion ? 'Seahorse Valley' : '',
    autopilot: !reduceMotion,
    plan: null,
    fading: false,
    ascii: true, // the default look: coloured characters, like the terminal explorer
    exploring: false,
    userPalette: null,
    zoomAnim: null,
    cycle: 0,
    quality: 0.6,
    visible: true,
    dirty: true,
    lost: false,
  };
  let diveIndex = 0;

  // ---- autopilot -------------------------------------------------------------------------
  function newPlan(now) {
    const dive = DIVES[diveIndex++ % DIVES.length];
    const formula = dive.formula ?? 'mandelbrot';
    const home = FORMULAS[formula].home;
    const doublings = Math.log2(home.width / dive.width);
    return { dive, formula, home, doublings, start: now, duration: doublings / RATE };
  }

  /** Zoom in on the target with an ease in and out, drifting it to the middle by the end. */
  function planView(plan, now) {
    const t = Math.min(1, (now - plan.start) / 1000 / plan.duration);
    const e = t * t * (3 - 2 * t);
    const k = 2 ** (-plan.doublings * e);
    const { dive, home } = plan;
    // k alone would pin the target where it sat at the start: far off-centre for the antenna's copies
    return {
      re: dive.re + (home.re - dive.re) * k * (1 - e),
      im: dive.im + (home.im - dive.im) * k * (1 - e),
      width: home.width * k,
      formula: plan.formula,
      palette: state.userPalette ?? dive.palette,
    };
  }

  function fadeThen(fn) {
    if (state.fading) return;
    state.fading = true;
    hero.classList.add('fading');
    setTimeout(() => {
      fn();
      state.fading = false;
      state.dirty = true;
      hero.classList.remove('fading');
    }, reduceMotion ? 0 : FADE);
  }

  function setAutopilot(on) {
    if (on === state.autopilot) return;
    state.autopilot = on;
    autopilotButton.setAttribute('aria-pressed', String(on));
    if (on) fadeThen(() => (state.plan = newPlan(performance.now())));
    else state.plan = null;
    state.dirty = true;
  }

  // ---- moving around ---------------------------------------------------------------------
  const flip = () => FORMULAS[state.view.formula].flip;
  const box = () => canvas.getBoundingClientRect();

  function setView(view) {
    state.view = view;
    state.dirty = true;
    scheduleHash();
  }

  function zoomAt(px, py, factor) {
    const r = box();
    const v = state.view;
    const s = v.width / r.width;
    const re = v.re + (px - r.width / 2) * s;
    const im = v.im + flip() * (r.height / 2 - py) * s;
    const width = Math.min(FORMULAS[v.formula].home.width * 1.6, Math.max(MIN_WIDTH, v.width * factor));
    const f = width / v.width;
    setView({ ...v, re: re + (v.re - re) * f, im: im + (v.im - im) * f, width });
  }

  function panBy(dx, dy) {
    const s = state.view.width / box().width;
    setView({ ...state.view, re: state.view.re - dx * s, im: state.view.im + flip() * dy * s });
  }

  function animateZoom(px, py, factor, ms = 380) {
    setAutopilot(false);
    state.zoomAnim = { px, py, left: Math.log(factor), rate: Math.log(factor) / ms };
  }

  function goHome(formula = state.view.formula) {
    setAutopilot(false);
    const palette = state.userPalette ?? state.view.palette;
    setView({ ...FORMULAS[formula].home, formula, palette });
    formulaSelect.value = formula;
    state.label = '';
  }

  const pointers = new Map();
  const isSurface = (el) => el === canvas || el === asciiCanvas;

  hero.addEventListener('pointerdown', (e) => {
    if (!state.exploring || !isSurface(e.target)) return;
    e.target.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    hero.classList.add('dragging');
    setAutopilot(false);
  });
  hero.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (pointers.size === 1) {
      panBy(cur.x - prev.x, cur.y - prev.y);
    } else if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(cur.x - other.x, cur.y - other.y);
      const r = box();
      if (before > 0 && after > 0) zoomAt((cur.x + other.x) / 2 - r.left, (cur.y + other.y) / 2 - r.top, before / after);
      panBy((cur.x - prev.x) / 2, (cur.y - prev.y) / 2);
    }
    pointers.set(e.pointerId, cur);
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) hero.classList.remove('dragging');
  };
  hero.addEventListener('pointerup', release);
  hero.addEventListener('pointercancel', release);

  hero.addEventListener(
    'wheel',
    (e) => {
      if (!state.exploring) return;
      e.preventDefault();
      setAutopilot(false);
      const r = box();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(Math.max(-200, Math.min(200, dy)) * 0.0016));
    },
    { passive: false },
  );

  hero.addEventListener('dblclick', (e) => {
    if (!state.exploring || !isSurface(e.target)) return;
    const r = box();
    animateZoom(e.clientX - r.left, e.clientY - r.top, e.shiftKey ? 4 : 0.25);
  });

  window.addEventListener('keydown', (e) => {
    if (!state.exploring || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('button, select, a') && (e.key === ' ' || e.key === 'Enter')) return;
    if (e.target.closest?.('select') && e.key.startsWith('Arrow')) return;
    const r = box();
    const step = Math.min(r.width, r.height) * 0.12;
    switch (e.key) {
      case 'Escape': exitExplore(); break;
      case ' ': setAutopilot(!state.autopilot); break;
      case 'a': toggleAscii(); break;
      case 'r': goHome(); break;
      case 'p': pickPalette(PALETTE_NAMES[(PALETTE_NAMES.indexOf(state.view.palette) + 1) % PALETTE_NAMES.length]); break;
      case 'f': goHome(FORMULA_NAMES[(FORMULA_NAMES.indexOf(state.view.formula) + 1) % FORMULA_NAMES.length]); break;
      case '+': case '=': animateZoom(r.width / 2, r.height / 2, 0.5); break;
      case '-': case '_': animateZoom(r.width / 2, r.height / 2, 2); break;
      case 'ArrowLeft': setAutopilot(false); panBy(step, 0); break;
      case 'ArrowRight': setAutopilot(false); panBy(-step, 0); break;
      case 'ArrowUp': setAutopilot(false); panBy(0, step); break;
      case 'ArrowDown': setAutopilot(false); panBy(0, -step); break;
      default: return;
    }
    e.preventDefault();
  });

  // ---- explore mode, links to a view ------------------------------------------------------
  function enterExplore() {
    state.exploring = true;
    hero.classList.add('exploring');
    document.body.classList.add('exploring');
    hero.setAttribute('tabindex', '-1');
    hero.focus({ preventScroll: true });
    state.dirty = true;
    scheduleHash();
  }

  function exitExplore() {
    state.exploring = false;
    hero.classList.remove('exploring', 'dragging');
    document.body.classList.remove('exploring');
    pointers.clear();
    history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo({ top: 0, behavior: 'instant' });
    exploreButton.focus({ preventScroll: true });
    state.dirty = true;
  }

  let hashTimer = 0;
  function scheduleHash() {
    if (!state.exploring) return;
    clearTimeout(hashTimer);
    hashTimer = setTimeout(() => {
      if (!state.exploring || state.autopilot) return;
      const v = state.view;
      history.replaceState(null, '', `#view=${v.re},${v.im},${v.width},${v.formula},${v.palette}`);
    }, 400);
  }

  function viewFromHash() {
    const m = location.hash.match(/^#view=([^,]+),([^,]+),([^,]+),(\w+),(\w+)$/);
    if (!m) return null;
    const [re, im, width] = m.slice(1, 4).map(Number);
    const formula = m[4] in FORMULAS ? m[4] : 'mandelbrot';
    const palette = PALETTE_NAMES.includes(m[5]) ? m[5] : 'rainbow';
    if (![re, im, width].every(Number.isFinite) || width < MIN_WIDTH || width > 10) return null;
    return { re, im, width, formula, palette };
  }

  // ---- controls ---------------------------------------------------------------------------
  function toggleAscii() {
    state.ascii = !state.ascii;
    hero.classList.toggle('ascii', state.ascii);
    asciiButton.setAttribute('aria-pressed', String(state.ascii));
    state.dirty = true;
  }

  function pickPalette(name) {
    state.userPalette = name;
    paletteSelect.value = name;
    setView({ ...state.view, palette: name });
  }

  exploreButton.addEventListener('click', enterExplore);
  $('#close').addEventListener('click', exitExplore);
  $('#reset').addEventListener('click', () => goHome());
  autopilotButton.addEventListener('click', () => setAutopilot(!state.autopilot));
  asciiButton.addEventListener('click', toggleAscii);
  hero.classList.toggle('ascii', state.ascii);
  asciiButton.setAttribute('aria-pressed', String(state.ascii));
  paletteSelect.addEventListener('change', () => pickPalette(paletteSelect.value));
  formulaSelect.addEventListener('change', () => goHome(formulaSelect.value));
  autopilotButton.setAttribute('aria-pressed', String(state.autopilot));

  // ---- drawing ----------------------------------------------------------------------------
  const actx = asciiCanvas.getContext('2d');

  function drawAscii(v, maxIter) {
    const r = asciiCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cols = Math.max(10, Math.floor(r.width / CELL_W));
    const rows = Math.max(5, Math.floor(r.height / CELL_H));
    const W = Math.round(r.width * dpr);
    const H = Math.round(r.height * dpr);
    if (asciiCanvas.width !== W || asciiCanvas.height !== H) {
      asciiCanvas.width = W;
      asciiCanvas.height = H;
    }
    const values = renderer.encode(v, maxIter, cols, rows, CELL_H / CELL_W);
    if (renderer.pending.length) state.dirty = true; // come back until the GPU's answers are in
    if (!values) return;
    actx.setTransform(dpr, 0, 0, dpr, ((r.width - cols * CELL_W) / 2) * dpr, ((r.height - rows * CELL_H) / 2) * dpr);
    // size the font so one character advances exactly one cell, whatever monospace font we get
    actx.font = `16px ${MONO}`;
    const size = (16 * CELL_W) / actx.measureText('M').width;
    actx.font = `${size.toFixed(2)}px ${MONO}`;
    actx.textBaseline = 'top';
    paintAscii(actx, values, cols, rows, CELL_W, CELL_H, v.palette, RAMPS.classic, state.cycle);
  }

  function drawGpu(v, maxIter) {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * state.quality;
    const W = Math.max(1, Math.round(r.width * scale));
    const H = Math.max(1, Math.round(r.height * scale));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    renderer.draw(v, maxIter, state.cycle);
  }

  let readoutAt = 0;
  function updateReadout(now, maxIter) {
    if (now - readoutAt < 120) return;
    readoutAt = now;
    const v = state.view;
    const zoom = formatZoom(v.width, FORMULAS[v.formula].home.width);
    const iters = `${maxIter.toLocaleString('en-US')} iterations`;
    let text;
    if (state.autopilot && state.plan) text = `Autopilot · ${state.plan.dive.name} · ${zoom} · ${iters}`;
    else if (state.exploring) {
      const deepest = v.width <= MIN_WIDTH * 1.01 ? ' · as deep as doubles go' : '';
      text = `${FORMULAS[v.formula].label} · ${zoom} · re ${v.re.toPrecision(15)} · im ${v.im.toPrecision(15)} · ${iters}${deepest}`;
    } else text = `${state.label || FORMULAS[v.formula].label} · ${zoom} · ${iters}`;
    if (readout.textContent !== text) readout.textContent = text;
  }

  // Lower the resolution when frames are slow and raise it when there is room.
  let samples = [];
  function adapt(dt) {
    samples.push(dt);
    if (samples.length < 10) return;
    samples.sort((a, b) => a - b);
    const typical = samples[5];
    samples = [];
    if (typical > 36 && state.quality > 0.3) state.quality = Math.max(0.3, state.quality * 0.8);
    else if (typical < 21 && state.quality < 1) state.quality = Math.min(1, state.quality * 1.12);
  }

  let last = performance.now();
  let drewLast = false;
  function frame(now) {
    if (state.lost) return;
    requestAnimationFrame(frame);
    const active = (state.visible && !document.hidden) || state.exploring;
    if (!active) return;
    const dt = now - last;
    last = now;
    if (dt > 250 && state.plan) state.plan.start += dt; // paused: don't skip ahead
    if (drewLast && !state.ascii && dt < 250) adapt(dt);

    if (state.autopilot) {
      if (!state.plan) state.plan = newPlan(now);
      if ((now - state.plan.start) / 1000 > state.plan.duration + HOLD) fadeThen(() => (state.plan = newPlan(performance.now())));
      state.view = planView(state.plan, now);
      state.cycle = reduceMotion ? 0 : (now / 1000) * 0.012;
      if (!state.userPalette && paletteSelect.value !== state.view.palette) paletteSelect.value = state.view.palette;
      if (formulaSelect.value !== state.view.formula) formulaSelect.value = state.view.formula;
      state.dirty = true;
    } else if (state.zoomAnim) {
      const z = state.zoomAnim;
      let step = z.rate * dt;
      if (Math.abs(step) >= Math.abs(z.left)) step = z.left;
      z.left -= step;
      zoomAt(z.px, z.py, Math.exp(step));
      if (Math.abs(z.left) < 1e-9) state.zoomAnim = null;
    }

    drewLast = state.dirty;
    if (!state.dirty) return;
    state.dirty = false;
    const maxIter = iterationsFor(state.view.width);
    if (state.ascii) drawAscii(state.view, maxIter);
    else drawGpu(state.view, maxIter);
    updateReadout(now, maxIter);
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.lost = true;
    hero.classList.add('no-webgl');
    readout.textContent = 'The GPU needed a break. Reload the page to bring the fractal back.';
  });
  new IntersectionObserver(([entry]) => {
    state.visible = entry.isIntersecting;
    if (state.visible) state.dirty = true;
  }).observe(hero);
  window.addEventListener('resize', () => (state.dirty = true));

  window.addEventListener('hashchange', () => {
    const view = viewFromHash();
    if (!view) return;
    setAutopilot(false);
    pickPalette(view.palette);
    formulaSelect.value = view.formula;
    setView(view);
    if (!state.exploring) enterExplore();
  });

  const linked = viewFromHash();
  if (linked) {
    state.autopilot = false;
    autopilotButton.setAttribute('aria-pressed', 'false');
    state.view = linked;
    state.userPalette = linked.palette;
    paletteSelect.value = linked.palette;
    formulaSelect.value = linked.formula;
    enterExplore();
  } else {
    paletteSelect.value = state.view.palette;
  }
  requestAnimationFrame(frame);
}
