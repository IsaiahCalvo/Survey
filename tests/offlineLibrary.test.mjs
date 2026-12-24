// Projects, documents and templates made or changed with no connection: they
// show at once, survive a restart, and reach the server once (KAL-997).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = {
  getItem: (k) => (kept.has(k) ? kept.get(k) : null),
  setItem: (k, v) => { if (globalThis.localStorage.full) throw new Error('QuotaExceeded'); kept.set(k, String(v)); },
  removeItem: (k) => kept.delete(k),
};
const lib = await import('../src/services/offlineLibrary.js');
const { sendOfflineLibrary } = await import('../src/services/offlineLibrarySender.js');
const { keepNewWork, joinSameFiles } = await import('../src/home/addOffline.js');

const ME = 'user-1';
const netError = () => new TypeError('Failed to fetch');
const uid = () => globalThis.crypto.randomUUID();

/* A tiny PostgREST: tables of rows, `fail(op, table, row)` to break a call. */
function server(tables = {}) {
  const db = { projects: [], documents: [], templates: [], ...tables };
  const state = { db, calls: [], before: null, after: null };
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 24) + (clock += 1000)).toISOString();
  for (const rows of Object.values(db)) for (const row of rows) row.updated_at ??= stamp();
  const from = (table) => {
    const filters = [];
    let op = 'select'; let payload = null;
    const run = async () => {
      state.calls.push(`${op} ${table}`);
      const lost = await state.before?.(op, table, payload);
      if (lost) return { data: null, error: lost };
      const hit = db[table].filter((row) => filters.every((f) => f(row)));
      let data = hit.map((row) => structuredClone(row));
      if (op === 'insert') {
        const clash = db[table].some((row) => row.id === payload.id || (table === 'documents' && payload.content_sha256
          && row.content_sha256 === payload.content_sha256 && (row.project_id ?? null) === (payload.project_id ?? null)));
        if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        const row = { user_archived_at: null, archived: false, ...structuredClone(payload), updated_at: stamp() };
        db[table].push(row);
        data = [structuredClone(row)];
      } else if (op === 'update') {
        hit.forEach((row) => Object.assign(row, structuredClone(payload), { updated_at: stamp() }));
        data = hit.map((row) => structuredClone(row));
      }
      const lostAnswer = await state.after?.(op, table, payload);
      return lostAnswer ? { data: null, error: lostAnswer } : { data, error: null };
    };
    const one = (strict) => run().then(({ data, error }) => (error ? { data: null, error }
      : data.length ? { data: data[0], error: null }
        : { data: null, error: strict ? { code: 'PGRST116', message: 'no rows' } : null }));
    const q = {
      select: () => q,
      insert: (row) => { op = 'insert'; payload = row; return q; },
      update: (patch) => { op = 'update'; payload = patch; return q; },
      eq: (k, v) => { filters.push((row) => row[k] === v); return q; },
      is: (k, v) => { filters.push((row) => (row[k] ?? null) === v); return q; },
      in: (k, v) => { filters.push((row) => v.includes(row[k])); return q; },
      order: () => q, limit: () => q,
      single: () => one(true), maybeSingle: () => one(false),
      then: (ok, no) => run().then(ok, no),
    };
    return q;
  };
  state.client = { from, auth: { getSession: async () => ({ data: { session: { user: { id: ME } } } }) } };
  return state;
}

function env(srv, extra = {}) {
  const bytes = new Map();
  const stored = new Map();
  const archived = [];
  return {
    client: srv.client, userId: ME, stored, archived, bytes,
    files: {
      put: async (u, id, b) => { bytes.set(id, b); }, read: async (u, id) => bytes.get(id) ?? null,
      remove: async (u, id) => { bytes.delete(id); }, ids: async () => [...bytes.keys()],
    },
    uploadPdf: async (path, b) => { stored.set(path, b); },
    removePdf: async (path) => { stored.delete(path); },
    archive: async ({ type, id }) => { archived.push(`${type} ${id}`); },
    keepCopy: async () => {}, hasMarks: () => false, provenance: () => ({}),
    ...extra,
  };
}
const nothingWaits = () => assert.equal(lib.isAnythingWaiting(ME), false);

