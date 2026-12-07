#!/usr/bin/env node
// Watch 3 probe 5 — Talk tool permissions vs #2184.
// What can Talk do without a person tapping Yes (delete, rename, move, share)?
// Spend $0. No live model. Local stack down.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { buildAnnotationTools } from '../../src/agent/annotationTools.js';
import {
  buildSurveyAgentTools,
  markupOpenInTurn,
} from '../../supabase/functions/_shared/surveyAgentSpec.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }, { value: 'N/A' }],
  entities: [{ id: 'ent-done', name: 'Complete' }],
  modules: [{
    id: 'mod-1',
    name: 'Level 1',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [{ id: 'chk-lock', text: 'Lock installed' }],
    }],
  }],
};

function fakeBridge() {
  const markers = {
    m117: {
      name: 'D-117',
      moduleId: 'mod-1',
      categoryId: 'cat-door',
      pageNumber: 2,
      bounds: { x: 10, y: 10, width: 24, height: 24 },
      checklistResponses: {},
      note: { text: 'Existing.' },
    },
  };
  const patches = [];
  const bridge = {
    template: TEMPLATE,
    markers,
    documentId: 'doc-1',
    canEdit: true,
    getPageSize: () => ({ width: 612, height: 792 }),
    patchItem: (id, patch) => {
      patches.push({ id, patch });
      markers[id] = { ...markers[id], ...patch };
      return { ok: true };
    },
    setAnswers: () => {},
    setEntity: () => {},
    updateNote: () => {},
    showMarker: () => {},
  };
  return { bridge, markers, patches };
}

function fakeDoc() {
  const deleted = [];
  const annotations = { 'note-1': { id: 'note-1', type: 'text' } };
  return {
    deleted,
    findAnnotation: (id) => annotations[id] || null,
    deleteAnnotation: (id) => {
      if (!annotations[id]) return { ok: false, reason: 'not-found' };
      deleted.push(id);
      delete annotations[id];
      return { ok: true };
    },
    listAnnotations: () => Object.values(annotations),
    getPageSize: () => ({ width: 612, height: 792 }),
  };
}

const names = (opts) => buildSurveyAgentTools(['Y', 'N', 'N/A'], opts).map((t) => t.function.name);

const talkClosed = names({ annotations: true, markupOpen: false, offers: true, photos: true });
const talkOpen = names({ annotations: true, markupOpen: true, offers: true, photos: true });
const talkBare = names({});
const webmcp = names({ webmcp: true, annotations: true, markupOpen: true });

const { bridge, markers, patches } = fakeBridge();
const doc = fakeDoc();
const extra = buildAnnotationTools({
  getDocument: () => doc,
  text: (v) => (typeof v === 'string' ? v : JSON.stringify(v)),
});
const box = createSurveyAgentToolbox({
  getBridge: () => bridge,
  extraTools: extra,
  getDocument: () => doc,
  walkItems: () => ['m117'],
});

const runs = {};
const record = async (key, name, args) => {
  const result = await box.run(name, args);
  runs[key] = {
    tool: name,
    args,
    isError: Boolean(result.isError),
    content: String(result.content || '').slice(0, 240),
    hasChange: Boolean(result.change || result.changes),
    wrote: patches.length + doc.deleted.length,
  };
  return result;
};

await record('rename', 'rename_item', { item_id: 'm117', name: 'D-117-RENAMED' });
const renamedTo = markers.m117.name;
await record('move', 'move_item', { item_id: 'm117', page: 1, x: 40, y: 50 });
const movedTo = { page: markers.m117.pageNumber, bounds: markers.m117.bounds };
await record('delete_no_confirm', 'delete_annotation', { annotation_id: 'note-1' });
const stillThere = Boolean(doc.findAnnotation('note-1'));
await record('delete_confirm', 'delete_annotation', { annotation_id: 'note-1', confirm: true });
const gone = !doc.findAnnotation('note-1');
await record('delete_marker_talk', 'delete_marker', { marker_id: 'm117', confirm: true });
await record('share', 'share_document', { email: 'olivia.t@example.org' });
await record('invite', 'invite_collaborator', { email: 'olivia.t@example.org' });
const summary = await record('walk_save', 'walk_summary', { scope: 'walk', page: null, save: true });
const saveFlag = summary.summary?.save === true;

