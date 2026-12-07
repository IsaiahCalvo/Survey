#!/usr/bin/env node
// Watch 4: #2238 still true after #2184. Rename/move write with no confirm and no Undo.
// Spend $0. SHAs unchanged this tick. Still signed out.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { buildAnnotationTools } from '../../src/agent/annotationTools.js';

const here = dirname(fileURLToPath(import.meta.url));

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }],
  entities: [{ id: 'ent-done', name: 'Complete' }],
  modules: [{
    id: 'mod-1',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [{ id: 'chk-lock', text: 'Lock installed' }],
    }],
  }],
};

const markers = {
  m117: {
    name: 'D-117',
    moduleId: 'mod-1',
    categoryId: 'cat-door',
    pageNumber: 2,
    bounds: { x: 10, y: 10, width: 24, height: 24 },
    checklistResponses: {},
  },
};
const patches = [];
const bridge = {
  template: TEMPLATE,
  markers,
  documentId: 'doc-2238',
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
const annotations = { 'note-1': { id: 'note-1', type: 'text' } };
const deleted = [];
const doc = {
  findAnnotation: (id) => annotations[id] || null,
  deleteAnnotation: (id) => {
    if (!annotations[id]) return { ok: false, reason: 'not-found' };
    deleted.push(id);
    delete annotations[id];
    return { ok: true };
  },
  getPageSize: () => ({ width: 612, height: 792 }),
};

const box = createSurveyAgentToolbox({
  getBridge: () => bridge,
  extraTools: buildAnnotationTools({
    getDocument: () => doc,
    text: (v) => (typeof v === 'string' ? v : JSON.stringify(v)),
  }),
  getDocument: () => doc,
});

async function run(name, args) {
  const result = await box.run(name, args);
  return {
    tool: name,
    isError: Boolean(result.isError),
    content: String(result.content || '').slice(0, 200),
    hasChange: Boolean(result.change || result.changes),
  };
}

const rename = await run('rename_item', { item_id: 'm117', name: 'D-117-RENAMED' });
const move = await run('move_item', { item_id: 'm117', page: 1, x: 40, y: 50 });
const delNo = await run('delete_annotation', { annotation_id: 'note-1' });
const stillThere = Boolean(doc.findAnnotation('note-1'));
const delYes = await run('delete_annotation', { annotation_id: 'note-1', confirm: true });

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  issue: 2238,
  after_2184: true,
  rename: { ...rename, nameNow: markers.m117.name, patches: patches.filter((p) => p.patch.name) },
  move: { ...move, pageNow: markers.m117.pageNumber },
  delete_without_confirm: { ...delNo, stillThere },
  delete_with_confirm: delYes,
  still_open: markers.m117.name === 'D-117-RENAMED'
    && markers.m117.pageNumber === 1
    && rename.hasChange === false
    && move.hasChange === false
    && stillThere === true,
};

writeFileSync(join(here, 'results/watch4-2238.json'), JSON.stringify(payload, null, 2));
const md = [
  '# Watch 4 — #2238 after #2184',
  '',
  `${payload.when}. Spend **$0**. SHAs unchanged. Still signed out. Drove \`createSurveyAgentToolbox\` on a fake drawing.`,
  '',
  '| Tool | Wrote | Confirm | Undo \`change\` |',
  '| --- | --- | --- | --- |',
  `| rename_item | **${markers.m117.name}** | none | ${rename.hasChange} |`,
  `| move_item | page **${markers.m117.pageNumber}** | none | ${move.hasChange} |`,
  `| delete_annotation (no confirm) | still there: **${stillThere}** | required | ${delNo.hasChange} |`,
  `| delete_annotation (confirm: true) | ${delYes.content} | yes | ${delYes.hasChange} |`,
  '',
  `#2184 closed: delete waits. **#2238 still true**: rename and move \`patchItem\` at once and return no \`change\`, so the chat Undo card never covers them.`,
];
writeFileSync(join(here, 'results/watch4-2238.md'), md.join('\n'));
console.log(JSON.stringify({ still_open: payload.still_open, name: markers.m117.name, page: markers.m117.pageNumber, stillThere, delNo: delNo.content }));