beforeEach(() => { kept.clear(); globalThis.localStorage.full = false; });

const newProject = async (e, { name = 'Site', files = 1 } = {}) => {
  const project = { id: uid(), name };
  const items = Array.from({ length: files }, (_, i) => ({
    id: uid(), name: `Plan ${i + 1}.pdf`, bytes: new Uint8Array([i + 1]), sha: `sha-${project.id}-${i}`, pageCount: 2, projectId: project.id,
  }));
  await keepNewWork({ userId: ME, project, items, files: e.files });
  return { project, items };
};

test('a new project and its PDFs show at once and after a restart', async () => {
  const e = env(server());
  const { project, items } = await newProject(e, { files: 2 });
  const waiting = lib.readWaiting(ME);
  assert.deepEqual(lib.withWaitingProjects([], waiting).map((p) => p.name), ['Site']);
  assert.equal(lib.withWaitingDocuments([], waiting, project.id).length, 2);
  assert.equal(lib.withWaitingDocuments([], waiting, 'other').length, 0);
  assert.equal(lib.waitingDocumentByPath(ME, `${ME}/${items[0].id}.pdf`).id, items[0].id);
  assert.equal(lib.readWaiting('someone-else'), lib.NOTHING_WAITING);
});

test('no room on the device: nothing is half kept', async () => {
  const e = env(server());
  globalThis.localStorage.full = true;
  await assert.rejects(newProject(e), { code: 'NO_ROOM_HERE' });
  assert.equal(e.bytes.size, 0);
  nothingWaits();
});

test('it is sent once: project, file, row, then the device lets go', async () => {
  const srv = server(); const e = env(srv);
  const { project, items } = await newProject(e, { files: 2 });
  const { sent } = await sendOfflineLibrary(e);
  assert.equal(sent, true);
  assert.deepEqual(srv.db.projects.map((p) => [p.id, p.name, p.user_id]), [[project.id, 'Site', ME]]);
  assert.deepEqual(srv.db.documents.map((d) => d.id), items.map((i) => i.id));
  assert.ok(srv.db.documents.every((d) => d.project_id === project.id && !('waiting_to_send' in d)));
  assert.equal(e.stored.size, 2);
  assert.equal(e.bytes.size, 0);
  nothingWaits();
  await sendOfflineLibrary(e);
  assert.equal(srv.db.projects.length, 1);
});

test('an answer lost on the way back never makes a second copy', async () => {
  for (const table of ['projects', 'documents', 'templates']) {
    kept.clear();
    const srv = server(); const e = env(srv);
    await newProject(e);
    lib.queueTemplates(ME, [{ id: uid(), name: 'T', config: { name: 'T', modules: [] } }]);
    srv.after = (op, t) => (op === 'insert' && t === table ? netError() : null);
    await sendOfflineLibrary(e);
    assert.equal(lib.isAnythingWaiting(ME), true);
    srv.after = null;
    await sendOfflineLibrary(e);
    assert.deepEqual([srv.db.projects.length, srv.db.documents.length, srv.db.templates.length], [1, 1, 1], table);
    nothingWaits();
  }
});

test('a rename after such a lost answer still reaches the server', async () => {
  const srv = server(); const e = env(srv);
  const { project, items } = await newProject(e);
  srv.after = (op, t) => (op === 'insert' && t === 'projects' ? netError() : null);
  await sendOfflineLibrary(e);
  srv.after = null;
  lib.queueProjectRename(ME, { id: project.id, name: 'Tower', base: 'Site' });
  await sendOfflineLibrary(e);
  await sendOfflineLibrary(e);
  assert.equal(srv.db.projects[0].name, 'Tower');

  srv.after = (op, t) => (op === 'update' && t === 'documents' ? netError() : null);
  await e.files.put(ME, items[0].id, new Uint8Array([1]));
  nothingWaits();
});

