// Expressions to functions. Types and names are checked while compiling, before any row is read, and
// what comes out takes a frame, one row from each table in play, and gives back a value.

import { AGGREGATES, FUNCTIONS, LEAST, WINDOWS, arity, textOf } from './functions.js';
import { SqlError } from './parse.js';

// Conditions are 1, 0 or NULL, and NULL means nobody knows.
const COMPARE = {
  '=': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a === b ? 1 : 0; },
  '<>': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a === b ? 0 : 1; },
  '<': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a < b ? 1 : 0; },
  '<=': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a <= b ? 1 : 0; },
  '>': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a > b ? 1 : 0; },
  '>=': (l, r) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : a >= b ? 1 : 0; },
};
export const FLIP = { '=': '=', '<>': '<>', '<': '>', '<=': '>=', '>': '<', '>=': '<=' };

const both = (l, r, sum) => (f) => { const a = l(f); if (a === null) return null; const b = r(f); return b === null ? null : sum(a, b); };
// + 0 turns the computer's -0 into 0
const ARITHMETIC = {
  '+': () => (a, b) => a + b,
  '-': () => (a, b) => a - b,
  '*': () => (a, b) => a * b + 0,
  '/': (whole) => (whole ? (a, b) => (b === 0 ? null : Math.trunc(a / b) + 0) : (a, b) => (b === 0 ? null : a / b)),
  '%': () => (a, b) => { const by = Math.trunc(b); return by === 0 ? null : (Math.trunc(a) % by) + 0; },
};

const KIND = (type) => (type === 'text' ? 'text' : 'a number');
const isText = (c) => c.type === 'text';
const likeTest = (pattern) => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[^]*').replace(/_/g, '[^]')}$`, 'iu');

/** One key for several values, different for every different list. */
export const keyOf = (values) => values.map((v) => (typeof v === 'string' ? `${v.length}:${v}` : v)).join();

function make(parts, key, type, fn, constant = parts.every((p) => p.constant)) {
  const uses = new Set(parts.flatMap((p) => [...p.uses]));
  const c = { fn, type, key, uses, constant, bare: parts.find((p) => p.bare)?.bare ?? null, heavy: parts.some((p) => p.heavy) };
  if (constant) { c.value = fn([]); c.fn = () => c.value; }
  return c;
}

/**
 * ctx: { find(node), plan(select), aggs, wins, grouped, place }. `aggs` and `wins` collect what has
 * to be worked out over many rows, and are null where that isn't allowed.
 */
export function compile(node, ctx) {
  const c = build(node, ctx);
  if (ctx.grouped?.keys.has(c.key)) c.bare = null;
  return c;
}

/** A compiled condition. */
export function condition(node, ctx) {
  const c = compile(node, ctx);
  if (isText(c)) throw new SqlError("This is text, so it can't be true or false. Compare it with something.", node);
  return c;
}

