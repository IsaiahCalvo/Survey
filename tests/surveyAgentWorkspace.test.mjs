import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { pdfPageInfo } from '../supabase/functions/_shared/workspaceAgentPdf.js';
import { installWebMcp } from '../src/agent/webmcp.js';
import { openJobFile } from '../src/suite/jobPackage.js';
import { writeSheetMap } from '../src/services/excelSheetMap.js';
import { mcpMetadataUrl, mcpPublicUrl, SUITE_MCP_URL } from '../supabase/functions/_shared/mcpPublicUrl.js';
import { WORKSPACE_AGENT_TOOLS } from '../supabase/functions/_shared/workspaceAgentSpec.js';
import { exchangeSurveyDeviceToken } from '../supabase/functions/_shared/surveyDeviceToken.ts';
import { decodeAgentFile, encodeAgentFile, templatePatch, validateWorkspaceInput } from '../supabase/functions/_shared/workspaceAgentInputs.js';
import { archiveWorkspaceTemplate, createWorkspaceProject, listWorkspaceTemplates, updateWorkspaceTemplate } from '../supabase/functions/_shared/workspaceAgentData.js';
import { checkedWorkbook, exportWorkspaceJob, importWorkspaceExcel, importWorkspaceJob, uploadWorkspacePdf } from '../supabase/functions/_shared/workspaceAgentFiles.js';

const userId = '00000000-0000-4000-8000-000000000005';
const projectId = '00000000-0000-4000-8000-000000000006';
const templateId = '00000000-0000-4000-8000-000000000007';
const stamp = '2026-12-03T21:00:00.000Z';
const schema = (name) => WORKSPACE_AGENT_TOOLS.find((tool) => tool.name === name).inputSchema;

test('template schemas accept canonical and legacy trees, preserve ids and reject unsafe structure', () => {
  const input = { name: ' Site ', spaces: [{ name: 'Security', cats: [{ name: 'Camera', items: [
    'Power works', { id: 'line-existing', name: 'Installed', answer_kind: 'text' },
  ] }] }], entities: [{ name: 'Verified', color: '#889900' }] };
  validateWorkspaceInput(schema('create_template'), input);
  let id = 0;
  const result = templatePatch(input, () => ++id);
  assert.equal(result.name, 'Site');
  assert.deepEqual(result.modules[0].categories[0].checklist, [
    { id: 'item-3', text: 'Power works' },
    { id: 'line-existing', name: 'Installed', text: 'Installed', answer_kind: 'text' },
  ]);
  assert.equal(result.entities[0].id, 'entity-4');
  assert.throws(() => validateWorkspaceInput(schema('create_template'), { name: 'x', modules: {} }), /modules/);
  assert.throws(() => validateWorkspaceInput(schema('create_template'), { name: 'x', user_id: userId }), /user_id/);
  validateWorkspaceInput(schema('delete_template'), { template_id: templateId, confirm: false });
  assert.throws(() => validateWorkspaceInput(schema('delete_template'), { template_id: templateId, confirm: 'true' }), /confirm/);
  assert.throws(() => templatePatch({ ...input, modules: [] }), /either modules or spaces/);
  assert.throws(() => templatePatch({ modules: [{ name: 'x', id: '__proto__' }] }), /reserved/);
  assert.throws(() => templatePatch({ entities: [{ name: 'a', id: 'same' }, { name: 'b', id: 'same' }] }), /unique/);
  assert.throws(() => templatePatch({ modules: JSON.parse('[{"name":"x","settings":{"__proto__":null}}]') }), /reserved/);
});