test('a document renamed while its row was on the way keeps the new name', async () => {
  const srv = server(); const e = env(srv);
  const { items } = await newProject(e);
  srv.after = (op, t) => {
    if (op === 'insert' && t === 'documents') lib.patchWaitingDocument(ME, items[0].id, { name: 'New.pdf' });
    return null;
  };
  await sendOfflineLibrary(e);
  srv.after = null;
  assert.equal(srv.db.documents[0].name, 'Plan 1.pdf');
  // The first try of the change fails too: it must not be forgotten.
  srv.before = (op, t) => (op === 'update' && t === 'documents' ? netError() : null);
  await sendOfflineLibrary(e);
  srv.before = null;
  await sendOfflineLibrary(e);
  assert.equal(srv.db.documents[0].name, 'New.pdf');
  nothingWaits();
});

test('a name taken meanwhile gets a number, and the person hears it', async () => {
  const srv = server({ projects: [{ id: 'p0', user_id: ME, name: 'site', user_archived_at: null }] });
  const e = env(srv);
  await newProject(e);
  const { notes } = await sendOfflineLibrary(e);
  assert.equal(srv.db.projects[1].name, 'Site (2)');
  assert.match(notes[0], /is now “Site \(2\)”/);
  nothingWaits();
});

test('renames: sent when the name is still the old one, theirs kept when not', async () => {
  const srv = server({ projects: [
    { id: 'a', user_id: ME, name: 'A' }, { id: 'b', user_id: ME, name: 'B changed' },
  ] });
  const e = env(srv);
  lib.queueProjectRename(ME, { id: 'a', name: 'A1', base: 'A' });
  lib.queueProjectRename(ME, { id: 'a', name: 'A2', base: 'A1' });
  lib.queueProjectRename(ME, { id: 'b', name: 'B2', base: 'B' });
  lib.queueProjectRename(ME, { id: 'gone', name: 'C2', base: 'C' });
  assert.deepEqual(lib.withWaitingProjects(srv.db.projects, lib.readWaiting(ME)).map((p) => p.name), ['A2', 'B2']);
  const { notes } = await sendOfflineLibrary(e);
  assert.deepEqual(srv.db.projects.map((p) => p.name), ['A2', 'B changed']);
  assert.equal(notes.length, 2);
  nothingWaits();
  lib.queueProjectRename(ME, { id: 'a', name: 'X', base: 'A2' });
  lib.queueProjectRename(ME, { id: 'a', name: 'A2', base: 'X' });
  nothingWaits();
});

test('the plan says no: the work stays here and the reason is said once', async () => {
  const srv = server(); const e = env(srv);
  const { project } = await newProject(e);
  srv.before = (op, t) => (op === 'insert' && t === 'projects' ? { code: '42501', message: 'row-level security' } : null);
  const first = await sendOfflineLibrary(e);
  assert.match(first.notes[0], /“Site” is still only on this device/);
  assert.equal(srv.calls.includes('insert documents'), false);
  assert.deepEqual((await sendOfflineLibrary(e)).notes, []);
  assert.ok(lib.readWaiting(ME).projects[project.id]);
  assert.equal(e.bytes.size, 1);
  srv.before = null;
  await sendOfflineLibrary({ ...e, now: () => Date.now() + 11 * 60_000 });
  assert.equal(srv.db.documents.length, 1);
  nothingWaits();
});

test('the same file already there: one document, or both when mine has marks', async () => {
  for (const marks of [false, true]) {
    kept.clear();
    const srv = server({ documents: [{ id: 'd0', user_id: ME, name: 'Old.pdf', project_id: null, content_sha256: 'same', archived: false, superseded_by: null }] });
    const e = env(srv, { hasMarks: () => marks });
    const id = uid();
    await keepNewWork({ userId: ME, items: [{ id, name: 'New.pdf', bytes: new Uint8Array([9]), sha: 'same', pageCount: 1 }], files: e.files });
    await sendOfflineLibrary(e);
    assert.equal(srv.db.documents.length, marks ? 2 : 1);
    assert.equal(e.stored.size, marks ? 1 : 0);
    nothingWaits();
  }
});

