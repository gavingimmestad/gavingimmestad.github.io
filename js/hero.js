// The hero: an autopilot that dives through famous places, and an explore mode you can steer.

import { FractalRenderer } from './fractal.js';
import { DIVES, FORMULAS, PALETTE_NAMES, decimal, fix, formatZoom, iterationsFor, narrowest, num } from './math.js';

const FORMULA_NAMES = Object.keys(FORMULAS);

const RATE = 0.9; // doublings of zoom per second during a dive
const FADE = 700; // ms, matches the CSS opacity transition
const CELL_W = 9; // ASCII cells in CSS pixels, twice as tall as wide
const CELL_H = 18;
const STILL = { re: -0.7453, im: 0.1127, width: 0.012, formula: 'mandelbrot', palette: 'ocean' };

/**
 * Keeps up with the screen: more pixels of the smooth picture in a frame while frames come on time, fewer when
 * they don't. What "on time" is, it learns in ASCII mode, where the page starts: those frames are cheap.
 */
export class Pacer {
  load = 2e5; // pixels a frame
  pace = 17; // ms between frames when nothing holds them up
  gain = 1.03;
  samples = [];

  /** Take in the ms since the last frame. `most` is the pixels there are in a picture, or 0 to only learn the pace. */
  tick(dt, most) {
    this.samples.push(dt);
    const time = this.samples.reduce((a, b) => a + b);
    if (time < 250) return;
    const mean = time / this.samples.length;
    // it can rise, as the window may move to a slower screen, but there's none below 30 Hz: that's a slow GPU
    this.pace = Math.min(34, this.pace * 1.1, this.samples.sort((a, b) => a - b)[this.samples.length >> 1]);
    this.samples = [];
    if (!most) return;
    const aim = Math.max(7, this.pace * 1.02); // past 140 frames a second, sharper is worth more than quicker
    const late = mean > aim;
    const change = late ? (aim / mean) ** 2 : this.gain;
    this.gain = late ? 1.03 : Math.min(1.25, this.gain ** 2); // feel the way up, then stride
    // a floor, for when it's something else that holds the frames up, and a lid: a whole picture every 60 ms is plenty
    this.load = Math.min((most * this.pace) / 60, Math.max(40000, this.load * change));
  }
}

/** A view's place from numbers or decimals. */
const place = ({ re, im, width }) => ({ re: fix(re), im: fix(im), width });

