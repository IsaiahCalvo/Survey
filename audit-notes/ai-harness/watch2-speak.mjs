#!/usr/bin/env node
// Probe 22: Talk spokenReply vs TTS caps, emails, tags. $0.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spokenReply } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));
const speechText = (value, max) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, '');
};

const samples = [
  { id: 'set-d117', text: 'Set D-117: cable Y, reader N (id m117). Added a note.' },
  { id: 'email-paren', text: 'Confirm power with Maria Lopez (maria.lopez@example.test) at D-117.' },
  { id: 'email-note', text: 'Set D-117 lock yes. Then add a note that Maria Lopez at maria.lopez@example.test still needs power.' },
  { id: 'url', text: 'See https://x.y/z for more. Ok.' },
  { id: 'long-tag', text: '310H-R1409 is installed. Card reader yes.' },
  { id: 'rev-a', text: 'Follow up on Rev. A drawings for Door 4.2.' },
];

const rows = samples.map((s) => {
  const spoken = spokenReply(s.text);
  return {
    id: s.id,
    said: s.text,
    spoken,
    chars: spoken.length,
    groq200: speechText(spoken, 200),
    groq_cuts: speechText(spoken, 200) !== spoken,
    openai600_ok: speechText(spoken, 600) === spoken,
    speaks_email_frag: /@|lopez@example/i.test(spoken),
    speaks_name: /Maria Lopez/.test(spoken),
  };
});

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  caps: { spokenReply: 220, sentences: 2, groq_tts: 200, openai_tts: 600 },
  rows,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-speak.json'), JSON.stringify(report, null, 2));
const md = [
  '# Probe 22 — Talk spokenReply vs TTS',
  '',
  'Spend **$0**. Client `spokenReply` (2 sentences, 220 chars) then Groq TTS `speechText` 200 / OpenAI 600.',
  '',
  '| id | spoken | chars | email fragment? |',
  '| --- | --- | --- | --- |',
];
for (const r of rows) {
  md.push(`| ${r.id} | ${r.spoken} | ${r.chars} | ${r.speaks_email_frag} |`);
}
md.push('');
md.push('`spokenReply` splits on every `.`, so `maria.lopez@example.test` becomes two “sentences”. The voice says the name and a broken address. URLs are stripped; emails are not.');
writeFileSync(join(outDir, 'watch2-speak.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
