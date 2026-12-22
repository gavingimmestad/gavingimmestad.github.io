// Where a link really goes, worked out from its text. Nothing is opened. The same rules as opsec's links.py,
// except that the browser's own URL reader takes the link apart.
import { BAIT, BRANDS, EVERYDAY, FOR_SALE, LOOKALIKES, RUNS, SHORTENERS, TRACKERS } from './rules.js';

const LOOSE = new RegExp(`^${BAIT}+$`);
const TRACKER = new RegExp(`^(?:${TRACKERS[0]})$`, TRACKERS[1]);
const TWO_PART = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu']);

const decoded = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

/** The part of a host someone had to register. */
export function domain(host) {
  const labels = host.split('.');
  const second = labels.length > 2 && labels.at(-1).length === 2 && TWO_PART.has(labels.at(-2));
  return labels.slice(second ? -3 : -2).join('.');
}

/** Punycode, the plain letters a browser sends for foreign ones, back into what people see (RFC 3492). */
function unpuny(label) {
  if (!label.startsWith('xn--')) return label;
  const cut = label.lastIndexOf('-');
  const out = cut > 3 ? [...label.slice(4, cut)] : [];
  const rest = label.slice(cut > 3 ? cut + 1 : 4);
  let [n, i, bias, at] = [128, 0, 72, 0];
  while (at < rest.length) {
    const before = i;
    for (let weight = 1, k = 36; ; k += 36) {
      const digit = '0123456789'.includes(rest[at]) ? Number(rest[at]) + 26 : (rest.charCodeAt(at) ?? NaN) - 97;
      at += 1;
      if (!(digit >= 0 && digit < 36)) return label;
      i += digit * weight;
      const t = Math.min(26, Math.max(1, k - bias));
      if (digit < t) break;
      weight *= 36 - t;
    }
    const size = out.length + 1;
    let delta = Math.floor((i - before) / (before ? 2 : 700));
    delta += Math.floor(delta / size);
    let k = 0;
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35);
    bias = k + Math.floor((36 * delta) / (delta + 38));
    n += Math.floor(i / size);
    i %= size;
    if (n > 0x10ffff) return label;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join('');
}

function owns(brand, registered) {
  const [name, ...rest] = registered.split('.');
  const ending = rest.join('.');
  return BRANDS[brand].includes(registered) || ending === brand
    || (name === brand && (ending === 'com' || (!FOR_SALE.includes(rest.at(-1)) && /^(?:com?\.)?[a-z]{2}$/.test(ending))));
}

function uses(brand, name) {
  if (!EVERYDAY.includes(brand) && (name.split(/[.-]/).includes(brand) || (brand.length > 5 && name.replaceAll('-', '').includes(brand)))) return true;
  const labels = name.split('.');
  return labels.some((label, at) => (label === brand
    ? domain(name).split('.')[0] === brand || labels[at + 1] === 'com' || labels.some((other, i) => i !== at && LOOSE.test(other))
    : new RegExp(`^${BAIT}*${brand}${BAIT}*$`).test(label)));
}

/** A well-known name the host uses or imitates without being that company's. */
function impersonates(host) {
  const account = host.replace(/\.github\.io$/, '');
  if (account !== host && account in BRANDS) return undefined;
  const alike = [...host].map((c) => LOOKALIKES[c] ?? c).join('').replaceAll('rn', 'm').replaceAll('vv', 'w');
  const readings = [host, alike.replaceAll('1', 'l'), alike.replaceAll('1', 'i')];
  return Object.keys(BRANDS).find((brand) => !owns(brand, domain(host)) && readings.some((reading) => uses(brand, reading)));
}

function tidy(link) {
  const plain = link.trim().replace(/[\t\r\n]/g, '');
  return /^[a-z][a-z0-9+-]*:(?!\d)/i.test(plain) ? plain : `https://${plain.replace(/^\/+/, '')}`;
}

