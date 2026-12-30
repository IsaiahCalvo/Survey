// KAL-1001: Home works the same as Walkthru's and Plot's. One row menu order,
// a search in Move or Copy, the project by a walk's name in New / Import, and
// a right click that means the same thing as More.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nameWalkProjects } from '../src/suite/projectWalks.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const LEDGER = read('home/DocumentsLedger.jsx');
const TREE = read('home/ProjectsFolderTree.jsx');
const BULK = read('home/BulkModals.jsx');

// PDF tools is Survey's own row and sits after Paste.
const ORDER = [
  'Open', 'Rename', 'Edit details…', 'Duplicate', 'Copy', 'Paste', 'PDF tools…', 'Export PDF',
  'Send to Walkthru', 'Send to Plot', 'Invite people or copy link…', 'Move to project…', 'Copy to project…', 'Delete',
];

function labelsIn(source, from) {
  const menu = source.slice(source.indexOf(from));
  return [...menu.matchAll(/label: '([^']+)'/g)].map((m) => m[1]).filter((label) => ORDER.includes(label));
}

test('a Documents row and a project page row list the same things in the same order', () => {
  const single = labelsIn(LEDGER, '...(onOpenDocument ? [{ label: \'Open\'');
  assert.deepEqual(single.slice(0, ORDER.length), ORDER);
  const project = labelsIn(TREE, "...(onOpenDocument ? [{ label: 'Open', onClick: () => onOpenDocument(f) }]");
  assert.deepEqual(project.slice(0, ORDER.length - 1), ORDER.filter((label) => label !== 'Edit details…'));
});

test('Move or Copy has a project search, and says so when nothing matches', () => {
  assert.match(BULK, /role="searchbox"[\s\S]{0,160}placeholder="Search projects"/);
  assert.match(BULK, /No projects match\./);
});

const client = (answer) => ({ from: (table) => ({ select: async () => { assert.equal(table, 'project_walkthroughs'); return answer(); } }) });
const WALKS = [{ id: 'w1', name: 'North' }, { id: 'w2', name: 'South' }];
const PROJECTS = [{ id: 'p1', name: 'Tower' }, { id: 'p2', name: 'Annex' }];

test('a walk in New / Import names the projects it is in, and only ones on screen', async () => {
  const rows = await nameWalkProjects(client(() => ({ data: [
    { project_id: 'p1', walkthrough_id: 'w1' },
    { project_id: 'p2', walkthrough_id: 'w1' },
    { project_id: 'hidden', walkthrough_id: 'w2' },
  ] })), WALKS, PROJECTS);
  assert.deepEqual(rows.map((row) => row.projectName), ['Tower, Annex', undefined]);
});

test('no projects, a refusal or no connection still lists the walks', async () => {
  assert.equal(await nameWalkProjects(null, WALKS, []), WALKS);
  assert.deepEqual(await nameWalkProjects(client(() => ({ data: null, error: { message: 'no' } })), WALKS, PROJECTS), WALKS);
  assert.deepEqual(await nameWalkProjects(client(() => { throw new Error('offline'); }), WALKS, PROJECTS), WALKS);
});
