// KAL-925: four tester reports from Grok.
//   #2461 Create project took a text file renamed .pdf and a locked PDF, and
//         dropped a 0-byte file without a word.
//   #2487 A project name over 255 characters showed the raw database error.
//   #2488 Restore from Archive brought back a second project with a name in use.
//   #2486 New / Import listed Walkthru walks that are in Walkthru's Archive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  EMPTY_PDF_ERROR,
  LOCKED_PDF_ERROR,
  NOT_PDF_ERROR,
  UNREADABLE_PDF_ERROR,
  checkPickedPdf,
  checkPickedPdfs,
  createProjectOutcomeNote,
  hasPdfHeader,
  makeAliasSaver,
  refusedFilesMessage,
} from '../src/home/pdfPickCheck.js';
import {
  PROJECT_NAME_MAX,
  cleanProjectName,
  freeCopyName,
  freeProjectName,
  isNameTooLongError,
  projectNameProblem,
  projectNameTaken,
  projectNameWithSuffix,
  renameRestoredProjectIfTaken,
  restoredRenameNote,
  archiveTrouble,
  undoRestoreToast,
} from '../src/home/projectNameRules.js';
import { runArchiveBulk } from '../src/services/archiveBulk.js';
import { buildBulkOutcomeMessage, normalizeBulkResult } from '../src/home/archiveScreenModel.js';
import { listWalks } from '../src/suite/walkthruHandoffRun.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const enc = (text) => new TextEncoder().encode(text);
const file = (name, bytes, type = 'application/pdf') => ({ name, type, size: bytes.length, bytes });
const readers = (countPages) => ({ readBytes: async (f) => f.bytes, countPages });

/* ---- #2461: the pick check --------------------------------------------- */

test('#2461: a PDF header is found in the first 1024 bytes only', () => {
  assert.equal(hasPdfHeader(enc('%PDF-1.7\n...')), true);
  assert.equal(hasPdfHeader(enc(`${' '.repeat(100)}%PDF-1.4`)), true);
  assert.equal(hasPdfHeader(enc(`${' '.repeat(1100)}%PDF-1.4`)), false);
  assert.equal(hasPdfHeader(enc('Just some notes, renamed to .pdf')), false);
  assert.equal(hasPdfHeader(new Uint8Array(0)), false);
});

test('#2461: empty, not-a-PDF, locked and unreadable files are refused with a reason', async () => {
  const neverParsed = async () => { throw new Error('must not parse'); };
  assert.deepEqual(await checkPickedPdf(file('empty.pdf', new Uint8Array(0)), readers(neverParsed)), { ok: false, error: EMPTY_PDF_ERROR });
  assert.deepEqual(await checkPickedPdf(file('notes.pdf', enc('plain text')), readers(neverParsed)), { ok: false, error: NOT_PDF_ERROR });
  assert.deepEqual(await checkPickedPdf(file('list.txt', enc('%PDF-1.4'), 'text/plain'), readers(neverParsed)), { ok: false, error: NOT_PDF_ERROR });

  const locked = async () => { const e = new Error('No password given'); e.name = 'PasswordException'; throw e; };
  assert.deepEqual(await checkPickedPdf(file('locked.pdf', enc('%PDF-1.7 encrypted')), readers(locked)), { ok: false, error: LOCKED_PDF_ERROR });

  const broken = async () => { throw new Error('Invalid PDF structure.'); };
  assert.deepEqual(await checkPickedPdf(file('broken.pdf', enc('%PDF-1.4 cut short')), readers(broken)), { ok: false, error: UNREADABLE_PDF_ERROR });
  assert.deepEqual(await checkPickedPdf(file('nopages.pdf', enc('%PDF-1.4')), readers(async () => null)), { ok: false, error: UNREADABLE_PDF_ERROR });

  assert.deepEqual(await checkPickedPdf(file('plan.pdf', enc('%PDF-1.4 two pages')), readers(async () => 2)), { ok: true, pageCount: 2 });
});