/** The link inside one that a mail filter or Google wrapped. */
function unwrapped(host, url) {
  const given = (name) => url.searchParams.get(name) ?? undefined;
  if (host.endsWith('.safelinks.protection.outlook.com')) return given('url');
  if (host === 'urldefense.com') return /^\/v3\/__(.+?)__;/.exec(url.pathname + url.search)?.[1];
  if (host === 'urldefense.proofpoint.com') return decoded((given('u') ?? '').replaceAll('-', '%').replaceAll('_', '/')) || undefined;
  if (/^(?:www\.)?google\.[a-z.]{2,6}$/.test(host)) {
    if (url.pathname.startsWith('/amp/s/')) return `https://${url.pathname.slice(7)}`;
    if (url.pathname === '/url') return given('q') || given('url');
  }
  return undefined;
}

function destination(link) {
  try {
    const url = new URL(tidy(link));
    const inner = unwrapped(url.hostname, url);
    return inner ? destination(inner) : domain(url.hostname.replace(/\.$/, ''));
  } catch { return ''; }
}

/** Everything worth knowing about a link, the real destination first: { state, name, said }. */
export function look(link, depth = 3) {
  const checks = [];
  const add = (state, name, said) => checks.push({ state, name, said });
  const text = tidy(link);
  const [, scheme] = /^([a-z][a-z0-9+-]*):/i.exec(text) ?? [];
  if (scheme && !/^https?$/i.test(scheme)) {
    const risky = /^(?:javascript|data|vbscript|file|ms-msdt|search-ms)$/i.test(scheme);
    return [{ state: risky ? 'bad' : 'look', name: 'Not a web link', said: `it hands something to ${scheme.toLowerCase()}: on this computer` }];
  }
  if (/^https?:[/\\]*$/i.test(text)) return [{ state: 'bad', name: 'Address', said: 'it has no site in it' }];
  let url;
  try { url = new URL(text); } catch { return [{ state: 'bad', name: 'Address', said: "it isn't a valid web address" }]; }

  const shown = url.hostname.replace(/\.$/, ''); // as the browser asks for it, so a fake can't look like the real one
  const host = shown.split('.').map(unpuny).join('.');
  const number = /^\[|^[\d.]+$/.test(shown);
  const site = domain(shown);
  add('info', 'Goes to', number || shown === site ? shown : `${site} (as ${shown})`);
  if (number) add('bad', 'Address', 'a bare number instead of a name');
  if (url.username || url.password) add('bad', 'Address', `what comes before the @ is decoration: ${decoded(`${url.username}${url.password && `:${url.password}`}`).slice(0, 80)}`);
  const brand = number ? undefined : impersonates(host);
  if (brand) add('bad', 'Name', `it uses the name ${brand}, but ${site} isn't ${brand}'s`);
  else if (host !== shown) add('look', 'Letters', "some aren't plain English letters, which can pass for ones that are");
  if (SHORTENERS.includes(domain(host))) add('look', 'Shortened', 'it hides the real destination until it is opened');
  if (url.protocol === 'http:') add('look', 'Not encrypted', 'anyone in between can read or change it');
  if (url.port && url.port !== '80' && url.port !== '443') add('look', 'Port', `it uses port ${url.port}, which ordinary sites don't`);
  const ending = /\.(\w{2,10})$/.exec(decoded(url.pathname))?.[1].toLowerCase();
  if (RUNS.includes(ending)) add('look', 'Download', `it is a .${ending}, which can run code`);

  const inner = unwrapped(shown, url);
  const onward = inner ? [inner] : [...url.searchParams.values()].filter((value) => /^https?:[/\\]/i.test(value) && destination(value) !== site);
  for (const value of depth ? onward : []) {
    add('info', 'Passes you on to', value.slice(0, 200));
    checks.push(...look(value, depth - 1));
  }
  const query = url.search.slice(1).split('&');
  const kept = query.filter((part) => !TRACKER.test(part.split('=')[0]));
  if (kept.length < query.length) {
    url.search = kept.join('&');
    add('info', 'Without tracking', url.href);
  }
  return checks;
}
