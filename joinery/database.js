// Tables, and the statements that change them. A change builds new trees that share most of their
// pages with the old ones, so going back is only a matter of keeping the old ones.

import { compile } from './expr.js';
import { textOf } from './functions.js';
import { SqlError, closest, parse } from './parse.js';
import { Run, planSelect } from './query.js';
import { Tree, compare } from './tree.js';

const count = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
function already(node, what) {
  if (!node.thereOk) throw new SqlError(`There's already ${what} called ${node.name}.`, node);
  return { say: `There was already ${what} called ${node.name}.` };
}

/** A row is an array of its values, with its row number on the end. */
export class Table {
  constructor(name, columns, key, tree, indexes, last) {
    Object.assign(this, { name, columns, key, tree, indexes, last, counts: new Map() });
  }

  /** A table from rows that are already right. Its key gets an index. */
  static from(name, columns, key, rows) {
    const at = columns.length;
    const tree = Tree.from(rows.map((row, i) => [...row, i + 1]), (a, b) => a[at] - b[at]);
    const table = new Table(name, columns, key, tree, [], rows.length);
    return key ? table.indexed(`${name}_key`, key, true) : table;
  }

  get rows() { return this.list ??= this.tree.all(); }

  /** How many different values a column has. */
  distinct(i) {
    if (!this.counts.has(i)) this.counts.set(i, new Set(this.rows.map((row) => row[i])).size);
    return this.counts.get(i);
  }

  indexed(name, cols, unique) {
    const at = this.columns.length;
    const order = (a, b) => {
      for (const c of cols) { const d = compare(a[c], b[c]); if (d) return d; }
      return a[at] - b[at];
    };
    const index = { name, cols, unique, tree: Tree.from(this.rows.toSorted(order), order) };
    if (unique) this.check(index, this.rows);
    return new Table(this.name, this.columns, this.key, this.tree, [...this.indexes, index], this.last);
  }

  /** Throws if any of these rows shares its place in a unique index. */
  check({ cols, tree }, rows) {
    for (const row of rows) {
      if (cols.some((c) => row[c] === null)) continue;
      const side = (other) => { for (const c of cols) { const d = compare(other[c], row[c]); if (d) return d; } return 0; };
      let same = 0;
      tree.scan((r) => side(r) >= 0, (r) => side(r) === 0 && ++same < 2);
      if (same > 1) throw new SqlError(`${this.name} already has a row with ${cols.map((c) => `${this.columns[c].name} ${row[c]}`).join(' and ')}.`);
    }
  }

  /** The table with some rows taken out and others put in. This one stays as it was. */
  change(out, into, last = this.last) {
    const many = out.length + into.length > this.tree.size / 4;
    const gone = new Set(many ? out : []);
    const edit = (tree) => {
      if (many) return Tree.from([...tree.all().filter((row) => !gone.has(row)), ...into].sort(tree.order), tree.order, tree.width);
      return into.reduce((t, row) => t.add(row), out.reduce((t, row) => t.remove(row), tree));
    };
    const indexes = this.indexes.map((x) => ({ ...x, tree: edit(x.tree) }));
    const next = new Table(this.name, this.columns, this.key, edit(this.tree), indexes, last);
    for (const x of indexes) if (x.unique) this.check(x, into);
    return next;
  }
}

export class Database {
  constructor(tables = []) {
    this.tables = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
    this.saved = null; // the tables as they were at BEGIN
  }

  /** Runs some SQL and gives back a result for each statement. If one fails, the ones before it are on the error. */
  run(sql, options) {
    const done = [];
    try {
      for (const statement of parse(sql)) done.push(this.statement(statement, sql, options));
    } catch (error) {
      error.done = done;
      throw error;
    }
    return done;
  }

  statement(node, sql, options) {
    const started = performance.now();
    const run = new Run(this.tables, sql, options);
    const result = node.op === 'select' ? this.query(run, node) : this[node.op](node, run);
    return { ...result, sql: sql.slice(node.at, node.end), looked: run.looked, ms: performance.now() - started };
  }

  query(run, node) {
    const plan = planSelect(run, node);
    const rows = [];
    plan.run(run.frame, (row) => { rows.push(row); });
    return { columns: plan.columns, rows, steps: plan.steps };
  }

