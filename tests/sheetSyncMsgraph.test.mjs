// The Microsoft adapter for the sheet-sync engine, against a fake Microsoft Graph
// that keeps a real grid (ranges, used range, sessions, row deletes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

import {
  blankWorkbookBytes, cellValueForWrite, columnLetter, createMsGraphProvider, dropDownChoices, msgraphFileId,
  columnRuns, linkItemPath, parseMsgraphFileId, rowRuns, cellBlocks, shownText, shareIdOf, sparseBlocks,
} from '../supabase/functions/_shared/sheetSync/providers/msgraph.js';

const BASE = 'https://graph.test/v1.0';

function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function parseAddress(address) {
  const whole = /^(\d+):(\d+)$/.exec(address);
  if (whole) return { r1: +whole[1] - 1, r2: +whole[2] - 1, wholeRows: true };
  const [a, b = a] = address.split(':');
  const pa = /^([A-Z]+)(\d+)$/.exec(a);
  const pb = /^([A-Z]+)(\d+)$/.exec(b);
  return { r1: +pa[2] - 1, c1: colIndex(pa[1]), r2: +pb[2] - 1, c2: colIndex(pb[1]) };
}

/** A tiny Graph: one business drive, workbooks of sheets of cells. */
function fakeGraph({ driveType = 'business' } = {}) {
  const state = {
    calls: [], tokens: 0, cTag: 1, sessions: new Set(), expireNext: false,
    files: new Map(),
  };
  const sheet = (name, position, cells = [], visibility = 'Visible') => ({ id: `{${name}-id}`, name, position, visibility, cells, formats: [] });
  state.addFile = (itemId, sheets) => state.files.set(itemId, { sheets, name: `${itemId}.xlsx` });
  state.sheet = sheet;

  const json = (status, body, headers = {}) => ({
    ok: status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  });

  state.fetch = async (url, init) => {
    const path = decodeURIComponent(url.slice(BASE.length + 1));
    const method = init.method;
    state.calls.push(`${method} ${path}`);
    if (!/^Bearer tok-\d+$/.test(init.headers.Authorization)) return json(401, { error: { code: 'InvalidAuthenticationToken' } });

    if (method === 'GET' && path.startsWith('me/drive?')) return json(200, { id: 'b!drive', driveType });
    // Folders: GET .../children on the top or on a path; ?folders= lists them.
    const kids = /^me\/drive\/root(?::\/(.+):)?\/children\?/.exec(path);
    if (method === 'GET' && kids) {
      const at = kids[1] || '';
      const names = (state.folders?.[at]) ?? null;
      if (!names) return json(404, { error: { code: 'itemNotFound' } });
      const shortcuts = at ? [] : (state.shortcuts || []).map((sc) => ({ name: sc.name, remoteItem: { id: sc.itemId, folder: {}, parentReference: { driveId: sc.driveId } } }));
      return json(200, { value: [...names.map((name) => ({ name, folder: { childCount: 0 } })), ...shortcuts, { name: 'notes.docx', file: {} }] });
    }
    // A SharePoint library folder ("~drive~item" in the app): its children,
    // its drive, its name, and /shares for a pasted link.
    const remoteKids = /^drives\/([^/]+)\/items\/([^/:?]+)(?::\/(.+):)?\/children\?/.exec(path);
    if (method === 'GET' && remoteKids && state.remote?.[remoteKids[2]]) {
      const names = state.remote[remoteKids[2]].folders[remoteKids[3] || ''];
      if (!names) return json(404, { error: { code: 'itemNotFound' } });
      return json(200, { value: names.map((name) => ({ name, folder: {} })) });
    }
    const remoteDrive = /^drives\/([^/?]+)\?\$select=id,driveType$/.exec(path);
    if (method === 'GET' && remoteDrive) return json(200, { id: remoteDrive[1], driveType: 'documentLibrary' });
    const remoteName = /^drives\/[^/]+\/items\/([^/:?]+)\?\$select=name$/.exec(path);
    if (method === 'GET' && remoteName && state.remote?.[remoteName[1]]) return json(200, { name: state.remote[remoteName[1]].name });
    const share = /^shares\/u!([^/]+)\/driveItem/.exec(path);
    if (method === 'GET' && share) {
      const url = Buffer.from(share[1].replace(/_/g, '/').replace(/-/g, '+'), 'base64').toString();
      const hit = state.shared?.[url];
      return hit ? json(200, hit) : json(404, { error: { code: 'itemNotFound' } });
    }
    // A Teams channel's Files folder, for a pasted channel link.
    const channelFiles = /^teams\/([^/]+)\/channels\/([^/]+)\/filesFolder/.exec(path);
    if (method === 'GET' && channelFiles) {
      const hit = state.channelFolders?.[`${channelFiles[1]}/${channelFiles[2]}`];
      return hit ? json(200, hit) : json(404, { error: { code: 'NotFound' } });
    }
    const put = /^(?:me\/drive\/root|drives\/[^/]+\/items\/[^/:]+):\/(.+)\.xlsx:\/content/.exec(path);
    if (method === 'PUT' && put) {
      const book = await new ExcelJS.Workbook().xlsx.load(Buffer.from(init.body));
      const itemId = `NEW-${state.files.size + 1}`;
      // The upload carries the header row; keep it as the sheet's cells.
      state.addFile(itemId, book.worksheets.map((ws, i) => {
        const header = [];
        ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => { header[col - 1] = cell.value ?? ''; });
        return sheet(ws.name, i, header.length ? [header] : []);
      }));
      state.files.get(itemId).book = book;
      state.files.get(itemId).path = put[1];
      state.files.get(itemId).at = path.split(':/')[0];
      // OneDrive's rename on a name clash: "Fire-Level 1 1.xlsx".
      const fileName = `${decodeURIComponent(put[1].split('/').pop()).replace(/\.xlsx$/i, '')} 1.xlsx`;
      return json(201, { id: itemId, name: fileName, webUrl: `https://x.sharepoint.com/${put[1]}`, parentReference: { driveId: 'b!drive', driveType } });
    }

    if (method === 'POST' && path === '$batch') {
      // Graph's JSON batch, run in order (the provider chains dependsOn).
      const responses = [];
      for (const r of JSON.parse(init.body).requests) {
        const one = await state.fetch(`${BASE}${r.url}`, { method: r.method, headers: { ...r.headers, Authorization: init.headers.Authorization }, body: r.body === undefined ? undefined : JSON.stringify(r.body) });
        const text = await one.text();
        responses.push({ id: r.id, status: one.status, body: text ? JSON.parse(text) : null });
      }
      return json(200, { responses });
    }
    const m = /^drives\/([^/]+)\/items\/([^/?]+)(.*)$/.exec(path);
    if (!m) return json(404, { error: { code: 'itemNotFound' } });
    const file = state.files.get(m[2]);
    if (!file) return json(404, { error: { code: 'itemNotFound' } });
    const rest = m[3];
    if (method === 'GET' && rest === '?$select=webUrl') {
      return json(200, { webUrl: `https://x.sharepoint.com/Doc.aspx?sourcedoc=${m[2]}` });
    }
    if (method === 'GET' && rest.startsWith('?$select')) {
      return json(200, { id: m[2], name: file.name, cTag: `"c:{${m[2]}},${state.cTag}"`, parentReference: { driveId: m[1], driveType } });
    }
    if (rest === '/workbook/createSession') {
      const id = `s${state.sessions.size + 1}`;
      state.sessions.add(id);
      return json(201, { id, persistChanges: JSON.parse(init.body).persistChanges });
    }
    if (rest === '/workbook/closeSession') { state.sessions.delete(init.headers['workbook-session-id']); return json(204); }
    if (!rest.startsWith('/workbook/')) return json(404, {});
    const sid = init.headers['workbook-session-id'];
    if (state.expireNext) { state.expireNext = false; state.sessions.delete(sid); }
    if (!state.sessions.has(sid)) return json(404, { error: { code: 'InvalidSession', message: 'The session has expired.' } });
    const wb = rest.slice('/workbook/'.length);

    if (method === 'GET' && wb.startsWith('worksheets?')) {
      return json(200, { value: file.sheets.map(({ id, name, position, visibility }) => ({ id, name, position, visibility })) });
    }
    if (method === 'POST' && wb === 'worksheets/add') {
      const added = sheet(JSON.parse(init.body).name, file.sheets.length);
      file.sheets.push(added);
      return json(201, { id: added.id, name: added.name });
    }
    const ws = /^worksheets\/([^/]+)(.*)$/.exec(wb);
    const target = ws && file.sheets.find((s) => s.id === ws[1]);
    if (!target) return json(404, { error: { code: 'ItemNotFound' } });
    const tail = ws[2];
    if (method === 'DELETE' && tail === '') { file.sheets = file.sheets.filter((s) => s !== target); return json(204); }
    if (method === 'GET' && tail.startsWith('/usedRange')) {
      const rows = target.cells;
      let r1 = Infinity; let c1 = Infinity; let r2 = -1; let c2 = -1;
      rows.forEach((row, r) => (row || []).forEach((v, c) => {
        if (v !== '' && v !== undefined && v !== null) { r1 = Math.min(r1, r); r2 = Math.max(r2, r); c1 = Math.min(c1, c); c2 = Math.max(c2, c); }
      }));
      if (r2 < 0) return json(200, { rowIndex: 0, columnIndex: 0, rowCount: 1, columnCount: 1, values: [['']], text: [['']], numberFormat: [['General']] });
      const box = (fn) => Array.from({ length: r2 - r1 + 1 }, (_, r) => Array.from({ length: c2 - c1 + 1 }, (_, c) => fn(r + r1, c + c1)));
      return json(200, {
        rowIndex: r1, columnIndex: c1, rowCount: r2 - r1 + 1, columnCount: c2 - c1 + 1,
        values: box((r, c) => rows[r]?.[c] ?? ''),
        text: box((r, c) => (target.formats[r]?.[c] ? '10/29/2026' : String(rows[r]?.[c] ?? ''))),
        numberFormat: box((r, c) => target.formats[r]?.[c] || 'General'),
        valueTypes: box((r, c) => (/^#(N\/A|REF!|VALUE!|DIV\/0!)$/.test(String(rows[r]?.[c] ?? '')) ? 'Error' : 'String')),
      });
    }
    const colsUsed = /^\/range\(address='([A-Z]+):([A-Z]+)'\)\/usedRange/.exec(tail);
    if (method === 'GET' && colsUsed) {
      const letter = (l) => [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const [c1, c2] = [letter(colsUsed[1]), letter(colsUsed[2])];
      const used = target.cells.map((row, r) => ((row || []).some((v, c) => c >= c1 && c <= c2 && v !== '' && v != null) ? r : -1)).filter((r) => r >= 0);
      if (!used.length) return json(404, { error: { code: 'ItemNotFound' } });
      return json(200, { rowIndex: used[0], rowCount: used[used.length - 1] - used[0] + 1 });
    }
    const range = /^\/range\(address='([^']+)'\)(\/delete|\/insert|\/dataValidation)?/.exec(tail);
    if (method === 'POST' && tail === '/freezePanes/freezeRows') { target.frozen = JSON.parse(init.body).count; return json(200, {}); }
    if (range && method === 'PATCH' && JSON.parse(init.body).columnHidden !== undefined) {
      // Graph answers a whole-column address with all 1,048,576 rows; the
      // provider must hide through one cell instead.
      assert.ok(!/^[A-Z]+:[A-Z]+$/.test(range[1]), 'never a whole-column address');
      target.hidden = target.hidden || [];
      const col = /^([A-Z]+)/.exec(range[1])[1];
      if (JSON.parse(init.body).columnHidden) target.hidden.push(`${col}:${col}`);
      return json(200, {});
    }
    const look = /^\/range\(address='([^']+)'\)(\/format(?:\/fill)?)$/.exec(tail);
    if (look && method === 'PATCH') {
      target.looks = [...(target.looks || []), `${look[1]}${look[2]} ${init.body}`];
      return json(200, {});
    }
    if (range && range[2] === '/dataValidation') {
      target.validation = target.validation || {};
      target.validation[range[1]] = JSON.parse(init.body).rule.list.source;
      return json(200, {});
    }
    if (range) {
      const a = parseAddress(range[1]);
      if (method === 'POST' && range[2] === '/insert' && state.refuseInsert) {
        return json(400, { error: { code: 'InvalidArgument', message: 'The argument is invalid or missing or has an incorrect format.' } });
      }
      if (method === 'POST' && range[2] === '/insert') {
        // Insert cells, shift down: only the address's columns move.
        assert.equal(JSON.parse(init.body).shift, 'Down');
        const count = a.r2 - a.r1 + 1;
        for (let r = target.cells.length - 1; r >= a.r1; r -= 1) {
          for (let c = a.c1; c <= a.c2; c += 1) {
            const v = target.cells[r]?.[c];
            if (v == null || v === '') continue;
            target.cells[r + count] = target.cells[r + count] || [];
            target.cells[r + count][c] = v;
            target.cells[r][c] = '';
          }
        }
        state.cTag += 1;
        return json(204);
      }
      if (method === 'POST' && range[2]) {
        target.cells.splice(a.r1, a.r2 - a.r1 + 1);
        state.cTag += 1;
        return json(204);
      }
      if (method === 'PATCH' && JSON.parse(init.body).numberFormat && !JSON.parse(init.body).values) {
        target.textRuns = [...(target.textRuns || []), range[1]];
        return json(200, { address: range[1] });
      }
      if (method === 'PATCH') {
        const { values } = JSON.parse(init.body);
        assert.equal(values.length, a.r2 - a.r1 + 1, 'row count matches the address');
        values.forEach((line, r) => {
          assert.equal(line.length, a.c2 - a.c1 + 1, 'column count matches the address');
          line.forEach((v, c) => {
            target.cells[a.r1 + r] = target.cells[a.r1 + r] || [];
            target.cells[a.r1 + r][a.c1 + c] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v;
          });
        });
        state.cTag += 1;
        return json(200, {});
      }
      if (method === 'GET') {
        const box = Array.from({ length: a.r2 - a.r1 + 1 }, (_, r) => Array.from({ length: a.c2 - a.c1 + 1 }, (_, c) => target.cells[a.r1 + r]?.[a.c1 + c] ?? ''));
        return json(200, { values: box, text: box.map((l) => l.map(String)), numberFormat: box.map((l) => l.map(() => 'General')) });
      }
    }
    return json(400, { error: { code: 'unhandled', message: `${method} ${path}` } });
  };
  return state;
}

