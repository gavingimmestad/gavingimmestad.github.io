// Queries: finding the cheapest way to answer one, then doing it. Rows flow through a chain of
// functions, one row at a time, and every step counts what it saw so the page can show it.

import { FLIP, compile, condition, keyOf } from './expr.js';
import { AGGREGATES } from './functions.js';
import { SqlError, closest } from './parse.js';
import { compare } from './tree.js';

const SAMPLE = 400; // rows tried when guessing how many a condition keeps
const DESCEND = 6; // what finding a place in an index costs, in rows read
const AGAIN = 200; // how many times a query that depends on an outer row is expected to run

/** One statement on its way through: where its rows are held, and how many it has looked at. */
export class Run {
  constructor(tables, sql, { indexes = true, hashes = true, reorder = true, most = 30e6 } = {}) {
    Object.assign(this, { tables, sql, indexes, hashes, reorder, most, frame: [], slots: 0, plans: 0, looked: 0 });
  }

  look() {
    if (++this.looked > this.most) throw new SqlError(`Stopped after looking at ${(this.most / 1e6).toLocaleString('en-US')} million rows. There's probably a join missing its ON.`);
  }

  text(node) { return (node.text ?? this.sql.slice(node.at, node.end)).replace(/\s+/g, ' '); }
}

/** The names a query can use: its own tables, then those of the query around it. */
class Scope {
  constructor(parent) {
    this.parent = parent;
    this.sources = [];
    this.ctes = new Map();
    this.refs = new Map(); // columns used in here that belong to a query outside
  }

  find(node) {
    const name = node.name.toLowerCase();
    const table = node.table?.toLowerCase();
    const passed = [];
    for (let s = this; s; s = s.parent) {
      const hits = s.sources.flatMap((source) => (table && source.alias.toLowerCase() !== table ? [] : source.columns.flatMap((c, i) => (c.name.toLowerCase() === name && (table || !source.merged?.has(name)) ? [{ source, i }] : []))));
      if (hits.length > 1) throw new SqlError(`${node.name} is in both ${hits[0].source.alias} and ${hits[1].source.alias}. Say which: ${hits[0].source.alias}.${node.name}.`, node);
      if (hits.length) {
        const [{ source, i }] = hits;
        const found = { slot: source.slot, i, type: source.columns[i].type, node };
        for (const p of passed) p.refs.set(`${found.slot}.${i}`, found);
        return found;
      }
      passed.push(s);
    }
    const tables = passed.flatMap((s) => s.sources);
    if (table && !tables.some((s) => s.alias.toLowerCase() === table)) throw new SqlError(`There's no table called ${node.table} in this query.`, node);
    const near = closest(name, tables.filter((s) => !table || s.alias.toLowerCase() === table).flatMap((s) => s.columns.map((c) => c.name)));
    throw new SqlError(`There's no column called ${node.name}.${near ? ` Did you mean ${near}?` : node.quoted ? ' Text goes in single quotes.' : ''}`, node);
  }

  cte(name) {
    for (let s = this; s; s = s.parent) if (s.ctes.has(name.toLowerCase())) return s.ctes.get(name.toLowerCase());
    return null;
  }
}

const widest = (a, b, node) => {
  if (a && b && (a === 'text') !== (b === 'text')) throw new SqlError('Both halves need the same types in each column: text with text, numbers with numbers.', node);
  return a === 'real' || b === 'real' ? 'real' : a ?? b;
};
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const named = (columns, names, node) => {
  if (names && names.length !== columns.length) throw new SqlError(`${node.name} names ${plural(names.length, 'column')}, but its query gives ${columns.length}.`, node);
  return columns.map((c, i) => ({ ...c, name: names?.[i] ?? c.name }));
};
function collect(plan, f) {
  const rows = [];
  plan.run(f, (row) => { rows.push(row); });
  return rows;
}

// ---- SELECT, with the parts that go round it: WITH, UNION, ORDER BY, LIMIT