test('#2461: the dialog names every file it did not add', async () => {
  const picked = [
    file('Plan.pdf', enc('%PDF-1.4 ok')),
    file('Fake.pdf', enc('hello')),
    file('Zero.pdf', new Uint8Array(0)),
  ];
  const { accepted, refused } = await checkPickedPdfs(picked, readers(async () => 2));
  assert.deepEqual(accepted.map((entry) => [entry.file.name, entry.pageCount]), [['Plan.pdf', 2]]);
  assert.equal(refusedFilesMessage(refused),
    `2 files were not added:\n• Fake.pdf: ${NOT_PDF_ERROR}\n• Zero.pdf: ${EMPTY_PDF_ERROR}`);
  assert.equal(refusedFilesMessage(refused.slice(1)), `“Zero.pdf” was not added. ${EMPTY_PDF_ERROR}`);
  assert.equal(refusedFilesMessage([]), '');
});

test('#2461: after Create, failed uploads and identical files are said out loud', () => {
  assert.equal(createProjectOutcomeNote({}), '');
  assert.equal(
    createProjectOutcomeNote({ merged: [{ name: 'Chain Plan.pdf', into: 'Chain.pdf' }] }),
    '“Chain Plan.pdf” is identical to “Chain.pdf”, so it was kept as an extra name of that file.',
  );
  assert.equal(
    createProjectOutcomeNote({ failed: [{ fileName: 'a.pdf' }, { fileName: 'b.pdf' }] }),
    '2 files could not be uploaded: a.pdf, b.pdf.',
  );
});

