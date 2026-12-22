// Small SVG charts for the banking section: a line chart with a crosshair, and horizontal
// bars. The pure helpers at the top are tested in Node; the drawing needs a DOM.

const NS = 'http://www.w3.org/2000/svg';
export const SURFACE = '#0d0e12'; // the panel's colour, for the ring around dots

export function linear([d0, d1], [r0, r1]) {
  const k = (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

export function log([d0, d1], [r0, r1]) {
  const a = Math.log(d0);
  const k = (r1 - r0) / (Math.log(d1) - a);
  return (v) => r0 + (Math.log(v) - a) * k;
}

/**
 * The tightest domain that covers [lo, hi] and ends on round ticks, in steps of 1, 2, 2.5
 * or 5 x 10^k, with at most count + 3 ticks.
 */
export function niceDomain(lo, hi, count = 5) {
  const power = 10 ** Math.floor(Math.log10((hi - lo) / count));
  let best;
  for (const step of [1, 2, 2.5, 5, 10].map((m) => m * power)) {
    const start = Math.floor(lo / step + 1e-9);
    const end = Math.ceil(hi / step - 1e-9);
    if (end - start + 1 > count + 3) continue;
    if (!best || (end - start) * step < best.span - 1e-12) best = { start, end, step, span: (end - start) * step };
  }
  const ticks = [];
  for (let i = best.start; i <= best.end; i++) ticks.push(+(i * best.step).toFixed(12));
  return { domain: [ticks[0], ticks.at(-1)], ticks };
}

/** A colour scale through `stops`, each [red, green, blue], for values from 0 to 1. */
export const ramp = (stops) => (v) => {
  const t = Math.min(0.9999, Math.max(0, v)) * (stops.length - 1);
  const k = Math.floor(t);
  return `rgb(${stops[k].map((a, c) => Math.round(a + (stops[k + 1][c] - a) * (t - k))).join(',')})`;
};

const sign = (x, signed) => (x < 0 ? '−' : signed && x > 0 ? '+' : '');
export const money = (x, signed = false) => `${sign(x, signed)}${Math.abs(x / 1e6).toFixed(1)}m`;
export const percent = (x, places = 1, signed = false) => `${sign(x, signed)}${Math.abs(x * 100).toFixed(places)}%`;

export function el(parent, tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

/** Sizes the figure's svg to its width; returns the svg, emptied, and that width. */
export function canvas(figure, heightFor) {
  const svg = figure.querySelector('svg');
  const width = Math.max(260, svg.clientWidth || figure.clientWidth);
  const height = typeof heightFor === 'function' ? heightFor(width) : heightFor;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('height', height);
  svg.replaceChildren();
  return { svg, width, height };
}

/** The tooltip: values lead, names follow, every string set as text. */
export function showTip(figure, x, y, title, rows) {
  const tip = figure.querySelector('.tip');
  tip.replaceChildren();
  const head = document.createElement('p');
  head.className = 'tip-title';
  head.textContent = title;
  tip.append(head);
  for (const row of rows) {
    const line = document.createElement('p');
    if (row.color) {
      const key = document.createElement('span');
      key.className = 'tip-key';
      key.style.background = row.color;
      line.append(key);
    }
    const value = document.createElement('strong');
    value.textContent = row.value;
    const name = document.createElement('span');
    name.textContent = row.name;
    line.append(value, name);
    tip.append(line);
  }
  tip.hidden = false;
  // SVG elements have no offsetLeft, so place it from the boxes
  const box = figure.getBoundingClientRect();
  const plot = figure.querySelector('svg, canvas').getBoundingClientRect();
  const left = plot.left - box.left + x + 14;
  const flip = left + tip.offsetWidth > box.width;
  tip.style.left = `${flip ? left - 28 - tip.offsetWidth : left}px`;
  tip.style.top = `${plot.top - box.top + Math.max(0, y - tip.offsetHeight / 2)}px`;
}

/** Fills a table's body. The first value in each row is its heading. */
export function fillTable(root, rows) {
  root.querySelector('tbody').replaceChildren(...rows.map((values) => {
    const row = document.createElement('tr');
    row.append(...values.map((v, i) => {
      const cell = document.createElement(i ? 'td' : 'th');
      cell.textContent = v;
      return cell;
    }));
    return row;
  }));
}

/** Redraws on resize, once a frame at most. */
export function onResize(target, draw) {
  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }).observe(target);
}

export const hideTip = (figure) => { figure.querySelector('.tip').hidden = true; };

/**
 * Lines over shared x positions `xs`. A vertical crosshair snaps to the nearest x and the
 * tooltip lists every series there; arrow keys move it when the chart has focus.
 */
export function lineChart(figure, o) {
  const height = o.height ?? 270;
  const { svg, width } = canvas(figure, height);
  const m = { top: 14, right: 18, bottom: 34, left: o.left ?? 50 };
  const sx = (o.x.log ? log : linear)(o.x.domain, [m.left, width - m.right]);
  const sy = linear(o.y.domain, [height - m.bottom, m.top]);
  const grid = el(svg, 'g', { class: 'grid' });
  for (const t of o.y.ticks) {
    el(grid, 'line', { x1: m.left, x2: width - m.right, y1: sy(t), y2: sy(t) });
    el(grid, 'text', { x: m.left - 8, y: sy(t) + 4, 'text-anchor': 'end' }, o.y.format(t));
  }
  for (const t of o.x.ticks) el(grid, 'text', { x: sx(t), y: height - m.bottom + 18, 'text-anchor': 'middle' }, o.x.format(t));
  if (o.x.title) el(grid, 'text', { x: width - m.right, y: height - 2, 'text-anchor': 'end' }, o.x.title);
  el(svg, 'line', { class: 'axis', x1: m.left, x2: width - m.right, y1: height - m.bottom, y2: height - m.bottom });
  if (o.marker) {
    const x = sx(o.marker.x);
    el(svg, 'line', { class: 'marker', x1: x, x2: x, y1: m.top, y2: height - m.bottom });
    el(svg, 'text', { class: 'marker-label', x: x - 6, y: m.top + 10, 'text-anchor': 'end' }, o.marker.label);
  }
  if (o.hline) {
    const y = sy(o.hline.y);
    el(svg, 'line', { class: o.hline.className ?? 'threshold', x1: m.left, x2: width - m.right, y1: y, y2: y });
    el(svg, 'text', { class: 'marker-label', x: o.hline.start ? m.left + 4 : width - m.right, y: y - 6, 'text-anchor': o.hline.start ? 'start' : 'end' }, o.hline.label);
  }
  for (const s of o.series) {
    // a step line holds each value until the next x, for things that change in jumps
    const d = s.values.map((v, i) => {
      const x = sx(o.xs[i]).toFixed(1);
      const y = sy(v).toFixed(1);
      return !i ? `M${x},${y}` : s.step ? `H${x}V${y}` : `L${x},${y}`;
    }).join('');
    el(svg, 'path', { class: 'series', d, stroke: s.color });
  }
  for (const p of o.points ?? []) el(svg, 'circle', { class: 'dot', cx: sx(p.x), cy: sy(p.y), r: 4.5, fill: p.color, stroke: SURFACE });

  const cross = el(svg, 'g', { class: 'cross', visibility: 'hidden' });
  const line = el(cross, 'line', { y1: m.top, y2: height - m.bottom });
  const dots = o.series.map((s) => el(cross, 'circle', { class: 'dot', r: 4.5, fill: s.color, stroke: SURFACE }));
  const at = (i) => {
    figure.dataset.at = i;
    const x = sx(o.xs[i]);
    line.setAttribute('x1', x);
    line.setAttribute('x2', x);
    o.series.forEach((s, k) => { dots[k].setAttribute('cx', x); dots[k].setAttribute('cy', sy(s.values[i])); });
    cross.setAttribute('visibility', 'visible');
    const { title, rows } = o.tooltip(i);
    showTip(figure, x, Math.min(...o.series.map((s) => sy(s.values[i]))), title, rows);
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); hideTip(figure); };
  const nearest = (px) => o.xs.reduce((best, v, i) => (Math.abs(sx(v) - px) < Math.abs(sx(o.xs[best]) - px) ? i : best), 0);
  svg.onpointermove = (e) => at(nearest(e.clientX - svg.getBoundingClientRect().left));
  svg.onpointerleave = hide;
  svg.onfocus = () => at(+(figure.dataset.at ?? o.xs.length - 1));
  svg.onblur = hide;
  svg.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    at(Math.min(o.xs.length - 1, Math.max(0, +(figure.dataset.at ?? 0) + step)));
  };
  if (document.activeElement === svg) at(+(figure.dataset.at ?? 0));
}

