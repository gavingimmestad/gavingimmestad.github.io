// Colours SQL as it's typed.
import { KEYWORDS, scan } from './parse.js';

function kind(tokens, i) {
  const t = tokens[i];
  if (t.kind === 'space') return /^(--|\/\*)/.test(t.text) ? 'remark' : '';
  if (t.kind === 'word') return KEYWORDS.has(t.lower) ? 'key' : tokens[i + 1]?.text === '(' ? 'call' : '';
  return t.kind === 'string' || t.kind === 'number' ? t.kind : '';
}

/** Fills an element with coloured SQL, underlining where an error points. */
export function paintSql(root, sql, error) {
  const tokens = scan(sql);
  root.replaceChildren(...tokens.map((t, i) => {
    const wrong = error?.end > error?.at && t.at < error.end && t.end > error.at && t.kind !== 'space' ? ' wrong' : '';
    const look = kind(tokens, i) + wrong;
    if (!look) return t.text;
    const span = document.createElement('span');
    span.className = look.trim();
    span.textContent = t.text;
    return span;
  }), '\n'); // without something on it, an empty last line has no height
}