export function planSelect(run, select, parent = null) {
  const scope = new Scope(parent);
  const plan = { id: run.plans++, refs: scope.refs, steps: [], runs: 0, saved: 0 };
  for (const cte of select.ctes) scope.ctes.set(cte.name.toLowerCase(), planWith(run, cte, scope));
  const plain = (n) => { throw new SqlError('LIMIT has to be a plain number.', n); };
  const number = (e) => { const v = e ? compile(e, { find: plain, plan: plain }).value : null; return v === null || v < 0 ? Infinity : v; };
  const limit = number(select.limit);
  const offset = select.offset ? number(select.offset) : 0;

  const body = planBody(run, select.body, scope, { order: select.order, limit: limit + offset });
  plan.columns = body.columns;
  plan.steps.push(...body.steps);
  const { order, width } = body;
  const turn = order.map(({ desc }) => (desc ? -1 : 1));
  const sort = (rows) => rows.sort((a, b) => {
    for (let k = 0; k < order.length; k++) {
      const d = compare(a[order[k].i], b[order[k].i]);
      if (d) return d * turn[k];
    }
    return 0;
  });
  const most = limit + offset;
  const room = Math.max(2000, most * 4); // with a LIMIT, only this many rows are ever kept
  const sorting = order.length && !body.ordered;
  const steps = [];
  if (sorting) steps.push({ say: `Sort by ${select.order.map((o) => run.text(o.e) + (o.desc ? ', largest first' : '')).join(', then ')}`, out: 0, note: most < Infinity ? `keeping the first ${most.toLocaleString('en-US')} as it goes` : '' });
  if (limit < Infinity || offset) steps.push({ say: limit < Infinity ? `Stop after ${plural(limit, 'row')}${offset ? `, leaving out the first ${offset}` : ''}` : `Leave out the first ${offset}`, out: 0 });
  plan.steps.push(...steps);

  plan.run = (f, emit) => {
    for (const cte of scope.ctes.values()) cte.renew?.();
    let seen = 0;
    const give = (row) => {
      if (seen++ < offset) return true;
      if (limit < Infinity || offset) steps.at(-1).out++;
      if (row.length > width) row.length = width;
      return emit(row) !== false && seen < most;
    };
    if (limit <= 0) return;
    if (!sorting) { body.run(f, give); return; }
    const rows = [];
    body.run(f, (row) => {
      rows.push(row);
      if (rows.length > room) sort(rows).length = most;
    });
    sort(rows);
    if (rows.length > most) rows.length = most;
    steps[0].out += rows.length;
    for (const row of rows) if (!give(row)) return;
  };
  return plan;
}

function planBody(run, body, scope, want = { order: [], limit: Infinity }) {
  if (body.op === 'core') return planCore(run, body, scope, want);
  if (body.op === 'values') return planValues(run, body, scope, want);

  const [l, r] = [planBody(run, body.l, scope), planBody(run, body.r, scope)];
  if (l.columns.length !== r.columns.length) throw new SqlError(`Both halves of ${body.op.toUpperCase()} need the same number of columns, and they have ${l.columns.length} and ${r.columns.length}.`, body);
  const columns = l.columns.map((c, i) => ({ name: c.name, type: widest(c.type, r.columns[i].type, body) }));
  const step = { say: { union: body.all ? 'Put the two together' : 'Put the two together, without repeats', intersect: 'Keep rows that are in both', except: 'Take away rows that are in the second' }[body.op], out: 0 };
  const id = columns.length === 1 ? (row) => row[0] : keyOf;
  return {
    columns,
    width: columns.length,
    order: want.order.map((o) => ({ i: outputColumn(o.e, columns) ?? (() => { throw new SqlError('After a UNION, ORDER BY can only use a column of the result.', o.e); })(), desc: o.desc })),
    steps: [...l.steps, { say: 'Then the second half', half: true, steps: r.steps }, step],
    run(f, emit) {
      let going = true;
      const give = (row) => { step.out++; going = emit(row) !== false; return going; };
      if (body.op === 'union' && body.all) { l.run(f, give); if (going) r.run(f, give); return; }
      const seen = new Set();
      const once = (row) => { const k = id(row); if (seen.has(k)) return true; seen.add(k); return give(row); };
      if (body.op === 'union') { l.run(f, once); if (going) r.run(f, once); return; }
      const other = new Set();
      r.run(f, (row) => { other.add(id(row)); });
      const keep = body.op === 'intersect';
      l.run(f, (row) => (other.has(id(row)) === keep ? once(row) : true));
    },
  };
}

/** Which column of the result an ORDER BY means, if it names one or gives its number. */
function outputColumn(e, columns) {
  if (e.op === 'lit' && e.type === 'int') {
    if (e.value < 1 || e.value > columns.length) throw new SqlError(`There's no column ${e.value}. The result has ${columns.length}.`, e);
    return e.value - 1;
  }
  if (e.op !== 'col' || e.table) return null;
  const at = columns.findIndex((c) => c.name.toLowerCase() === e.name.toLowerCase());
  return at < 0 ? null : at;
}

function planValues(run, body, scope, want) {
  const rows = body.rows.map((row) => row.map((e) => compile(e, { find: (n) => scope.find(n), plan: (s) => planSelect(run, s, scope), place: 'in VALUES' })));
  const width = rows[0].length;
  for (const row of rows) if (row.length !== width) throw new SqlError(`Every row of VALUES needs ${plural(width, 'value')}, like the first.`, body);
  const columns = rows[0].map((_, i) => ({ name: `column${i + 1}`, type: rows.reduce((t, row) => widest(t, row[i].type, body), null) }));
  const order = want.order.map((o) => ({ i: outputColumn(o.e, columns) ?? 0, desc: o.desc }));
  return { columns, width, order, steps: [{ say: plural(rows.length, 'row'), out: rows.length }], run(f, emit) { for (const row of rows) if (emit(row.map((c) => c.fn(f))) === false) return; } };
}

