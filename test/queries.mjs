// Makes up tables and queries at random, for checking joinery against SQLite. Everything it writes has
// one right answer: rows are only cut short by LIMIT, or numbered, in an order with no ties.

import { random } from '../js/random.js';

const WORDS = ['', 'a', 'ab', 'abc', 'B', 'Ba', 'cab', 'c', 'zed', "it's"];
const TABLES = {
  a: [['id', 'int'], ['n', 'int'], ['x', 'real'], ['s', 'text'], ['d', 'text']],
  b: [['id', 'int'], ['a_id', 'int'], ['n', 'int'], ['s', 'text']],
  c: [['id', 'int'], ['b_id', 'int'], ['x', 'real'], ['s', 'text']],
};
const quote = (v) => (v === null ? 'NULL' : typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : String(v));

export class Maker {
  constructor(seed) { this.rand = random(seed); this.names = 0; }

  chance(p) { return this.rand() < p; }
  int(lo, hi) { return lo + Math.floor(this.rand() * (hi - lo + 1)); }
  pick(list) { return list[this.int(0, list.length - 1)]; }
  some(lo, hi, make) { return Array.from({ length: this.int(lo, hi) }, (_, i) => make(i)); }

  /** CREATE, INSERT and INDEX statements for three small tables with plenty of NULLs and repeats. */
  schema(most = 40) {
    const out = [];
    for (const [name, columns] of Object.entries(TABLES)) {
      out.push(`CREATE TABLE ${name} (${columns.map(([c, type], i) => `${c} ${{ int: 'INTEGER', real: 'REAL', text: 'TEXT' }[type]}${i ? '' : ' PRIMARY KEY'}`).join(', ')})`);
      const rows = this.some(0, most, (i) => columns.map(([c, type], k) => {
        if (!k) return i + 1;
        if (this.chance(0.15)) return null;
        if (c === 'd') return `2026-${String(this.int(1, 12)).padStart(2, '0')}-${String(this.int(1, 28)).padStart(2, '0')}`;
        return type === 'int' ? this.int(c.endsWith('_id') ? 1 : -3, c.endsWith('_id') ? most : 9) : type === 'real' ? this.int(-12, 36) / 4 : this.pick(WORDS);
      }));
      if (rows.length) out.push(`INSERT INTO ${name} VALUES ${rows.map((row) => `(${row.map(quote).join(', ')})`).join(', ')}`);
      for (const [c] of columns.slice(1)) if (this.chance(0.4)) out.push(`CREATE INDEX ${name}_${c} ON ${name} (${[c, ...(this.chance(0.4) ? ['id'] : [])].join(', ')})`);
    }
    return out;
  }

  // ---- expressions, over the columns in scope: [{ as, columns: [[name, type]] }]
  column(scope, types) {
    const all = scope.flatMap((t) => t.columns.filter(([, type]) => types.includes(type)).map(([c]) => `${t.as}.${c}`));
    return all.length ? this.pick(all) : null;
  }

  number(scope, depth = 2) {
    if (depth <= 0 || this.chance(0.35)) return this.chance(0.75) ? this.column(scope, ['int', 'real']) ?? '1' : this.pick(['0', '1', '2', '5', '-1', '2.5', 'NULL']);
    const n = () => this.number(scope, depth - 1);
    const whole = () => this.column(scope, ['int']) ?? '7';
    return this.pick([
      () => `(${n()} ${this.pick(['+', '-', '*'])} ${n()})`,
      () => `(${whole()} ${this.pick(['/', '%'])} ${this.pick([whole(), '2', '3', '0'])})`,
      () => `abs(${n()})`, () => `round(${n()}, ${this.int(0, 1)})`, () => `(- ${n()})`,
      () => `coalesce(${n()}, ${n()})`, () => `nullif(${n()}, ${n()})`, () => `max(${n()}, ${n()})`, () => `min(${n()}, ${n()}, 3)`,
      () => `length(${this.text(scope, depth - 1)})`, () => `instr(${this.text(scope, depth - 1)}, 'b')`,
      () => `CASE WHEN ${this.test(scope, depth - 1)} THEN ${n()} ELSE ${n()} END`,
      () => `CASE ${whole()} WHEN 1 THEN ${n()} WHEN 2 THEN ${n()} END`,
      () => `CAST(${n()} AS INTEGER)`, () => `iif(${this.test(scope, depth - 1)}, ${n()}, ${n()})`,
      () => `(${this.value(scope, depth - 1)})`,
    ])();
  }