test('a new template offline, edited again, is one template', async () => {
  const srv = server(); const e = env(srv);
  const id = uid();
  const v1 = { id: 'tpl', name: 'Cameras', modules: [{ id: 'm1', name: 'One', categories: [] }] };
  const v2 = { ...v1, modules: [...v1.modules, { id: 'm2', name: 'Two', categories: [] }] };
  lib.queueTemplates(ME, [{ id, name: 'Cameras', config: v1 }]);
  lib.queueTemplates(ME, [{ id, name: 'Cameras', config: v2, base: v1 }]);
  assert.equal(lib.withWaitingTemplates([], lib.readWaiting(ME), ME)[0].config.modules.length, 2);
  await sendOfflineLibrary(e);
  assert.equal(srv.db.templates.length, 1);
  assert.deepEqual(srv.db.templates[0].config.modules.map((m) => m.id), ['m1', 'm2']);
  nothingWaits();
});

test('an offline template edit goes on top of what others saved meanwhile', async () => {
  const base = { id: 'tpl', name: 'Cameras', modules: [{ id: 'm1', name: 'One', categories: [] }] };
  const theirs = { ...base, modules: [...base.modules, { id: 'm9', name: 'Theirs', categories: [] }] };
  const srv = server({ templates: [{ id: 't1', user_id: ME, name: 'Cameras', config: theirs }] });
  const e = env(srv);
  const mine = { ...base, modules: [{ ...base.modules[0], name: 'Mine' }] };
  lib.queueTemplates(ME, [{ id: 't1', name: 'Cameras', config: mine, base }]);
  const { notes } = await sendOfflineLibrary(e);
  assert.deepEqual(srv.db.templates[0].config.modules.map((m) => m.name), ['Mine', 'Theirs']);
  assert.equal(notes.length, 1);
  nothingWaits();
});

test('a template edited again while it was being sent keeps the newer edit', async () => {
  const srv = server(); const e = env(srv);
  const id = uid();
  const v1 = { id: 'tpl', name: 'T', modules: [{ id: 'm1', name: 'One', categories: [] }] };
  const v2 = { ...v1, modules: [{ ...v1.modules[0], name: 'Uno' }] };
  lib.queueTemplates(ME, [{ id, name: 'T', config: v1 }]);
  srv.after = (op, t) => { if (op === 'insert' && t === 'templates') lib.queueTemplates(ME, [{ id, name: 'T', config: v2, base: v1 }]); };
  await sendOfflineLibrary(e);
  srv.after = null;
  assert.equal(lib.isTemplateWaiting(ME, id), true);
  await sendOfflineLibrary(e);
  assert.equal(srv.db.templates[0].config.modules[0].name, 'Uno');
  nothingWaits();
});

test('archived before it was sent: hidden here, then sent and archived there', async () => {
  const srv = server(); const e = env(srv);
  const { project, items } = await newProject(e);
  assert.equal(lib.setWaitingArchived(ME, { type: 'project', id: project.id }, true), true);
  assert.equal(lib.withWaitingProjects([], lib.readWaiting(ME)).length, 0);
  assert.equal(lib.withWaitingDocuments([], lib.readWaiting(ME)).length, 0);
  assert.equal(lib.setWaitingArchived(ME, { type: 'document', id: 'on-the-server' }, true), false);
  await sendOfflineLibrary(e);
  assert.equal(srv.db.documents[0].id, items[0].id);
  assert.deepEqual(e.archived, [`project ${project.id}`]);
  nothingWaits();
});

test('another account signed in: nothing of mine is sent', async () => {
  const srv = server(); const e = env(srv);
  await newProject(e);
  srv.client.auth.getSession = async () => ({ data: { session: { user: { id: 'other' } } } });
  await sendOfflineLibrary(e);
  assert.equal(srv.db.projects.length, 0);
  assert.equal(lib.isAnythingWaiting(ME), true);
});

test('the same file picked twice is one document with both names', () => {
  const { items, merged } = joinSameFiles([{ name: 'A.pdf', sha: 's' }, { name: 'B.pdf', sha: 's' }, { name: 'C.pdf', sha: 't' }]);
  assert.deepEqual(items.map((i) => [i.name, i.aliases]), [['A.pdf', ['B.pdf']], ['C.pdf', []]]);
  assert.deepEqual(merged, [{ name: 'B.pdf', into: 'A.pdf' }]);
});
