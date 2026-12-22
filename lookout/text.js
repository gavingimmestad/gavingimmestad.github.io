// Passwords, keys and personal details in a text, by the same patterns as opsec's leaks.py.
import { ANYONE, EMAIL, HOME, LIKELY, LOGIN, NOBODY, PLACEHOLDER, SECRETS } from './rules.js';

const every = ([source, flags]) => new RegExp(source, `g${flags}`);
const once = ([source, flags]) => new RegExp(source, flags);
const secrets = SECRETS.map(([name, ...rule]) => [name, every(rule)]);
const likely = LIKELY.map(([name, ...rule]) => [name, every(rule)]);
const [email, home, login] = [EMAIL, HOME, LOGIN].map(every);
const [nobody, placeholder] = [NOBODY, PLACEHOLDER].map(once);

const masked = (secret) => `${secret.slice(0, secret.length >= 20 ? 4 : 1)}... (${secret.length} characters)`;

/** Everything found: its kind, line, what to call it without showing it, and the stretch of text to blank out. */
export function scan(text) {
  const found = [];
  const told = new Set();
  const add = (kind, at, what, start, length, label) => found.push({ kind, line: text.slice(0, at).split('\n').length, what, start, end: start + length, label });
  for (const [name, pattern] of secrets) {
    for (const match of text.matchAll(pattern)) {
      if (/example|x{6}/i.test(match[0])) continue;
      told.add(match[0]);
      const end = name === 'private key' ? /^[^]*?-----END [^-]+-----/.exec(text.slice(match.index))?.[0].length : 0;
      add('secret', match.index, name === 'private key' ? name : `${name} ${masked(match[0])}`, match.index, Math.max(end ?? 0, match[0].length), name);
    }
  }
  for (const [name, pattern] of likely) {
    for (const match of text.matchAll(pattern)) {
      if (told.has(match[1]) || placeholder.test(match[1])) continue;
      add('secret', match.index, `${name} ${masked(match[1])}`, match.index + match[0].lastIndexOf(match[1]), match[1].length, name === 'AWS secret key' ? name : 'password');
    }
  }
  // in https://jo:password@site, what comes before the @ is no address, and must not be shown
  for (const match of text.replace(login, (address) => ' '.repeat(address.length)).matchAll(email)) {
    if (!nobody.test(match[0])) add('personal', match.index, `email ${match[0]}`, match.index, match[0].length, 'email');
  }
  for (const match of text.matchAll(home)) {
    const name = match[1] ?? match[2];
    if (!ANYONE.includes(name.toLowerCase())) add('personal', match.index, `account name in a path: ${name}`, match.index + match[0].length - name.length, name.length, 'name');
  }
  return found;
}

/** The text with all of that blanked out, to paste somewhere else. */
export function hide(text) {
  let out = '';
  let at = 0;
  for (const { start, end, label } of scan(text).sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (end <= at) continue;
    out += start >= at ? `${text.slice(at, start)}<${label}>` : ''; // one that overlaps the last is part of it
    at = end;
  }
  return out + text.slice(at);
}
