#!/usr/bin/env node
// Watch 2 probe 9: classify grammar-v2's 8 unhandled lines (and the false hits).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runV2 } from './grammar-v2.mjs';
import { MARKERS } from './job.mjs';
import { readFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');

function classify(p, r) {
  const expect = p.expect?.ask ? 'ask' : (p.expect?.tool || 'model');
  const tool = r.plan?.calls?.[0]?.name || (r.plan?.ask ? 'ask' : null);
  const itemId = r.plan?.calls?.[0]?.input?.item_id;
  const item = itemId ? MARKERS[itemId]?.name || itemId : null;
  if (p.id === 'p27') {
    return {
      bucket: 'described-item',
      why: 'No tag in the line (“smoke detector 4 third floor”). Name grammar cannot bind SD-3-04. planDescribedTurn exists in the live toolbox but grammar-v2 never calls it.',
      fix: 'Rule: kind-word + number + floor → find_described / planDescribedTurn. No model.',
    };
  }
  if (p.id === 'p40') {
    return {
      bucket: 'near-miss-tag',
      why: `Spoken “D one twenty nine” (D-129). Job has D-119 not D-129. snapItemNames only exact-matches after number-word fold, so nothing snaps. handled=${r.handled}.`,
      fix: 'Rule: if exactly one job tag shares the letter prefix and is ±10 on the number, snap to it and ask “D-119?”. Tiny model not required.',
    };
  }
  if (['p41', 'p42', 'p43', 'p44', 'p45', 'p46'].includes(p.id)) {
    return {
      bucket: 'walkthru-sentence',
      why: 'Survey Talk command grammar. These are notes (“need to replace…”, “follow up…”, “kind of loose”). expect=model is correct for Talk tools.',
      fix: 'Do not send to gpt-4.1-mini. Rule: if a known tag is present and the line is not Y/N/entity, add_note on that item (or show_item). Walkthru already has the rule summary for the same lines.',
    };
  }
  if (!r.handled) {
    return { bucket: 'other-unhandled', why: `expect ${expect}, tool ${tool}`, fix: 'inspect' };
  }
  return null;
}

const rows = commands.map((p) => {
  const r = runV2(p.said);
  const expect = p.expect?.ask ? 'ask' : (p.expect?.tool || 'model');
  const tool = r.plan?.calls?.[0]?.name || (r.plan?.ask ? 'ask' : null);
  const itemId = r.plan?.calls?.[0]?.input?.item_id;
  const item = itemId ? MARKERS[itemId]?.name || itemId : null;
  const designed = Boolean(p.expect?.ask || p.expect?.tool);
  const ok = p.expect?.ask ? Boolean(r.plan?.ask)
    : p.expect?.tool ? tool === p.expect.tool && (!p.expect.item || item === p.expect.item)
      : !r.handled;
  return {
    id: p.id,
    said: p.said,
    expect,
    handled: r.handled,
    ok,
    tool,
    item,
    via: r.via,
    designed,
    miss: classify(p, r),
  };
});

const unhandled = rows.filter((r) => !r.handled);
const falseHit = rows.filter((r) => r.handled && !r.ok);

const report = {
  unhandled: unhandled.map((r) => ({ ...r.miss, id: r.id, said: r.said, expect: r.expect })),
  false_hits: falseHit.map((r) => ({
    id: r.id,
    said: r.said,
    expect: r.expect,
    got: `${r.tool} ${r.item || ''}`.trim(),
    why: r.id === 'p29' ? 'like/kind of leftover words; leftoverPlan still set_answers D-117'
      : r.id === 'p30' || r.id === 'p31' ? 'Spanish sí/jalados mapped by v2 lexicon into English yes → set_answers (original expect was model)'
        : r.id === 'p39' ? '“Cam five, no power” became add_note not set_answers Power at the door'
          : r.id === 'p48' ? 'Spanish mix snapped Door 4.2 show_item; expect model'
            : 'handled when the 48-set wanted the model or a different tool',
    fix: r.id === 'p39' ? 'Map “no power” to checklist Power at the door = N (rule).'
      : r.id === 'p29' ? 'Strip like/kind of then set_answers only if a checklist line remains; else add_note.'
        : 'Leave Spanish / narrative lines as add_note, not set_answers.',
  })),
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-grammar-misses.json'), JSON.stringify({ rows, report }, null, 2));
const md = [
  '# Grammar-v2: the 8 unhandled lines (and 5 false hits)',
  '',
  `Unhandled **${unhandled.length}/48**. False hits (handled but not the expected tool) **${falseHit.length}/48**.`,
  '',
  '## Unhandled (the 8/48)',
  '',
  '| id | bucket | said | fix |',
  '| --- | --- | --- | --- |',
];
for (const r of report.unhandled) {
  md.push(`| ${r.id} | ${r.bucket} | ${r.said} | ${r.fix} |`);
}
md.push('', '**7/8 are leave-for-model by design** (p27 described item, p41–p46 Walkthru sentences). **1/8 is a real snap miss** (p40 D-129 vs D-119).', '');
md.push('A 7B is not required for these 8. p40 = nearest-tag rule. p27 = described-item rule already in the live toolbox. p41–p46 = add_note on the tagged item.', '');
md.push('## False hits', '');
md.push('| id | expect | got | why | fix |');
md.push('| --- | --- | --- | --- | --- |');
for (const r of report.false_hits) {
  md.push(`| ${r.id} | ${r.expect} | ${r.got} | ${r.why} | ${r.fix} |`);
}
writeFileSync(join(outDir, 'watch2-grammar-misses.md'), `${md.join('\n')}\n`);
console.log(JSON.stringify({ unhandled: unhandled.map((r) => r.id), falseHit: falseHit.map((r) => r.id) }, null, 2));