test('#2461: Create project runs every picked file through the check', () => {
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /onFilesChange=\{\(files\) => \{ void addProjectFiles\(files\); \}\}/);
  assert.match(dash, /checking=\{projectFilesChecking > 0\}/);
  assert.match(dash, /const \{ accepted, refused \} = await checkPickedPdfs\(files,/);
  assert.match(dash, /if \(refused\.length\) setDashboardError\(refusedFilesMessage\(refused\)\);/);
  // The old filter that let any ".pdf" name through is gone.
  assert.doesNotMatch(dash, /onFilesChange=\{\(files\) => setProjectFiles/);
  assert.match(dash, /const createNote = \[outcome\.keptHere && KEPT_HERE, createProjectOutcomeNote\(outcome\)\]/);
  // The "kept as an extra name" line only when that name was really saved.
  assert.match(dash, /const saveAlias = makeAliasSaver\(updateSupabaseDocument,/);
  assert.match(dash, /'name_aliases' in doc && await saveAlias\(doc, name\)\);/);
  assert.match(dash, /const mergedInto = aliasSaved && doc\.id !== newDocId \? doc\.name : null;/);
  // Closing the dialog drops a pick check still running, and its refusal text.
  assert.match(dash, /const handleCancelCreateProject = \(\) => \{[\s\S]{0,300}projectPickSessionRef\.current \+= 1;\n\s*setProjectFilesChecking\(0\);\n\s*setDashboardError\(''\);\n\s*setIsProjectModalOpen\(false\);/);
  const modal = read('src/home/CreateProjectModal.jsx');
  assert.match(modal, /const canSubmit = !!name\.trim\(\) && !busy && !checking;/);
});

test('#2461 review: extra names saved side by side all stay, and a failed write is not reported', async () => {
  const writes = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const update = async (id, patch) => { await gate; writes.push([id, patch.name_aliases]); };
  const save = makeAliasSaver(update);
  const row = { id: 'd1', name: 'Chain.pdf', name_aliases: [] };
  // Three uploads got the same row back at once, each with an empty list.
  const pending = [save({ ...row }, 'B.pdf'), save({ ...row }, 'C.pdf'), save({ ...row }, 'B.pdf')];
  release();
  assert.deepEqual(await Promise.all(pending), [true, true, true]);
  assert.deepEqual(writes, [['d1', ['B.pdf']], ['d1', ['B.pdf', 'C.pdf']]]);

  const errors = [];
  const failing = makeAliasSaver(async () => { throw new Error('offline'); }, (error, name) => errors.push([error.message, name]));
  assert.equal(await failing(row, 'D.pdf'), false);
  assert.deepEqual(errors, [['offline', 'D.pdf']]);
  // A name already on the row needs no write.
  assert.equal(await failing({ ...row, name_aliases: ['E.pdf'] }, 'E.pdf'), true);
});

/* ---- #2487: the name's length ------------------------------------------ */

test('#2487: names up to 255 characters are fine; longer ones get plain words', () => {
  assert.equal(PROJECT_NAME_MAX, 255);
  assert.equal(projectNameProblem('x'.repeat(255)), null);
  assert.equal(projectNameProblem(`Chain-1210-G ${'L'.repeat(243)}`), 'Project names can be up to 255 characters. This one has 256.');
  assert.equal(projectNameProblem('   '), 'Please enter a project name.');
  assert.doesNotMatch(projectNameProblem('x'.repeat(300)), /connection|varying/i);
  // A rename follows the same rule as Create: never another project's name.
  const rows = [{ id: 'a', name: 'Oak Street' }, { id: 'b', name: 'Elm' }];
  assert.equal(projectNameTaken(' oak  street ', rows, 'b'), true);
  assert.equal(projectNameTaken('OAK STREET', rows, 'a'), false, 'its own name');
  assert.equal(projectNameTaken('Pine', rows, 'a'), false);
  assert.equal(projectNameTaken('', [{ id: 'c', name: '' }], 'a'), false);
});

test('#2487: the database\'s own length error is recognised', () => {
  assert.equal(isNameTooLongError({ code: '22001', message: 'value too long for type character varying(255)' }), true);
  assert.equal(isNameTooLongError({ originalError: { message: 'value too long for type character varying(255)' } }), true);
  assert.equal(isNameTooLongError({ code: '23505' }), false);
});

test('#2487: a suffix never pushes a name past 255', () => {
  const copy = projectNameWithSuffix('x'.repeat(255), ' (copy)');
  assert.equal(copy.length, 255);
  assert.ok(copy.endsWith(' (copy)'));
  assert.equal(projectNameWithSuffix('Site', ' (copy)'), 'Site (copy)');
});

test('#2487: every place a project is made or renamed keeps the limit', () => {
  assert.match(read('src/home/CreateProjectModal.jsx'), /maxLength=\{PROJECT_NAME_MAX\}/);
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /maxLength: PROJECT_NAME_MAX,/);
  assert.match(tree, /defaultValue=\{open\.name\}\n\s*maxLength=\{PROJECT_NAME_MAX\}/);
  assert.match(tree, /maxLength=\{renameTarget\?\.kind === 'file' \? DOCUMENT_NAME_MAX : PROJECT_NAME_MAX\}/);
  assert.match(read('src/home/BulkModals.jsx'), /maxLength=\{maxLength\}/);
  assert.match(read('src/projectAccess/projectAccess.js'), /export const NAME_MAX = PROJECT_NAME_MAX;/);
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /const nameProblem = projectNameProblem\(projectName\);/);
  assert.match(dash, /if \(isNameTooLongError\(err\)\) \{\n\s*setDashboardError\(PROJECT_NAME_TOO_LONG\);/);
  assert.match(dash, /const hubRenameProject = async[\s\S]{0,600}projectNameProblem\(name\)/);
  assert.match(dash, /const takenNames = \[\.\.\.latestProjects, \.\.\.projects\]\.map/);
  assert.match(dash, /const copyName = freeCopyName\(source\.name \|\| 'Untitled Project', takenNames\);\n\s*takenNames\.push\(copyName\);/);
});

test('#2487 review: a copy of a long name never takes a name already in use', () => {
  assert.equal(freeCopyName('Site', []), 'Site (copy)');
  assert.equal(freeCopyName('Site', ['site (COPY)']), 'Site (copy 2)');
  assert.equal(freeCopyName('Site', ['Site (copy)', 'Site (copy 2)']), 'Site (copy 3)');
  // Two long names that share their first 248 characters.
  const a = `${'L'.repeat(250)} A`;
  const b = `${'L'.repeat(250)} B`;
  const first = freeCopyName(a, [a, b]);
  const second = freeCopyName(b, [a, b, first]);
  assert.equal(first.length, 255);
  assert.notEqual(second, first);
  assert.ok(second.length <= 255 && second.endsWith(' (copy 2)'));
  // A 255-character name that already ends in " (copy)".
  const full = projectNameWithSuffix('x'.repeat(255), ' (copy)');
  const again = freeCopyName(full, [full]);
  assert.notEqual(again, full);
  assert.ok(again.length <= 255 && again.endsWith(' (copy 2)'));
});

/* ---- #2488: restore with a name in use --------------------------------- */

test('#2488: a name in use gets the first free "(2)", by the same rule as Create', () => {
  assert.equal(cleanProjectName('  Chain-1210-G   Trim '), 'Chain-1210-G Trim');
  assert.equal(freeProjectName('Site', ['Other']), 'Site');
  assert.equal(freeProjectName('Site', ['site']), 'Site (2)');
  assert.equal(freeProjectName('Site', ['SITE', 'Site (2)', 'site  (3)']), 'Site (4)');
  assert.equal(freeProjectName('x'.repeat(255), ['x'.repeat(255)]).length, 255);
});

function fakeClient({ restored, owned = [], sharedIds = [], shared = [], renameRows = [{ id: 'p1' }] }) {
  const calls = { updates: [] };
  const builder = (table) => {
    const state = { table, filters: [], update: null };
    const api = {
      select() { return api; },
      eq(col, val) { state.filters.push(['eq', col, val]); return api; },
      neq(col, val) { state.filters.push(['neq', col, val]); return api; },
      is(col, val) { state.filters.push(['is', col, val]); return api; },
      in(col, val) { state.filters.push(['in', col, val]); return api; },
      update(patch) { state.update = patch; return api; },
      maybeSingle() { return Promise.resolve({ data: restored, error: null }); },
      then(resolve, reject) {
        let data;
        if (state.update) { calls.updates.push({ patch: state.update, filters: state.filters }); data = renameRows; }
        else if (table === 'project_collaborators') data = sharedIds.map((project_id) => ({ project_id }));
        else if (state.filters.some(([op]) => op === 'in')) data = shared;
        else data = owned;
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return api;
  };
  return { calls, from: builder };
}

test('#2488: a restored project whose name is in use comes back as "Name (2)"', async () => {
  const client = fakeClient({
    restored: { id: 'p1', name: 'Chain-1210-E Offline', user_id: 'u1' },
    owned: [{ id: 'p2', name: 'chain-1210-e offline' }],
  });
  const renamed = await renameRestoredProjectIfTaken(client, 'p1');
  assert.deepEqual(renamed, { from: 'Chain-1210-E Offline', to: 'Chain-1210-E Offline (2)' });
  assert.equal(client.calls.updates.length, 1);
  assert.equal(client.calls.updates[0].patch.name, 'Chain-1210-E Offline (2)');
  // Only if the row still has the name it was restored with.
  assert.deepEqual(client.calls.updates[0].filters, [['eq', 'id', 'p1'], ['eq', 'name', 'Chain-1210-E Offline']]);
  assert.equal(restoredRenameNote(renamed),
    '“Chain-1210-E Offline” was restored as “Chain-1210-E Offline (2)” because a project with that name already exists.');
});

test('#2488: a shared project with the name counts too; a free name is left alone', async () => {
  const sharedClash = fakeClient({
    restored: { id: 'p1', name: 'Atrium', user_id: 'u1' },
    sharedIds: ['p9'],
    shared: [{ id: 'p9', name: 'Atrium' }],
  });
  assert.deepEqual(await renameRestoredProjectIfTaken(sharedClash, 'p1'), { from: 'Atrium', to: 'Atrium (2)' });

  const free = fakeClient({ restored: { id: 'p1', name: 'Atrium', user_id: 'u1' }, owned: [{ id: 'p2', name: 'Lobby' }] });
  assert.equal(await renameRestoredProjectIfTaken(free, 'p1'), null);
  assert.equal(free.calls.updates.length, 0);

  // A rename the database did not take is not reported as done.
  const refused = fakeClient({ restored: { id: 'p1', name: 'Atrium', user_id: 'u1' }, owned: [{ id: 'p2', name: 'Atrium' }], renameRows: [] });
  assert.equal(await renameRestoredProjectIfTaken(refused, 'p1'), null);
});

test('#2488: the Archive toast says the restored project took a new name', async () => {
  const note = '“Site” was restored as “Site (2)” because a project with that name already exists.';
  const result = await runArchiveBulk(
    [{ type: 'project', id: 'p1', name: 'Site' }, { type: 'document', id: 'd1', name: 'Plan' }],
    { project: async () => ({ success: true, note }), document: async () => ({ success: true }) },
    'restored',
  );
  assert.deepEqual(result.notes, [note]);
  const normalized = normalizeBulkResult(result, []);
  assert.deepEqual(normalized.notes, [note]);
  assert.deepEqual(buildBulkOutcomeMessage('restore', normalized), { message: `Restored 2 items. ${note}`, type: 'success' });
  // No note, no change to the old shape.
  assert.deepEqual(await runArchiveBulk([{ type: 'document', id: 'd1', name: 'Plan' }], { document: async () => ({ success: true }) }, 'restored'),
    { succeeded: [{ type: 'document', id: 'd1', name: 'Plan' }], failed: [] });
});

test('#2488 review: Undo still says a project came back under a new name when another item failed', () => {
  const note = '“Site” was restored as “Site (2)” because a project with that name already exists.';
  assert.deepEqual(undoRestoreToast({ failed: [{ error: 'Could not restore Plan.' }], notes: [note] }),
    { message: `Could not restore Plan. ${note}`, type: 'error' });
  assert.deepEqual(undoRestoreToast({ failed: [], notes: [note] }), { message: note, type: 'info' });
  assert.deepEqual(undoRestoreToast({ failed: [{ error: 'Could not restore Plan.' }] }), { message: 'Could not restore Plan.', type: 'error' });
  assert.equal(undoRestoreToast({ failed: [], notes: [] }), null);
  assert.match(read('src/Dashboard.jsx'), /const undoToast = undoRestoreToast\(\{ failed, notes \}\);/);
});

test('KAL-1018: a failed Archive or Undo names what failed, then why', () => {
  const why = 'The problem is on our side, not yours. Try again in a minute.';
  const lobby = { item: { name: 'Lobby' }, error: why };
  assert.equal(archiveTrouble([lobby], { many: 'templates' }), `Couldn’t archive Lobby. ${why}`);
  assert.equal(archiveTrouble([lobby, lobby], { undo: true, many: 'templates' }), `Couldn’t restore 2 templates including Lobby. ${why}`);
  assert.equal(archiveTrouble([{ item: { name: 'Lobby' }, error: 'Lobby could not be archived.' }]), 'Lobby could not be archived.');
  assert.equal(archiveTrouble([]), '');
  assert.doesNotMatch(read('src/Dashboard.jsx'), /showToast\(failed\[0\]\.error/);
});

test('#2488: restoreProject runs the name check after the restore', () => {
  const src = read('src/services/projectArchiveService.js');
  assert.match(src, /const result = await callArchiveRpc\('restore_project', \{ p_project_id: projectId \}\);\n\s*if \(!result\.success\) return result;/);
  assert.match(src, /const renamed = await renameRestoredProjectIfTaken\(supabase, projectId\);/);
});

/* ---- #2486: archived walks ---------------------------------------------- */

test('#2486: New / Import leaves out walks in Walkthru\'s Archive', async () => {
  const filters = [];
  const query = {
    select() { return query; },
    is(col, val) { filters.push([col, val]); return query; },
    order() { return query; },
    limit() { return Promise.resolve({ data: [{ id: 'w1', name: 'Live walk' }], error: null }); },
  };
  const client = { schema: (name) => { assert.equal(name, 'walkthru'); return { from: (table) => { assert.equal(table, 'walkthroughs'); return query; } }; } };
  const walks = await listWalks(client);
  assert.deepEqual(walks, [{ id: 'w1', name: 'Live walk' }]);
  assert.deepEqual(filters, [['deleted_at', null], ['archived_at', null]]);
});

// KAL-1001 (E39): signed out, a damaged PDF left a row on Home and a tab that
// could not open. It is refused with Plot's words, and only for the file's own
// fault: a reader that would not load is no reason to turn a good file away.
test('a damaged PDF is refused on this device too, a reader that failed to load is not its fault', async () => {
  const { isDamagedPdfError } = await import('../src/home/pdfPickCheck.js');
  assert.equal(isDamagedPdfError(Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })), true);
  assert.equal(isDamagedPdfError(Object.assign(new Error('No password given'), { name: 'PasswordException' })), true);
  assert.equal(isDamagedPdfError(new Error('This PDF has no readable pages.')), true);
  assert.equal(isDamagedPdfError(new TypeError('Failed to fetch dynamically imported module')), false);
  assert.match(UNREADABLE_PDF_ERROR, /^Survey can’t read that PDF\. It may be damaged\. Open it in a PDF viewer, save it again, and try that copy\.$/);
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const open = dashboard.slice(dashboard.indexOf('const openOnDevice ='), dashboard.indexOf('const saveDeviceFile ='));
  assert.ok(open.indexOf("return 'refused'") > 0 && open.indexOf("return 'refused'") < open.indexOf('keepFileOnDevice(file,'), 'refused before anything is kept');
});
