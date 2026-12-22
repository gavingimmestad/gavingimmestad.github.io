// A B+ tree that's never changed in place. Adding or removing an entry copies the pages from the root
// down to the one that changed and shares all the others, so the old tree is still whole.

/** NULL comes first, as in SQLite. A column only holds one type, so the rest is a plain comparison. */
export const compare = (a, b) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1);

// A page is { keys } at the bottom, or { keys, kids } above it, where keys[i] is the first entry under kids[i].
const first = (page) => page.keys[0];

/** The first place in a sorted list where `test` holds. It has to be false, false… true, true. */
function search(keys, test) {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(keys[mid])) hi = mid; else lo = mid + 1;
  }
  return lo;
}

export class Tree {
  /** `order(a, b)` sorts entries, and no two may be equal. `width` is how many fit on a page. */
  constructor(order, width = 64, root = { keys: [] }, size = 0) {
    this.order = order;
    this.width = width;
    this.root = root;
    this.size = size;
  }

  /** Builds the whole tree at once from entries already in order. */
  static from(sorted, order, width = 64) {
    const cut = (keys, kids) => {
      const count = Math.ceil(keys.length / width);
      return Array.from({ length: count }, (_, i) => {
        const [a, b] = [Math.round((i * keys.length) / count), Math.round(((i + 1) * keys.length) / count)];
        return kids ? { keys: keys.slice(a, b), kids: kids.slice(a, b) } : { keys: keys.slice(a, b) };
      });
    };
    if (!sorted.length) return new Tree(order, width);
    let pages = cut(sorted);
    while (pages.length > 1) pages = cut(pages.map(first), pages);
    return new Tree(order, width, pages[0], sorted.length);
  }

  add(entry) {
    const { width, order } = this;
    const split = (keys, kids) => {
      if (keys.length <= width) return [kids ? { keys, kids } : { keys }];
      const half = keys.length >> 1;
      return kids ? [{ keys: keys.slice(0, half), kids: kids.slice(0, half) }, { keys: keys.slice(half), kids: kids.slice(half) }]
        : [{ keys: keys.slice(0, half) }, { keys: keys.slice(half) }];
    };
    const into = ({ keys, kids }) => {
      const after = search(keys, (k) => order(k, entry) > 0);
      if (!kids) return split(keys.toSpliced(after, 0, entry));
      const at = Math.max(0, after - 1);
      const made = into(kids[at]);
      return split(keys.toSpliced(at, 1, ...made.map(first)), kids.toSpliced(at, 1, ...made));
    };
    const made = into(this.root);
    return new Tree(order, width, made.length > 1 ? { keys: made.map(first), kids: made } : made[0], this.size + 1);
  }

  /** Takes an entry out. A page only goes when it's empty, which is also what PostgreSQL does. */
  remove(entry) {
    const { order } = this;
    let found = false;
    const from = ({ keys, kids }) => {
      const at = search(keys, (k) => order(k, entry) > 0) - 1;
      if (at < 0) return null;
      if (!kids) {
        found = order(keys[at], entry) === 0;
        return found ? { keys: keys.toSpliced(at, 1) } : null;
      }
      const made = from(kids[at]);
      if (!found) return null;
      return made.keys.length ? { keys: keys.with(at, first(made)), kids: kids.with(at, made) } : { keys: keys.toSpliced(at, 1), kids: kids.toSpliced(at, 1) };
    };
    let root = from(this.root);
    if (!found) return this;
    while (root.kids?.length === 1) [root] = root.kids;
    return new Tree(order, this.width, root.keys.length ? root : { keys: [] }, this.size - 1);
  }

  /** Visits entries in order, from the first one where `start` holds, until `visit` returns false. */
  scan(start, visit, page = this.root) {
    const { keys, kids } = page;
    let at = start ? search(keys, start) : 0;
    if (!kids) {
      for (; at < keys.length; at++) if (visit(keys[at]) === false) return false;
      return true;
    }
    if (start && at > 0) at--; // it may begin partway through the page before
    for (; at < kids.length; at++, start = null) if (this.scan(start, visit, kids[at]) === false) return false;
    return true;
  }

  /** The same from the other end: back from the last entry where `start` doesn't hold yet. */
  back(start, visit, page = this.root) {
    const { keys, kids } = page;
    let at = (start ? search(keys, start) : keys.length) - 1;
    for (; at >= 0; at--, start = null) {
      if ((kids ? this.back(start, visit, kids[at]) : visit(keys[at])) === false) return false;
    }
    return true;
  }

  get depth() {
    let depth = 1;
    for (let page = this.root; page.kids; [page] = page.kids) depth++;
    return depth;
  }

  all() {
    const out = [];
    this.scan(null, (entry) => { out.push(entry); });
    return out;
  }
}