function fakeDb({ canEdit = true, canSaveTemplate = true } = {}) {
  const tables = {
    projects: [{ id: projectId, name: 'North site', user_id: userId, archived: false }],
    templates: [{
      id: templateId, user_id: userId, name: 'Security', updated_at: stamp,
      config: { id: 'tpl-security', name: 'Security', linkedExcelPath: '/owner/path.xlsx',
        modules: [{ id: 'mod-security', name: 'Security', categories: [{ id: 'camera', name: 'Camera' }] }] },
    }],
    documents: [], document_templates: [],
  };
  const objects = new Map();
  const calls = [];
  const db = {
    tables, calls, objects,
    storage: { from(bucket) {
      return { async upload(path, bytes, options) {
        calls.push(['upload', bucket, path, options]);
        if (objects.has(path)) return { error: { statusCode: 409 } };
        objects.set(path, bytes);
        return { data: { path }, error: null };
      } };
    } },
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      if (name === 'user_can_access_project') return { data: args.proj_id === projectId && (args.required_role === 'viewer' || canEdit) };
      if (name === 'has_feature_access') return { data: canSaveTemplate };
      if (name === 'archive_template') return { data: { ok: args.p_template_id === templateId, expires_at: stamp } };
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table) {
      const filters = [];
      let offset = 0;
      let end = Infinity;
      let write;
      let projection;
      const result = () => {
        const rows = tables[table];
        let matching = rows.filter((row) => filters.every((filter) => filter(row)));
        if (write?.kind === 'insert' || write?.kind === 'upsert') {
          const pending = [].concat(write.row).map((row) => ({ id: crypto.randomUUID(), updated_at: stamp, archived: false, ...row }));
          rows.push(...pending);
          matching = pending;
        } else if (write?.kind === 'update') {
          matching = matching.map((row) => Object.assign(row, write.row));
        }
        const selected = matching.slice(offset, end).map((row) => !projection || projection === '*'
          ? { ...row }
          : Object.fromEntries(projection.split(', ').map((key) => [key, row[key]])));
        return { data: selected, error: null };
      };
      const q = {
        select(value) { projection = value; return q; },
        eq(key, value) { filters.push((row) => row[key] === value); return q; },
        is(key, value) { filters.push((row) => (row[key] ?? null) === value); return q; },
        ilike(key, value) { filters.push((row) => row[key].toLowerCase() === value.toLowerCase()); return q; },
        order() { return q; },
        limit(size) { end = size; return q; },
        range(start, stop) { offset = start; end = stop + 1; return q; },
        insert(row) { write = { kind: 'insert', row }; return q; },
        update(row) { write = { kind: 'update', row }; return q; },
        upsert(row) { write = { kind: 'upsert', row }; return q; },
        async single() { return q.maybeSingle(); },
        async maybeSingle() { return { data: result().data[0] || null, error: null }; },
        then(resolve, reject) { return Promise.resolve().then(result).then(resolve, reject); },
      };
      return q;
    },
  };
  return db;
}

test('template listing, optimistic updates, and Archive use the ordinary database operations', async () => {
  const db = fakeDb();
  db.tables.templates.push({ id: 'second', name: 'Shared' });
  assert.deepEqual(await listWorkspaceTemplates(db, 1), {
    items: [{ id: templateId, name: 'Security', updated_at: stamp }], next_offset: 1,
  });
  const saved = await updateWorkspaceTemplate(db, userId, { template_id: templateId, expected_updated_at: stamp, name: 'New' });
  assert.equal(saved.name, 'New');
  assert.equal(saved.config.modules[0].id, 'mod-security');
  assert.equal(saved.config.linkedExcelPath, undefined);
  assert.equal(db.tables.templates[0].config.linkedExcelPath, '/owner/path.xlsx');
  await assert.rejects(updateWorkspaceTemplate(db, userId, { template_id: templateId, expected_updated_at: stamp, name: 'Stale' }), /changed/);
  await assert.rejects(archiveWorkspaceTemplate(db, templateId, false), /Confirm/);
  assert.deepEqual(await archiveWorkspaceTemplate(db, templateId, true), { template_id: templateId, archived: true, expires_at: stamp });
  await assert.rejects(archiveWorkspaceTemplate(db, projectId, true), /permission/);
});

test('project creation checks active names and creates rows under the authenticated user', async () => {
  const db = fakeDb();
  await assert.rejects(createWorkspaceProject(db, userId, ' north site '), /already exists/);
  const project = await createWorkspaceProject(db, userId, ' West ');
  assert.equal(project.name, 'West');
  assert.equal(db.tables.projects.find(({ id }) => id === project.id).user_id, userId);
});