/** A named query. Its rows are worked out once, however many times they're used. */
function planWith(run, cte, scope) {
  const { body } = cte.select;
  const name = cte.name.toLowerCase();
  const itself = (n) => n.op === 'from' && n.table?.toLowerCase() === name;
  if (!cte.recursive || body.op !== 'union' || !some(body.r, itself)) {
    const plan = planSelect(run, cte.select, scope);
    return derived(plan, named(plan.columns, cte.columns, cte));
  }
  if (!body.r.from?.some(itself)) throw new SqlError(`${cte.name} can only refer to itself in its own FROM, not inside a subquery.`, cte);
  if (cte.select.order.length) throw new SqlError("A query that refers to itself can't have its own ORDER BY here. Sort it outside.", cte);
  const inner = new Scope(scope);
  const start = planBody(run, body.l, inner);
  const work = { columns: named(start.columns, cte.columns, cte), rows: [], list: () => work.rows, live: true };
  inner.ctes.set(name, work);
  let step;
  for (let again = true; again;) {
    step = planBody(run, body.r, inner);
    if (step.columns.length !== work.columns.length) throw new SqlError(`Both halves of ${cte.name} need the same number of columns.`, cte);
    again = false;
    work.columns = work.columns.map((c, i) => { const type = widest(c.type, step.columns[i].type, cte); again ||= type !== c.type; return { ...c, type }; });
  }
  const most = cte.select.limit ? compile(cte.select.limit, {}).value : Infinity;
  const count = { say: `Repeat on what's new until nothing is${body.all ? '' : ', leaving out repeats'}`, out: 0, note: '' };
  const id = work.columns.length === 1 ? (row) => row[0] : keyOf;
  const plan = {
    id: run.plans++, refs: inner.refs, columns: work.columns, runs: 0, saved: 0,
    steps: [...start.steps, { say: 'Then, from the rows it just found', half: true, steps: step.steps }, count],
    run(f, emit) {
      const seen = new Set();
      let rounds = 0;
      let total = 0;
      let fresh = [];
      const add = (row) => {
        if (!body.all) { const k = id(row); if (seen.has(k)) return true; seen.add(k); }
        if (total >= most) return false;
        fresh.push(row);
        if (++total > 2e6) throw new SqlError(`${cte.name} never stops. Give it a condition that ends.`, cte);
        return true;
      };
      start.run(f, add);
      while (fresh.length) {
        for (const row of fresh) if (emit(row.slice()) === false) return;
        work.rows = fresh;
        fresh = [];
        rounds++;
        step.run(f, add);
      }
      count.out = total;
      count.note = `${plural(rounds, 'round')}`;
    },
  };
  return derived(plan, work.columns);
}

/** A source whose rows come from a query. */
function derived(plan, columns = plan.columns) {
  let rows = null;
  return {
    plan, columns, live: plan.refs.size > 0,
    list(f) { if (!rows) { plan.runs++; rows = collect(plan, f); } return rows; },
    renew() { if (plan.refs.size) rows = null; }, // it uses an outer row, and that has changed
  };
}

// ---- one SELECT … FROM … WHERE … GROUP BY …

const split = (node) => (!node ? [] : node.op === 'and' ? [...split(node.l), ...split(node.r)] : [node]);

/** A copy of an expression with each column that isn't in a table, but names a result column, replaced by what that stands for. */
function unalias(node, items, scope) {
  if (Array.isArray(node)) return node.map((n) => unalias(n, items, scope));
  if (!node || typeof node !== 'object' || node.op === 'core') return node;
  if (node.op === 'col' && !node.table) {
    const item = items.find((x) => x.as?.toLowerCase() === node.name.toLowerCase());
    if (item && !scope.sources.some((s) => s.columns.some((c) => c.name.toLowerCase() === node.name.toLowerCase()))) return item.e;
    return node;
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, typeof v === 'object' ? unalias(v, items, scope) : v]));
}

