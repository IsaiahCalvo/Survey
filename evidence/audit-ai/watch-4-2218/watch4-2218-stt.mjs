#!/usr/bin/env node
// Watch 4 unused $0: #2218 is STT, not grammar. Product pins Whisper to en.
// Synth Spanish site lines, run local whisper medium with -l en / es / auto.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { AGENT_LANG } from '../../src/agent/agentLanguage.js';
import { makeBridge } from './job.mjs';
import { extractTags } from './spec/extractTags.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results/watch4-2218');
mkdirSync(outDir, { recursive: true });

const CLI = '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODEL = '/tmp/whisper-models/ggml-medium.bin';
const clips = [
  { id: 'es-installed', voice: 'es-419', text: 'D-117 está instalada', want: ['D-117', 'instalad'] },
  { id: 'es-no-power', voice: 'es-419', text: 'D-117 está instalada pero no tiene corriente', want: ['D-117', 'corriente'] },
  { id: 'es-works', voice: 'es-419', text: 'D-117 funciona', want: ['D-117', 'funciona'] },
  { id: 'es-cables', voice: 'es-419', text: 'Cables jalados sí en D-117', want: ['D-117', 'cables'] },
  { id: 'es-lector', voice: 'es-419', text: 'Puerta D-117 lector sí', want: ['D-117', 'lector'] },
  { id: 'es-no', voice: 'es-419', text: 'D-117 no', want: ['D-117'] },
  { id: 'en-installed', voice: 'en', text: 'D-117 lock installed yes', want: ['D-117', 'lock', 'installed'] },
];

function synth(clip) {
  const raw = join(outDir, `${clip.id}.raw.wav`);
  const wav = join(outDir, `${clip.id}.wav`);
  const spoken = clip.text.replace(/D-117/g, 'D one one seven');
  const es = spawnSync('espeak-ng', ['-v', clip.voice, '-s', '140', '-w', raw, spoken], { encoding: 'utf8' });
  if (es.status !== 0) throw new Error(`espeak ${clip.id}: ${es.stderr}`);
  const ff = spawnSync('ffmpeg', ['-y', '-i', raw, '-ac', '1', '-ar', '16000', wav], { encoding: 'utf8' });
  if (ff.status !== 0) throw new Error(`ffmpeg ${clip.id}: ${ff.stderr.slice(-200)}`);
  return wav;
}

function transcribe(wav, lang, prompt) {
  const args = ['-m', MODEL, '-f', wav, '-nt', '-np', '-t', '4'];
  if (lang !== 'auto') args.push('-l', lang);
  else args.push('-l', 'auto');
  if (prompt) args.push('--prompt', prompt);
  const t0 = Date.now();
  const proc = spawnSync(CLI, args, {
    encoding: 'utf8',
    env: { ...process.env, LD_LIBRARY_PATH: `/tmp/whisper.cpp/build/bin:${process.env.LD_LIBRARY_PATH || ''}` },
    timeout: 180_000,
  });
  const ms = Date.now() - t0;
  const lines = String(proc.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  let text = lines.at(-1) || '';
  if (prompt && text.toLowerCase().startsWith(prompt.toLowerCase().slice(0, 24))) {
    text = text.slice(prompt.length).replace(/^[\s.,;:-]+/, '');
  }
  return { text, ms, status: proc.status, err: String(proc.stderr || '').slice(-120) };
}

function has(text, token) {
  const t = String(text || '').toLowerCase();
  if (token.toLowerCase() === 'd-117') return /\bd[\s-]?1[\s-]?1[\s-]?7\b|\bd[\s-]?117\b|\bthe one hundred seventeen\b/i.test(text);
  return t.includes(token.toLowerCase());
}

function summarize(plan) {
  if (!plan) return { tool: null };
  const call = plan.calls?.[0];
  return { tool: call?.name || (plan.ask ? 'ask' : null), all_lines: call?.input?.all_lines ?? null };
}

const HINT_EN = 'Construction site survey. Words and item names: D-117.';
const HINT_ES = 'Inspección de obra. Palabras y nombres: D-117.';
const modes = [
  { id: 'product_en', lang: 'en', prompt: HINT_EN },
  { id: 'en_nohint', lang: 'en', prompt: '' },
  { id: 'es', lang: 'es', prompt: HINT_ES },
  { id: 'auto', lang: 'auto', prompt: '' },
];

const wavs = Object.fromEntries(clips.map((c) => [c.id, synth(c)]));
const rows = [];
for (const clip of clips) {
  for (const mode of modes) {
    const stt = transcribe(wavs[clip.id], mode.lang, mode.prompt);
    const tags = extractTags(stt.text, ['D-117']);
    const hits = clip.want.filter((w) => has(stt.text, w));
    const product = summarize(planOfflineTurn(stt.text, makeBridge()));
    rows.push({
      id: clip.id,
      gold: clip.text,
      mode: mode.id,
      lang: mode.lang,
      hyp: stt.text,
      ms: stt.ms,
      hits: `${hits.length}/${clip.want.length}`,
      hit_list: hits,
      tags,
      grammar: product.tool || 'leave',
    });
  }
}

const byMode = Object.fromEntries(modes.map((m) => {
  const rs = rows.filter((r) => r.mode === m.id);
  const hit = rs.reduce((n, r) => n + r.hit_list.length, 0);
  const want = rs.reduce((n, r) => n + clips.find((c) => c.id === r.id).want.length, 0);
  const d117 = rs.filter((r) => has(r.hyp, 'D-117')).length;
  return [m.id, { keyword: `${hit}/${want}`, d117: `${d117}/${rs.length}` }];
}));

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  product: {
    AGENT_LANG,
    transcribe_call: 'SurveyAgentPanel.jsx always sends lang: AGENT_LANG (en)',
    server: 'survey-agent appends form language when body.lang is set; Spanish hint prompt exists but is never used',
  },
  byMode,
  rows,
};

writeFileSync(join(outDir, 'watch4-2218-stt.json'), JSON.stringify(payload, null, 2));
const md = [
  '# Watch 4 — #2218 local Whisper language pin',
  '',
  `${payload.when}. Spend **$0**. espeak-ng \`es-419\` + whisper.cpp medium. Product still sends \`lang: en\`.`,
  '',
  '| Mode | Keywords | Heard D-117 |',
  '| --- | --- | --- |',
  ...modes.map((m) => `| ${m.id} | ${byMode[m.id].keyword} | ${byMode[m.id].d117} |`),
  '',
  '| Clip | Mode | Hyp | Hits | Grammar |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map((r) => `| ${r.id} | ${r.mode} | ${r.hyp.replace(/\|/g, '/')} | ${r.hits} | ${r.grammar} |`),
  '',
  `\`AGENT_LANG\` is **${AGENT_LANG}**. \`src/components/SurveyAgentPanel.jsx\` transcribe always sends that. Server would take \`es\` and a Spanish hint, but the app never does.`,
];
writeFileSync(join(outDir, 'watch4-2218-stt.md'), md.join('\n'));
console.log(JSON.stringify({ byMode, n: rows.length }, null, 2));