async function pdfBytes() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 400]);
  return pdf.save();
}

test('PDF uses the project editor gate and restores the same bytes on retry without overwriting', async () => {
  const args = { project_id: projectId, filename: 'Level 1.pdf', file_base64: encodeAgentFile(await pdfBytes()) };
  const denied = fakeDb({ canEdit: false });
  await assert.rejects(uploadWorkspacePdf(denied, userId, args), /editor access/);
  assert.equal(denied.tables.documents.length, 0);
  const db = fakeDb();
  await assert.rejects(uploadWorkspacePdf(db, userId, { ...args, file_base64: 'aW52YWxpZA==' }), /valid PDF/);
  assert.throws(() => decodeAgentFile('!bad'), /base64/);
  const first = await uploadWorkspacePdf(db, userId, args);
  const retry = await uploadWorkspacePdf(db, userId, args);
  assert.deepEqual(retry, { ...first, reused: true });
  assert.equal(db.objects.size, 1);
  assert.equal(db.tables.documents[0].file_path, `${userId}/${first.id}.pdf`);
  assert.deepEqual(db.calls.filter(([kind]) => kind === 'upload').map((call) => call[3].upsert), [false, false]);
});

test('an interrupted PDF upload is repaired by retrying the same file', async () => {
  const db = fakeDb();
  const storage = db.storage.from('documents');
  db.storage.from = () => ({ async upload() { return { error: { statusCode: 503 } }; } });
  const args = { project_id: projectId, filename: 'Level 1.pdf', file_base64: encodeAgentFile(await pdfBytes()) };
  await assert.rejects(uploadWorkspacePdf(db, userId, args), /Retry with the same file/);
  const [pending] = db.tables.documents;
  assert.ok(pending.id);
  assert.equal(db.objects.size, 0);
  db.storage.from = () => storage;
  const retry = await uploadWorkspacePdf(db, userId, args);
  assert.equal(retry.id, pending.id);
  assert.equal(db.tables.documents.length, 1);
  assert.deepEqual(db.objects.get(pending.file_path), decodeAgentFile(args.file_base64));
});

test('Excel import uses headers, hidden Survey mappings and the templates plan gate', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Cameras - Security').addRow(['Tag', 'Has power?', 'Photo taken?']);
  book.addWorksheet('Summary').addRow(['Summary column']);
  const meta = book.addWorksheet('_SurveyMetadata', { state: 'veryHidden' });
  writeSheetMap(meta, [{ sheetName: 'Cameras - Security', moduleId: 'mod-security', categoryId: 'old-cat',
    checklistHeaders: [{ itemId: 'old-q', header: 'Has power?' }, { itemId: 'old-photo', header: 'Photo taken?' }] }]);
  const args = { name: 'Inspection', file_base64: encodeAgentFile(new Uint8Array(await book.xlsx.writeBuffer())) };
  const db = fakeDb();
  const created = await importWorkspaceExcel(db, userId, args);
  assert.equal(created.name, 'Inspection');
  assert.equal(created.config.modules[0].name, 'Security');
  const cats = created.config.modules[0].categories;
  assert.equal(cats.length, 1);
  assert.equal(cats[0].name, 'Cameras');
  assert.deepEqual(cats[0].checklist.map(({ text }) => text), ['Has power?', 'Photo taken?']);
  assert.notEqual(cats[0].id, 'old-cat');
  const denied = fakeDb({ canSaveTemplate: false });
  await assert.rejects(importWorkspaceExcel(denied, userId, args), /Pro plan/);
  assert.equal(denied.tables.templates.length, 1);
});