function provider(graph, extra = {}) {
  return createMsGraphProvider({ getAccessToken: async () => `tok-${++graph.tokens}`, fetch: graph.fetch, baseUrl: BASE, ...extra });
}

const FILE = msgraphFileId('b!drive', 'ITEM1');

test('file ids round-trip, columns letter past Z', () => {
  assert.equal(FILE, 'drives/b!drive/items/ITEM1');
  assert.deepEqual(parseMsgraphFileId(FILE), { driveId: 'b!drive', itemId: 'ITEM1' });
  assert.throws(() => parseMsgraphFileId('nope'), (e) => e.status === 404);
  assert.deepEqual([0, 25, 26, 51, 701, 702].map(columnLetter), ['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
});

test('text stays text: never a formula, number, date or yes/no', () => {
  assert.equal(cellValueForWrite('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(cellValueForWrite('00123'), "'00123");
  assert.equal(cellValueForWrite('1/2'), "'1/2");
  assert.equal(cellValueForWrite('TRUE'), "'TRUE");
  assert.equal(cellValueForWrite('Pass'), "'Pass");
  assert.equal(cellValueForWrite(''), '');
  assert.equal(cellValueForWrite(null), '');
  assert.equal(cellValueForWrite(3), 3);
  assert.equal(cellValueForWrite(false), false);
});

test('cells side by side on a row go out as one write', () => {
  const runs = rowRuns([
    { row: 2, col: 3, value: 'd' }, { row: 2, col: 1, value: 'b' }, { row: 2, col: 2, value: 'c' },
    { row: 5, col: 1, value: 'x' }, { row: 2, col: 3, value: 'D' },
  ]);
  assert.deepEqual(runs, [{ row: 2, col: 1, values: ["'b", "'c", "'D"] }, { row: 5, col: 1, values: ["'x"] }]);
});

test('reads every sheet in order, anchored at A1, with whole-day dates as YYYY-MM-DD', async () => {
  const graph = fakeGraph();
  const survey = graph.sheet('Fire - Level 1', 0, [['Row ID', 'Item', 'Date'], ['rid-1', 'D-1', 46324], [], ['rid-3', '=SUM', '']]);
  survey.formats[1] = [null, null, 'm/d/yyyy'];
  const offset = graph.sheet('Offset', 1, [[], ['', '', 'x']]);
  const meta = graph.sheet('_SurveyMetadata', 2, [['k', 'v']], 'VeryHidden');
  const empty = graph.sheet('Empty', 3, []);
  graph.addFile('ITEM1', [meta, offset, survey, empty].map((s, i) => Object.assign(s, { position: [2, 1, 0, 3][i] })));
  const grid = await provider(graph).readGrid(FILE);
  assert.deepEqual(grid.sheets.map((s) => s.title), ['Fire - Level 1', 'Offset', '_SurveyMetadata', 'Empty']);
  assert.deepEqual(grid.sheets[0].rows, [['Row ID', 'Item', 'Date'], ['rid-1', 'D-1', '2026-10-29'], [], ['rid-3', '=SUM']]);
  assert.equal(grid.sheets[0].columnCount, 3);
  assert.deepEqual(grid.sheets[1].rows, [[], [null, null, 'x']]);
  assert.equal(grid.sheets[2].hidden, true);
  assert.deepEqual(grid.sheets[3].rows, []);
  assert.equal(graph.sessions.size, 1, 'one saving session for the whole read');
});

test('a failed formula reads as an error, never as its "#N/A" text', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['Row ID', 'Notes'], ['rid-1', '#N/A']]);
  graph.addFile('ITEM1', [s]);
  const grid = await provider(graph).readGrid(FILE);
  assert.deepEqual(grid.sheets[0].rows[1], ['rid-1', { error: '#N/A' }]);
});

test('writes single cells and a formula-looking note stays text', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['Row ID', 'Item', 'Notes', 'Answer'], ['rid-1', 'D-1', 'old', 'Fail']]);
  graph.addFile('ITEM1', [s]);
  const p = provider(graph);
  const before = await p.getVersion(FILE);
  await p.writeCells(FILE, [
    { sheetId: s.id, title: 'S', row: 1, col: 2, value: '=not a formula' },
    { sheetId: s.id, title: 'S', row: 1, col: 3, value: 'Pass' },
  ]);
  assert.deepEqual(s.cells[1], ['rid-1', 'D-1', '=not a formula', 'Pass']);
  assert.equal(graph.calls.filter((c) => c.startsWith('PATCH')).length, 1, 'neighbouring cells in one request');
  // Asks for the address only: a sparse write can span 10,000 cells, and the
  // whole range came back (252 KB for a 5,000-row column, real Graph 11-12).
  assert.ok(graph.calls.filter((c) => c.startsWith('PATCH')).every((c) => c.includes('$select=address')), graph.calls.join(' | '));
  assert.notEqual(await p.getVersion(FILE), before, 'cTag moves after a write');
  const [rid, note] = await p.readCells(FILE, [
    { sheetId: s.id, row: 1, col: 0 }, { sheetId: s.id, row: 1, col: 2 },
  ]);
  assert.deepEqual([rid, note], ['rid-1', '=not a formula']);
});

