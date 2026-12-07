#!/usr/bin/env node
// Watch 4 — drop one extra word at a time from leftover lines.
// When does product planOfflineTurn fire? Spend $0.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn, wordsOf } from '../../src/agent/offlineHelper.js';

const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }, { value: 'N/A' }],
  entities: [{ id: 'ent-installed', name: 'Installed' }, { id: 'ent-commissioned', name: 'Commissioned' }],
  modules: [{
    id: 'mod-1',
    name: 'Installation',
    categories: [
      { id: 'cat-door', name: 'Door', checklist: [
        { id: 'chk-cable', text: 'Cables pulled' },
        { id: 'chk-reader', text: 'Card reader installed' },
        { id: 'chk-lock', text: 'Lock installed' },
        { id: 'chk-power', text: 'Power at the door' },
        { id: 'chk-damage', text: 'No damage' },
      ] },
      { id: 'cat-cam', name: 'Cameras', checklist: [
        { id: 'chk-mounted', text: 'Mounted' },
        { id: 'chk-aim', text: 'Aimed' },
      ] },
      { id: 'cat-vav', name: 'VAV', checklist: [{ id: 'chk-noise', text: 'No unusual noise' }] },
    ],
  }],
};
const markers = {
  m117: { name: 'D-117', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  m42: { name: 'Door 4.2', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  r1409: { name: '310H-R1409', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  cam214: { name: 'CAM-2-14', moduleId: 'mod-1', categoryId: 'cat-cam', checklistResponses: {} },
  vav12: { name: 'VAV-12', moduleId: 'mod-1', categoryId: 'cat-vav', checklistResponses: {} },
};
const bridge = { template: TEMPLATE, markers, selectedMarkerId: 'm117', currentModuleId: 'mod-1' };

const LINES = [
  'Confirm power at door D-117.',
  'Camera CAM-2-14 is mounted on the mullion.',
  'The mullion at Door 4.2 is cracked.',
  '310H-R1409 reader is kind of loose.',
  'Need to replace the lock at Door 4.2.',
  'VAV-12 on floor 2 is noisy.',
  'Pull Cat6A to the IDF on level 2.',
  'CAM-2-14 on the west mullion is aimed.',
  'mark D-117 complete',
  'The Cat6A run in the IDF is labeled CAM-2-14.',
];

const pathOf = (plan) => {
  if (!plan) return 'leftover';
  if (plan.ask) return 'ask';
  return `grammar:${(plan.calls || []).map((c) => c.name).join(',')}`;
};

const rows = [];
for (const line of LINES) {
  const tokens = wordsOf(line);
  const base = pathOf(planOfflineTurn(line, bridge));
  const drops = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const kept = tokens.filter((_, j) => j !== i).map((t) => t.w).join(' ');
    const after = pathOf(planOfflineTurn(kept, bridge));
    if (after !== base) drops.push({ drop: tokens[i].w, after });
  }
  rows.push({ line, base, tokens: tokens.length, flips: drops });
}

const payload = { when: new Date().toISOString(), spend_usd: 0, rows };
writeFileSync(join(here, 'results/watch4-filler-drop.json'), JSON.stringify(payload, null, 2));
const md = [
  '# Watch 4 — drop one word from leftover lines',
  '',
  `${payload.when}. Spend **$0**. Product \`planOfflineTurn\`. Which single dropped word flips leftover → grammar/ask.`,
  '',
  '| Line | Base | Tokens | Single-word flips |',
  '| --- | --- | ---: | --- |',
];
for (const r of rows) {
  const flips = r.flips.length
    ? r.flips.map((f) => `drop \`${f.drop}\` → ${f.after}`).join('; ')
    : 'none — needs more than one word or a rewrite';
  md.push(`| ${r.line.replace(/\|/g, '/')} | ${r.base} | ${r.tokens} | ${flips} |`);
}
md.push('');
md.push('A leftover that never flips on a single drop is a note/trade sentence, not a near-miss command.');
writeFileSync(join(here, 'results/watch4-filler-drop.md'), md.join('\n'));
console.log(md.join('\n'));