test('Excel workbook parsing drops named ranges before handing XML to ExcelJS', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Labels').addRow(['Tag', 'Photo']);
  book.definedNames.add('Labels!$A$1:$B$5', 'LabelsTable');
  const source = await JSZip.loadAsync(await book.xlsx.writeBuffer());
  assert.match(await source.file('xl/workbook.xml').async('string'), /<definedName /);
  const clean = await JSZip.loadAsync(await checkedWorkbook(source));
  assert.doesNotMatch(await clean.file('xl/workbook.xml').async('string'), /<definedNames\b/);
  const db = fakeDb();
  const result = await importWorkspaceExcel(db, userId, {
    name: 'Labels', file_base64: encodeAgentFile(await source.generateAsync({ type: 'uint8array' })),
  });
  assert.equal(result.config.modules[0].categories[0].name, 'Labels');
});

test('Excel rejects workbooks with more than 50 sheets before saving a template', async () => {
  const book = new ExcelJS.Workbook();
  for (let index = 1; index <= 51; index++) book.addWorksheet(`Sheet ${index}`);
  const db = fakeDb();
  await assert.rejects(importWorkspaceExcel(db, userId, {
    name: 'Labels', file_base64: encodeAgentFile(new Uint8Array(await book.xlsx.writeBuffer())),
  }), /more than 50 sheets/);
  assert.equal(db.tables.templates.length, 1);
});

test('Excel rejects reserved sheet names without changing Object.prototype', async () => {
  const before = Object.getOwnPropertyDescriptors(Object.prototype);
  for (const sheetName of ['__proto__', 'constructor', 'prototype']) {
    const book = new ExcelJS.Workbook();
    book.addWorksheet(sheetName).addRow(['Tag']);
    const db = fakeDb();
    await assert.rejects(importWorkspaceExcel(db, userId, {
      name: 'Labels', file_base64: encodeAgentFile(new Uint8Array(await book.xlsx.writeBuffer())),
    }), /reserved or empty sheet name/);
    assert.equal(db.tables.templates.length, 1);
    assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), before);
  }
});

test('PDF admission accepts 200 pages and rejects more in uploads and job packages before writes', async () => {
  const pdf = await PDFDocument.create();
  for (let index = 0; index < 200; index++) pdf.addPage([600, 400]);
  assert.equal((await pdfPageInfo(await pdf.save())).length, 200);
  pdf.addPage([600, 400]);
  const bytes = await pdf.save();
  const db = fakeDb();
  await assert.rejects(uploadWorkspacePdf(db, userId, {
    project_id: projectId, filename: 'Plans.pdf', file_base64: encodeAgentFile(bytes),
  }), /exceeds 200 pages/);
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({
    format: 'kalvoe.job', version: 1, pages: [{ pageId: 'level1', file: 'pages/1.pdf' }],
  }));
  zip.file('pages/1.pdf', bytes);
  await assert.rejects(importWorkspaceJob(db, userId, {
    project_id: projectId, template_id: templateId, module_id: 'mod-security', preview: false,
    file_base64: encodeAgentFile(await zip.generateAsync({ type: 'uint8array' })),
  }, () => assert.fail('should not open a document')), /exceeds 200 pages/);
  assert.equal(db.tables.documents.length, 0);
  assert.equal(db.objects.size, 0);
});

test('PDF stream admission counts decoded bytes against the budget', async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 400]);
  page.drawRectangle({ x: 10, y: 10, width: 25, height: 25 });
  const bytes = await pdf.save({ useObjectStreams: false });
  assert.equal((await pdfPageInfo(bytes)).length, 1);
  await assert.rejects(pdfPageInfo(bytes, { remaining: 16 }), /streams expand beyond/);
});