test('appends under the last used row and deletes rows highest first', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['Row ID', 'Item'], ['rid-1', 'A'], ['rid-2', 'B'], ['rid-3', 'C'], ['rid-4', 'D']]);
  const blank = graph.sheet('Blank', 1, []);
  graph.addFile('ITEM1', [s, blank]);
  const p = provider(graph);
  await p.appendRows(FILE, [
    { sheetId: s.id, title: 'S', rows: [['rid-5', 'E'], ['rid-6']], width: 2 },
    { sheetId: blank.id, title: 'Blank', rows: [['h1', 'h2']], width: 2 },
  ]);
  assert.deepEqual(s.cells.slice(5), [['rid-5', 'E'], ['rid-6', '']]);
  assert.deepEqual(blank.cells, [['h1', 'h2']]);
  // Rows are inserted (shift Down) before they are written, so a PM's unsaved
  // typing in that first empty row moves down instead of being lost.
  const inserts = graph.calls.filter((c) => c.endsWith('/insert'));
  assert.ok(inserts.some((c) => c.includes("range(address='A6:B7')")), inserts.join(' | '));
  await p.deleteRows(FILE, [{ sheetId: s.id, row: 1 }, { sheetId: s.id, row: 3 }]);
  assert.deepEqual(s.cells.map((r) => r[0]), ['Row ID', 'rid-2', 'rid-4', 'rid-5', 'rid-6']);
});

