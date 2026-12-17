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

  /** Works out only what the change can reach, each cell once, after everything it reads (Kahn, 1962). */
  #recalculate(changed) {
    const waiting = new Map(); // formula to redo → how many of the cells it reads are still to be done
    const reach = [...new Set(changed)];
    for (const key of reach) if (this.formulas.has(key)) waiting.set(key, 0);
    for (let i = 0; i < reach.length; i++) {
      for (const k of this.usedBy.get(reach[i]) ?? []) if (!waiting.has(k)) { waiting.set(k, 0); reach.push(k); }
    }
    for (const key of waiting.keys()) for (const k of this.usedBy.get(key) ?? []) waiting.set(k, waiting.get(k) + 1);
    const order = [...waiting.keys()].filter((k) => waiting.get(k) === 0);
    for (let i = 0; i < order.length; i++) {
      const key = order[i];
      this.values.set(key, this.#run(this.formulas.get(key)));
      waiting.delete(key);
      for (const k of this.usedBy.get(key) ?? []) {
        waiting.set(k, waiting.get(k) - 1);
        if (waiting.get(k) === 0) order.push(k);
      }
    }
    for (const key of waiting.keys()) this.values.set(key, CYCLE); // never came free: in a loop, or fed by one
    return [...order, ...waiting.keys()];
  }

  #run({ run, uses }) {
    if (uses.some((k) => this.values.get(k) === CYCLE)) return CYCLE; // even inside IFERROR, so the order of edits never matters
    try { return run(this); } catch (e) {
      if (e instanceof CellError) return e;
      throw e;
    }
  }
}