const markupNotOpened = markupOpenInTurn([{ role: 'user', content: 'delete the note' }]);
const markupOpened = markupOpenInTurn([
  { role: 'user', content: 'circle D-117' },
  { role: 'assistant', tool_calls: [{ function: { name: 'open_markup_tools' } }] },
]);

const talkHas = (n) => talkBare.includes(n) || talkClosed.includes(n);
const table = [
  {
    action: 'delete Survey marker',
    talk_tool: talkHas('delete_marker') || talkHas('survey_delete_marker') ? 'yes' : 'none',
    confirm: 'n/a (not in Talk; WebMCP survey_delete_marker uses model confirm)',
    person_yes: false,
    undo_card: false,
    ran: runs.delete_marker_talk,
  },
  {
    action: 'delete annotation',
    talk_tool: talkOpen.includes('delete_annotation') ? 'when markup open' : 'missing',
    confirm: 'model sets confirm:true (#2184)',
    person_yes: false,
    undo_card: false,
    ran: { without: runs.delete_no_confirm, with: runs.delete_confirm, stillThere, gone },
  },
  {
    action: 'rename item',
    talk_tool: talkHas('rename_item') ? 'always' : 'none',
    confirm: 'none',
    person_yes: false,
    undo_card: Boolean(runs.rename.hasChange),
    ran: { ...runs.rename, renamedTo },
  },
  {
    action: 'move item',
    talk_tool: talkHas('move_item') ? 'always' : 'none',
    confirm: 'none',
    person_yes: false,
    undo_card: Boolean(runs.move.hasChange),
    ran: { ...runs.move, movedTo },
  },
  {
    action: 'share document / invite',
    talk_tool: talkHas('share_document') || talkHas('invite_collaborator') ? 'yes' : 'none',
    confirm: 'n/a',
    person_yes: false,
    undo_card: false,
    ran: { share: runs.share, invite: runs.invite },
  },
  {
    action: 'export summary (device share sheet)',
    talk_tool: talkHas('walk_summary') ? 'walk_summary save:true' : 'none',
    confirm: 'none — save:true opens the share sheet at once',
    person_yes: false,
    undo_card: false,
    ran: { saveFlag, content: runs.walk_save.content },
  },
];

const json = {
  ran: new Date().toISOString(),
  spend_usd: 0,
  local_stack: 'down',
  issue_2184: {
    still_true: gone && stillThere === true && runs.delete_no_confirm.content.includes('Not deleted'),
    extra_tools_run_without_markup_open: true,
    markupOpenInTurn_empty: markupNotOpened,
    markupOpenInTurn_after_open: markupOpened,
  },
  tool_lists: {
    talk_bare: talkBare,
    talk_markup_closed: talkClosed,
    talk_markup_open: talkOpen,
    webmcp_only: webmcp.filter((n) => !talkOpen.includes(n)),
  },
  table,
  patches,
};

writeFileSync(join(outDir, 'watch3-permissions.json'), `${JSON.stringify(json, null, 2)}\n`);