function build(node, ctx) {
  const sub = (n) => compile(n, ctx);
  const bad = (message) => { throw new SqlError(message, node); };
  switch (node.op) {
    case 'lit': return make([], JSON.stringify(node.value), node.type, () => node.value);
    case 'col': {
      const { slot, i, type } = ctx.find(node);
      const c = make([], `#${slot}.${i}`, type, (f) => f[slot][i], false);
      c.uses.add(slot);
      c.column = { slot, i };
      if (ctx.grouped?.slots.has(slot) && !ctx.grouped.whole.has(slot)) c.bare = node;
      return c;
    }
    case 'and': case 'or': {
      const [l, r] = [condition(node.l, ctx), condition(node.r, ctx)];
      const [a, b] = [l.fn, r.fn];
      return make([l, r], `(${l.key} ${node.op} ${r.key})`, 'int', node.op === 'and'
        ? (f) => { const x = a(f); if (x === 0) return 0; const y = b(f); return y === 0 ? 0 : x === null || y === null ? null : 1; }
        : (f) => { const x = a(f); if (x) return 1; const y = b(f); return y ? 1 : x === null || y === null ? null : 0; });
    }
    case 'not': {
      const e = condition(node.e, ctx);
      const { fn } = e;
      return make([e], `(not ${e.key})`, 'int', (f) => { const v = fn(f); return v === null ? null : v ? 0 : 1; });
    }
    case 'isnull': {
      const e = sub(node.e);
      const { fn } = e;
      return make([e], `(${e.key} is ${node.not}null)`, 'int', node.not ? (f) => (fn(f) === null ? 0 : 1) : (f) => (fn(f) === null ? 1 : 0));
    }
    case 'is': {
      const [l, r] = [sub(node.l), sub(node.r)];
      const yes = node.not ? 0 : 1;
      return make([l, r], `(${l.key} is ${node.not}${r.key})`, 'int', (f) => (l.fn(f) === r.fn(f) ? yes : 1 - yes));
    }
    case '=': case '<>': case '<': case '<=': case '>': case '>=': {
      const [l, r] = [sub(node.l), sub(node.r)];
      if (l.type && r.type && isText(l) !== isText(r)) bad(`Can't compare ${KIND(l.type)} with ${KIND(r.type)}.${isText(l) ? ` Put quotes round the number to make it text.` : ''}`);
      const c = make([l, r], `(${l.key} ${node.op} ${r.key})`, 'int', COMPARE[node.op](l.fn, r.fn));
      return Object.assign(c, { sign: node.op, l, r });
    }
    case '+': case '-': case '*': case '/': case '%': {
      const [l, r] = [sub(node.l), sub(node.r)];
      if (isText(l) || isText(r)) bad(`Can't use ${node.op} on text.${node.op === '+' ? ' To join text together, use ||.' : ''}`);
      const whole = l.type !== 'real' && r.type !== 'real';
      return make([l, r], `(${l.key} ${node.op} ${r.key})`, whole ? 'int' : 'real', both(l.fn, r.fn, ARITHMETIC[node.op](whole)));
    }
    case 'neg': {
      const e = sub(node.e);
      if (isText(e)) bad("Can't put a minus sign in front of text.");
      return make([e], `(-${e.key})`, e.type, (f) => { const v = e.fn(f); return v === null ? null : 0 - v; });
    }
    case '||': {
      const [l, r] = [sub(node.l), sub(node.r)];
      return make([l, r], `(${l.key} || ${r.key})`, 'text', both(l.fn, r.fn, (a, b) => textOf(a, l.type) + textOf(b, r.type)));
    }
    case 'like': {
      const [l, r] = [sub(node.l), sub(node.r)];
      const fixed = r.constant && r.value !== null ? likeTest(textOf(r.value, r.type)) : null;
      return make([l, r], `(${l.key} like ${r.key})`, 'int', both(l.fn, r.fn, (a, b) => ((fixed ?? likeTest(textOf(b, r.type))).test(textOf(a, l.type)) ? 1 : 0)));
    }
    case 'in': {
      const e = sub(node.e);
      if (node.select) return isIn(node, e, ctx);
      const list = node.list.map(sub);
      for (const [i, item] of list.entries()) if (e.type && item.type && isText(e) !== isText(item)) throw new SqlError(`Can't look for ${KIND(e.type)} in a list with ${KIND(item.type)}.`, node.list[i]);
      const key = `(${e.key} in ${list.map((x) => x.key)})`;
      if (!list.every((x) => x.constant)) {
        return make([e, ...list], key, 'int', (f) => {
          const v = e.fn(f);
          const values = list.map((x) => x.fn(f));
          return v !== null && values.includes(v) ? 1 : v === null || values.includes(null) ? null : 0;
        });
      }
      const values = new Set(list.map((x) => x.value));
      const missing = values.delete(null) ? null : 0;
      const c = make([e, ...list], key, 'int', list.length ? (f) => { const v = e.fn(f); return v === null ? null : values.has(v) ? 1 : missing; } : () => 0);
      return Object.assign(c, { e, among: () => values });
    }
    case 'scalar': {
      const plan = ctx.plan(node.select);
      if (plan.columns.length !== 1) bad(`A query used as a value has to give one column, and this one gives ${plan.columns.length}.`);
      return subquery(plan, ctx, plan.columns[0].type, (f) => { let v = null; plan.run(f, (row) => { [v] = row; return false; }); return v; });
    }
    case 'exists': {
      const plan = ctx.plan(node.select);
      return subquery(plan, ctx, 'int', (f) => { let v = 0; plan.run(f, () => { v = 1; return false; }); return v; });
    }
    case 'case': {
      const base = node.base && sub(node.base);
      const whens = node.whens.map(([when, then]) => [base ? sub(when) : condition(when, ctx), sub(then)]);
      const other = node.other ? sub(node.other) : null;
      const types = [...whens.map(([, then]) => then.type), other?.type ?? null].filter(Boolean);
      if (types.includes('text') && types.some((t) => t !== 'text')) bad('Every answer in a CASE has to be text, or every one a number.');
      const tests = whens.map(([when, then]) => [when.fn, then.fn]);
      const last = other?.fn ?? (() => null);
      return make([base, ...whens.flat(), other].filter(Boolean), `case ${base?.key}:${whens.map(([a, b]) => `${a.key}>${b.key}`)}:${other?.key}`, types.includes('real') ? 'real' : types[0] ?? null, base
        ? (f) => { const v = base.fn(f); for (const [when, then] of tests) if (v !== null && when(f) === v) return then(f); return last(f); }
        : (f) => { for (const [when, then] of tests) if (when(f)) return then(f); return last(f); });
    }
    case 'cast': {
      const e = sub(node.e);
      const turn = {
        text: (v) => textOf(v, e.type),
        real: (v) => (isText(e) ? Number(/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(v)?.[0] ?? 0) : v),
        int: (v) => (isText(e) ? Number(/^\s*[+-]?\d+/.exec(v)?.[0] ?? 0) : Math.trunc(v)) + 0,
      }[node.type];
      return make([e], `cast(${e.key} ${node.type})`, node.type, (f) => { const v = e.fn(f); return v === null ? null : turn(v); });
    }
    case 'call': return call(node, ctx);
  }
  throw new Error(`No way to compile ${node.op}`);
}

