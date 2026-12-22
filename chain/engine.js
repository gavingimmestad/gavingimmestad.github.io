// The rules behind chain: links between companies, taken from what each of them wrote in its yearly report.
// A company is known by its ticker, or by its name if it isn't listed in the US.

export const reportUrl = (report) => `https://www.sec.gov/Archives/edgar/data/${report}`;

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export class Chain {
  constructor(data) {
    this.data = data;
    this.links = data.links;
    this.nodes = new Map(); // id: { id, name, sector, suppliers, customers, uses, sells }
    this.goods = new Map(); // name: { id, kind, how, maker, owner, users }
    const node = (id, name, sector) => {
      if (!this.nodes.has(id)) this.nodes.set(id, { id, name, sector, suppliers: [], customers: [], uses: [], sells: [] });
      return this.nodes.get(id);
    };
    const hubs = data.hubs.map((h) => Object.assign(node(h.ticker ?? h.name, h.name, h.sector), { also: h.also }));
    for (const [ticker, [name, sector]] of Object.entries(data.companies)) node(ticker, name, sector).full = name;
    const goods = data.products.map((p) => {
      const owner = hubs.find((h) => h.name === p.owner);
      const good = { id: p.name, kind: p.kind, how: p.how, maker: p.owner, owner: owner?.id ?? null, users: [] };
      owner?.sells.push({ id: p.name });
      this.goods.set(p.name, good);
      return good;
    });
    for (const [by, kind, other, words, report] of data.links) {
      const link = { by, words, report };
      const me = this.nodes.get(by);
      if (kind === 'uses') { goods[other].users.push({ ...link, id: by }); me.uses.push({ ...link, id: goods[other].id }); continue; }
      const [seller, buyer] = kind === 'sells' ? [me, hubs[other]] : [hubs[other], me];
      // both may have written it down: once is enough
      if (!buyer.suppliers.some((l) => l.id === seller.id)) buyer.suppliers.push({ ...link, id: seller.id });
      if (!seller.customers.some((l) => l.id === buyer.id)) seller.customers.push({ ...link, id: buyer.id });
    }
    for (const n of this.nodes.values()) for (const list of [n.suppliers, n.customers, n.uses]) list.sort(byId);
    for (const g of goods) g.users.sort(byId);
  }

  company(id) { return this.nodes.get(id) ?? null; }

  /** A product, who uses it, and the other products those companies use, most shared first. */
  product(id) {
    const good = this.goods.get(id);
    if (!good) return null;
    const count = new Map();
    for (const { id: user } of good.users) for (const { id: other } of this.nodes.get(user).uses) if (other !== id) count.set(other, (count.get(other) ?? 0) + 1);
    return { ...good, also: [...count].map(([other, n]) => ({ id: other, count: n })).sort((a, b) => b.count - a.count || byId(a, b)) };
  }

  /** Who buys from it, then who buys from them, and so on: each company once, at its first step. */
  ripple(id, steps) {
    const seen = new Set([id]);
    const out = [];
    for (let edge = [id]; edge.length && out.length < steps;) {
      const next = [...new Set(edge.flatMap((at) => this.nodes.get(at).customers.map((l) => l.id)))].filter((c) => !seen.has(c)).sort();
      next.forEach((c) => seen.add(c));
      if (next.length) out.push(next);
      edge = next;
    }
    return out;
  }

  shared(a, b) {
    const both = (field) => { const mine = new Set(this.nodes.get(a)[field].map((l) => l.id)); return this.nodes.get(b)[field].map((l) => l.id).filter((id) => mine.has(id)); };
    return { suppliers: both('suppliers'), customers: both('customers'), products: both('uses') };
  }

  /** The company or product somebody typed: a ticker or whole name first, then the start of a name, then any part of one. */
  find(text) {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return null;
    const all = [...this.nodes.values()].flatMap((n) => [n.name, n.full ?? n.name, ...(n.also ?? [])].map((name) => [n.id, name.toLowerCase()])).concat([...this.goods.keys()].map((g) => [g, g.toLowerCase()]));
    const hit = all.find(([id]) => id.toLowerCase() === wanted) ?? all.find(([, name]) => name === wanted) ?? all.find(([, name]) => name.startsWith(wanted)) ?? all.find(([, name]) => name.includes(wanted));
    return hit ? hit[0] : null;
  }
}