  text(scope, depth = 2) {
    if (depth <= 0 || this.chance(0.45)) return this.chance(0.75) ? this.column(scope, ['text']) ?? "'a'" : quote(this.pick([...WORDS, null]));
    const t = () => this.text(scope, depth - 1);
    return this.pick([
      () => `upper(${t()})`, () => `lower(${t()})`, () => `(${t()} || ${t()})`, () => `(${t()} || ${this.column(scope, ['int', 'real']) ?? '1'})`,
      () => `substr(${t()}, ${this.int(-2, 3)}, ${this.int(0, 2)})`, () => `coalesce(${t()}, ${t()})`, () => `replace(${t()}, 'a', 'z')`, () => `trim(' ' || ${t()})`,
      () => `CASE WHEN ${this.test(scope, depth - 1)} THEN ${t()} ELSE ${t()} END`,
      () => `date(${this.column(scope.filter((s) => s.columns.some(([c]) => c === 'd')).map((s) => ({ as: s.as, columns: [['d', 'text']] })), ['text']) ?? "'2026-01-31'"}, '${this.pick(['+1 month', '-40 days', 'start of year'])}')`,
    ])();
  }

  test(scope, depth = 2) {
    const n = () => this.number(scope, depth - 1);
    const t = () => this.text(scope, depth - 1);
    const sign = () => this.pick(['=', '<>', '<', '<=', '>', '>=']);
    const simple = [
      () => `${n()} ${sign()} ${n()}`, () => `${t()} ${sign()} ${t()}`,
      () => `${this.column(scope, ['int']) ?? '1'} ${sign()} ${this.int(-2, 8)}`, () => `${this.column(scope, ['text']) ?? "'a'"} = ${quote(this.pick(WORDS))}`,
      () => `${n()} ${this.pick(['', 'NOT '])}BETWEEN ${this.int(-3, 2)} AND ${this.int(1, 8)}`,
      () => `${n()} ${this.pick(['', 'NOT '])}IN (${this.some(1, 4, () => this.pick(['1', '2', '3', '4.5', '7', ...(this.chance(0.2) ? ['NULL'] : [])])).join(', ')})`,
      () => `${t()} ${this.pick(['', 'NOT '])}IN (${this.some(1, 3, () => quote(this.pick(WORDS))).join(', ')})`,
      () => `${t()} ${this.pick(['', 'NOT '])}LIKE ${quote(this.pick(['a%', '%b', '%a%', '_', 'b_', '%', 'AB%']))}`,
      () => `${this.pick([n, t])()} IS ${this.pick(['', 'NOT '])}NULL`, () => `${n()} IS ${this.pick(['', 'NOT '])}${n()}`,
    ];
    if (depth <= 0) return this.pick(simple)();
    return this.pick([...simple, ...simple,
      () => `(${this.test(scope, depth - 1)} AND ${this.test(scope, depth - 1)})`, () => `(${this.test(scope, depth - 1)} OR ${this.test(scope, depth - 1)})`,
      () => `NOT (${this.test(scope, depth - 1)})`,
      () => { const inner = this.from(1); return `${this.pick(['', 'NOT '])}EXISTS (SELECT 1 ${inner.sql} WHERE ${this.link(inner.scope, scope)})`; },
      () => { const inner = this.from(1); return `${this.column(scope, ['int']) ?? '1'} ${this.pick(['', 'NOT '])}IN (SELECT ${this.column(inner.scope, ['int'])} ${inner.sql} WHERE ${this.test(this.chance(0.4) ? [...inner.scope, ...scope] : inner.scope, depth - 1)})`; },
    ])();
  }

  /** A condition that ties a subquery to the row outside it. */
  link(inner, outer) {
    const joined = `${this.column(inner, ['int'])} = ${this.column(outer, ['int']) ?? '1'}`;
    return this.chance(0.5) ? joined : `${joined} AND ${this.test(inner, 1)}`;
  }

  /** A query that gives one number. */
  value(scope, depth) {
    const inner = this.from(1);
    const where = this.chance(0.7) ? this.link(inner.scope, scope) : this.test(inner.scope, depth - 1);
    return `SELECT ${this.pick([`max(${this.column(inner.scope, ['int', 'real'])})`, 'count(*)', `sum(${this.column(inner.scope, ['int'])})`, `avg(${this.column(inner.scope, ['int', 'real'])})`])} ${inner.sql} WHERE ${where}`;
  }