test('KVJOB preview requests approval for exact names and import and return retain a device id', async () => {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({
    format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { name: 'West floor', suiteJobId: 'original-job' },
    pages: [{ pageId: 'level1', file: 'pages/1.pdf', widthPt: 600, heightPt: 400 }],
    items: [{ suiteId: 'shared-camera', pageId: 'level1', tag: 'CAM-01', position: { x: 0.125, y: 0.5 },
      library: { categoryName: 'Camera' } }],
  }));
  zip.file('pages/1.pdf', await pdfBytes());
  const args = { project_id: projectId, template_id: templateId, module_id: 'mod-security',
    file_base64: encodeAgentFile(await zip.generateAsync({ type: 'uint8array' })) };
  const db = fakeDb();
  let markers = {};
  const openDoc = async () => ({ getSurveyMarkers: () => markers, applySurveyMarkers: (next) => { markers = next; } });
  const preview = await importWorkspaceJob(db, userId, args, openDoc);
  assert.equal(preview.nameMatches[0].categoryId, 'camera');
  assert.equal(db.tables.documents.length, 0);
  await assert.rejects(importWorkspaceJob(db, userId, { ...args, preview: false }, openDoc), /Confirm the exact-name/);
  const imported = await importWorkspaceJob(db, userId, { ...args, preview: false, confirm_name_matches: true }, openDoc);
  assert.equal(imported.added, 1);
  assert.equal(Object.values(markers)[0].suiteId, 'shared-camera');
  const back = await exportWorkspaceJob(db, args, async () => ({ markers, byPage: {} }));
  assert.match(back.filename, /West floor field changes.*\.kvjob/);
  const opened = await openJobFile(decodeAgentFile(back.file_base64));
  assert.equal(opened.manifest.sourceApp, 'survey');
  assert.equal(opened.manifest.items[0].suiteId, 'shared-camera');
  assert.ok(opened.zip.file('pages/1.pdf'));

  const other = new JSZip();
  other.file('package.json', JSON.stringify({ format: 'kalvoe.job', version: 1,
    job: { name: 'East floor' }, pages: [{ pageId: 'east', file: 'pages/east.pdf' }], items: [] }));
  const unrelated = { project_id: projectId, file_base64: encodeAgentFile(await other.generateAsync({ type: 'uint8array' })) };
  await assert.rejects(exportWorkspaceJob(db, unrelated, async () => ({ markers, byPage: {} })), /No drawings.*match/);
});

test('base64 jobs reject archives whose actual expansion exceeds the budget', async () => {
  const zip = new JSZip();
  zip.file('package.json', '{}');
  zip.file('media/huge.txt', 'z'.repeat(65 * 1024 * 1024));
  const args = { project_id: projectId, file_base64: encodeAgentFile(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) };
  await assert.rejects(exportWorkspaceJob(fakeDb(), args, () => assert.fail('should not open any document')), /expands beyond/);
});

test('KVJOB rejects unsafe archive paths, duplicate page ids and missing drawings before import writes', async () => {
  const db = fakeDb();
  const args = { project_id: projectId, template_id: templateId, module_id: 'mod-security', preview: false };
  const page = { pageId: 'level1', file: 'pages/1.pdf' };
  async function input(pages, unsafe = null) {
    const zip = new JSZip();
    zip.file('package.json', JSON.stringify({ format: 'kalvoe.job', version: 1, pages }));
    if (unsafe) zip.file(unsafe, 'unexpected');
    return { ...args, file_base64: encodeAgentFile(await zip.generateAsync({ type: 'uint8array' })) };
  }
  const open = () => assert.fail('should not open any document');
  await assert.rejects(importWorkspaceJob(db, userId, await input([page], 'pages/../bad'), open), /invalid path/);
  await assert.rejects(importWorkspaceJob(db, userId, await input([page, page]), open), /unique page id/);
  await assert.rejects(importWorkspaceJob(db, userId, await input([page]), open), /drawing listed in the job is missing/);
  assert.equal(db.tables.documents.length, 0);
});

