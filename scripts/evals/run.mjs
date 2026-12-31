#!/usr/bin/env node
// Survey evals: one command, one score per area.
//
//   node scripts/evals/run.mjs                 every area
//   node scripts/evals/run.mjs marks look      some areas
//   ONLY="<words>" node scripts/evals/run.mjs marks   some cases by name
//   KIND=speed node scripts/evals/run.mjs              the speed cases alone (on a quiet machine)
//
// Needs the local signed-in stack (see tests/e2e-signed-in) and a build of the
// app served on EVAL_BASE (default http://127.0.0.1:5199, `vite build --mode
// e2e`). Never touches the live site. See README.md for how a score is made.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const areas = fs.readdirSync(path.join(HERE, 'areas')).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4));
const KINDS = ['works', 'speed', 'look'];

async function runArea(name) {
  const lib = await import('./lib.mjs');
  const { default: cases } = await import(`./areas/${name}.mjs`);
  const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
  const results = [];
  for (const one of cases) {
    if ((only && !only.test(one.name)) || (process.env.KIND && !new RegExp(process.env.KIND).test(one.kind))) continue;
    const tries = []; const start = Date.now();
    // A case that falls short runs once more, so one slow moment of the machine
    // is told apart from a fault. The score is the mean of the two.
    for (let i = 0; i < (one.once ? 1 : 2) && (i === 0 || tries[0].score < 1); i += 1) {
      let timer;
      try {
        tries.push(await Promise.race([one.run(lib), new Promise((_, no) => { timer = setTimeout(() => no(new Error('took over 150 s')), 150000); })]));
      } catch (error) {
        tries.push({ score: 0, note: `stopped: ${String(error.message).split('\n')[0].slice(0, 200)}` });
      }
      clearTimeout(timer);
      await lib.done();
    }
    const score = tries.reduce((sum, t) => sum + t.score, 0) / tries.length;
    if (!(score >= 0 && score <= 1)) throw new Error(`${one.name}: a score goes from 0 to 1, not ${score}`);
    const result = { area: name, name: one.name, kind: one.kind, score: +score.toFixed(3), notes: tries.map((t) => t.note), values: tries.map((t) => t.value).filter((v) => v != null), took: Date.now() - start };
    results.push(result);
    console.log(`${String(Math.round(score * 100)).padStart(4)}  ${one.kind.padEnd(5)}  ${name}: ${one.name}${score < 1 ? `  [${result.notes.join(' / ')}]` : result.values.length ? `  [${result.notes[0]}]` : ''}`);
  }
  fs.mkdirSync(lib.OUT, { recursive: true });
  if (!only) fs.writeFileSync(path.join(lib.OUT, `${name}.json`), JSON.stringify(results, null, 1));
}

const mean = (list) => (list.length ? Math.round((100 * list.reduce((s, r) => s + r.score, 0)) / list.length) : null);
export function table(results) {
  const lines = [`${'area'.padEnd(12)}${KINDS.map((k) => k.padStart(8)).join('')}${'cases'.padStart(8)}`];
  const line = (label, list) => `${label.padEnd(12)}${KINDS.map((k) => String(mean(list.filter((r) => r.kind === k)) ?? '-').padStart(8)).join('')}${String(list.length).padStart(8)}`;
  for (const area of [...new Set(results.map((r) => r.area))]) lines.push(line(area, results.filter((r) => r.area === area)));
  lines.push(line('ALL', results));
  return lines.join('\n');
}

if (process.argv[2] === '--area') {
  await runArea(process.argv[3]);
  process.exit(0);
} else {
  const wanted = process.argv.slice(2).length ? process.argv.slice(2) : areas;
  for (const name of wanted) if (!areas.includes(name)) throw new Error(`No area "${name}". There are: ${areas.join(', ')}`);
  // One area at a time: two at once would spoil each other's speed.
  for (const name of wanted) await new Promise((next) => { spawn(process.execPath, [fileURLToPath(import.meta.url), '--area', name], { stdio: 'inherit' }).on('exit', next); });
  if (!process.env.ONLY && !process.env.KIND) {
    const { OUT } = await import('./lib.mjs');
    const all = wanted.flatMap((n) => { try { return JSON.parse(fs.readFileSync(path.join(OUT, `${n}.json`), 'utf8')); } catch { return []; } });
    fs.writeFileSync(path.join(OUT, 'scores.json'), JSON.stringify({ at: new Date().toISOString(), results: all }, null, 1));
    console.log(`\n${table(all)}`);
  }
}