  // ---- FROM
  table() {
    const as = `t${this.names++}`;
    if (this.chance(0.12)) return { as, sql: `(SELECT n AS n, count(*) AS many, max(s) AS s FROM ${this.pick(['a', 'b'])} GROUP BY n) AS ${as}`, columns: [['n', 'int'], ['many', 'int'], ['s', 'text']], ids: ['n'] };
    const name = this.pick(Object.keys(TABLES));
    return { as, sql: `${name} AS ${as}`, columns: TABLES[name], ids: ['id'] };
  }

  from(most = 3) {
    const scope = [this.table()];
    let { sql } = scope[0];
    for (let i = this.int(1, most); i > 1; i--) {
      const t = this.table();
      const left = this.chance(0.35);
      const key = this.chance(0.8) ? `${this.column(scope, ['int'])} = ${this.column([t], ['int'])}` : this.test([...scope, t], 1);
      const on = this.chance(0.7) ? key : `${key} AND ${this.test(this.chance(0.5) ? [t] : [...scope, t], 1)}`;
      scope.push(t);
      sql += ` ${left ? 'LEFT JOIN' : 'JOIN'} ${t.sql} ON ${on}`;
    }
    return { sql: `FROM ${sql}`, scope, ids: scope.flatMap((t) => t.ids.map((id) => `${t.as}.${id}`)) };
  }

  // ---- whole queries. `ordered` says the rows come in a set order.
  plain() {
    const { sql, scope, ids } = this.from();
    const distinct = this.chance(0.2);
    const items = this.some(1, 4, () => this.pick([() => this.number(scope), () => this.text(scope), () => this.test(scope, 1)])());
    const where = this.chance(0.75) ? ` WHERE ${this.test(scope)}${this.chance(0.25) ? ` AND ${this.test(scope, 1)}` : ''}` : '';
    const ordered = this.chance(0.5);
    const by = distinct ? items.map((_, i) => i + 1) : [...this.some(0, 2, () => this.pick([this.column(scope, ['int', 'real', 'text']), this.number(scope, 1)])).filter((e) => /[a-z]/.test(e)), ...ids];
    const order = ordered ? ` ORDER BY ${by.map((e) => `${e}${this.chance(0.4) ? ' DESC' : ''}`).join(', ')}${this.chance(0.6) ? ` LIMIT ${this.int(0, 12)}${this.chance(0.3) ? ` OFFSET ${this.int(0, 5)}` : ''}` : ''}` : '';
    return { sql: `SELECT ${distinct ? 'DISTINCT ' : ''}${items.join(', ')} ${sql}${where}${order}`, ordered };
  }

  aggregate(scope) {
    const n = () => this.number(scope, 1);
    const filter = this.chance(0.15) ? ` FILTER (WHERE ${this.test(scope, 1)})` : '';
    return this.pick([() => 'count(*)', () => `count(${this.pick(['', 'DISTINCT '])}${n()})`, () => `sum(${this.pick(['', 'DISTINCT '])}${n()})`, () => `avg(${n()})`, () => `min(${this.pick([n(), this.text(scope, 1)])})`, () => `max(${this.pick([n(), this.text(scope, 1)])})`])() + filter;
  }

  grouped() {
    const { sql, scope } = this.from();
    const keys = this.some(0, 2, () => this.pick([() => this.column(scope, ['int', 'text', 'real']), () => `substr(${this.column(scope, ['text']) ?? "'ab'"}, 1, 1)`, () => `(${this.column(scope, ['int'])} % 3)`])());
    const totals = this.some(1, 3, () => this.aggregate(scope));
    const where = this.chance(0.5) ? ` WHERE ${this.test(scope)}` : '';
    const having = this.chance(0.4) ? ` HAVING ${this.pick(['count(*)', `max(${this.column(scope, ['int'])})`, `sum(${this.column(scope, ['int'])})`])} ${this.pick(['>', '<=', '<>'])} ${this.int(0, 5)}` : '';
    const ordered = keys.length > 0 && this.chance(0.5);
    const order = ordered ? ` ORDER BY ${this.chance(0.5) ? `${totals[0]} DESC, ` : ''}${keys.map((_, i) => i + 1).join(', ')}${this.chance(0.5) ? ` LIMIT ${this.int(1, 6)}` : ''}` : '';
    return { sql: `SELECT ${[...keys, ...totals].join(', ')} ${sql}${where}${keys.length ? ` GROUP BY ${keys.join(', ')}` : ''}${keys.length || having ? having : ''}${order}`, ordered };
  }

