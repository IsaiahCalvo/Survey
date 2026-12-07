#!/usr/bin/env node
// Watch 4: local STT of long door names under the product 40-char hint cut (#2220).
// Spend $0. No OpenAI.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { transcriptionHints } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = process.env.WHISPER_CLI || '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODEL = process.env.WHISPER_MODEL || '/tmp/whisper-models/ggml-medium.bin';
const ESPEAK = '/usr/bin/espeak-ng';
const outDir = join(here, 'results/watch4-hints-stt');
mkdirSync(outDir, { recursive: true });

const SERVER_HINT_CHARS = 40;
const names = Array.from({ length: 100 }, (_, i) => `Level 2 - North Wing - Door ${101 + i}`);
const markers = Object.fromEntries(names.map((name, i) => [`m${i}`, { name }]));
const bridge = {
  template: {
    modules: [{ categories: [{ name: 'Door', checklist: [{ text: 'Lock installed' }] }] }],
  },
  markers,
  selectedMarkerId: 'm49',
};
const client = transcriptionHints(bridge, { recent: ['m90', 'm91', 'm92'] });
const server = client.map((h) => h.slice(0, SERVER_HINT_CHARS)).slice(0, 60);
const surveyPrompt = (hints) => (hints.length
  ? `Construction site survey. Words and item names: ${hints.join(', ')}.`
  : '');

const CLIPS = [
  { id: 'door-150', gold: 'Level 2 North Wing Door 150 lock installed yes', want: '150' },
  { id: 'door-101', gold: 'Level 2 North Wing Door 101 lock installed yes', want: '101' },
  { id: 'd117', gold: 'D-117 lock installed yes', want: '117' },
];

const PROMPTS = {
  none: '',
  product_40: surveyPrompt(server),
  uncut: surveyPrompt(client),
};

function synth(id, text) {
  const wav = join(outDir, `${id}.wav`);
  const r = spawnSync(ESPEAK, ['-v', 'en-us', '-s', '140', '-w', wav, text], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`espeak ${id}: ${r.stderr}`);
  return wav;
}

function whisper(wav, prompt) {
  const args = ['-m', MODEL, '-f', wav, '-l', 'en', '-nt', '-np', '-t', '4'];
  if (prompt) args.push('--prompt', prompt);
  const started = Date.now();
  const r = spawnSync(CLI, args, { encoding: 'utf8', maxBuffer: 2e6 });
  const ms = Date.now() - started;
  const hyp = String(r.stdout || '').replace(/\s+/g, ' ').trim();
  return { hyp, ms, status: r.status, err: r.status === 0 ? null : String(r.stderr || '').slice(-200) };
}

if (!existsSync(CLI) || !existsSync(MODEL)) {
  throw new Error('whisper.cpp missing');
}

const rows = [];
for (const clip of CLIPS) {
  const wav = synth(clip.id, clip.gold);
  for (const [promptId, prompt] of Object.entries(PROMPTS)) {
    const stt = whisper(wav, prompt);
    const hasWant = new RegExp(clip.want).test(stt.hyp);
    rows.push({
      clip: clip.id,
      gold: clip.gold,
      want: clip.want,
      prompt: promptId,
      hyp: stt.hyp,
      hit: hasWant,
      ms: stt.ms,
      error: stt.err,
    });
  }
}

const byPrompt = {};
for (const r of rows) {
  byPrompt[r.prompt] ||= { n: 0, hit: 0 };
  byPrompt[r.prompt].n += 1;
  if (r.hit) byPrompt[r.prompt].hit += 1;
}

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  issue: 2220,
  client_hints: client,
  server_hints: server,
  sliced_range: client.find((h) => h.length > SERVER_HINT_CHARS) || null,
  sliced_to: client.find((h) => h.length > SERVER_HINT_CHARS)?.slice(0, SERVER_HINT_CHARS) || null,
  byPrompt,
  rows,
};
writeFileSync(join(here, 'results/watch4-hints-stt.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 — local STT under the 40-char hint cut (#2220)',
  '',
  `${payload.when}. Spend **$0**. 100 names \`Level 2 - North Wing - Door 101…200\`. Client \`transcriptionHints\` then server \`slice(0, 40)\`. whisper.cpp medium + espeak-ng. SHA marketing-only; this is the unused STT measurement.`,
  '',
  `Longest client range: \`${payload.sliced_range}\` (${payload.sliced_range?.length || 0} chars) → server \`${payload.sliced_to}\`.`,
  '',
  '| Prompt | Hits (door number in hyp) |',
  '| --- | ---: |',
];
for (const [k, v] of Object.entries(byPrompt)) md.push(`| ${k} | **${v.hit}/${v.n}** |`);
md.push('');
md.push('| Clip | Prompt | Hit | Hyp | ms |');
md.push('| --- | --- | --- | --- | ---: |');
for (const r of rows) md.push(`| ${r.clip} | ${r.prompt} | ${r.hit ? 'yes' : 'no'} | ${r.hyp || r.error || '—'} | ${r.ms} |`);
writeFileSync(join(here, 'results/watch4-hints-stt.md'), md.join('\n'));
console.log(JSON.stringify({ byPrompt, sliced_to: payload.sliced_to, sliced_len: payload.sliced_range?.length }, null, 2));
for (const r of rows) console.log(r.clip, r.prompt, r.hit, JSON.stringify(r.hyp).slice(0, 120), r.ms);
