#!/usr/bin/env node
// Local whisper.cpp on Tester-shaped 55 s concat (10 clips + 1.5 s gaps). $0.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = process.env.WHISPER_CLI || '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODEL = process.env.WHISPER_MODEL || '/tmp/whisper-models/ggml-medium.bin';
const clips = '/tmp/survey-qa-evidence/evidence/audit-ai/live-kit/clips';
const outDir = join(here, 'results/watch4-concat-stt');
mkdirSync(outDir, { recursive: true });

const ids = ['c01','c02','c03','c04','c05','c06','c07','c08','c09','c10'];
const list = join(outDir, 'concat.txt');
const wav = join(outDir, 'all10-gapped.wav');
const silence = join(outDir, 'gap.wav');
spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono', '-t', '1.5', silence], { encoding: 'utf8' });
const lines = [];
ids.forEach((id, i) => {
  lines.push(`file '${join(clips, `${id}.wav`)}'`);
  if (i < ids.length - 1) lines.push(`file '${silence}'`);
});
writeFileSync(list, lines.join('\n'));
const cat = spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-ar', '16000', '-ac', '1', wav], { encoding: 'utf8' });
if (cat.status !== 0) throw new Error(cat.stderr.slice(-400));

const HINT = 'A site walk. Names that may come up: Cat6A, IDF, CAM-2-14, mullion, D-117, Door 4.2, 310H-R1409, VAV-12.';

function transcribe(prompt, tag) {
  const args = ['-m', MODEL, '-f', wav, '-l', 'en', '-nt', '-np', '-t', '4'];
  if (prompt) args.push('--prompt', prompt);
  const t0 = Date.now();
  const r = spawnSync(CLI, args, { encoding: 'utf8', maxBuffer: 2e6 });
  return { tag, hyp: String(r.stdout || '').replace(/\s+/g, ' ').trim(), ms: Date.now() - t0, status: r.status };
}

if (!existsSync(CLI) || !existsSync(MODEL)) throw new Error('whisper missing');
const none = transcribe('', 'none');
const hinted = transcribe(HINT, 'walkthru_hint');
const payload = { when: new Date().toISOString(), spend_usd: 0, wav, none, hinted };
writeFileSync(join(here, 'results/watch4-concat-stt.json'), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ none_ms: none.ms, hinted_ms: hinted.ms, none: none.hyp.slice(0, 220), hinted: hinted.hyp.slice(0, 220) }, null, 2));
