#!/usr/bin/env node
// Watch 4 — leftover ablation. Strip extra words / trade notes and re-run
// product planOfflineTurn. Spend $0. No OpenAI.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';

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

const CASES = [
  { id: 2, original: 'Confirm power at door D-117.', stripped: 'D-117 power at the door yes' },
  { id: 3, original: 'Camera CAM-2-14 is mounted on the mullion.', stripped: 'CAM-2-14 mounted yes' },
  { id: 5, original: 'The mullion at Door 4.2 is cracked.', stripped: 'Door 4.2 note mullion cracked' },
  { id: 6, original: '310H-R1409 reader is kind of loose.', stripped: '310H-R1409 note reader loose' },
  { id: 7, original: 'Need to replace the lock at Door 4.2.', stripped: 'Door 4.2 lock installed no' },
  { id: 8, original: 'VAV-12 on floor 2 is noisy.', stripped: 'VAV-12 no unusual noise no' },
  { id: 11, original: 'Pull Cat6A to the IDF on level 2.', stripped: 'D-117 note pull Cat6A to the IDF' },
  { id: 12, original: 'CAM-2-14 on the west mullion is aimed.', stripped: 'CAM-2-14 aimed yes' },
  { id: 16, original: 'mark D-117 complete', stripped: 'mark D-117 Installed' },
  { id: 18, original: 'The Cat6A run in the IDF is labeled CAM-2-14.', stripped: 'CAM-2-14 note Cat6A run in the IDF' },
];

const summarize = (plan) => {
  if (!plan) return { path: 'leftover', tools: [] };
  if (plan.ask) return { path: 'ask', tools: [], ask: plan.ask };
  return { path: 'grammar', tools: (plan.calls || []).map((c) => c.name) };
};

const rows = CASES.map((c) => {
  const before = summarize(planOfflineTurn(c.original, bridge));
  const after = summarize(planOfflineTurn(c.stripped, bridge));
  return { ...c, before, after, recovered: before.path !== 'grammar' && after.path === 'grammar' };
});

const recovered = rows.filter((r) => r.recovered).length;
const payload = { when: new Date().toISOString(), spend_usd: 0, recovered, of: rows.length, rows };
writeFileSync(join(here, 'results/watch4-leftover-ablation.json'), JSON.stringify(payload, null, 2));
const md = [
  '# Watch 4 — leftover ablation (strip extra words)',
  '',
  `${payload.when}. Spend **$0**. Product \`planOfflineTurn\` on the 10 leftover/ask lines, then again after stripping extra words / mapping notes.`,
  '',
  `| Recovered to grammar | **${recovered}/${rows.length}** |`,
  '',
  '| # | Original → leftover? | Stripped → | Recovered |',
  '| --- | --- | --- | --- |',
];
for (const r of rows) {
  md.push(`| ${r.id} | ${r.original.replace(/\|/g, '/')} → ${r.before.path} | ${r.stripped.replace(/\|/g, '/')} → ${r.after.path}${r.after.tools.length ? ` (${r.after.tools.join(',')})` : ''} | ${r.recovered ? 'yes' : 'no'} |`);
}
md.push('');
md.push('Notes (`note X`) are grammar when the word `note` is said. Extra fillers (`confirm`, `mullion`, `kind of`, `west`) are what keep leftover Talk billed.');
writeFileSync(join(here, 'results/watch4-leftover-ablation.md'), md.join('\n'));
console.log(`recovered ${recovered}/${rows.length}`);
for (const r of rows) console.log(`${r.id} ${r.before.path} → ${r.after.path} recovered=${r.recovered}`);