  table(node, name = node.table) {
    const table = this.tables.get(name.toLowerCase());
    if (table) return table;
    const near = closest(name, [...this.tables.values()].map((t) => t.name));
    throw new SqlError(`There's no table called ${name}.${near ? ` Did you mean ${near}?` : ''}`, node.where);
  }

  put(table) {
    this.tables = new Map(this.tables).set(table.name.toLowerCase(), table);
  }

  column(table, node) {
    const i = table.columns.findIndex((c) => c.name.toLowerCase() === (node.name ?? node.column).toLowerCase());
    if (i < 0) throw new SqlError(`${table.name} has no column called ${node.name ?? node.column}.`, node);
    return i;
  }

  insert(node, run) {
    const table = this.table(node);
    const { columns, key } = table;
    const to = node.columns ? node.columns.map((name) => this.column(table, { ...node.where, name })) : columns.map((_, i) => i);
    const plan = planSelect(run, node.select);
    if (plan.columns.length !== to.length) throw new SqlError(`${table.name} needs ${count(to.length, 'value')} a row here, and this gives ${plan.columns.length}.`, node.select);
    to.forEach((c, i) => fits(columns[c], plan.columns[i].type, node.select));
    let { last } = table;
    const numbered = key?.length === 1 && columns[key[0]].type === 'int' ? key[0] : null; // a whole-number key fills itself in
    let next = numbered === null ? 0 : Math.max(0, ...lastOf(table, numbered));
    const rows = [];
    plan.run(run.frame, (values) => {
      const row = columns.map((c) => c.default ?? null);
      to.forEach((c, i) => { row[c] = settle(columns[c], values[i], plan.columns[i].type, node.select); });
      if (numbered !== null) { row[numbered] ??= next + 1; next = Math.max(next, row[numbered]); }
      rows.push(whole(table, row, node.where).concat(++last));
    });
    this.put(table.change([], rows, last));
    return { changed: rows.length, say: `Put ${count(rows.length, 'row')} in ${table.name}.`, steps: plan.steps };
  }

  /** Finds the rows an UPDATE or DELETE is about, using the same planner as a query. */
  matching(run, node, table, extra = []) {
    const item = { op: 'from', table: table.name, as: table.name, at: node.where.at, end: node.where.end };
    const hidden = { ...table, columns: [...table.columns, { name: '(row)', type: 'int' }], rows: table.rows, distinct: (i) => table.distinct(i) };
    const inner = new Run(new Map(this.tables).set(table.name.toLowerCase(), hidden), run.sql, run);
    const star = { op: 'star', at: node.at, end: node.at };
    const plan = planSelect(inner, { op: 'select', ctes: [], order: [], limit: null, body: { op: 'core', items: [star, ...extra.map((e) => ({ op: 'item', e }))], from: [item], where: node.filter, group: [], having: null } });
    const rows = [];
    plan.run(inner.frame, (row) => { rows.push(row); });
    run.looked += inner.looked;
    const byNumber = new Map(table.rows.map((row) => [row.at(-1), row]));
    return { plan, rows: rows.map((row) => ({ old: byNumber.get(row[table.columns.length]), values: row.slice(table.columns.length + 1) })) };
  }

  update(node, run) {
    const table = this.table(node);
    const to = node.set.map((s) => this.column(table, s));
    const { plan, rows } = this.matching(run, node, table, node.set.map((s) => s.e));
    const types = plan.columns.slice(table.columns.length + 1).map((c) => c.type);
    to.forEach((c, i) => fits(table.columns[c], types[i], node.set[i].e));
    const made = rows.map(({ old, values }) => {
      const row = old.slice();
      to.forEach((c, i) => { row[c] = settle(table.columns[c], values[i], types[i], node.set[i].e); });
      return whole(table, row, node.where);
    });
    this.put(table.change(rows.map((r) => r.old), made));
    return { changed: rows.length, say: `Changed ${count(rows.length, 'row')} in ${table.name}.`, steps: plan.steps };
  }

  delete(node, run) {
    const table = this.table(node);
    const { plan, rows } = this.matching(run, node, table);
    this.put(table.change(rows.map((r) => r.old), []));
    return { changed: rows.length, say: `Took ${count(rows.length, 'row')} out of ${table.name}.`, steps: plan.steps };
  }

