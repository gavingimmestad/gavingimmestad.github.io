// SQL text to a tree: a scanner, a Pratt parser for expressions, and a function for each kind of
// statement. Every node keeps its place in the text, so errors and plans can point at it.

export class SqlError extends Error {
  constructor(message, where = {}) {
    super(message);
    this.at = where.at ?? 0;
    this.end = where.end ?? this.at;
  }
}

/** The name that takes the fewest changes to reach, if it's close. Swapping two letters counts as one. */
export function closest(name, names) {
  const away = (a, b) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    let above = row;
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], above[j - 2] + 1);
      }
      [above, row] = [row, next];
    }
    return row[b.length];
  };
  const [best] = names.map((n) => [n, away(name.toLowerCase(), n.toLowerCase())]).sort((a, b) => a[1] - b[1]);
  return best && best[1] <= Math.max(1, name.length / 3) ? best[0] : null;
}

const SHAPES = /(\s+|--[^\n]*|\/\*[^]*?(?:\*\/|$))|((?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)|('(?:[^']|'')*'?)|("(?:[^"]|"")*"?)|([a-z_]\w*)|(<=|>=|<>|!=|==|\|\||[-+*/%=<>(),.;])|([^])/giy;
const KINDS = ['space', 'number', 'string', 'quoted', 'word', 'op', 'bad'];

/** Every piece of the text, spaces and comments included. */
export const scan = (sql) => [...sql.matchAll(SHAPES)].map((m) => {
  const kind = KINDS[m.slice(1).findIndex((part) => part !== undefined)];
  return { kind, text: m[0], lower: kind === 'word' || kind === 'op' ? m[0].toLowerCase() : '', at: m.index, end: m.index + m[0].length };
});

export const KEYWORDS = new Set(`select from where group by having order limit offset as on join inner left outer cross and or not in is null
  between like exists case when then else end cast distinct all union intersect except with recursive values insert into update set delete
  create table index unique primary key drop if default over partition rows range unbounded preceding following current row filter asc desc
  true false using begin commit rollback`.split(/\s+/));

// a word that can come straight after a table or an expression, so it can't be a name for it
const RESERVED = new Set(`from where group having order limit offset on join inner left right full outer cross natural and or not in is null between
  like case when then else end union intersect except as using set values select with into over filter by asc desc exists`.split(/\s+/));

const POWER = {
  or: 1, and: 2, '=': 4, '==': 4, '<>': 4, '!=': 4, is: 4, in: 4, like: 4, between: 4, not: 4,
  '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 7, '-': 7, '*': 8, '/': 8, '%': 8, '||': 9,
};
const TYPES = { int: 'int', integer: 'int', bigint: 'int', smallint: 'int', boolean: 'int', real: 'real', float: 'real', double: 'real', numeric: 'real', decimal: 'real', text: 'text', varchar: 'text', char: 'text', date: 'text' };
const BEGINS = new Set(['select', 'with', 'values']);

