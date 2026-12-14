// Records real frames from the terminal explorer for the site's terminal window.
// Usage: node tools/capture.mjs <path to the mandelbrot repo>   (writes frames.json)
//
// Each frame is kept as its text plus one RGB colour per character cell, base64-encoded.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = process.argv[2];
if (!repo) {
  console.error('usage: node tools/capture.mjs <path to the mandelbrot repo>');
  process.exit(1);
}

const COLS = 110;
const ROWS = 36;
const SHOTS = [
  ['--loc', '3', '--palette', 'electric'],
  ['--loc', '9', '--palette', 'aurora'],
  ['--loc', '11', '--palette', 'lava'],
  ['--loc', '24', '--palette', 'sunset'],
  ['--loc', '13', '--palette', 'vapor'],
  ['--loc', '25', '--palette', 'ice'],
  ['--loc', '8', '--palette', 'gold', '--mode', 'braille'],
  ['--bulb', '--palette', 'neon'],
  ['--loc', '1', '--palette', 'ocean'],
  ['--loc', '0', '--palette', 'rainbow'],
];

/** Split ANSI truecolor output into lines of [char, r, g, b] cells. */
export function parseAnsi(out) {
  const lines = [];
  let line = [];
  let colour = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (ch === '\x1b' && out[i + 1] === '[') {
      const end = out.indexOf('m', i);
      const params = out.slice(i + 2, end).split(';').map(Number);
      for (let k = 0; k < params.length; k++) {
        if (params[k] === 38 && params[k + 1] === 2) {
          colour = params.slice(k + 2, k + 5);
          k += 4;
        } else if (params[k] === 0 || params[k] === 39) {
          colour = [0, 0, 0];
        }
      }
      i = end;
    } else if (ch === '\n') {
      lines.push(line);
      line = [];
    } else if (ch !== '\r') {
      line.push([ch, ...colour]);
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

const env = { ...process.env };
delete env.NO_COLOR;
const frames = [];
for (const args of SHOTS) {
  const out = execFileSync(process.execPath, [join(repo, 'bin', 'mandelbrot.js'), '--render', '--color', 'truecolor', '--info', '--size', `${COLS}x${ROWS}`, ...args], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  const lines = parseAnsi(out);
  const info = lines.pop().map((c) => c[0]).join('').trim();
  const rows = lines.slice(0, ROWS);
  const text = [];
  const rgb = Buffer.alloc(COLS * rows.length * 3);
  rows.forEach((cells, y) => {
    text.push(cells.slice(0, COLS).map((c) => c[0]).join('').padEnd(COLS));
    cells.slice(0, COLS).forEach(([, r, g, b], x) => rgb.set([r, g, b], (y * COLS + x) * 3));
  });
  const zoom = info.match(/\((.*)\)\s*$/)?.[1] ?? '';
  frames.push({ cmd: `mandelbrot --render ${args.join(' ')}`, info: zoom, cols: COLS, rows: rows.length, text: text.join('\n'), rgb: rgb.toString('base64') });
  console.log(`${args.join(' ')}: ${rows.length} rows, ${zoom}`);
}
writeFileSync('frames.json', JSON.stringify(frames));
console.log(`frames.json: ${frames.length} frames`);