test('device exchange binds a short-lived read session to an approved grant and active account', async () => {
  const token = 'sat_' + 'a'.repeat(64);
  const now = Date.parse(stamp);
  const options = { requiredApp: 'survey', now };
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const tokenHash = Buffer.from(hash).toString('hex');
  const never = () => assert.fail('should not fetch an account');
  let link = { id: 'device-link', user_id: userId, scopes: ['read'], allowed_apps: ['survey'], token_expires_at: new Date(now + 60_000).toISOString() };
  const admin = {
    from(table) {
      assert.equal(table, 'agent_links');
      const conditions = [];
      let patch;
      return {
        select() { return this; },
        update(values) { patch = values; return this; },
        then(resolve) {
          assert.deepEqual(patch, { last_used_at: stamp });
          assert.deepEqual(conditions, [['id', 'device-link'], ['token_hash', tokenHash], ['status', 'approved']]);
          resolve({ error: null });
        },
        eq(key, val) { conditions.push([key, val]); return this; },
        gt(key, val) { conditions.push([key, val]); return this; },
        async maybeSingle() {
          assert.deepEqual(conditions, [['token_hash', tokenHash], ['status', 'approved'], ['token_expires_at', stamp]]);
          return { data: link };
        },
      };
    },
    auth: { admin: { getUserById: never } },
  };
  assert.equal(await exchangeSurveyDeviceToken(admin, 'invalid', 'test-secret', options), null);
  const approved = link;
  for (const denied of [null, { ...approved, scopes: ['write'] }, { ...approved, token_expires_at: stamp }]) {
    link = denied;
    assert.equal(await exchangeSurveyDeviceToken(admin, token, 'test-secret', options), null);
  }
  link = approved;
  admin.auth.admin.getUserById = async () => ({ data: { user: { is_anonymous: true } } });
  assert.equal(await exchangeSurveyDeviceToken(admin, token, 'test-secret', options), null);
  admin.auth.admin.getUserById = async () => ({ data: { user: { banned_until: approved.token_expires_at } } });
  assert.equal(await exchangeSurveyDeviceToken(admin, token, 'test-secret', options), null);
  admin.auth.admin.getUserById = async (id) => {
    assert.equal(id, userId);
    return { data: { user: { id, is_anonymous: false } } };
  };
  const wrongApp = await exchangeSurveyDeviceToken(admin, token, 'test-secret', { ...options, requiredApp: 'plot' });
  assert.equal(wrongApp.error, 'invalid_audience');
  const session = await exchangeSurveyDeviceToken(admin, token, 'test-secret', options);
  assert.equal(session.clientId, 'sat:device-link');
  const { role, sub, client_id, survey_device_token_hash, exp, app_audience } = JSON.parse(Buffer.from(session.jwt.split('.')[1], 'base64url'));
  assert.equal(app_audience, 'survey');
  assert.deepEqual({ role, sub, client_id, survey_device_token_hash, exp },
    { role: 'authenticated', sub: userId, client_id: session.clientId, survey_device_token_hash: tokenHash, exp: now / 1000 + 60 });
});

test('WebMCP installs once through either API and forwards only the current signed-in token', async () => {
  const installed = new Map();
  const calls = [];
  const context = { registerTool(tool) { installed.set(tool.name, tool); } };
  const db = fakeDb();
  db.tables.user_subscriptions = [];
  let accessToken = 'signed-in-token';
  db.auth = { async getSession() { return { data: { session: accessToken ? { access_token: accessToken, user: { id: userId } } : null } }; } };
  db.functions = { async invoke(name, options) {
    calls.push([name, options]);
    return { data: { result: { content: [{ type: 'text', text: 'result' }] } } };
  } };
  assert.equal(installWebMcp({ navigator: { modelContext: context }, localStorage: { getItem: () => 'off' } }, { supabase: db }), null);
  assert.equal(installed.size, 0);
  let legacyRegistrations = 0;
  const win = {
    document: { modelContext: { registerTool() { legacyRegistrations++; } } },
    navigator: { modelContext: context },
  };
  const controller = installWebMcp(win, { supabase: db });
  assert.ok(controller);
  assert.equal(legacyRegistrations, 0);
  const registrations = [...installed.values()];
  assert.equal(installWebMcp(win, { supabase: db }), controller);
  assert.deepEqual([...installed.values()], registrations);
  for (const tool of installed.values()) {
    assert.equal(tool.inputSchema.type, 'object');
    for (const property of ['readOnlyHint', 'idempotentHint', 'destructiveHint', 'consequentialHint']) {
      assert.equal(typeof tool.annotations[property], 'boolean', `${tool.name}.${property}`);
    }
  }
  const list = installed.get('survey_list_templates');
  assert.equal(await list.execute({ limit: 2 }), 'result');
  assert.equal(calls[0][0], 'survey-mcp');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer signed-in-token');
  assert.deepEqual(calls[0][1].body.params, { name: 'list_templates', arguments: { limit: 2 } });
  accessToken = null;
  const identity = await installed.get('survey_whoami').execute({});
  assert.deepEqual(JSON.parse(identity), { signedIn: false, plan: null, features: [] });
  await assert.rejects(list.execute({}), /Sign in/);
  assert.equal(calls.length, 1);
  assert.ok(installWebMcp({ document: win.document, navigator: { modelContext: {} } }));
  assert.ok(legacyRegistrations > 0);
});