function planCore(run, core, parent, want) {
  const scope = new Scope(parent);
  const f = run.frame;
  const subs = [];
  const ctx = { find: (n) => scope.find(n), plan: (s) => { const p = planSelect(run, s, scope); subs.push(p); return p; }, aggs: null, wins: null, grouped: null };

  // the tables, and the conditions on them
  const wheres = [];
  for (const item of core.from) {
    const source = bind(run, item, scope);
    if (item.using) {
      const pairs = item.using.map((col) => ({ op: '=', l: { ...col, table: scope.sources.find((s) => s.columns.some((c) => c.name.toLowerCase() === col.name.toLowerCase()))?.alias ?? item.as }, r: { ...col, table: item.as }, at: col.at, end: col.end, text: `${col.name} matches` }));
      item.on = pairs.reduce((l, r) => ({ op: 'and', l, r }));
      source.merged = new Set(item.using.map((c) => c.name.toLowerCase()));
    }
    scope.sources.push(source);
    const on = split(item.on);
    if (source.left) source.on = on; else wheres.push(...on.map((n) => [n, 'in ON']));
  }
  wheres.push(...split(core.where).map((n) => [n, 'in WHERE']));
  const { sources } = scope;
  const bit = new Map(sources.map((s, i) => [s.slot, 1 << i]));
  const rule = (node, place) => {
    const c = condition(node, { ...ctx, place });
    c.text = run.text(node);
    c.mask = 0;
    for (const slot of c.uses) { if (bit.has(slot)) c.mask |= bit.get(slot); else c.outer = true; }
    for (const side of [c.l, c.r, c.e]) if (side) side.mask = [...side.uses].reduce((m, slot) => m | (bit.get(slot) ?? 0), 0);
    return c;
  };
  const rules = wheres.map(([n, place]) => rule(n, place));
  sources.forEach((s, i) => {
    s.on &&= s.on.map((n) => rule(n, 'in ON'));
    const late = s.on?.find((c) => c.mask >> (i + 1));
    if (late) throw new SqlError("ON can only use this table and the ones before it.", core.from[i].on);
  });
  const gates = rules.filter((c) => !c.mask);
  const joined = sources.length ? planJoins(run, sources, rules.filter((c) => c.mask)) : { steps: [], each: (next) => () => next(f) };

  // what's wanted, with * spelled out
  const items = core.items.flatMap((item) => {
    if (item.op === 'item') return [{ ...item, name: item.as ?? (item.e.op === 'col' ? item.e.name : run.text(item.e)) }];
    const from = sources.filter((s) => !item.table || s.alias.toLowerCase() === item.table.toLowerCase());
    if (!from.length) throw new SqlError(item.table ? `There's no table called ${item.table} in this query.` : '* needs a table to read from.', item);
    return from.flatMap((s) => s.columns.filter((c) => item.table || !s.merged?.has(c.name.toLowerCase())).map((c) => ({ op: 'item', e: { op: 'col', table: s.alias, name: c.name, at: item.at, end: item.end }, name: c.name })));
  });
  const aliased = (node) => unalias(node, items, scope);

  // groups. Columns outside an aggregate have to be grouped by, or belong to a table whose key is.
  const aggs = Object.assign([], { slot: run.slots++ });
  const group = core.group.map((e) => {
    const n = e.op === 'lit' && e.type === 'int' ? items[outputColumn(e, items)].e : aliased(e);
    return compile(n, { ...ctx, place: 'in GROUP BY' });
  });
  const inner = { ...ctx, aggs, place: 'here' };
  const isGrouped = core.group.length > 0 || core.having !== null || some([core.items, want.order], isAggregate, false);
  if (isGrouped) {
    const keys = new Set(group.map((c) => c.key));
    const whole = new Set(sources.filter((s) => s.table?.key?.every((i) => keys.has(`#${s.slot}.${i}`))).map((s) => s.slot));
    inner.grouped = { keys, whole, slots: new Set(sources.map((s) => s.slot)) };
  }
  const wins = Object.assign([], { slot: run.slots++ });
  const grouped = (c, node) => {
    if (c.bare) throw new SqlError(`Each row here is a whole group, so ${run.text(c.bare)} could be many values. Add it to GROUP BY, or use something like MAX(${run.text(c.bare)}).`, c.bare.at === undefined ? node : c.bare);
    return c;
  };
  const having = core.having && grouped(condition(aliased(core.having), { ...inner, place: 'in HAVING' }), core.having);
  const outer = { ...inner, wins };
  const values = items.map((item) => grouped(compile(item.e, outer), item.e));
  const columns = items.map((item, i) => ({ name: item.name, type: values[i].type }));
  const order = want.order.map(({ e, desc }) => {
    let i = outputColumn(e, columns);
    if (i !== null) return { i, desc, c: values[i] };
    const c = grouped(compile(aliased(e), outer), e);
    i = values.findIndex((v) => v.key === c.key);
    if (i < 0) i = values.push(c) - 1;
    return { i, desc, c };
  });

  // rows already in order don't need sorting, and then a LIMIT can stop early
  const ordered = !isGrouped && want.order.length > 0 && want.limit < Infinity && joined.order?.(order);

  const steps = [];
  if (gates.length) steps.push({ say: `Check ${gates.map((c) => c.text).join(' and ')} first`, out: 0 });
  steps.push(...joined.steps);
  const distinct = core.distinct ? { say: 'Leave out repeats', out: 0 } : null;

  // the chain, from its last link to its first
  const width = items.length;
  const fns = values.map((c) => c.fn);
  let emit;
  let seen;
  const id = width === 1 ? (row) => row[0] : (row) => keyOf(row.slice(0, width));
  const project = () => {
    const row = new Array(fns.length);
    for (let i = 0; i < fns.length; i++) row[i] = fns[i](f);
    if (seen) { const k = id(row); if (seen.has(k)) return true; seen.add(k); distinct.out++; }
    return emit(row) !== false;
  };
  const slots = [...sources.map((s) => s.slot), aggs.slot];
  const stages = [];
  if (isGrouped) stages.push(grouping(run, group, aggs, having, slots, sources, core));
  if (wins.length) stages.push(windows(run, wins, slots));
  steps.push(...stages.flatMap((s) => s.steps));
  if (distinct) steps.push(distinct);
  const sinks = [project];
  for (const stage of stages.toReversed()) sinks.unshift(stage.make(sinks[0]));
  const start = joined.each(sinks[0]);
  if (subs.length) steps.push({ say: subs.length === 1 ? 'The query inside it' : 'The queries inside it', subs });

  return {
    columns, width, order, ordered, steps,
    run(_, to) {
      emit = to;
      seen = core.distinct ? new Set() : null;
      for (const s of sources) if (!s.cte) s.renew?.();
      for (const stage of stages) stage.begin();
      if (gates.every((c) => c.fn(f))) {
        if (gates.length) steps[0].out++;
        start();
      }
      for (const stage of stages) if (stage.finish() === false) return;
    },
  };
}

