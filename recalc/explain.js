// Shows a formula's working: every piece it was split into, and what each one came to.
import { attempt, CellError, scalar, truth } from './formula.js';

/** Which of a function's arguments get worked out. All of them, except for the two that choose. */
function needed({ label, parts }, sheet) {
  if (parts.length > 1 && label === 'IF') {
    const test = attempt(() => truth(parts[0].run(sheet)));
    return test instanceof CellError ? [true] : [true, test, !test];
  }
  if (parts.length > 1 && label === 'IFERROR') return [true, attempt(() => scalar(parts[0].run(sheet))) instanceof CellError];
  return parts.map(() => true);
}

/**
 * The tree that `compile` made, with a `value` for every piece: a number, text, TRUE or FALSE, a CellError, or a
 * Range for a block of cells. Pieces the answer never needed, like the other side of an IF, are `skipped`.
 */
export function explain(tree, sheet, skipped = false) {
  const { label, box, run, parts } = tree;
  const uses = skipped ? [] : needed(tree, sheet);
  return { label, box, skipped, value: skipped ? undefined : attempt(() => run(sheet)), parts: parts.map((part, i) => explain(part, sheet, !uses[i])) };
}
