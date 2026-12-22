// The board: a square, a quarter circle, and where every dart landed. The front page draws one too.
const [IN, OUT] = ['#22a9d0', '#ff6ad5'];

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    this.darts = [];
    this.clear();
  }

  clear() {
    this.thrown = 0;
    this.inside = 0;
    this.darts.length = 0;
    this.drawn = Infinity; // draw it all again
  }

  throw(count, rand = Math.random) {
    for (let i = 0; i < count; i++) {
      const [x, y] = [rand(), rand()];
      this.inside += x * x + y * y <= 1;
      this.thrown += 1;
      // shortcut: past 60,000 the square is full, so only the count goes on
      if (this.darts.length < 60_000) this.darts.push([x, y]);
    }
  }

  get pi() { return (4 * this.inside) / this.thrown; }

  draw() {
    const { canvas } = this;
    const scale = Math.min(2, devicePixelRatio || 1);
    const [w, h] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)];
    if (!w || !h) return;
    const ctx = canvas.getContext('2d');
    if (canvas.width !== w || canvas.height !== h || this.drawn > this.darts.length) {
      [canvas.width, canvas.height] = [w, h];
      this.drawn = 0;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = scale;
      ctx.beginPath();
      ctx.ellipse(0, h, w, h, 0, -Math.PI / 2, 0);
      ctx.stroke();
    }
    const size = 1.3 * scale;
    for (; this.drawn < this.darts.length; this.drawn++) {
      const [x, y] = this.darts[this.drawn];
      ctx.fillStyle = x * x + y * y <= 1 ? IN : OUT;
      ctx.fillRect(x * w - size / 2, h - y * h - size / 2, size, size);
    }
  }
}