test('an append whose insert is refused still writes the rows under the list', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['Row ID', 'Item'], ['rid-1', 'A']]);
  graph.addFile('ITEM1', [s]);
  graph.refuseInsert = true;
  await provider(graph).appendRows(FILE, [{ sheetId: s.id, title: 'S', rows: [['rid-2', 'B']], width: 2, listCols: 2 }]);
  assert.deepEqual(s.cells.slice(2), [['rid-2', 'B']]);
});

test('reopens an expired session once and carries on', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['a']]);
  graph.addFile('ITEM1', [s]);
  const p = provider(graph);
  await p.writeCells(FILE, [{ sheetId: s.id, row: 0, col: 0, value: 'b' }]);
  graph.expireNext = true;
  await p.writeCells(FILE, [{ sheetId: s.id, row: 0, col: 0, value: 'c' }]);
  assert.equal(s.cells[0][0], 'c');
  assert.equal(graph.calls.filter((c) => c.endsWith('createSession')).length, 2);
});

test('opens a new session after Graph\'s idle timeout instead of using a stale one', async () => {
  const graph = fakeGraph();
  const s = graph.sheet('S', 0, [['a']]);
  graph.addFile('ITEM1', [s]);
  let clock = 0;
  const p = provider(graph, { now: () => clock });
  await p.writeCells(FILE, [{ sheetId: s.id, row: 0, col: 0, value: 'b' }]);
  clock += 5 * 60 * 1000;
  await p.writeCells(FILE, [{ sheetId: s.id, row: 0, col: 0, value: 'c' }]);
  assert.equal(graph.calls.filter((c) => c.endsWith('createSession')).length, 2);
});

test('personal OneDrive is refused before any cell call', async () => {
  const graph = fakeGraph({ driveType: 'personal' });
  graph.addFile('ITEM1', [graph.sheet('S', 0, [['a']])]);
  const p = provider(graph);
  await assert.rejects(p.readGrid(FILE), (e) => e.status === 409 && e.code === 'personal-onedrive');
  await assert.rejects(p.createFile({ title: 'X', layout: { scopes: [] } }), (e) => e.code === 'personal-onedrive');
  assert.equal(graph.calls.some((c) => c.includes('createSession')), false);
});

test('Graph errors keep their status and the retry wait', async () => {
  const p = createMsGraphProvider({
    getAccessToken: async () => 'tok-1', baseUrl: BASE,
    fetch: async () => ({ ok: false, status: 429, headers: { get: (k) => (k === 'retry-after' ? '7' : null) }, text: async () => '{"error":{"code":"TooManyRequests","message":"slow down"}}' }),
  });
  await assert.rejects(p.getVersion(FILE), (e) => e.status === 429 && e.retryAfterMs === 7000 && e.message === 'slow down');
  const missing = fakeGraph();
  await assert.rejects(provider(missing).getVersion(msgraphFileId('b!drive', 'GONE')), (e) => e.status === 404);
});

