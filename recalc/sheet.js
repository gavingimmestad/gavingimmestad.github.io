// The sheet: what is typed in each cell, what it comes to, and which cells depend on which.
import { CellError, COLS, compile, ROWS } from './formula.js';

const CYCLE = new CellError('#CYCLE!', 'this cell depends on itself');
export const keyOf = (r, c) => r * COLS + c;

/** Typed text as a value: 12, 5%, $1,200, TRUE or plain text. `format` is how it was written. */
export function read(source) {
  const s = source.trim();
  if (s === '') return { value: null };
  if (/^(true|false)$/i.test(s)) return { value: s.toLowerCase() === 'true' };
  const m = /^([-+]?)(\$?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)([eE][-+]?\d+)?(%?)$/.exec(s);
  if (!m) return { value: source.startsWith("'") ? source.slice(1) : source };
  const [, sign, dollar, digits, exponent = '', percent] = m;
  const value = Number(sign + digits.replaceAll(',', '') + exponent) / (percent ? 100 : 1);
  return { value, format: percent ? 'percent' : dollar ? 'money' : undefined };
}

export class Sheet {
  constructor(cells = []) {
    this.source = new Map(); // key → what was typed
    this.values = new Map(); // key → what it comes to
    this.formulas = new Map(); // key → { run, uses }
    this.usedBy = new Map(); // key → the keys of the formulas that read it
    this.waiting = new Int32Array(ROWS * COLS); // while recalculating: how many of the cells it reads are still to come
    this.looped = new Set(); // the keys that came to #CYCLE!
    this.past = [];
    this.future = [];
    this.firstOrder = this.#apply(cells.map(([r, c, text]) => [keyOf(r, c), text]));
  }

  text(r, c) { return this.source.get(keyOf(r, c)) ?? ''; }
  value(r, c) { return this.values.get(keyOf(r, c)) ?? null; }
  uses(r, c) { return this.formulas.get(keyOf(r, c))?.uses ?? []; }
  readers(r, c) { return [...(this.usedBy.get(keyOf(r, c)) ?? [])]; }

  /**
   * Types into cells, given as [row, column, text], and recalculates what depends on them. Returns the
   * keys recalculated, in the order it was done.
   */
  set(changes) {
    const after = changes.map(([r, c, text]) => [keyOf(r, c), text]);
    this.past.push({ before: after.map(([k]) => [k, this.source.get(k) ?? '']), after });
    this.future = [];
    return this.#apply(after);
  }
  undo() { return this.#travel(this.past, this.future, 'before'); }
  redo() { return this.#travel(this.future, this.past, 'after'); }
  #travel(from, to, side) {
    const step = from.pop();
    if (!step) return [];
    to.push(step);
    return this.#apply(step[side]);
  }

  #apply(changes) {
    for (const [key, text] of changes) this.#write(key, text);
    return this.#recalculate(changes.map(([key]) => key));
  }

  #write(key, text) {
    for (const k of this.formulas.get(key)?.uses ?? []) this.usedBy.get(k).delete(key);
    this.formulas.delete(key);
    this.values.delete(key);
    if (text === '') { this.source.delete(key); return; }
    this.source.set(key, text);
    if (!text.startsWith('=') || text === '=') { this.values.set(key, read(text).value); return; }
    try {
      const { run, refs } = compile(text.slice(1));
      const uses = new Set();
      for (const { r0, c0, r1, c1 } of refs) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) uses.add(keyOf(r, c));
      this.formulas.set(key, { run, uses: [...uses] });
      for (const k of uses) {
        if (!this.usedBy.has(k)) this.usedBy.set(k, new Set());
        this.usedBy.get(k).add(key);
      }
    } catch (e) {
      if (!(e instanceof CellError)) throw e;
      this.values.set(key, e);
    }
  }

  /** Every cell that depends on this one, however far away, nearest first. */
  downstream(r, c) {
    const found = new Set([keyOf(r, c)]);
    for (const key of found) for (const k of this.usedBy.get(key) ?? []) found.add(k);
    return [...found].slice(1);
  }

  /** Works out only what the change can reach, each cell once, after everything it reads (Kahn, 1962). */
  #recalculate(changed) {
    const { waiting, looped } = this;
    const start = new Set(changed);
    const reach = [...start];
    for (let i = 0; i < reach.length; i++) {
      for (const k of this.usedBy.get(reach[i]) ?? []) if (waiting[k]++ === 0 && !start.has(k)) reach.push(k);
    }
    const ready = reach.filter((key) => waiting[key] === 0);
    const order = [];
    for (let i = 0; i < ready.length; i++) {
      const key = ready[i];
      const formula = this.formulas.get(key);
      looped.delete(key);
      if (formula) {
        const value = this.#run(formula);
        if (value === CYCLE) looped.add(key);
        this.values.set(key, value);
        order.push(key);
      }
      for (const k of this.usedBy.get(key) ?? []) if (--waiting[k] === 0) ready.push(k);
    }
    for (const key of reach) { // whatever never came free is in a loop, or fed by one
      if (waiting[key] === 0) continue;
      waiting[key] = 0;
      looped.add(key);
      this.values.set(key, CYCLE);
      order.push(key);
    }
    return order;
  }

  #run({ run, uses }) {
    if (this.looped.size && uses.some((k) => this.looped.has(k))) return CYCLE; // even inside IFERROR, so the order of edits never matters
    try { return run(this); } catch (e) {
      if (e instanceof CellError) return e;
      throw e;
    }
  }
}
