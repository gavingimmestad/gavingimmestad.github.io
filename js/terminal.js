// Plays frames recorded from the terminal explorer (see tools/capture.mjs): types the
// command, prints the frame a row at a time, holds, and moves on.

const CELL_W = 7;
const CELL_H = 14;
const HOLD = 6500;
const MONO = 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Segoe UI Symbol", monospace';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startTerminal(root) {
  const canvas = root.querySelector('#term-canvas');
  const typed = root.querySelector('#term-typed');
  const info = root.querySelector('#term-info');
  const playButton = root.querySelector('#term-play');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frames;
  try {
    const response = await fetch('frames.json');
    if (!response.ok) throw new Error(response.statusText);
    frames = (await response.json()).map((f) => ({
      ...f,
      lines: f.text.split('\n'),
      rgb: Uint8Array.from(atob(f.rgb), (c) => c.charCodeAt(0)),
    }));
  } catch {
    info.textContent = 'The recorded frames could not be loaded.';
    return;
  }

  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  function prepare(f) {
    canvas.width = f.cols * CELL_W * dpr;
    canvas.height = f.rows * CELL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#06080c';
    ctx.fillRect(0, 0, f.cols * CELL_W, f.rows * CELL_H);
    ctx.font = `${Math.round(CELL_H * 0.86)}px ${MONO}`;
    ctx.textBaseline = 'top';
    canvas.setAttribute('aria-label', `Terminal output of: ${f.cmd}${f.info ? ` (${f.info})` : ''}`);
  }

  function paintRow(f, y) {
    let x = 0;
    for (const ch of f.lines[y]) {
      if (ch !== ' ' && ch !== '⠀') {
        const k = (y * f.cols + x) * 3;
        const [r, g, b] = [f.rgb[k], f.rgb[k + 1], f.rgb[k + 2]];
        ctx.fillStyle = r + g + b ? `rgb(${r},${g},${b})` : '#c8ccd8';
        ctx.fillText(ch, x * CELL_W, y * CELL_H);
      }
      x++;
    }
  }

  let index = 0;
  let token = 0;
  let timer = 0;
  let playing = !reduceMotion;
  let onScreen = false;

  async function show(i, animate) {
    const mine = ++token;
    clearTimeout(timer);
    index = (i + frames.length) % frames.length;
    const f = frames[index];
    prepare(f);
    info.textContent = '';
    if (animate) {
      typed.textContent = '';
      for (let k = 1; k <= f.cmd.length; k++) {
        if (mine !== token) return;
        typed.textContent = f.cmd.slice(0, k);
        await sleep(24);
      }
      await sleep(260);
      for (let y = 0; y < f.rows; y++) {
        if (mine !== token) return;
        paintRow(f, y);
        await sleep(14);
      }
    } else {
      typed.textContent = f.cmd;
      for (let y = 0; y < f.rows; y++) paintRow(f, y);
    }
    info.textContent = f.info ? `(${f.info})` : '';
    queueNext();
  }

  function queueNext() {
    clearTimeout(timer);
    if (playing && onScreen) timer = setTimeout(() => show(index + 1, true), HOLD);
  }

  function setPlaying(on) {
    playing = on;
    playButton.textContent = on ? '❚❚' : '▶';
    playButton.setAttribute('aria-label', on ? 'Pause' : 'Play');
    playButton.setAttribute('aria-pressed', String(!on));
    if (on) queueNext();
    else clearTimeout(timer);
  }

  root.querySelector('#term-prev').addEventListener('click', () => show(index - 1, false));
  root.querySelector('#term-next').addEventListener('click', () => show(index + 1, false));
  playButton.addEventListener('click', () => setPlaying(!playing));
  setPlaying(playing);

  let started = false;
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen && !started) {
      started = true;
      show(0, playing);
    } else if (onScreen) {
      queueNext();
    } else {
      clearTimeout(timer);
    }
  }, { threshold: 0.25 }).observe(root);
}