export function parse(sql) {
  const tokens = scan(sql).filter((t) => t.kind !== 'space');
  const last = { kind: 'end', text: '', lower: '', at: sql.trimEnd().length, end: sql.trimEnd().length };
  let i = 0;
  const peek = (n = 0) => tokens[i + n] ?? last;
  const fail = (message, where = peek()) => { throw new SqlError(message, where); };
  for (const t of tokens) {
    if (t.kind === 'bad') fail(`“${t.text}” doesn't belong in SQL.`, t);
    if (t.kind === 'string' && !/^'(?:[^']|'')*'$/.test(t.text)) fail("This text never ends. It needs a closing '.", t);
  }

  const is = (...words) => words.every((w, n) => peek(n).lower === w);
  const take = (...words) => (is(...words) ? tokens[(i += words.length) - 1] : null);
  const need = (word, where) => take(word) ?? fail(`Expected ${word.toUpperCase()}${where ? ` ${where}` : ''}, but found ${peek().text ? `“${peek().text}”` : 'the end'}.`);
  const node = (op, at, parts) => ({ op, at, end: tokens[i - 1].end, ...parts });
  const list = (item) => { const all = [item()]; while (take(',')) all.push(item()); return all; };
  const inside = (item) => { need('('); const x = item(); need(')'); return x; };
  const textOf = (n) => n.text ?? sql.slice(n.at, n.end);

  function name(what) {
    const t = peek();
    if (t.kind === 'quoted') { i++; return t.text.slice(1, -1).replaceAll('""', '"'); }
    if (t.kind !== 'word' || RESERVED.has(t.lower)) fail(`Expected ${what}, but found ${t.text ? `“${t.text}”` : 'the end'}.`);
    i++;
    return t.text;
  }
  const alias = () => (take('as') || peek().kind === 'quoted' || (peek().kind === 'word' && !RESERVED.has(peek().lower)) ? name('a name') : null);

  // ---- expressions
  function expr(power = 0) {
    let left = prefix();
    for (;;) {
      const t = peek();
      let op = t.lower;
      const not = op === 'not' && ['in', 'like', 'between'].includes(peek(1).lower);
      if (!op || !(POWER[op] > power) || (op === 'not' && !not)) return left;
      i += not ? 2 : 1;
      if (not) op = tokens[i - 1].lower;
      const { at } = left;
      let made;
      if (op === 'is') {
        const negated = Boolean(take('not'));
        made = take('null') ? node('isnull', at, { e: left, not: negated }) : node('is', at, { l: left, r: expr(4), not: negated });
      } else if (op === 'between') {
        const low = expr(4);
        need('and', 'between the two ends of BETWEEN');
        const high = expr(4);
        const half = (sign, r) => node(sign, at, { l: left, r, text: `${textOf(left)} ${sign} ${textOf(r)}` });
        made = node('and', at, { l: half('>=', low), r: half('<=', high) });
      } else if (op === 'in') {
        made = inside(() => (BEGINS.has(peek().lower) ? node('in', at, { e: left, select: select() }) : node('in', at, { e: left, list: is(')') ? [] : list(expr) })));
        made.end = tokens[i - 1].end;
      } else {
        const r = expr(POWER[op]);
        made = node(op === '==' ? '=' : op === '!=' ? '<>' : op, at, { l: left, r });
      }
      left = not ? node('not', at, { e: made }) : made;
    }
  }

  function prefix() {
    const t = peek();
    const { at } = t;
    i++;
    if (t.kind === 'number') return node('lit', at, { value: Number(t.text), type: /^\d+$/.test(t.text) ? 'int' : 'real' });
    if (t.kind === 'string') return node('lit', at, { value: t.text.slice(1, -1).replaceAll("''", "'"), type: 'text' });
    switch (t.lower) {
      case '(': {
        const e = BEGINS.has(peek().lower) ? { op: 'scalar', select: select() } : expr();
        need(')');
        return { ...e, at, end: tokens[i - 1].end, text: undefined };
      }
      case '-': {
        const e = expr(9);
        return e.op === 'lit' && typeof e.value === 'number' ? node('lit', at, { value: 0 - e.value, type: e.type }) : node('neg', at, { e });
      }
      case '+': return expr(9);
      case 'not': return take('exists') ? node('not', at, { e: exists(at) }) : node('not', at, { e: expr(3) });
      case 'exists': return exists(at);
      case 'null': return node('lit', at, { value: null, type: null });
      case 'true': case 'false': return node('lit', at, { value: t.lower === 'true' ? 1 : 0, type: 'int' });
      case 'case': {
        const base = is('when') ? null : expr();
        const whens = [];
        while (take('when')) { const when = expr(); need('then', 'after WHEN'); whens.push([when, expr()]); }
        if (!whens.length) fail('CASE needs at least one WHEN.');
        const other = take('else') ? expr() : null;
        need('end', 'to finish CASE');
        return node('case', at, { base, whens, other });
      }
      case 'cast': {
        const e = inside(() => { const x = expr(); need('as'); return { x, type: type() }; });
        return node('cast', at, { e: e.x, type: e.type });
      }
    }
    i--;
    if (t.kind === 'word' && is(t.lower, '(') && !RESERVED.has(t.lower)) return call();
    const first = name('a value');
    return take('.') ? node('col', at, { table: first, name: name('a column') }) : node('col', at, { name: first, quoted: t.kind === 'quoted' });
  }
  const exists = (at) => { const e = inside(select); return node('exists', at, { select: e }); };

  function call() {
    const t = peek();
    i += 2;
    const distinct = Boolean(take('distinct'));
    const star = Boolean(take('*'));
    const args = star || is(')') ? [] : list(expr);
    need(')', `to finish ${t.text}(`);
    const filter = take('filter') ? inside(() => { need('where'); return expr(); }) : null;
    const over = take('over') ? inside(() => ({
      partition: take('partition', 'by') ? list(expr) : [], order: take('order', 'by') ? list(sortKey) : [], frame: take('rows') ? frame() : is('range') ? fail('Only ROWS frames are supported.') : null,
    })) : null;
    return node('call', t.at, { name: t.lower, distinct, star, args, filter, over });
  }
  function frame() {
    const edge = () => {
      if (take('current', 'row')) return 0;
      const n = take('unbounded') ? Infinity : Number((peek().kind === 'number' && /^\d+$/.test(peek().text) ? tokens[i++] : fail('Expected a number of rows.')).text);
      return take('preceding') ? -n : take('following') ? n : fail('Expected PRECEDING or FOLLOWING.');
    };
    if (!take('between')) return [edge(), 0];
    const from = edge();
    need('and', 'between the ends of the frame');
    return [from, edge()];
  }
  function sortKey() {
    const e = expr();
    return { e, desc: Boolean(take('desc') || (take('asc') && false)) };
  }
  function type() {
    const t = peek();
    const known = t.kind === 'word' && TYPES[t.lower];
    if (!known) fail(`“${t.text}” isn't a type here. Use INTEGER, REAL or TEXT.`);
    i++;
    if (t.lower === 'double') take('precision');
    if (take('(')) { list(expr); need(')'); }
    return known;
  }

  // ---- SELECT
  function select() {
    const { at } = peek();
    const ctes = [];
    const recursive = take('with') && Boolean(take('recursive'));
    if (tokens[i - 1]?.lower === 'with' || recursive) {
      ctes.push(...list(() => {
        const where = peek();
        const called = name('a name');
        const columns = is('(') ? inside(() => list(() => name('a column'))) : null;
        need('as', `after ${called}`);
        return { name: called, columns, select: inside(select), at: where.at, end: where.end, recursive };
      }));
    }
    let body = core();
    while (is('union') || is('except') || is('intersect')) { // left to right, as in SQLite
      const op = peek(); i++;
      body = { op: op.lower, all: op.lower === 'union' && Boolean(take('all')), l: body, r: core(), at: op.at, end: op.end };
    }
    const order = take('order', 'by') ? list(sortKey) : [];
    const limit = take('limit') ? expr() : null;
    const offset = limit && take('offset') ? expr() : null;
    return node('select', at, { ctes, body, order, limit, offset });
  }
  function core() {
    const { at } = peek();
    if (take('values')) return node('values', at, { rows: list(() => inside(() => list(expr))) });
    need('select');
    const distinct = Boolean(take('distinct') || (take('all') && false));
    const items = list(() => {
      const start = peek().at;
      if (take('*')) return node('star', start, {});
      if (peek(1).lower === '.' && peek(2).lower === '*') { const table = name('a table'); i += 2; return node('star', start, { table }); }
      const e = expr();
      return { op: 'item', e, as: alias(), at: start, end: e.end };
    });
    const from = take('from') ? sources() : [];
    return node('core', at, {
      distinct, items, from,
      where: take('where') ? expr() : null,
      group: take('group', 'by') ? list(expr) : [],
      having: take('having') ? expr() : null,
    });
  }
  function sources() {
    const all = [source()];
    for (;;) {
      const t = peek();
      const before = i;
      if (is('right') || is('full') || is('natural')) fail(`${t.text.toUpperCase()} JOIN isn't supported. LEFT JOIN with the tables the other way round does the same as RIGHT.`, t);
      const left = take('left') && (take('outer') || true);
      const comma = !left && take(',');
      if (!left && !comma && !take('inner')) take('cross');
      if (!comma && !take('join')) return i > before ? fail('Expected JOIN.') : all;
      const s = source();
      s.left = Boolean(left);
      s.on = take('on') ? expr() : null;
      if (take('using')) s.using = inside(() => list(() => node('col', peek().at, { name: name('a column') })));
      if (left && !s.on && !s.using) fail('LEFT JOIN needs ON, to say which rows go together.', t);
      all.push(s);
    }
  }
  function source() {
    const { at } = peek();
    if (is('(')) {
      const inner = inside(select);
      return node('from', at, { select: inner, as: alias() ?? `(query ${at})` });
    }
    const table = name('a table');
    const t = node('from', at, { table });
    return { ...t, as: alias() ?? table };
  }

  // ---- everything else
  const ifExists = () => Boolean(take('if', 'exists'));
  const ifNew = () => Boolean(take('if', 'not', 'exists'));
  const statements = {
    select, with: select, values: select,
    insert() {
      const { at } = tokens[i++];
      need('into');
      const where = peek();
      const table = name('a table');
      const columns = is('(') ? inside(() => list(() => name('a column'))) : null;
      return node('insert', at, { table, where, columns, select: select() });
    },
    update() {
      const { at } = tokens[i++];
      const where = peek();
      const table = name('a table');
      need('set');
      const set = list(() => { const t = peek(); const column = name('a column'); need('='); return { column, e: expr(), at: t.at, end: t.end }; });
      return node('update', at, { table, where, set, filter: take('where') ? expr() : null });
    },
    delete() {
      const { at } = tokens[i++];
      need('from');
      const where = peek();
      return node('delete', at, { table: name('a table'), where, filter: take('where') ? expr() : null });
    },
    create() {
      const { at } = tokens[i++];
      const unique = Boolean(take('unique'));
      if (unique || is('index')) {
        need('index');
        const thereOk = ifNew();
        const called = name('a name for the index');
        need('on');
        const where = peek();
        return node('create index', at, { name: called, thereOk, unique, table: name('a table'), where, columns: inside(() => list(() => node('col', peek().at, { name: name('a column') }))) });
      }
      need('table');
      const thereOk = ifNew();
      const called = name('a name for the table');
      if (take('as')) return node('create table', at, { name: called, thereOk, select: select() });
      const keys = [];
      const columns = inside(() => list(() => {
        if (take('primary', 'key')) { keys.push(...inside(() => list(() => node('col', peek().at, { name: name('a column') })))); return null; }
        const t = peek();
        const column = { name: name('a column'), type: type(), notNull: false, at: t.at, end: t.end };
        for (;;) {
          if (take('primary', 'key')) keys.push({ name: column.name, at: t.at, end: t.end });
          else if (take('not', 'null')) column.notNull = true;
          else if (take('unique')) column.unique = true;
          else if (take('default')) column.default = prefix();
          else return column;
        }
      })).filter(Boolean);
      return node('create table', at, { name: called, thereOk, columns, keys });
    },
    drop() {
      const { at } = tokens[i++];
      const kind = take('index') ? 'index' : (need('table'), 'table');
      const missingOk = ifExists();
      const where = peek();
      return node(`drop ${kind}`, at, { name: name(`the ${kind} to drop`), where, missingOk });
    },
    begin() { const { at } = tokens[i++]; return node('begin', at, {}); },
    commit() { const { at } = tokens[i++]; return node('commit', at, {}); },
    rollback() { const { at } = tokens[i++]; return node('rollback', at, {}); },
  };

  const all = [];
  for (;;) {
    while (take(';'));
    if (peek() === last) return all;
    const make = statements[peek().lower] ?? fail(`A statement can't start with “${peek().text}”. Try SELECT.`);
    all.push(make());
    if (peek() !== last && !is(';')) {
      const near = peek().kind === 'word' && !KEYWORDS.has(peek().lower) ? closest(peek().lower, [...KEYWORDS]) : null;
      fail(`Didn't expect “${peek().text}” here.${near ? ` Did you mean ${near.toUpperCase()}?` : ''}`);
    }
  }
}