/** Runs a subquery once for each different set of values it uses from outside, and remembers. */
function subquery(plan, ctx, type, work) {
  const refs = [...plan.refs.values()];
  const c = make([], `query ${plan.id}`, type, null, false);
  for (const { slot } of refs) c.uses.add(slot);
  c.heavy = true;
  c.bare = refs.find((ref) => ctx.grouped?.slots.has(ref.slot) && !ctx.grouped.whole.has(ref.slot) && !ctx.grouped.keys.has(`#${ref.slot}.${ref.i}`))?.node ?? null;
  const seen = new Map();
  c.fn = (f) => {
    const key = refs.length === 1 ? f[refs[0].slot][refs[0].i] : refs.length ? keyOf(refs.map((r) => f[r.slot][r.i])) : '';
    let v = seen.get(key);
    if (v !== undefined) { plan.saved++; return v; }
    plan.runs++;
    v = work(f);
    if (seen.size < 50000) seen.set(key, v); // shortcut: stops remembering past this many, fine at this size of data
    return v;
  };
  return c;
}

function isIn(node, e, ctx) {
  const plan = ctx.plan(node.select);
  const [column] = plan.columns;
  if (plan.columns.length !== 1) throw new SqlError(`IN needs a query with one column, and this one gives ${plan.columns.length}.`, node);
  if (e.type && column.type && isText(e) !== isText(column)) throw new SqlError(`Can't look for ${KIND(e.type)} in a column of ${KIND(column.type)}.`, node);
  const list = subquery(plan, ctx, null, (f) => { const values = new Set(); plan.run(f, ([v]) => { values.add(v); }); return values; });
  const c = make([e, list], `(${e.key} in ${list.key})`, 'int', (f) => {
    const values = list.fn(f);
    if (!values.size) return 0;
    const v = e.fn(f);
    return v === null ? null : values.has(v) ? 1 : values.has(null) ? null : 0;
  }, false);
  if (!list.uses.size) Object.assign(c, { e, among: () => list.fn([]) });
  return c;
}

