// What a check found, as a list.
const MARKS = { bad: ['✗', 'Danger'], look: ['?', 'Look twice'], ok: ['✓', 'Fine'], info: ['→', ''] };

export function show(root, checks) {
  const list = document.createElement('ul');
  for (const { state, name, said } of checks) {
    const row = document.createElement('li');
    row.className = state;
    const [mark, word] = MARKS[state];
    const sign = Object.assign(document.createElement('span'), { textContent: mark, className: 'mark' });
    sign.setAttribute('aria-hidden', 'true');
    row.append(sign, Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: word && `${word}: ` }),
      Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('span'), { textContent: said }));
    list.append(row);
  }
  root.replaceChildren(...(checks.length ? [list] : []));
}
