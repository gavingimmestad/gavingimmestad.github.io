// The redscan section: its real audit of the demo lab, from redscan.json, which
// tools/redscan_data.py writes from a redscan --json scan.
import { lineChart } from './charts.js';

// One hue, light to dark, validated as an ordinal ramp on the panel; info is grey.
const SEVERITY = { info: '#5b6175', low: '#ffb4a2', medium: '#ff8a75', high: '#f2584d', critical: '#c9303c' };
const LIVE = '#22a9d0';
const GRADES = { A: 'a sound setup', B: 'an old protocol or a weak key', T: 'a certificate clients will not trust',
  F: 'an expired certificate or a broken cipher' };

function tiles(section, data) {
  const set = (name, value, note) => {
    const tile = section.querySelector(`[data-tile="${name}"]`);
    tile.querySelector('.value').textContent = value;
    tile.querySelector('.note').textContent = note;
  };
  const order = ['critical', 'high', 'medium', 'low', 'info'];
  set('risk', `${data.risk.score}/100`, data.risk.level);
  set('findings', String(data.findings),
    order.filter((s) => data.severities[s]).map((s) => `${data.severities[s]} ${s}`).join(' · '));
  const lit = data.tactics.filter((t) => t.worst).length;
  set('tactics', `${lit} of ${data.tactics.length}`, 'ATT&CK tactics opened');
  const [port, grade] = Object.entries(data.tls_grades)[0] ?? ['', '-'];
  set('grade', grade, port ? `port ${port}: ${GRADES[grade]}` : 'no TLS ports');
}

function chain(section, tactics) {
  const list = section.querySelector('.killchain');
  const detail = section.querySelector('.chain-detail');
  const buttons = [];
  tactics.forEach((t, i) => {
    const li = document.createElement('li');
    const cell = document.createElement(t.worst ? 'button' : 'div');
    const step = document.createElement('span');
    step.className = 'step';
    step.textContent = String(i + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.className = 'tactic';
    name.textContent = t.name;
    const sev = document.createElement('span');
    sev.className = 'sev';
    sev.textContent = t.worst ?? 'not opened';
    cell.append(step, name, sev);
    if (t.worst) {
      cell.type = 'button';
      cell.style.setProperty('--sev', SEVERITY[t.worst]);
      cell.setAttribute('aria-pressed', 'false');
      const show = () => {
        for (const b of buttons) b.setAttribute('aria-pressed', String(b === cell));
        detail.replaceChildren();
        const head = document.createElement('strong');
        head.textContent = `${t.name}, worst ${t.worst}: `;
        detail.append(head, t.techniques.join(' · '));
      };
      cell.addEventListener('click', show);
      cell.addEventListener('focus', show);
      cell.addEventListener('pointerenter', show);
      buttons.push(cell);
    } else {
      cell.className = 'off';
    }
    li.append(cell);
    list.append(li);
  });
  buttons[0]?.dispatchEvent(new Event('click'));
}

function burn(section, data) {
  const figure = section.querySelector('.burn');
  const plan = data.plan;
  const xs = plan.map((_, i) => i).concat(plan.length);
  const values = [data.risk.score, ...plan.map((s) => s.risk_after)];
  const out = plan.findIndex((s) => s.risk_after < 40) + 1;
  section.querySelector('.burn-head').textContent = data.risk.score >= 40 && out
    ? `${out} of ${plan.length} fixes get it out of high`
    : `${plan.length} fixes take it to zero`;
  const draw = () => lineChart(figure, {
    xs,
    x: { domain: [0, plan.length], ticks: xs.filter((n) => n % 5 === 0), format: (n) => (n ? String(n) : 'start'),
      title: 'fixes done, in order' },
    y: { domain: [0, 100], ticks: [0, 20, 40, 60, 80, 100], format: String },
    series: [{ color: LIVE, values, step: true }],
    hline: { y: 40, label: 'below this, out of high' },
    tooltip: (i) => (i === 0
      ? { title: 'Before any fix', rows: [{ color: LIVE, value: `${values[0]}/100`, name: 'risk' }] }
      : { title: `Fix ${i}: ${plan[i - 1].title}`, rows: [
        { color: LIVE, value: `${values[i]}/100`, name: 'risk after' },
        { value: plan[i - 1].port, name: `${plan[i - 1].severity}, ${plan[i - 1].clears.join(', ')}` }] }),
  });
  draw();
  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }).observe(figure);

  const body = section.querySelector('tbody');
  plan.forEach((s, i) => {
    const row = document.createElement('tr');
    for (const v of [i + 1, s.port, s.title, s.severity, `${s.risk_after}/100`]) {
      const td = document.createElement(row.children.length ? 'td' : 'th');
      td.textContent = String(v);
      row.append(td);
    }
    body.append(row);
  });
}

export async function startScan(section) {
  if (!section) return;
  try {
    const data = await (await fetch('redscan.json')).json();
    tiles(section, data);
    chain(section, data.tactics);
    burn(section, data);
  } catch (error) {
    for (const p of section.querySelectorAll('.fin-error')) p.hidden = false;
    console.error(error);
  }
}