/** Whether any part of a tree passes a test, looking inside subqueries or not. */
function some(node, test, inside = true) {
  if (Array.isArray(node)) return node.some((n) => some(n, test, inside));
  if (!node || typeof node !== 'object' || (node.op === 'select' && !inside)) return false;
  return test(node) || Object.values(node).some((n) => some(n, test, inside));
}
const isAggregate = (n) => n.op === 'call' && !n.over && Boolean(AGGREGATES[n.name]) && !(n.args.length > 1 && /^(min|max)$/.test(n.name));

function bind(run, item, scope) {
  const source = { alias: item.as, slot: run.slots++, left: item.left };
  if (item.select) return Object.assign(derived(planSelect(run, item.select, scope.parent)), source);
  const cte = scope.cte(item.table);
  if (cte) return { ...source, from: item.table, plan: cte.plan, columns: cte.columns, live: cte.live, list: cte.list, cte };
  const table = run.tables.get(item.table.toLowerCase());
  if (!table) {
    const near = closest(item.table, [...run.tables.values()].map((t) => t.name));
    throw new SqlError(`There's no table called ${item.table}.${near ? ` Did you mean ${near}?` : ''}`, item);
  }
  return { ...source, from: table.name, table, columns: table.columns, live: false, list: () => table.rows };
}

// ---- joins

const distinctIn = (source, i) => {
  if (source.table) return source.table.distinct(i);
  source.counts ??= new Map();
  if (!source.counts.has(i)) source.counts.set(i, new Set(source.list([]).map((row) => row[i])).size);
  return source.counts.get(i);
};

/** Guesses how much of a table some conditions keep, one by one and together, by trying them on a sample of its rows. */
function taste(run, s, conditions) {
  if (s.live) { for (const c of conditions) c.share = 0.3; return 0.3 ** conditions.length; }
  if (!conditions.length) return 1;
  const rows = s.list(run.frame);
  const every = Math.max(1, rows.length / SAMPLE);
  const hits = conditions.map(() => 0);
  let tried = 0;
  let all = 0;
  for (let at = 0; at < rows.length; at += every) {
    run.frame[s.slot] = rows[Math.floor(at)];
    tried++;
    let ok = true;
    conditions.forEach((c, k) => { if (c.fn(run.frame)) hits[k]++; else ok = false; });
    if (ok) all++;
  }
  const share = (n) => Math.max(n, 0.3) / Math.max(1, tried);
  conditions.forEach((c, k) => { c.share = share(hits[k]); });
  return share(all);
}
/** A condition across tables, or on something from outside. */
function guess(sources, c) {
  if (c.sign !== '=') return c.sign === '<>' ? 0.9 : 0.3;
  const kinds = [c.l, c.r].map((side) => {
    const source = side.column && sources.find((s) => s.slot === side.column.slot);
    return source && !source.live ? distinctIn(source, side.column.i) : 1;
  });
  const most = Math.max(...kinds);
  return 1 / (most > 1 ? most : 50);
}

