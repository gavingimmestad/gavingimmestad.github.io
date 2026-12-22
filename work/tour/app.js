// The tour's previews start as their screens come near, and the last screen runs the proof page's checks.
import { startApps } from '../../js/apps.js';

for (const stop of document.querySelectorAll('.stop')) startApps(stop);

const checks = document.getElementById('checks');
new IntersectionObserver(async ([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  const said = document.getElementById('marked');
  let [answers, passed, ms] = [0, 0, 0];
  try {
    const { CHECKS, mark, runAll } = await import('../proof/checks.js');
    for await (const { check, rows, ms: took } of runAll()) {
      const { ok } = mark(check, rows);
      checks.querySelector(`[data-check="${check.id}"]`).classList.add(ok ? 'pass' : 'fail');
      answers += rows.length;
      passed += ok;
      ms += took;
    }
    const strong = document.createElement('strong');
    strong.textContent = `${passed} of ${CHECKS.length} checks pass`;
    said.replaceChildren(strong, `: ${answers.toLocaleString('en-US')} answers in ${(ms / 1000).toFixed(2)} seconds, against answers that came from somewhere else.`);
  } catch (error) {
    said.textContent = `The checks stopped before the end: ${error.message}`;
  }
}, { threshold: 0.3 }).observe(checks);
