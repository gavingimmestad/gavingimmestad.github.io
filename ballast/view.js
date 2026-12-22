// The pictures: a grid of coloured squares for what's held and what moves together, and each method's lead beside
// the leads it gets on shuffled history.
import { canvas as sized, el, hideTip, linear, ramp, showTip, SURFACE } from '../js/charts.js';

export const colour = ramp([[14, 18, 29], [24, 70, 104], [34, 169, 208], [226, 249, 255]]);
/** How bright to draw a share of the money. The square root keeps a thirtieth of it visible beside a half. */
export const brightness = (share) => Math.sqrt(share / 0.6);

/** `cells[column][row]` is a number from 0 to 1, or a column is missing until it's known. With `names`, each row gets one. */
export class HeatMap {
  constructor(canvas, { rows, columns, names }) {
    Object.assign(this, { canvas, rows, columns, names, cells: [], over: null });
  }

  /** Where the squares go, in CSS pixels. The right edge lines up with a line chart's. */
  get box() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const left = this.names ? (width < 560 ? 80 : 100) : 0;
    return { width, height, left, w: (width - left - (this.names ? 18 : 0)) / this.columns, h: height / this.rows };
  }

  draw() {
    const { canvas, rows, columns, names, cells, over } = this;
    const { width, height, left, w, h } = this.box;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const size = [Math.round(width * dpr), Math.round(height * dpr)];
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ...size);
    const x = Array.from({ length: columns + 1 }, (_, c) => Math.round((left + c * w) * dpr));
    const y = Array.from({ length: rows + 1 }, (_, r) => Math.round(r * h * dpr));
    const gap = w > 5 ? 1 : 0;
    cells.forEach((column, c) => column.forEach((v, r) => {
      ctx.fillStyle = colour(v);
      ctx.fillRect(x[c], y[r], x[c + 1] - x[c] - gap, y[r + 1] - y[r] - 1);
    }));
    if (over) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = dpr;
      ctx.strokeRect(x[over.c], y[over.r], x[over.c + 1] - x[over.c] - gap, y[over.r + 1] - y[over.r] - 1);
    }
    if (!names) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    names.forEach((name, r) => {
      ctx.font = `${over?.r === r ? 650 : 400} ${Math.min(11, h - 1)}px system-ui, sans-serif`;
      ctx.fillStyle = over?.r === r ? '#eceef6' : '#a6acbf';
      ctx.fillText(name, left - 8, (r + 0.5) * h);
    });
  }

  /** Shows a tooltip for the square under the pointer: `say(row, column)` gives its title and rows. */
  listen(figure, say) {
    const at = (e) => {
      const { left, w, h } = this.box;
      const [c, r] = [Math.floor((e.offsetX - left) / w), Math.floor(e.offsetY / h)];
      this.over = this.cells[c]?.[r] === undefined ? null : { c, r };
      this.draw();
      if (!this.over) { hideTip(figure); return; }
      const { title, rows } = say(r, c);
      showTip(figure, left + (c + 1) * w - 8, (r + 0.5) * h, title, rows);
    };
    this.canvas.addEventListener('pointermove', at);
    this.canvas.addEventListener('pointerdown', at);
    this.canvas.addEventListener('pointerleave', () => { this.over = null; this.draw(); hideTip(figure); });
  }
}

/** A row for each method: the leads it got on shuffled history as a band, and the one it really got as a dot. */
export function luckChart(figure, { rows, domain, ticks, format, zero, color, even }) {
  const narrow = figure.clientWidth < 560;
  const { svg, width, height } = sized(figure, 54 + rows.length * (narrow ? 52 : 40));
  const m = { top: 24, right: 18, bottom: 28, left: narrow ? 14 : 170 };
  const sx = linear(domain, [m.left, width - m.right]);
  const band = (height - m.top - m.bottom) / rows.length;
  const grid = el(svg, 'g', { class: 'grid' });
  for (const t of ticks) {
    if (t) el(grid, 'line', { x1: sx(t), x2: sx(t), y1: m.top, y2: height - m.bottom });
    el(grid, 'text', { x: sx(t), y: height - m.bottom + 18, 'text-anchor': 'middle' }, format(t));
  }
  el(svg, 'line', { x1: sx(0), x2: sx(0), y1: m.top - 8, y2: height - m.bottom, stroke: even, 'stroke-width': 1.5 });
  el(svg, 'text', { class: 'marker-label', x: sx(0) - 7, y: m.top - 11, 'text-anchor': 'end' }, zero);
  rows.forEach(({ label, real, least, low, high, most, title, tips }, i) => {
    const y = m.top + (i + (narrow ? 0.7 : 0.5)) * band;
    const g = el(svg, 'g', { class: 'luck-row', tabindex: 0, role: 'img', 'aria-label': `${title}: ${tips.map((t) => `${t.value} ${t.name}`).join(', ')}` });
    el(g, 'rect', { class: 'hit', x: 0, y: m.top + i * band, width, height: band, rx: 6 });
    el(g, 'text', { class: 'row-label', x: narrow ? m.left : m.left - 14, y: narrow ? y - 14 : y + 4, 'text-anchor': narrow ? 'start' : 'end' }, label);
    el(g, 'line', { class: 'whole', x1: sx(least), x2: sx(most), y1: y, y2: y });
    el(g, 'rect', { class: 'middle', x: sx(low), y: y - 6, width: Math.max(3, sx(high) - sx(low)), height: 12, rx: 4 });
    el(g, 'circle', { class: 'dot', cx: sx(real), cy: y, r: 6, fill: color, stroke: SURFACE });
    const show = () => showTip(figure, sx(real), y, title, tips);
    g.onpointerenter = show;
    g.onfocus = show;
    g.onpointerleave = () => hideTip(figure);
    g.onblur = () => hideTip(figure);
  });
}