function planJoins(run, sources, rules) {
  const n = sources.length;
  sources.forEach((s, i) => {
    s.bit = 1 << i;
    s.size = s.live ? 100 : s.list(run.frame).length;
    const alone = (c) => c.mask === s.bit && !c.outer;
    const mine = rules.filter((c) => c.mask === s.bit);
    for (const c of mine) c.share = guess(sources, c);
    s.kept = s.size * taste(run, s, mine.filter(alone)) * mine.reduce((p, c) => (c.outer ? p * c.share : p), 1);
    s.after = 0; // the tables a LEFT JOIN has to wait for
    for (const c of s.on ?? []) { c.share = guess(sources, c); s.after |= c.mask & ~s.bit; }
    taste(run, s, (s.on ?? []).filter(alone));
  });
  for (const c of rules) c.share ??= guess(sources, c);
  const again = [...rules, ...sources.flatMap((s) => s.on ?? [])].some((c) => c.outer) || sources.some((s) => s.live) ? AGAIN : 1;

  /** The ways to find a table's rows, given the tables already in hand, each with what it costs. */
  const ways = (s, placed, loops) => {
    const usable = (s.left ? s.on : rules).filter((c) => c.mask & s.bit && !(c.mask & ~(placed | s.bit)));
    // each equality or range with this table alone on one side
    const pairs = usable.flatMap((c) => (!FLIP[c.sign] ? [] : [[c.l, c.r, c.sign], [c.r, c.l, FLIP[c.sign]]]
      .filter(([mine, other]) => mine.mask === s.bit && ![...mine.uses].some((u) => u !== s.slot) && !(other.mask & s.bit)).map(([mine, other, sign]) => ({ c, mine, other, sign }))));
    const found = [{ kind: 'scan', used: [], cost: loops * s.size }];
    const equal = pairs.filter((p) => p.sign === '=');
    if (run.hashes && equal.length) {
      const matched = equal.reduce((m, p) => m * p.c.share, s.size);
      found.push({ kind: 'hash', used: equal.map((p) => p.c), equal, cost: (s.live ? again : 1) * s.size * 1.5 + loops * (1.5 + matched) });
    }
    for (const index of (run.indexes && s.table?.indexes) || []) {
      const on = (col) => (p) => p.mine.column && p.mine.column.i === col;
      const keys = [];
      for (const col of index.cols) { const p = equal.find(on(col)); if (!p) break; keys.push(p); }
      const next = index.cols[keys.length];
      const low = pairs.find((p) => p.sign[0] === '>' && on(next)(p));
      const high = pairs.find((p) => p.sign[0] === '<' && p.sign !== '<>' && on(next)(p));
      const among = !keys.length && !low && !high && usable.find((c) => c.among && c.e.column?.slot === s.slot && c.e.column.i === next);
      const used = [...keys, low, high].filter(Boolean).map((p) => p.c);
      if (among) used.push(among);
      if (!used.length) continue;
      const matched = used.reduce((m, c) => m * c.share, s.size);
      found.push({ kind: 'index', index, keys, low, high, among, next, used, matched, cost: loops * ((among ? among.among().size : 1) * DESCEND + matched * 1.1) });
    }
    return found.reduce((a, b) => (b.cost < a.cost ? b : a));
  };

  // the cheapest order for every set of tables, built up from smaller sets (Selinger and others, 1979)
  const rowsAfter = (before, s, placed) => {
    const newly = rules.filter((c) => c.mask & s.bit && c.mask !== s.bit && !(c.mask & ~(placed | s.bit))).reduce((p, c) => p * c.share, 1);
    return s.left ? before * Math.max(1, s.on.reduce((m, c) => m * c.share, s.size)) * newly * (s.kept / Math.max(1, s.size)) : before * s.kept * newly;
  };
  const extend = (state, i) => {
    const s = sources[i];
    const way = ways(s, state.placed, state.rows * again);
    const rows = rowsAfter(state.rows, s, state.placed);
    return { placed: state.placed | s.bit, rows, cost: state.cost + way.cost + rows * again * 0.5, path: [...state.path, { s, way, rows }] };
  };
  let best = { placed: 0, rows: 1, cost: 0, path: [] };
  const allowed = (state, i) => !(state.placed & sources[i].bit) && !(sources[i].after & ~state.placed) && !(sources[i].left && !state.placed);
  if (!run.reorder || n === 1) {
    for (let i = 0; i < n; i++) best = extend(best, i);
  } else if (n <= 9) {
    const table = new Map([[0, best]]);
    for (let size = 0; size < n; size++) {
      for (const state of [...table.values()].filter((x) => x.path.length === size)) {
        for (let i = 0; i < n; i++) {
          if (!allowed(state, i)) continue;
          const made = extend(state, i);
          if (!(table.get(made.placed)?.cost <= made.cost)) table.set(made.placed, made);
        }
      }
    }
    best = table.get((1 << n) - 1);
  } else {
    // too many to try them all, so take the cheapest next table each time
    while (best.path.length < n) best = sources.map((_, i) => i).filter((i) => allowed(best, i)).map((i) => extend(best, i)).reduce((a, b) => (b.cost < a.cost ? b : a));
  }

  // turn the winner into steps, each condition going as early as it can
  let placed = 0;
  const steps = best.path.map(({ s, way, rows }) => {
    placed |= s.bit;
    const here = rules.filter((c) => c.mask & s.bit && !(c.mask & ~placed));
    const tests = here.filter((c) => !way.used.includes(c)).sort((a, b) => a.heavy - b.heavy);
    const on = s.left ? s.on.filter((c) => !way.used.includes(c)) : [];
    return { s, way, tests, on, guess: rows, out: 0, looked: 0, ...describe(s, way, tests, on) };
  });

  const each = (sink) => {
    let next = sink;
    for (const step of steps.toReversed()) next = link(run, step, next);
    return next;
  };
  /** Whether the first table can be read in the order that's wanted. Switches it to an index if one gives it. */
  const order = (keys) => {
    const [{ s, way }] = steps;
    const desc = keys[0].desc;
    if (!s.table || !run.indexes || way.kind === 'hash' || way.among || !keys.every((k) => k.desc === desc && k.c.column?.slot === s.slot)) return false;
    const fits = (index, from) => keys.every((k, j) => index.cols[from + j] === k.c.column.i);
    if (way.kind === 'index') {
      if (!fits(way.index, way.keys.length)) return false;
    } else {
      const index = s.table.indexes.find((x) => fits(x, 0));
      if (!index) return false;
      steps[0].way = { kind: 'index', index, keys: [], used: [], matched: s.size };
    }
    steps[0].way.desc = desc;
    Object.assign(steps[0], describe(s, steps[0].way, steps[0].tests, steps[0].on), { early: true });
    return true;
  };
  return { steps, each, order };
}