test('creates a workbook in the Survey folder with one sheet per scope', async () => {
  const graph = fakeGraph();
  const p = provider(graph);
  const layout = {
    scopes: [
      { scopeId: 'm:cat1', title: 'Fire - L1', columns: [
        { key: 'rowId', header: 'Row ID' }, { key: 'item', header: 'Item' }, { key: 'entity', header: 'Entity' },
        { key: 'answer:q1', header: 'Works?' }, { key: 'answer:q2', header: 'Note', item: { kind: 'text' } },
      ] },
      { scopeId: 'm:cat2', title: 'Fire - L2', columns: [{ key: 'rowId', header: 'Row ID' }, { key: 'notes', header: 'Notes' }] },
    ],
    entities: [{ id: 'e1', name: 'Smoke detector', color: 'rgba(255, 0, 0, 0.4)' }, { id: 'e2', name: 'Pull station' }],
    answerValues: ['Pass', 'Fail', 'N/A'],
  };
  const made = await p.createFile({ title: 'Fire/Level 1', layout, answerFills: [
    { value: 'Pass', argb: 'FFCEEED0' }, { value: 'Fail', argb: 'FFF6C9CE' }, { value: 'N/A', argb: 'FFA6A6A6' },
  ] });
  assert.match(made.fileId, /^drives\/b!drive\/items\/NEW-1$/);
  assert.equal(made.url, 'https://x.sharepoint.com/Doc.aspx?sourcedoc=NEW-1');
  assert.equal(made.title, 'Fire-Level 1 1', 'the name OneDrive really gave it, shown in the panel');
  const file = graph.files.get('NEW-1');
  assert.deepEqual(file.sheets.map((s) => s.name), ['Fire - L1', 'Fire - L2']);
  assert.deepEqual(file.sheets[0].cells[0], ['Row ID', 'Item', 'Entity', 'Works?', 'Note']);
  assert.deepEqual(file.sheets[1].cells[0], ['Row ID', 'Notes']);
  assert.deepEqual(made.sheetIds, { 'm:cat1': '{Fire - L1-id}', 'm:cat2': '{Fire - L2-id}' });
  // One upload and two look-ups: no per-sheet set-up calls (owner: "needs to be nearly instant").
  assert.deepEqual(graph.calls.filter((c) => !c.startsWith('POST') || !c.endsWith('createSession')).map((c) => c.split('?')[0].replace(/drives\/[^ ]+\/workbook\//, 'workbook/')),
    ['GET me/drive', 'PUT me/drive/root:/Survey/Fire-Level 1.xlsx:/content', 'GET workbook/worksheets', 'GET drives/b!drive/items/NEW-1']);
  // Formatted like the app's Export data workbook.
  const ws = file.book.worksheets[0];
  assert.equal(ws.getColumn(1).hidden, true, 'Row ID column hidden');
  assert.equal(ws.views[0].state, 'frozen');
  assert.equal(ws.views[0].ySplit, 1);
  assert.equal(ws.getCell('A1').fill.fgColor.argb, 'FFBFBFBF', 'grey header');
  assert.equal(ws.getCell('B1').border.top.style, 'thin');
  assert.equal(ws.getColumn(2).width, 24);
  assert.equal(ws.getColumn(5).width, 15);
  assert.equal(ws.getCell('C2').dataValidation.formulae[0], '"Smoke detector,Pull station"');
  assert.equal(ws.getCell('D2').dataValidation.formulae[0], '"Pass,Fail,N/A"');
  assert.equal(ws.getCell('E2').dataValidation?.type, undefined, 'a typed answer has no list');
  const rules = ws.conditionalFormattings.flatMap((cf) => cf.rules.map((r) => ({ ref: cf.ref, ...r })));
  assert.ok(rules.some((r) => r.ref === 'B2:B1000' && /COUNTIF/.test(r.formulae[0])), 'repeated item names in red');
  assert.ok(rules.some((r) => r.ref === 'A2:E1000' && /COUNTA/.test(r.formulae[0])), 'borders on rows with data');
  assert.deepEqual(rules.filter((r) => r.ref === 'D2:D1000').map((r) => r.formulae[0]), ['"Pass"', '"Fail"', '"N/A"']);
  assert.deepEqual(rules.filter((r) => r.ref === 'C2:C1000').map((r) => [r.formulae[0], r.style.fill.bgColor.argb]), [['"Smoke detector"', 'FFFF0000']], 'each entity in its colour');
  const more = await p.addTabs(made.fileId, [{ scopeId: 'm:cat3', title: 'Fire - L3', columns: [{ key: 'rowId', header: 'Row ID' }] }], layout);
  assert.deepEqual(more, { 'm:cat3': '{Fire - L3-id}' });
  // Excel refuses names over 31 characters or holding []:*?/\ (Google takes
  // 100): a category added later with a long name failed every round.
  const long = await p.addTabs(made.fileId, [
    { scopeId: 'm:cat4', title: 'Fire Alarm Devices: East Wing - Level 3', columns: [{ key: 'rowId', header: 'Row ID' }] },
    { scopeId: 'm:cat5', title: 'Fire - L1', columns: [{ key: 'rowId', header: 'Row ID' }] },
  ], layout);
  assert.deepEqual(long, { 'm:cat4': '{Fire Alarm Devices- East Wing --id}', 'm:cat5': '{Fire - L1 (2)-id}' }, 'Excel-safe, clear of the sheets already there');
});

test('no drop-down when Excel could not hold the list', () => {
  const long = { answerValues: Array.from({ length: 60 }, (_, i) => `Choice ${i}`) };
  assert.equal(dropDownChoices({ key: 'answer:q' }, long), null);
  assert.equal(dropDownChoices({ key: 'answer:q' }, { answerValues: ['Yes, done', 'No'] }), null);
  assert.equal(dropDownChoices({ key: 'answer:q', item: { kind: 'choice' } }, { answerValues: ['Y', 'N'] }), 'Y,N');
  assert.equal(dropDownChoices({ key: 'notes' }, { answerValues: ['Y'] }), null);
});

test('the built-in blank workbook is a real .xlsx', async () => {
  const book = await new ExcelJS.Workbook().xlsx.load(Buffer.from(blankWorkbookBytes()));
  assert.deepEqual(book.worksheets.map((w) => w.name), ['Sheet1']);
});

test('tabs added later go out in three batches, with small answers and no dead calls', async () => {
  const graph = fakeGraph();
  const p = provider(graph);
  const layout = {
    scopes: ['A', 'B', 'C'].map((t) => ({ scopeId: `m:${t}`, title: t, columns: [
      { key: 'rowId', header: 'Row ID' }, { key: 'item', header: 'Item' }, { key: 'entity', header: 'Entity' },
      { key: 'answer:q1', header: 'Q1' }, { key: 'answer:q2', header: 'Q2' }, { key: 'answer:h', header: 'Height', item: { kind: 'number' } },
      { key: 'notes', header: 'Notes' },
    ] })),
    entities: [{ id: 'e1', name: 'Door' }],
    answerValues: ['Pass', 'Fail'],
  };
  const made = await p.createFile({ title: 'Runs', layout: { ...layout, scopes: [] } });
  const before = graph.calls.length;
  const ids = await p.addTabs(made.fileId, layout.scopes, layout);
  const calls = graph.calls.slice(before);
  assert.deepEqual(Object.keys(ids), ['m:A', 'm:B', 'm:C']);
  const sheets = graph.files.get('NEW-1').sheets;
  assert.deepEqual(['A', 'B', 'C'].map((t) => sheets.find((sh) => sh.name === t)?.id), Object.values(ids), 'ids match the tabs, in order');
  for (const t of ['A', 'B', 'C']) {
    const sh = sheets.find((x) => x.name === t);
    assert.deepEqual(sh.cells[0], ['Row ID', 'Item', 'Entity', 'Q1', 'Q2', 'Height', 'Notes']);
    assert.equal(sh.hidden[0], 'A:A');
  }
  // One GET of the tab names and a few batches (adds, set-up, then formats
  // at 20 a batch), not about nine calls a tab.
  // (The fake logs each request inside a batch too.)
  assert.equal(calls.filter((c) => c.endsWith('$batch')).length, 4, calls.join(' | '));
  const direct = calls.filter((c) => !c.endsWith('$batch') && !/worksheets\/add|range\(/.test(c));
  assert.ok(direct.length <= 2, `only the session and the tab names outside a batch: ${direct.join(' | ')}`);
  // Graph has no data-validation or freeze-panes API: never asked.
  assert.ok(!graph.calls.some((c) => /dataValidation|freezePanes/.test(c)), 'no dead calls');
  // Range writes ask for the address only, so Graph does not echo whole ranges.
  const writes = graph.calls.filter((c) => /PATCH .*range\(/.test(c) && !/\/format/.test(c));
  assert.ok(writes.length && writes.every((c) => c.includes('$select=address')), writes.join(' | '));
  const formats = writes.filter((c) => /2:[A-Z]+1000'\)/.test(c));
  assert.equal(formats.length, 6, `two text runs (A-E, G) a tab, got ${formats.join(' | ')}`);
  assert.deepEqual(sheets.find((x) => x.name === 'B').textRuns, ['A2:E1000', 'G2:G1000']);
  // The look a new workbook has, as far as Graph can set it: the export's
  // widths, a grey wrapped header and notes that wrap.
  assert.deepEqual(sheets.find((x) => x.name === 'B').looks, [
    'A1:A1/format {"columnWidth":87.75}', 'B1:B1/format {"columnWidth":129.75}',
    'C1:F1/format {"columnWidth":82.5}', 'G1:G1/format {"columnWidth":266.25}',
    'A1:G1/format {"horizontalAlignment":"Center","verticalAlignment":"Center","wrapText":true}',
    'A1:G1/format/fill {"color":"#BFBFBF"}',
    'G2:G1000/format {"wrapText":true,"verticalAlignment":"Center"}',
  ]);
});

test('columnRuns groups neighbours with the same value', () => {
  const cols = ['t', 't', null, 'x', 'x', 't'].map((v) => ({ v }));
  assert.deepEqual(columnRuns(cols, (c) => c.v), [
    { from: 0, to: 1, value: 't' }, { from: 3, to: 4, value: 'x' }, { from: 5, to: 5, value: 't' },
  ]);
});

test('a workbook goes in the folder picked, and folders can be listed', async () => {
  const graph = fakeGraph();
  graph.folders = { '': ['Survey', 'Jobs', 'Clients'], Jobs: ['2026 Hospital'] };
  const p = provider(graph);
  // Only folders, sorted; files are left out.
  assert.deepEqual(await p.listFolders(''), { folders: ['Clients', 'Jobs', 'Survey'], places: [] });
  assert.deepEqual(await p.listFolders('Jobs'), { folders: ['2026 Hospital'], places: [] });
  assert.deepEqual(await p.listFolders('Gone'), { folders: [], places: [] }, 'a folder that is not there lists nothing');
  const layout = { scopes: [{ scopeId: 'm:c', title: 'Doors', columns: [{ key: 'rowId', header: 'Row ID' }] }], entities: [], answerValues: [] };
  const made = await p.createFile({ title: 'Floor 2 survey', layout, folder: 'Jobs/2026 Hospital' });
  assert.equal(made.folder, 'Jobs/2026 Hospital');
  assert.equal(graph.files.get('NEW-1').path, 'Jobs/2026 Hospital/Floor 2 survey');
  const top = await p.createFile({ title: 'Top', layout, folder: '' });
  assert.equal(top.folder, '');
  assert.equal(graph.files.get('NEW-2').path, 'Top');
  const plain = await p.createFile({ title: 'Plain', layout });
  assert.equal(plain.folder, 'Survey', 'the Survey folder by default');
  assert.equal(graph.files.get('NEW-3').path, 'Survey/Plain');
});

test('SharePoint: a shortcut in My files or a pasted folder link is a place to save, browse and sync', async () => {
  const graph = fakeGraph();
  graph.folders = { '': ['Survey'] };
  graph.shortcuts = [{ name: 'Kal Voe Team - Documents', driveId: 'b!team', itemId: 'TEAMROOT' }];
  graph.remote = { TEAMROOT: { name: 'Documents', folders: { '': ['Jobs'], Jobs: ['2026 Hospital'] } } };
  const link = 'https://kalvoe.sharepoint.com/:f:/s/Team/EabcFolder?e=x1';
  graph.shared = {
    [link]: { id: 'TEAMROOT', name: 'Documents', folder: { childCount: 1 }, parentReference: { driveId: 'b!team' } },
    'https://kalvoe.sharepoint.com/:x:/s/Team/EabcFile': { id: 'F1', name: 'Book.xlsx', file: {}, parentReference: { driveId: 'b!team' } },
  };
  const p = provider(graph);
  const top = await p.listFolders('');
  assert.deepEqual(top.places, [{ name: 'Kal Voe Team - Documents', folder: '~b!team~TEAMROOT' }], 'the shortcut shows as a place');
  assert.deepEqual((await p.listFolders('~b!team~TEAMROOT')).folders, ['Jobs']);
  assert.deepEqual((await p.listFolders('~b!team~TEAMROOT/Jobs')).folders, ['2026 Hospital']);
  assert.deepEqual(await p.resolveFolderLink(link), { folder: '~b!team~TEAMROOT', name: 'Documents' });
  await assert.rejects(p.resolveFolderLink('https://kalvoe.sharepoint.com/:x:/s/Team/EabcFile'), (e) => e.code === 'not_a_folder');
  await assert.rejects(p.resolveFolderLink('https://kalvoe.sharepoint.com/nope'), (e) => e.code === 'bad_folder_link');
  // Teams' own links are not sharing links: a channel link opens the
  // channel's Files folder, a file link the SharePoint file it names.
  const GROUP = '0a1b2c3d-1111-2222-3333-444455556666';
  graph.channelFolders = { [`${GROUP}/19:abc@thread.tacv2`]: { id: 'CHANROOT', name: 'General', folder: { childCount: 2 }, parentReference: { driveId: 'b!team' } } };
  const channelLink = `https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/General?groupId=${GROUP}&tenantId=t1`;
  assert.deepEqual(await p.resolveFolderLink(channelLink), { folder: '~b!team~CHANROOT', name: 'General' });
  assert.deepEqual(await p.resolveFolderLink(channelLink.replace('teams.microsoft.com', 'teams.cloud.microsoft')), { folder: '~b!team~CHANROOT', name: 'General' });
  await assert.rejects(p.resolveFolderLink(`https://teams.microsoft.com/l/channel/19%3Anope%40thread.tacv2/Gone?groupId=${GROUP}`), (e) => e.code === 'bad_folder_link');
  const teamsFile = `https://teams.microsoft.com/l/file/5E0DE993-A68A-4F2D-B6C4-2D7B9D1D6A3C?tenantId=t1&fileType=xlsx&objectUrl=${encodeURIComponent('https://kalvoe.sharepoint.com/:x:/s/Team/EabcFile')}&serviceName=teams`;
  await assert.rejects(p.resolveFolderLink(teamsFile), (e) => e.code === 'not_a_folder', 'the file behind a Teams file link was found');
  const layout = { scopes: [{ scopeId: 'm:c', title: 'Doors', columns: [{ key: 'rowId', header: 'Row ID' }] }], entities: [], answerValues: [] };
  const made = await p.createFile({ title: 'Floor 2', layout, folder: '~b!team~TEAMROOT/Jobs/2026 Hospital' });
  const file = graph.files.get('NEW-1');
  assert.equal(file.at, 'drives/b!team/items/TEAMROOT', 'made in the team library, not the person\'s OneDrive');
  assert.equal(file.path, 'Jobs/2026 Hospital/Floor 2');
  assert.equal(made.folderLabel, 'Documents › Jobs › 2026 Hospital');
  assert.ok(graph.calls.includes('GET drives/b!team?$select=id,driveType'), 'the library\'s own drive is checked for work/school');
});

test('cells one under another in the same columns go out as one block (300 notes = one write)', () => {
  const notes = Array.from({ length: 300 }, (_, i) => ({ sheetId: 's', row: i + 1, col: 7, value: `n${i}` }));
  const blocks = cellBlocks(notes);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].row, 1);
  assert.equal(blocks[0].values.length, 300);
  assert.deepEqual(blocks[0].values[0], ["'n0"]);
  // A gap or a different width starts a new block; side-by-side runs stack together.
  const mixed = cellBlocks([
    { row: 1, col: 2, value: 'a' }, { row: 1, col: 3, value: 'b' },
    { row: 2, col: 2, value: 'c' }, { row: 2, col: 3, value: 'd' },
    { row: 4, col: 2, value: 'e' },
    { row: 5, col: 2, value: 'f' }, { row: 5, col: 3, value: 'g' },
  ]);
  assert.deepEqual(mixed.map((b) => [b.row, b.col, b.values.length, b.values[0].length]), [[4, 2, 1, 1], [1, 2, 2, 2], [5, 2, 1, 2]]);
});

test('scattered cells go out as one sparse write, null for every cell left alone', () => {
  // 20 notes spread down 300 rows, plus a stamp beside one: one rectangle.
  const cells = Array.from({ length: 20 }, (_, i) => ({ sheetId: 's', row: 5 + i * 13, col: 7, value: `n${i}` }));
  cells.push({ sheetId: 's', row: 18, col: 5, value: 'IC' }, { sheetId: 's', row: 5, col: 7, value: 'last wins' });
  const [one, ...rest] = sparseBlocks(cells);
  assert.equal(rest.length, 0);
  assert.deepEqual([one.row, one.col, one.values.length, one.values[0].length], [5, 5, 248, 3]);
  assert.deepEqual(one.values[0], [null, null, "'last wins"]);
  assert.deepEqual(one.values[1], [null, null, null]);
  assert.deepEqual(one.values[13], ["'IC", null, "'n1"]);
  assert.equal(one.values.flat().filter((v) => v !== null).length, 21);
  // Blank stays a real write (it clears the cell); only cells not asked for are null.
  assert.deepEqual(sparseBlocks([{ row: 1, col: 1, value: '' }])[0].values, [['']]);
  // Over the size cap a new band starts, each spanning only its own columns.
  const bands = sparseBlocks([{ row: 0, col: 0, value: 'a' }, { row: 3, col: 0, value: 'b' }, { row: 4, col: 9, value: 'c' }, { row: 9, col: 9, value: 'd' }], 8);
  assert.deepEqual(bands.map((b) => [b.row, b.col, b.values.length, b.values[0].length]), [[0, 0, 4, 1], [4, 9, 6, 1]]);
});

test('a workbook the PM already has opens from its pasted link; folders, other files and bad links are told apart', async () => {
  const graph = fakeGraph();
  const book = 'https://kalvoe.sharepoint.com/:x:/s/Team/EabcBook?e=1';
  graph.shared = {
    [book]: { id: 'B1', name: 'Hospital tracker.xlsx', file: {}, webUrl: 'https://kalvoe.sharepoint.com/Team/Hospital%20tracker.xlsx', parentReference: { driveId: 'b!team', name: 'Jobs' } },
    'https://kalvoe.sharepoint.com/:f:/s/Team/EabcFolder': { id: 'F1', name: 'Jobs', folder: { childCount: 2 }, parentReference: { driveId: 'b!team' } },
    'https://kalvoe.sharepoint.com/:x:/s/Team/EabcOld': { id: 'O1', name: 'Old tracker.xls', file: {}, parentReference: { driveId: 'b!team' } },
  };
  const p = provider(graph);
  assert.deepEqual(await p.openFile(book), {
    fileId: 'drives/b!team/items/B1',
    url: 'https://kalvoe.sharepoint.com/Team/Hospital%20tracker.xlsx',
    title: 'Hospital tracker',
    folderLabel: 'Jobs',
  });
  await assert.rejects(p.openFile('https://kalvoe.sharepoint.com/:f:/s/Team/EabcFolder'), (e) => e.code === 'not_a_file');
  await assert.rejects(p.openFile('https://kalvoe.sharepoint.com/:x:/s/Team/EabcOld'), (e) => e.code === 'not_xlsx');
  await assert.rejects(p.openFile('https://kalvoe.sharepoint.com/nope'), (e) => e.code === 'bad_file_link');
});

test('tabs added to a workbook are named apart from the sheets already in it', async () => {
  const { namedApart } = await import('../supabase/functions/_shared/sheetSync/round.js');
  const scopes = [{ scopeId: 'a', title: 'Doors - L1' }, { scopeId: 'b', title: 'Cameras - L1' }, { scopeId: 'c', title: 'Summary' }];
  assert.deepEqual(namedApart(scopes, ['Summary', 'doors - l1', 'Doors - L1 (2)']).map((s) => s.title), ['Doors - L1 (3)', 'Cameras - L1', 'Summary (2)']);
});

test('shownText: what Excel shows for a formatted number, never for plain or broken cells', () => {
  assert.equal(shownText(0.5, '50%', '0%'), '50%');
  assert.equal(shownText(1200, '$1,200 ', '"$"#,##0_);("$"#,##0)'), '$1,200', 'format padding trimmed');
  assert.equal(shownText(46024, '2-Jan', 'd-mmm'), '2-Jan');
  assert.equal(shownText(1200, '1200', 'General'), null, 'General: the value itself');
  assert.equal(shownText('50%', '50%', '@'), null, 'text is already text');
  assert.equal(shownText(1e9, '#####', '0'), null, 'a column too narrow to show it');
  assert.equal(shownText(0, '#DIV/0!', '0%', 'Error'), null);
  assert.equal(shownText(5, '', '0'), null);
});

test('linkItemPath: Teams file and channel links go where Graph can open them; every other link goes to /shares', () => {
  const sp = 'https://kalvoe.sharepoint.com/sites/Team/Shared%20Documents/General/A-201.pdf';
  assert.equal(linkItemPath(sp), `shares/${shareIdOf(sp)}/driveItem`);
  // Teams writes the file's address with %20 or with a plain space.
  for (const inLink of [sp, sp.replace('%20', ' ')]) {
    assert.equal(
      linkItemPath(`https://teams.microsoft.com/l/file/ABC?tenantId=t&fileType=pdf&objectUrl=${encodeURIComponent(inLink)}&baseUrl=x`),
      `shares/${shareIdOf(sp)}/driveItem`,
    );
  }
  const group = '0a1b2c3d-1111-2222-3333-444455556666';
  assert.equal(
    linkItemPath(`https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/Site%20Walks?groupId=${group}&tenantId=t`),
    `teams/${group}/channels/19%3Aabc%40thread.tacv2/filesFolder`,
  );
  // A Teams link with nothing Graph can use, a look-alike host and a link
  // that is not an address at all: left to /shares, which refuses them.
  for (const odd of [
    'https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/General?groupId=not-a-guid',
    'https://teams.microsoft.com/l/file/ABC?objectUrl=javascript:alert(1)',
    `https://teams.microsoft.com.evil.example/l/file/ABC?objectUrl=${encodeURIComponent(sp)}`,
    'not a link',
  ]) assert.equal(linkItemPath(odd), `shares/${shareIdOf(odd)}/driveItem`, odd);
});