  windowed() {
    const { sql, scope, ids } = this.from(2);
    const total = `ORDER BY ${this.chance(0.6) ? `${this.column(scope, ['int', 'real', 'text'])}${this.chance(0.4) ? ' DESC' : ''}, ` : ''}${ids.join(', ')}`;
    const part = this.chance(0.6) ? `PARTITION BY ${this.column(scope, ['int', 'text'])} ` : '';
    const n = () => this.number(scope, 1);
    const frame = () => this.pick(['', '', ` ROWS BETWEEN ${this.int(1, 3)} PRECEDING AND CURRENT ROW`, ` ROWS BETWEEN ${this.int(0, 2)} PRECEDING AND ${this.int(0, 2)} FOLLOWING`, ' ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING', ' ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING', ' ROWS 2 PRECEDING']);
    const ties = `ORDER BY ${this.column(scope, ['int', 'text'])}`;
    const items = this.some(1, 3, () => this.pick([
      () => `row_number() OVER (${part}${total})`, () => `rank() OVER (${part}${ties})`, () => `dense_rank() OVER (${part}${ties})`, () => `ntile(${this.int(1, 5)}) OVER (${part}${total})`,
      () => `lag(${n()}, ${this.int(0, 3)}, -1) OVER (${part}${total})`, () => `lead(${n()}) OVER (${part}${total})`,
      () => `${this.pick(['sum', 'avg', 'min', 'max', 'count'])}(${n()}) OVER (${part}${total}${frame()})`, () => `sum(${n()}) OVER (${part}${ties})`, () => `count(*) OVER (${part.trim()})`,
      () => `${this.pick(['first_value', 'last_value'])}(${n()}) OVER (${part}${total}${frame()})`,
    ])());
    return { sql: `SELECT ${[...ids, ...items].join(', ')} ${sql}${this.chance(0.4) ? ` WHERE ${this.test(scope, 1)}` : ''} ORDER BY ${ids.join(', ')}`, ordered: true };
  }

  /** One table, a range or a match, and an order: what indexes are for. */
  lookup() {
    const name = this.pick(Object.keys(TABLES));
    const scope = [{ as: name, columns: TABLES[name] }];
    const [c, type] = this.pick(TABLES[name].slice(1));
    const value = () => (type === 'text' ? quote(this.pick(WORDS)) : String(this.int(-2, 12)));
    const test = this.pick([() => `${c} = ${value()}`, () => `${c} ${this.pick(['<', '<=', '>', '>='])} ${value()}`, () => `${c} > ${value()} AND ${c} <= ${value()}`, () => `${c} IN (${value()}, ${value()}, NULL)`, () => `${c} IN (SELECT ${type === 'text' ? 's' : 'n'} FROM b WHERE ${this.test([{ as: 'b', columns: TABLES.b }], 0)})`])();
    const turn = this.chance(0.5) ? ' DESC' : '';
    const distinct = this.chance(0.2);
    const order = distinct ? `1${turn}` : this.pick([`id${turn}`, `${c}${turn}, id${turn}`, `${c}${turn}, id`]);
    return { sql: `SELECT ${distinct ? `DISTINCT ${c}` : `id, ${c}`} FROM ${name} WHERE ${test}${this.chance(0.3) ? ` AND ${this.test(scope, 0)}` : ''} ORDER BY ${order} LIMIT ${this.int(1, 8)}`, ordered: true };
  }

  combined() {
    const half = () => { const { sql, scope } = this.from(2); return `SELECT ${this.column(scope, ['int'])}, ${this.column(scope, ['text'])} ${sql}${this.chance(0.5) ? ` WHERE ${this.test(scope, 1)}` : ''}`; };
    const ordered = this.chance(0.4);
    return { sql: `${this.some(2, 3, half).reduce((l, r) => `${l} ${this.pick(['UNION', 'UNION ALL', 'EXCEPT', 'INTERSECT'])} ${r}`)}${ordered ? ' ORDER BY 1, 2' : ''}`, ordered };
  }