/** A step in plain words. */
function describe(s, way, tests, on) {
  const name = s.from ?? 'the query in brackets';
  const called = s.from && s.alias.toLowerCase() !== s.from.toLowerCase() ? `${name} (${s.alias})` : name;
  const list = (cs) => cs.map((c) => c.text).join(' and ');
  const cols = (is) => is.map((i) => s.columns[i].name).join(', ');
  let say = `Read every row of ${called}`;
  if (way.kind === 'index') say = way.used.length ? `Find rows in ${called} with its index on ${cols(way.index.cols)}` : `Read ${called} in order of ${cols(way.index.cols)}, from its index${way.desc ? ', backwards' : ''}`;
  if (way.kind === 'hash') say = `Match rows in ${called} with a hash table on ${way.equal.map((p) => (p.mine.column ? s.columns[p.mine.column.i].name : p.c.text)).join(', ')}`;
  const notes = [];
  if (way.used.length) notes.push(`where ${list(way.used)}`);
  if (on.length) notes.push(`on ${list(on)}`);
  if (tests.length) notes.push(`keep ${list(tests)}`);
  if (s.left) notes.push('rows with no match stay, with NULLs');
  return { say, note: notes.join(' · '), steps: s.plan && !s.cte?.shown ? ((s.cte ? (s.cte.shown = true) : 0), s.plan.steps) : undefined };
}

/** Reads one table for each row that reaches this step, and passes on the rows that fit. */
function link(run, step, next) {
  const f = run.frame;
  const { s, way } = step;
  const { slot } = s;
  const tests = step.tests.map((c) => c.fn);
  const pass = () => {
    for (let i = 0; i < tests.length; i++) if (!tests[i](f)) return true;
    step.out++;
    return next(f);
  };
  let visit = (row) => {
    f[slot] = row;
    step.looked++;
    run.look();
    return pass();
  };
  let each = opener(run, step);
  if (s.left) {
    const on = step.on.map((c) => c.fn);
    const none = s.columns.map(() => null);
    const inner = each;
    let hit;
    visit = (row) => {
      f[slot] = row;
      step.looked++;
      run.look();
      for (let i = 0; i < on.length; i++) if (!on[i](f)) return true;
      hit = true;
      return pass();
    };
    each = (go) => {
      hit = false;
      if (inner(go) === false) return false;
      if (hit) return true;
      f[slot] = none;
      return pass();
    };
  }
  return () => each(visit);
}

/** The function that visits a step's rows. */
function opener(run, step) {
  const f = run.frame;
  const { s, way } = step;
  if (way.kind === 'scan') {
    return (visit) => {
      const rows = s.list(f);
      for (let i = 0; i < rows.length; i++) if (visit(rows[i]) === false) return false;
      return true;
    };
  }

  if (way.kind === 'hash') {
    const mine = way.equal.map((p) => p.mine.fn);
    const others = way.equal.map((p) => p.other.fn);
    const key = (fns) => {
      if (fns.length === 1) return fns[0](f);
      const values = fns.map((fn) => fn(f));
      return values.includes(null) ? null : keyOf(values);
    };
    let table = null;
    let from = null;
    const build = (rows) => {
      from = rows;
      table = new Map();
      for (const row of rows) {
        f[s.slot] = row;
        step.built = (step.built ?? 0) + 1;
        run.look();
        const k = key(mine);
        const list = table.get(k);
        if (list) list.push(row); else table.set(k, [row]);
      }
    };
    return (visit) => {
      const rows = s.live || !table ? s.list(f) : from;
      if (rows !== from) build(rows);
      const k = key(others);
      const list = k === null ? undefined : table.get(k);
      if (list) for (let i = 0; i < list.length; i++) if (visit(list[i]) === false) return false;
      return true;
    };
  }

  const { index, keys, low, high, among, next, desc } = way;
  const { tree, cols } = index;
  const ranged = Boolean(low || high);
  const [lowOpen, highOpen] = [low?.sign === '>', high?.sign === '<'];
  let wanted;
  let from;
  let to;
  // whether a row is before, in or after the stretch of the index that's wanted
  const side = (row) => {
    for (let j = 0; j < wanted.length; j++) { const d = compare(row[cols[j]], wanted[j]); if (d) return d; }
    if (!ranged) return 0;
    const v = row[next];
    if (v === null || (from !== undefined && (v < from || (lowOpen && v === from)))) return -1;
    return to !== undefined && (v > to || (highOpen && v === to)) ? 1 : 0;
  };
  const start = desc ? (row) => side(row) > 0 : (row) => side(row) >= 0;
  const walk = (visit) => {
    let over = false;
    const step2 = (row) => {
      const at = side(row);
      if (desc ? at < 0 : at > 0) { over = true; return false; }
      return visit(row);
    };
    return (desc ? tree.back(start, step2) : tree.scan(start, step2)) || over;
  };
  return (visit) => {
    if (among) {
      for (const v of [...among.among()].filter((x) => x !== null).sort(compare)) { wanted = [v]; if (!walk(visit)) return false; }
      return true;
    }
    wanted = keys.map((p) => p.other.fn(f));
    from = low?.other.fn(f);
    to = high?.other.fn(f);
    return wanted.includes(null) || from === null || to === null ? true : walk(visit);
  };
}

// ---- groups and windows

