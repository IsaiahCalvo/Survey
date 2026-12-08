// #2309: on Free, Add walk tried to save the template for a kept Category
// link, failed, and showed a red "Saving templates needs the Pro plan"
// toast, after the dialog had promised the link would be saved. Like the
// agent's offer (#2287), the walk now knows the plan before it tries: no
// template save on Free, the link is used for this walk only, and the dialog
// says so before Add walk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveCategoryLinks } from '../src/suite/categoryLinks.js';
import { planEditsTemplates } from '../src/utils/templatePlan.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const template = {
  id: 't1',
  modules: [{ id: 'm1', categories: [
    { id: 'c-cam', name: 'Camera', libraryEntryId: 'e-cam' },
    { id: 'c-door', name: 'Door', libraryEntryId: null },
  ] }],
};
const doorLink = { nodeTypeId: 'nt-door', nodeTypeName: 'Door', categoryId: 'c-door', categoryName: 'Door' };
const camLink = { nodeTypeId: 'nt-cam', nodeTypeName: 'Camera', categoryId: 'c-cam', categoryName: 'Camera' };

function run(canSaveTemplates, links) {
  const calls = [];
  const linked = [{ ...template, modules: [{ id: 'm1', categories: template.modules[0].categories.map((c) => ({ ...c, libraryEntryId: c.libraryEntryId || `e-${c.id}` })) }] }];
  return saveCategoryLinks({
    links,
    templates: [template],
    templateId: 't1',
    moduleId: 'm1',
    linkTemplates: async () => { calls.push('link'); return linked; },
    saveTemplates: async () => { calls.push('save'); throw new Error('Saving templates needs the Pro plan.'); },
    flushLibrary: async () => { calls.push('flush'); },
    entryOnServer: () => true,
    setNodeTypeEntry: async (id, entry) => { calls.push(`set ${id} ${entry}`); return { data: [{ id }], error: null }; },
    ...(canSaveTemplates === undefined ? {} : { canSaveTemplates }),
  }).then((out) => ({ out, calls }));
}

test('Free: no template save is tried; the link is used for this walk only, with the plan as the reason', async () => {
  const { out, calls } = await run(false, [doorLink]);
  assert.equal(calls.includes('link'), false);
  assert.equal(calls.includes('save'), false);
  assert.deepEqual(out.saved, []);
  assert.deepEqual(out.notSaved, [{ link: doorLink, reason: 'saving it needs the Pro plan' }]);
});

test('Free: a link whose Category is already in the library is still saved (no template change)', async () => {
  const { out, calls } = await run(false, [camLink, doorLink]);
  assert.equal(calls.includes('save'), false);
  assert.deepEqual(out.saved.map((l) => l.libraryEntryId), ['e-cam']);
  assert.deepEqual(out.notSaved.map((n) => n.reason), ['saving it needs the Pro plan']);
});

test('a plan with templates still saves the template as before (the default)', async () => {
  const { calls } = await run(undefined, [doorLink]);
  assert.deepEqual(calls.slice(0, 2), ['link', 'save']);
});

test('which plans save templates', () => {
  assert.equal(planEditsTemplates('free'), false);
  assert.equal(planEditsTemplates(undefined), false);
  for (const tier of ['pro', 'enterprise', 'developer']) assert.equal(planEditsTemplates(tier), true);
});

test('wiring: the walk hand-off passes the plan to the save and to the dialog', () => {
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /canSaveTemplates: planEditsTemplates\(subscriptionTier\)/);
  assert.match(dash, /canSaveTemplates=\{planEditsTemplates\(subscriptionTier\)\}/);
  const dialog = read('src/home/WalkthruHandoffDialog.jsx');
  // The note tells the truth before Add walk, and Add to this Module (a
  // template save) is not offered on Free.
  assert.match(dialog, /This plan uses the links you keep for this walk only\. Saving them for the next walk needs the Pro plan\./);
  assert.match(dialog, /onAddCategory && canSaveTemplates && picks\[row\.nodeTypeId\] == null/);
});

// Tester round 1 on PR 2310: entryOnServer reads the library's server rows,
// which load only once the library is ready, and the only wait was inside
// linkTemplates, which Free skips. So Camera, already in the library, read
// "offline" on Free. Every path now waits for libraryReady first.
test('Free: the save waits for the library before it checks a link is on the server', async () => {
  let ready = false;
  const calls = [];
  const out = await saveCategoryLinks({
    links: [camLink],
    templates: [template],
    templateId: 't1',
    moduleId: 'm1',
    linkTemplates: async () => { calls.push('link'); return [template]; },
    saveTemplates: async () => { calls.push('save'); },
    flushLibrary: async () => {},
    libraryReady: async () => { await new Promise((r) => setTimeout(r, 5)); ready = true; },
    entryOnServer: () => ready,
    setNodeTypeEntry: async (id) => { calls.push(`set ${id}`); return { data: [{ id }], error: null }; },
    canSaveTemplates: false,
  });
  assert.deepEqual(out.saved.map((l) => l.libraryEntryId), ['e-cam']);
  assert.deepEqual(out.notSaved, []);
  assert.deepEqual(calls, ['set nt-cam']);
});

test('wiring: the walk hand-off passes the 3 s capped library wait to the save', () => {
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /const libraryReady = \(\) => Promise\.race\(\[store\.ready\(\), new Promise\(\(resolve\) => \{ setTimeout\(resolve, 3000\); \}\)\]\);/);
  assert.match(dash, /\n\s+libraryReady,\n/);
});