test('suite host advertises its own protected resource', () => {
  const upstream = 'https://example.test/functions/v1/survey-mcp';
  assert.equal(mcpMetadataUrl(mcpPublicUrl(`${upstream}?via=suite`, upstream)), 'https://survey.kalvoe.com/.well-known/oauth-protected-resource/mcp');
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.rewrites.find((rule) => rule.source === '/mcp' && rule.has?.[0].value === 'survey.kalvoe.com').destination.endsWith('?via=suite'), true);
});

test('large storage-backed jobs preview and return through signed storage', async () => {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({
    format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { name: 'Large job' },
    pages: [{ pageId: 'page', file: 'pages/1.pdf', widthPt: 600, heightPt: 400 }],
    items: [{ suiteId: 'camera-1', pageId: 'page', tag: 'CAM-01', position: { x: 0.2, y: 0.2 },
      library: { categoryName: 'Camera' } }],
  }));
  zip.file('pages/1.pdf', await pdfBytes());
  const bytes = Buffer.alloc(4 * 1024 * 1024);
  const { randomFillSync } = await import('node:crypto');
  zip.file('media/attachment.bin', randomFillSync(bytes));
  const blob = new Blob([await zip.generateAsync({ type: 'uint8array' })]);
  const db = fakeDb();
  const inputPath = `${userId}/input/${projectId}.kvjob`;
  const inputStorage = db.storage.from;
  db.storage.from = (bucket) => bucket === 'survey-agent-kvjobs' ? {
    download: async (path) => ({ data: path === inputPath ? blob : null }),
  } : inputStorage(bucket);
  const args = { project_id: projectId, template_id: templateId, module_id: 'mod-security', storage_path: inputPath };
  let markers = {};
  const open = async () => ({ getSurveyMarkers: () => markers, applySurveyMarkers: (next) => { markers = next; } });
  assert.equal((await importWorkspaceJob(db, userId, args, open)).drawings, 1);
  await importWorkspaceJob(db, userId, { ...args, preview: false, confirm_name_matches: true }, open);
  Object.assign(Object.values(markers)[0], { note: { text: 'Field note' }, description: 'Updated description', checklist: 'Power: pass' });
  let uploaded;
  const storage = {
    upload: async (_path, file) => { uploaded = file; return {}; },
    createSignedUrl: async (_path, seconds) => {
      assert.equal(seconds, 600);
      return { data: { signedUrl: 'https://example.com/short-lived' } };
    },
  };
  const result = await exportWorkspaceJob(db, args, async () => ({ markers, byPage: {} }), {
    userId, admin: { storage: { from: () => storage } },
  });
  assert.equal(result.download_url, 'https://example.com/short-lived');
  assert.equal(result.file_base64, undefined);
  const { manifest } = await openJobFile(new Uint8Array(await uploaded.arrayBuffer()));
  assert.equal(manifest.items[0].notes, 'Field note');
  assert.equal(manifest.items[0].description, 'Updated description');
  assert.equal(manifest.items[0].checklist, 'Power: pass');
});

test('job archives reject more than 1,000 entries', async () => {
  const zip = new JSZip();
  for (let i = 0; i <= 1000; i++) zip.file(String(i), '');
  const file_base64 = encodeAgentFile(await zip.generateAsync({ type: 'uint8array' }));
  await assert.rejects(exportWorkspaceJob(fakeDb(), { project_id: projectId, file_base64 }, () => {}), /too many entries/);
});