export function startHero(hero) {
  const $ = (sel) => hero.querySelector(sel);
  const canvas = $('#fractal');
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
    view: reduceMotion ? { ...STILL, ...place(STILL) } : { ...place(FORMULAS.mandelbrot.home), formula: 'mandelbrot', palette: DIVES[0].palette },
    label: reduceMotion ? 'Seahorse Valley' : '',
    autopilot: !reduceMotion,
    plan: null,
    fading: false,
    ascii: true, // the default look: coloured characters, like the terminal explorer
    exploring: false,
    userPalette: null,
    zoomAnim: null,
    cycle: 0,
    visible: true,
    dirty: true,
    lost: false,
  };
  let diveIndex = 0;
  const pacer = new Pacer();

  // ---- autopilot -------------------------------------------------------------------------
  function newPlan(now) {
    const dive = DIVES[diveIndex++ % DIVES.length];
    const formula = dive.formula ?? 'mandelbrot';
    const home = FORMULAS[formula].home;
    const doublings = Math.log2(home.width / dive.width);
    const target = place(dive);
    return { dive, formula, home, target, aside: [home.re - num(target.re), home.im - num(target.im)], doublings, start: now };
  }

  /** How many times a dive has doubled the zoom by now. It gathers speed for two seconds, and then never lets up. */
  function depth(plan, now) {
    const s = Math.max(0, (now - plan.start) / 1000);
    return RATE * (s < 2 ? (s * s) / 4 : s - 1);
  }

  /** Zoom in on the target, drifting it to the middle on the way. */
  function planView(plan, now) {
    const z = depth(plan, now);
    const t = Math.min(1, z / Math.min(12, plan.doublings));
    const e = t * t * (3 - 2 * t);
    const k = 2 ** -z;
    const { home, target, aside, dive } = plan;
    // k alone would pin the target where it sat at the start: far off-centre for the antenna's copies
    return {
      re: target.re + fix(aside[0] * k * (1 - e)),
      im: target.im + fix(aside[1] * k * (1 - e)),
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
    const width = Math.min(FORMULAS[v.formula].home.width * 1.6, Math.max(narrowest(v.formula), v.width * factor));
    const f = 1 - width / v.width;
    setView({ ...v, re: v.re + fix((px - r.width / 2) * s * f), im: v.im + fix(flip() * (r.height / 2 - py) * s * f), width });
  }

  function panBy(dx, dy) {
    const s = state.view.width / box().width;
    setView({ ...state.view, re: state.view.re - fix(dx * s), im: state.view.im + fix(flip() * dy * s) });
  }

  function animateZoom(px, py, factor, ms = 380) {
    setAutopilot(false);
    state.zoomAnim = { px, py, left: Math.log(factor), rate: Math.log(factor) / ms };
  }

  function goHome(formula = state.view.formula) {
    setAutopilot(false);
    const palette = state.userPalette ?? state.view.palette;
    setView({ ...place(FORMULAS[formula].home), formula, palette });
    formulaSelect.value = formula;
    state.label = '';
  }

  const pointers = new Map();

  hero.addEventListener('pointerdown', (e) => {
    if (!state.exploring || e.target !== canvas) return;
    canvas.setPointerCapture(e.pointerId);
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
    if (!state.exploring || e.target !== canvas) return;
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
      const places = Math.max(6, Math.ceil(5 - Math.log10(v.width)));
      history.replaceState(null, '', `#view=${decimal(v.re, places)},${decimal(v.im, places)},${v.width},${v.formula},${v.palette}`);
    }, 400);
  }

  function viewFromHash() {
    const m = location.hash.match(/^#view=([^,]+),([^,]+),([^,]+),(\w+),(\w+)$/);
    if (!m) return null;
    const { re, im, width } = place({ re: m[1], im: m[2], width: Number(m[3]) });
    const formula = m[4] in FORMULAS ? m[4] : 'mandelbrot';
    const palette = PALETTE_NAMES.includes(m[5]) ? m[5] : 'rainbow';
    if (re === null || im === null || !Number.isFinite(num(re) + num(im)) || !(width >= narrowest(formula) && width <= 10)) return null;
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
  /** Draw the view. Returns whether that's it, or there's more to come even if nothing moves. */
  function draw(v, now, moved) {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(1, Math.round(r.width * scale));
    const H = Math.max(1, Math.round(r.height * scale));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    if (state.ascii) {
      renderer.drawAscii(v, iterationsFor(v.width), state.cycle, Math.round(CELL_W * scale), Math.round(CELL_H * scale));
      return true;
    }
    return renderer.draw(v, pacer.load, (atOnce) => {
      // the longer a picture may take, the sharper it can be, but the further the view has moved on by then
      const ms = !moved ? (state.autopilot ? 250 : Infinity) : state.autopilot ? 150 : 100;
      const frames = atOnce ? 4 : ms / pacer.pace;
      const pixels = Math.min(W * H, Math.max((W * H) / 16, pacer.load * frames));
      const size = Math.sqrt(pixels / (W * H));
      let view = v;
      if (state.autopilot && !atOnce) view = planView(state.plan, now + (pixels / pacer.load) * pacer.pace); // where it will be by then
      else if (moved && !atOnce) view = { ...v, width: v.width * 1.15 }; // some to spare on every side
      return { view, cycle: state.cycle, w: Math.round(W * size), h: Math.round(H * size), still: ms === Infinity };
    });
  }

  let readoutAt = 0;
  function updateReadout(now, moved) {
    if (moved && now - readoutAt < 120) return;
    readoutAt = now;
    const v = state.view;
    const zoom = formatZoom(v.width, FORMULAS[v.formula].home.width);
    const iters = `${iterationsFor(v.width).toLocaleString('en-US')} iterations`;
    let text;
    if (state.autopilot && state.plan) text = `Autopilot · ${state.plan.dive.name} · ${zoom} · ${iters}`;
    else if (state.exploring) {
      const deepest = v.width <= narrowest(v.formula) * 1.01 ? ' · as deep as it goes' : '';
      const more = v.width < 1e-12 ? '…' : '';
      text = `${FORMULAS[v.formula].label} · ${zoom} · re ${num(v.re).toPrecision(15)}${more} · im ${num(v.im).toPrecision(15)}${more} · ${iters}${deepest}`;
    } else text = `${state.label || FORMULAS[v.formula].label} · ${zoom} · ${iters}`;
    if (readout.textContent !== text) readout.textContent = text;
  }

  let last = performance.now();
  let wasMoving = false;
  let before = state.view;
  let asleep = false; // scrolled out of sight: no frames at all, until the observer below asks for one
  function frame(now) {
    asleep = !state.visible && !state.exploring;
    if (state.lost || asleep) return;
    requestAnimationFrame(frame);
    const dt = now - last;
    last = now;
    if (dt > 250 && state.plan) state.plan.start += dt; // paused: don't skip ahead
    if (wasMoving && dt < 250) pacer.tick(dt, state.ascii ? 0 : canvas.width * canvas.height);

    if (state.autopilot) {
      if (!state.plan) state.plan = newPlan(now);
      if (depth(state.plan, now) > state.plan.doublings) fadeThen(() => (state.plan = newPlan(performance.now())));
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

    wasMoving = false;
    if (!state.dirty) return;
    const v = state.view;
    const moved = v.re !== before.re || v.im !== before.im || v.width !== before.width;
    before = v;
    wasMoving = moved || state.autopilot;
    state.dirty = !draw(v, now, moved) || moved; // once more at rest, for the readout's sake if nothing else
    updateReadout(now, moved);
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.lost = true;
    hero.classList.add('no-webgl');
    readout.textContent = 'The GPU needed a break. Reload the page to bring the fractal back.';
  });
  new IntersectionObserver(([entry]) => {
    state.visible = entry.isIntersecting;
    if (!state.visible) return;
    state.dirty = true;
    if (asleep) requestAnimationFrame(frame);
    asleep = false;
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