/** Compiles the arguments of a call, checking how many there are and what type each is. */
function args(node, spec, ctx) {
  const [least, most, letters] = arity(spec.takes);
  const n = node.args.length;
  const called = node.name.toUpperCase();
  if (node.star ? node.name !== 'count' : n < least || n > most) {
    throw new SqlError(`${called} takes ${least === most ? least || 'no' : most === Infinity ? `at least ${least}` : `${least} to ${most}`} argument${least === 1 && most === 1 ? '' : 's'}, not ${node.star ? '*' : n}.`, node);
  }
  return node.args.map((arg, i) => {
    const c = compile(arg, ctx);
    const want = letters[Math.min(i, letters.length - 1)];
    if (want === 'n' && isText(c)) throw new SqlError(`${called} needs a number here, and this is text.`, arg);
    return want === 't' && !isText(c) ? { ...c, fn: (f) => textOf(c.fn(f), c.type) } : c;
  });
}

function call(node, ctx) {
  const { name } = node;
  const called = name.toUpperCase();
  const spec = FUNCTIONS[name] ?? (node.args.length > 1 && LEAST[name]);
  if (spec && !node.over) {
    const parts = args(node, spec, ctx);
    const types = parts.map((p) => p.type);
    if (/^a/.test(spec.takes) && types.includes('text') && types.some((t) => t && t !== 'text')) throw new SqlError(`${called} needs its values to be all text or all numbers.`, node);
    const type = typeof spec.type === 'function' ? spec.type(types) : spec.type;
    const fns = parts.map((p) => p.fn);
    const { run } = spec;
    const [a, b] = fns;
    return make(parts, `${name}(${parts.map((p) => p.key)})`, type, spec.nulls ? (f) => run(...fns.map((fn) => fn(f)))
      : fns.length === 1 ? (f) => { const v = a(f); return v === null ? null : run(v); }
      : fns.length === 2 ? both(a, b, run)
      : (f) => { const values = fns.map((fn) => fn(f)); return values.includes(null) ? null : run(...values); });
  }

  const aggregate = AGGREGATES[name];
  const over = aggregate ?? WINDOWS[name];
  if (!over) throw new SqlError(`There's no function called ${called}.`, node);
  if (!aggregate && !node.over) throw new SqlError(`${called} needs OVER (…), to say which rows it looks at.`, node);
  const list = node.over ? ctx.wins : ctx.aggs;
  if (!list) {
    throw new SqlError(node.over ? `${called} OVER can't be used ${ctx.place}. Give the query a name with WITH, then filter it outside.`
      : ctx.place === 'in WHERE' ? `${called} can't be used in WHERE, which looks at one row at a time. Filter groups with HAVING.` : `${called} can't be used ${ctx.place}.`, node);
  }
  const inner = { ...ctx, wins: null, place: `inside ${called}`, ...(node.over ? {} : { aggs: null, grouped: null }) };
  const parts = args(node, over, inner);
  const filter = node.filter && condition(node.filter, inner);
  const key = (c) => `${c.e.key}${c.desc ? '-' : '+'}`;
  const window = node.over && {
    partition: node.over.partition.map((e) => compile(e, inner)),
    order: node.over.order.map((o) => ({ e: compile(o.e, inner), desc: o.desc })),
    frame: node.over.frame,
  };
  const says = `${name}(${node.distinct ? 'distinct ' : ''}${node.star ? '*' : parts.map((p) => p.key)})${filter ? ` filter ${filter.key}` : ''}${window ? ` over ${window.partition.map((p) => p.key)};${window.order.map(key)};${window.frame}` : ''}`;
  let k = list.findIndex((x) => x.key === says);
  if (k < 0) {
    k = list.length;
    const type = typeof over.type === 'function' ? over.type(parts.map((p) => p.type)) : over.type;
    list.push({ key: says, name, parts, filter, window, type, distinct: node.distinct, spec: over, node, states: aggregate?.make(parts[0]?.type) });
  }
  const { slot } = list;
  const c = make([...parts, ...(filter ? [filter] : []), ...(window ? [...window.partition, ...window.order.map((o) => o.e)] : [])], says, list[k].type, (f) => f[slot][k], false);
  if (!node.over) c.bare = null;
  return c;
}