  'create table'(node, run) {
    if (this.tables.has(node.name.toLowerCase())) return already(node, 'a table');
    if (node.select) {
      const { columns, rows, steps } = this.query(run, node.select);
      this.put(Table.from(node.name, columns.map((c) => ({ name: c.name, type: c.type ?? 'text' })), null, rows));
      return { changed: rows.length, say: `Made ${node.name}, with ${count(rows.length, 'row')}.`, steps };
    }
    const columns = node.columns.map((c) => {
      const twice = node.columns.filter((x) => x.name.toLowerCase() === c.name.toLowerCase()).length > 1;
      if (twice) throw new SqlError(`${node.name} has two columns called ${c.name}.`, c);
      return { name: c.name, type: c.type, notNull: c.notNull, default: c.default ? settle(c, compile(c.default, {}).value, c.default.type, c.default) : null };
    });
    let table = Table.from(node.name, columns, null, []);
    if (node.keys.length) {
      const key = node.keys.map((k) => this.column(table, k));
      for (const c of key) columns[c].notNull = true;
      table = Table.from(node.name, columns, key, []);
    }
    node.columns.forEach((c, i) => { if (c.unique) table = table.indexed(`${node.name}_${c.name}`, [i], true); });
    this.put(table);
    return { say: `Made ${node.name}, with ${count(columns.length, 'column')}.` };
  }

  'create index'(node) {
    const table = this.table(node);
    if ([...this.tables.values()].some((t) => t.indexes.some((x) => x.name.toLowerCase() === node.name.toLowerCase()))) return already(node, 'an index');
    this.put(table.indexed(node.name, node.columns.map((c) => this.column(table, c)), node.unique));
    const { tree } = this.table(node).indexes.at(-1);
    return { say: `Made an index on ${table.name}: ${count(tree.size, 'row')} in order, in a tree ${count(tree.depth, 'page')} deep.` };
  }

  'drop table'(node) {
    if (!this.tables.has(node.name.toLowerCase()) && node.missingOk) return { say: `There was no ${node.name} to drop.` };
    const table = this.table(node, node.name);
    this.tables = new Map(this.tables);
    this.tables.delete(table.name.toLowerCase());
    return { say: `Dropped ${table.name}.` };
  }

  'drop index'(node) {
    const name = node.name.toLowerCase();
    const table = [...this.tables.values()].find((t) => t.indexes.some((x) => x.name.toLowerCase() === name));
    if (!table && node.missingOk) return { say: `There was no ${node.name} to drop.` };
    if (!table) throw new SqlError(`There's no index called ${node.name}.`, node.where);
    this.put(new Table(table.name, table.columns, table.key, table.tree, table.indexes.filter((x) => x.name.toLowerCase() !== name), table.last));
    return { say: `Dropped ${node.name}.` };
  }

  begin(node) {
    if (this.saved) throw new SqlError("There's already a transaction open. COMMIT or ROLLBACK first.", node);
    this.saved = this.tables;
    return { say: 'Started a transaction. ROLLBACK undoes everything from here.' };
  }

  commit(node) {
    if (!this.saved) throw new SqlError("There's no transaction to commit. Start one with BEGIN.", node);
    this.saved = null;
    return { say: 'Kept the changes.' };
  }

  rollback(node) {
    if (!this.saved) throw new SqlError("There's no transaction to undo. Start one with BEGIN.", node);
    this.tables = this.saved;
    this.saved = null;
    return { say: 'Put everything back as it was at BEGIN.' };
  }
}

/** The largest number in a column, as a list of one or none. */
function lastOf(table, i) {
  const out = [];
  const index = table.indexes.find((x) => x.cols[0] === i);
  index?.tree.back(null, (row) => { out.push(row[i]); return false; });
  return out;
}

/** Checks, before any row is read, that a column can take values of this type. */
function fits(column, type, node) {
  if (type && column.type !== 'text' && type === 'text') throw new SqlError(`${column.name} holds numbers, and this is text.`, node);
}
/** A value as its column keeps it. */
function settle(column, value, type, node) {
  if (value === null) return null;
  if (column.type === 'text') return textOf(value, type);
  if (column.type === 'int' && !Number.isInteger(value)) throw new SqlError(`${column.name} holds whole numbers, and ${value} isn't one.`, node);
  return value;
}
function whole(table, row, node) {
  const missing = table.columns.find((c, i) => c.notNull && row[i] === null);
  if (missing) throw new SqlError(`${missing.name} can't be NULL in ${table.name}.`, node);
  return row;
}