  named() {
    const { sql, scope } = this.from(2);
    const body = `SELECT ${this.column(scope, ['int'])} AS n, ${this.column(scope, ['text'])} AS s ${sql}`;
    return this.pick([
      () => ({ sql: `WITH q AS (${body}) SELECT q.n, count(*), max(r.s) FROM q JOIN q AS r ON q.n = r.n GROUP BY q.n HAVING count(*) > ${this.int(0, 3)}` }),
      () => ({ sql: `WITH q AS (${body}), r AS (SELECT n, count(*) AS many FROM q GROUP BY n) SELECT a.id, r.many FROM a LEFT JOIN r ON r.n = a.n WHERE ${this.test([{ as: 'a', columns: TABLES.a }, { as: 'r', columns: [['n', 'int'], ['many', 'int']] }], 1)}` }),
      () => ({ sql: `WITH RECURSIVE up (id, steps) AS (SELECT id, 0 FROM b WHERE ${this.test([{ as: 'b', columns: TABLES.b }], 1)} UNION SELECT b.a_id, steps + 1 FROM up JOIN b ON b.id = up.id WHERE steps < ${this.int(1, 6)}) SELECT id, min(steps), count(*) FROM up GROUP BY id` }),
      () => ({ sql: `WITH RECURSIVE n (i, x) AS (SELECT ${this.int(-2, 2)}, 1 UNION ALL SELECT i + 1, x * 2 FROM n WHERE i < ${this.int(0, 12)}) SELECT n.i, n.x, a.s FROM n LEFT JOIN a ON a.n = n.i` }),
      () => ({ sql: `SELECT ${this.number([{ as: 'a', columns: TABLES.a }])}, (WITH m AS (SELECT n FROM b WHERE b.a_id = a.id) SELECT count(*) FROM m JOIN m AS o ON m.n ${this.pick(['>=', '='])} o.n) FROM a` }),
      () => ({ sql: `SELECT a.id, (SELECT ${this.pick(['count(*)', 'max(q.n)', 'sum(c.x)'])} FROM (SELECT n FROM b WHERE b.${this.pick(['a_id', 'n'])} ${this.pick(['=', '<'])} a.id) AS q ${this.pick(['JOIN', 'LEFT JOIN'])} c ON c.b_id = q.n) FROM a` }),
      () => ({ sql: `SELECT ${this.pick(['*', 'n', 'n, s', 'a.n, b.n'])} FROM a ${this.pick(['JOIN', 'LEFT JOIN'])} b USING (${this.pick(['n', 'n, s'])})`.replace('n, s FROM a JOIN b USING (n)', 'n, a.s FROM a JOIN b USING (n)').replace('n, s FROM a LEFT JOIN b USING (n)', 'n, b.s FROM a LEFT JOIN b USING (n)') }),
      () => ({ sql: `SELECT sum((SELECT max(n) FROM b WHERE b.a_id = a.id)), sum((SELECT min(n) FROM b WHERE b.a_id = a.id)) FROM a${this.chance(0.5) ? ' GROUP BY s' : ''}` }),
    ])();
  }

  /** A statement that changes something, though some should fail and change nothing. */
  change(fresh) {
    const name = this.pick(Object.keys(TABLES));
    const scope = [{ as: name, columns: TABLES[name] }];
    const value = (type) => (type === 'int' ? `CAST(${this.number(scope, 1)} AS INTEGER)` : type === 'real' ? this.number(scope, 1) : this.text(scope, 1));
    const where = this.chance(0.85) ? ` WHERE ${this.test(scope)}` : '';
    const loose = (type) => (type === 'text' ? quote(this.pick([...WORDS, null])) : String(this.int(-3, 9)));
    const others = TABLES[name].slice(1);
    return this.pick([
      () => `INSERT INTO ${name} (${others.map(([c]) => c).join(', ')}) VALUES ${this.some(1, 3, () => `(${others.map(([, type]) => loose(type)).join(', ')})`).join(', ')}`,
      () => `INSERT INTO ${name} SELECT id + ${this.pick([0, fresh])}, ${others.map(([, type]) => value(type)).join(', ')} FROM ${name}${where}`,
      () => `UPDATE ${name} SET ${others.filter(() => this.chance(0.5)).concat([others[0]]).filter((c, i, all) => all.indexOf(c) === i).map(([c, type]) => `${c} = ${value(type)}`).join(', ')}${where}`,
      () => `UPDATE ${name} SET id = ${this.pick([fresh, 1, 2])} WHERE id = ${this.int(1, 12)}`,
      () => `DELETE FROM ${name}${where}${this.chance(0.5) ? `${where ? ' AND' : ' WHERE'} id > 4` : ''}`,
      () => this.pick(['BEGIN', 'COMMIT', 'ROLLBACK']),
    ])();
  }

  query() { return this.pick([() => this.plain(), () => this.plain(), () => this.grouped(), () => this.windowed(), () => this.combined(), () => this.named(), () => this.lookup()])(); }
}

/** One row as text, with numbers to 12 digits, so two answers can be compared. */
const line = (row) => row.map((v) => (typeof v === 'number' ? String(Number(v.toPrecision(12)) + 0) : v === null ? 'NULL' : `'${v}'`)).join(' | ');
export const answer = (rows, ordered) => { const lines = rows.map(line); return (ordered ? lines : lines.sort()).join('\n'); };