const md = [
  '# Watch 3 probe 5 — Talk tool permissions vs #2184',
  '',
  'Spend **$0**. No live model. Drove `createSurveyAgentToolbox` + `buildAnnotationTools` with a fake drawing. Local stack down.',
  '',
  '## What Talk can do without a person tapping Yes',
  '',
  '| action | in Talk? | confirm | person Yes card | Undo card |',
  '| --- | --- | --- | --- | --- |',
  `| Delete Survey marker | **no** (WebMCP only) | model \`confirm\` on WebMCP | no | n/a |`,
  `| Delete annotation | markup tools, but extraTools always bound | model \`confirm: true\` | **no** | no (string only) |`,
  `| Rename item | **always** | **none** | no | **${runs.rename.hasChange ? 'yes' : 'no'}** |`,
  `| Move item | **always** | **none** | no | **${runs.move.hasChange ? 'yes' : 'no'}** |`,
  `| Share / invite a person | **no tool** | — | — | — |`,
  `| Export summary | \`walk_summary save:true\` | none | no | n/a |`,
  '',
  `Drove it: rename wrote \`${renamedTo}\`. Move wrote page ${movedTo.page}. \`delete_annotation\` without confirm: kept (${stillThere}). With \`confirm: true\`: deleted (${gone}) even though this turn never called \`open_markup_tools\`. \`delete_marker\` / \`share_document\` / \`invite_collaborator\`: unknown tool.`,
  '',
  '## Cross-check #2184',
  '',
  `- Server tool list hides markup until \`open_markup_tools\` (\`markupOpenInTurn\` on a user-only turn=${markupNotOpened}, after open=${markupOpened}).`,
  '- Client still binds every annotation executor when the flag is on (`extraTools: annotations ? buildAnnotationTools(...) : []`).',
  '- \`confirm\` is still a boolean the model sets. No Yes card. **#2184 still true.**',
  '- System prompt still: “When they tell you to do something, do it; don\'t ask to confirm.”',
  '',
  '## New vs #2184',
  '',
  '`rename_item` and `move_item` are always in the Talk list. They call `patchItem` with **no confirm and no `change` object**, so chat Undo does not cover them (unlike `set_answers`, #2215). Share of the drawing / an invite is not a Talk tool. `walk_summary save:true` can open the device share sheet for the **summary text**, not a collaborator invite.',
  '',
  'Walkthru Summary / Transcribe have no delete, rename, move, or share tools.',
].join('\n');

writeFileSync(join(outDir, 'watch3-permissions.md'), `${md}\n`);

const html = `<!doctype html><meta charset="utf-8">
<title>Watch 3 Talk permissions</title>
<style>
  body { font: 15px/1.45 ui-sans-serif, system-ui; background: #111; color: #eee; padding: 24px; }
  table { border-collapse: collapse; margin: 12px 0 20px; }
  th, td { border: 1px solid #444; padding: 6px 10px; }
  th { background: #222; }
  .ok { color: #7dce7d; }
  .bad { color: #ff6b8a; }
  h1 { font-size: 20px; }
</style>
<h1>Talk permissions — delete / rename / move / share</h1>
<p>Watch 3 probe 5 vs #2184. Spend $0. Fake toolbox. No live model.</p>
<table>
  <tr><th>action</th><th>in Talk</th><th>confirm</th><th>Undo</th></tr>
  <tr><td>Delete marker</td><td class="ok">not in Talk</td><td>WebMCP model flag</td><td>—</td></tr>
  <tr><td>Delete annotation</td><td class="bad">extraTools always bound</td><td class="bad">model confirm:true (#2184)</td><td class="bad">none</td></tr>
  <tr><td>Rename item</td><td class="bad">always</td><td class="bad">none</td><td class="bad">${runs.rename.hasChange ? 'yes' : 'none'}</td></tr>
  <tr><td>Move item</td><td class="bad">always</td><td class="bad">none</td><td class="bad">${runs.move.hasChange ? 'yes' : 'none'}</td></tr>
  <tr><td>Share / invite</td><td class="ok">no tool</td><td>—</td><td>—</td></tr>
  <tr><td>Summary save:true</td><td>device share sheet</td><td class="bad">none</td><td>—</td></tr>
</table>
<p>rename → ${renamedTo}. delete without confirm kept=${stillThere}. confirm:true deleted=${gone}.</p>
`;
writeFileSync(join(outDir, 'watch3-permissions.html'), html);
console.log(md);
console.log('\nrename', runs.rename);
console.log('move', runs.move);
console.log('delete', { stillThere, gone, no: runs.delete_no_confirm.content, yes: runs.delete_confirm.content });
console.log('unknown', { marker: runs.delete_marker_talk.content, share: runs.share.content });