function grouping(run, by, aggs, having, slots, sources, core) {
  const f = run.frame;
  const steps = [{ say: by.length ? `Group by ${core.group.map((e) => run.text(e)).join(', ')}` : 'Work out one answer for everything', note: aggs.length ? aggs.map((a) => run.text(a.node)).join(', ') : '', out: 0 }];
  if (having) steps.push({ say: `Keep groups where ${run.text(core.having)}`, out: 0 });
  const fns = by.map((c) => c.fn);
  const none = slots.map((slot) => sources.find((s) => s.slot === slot)?.columns.map(() => null));
  let groups;
  const open = () => ({ rows: slots.map((s) => f[s]), states: aggs.map((a) => a.states.start()), seen: aggs.map((a) => (a.distinct ? new Set() : null)) });
  const add = () => {
    const key = fns.length === 1 ? fns[0](f) : fns.length ? keyOf(fns.map((fn) => fn(f))) : '';
    let g = groups.get(key);
    if (!g) groups.set(key, g = open());
    for (let k = 0; k < aggs.length; k++) {
      const a = aggs[k];
      if (a.filter && !a.filter.fn(f)) continue;
      if (!a.parts.length) { g.states[k]++; continue; }
      const v = a.parts[0].fn(f);
      if (v === null) continue;
      if (g.seen[k]) { if (g.seen[k].has(v)) continue; g.seen[k].add(v); }
      g.states[k] = a.states.add(g.states[k], v, a.parts[1]?.fn(f));
    }
    return true;
  };
  let next;
  return {
    steps,
    make(after) { next = after; return add; },
    begin() { groups = new Map(); },
    finish() {
      if (!by.length && !groups.size) { slots.forEach((s, i) => { f[s] = none[i]; }); groups.set('', open()); }
      for (const g of groups.values()) {
        slots.forEach((s, i) => { f[s] = g.rows[i]; });
        f[aggs.slot] = aggs.map((a, k) => a.states.end(g.states[k]));
        steps[0].out++;
        if (having) { if (!having.fn(f)) continue; steps[1].out++; }
        if (next(f) === false) return false;
      }
      return true;
    },
  };
}

function windows(run, wins, slots) {
  const f = run.frame;
  for (const w of wins) if (w.distinct) throw new SqlError("DISTINCT can't be used with OVER.", w.node);
  const step = { say: `Work out ${wins.map((w) => run.text(w.node)).join(', ')}`, note: 'with every row in hand', out: 0 };
  let held;
  let next;
  const work = (w) => {
    const { partition, order, frame } = w.window;
    const rows = held.map((h, at) => {
      slots.forEach((s, i) => { f[s] = h[i]; });
      return { at, part: keyOf(partition.map((c) => c.fn(f))), keys: order.map((o) => o.e.fn(f)), args: w.parts.map((c) => c.fn(f)), counts: !w.filter || Boolean(w.filter.fn(f)) };
    });
    const answers = new Array(held.length);
    const parts = new Map();
    for (const row of rows) { const list = parts.get(row.part); if (list) list.push(row); else parts.set(row.part, [row]); }
    for (const list of parts.values()) {
      const n = list.length;
      const before = (a, b) => { for (let k = 0; k < order.length; k++) { const d = compare(a.keys[k], b.keys[k]); if (d) return order[k].desc ? -d : d; } return 0; };
      list.sort(before);
      // rows that tie in the order are peers, and share an answer
      const starts = [];
      const numbers = [];
      for (let i = 0; i < n; i++) { const fresh = i === 0 || before(list[i - 1], list[i]) !== 0; starts[i] = fresh ? i : starts[i - 1]; numbers[i] = fresh ? (numbers[i - 1] ?? 0) + 1 : numbers[i - 1]; }
      const ends = [];
      for (let i = n - 1; i >= 0; i--) ends[i] = i === n - 1 || starts[i + 1] === i + 1 ? i : ends[i + 1];
      const peers = { from: (i) => starts[i], number: (i) => numbers[i] };
      const span = (i) => (frame ? [Math.max(0, i + frame[0]), Math.min(n - 1, i + frame[1])] : [0, ends[i]]);
      if (w.spec.run) {
        if (w.name === 'ntile' && !(list[0].args[0] >= 1)) throw new SqlError('NTILE needs at least 1 group.', w.node);
        const value = (i) => list[i].args[0];
        for (let i = 0; i < n; i++) answers[list[i].at] = w.spec.run(i, n, peers, value, list[i].args);
      } else if (!w.states) {
        for (let i = 0; i < n; i++) { const [a, b] = span(i); answers[list[i].at] = a > b ? null : list[w.name === 'first_value' ? a : b].args[0]; }
      } else {
        const { start, add, end } = w.states;
        const take = (state, row) => (!row.counts || (w.parts.length && row.args[0] === null) ? state : add(state, row.args[0], row.args[1]));
        const growing = !frame || frame[0] === -Infinity;
        let state = start();
        let done = -1;
        for (let i = 0; i < n; i++) {
          const [a, b] = span(i);
          if (!growing) { state = start(); done = a - 1; }
          while (done < b) state = take(state, list[++done]);
          answers[list[i].at] = end(state);
        }
      }
    }
    return answers;
  };
  return {
    steps: [step],
    make(after) { next = after; return () => { held.push(slots.map((s) => f[s])); return true; }; },
    begin() { held = []; },
    finish() {
      const answers = wins.map(work);
      for (let i = 0; i < held.length; i++) {
        slots.forEach((s, k) => { f[s] = held[i][k]; });
        f[wins.slot] = answers.map((a) => a[i]);
        step.out++;
        if (next(f) === false) return false;
      }
      return true;
    },
  };
}