/** Rounded at the data end, square at the baseline. */
function barPath(x0, x1, y, h) {
  const r = Math.min(4, Math.abs(x1 - x0), h / 2);
  const s = x1 >= x0 ? 1 : -1;
  return `M${x0},${y}H${x1 - s * r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - s * r},${y + h}H${x0}Z`;
}

/** Horizontal bars from zero, one a row, with a threshold line. Rows are buttons. */
export function barChart(figure, o) {
  const focused = figure.querySelector('.bar-row:focus')?.dataset.i; // redrawing replaces the rows
  // on a narrow screen each name goes above its bar, so the bars get the whole width
  const narrowAt = 480;
  const { svg, width, height } = canvas(figure, (w) => (w < narrowAt ? 50 + o.rows.length * 46 : o.height ?? 270));
  const narrow = width < narrowAt;
  const m = { top: 24, right: 14, bottom: 26, left: narrow ? 14 : o.left ?? 112 };
  const sx = linear(o.domain, [m.left, width - m.right]);
  const band = (height - m.top - m.bottom) / o.rows.length;
  const thick = Math.min(narrow ? 16 : 20, band * (narrow ? 0.4 : 0.62));
  const grid = el(svg, 'g', { class: 'grid' });
  for (const t of o.ticks) {
    el(grid, 'line', { x1: sx(t), x2: sx(t), y1: m.top, y2: height - m.bottom });
    el(grid, 'text', { x: sx(t), y: height - m.bottom + 16, 'text-anchor': 'middle' }, o.format(t));
  }
  const x0 = sx(0);
  el(svg, 'line', { class: 'axis', x1: x0, x2: x0, y1: m.top - 6, y2: height - m.bottom });
  if (o.threshold) {
    const x = sx(o.threshold.value);
    el(svg, 'line', { class: o.threshold.className ?? 'threshold', x1: x, x2: x, y1: m.top - 10, y2: height - m.bottom });
    el(svg, 'text', { class: 'marker-label', x: x + 6, y: m.top - 12 }, o.threshold.label);
  }
  o.rows.forEach((row, i) => {
    const y = m.top + i * band + (narrow ? band - thick - 6 : (band - thick) / 2);
    const g = el(svg, 'g', { class: `bar-row${row.selected ? ' on' : ''}`, tabindex: 0, role: 'button', 'data-i': i,
      'aria-pressed': String(row.selected), 'aria-label': `${row.label}: ${o.valueFormat(row.value)}${row.warn ? ', over the line' : ''}` });
    el(g, 'rect', { class: 'hit', x: 0, y: m.top + i * band, width, height: band, rx: 6 });
    const label = narrow
      ? el(g, 'text', { class: 'row-label', x: m.left + (x0 === m.left ? 5 : 0), y: y - 7 }) // clear of the axis
      : el(g, 'text', { class: 'row-label', x: m.left - 12, y: y + thick / 2 + 4, 'text-anchor': 'end' });
    if (row.warn) el(label, 'tspan', { class: 'warn' }, '⚠ ');
    label.append(row.label);
    el(g, 'path', { class: 'bar', d: barPath(x0, sx(row.value), y, thick), fill: row.selected ? o.color : o.muted });
    const tip = sx(row.value) + (row.value < 0 ? -6 : 6);
    el(g, 'text', { class: 'value', x: tip, y: y + thick / 2 + 4, 'text-anchor': row.value < 0 ? 'end' : 'start' }, o.valueFormat(row.value));
    const show = () => { const t = o.tooltip(i); showTip(figure, sx(row.value), y, t.title, t.rows); };
    g.onpointerenter = show;
    g.onfocus = show;
    g.onpointerleave = () => hideTip(figure);
    g.onblur = () => hideTip(figure);
    g.onclick = () => o.onPick(i);
    g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onPick(i); } };
  });
  if (focused !== undefined) svg.querySelector(`[data-i="${focused}"]`).focus({ preventScroll: true });
}
