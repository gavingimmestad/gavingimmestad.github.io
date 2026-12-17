// Draws the banks as a network: the big ones in the middle, the small ones around them, and a line
// for every loan. A ring round each bank is the capital it has left.

const ROUND = 0.95; // seconds a round takes to play
const TAU = Math.PI * 2;

export class Network {
  constructor(canvas, { labels = true } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.labels = labels;
    this.hover = -1;
    this.result = null;
    this.clock = 0;
  }

  /** Angles are fixed by who lends to whom, so moving a slider never moves a bank. */
  setStructure({ banks, links }) {
    const core = banks.flatMap((b, i) => (b.core ? [i] : []));
    this.angle = new Float64Array(banks.length);
    core.forEach((i, k) => { this.angle[i] = (k / core.length) * TAU - Math.PI / 2; });
    const outer = banks.flatMap((b, i) => (b.core ? [] : [i]));
    const pull = new Map(outer.map((i) => {
      let [x, y] = [0, 0];
      for (const l of links) {
        const other = l.from === i ? l.to : l.to === i ? l.from : -1;
        if (other < 0 || !banks[other].core) continue;
        x += Math.cos(this.angle[other]);
        y += Math.sin(this.angle[other]);
      }
      return [i, Math.atan2(y, x)];
    }));
    outer.sort((a, b) => pull.get(a) - pull.get(b)); // next to the big banks they deal with
    outer.forEach((i, k) => { this.angle[i] = ((k + 0.5) / outer.length) * TAU - Math.PI; });
    this.stagger = new Float64Array(banks.length);
    outer.forEach((i, k) => { this.stagger[i] = k % 2; });
  }

  setSystem(system) {
    this.system = system;
    this.result = null;
  }

  play(result) {
    this.result = result;
    this.clock = 0;
  }

  finish() { this.clock = Infinity; }

  get playing() { return this.result !== null && this.clock < this.result.rounds.length * ROUND; }

  place(i) {
    const { w, h } = this;
    const { core, size } = this.system.banks[i];
    const scale = Math.min(1, Math.sqrt((w * h) / 520_000));
    const r = (3 + 0.95 * Math.sqrt(size)) * Math.max(0.45, scale);
    const out = core ? 0.5 : 1 - 0.13 * this.stagger[i];
    const margin = this.labels && w > 760 ? 58 : 20;
    return { x: w / 2 + Math.cos(this.angle[i]) * (w / 2 - margin) * out * (core ? 0.86 : 1),
      y: h / 2 + Math.sin(this.angle[i]) * (h / 2 - Math.min(margin, 36)) * out, r };
  }

  /** The bank under a point, or -1. */
  at(x, y) {
    let best = -1;
    let near = Infinity;
    this.system.banks.forEach((_, i) => {
      const p = this.place(i);
      const d = Math.hypot(p.x - x, p.y - y) - p.r;
      if (d < 9 && d < near) [best, near] = [i, d];
    });
    return best;
  }

  draw(dt = 0) {
    const { canvas, ctx, system, result } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = (this.w = canvas.clientWidth);
    const h = (this.h = canvas.clientHeight);
    const [W, H] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.clock += dt;
    const { banks, loans } = system;
    const spots = banks.map((_, i) => this.place(i));
    const last = result ? result.rounds.length - 1 : 0;
    const round = result ? Math.min(last, Math.floor(this.clock / ROUND)) : -1;
    const part = result ? (round === last ? 1 : (this.clock / ROUND) % 1) : 0;
    const failed = (i) => result !== null && result.failedIn[i] >= 0 && result.failedIn[i] <= round;

    const biggest = Math.max(...loans.map((l) => l.amount));
    const curve = (l) => {
      const [a, b] = [spots[l.to], spots[l.from]]; // losses run from the borrower to the lender
      return { a, b, cx: (a.x + b.x) / 2 + (w / 2 - (a.x + b.x) / 2) * 0.35, cy: (a.y + b.y) / 2 + (h / 2 - (a.y + b.y) / 2) * 0.35 };
    };
    for (const l of loans) {
      const { a, b, cx, cy } = curve(l);
      const weight = Math.sqrt(l.amount / biggest);
      const mine = this.hover >= 0 && (l.from === this.hover || l.to === this.hover);
      const bad = failed(l.to);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.lineWidth = 0.5 + weight * 2.6;
      ctx.strokeStyle = mine ? 'rgba(236, 238, 246, 0.75)'
        : bad ? `rgba(255, 77, 94, ${0.1 + 0.3 * weight})`
          : `rgba(140, 150, 210, ${(this.hover >= 0 ? 0.4 : 1) * (0.07 + 0.3 * weight)})`;
      ctx.stroke();
    }
    if (result && round < last && part > 0.2) { // what the newly failed banks don't pay, on its way
      const t = (part - 0.2) / 0.8;
      for (const l of loans) {
        if (result.failedIn[l.to] !== round || failed(l.from)) continue;
        const { a, b, cx, cy } = curve(l);
        const x = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
        const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + 4 * Math.sqrt(l.amount / biggest), 0, TAU);
        ctx.fillStyle = '#ff9aa5';
        ctx.fill();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    banks.forEach((bank, i) => {
      const { x, y, r } = spots[i];
      const down = failed(i);
      const fresh = down && result.failedIn[i] === round && round < last;
      let left = 1;
      if (result && !down) {
        const now = result.rounds[round].equity[i];
        const next = result.rounds[Math.min(last, round + 1)].equity[i];
        left = Math.max(0, (now + (next - now) * Math.max(0, part * 1.25 - 0.25)) / bank.equity);
      }
      if (fresh) {
        ctx.beginPath();
        ctx.arc(x, y, r + 26 * part, 0, TAU);
        ctx.strokeStyle = `rgba(255, 77, 94, ${0.8 * (1 - part)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fillStyle = down ? (fresh && part < 0.2 ? '#ffd5d9' : '#8f2231') : i === this.hover ? '#2a3050' : '#141829';
      ctx.fill();
      ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.strokeStyle = down ? '#ff4d5e' : 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
      if (!down && left > 0) {
        ctx.beginPath();
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, left));
        ctx.strokeStyle = left > 0.66 ? '#5ee7ff' : left > 0.33 ? '#c9a2ff' : '#ff8fc7';
        ctx.stroke();
      }
      const wide = this.labels && w > 760;
      if (!this.labels || (!bank.core && !wide)) return;
      ctx.font = `600 ${bank.core ? 12 : 10.5}px system-ui, sans-serif`;
      ctx.fillStyle = down ? '#ffb3bb' : bank.core ? '#eceef6' : '#8d94ab';
      const side = Math.cos(this.angle[i]);
      if (bank.core) ctx.fillText(bank.name, x, y + r + 12);
      else {
        ctx.textAlign = side > 0.35 ? 'left' : side < -0.35 ? 'right' : 'center';
        const gap = r + 6;
        ctx.fillText(bank.name, x + (side > 0.35 ? gap : side < -0.35 ? -gap : 0), y + (Math.abs(side) > 0.35 ? 0 : Math.sign(Math.sin(this.angle[i])) * (gap + 5)));
        ctx.textAlign = 'center';
      }
    });
  }
}
