// Draws the market: a heat map of the shares waiting at every price over time, the trades that hit
// them, and the book as it stands now down the right-hand side.
import { BUY, SELL } from './engine.js';
import { COLUMN, TICK } from './market.js';

const MONO = 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace';
const BIDS = ramp([[6, 8, 12], [10, 46, 70], [34, 169, 208], [143, 240, 255], [255, 255, 255]]);
const ASKS = ramp([[6, 8, 12], [66, 20, 62], [204, 62, 152], [255, 168, 226], [255, 255, 255]]);
const EMPTY = BIDS[0];

/** 256 colours through the stops, as the little-endian RGBA words ImageData uses. */
function ramp(stops) {
  return Uint32Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    const [r, g, b] = stops[k].map((v, c) => Math.round(v + (stops[k + 1][c] - v) * (t - k)));
    return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  });
}

const heat = (qty) => Math.min(255, (Math.log2(1 + qty / 12) * 29) | 0);

export class Tape {
  /** `ladder` is the width of the live book on the right; 0 leaves it out. */
  constructor(canvas, { ladder = 150, column = 3 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = document.createElement('canvas');
    this.mapCtx = this.map.getContext('2d');
    this.ladder = ladder;
    this.column = column;
    this.centre = null;
    this.pointer = null; // y, when the mouse is over the book
  }

  y(price) { return this.h / 2 - (price - this.centre) * this.row; }
  priceAt(y) { return Math.round(this.centre - (y - this.h / 2) / this.row); }

  draw(market, dt = 0.016) {
    const { canvas, ctx, map, mapCtx } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = canvas.clientWidth;
    this.h = canvas.clientHeight;
    const [W, H] = [Math.round(this.w * dpr), Math.round(this.h * dpr)];
    if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.row = Math.max(4, Math.min(9, this.h / 62));
    const ladder = Math.min(this.ladder, this.w * 0.34);
    const right = this.w - ladder; // where "now" is
    this.centre = this.centre === null ? market.mid : this.centre + (market.mid - this.centre) * (1 - Math.exp(-dt * 3));
    const { row, column } = this;

    // The heat map, one pixel a cell, scaled up.
    const cols = Math.ceil(right / column) + 2;
    const rows = Math.ceil(this.h / row) + 2;
    const top = Math.ceil(this.centre + this.h / 2 / row);
    if (map.width !== cols || map.height !== rows) {
      [map.width, map.height] = [cols, rows];
      this.image = mapCtx.createImageData(cols, rows);
      this.pixels = new Uint32Array(this.image.data.buffer);
    }
    this.pixels.fill(EMPTY);
    const { columns } = market;
    for (let x = 0; x < cols; x++) {
      const c = columns[columns.length - cols + x];
      if (!c) continue;
      for (let y = 0; y < rows; y++) {
        const price = top - y;
        const qty = c.cells[price - c.base];
        if (qty) this.pixels[y * cols + x] = (price <= c.bid ? BIDS : ASKS)[heat(qty)];
      }
    }
    mapCtx.putImageData(this.image, 0, 0);
    ctx.fillStyle = '#06080c';
    ctx.fillRect(0, 0, this.w, this.h);
    const slide = ((market.now / COLUMN) % 1) * column;
    const left = right - cols * column + column - slide;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, right, this.h);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(map, left, this.y(top) - row / 2, cols * column, rows * row);

    // The best bid and ask, then the trades.
    for (const side of ['bid', 'ask']) {
      ctx.beginPath();
      for (let x = 0; x < cols; x++) {
        const c = columns[columns.length - cols + x];
        if (c) ctx.lineTo(left + (x + 0.5) * column, this.y(c[side]));
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const t of market.trades) {
      const x = right - ((market.now - t.time) / COLUMN) * column;
      if (x < -20) continue;
      const r = Math.min(13, 0.9 + Math.sqrt(t.qty) * 0.42);
      ctx.beginPath();
      ctx.arc(x, this.y(t.price), r, 0, 7);
      ctx.fillStyle = t.side === BUY ? 'rgba(94, 231, 255, 0.5)' : 'rgba(255, 106, 213, 0.5)';
      ctx.fill();
      ctx.strokeStyle = t.mine ? '#fff' : t.side === BUY ? '#5ee7ff' : '#ff6ad5';
      ctx.lineWidth = t.mine ? 2 : 1;
      ctx.stroke();
    }
    ctx.restore();
    if (ladder) this.#book(market, right, top, rows);
  }

  #book(market, right, top, rows) {
    const { ctx, row, w, h } = this;
    const { depth, best } = market.book;
    ctx.fillStyle = '#090b11';
    ctx.fillRect(right, 0, w - right, h);
    ctx.font = `11px ${MONO}`;
    ctx.textBaseline = 'middle';
    const bars = right + 52;
    let most = 400;
    for (let price = top - rows; price <= top; price++) most = Math.max(most, depth[BUY][price] | 0, depth[SELL][price] | 0);
    this.most = this.most ? this.most + (most - this.most) * 0.1 : most;
    for (let price = top - rows; price <= top; price++) {
      const qty = (depth[BUY][price] | 0) + (depth[SELL][price] | 0);
      const y = this.y(price);
      if (qty) {
        ctx.fillStyle = price <= best[BUY] ? '#22a9d0' : '#cc3e98';
        ctx.fillRect(bars, y - row / 2 + 0.5, Math.sqrt(qty / this.most) * (w - bars - 6), Math.max(1, row - 1));
      }
      if (price % 10 === 0) {
        ctx.fillStyle = '#7a8095';
        ctx.fillText((price * TICK).toFixed(2), right + 8, y);
      }
    }
    ctx.fillStyle = '#fff';
    for (const { price } of market.mine.values()) { // your orders
      const y = this.y(price);
      ctx.beginPath();
      ctx.moveTo(bars - 9, y - 4);
      ctx.lineTo(bars - 2, y);
      ctx.lineTo(bars - 9, y + 4);
      ctx.fill();
    }
    if (this.pointer === null) return;
    const price = this.priceAt(this.pointer);
    const side = price < market.mid ? 'Buy' : 'Sell';
    const label = `${side} at ${(price * TICK).toFixed(2)}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(right, this.y(price) - row / 2, w - right, row);
    const wide = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(12, 14, 20, 0.96)';
    ctx.fillRect(right - wide - 6, this.y(price) - 11, wide, 22);
    ctx.fillStyle = side === 'Buy' ? '#5ee7ff' : '#ff8fe0';
    ctx.fillText(label, right - wide + 2, this.y(price));
  }
}
