// scripts/e2e-fake-msgraph.mjs — a fake Microsoft (sign-in + the Graph Excel
// API) for the live sheet sync tests, so they run with no Microsoft account,
// key or network. It keeps workbooks in memory and answers only the calls
// supabase/functions/_shared/sheetSync/providers/msgraph.js and msgraphAuth.js
// make. Like real Excel, a value written without a leading apostrophe is read
// the way typing is ("12" becomes a number, "TRUE" a yes/no), so a test sees
// it if the adapter ever stops keeping text as text. Test hooks under /__fake/
// edit a workbook the way a PM typing in Excel would.
//
// Node tests call fakeMsgraphHandler(request) directly; the signed-in E2E stack
// serves it as an edge function in its own workdir only, never deployed.
// No imports, so Deno and Node both load it.

const store = globalThis.__fakeMsgraph || (globalThis.__fakeMsgraph = {
  files: new Map(), codes: new Map(), sessions: new Set(), next: 1, driveType: 'business',
});

export const FAKE_MS_EMAIL = 'pm@contoso.example';
const DRIVE = 'b!fake-drive';

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});
const gErr = (status, code, message) => json(status, { error: { code, message } });

// The sheets (names and header rows) of an uploaded .xlsx. Only reads what
// liveWorkbook.js writes: stored (uncompressed) entries, inline-string headers.
function uploadedSheets(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const parts = {};
  for (let at = 0; at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50;) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const start = at + 30 + nameLength + view.getUint16(at + 28, true);
    parts[decoder.decode(bytes.subarray(at + 30, at + 30 + nameLength))] = decoder.decode(bytes.subarray(start, start + size));
    at = start + size;
  }
  const unescape = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const names = [...(parts['xl/workbook.xml'] || '').matchAll(/<sheet name="([^"]*)"/g)].map((m) => unescape(m[1]));
  return names.map((name, i) => {
    const xml = parts[`xl/worksheets/sheet${i + 1}.xml`] || '';
    const row = /<row r="1">(.*?)<\/row>/.exec(xml)?.[1] || '';
    const letter = (n) => { let out = ''; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) out = String.fromCharCode(65 + ((x - 1) % 26)) + out; return out; };
    const cols = [...xml.matchAll(/<col min="(\d+)"[^>]*?style="(\d+)"[^>]*?\/>/g)];
    // Which cell styles are text ("@") and which wrap, from styles.xml.
    const xfs = [...(/<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(parts['xl/styles.xml'] || '')?.[1] || '').matchAll(/<xf\b[^>]*?(?:\/>|>.*?<\/xf>)/g)].map((m) => m[0]);
    const styled = (test) => cols.filter((m) => test(xfs[+m[2]] || '')).map((m) => `${letter(+m[1])}2:${letter(+m[1])}1000`);
    return {
      name,
      header: [...row.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => unescape(m[1])),
      hidden: cols.filter((m) => /hidden="1"/.test(m[0])).map((m) => `${letter(+m[1])}:${letter(+m[1])}`),
      frozen: Number(/ySplit="(\d+)"/.exec(xml)?.[1] || 0),
      textColumns: styled((xf) => /numFmtId="49"/.test(xf)),
      wrapColumns: styled((xf) => /wrapText="1"/.test(xf)),
      validations: Object.fromEntries([...xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"[^>]*><formula1>"(.*?)"<\/formula1>/g)]
        .map((m) => [m[1], unescape(m[2]).replace(/""/g, '"')])),
    };
  });
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const escapeXml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// A zip of [name, text, deflate?] parts with its central directory.
async function zipOf(parts) {
  const enc = new TextEncoder();
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, text, deflate] of parts) {
    const raw = enc.encode(text); const data = deflate ? await deflateRaw(raw) : raw; const nm = enc.encode(name);
    const head = new Uint8Array(30 + nm.length); const hv = new DataView(head.buffer);
    hv.setUint32(0, 0x04034b50, true); hv.setUint16(4, 20, true); hv.setUint16(8, deflate ? 8 : 0, true);
    hv.setUint32(14, crc32(raw), true); hv.setUint32(18, data.length, true); hv.setUint32(22, raw.length, true); hv.setUint16(26, nm.length, true);
    head.set(nm, 30);
    const cen = new Uint8Array(46 + nm.length); const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(16, crc32(raw), true); cv.setUint32(20, data.length, true); cv.setUint32(24, raw.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, offset, true);
    cen.set(nm, 46);
    locals.push(head, data); centrals.push(cen); offset += head.length + data.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, parts.length, true); ev.setUint16(10, parts.length, true); ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
  return new Blob([...locals, ...centrals, end]).arrayBuffer();
}
// Sheet parts are numbered out of tab order (sheet10 first), so the rels decide.
function xlsxOf(f) {
  const n = f.sheets.length;
  const part = (i) => `worksheets/sheet${n - i}.xml`;
  const ref = (g) => `${colName(g.c1)}${g.r1 + 1}:${colName(g.c2)}${g.r2 + 1}`;
  const cellXml = (v, r, c) => (v === '' || v == null ? '' : typeof v === 'number'
    ? `<c r="${colName(c)}${r + 1}"><v>${v}</v></c>`
    : `<c r="${colName(c)}${r + 1}" t="inlineStr"><is><t>${escapeXml(v)}</t></is></c>`);
  const dataOf = (cells) => `<sheetData>${cells.map((row, r) => `<row r="${r + 1}">${(row || []).map((v, c) => cellXml(v, r, c)).join('')}</row>`).join('')}</sheetData>`;
  return zipOf([
    ['xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${f.sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`, false],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships>${f.sheets.map((s, i) => `<Relationship Target="${part(i)}" Id="rId${i + 1}" Type="worksheet"/>`).join('')}</Relationships>`, false],
    ...f.sheets.map((s, i) => {
      const { cells, merges = [] } = s.saved || s;
      return [`xl/${part(i)}`, `<?xml version="1.0"?><worksheet>${dataOf(cells)}${merges.length ? `<mergeCells count="${merges.length}">${merges.map((g) => `<mergeCell ref="${ref(g)}"/>`).join('')}</mergeCells>` : ''}</worksheet>`, true];
    }),
  ]);
}

export function resetFakeMsgraph() {
  store.files.clear();
  store.codes.clear();
  store.sessions.clear();
  store.driveType = 'business';
}

// The whole store as text, and back. The signed-in E2E stack keeps it in its
// own Storage between edge workers (scripts/e2e-fake-persist.mjs), since the
// edge runtime retires a worker, and the Maps in it, every few minutes.
export function dumpFakeMsgraph() {
  return JSON.stringify({ files: [...store.files], codes: [...store.codes], sessions: [...store.sessions], next: store.next, driveType: store.driveType });
}

export function loadFakeMsgraph(text) {
  const saved = JSON.parse(text);
  store.files = new Map(saved.files);
  store.codes = new Map(saved.codes);
  store.sessions = new Set(saved.sessions);
  store.next = saved.next;
  store.driveType = saved.driveType;
}

// What Excel stores for a value written through the API.
function typed(value) {
  if (typeof value !== 'string') return value ?? '';
  if (value.startsWith("'")) return value.slice(1);
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  return value;
}

const colIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colName = (index) => { let n = index + 1; let out = ''; while (n > 0) { out = String.fromCharCode(65 + ((n - 1) % 26)) + out; n = Math.floor((n - 1) / 26); } return out; };
// 'B2:D1000' -> ['B2:B1000', 'C2:C1000', 'D2:D1000']: one entry per column, however
// the provider groups its calls.
const perColumn = (a) => Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => `${colName(a.c1 + i)}${a.r1 + 1}:${colName(a.c1 + i)}${a.r2 + 1}`);
function parseAddress(address) {
  const rows = /^(\d+):(\d+)$/.exec(address);
  if (rows) return { r1: +rows[1] - 1, r2: +rows[2] - 1, wholeRows: true };
  const cols = /^([A-Z]+):([A-Z]+)$/.exec(address);
  if (cols) return { c1: colIndex(cols[1]), c2: colIndex(cols[2]), wholeCols: true };
  const [a, b = a] = address.split(':');
  const pa = /^([A-Z]+)(\d+)$/.exec(a);
  const pb = /^([A-Z]+)(\d+)$/.exec(b);
  if (!pa || !pb) return null;
  return { r1: +pa[2] - 1, c1: colIndex(pa[1]), r2: +pb[2] - 1, c2: colIndex(pb[1]) };
}

// Who changed the workbook last (driveItem lastModifiedBy). Graph writes are
// the signed-in account's; /__fake edits are a teammate unless the test names
// someone (`by`, `at`).
export const FAKE_WORKBOOK_EDITOR = Object.freeze({ displayName: 'Jamie Field', email: 'jamie@example.com' });
const touch = (f, by = null, at = null) => {
  f.version += 1;
  f.modifiedBy = by || { displayName: 'Pat Manager', email: FAKE_MS_EMAIL };
  f.modifiedAt = at || new Date().toISOString();
};
function setCell(sheet, row, col, value) {
  while (sheet.cells.length <= row) sheet.cells.push([]);
  sheet.cells[row][col] = value;
  if (sheet.shown?.[row]) delete sheet.shown[row][col];
}
const formatAt = (sheet, r, c) => sheet.formats?.[r]?.[c]
  || ((sheet.textColumns || []).some((t) => { const q = parseAddress(t); return q && c >= q.c1 && c <= q.c2 && r >= q.r1 && r <= q.r2; }) ? '@' : 'General');
function setFormat(sheet, row, col, format) {
  sheet.formats = sheet.formats || [];
  sheet.formats[row] = sheet.formats[row] || [];
  sheet.formats[row][col] = format;
}
// A person typing into a cell the way Excel takes it: a text ("@") cell keeps
// what they typed; any other cell turns "50%", "$1,200" or "1,200" into a
// number with a format that shows it as typed (real Excel 11-15).
function typeLikeExcel(sheet, row, col, text) {
  if (typeof text !== 'string' || formatAt(sheet, row, col) === '@') { setCell(sheet, row, col, text); return; }
  const plain = text.replace(/[$,%]/g, '');
  const number = /^-?\d+(\.\d+)?$/.test(plain) && /^\$?-?[\d,]+(\.\d+)?%?$/.test(text) ? Number(plain) : null;
  if (number === null) { setCell(sheet, row, col, typed(text)); return; }
  const percent = text.endsWith('%');
  setCell(sheet, row, col, percent ? number / 100 : number);
  setFormat(sheet, row, col, percent ? '0%' : text.startsWith('$') ? '"$"#,##0_);("$"#,##0)' : text.includes(',') ? '#,##0' : 'General');
  // Excel pads a money format with a space where a closing bracket would go.
  if (percent || text.includes(',') || text.startsWith('$')) {
    sheet.shown = sheet.shown || [];
    sheet.shown[row] = sheet.shown[row] || [];
    sheet.shown[row][col] = text.startsWith('$') ? `${text} ` : text;
  }
}
const cellAt = (sheet, r, c) => sheet.cells[r]?.[c] ?? '';
const newSheet = (name, position) => ({ id: `{${String(store.next++).padStart(8, '0')}-0001-0000-0000-000000000000}`, name, position, visibility: 'Visible', cells: [], hidden: [], frozen: 0, validations: {} });

function usedRange(sheet) {
  let r1 = Infinity; let c1 = Infinity; let r2 = -1; let c2 = -1;
  sheet.cells.forEach((row, r) => (row || []).forEach((v, c) => {
    if (v !== '' && v != null) { r1 = Math.min(r1, r); r2 = Math.max(r2, r); c1 = Math.min(c1, c); c2 = Math.max(c2, c); }
  }));
  if (r2 < 0) return { rowIndex: 0, columnIndex: 0, rowCount: 1, columnCount: 1, values: [['']], text: [['']], numberFormat: [['General']] };
  const box = (fn) => Array.from({ length: r2 - r1 + 1 }, (_, r) => Array.from({ length: c2 - c1 + 1 }, (_, c) => fn(r + r1, c + c1)));
  return {
    rowIndex: r1, columnIndex: c1, rowCount: r2 - r1 + 1, columnCount: c2 - c1 + 1,
    values: box((r, c) => cellAt(sheet, r, c)),
    text: box((r, c) => sheet.shown?.[r]?.[c] ?? String(cellAt(sheet, r, c))),
    numberFormat: box((r, c) => sheet.formats?.[r]?.[c] || 'General'),
  };
}

function itemJson(id, f) {
  return {
    id, name: f.name, cTag: `"c:{${id}},${f.version}"`, eTag: `"{${id}},${f.version}"`,
    webUrl: `https://contoso.sharepoint.example/Survey/${encodeURIComponent(f.name)}`,
    parentReference: { driveId: DRIVE, driveType: store.driveType },
    ...(f.modifiedBy ? { lastModifiedBy: { user: { displayName: f.modifiedBy.displayName, email: f.modifiedBy.email } } } : {}),
    ...(f.modifiedAt ? { lastModifiedDateTime: f.modifiedAt } : {}),
  };
}

function authed(req) {
  return /^Bearer fake-ms-access-\d+$/.test(req.headers.get('authorization') || '');
}

/** Request -> Response, for every fake Microsoft URL under any base path. */
export async function fakeMsgraphHandler(req) {
  const url = new URL(req.url);
  const at = url.pathname.search(/\/oauth2\/v2\.0\/|\/v1\.0\/|\/__fake(\/|$)/);
  const path = decodeURIComponent(at >= 0 ? url.pathname.slice(at) : url.pathname);
  const method = req.method;
  const isJson = (req.headers.get('content-type') || '').includes('json');
  const body = method !== 'GET' && isJson ? await req.json().catch(() => null) : null;

  // --- sign-in -------------------------------------------------------------
  if (path === '/oauth2/v2.0/authorize') {
    // The person says yes at once.
    const code = `fake-ms-code-${store.next++}`;
    store.codes.set(code, { scope: url.searchParams.get('scope') || '' });
    const back = new URL(url.searchParams.get('redirect_uri'));
    back.searchParams.set('code', code);
    back.searchParams.set('state', url.searchParams.get('state') || '');
    return new Response(null, { status: 302, headers: { Location: back.toString() } });
  }
  if (path === '/oauth2/v2.0/token') {
    const form = new URLSearchParams(await req.text());
    if (form.get('client_secret') !== 'e2e-fake-ms-secret') return json(401, { error: 'invalid_client' });
    let scope = form.get('scope') || '';
    if (form.get('grant_type') === 'authorization_code') {
      const grant = store.codes.get(form.get('code'));
      if (!grant) return json(400, { error: 'invalid_grant' });
      store.codes.delete(form.get('code'));
      scope = grant.scope;
    } else if (form.get('grant_type') === 'refresh_token') {
      if (!/^fake-ms-refresh-\d+$/.test(form.get('refresh_token') || '')) return json(400, { error: 'invalid_grant' });
    } else {
      return json(400, { error: 'unsupported_grant_type' });
    }
    const n = store.next++;
    // Microsoft hands back a new refresh token each time.
    return json(200, {
      access_token: `fake-ms-access-${n}`, refresh_token: `fake-ms-refresh-${n}`, expires_in: 3599,
      scope: scope.split(' ').filter((s) => s !== 'offline_access').join(' '),
    });
  }

  // --- Graph JSON batch: each request in order, through this same handler ---
  if (method === 'POST' && /\/v1\.0\/\$batch$/.test(path)) {
    const responses = [];
    for (const r of body?.requests || []) {
      const inner = new Request(`${url.origin}${url.pathname.replace(/\$batch$/, '').replace(/\/$/, '')}${r.url}`, {
        method: r.method,
        headers: { ...(r.headers || {}), authorization: req.headers.get('authorization') || '' },
        body: r.body === undefined ? undefined : JSON.stringify(r.body),
      });
      const one = await fakeMsgraphHandler(inner);
      const text = await one.text();
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      responses.push({ id: r.id, status: one.status, headers: {}, body: parsed });
    }
    return json(200, { responses });
  }

  // --- test hooks ----------------------------------------------------------
  if (path.startsWith('/__fake')) {
    if (path === '/__fake/reset') { resetFakeMsgraph(); return json(200, { ok: true }); }
    if (path === '/__fake/files') return json(200, { files: [...store.files.keys()] });
    if (path === '/__fake/drive-type') { store.driveType = body?.driveType || 'business'; return json(200, { ok: true }); }
    // A workbook the PM already has (their own sheets), and the link they'd
    // paste for it. readOnly: shared with them for viewing only.
    // The workbook moved to another library: a new item id, the same sheets
    // (sheet ids travel with the workbook); the old id answers 404.
    const mv = /^\/__fake\/files\/([^/]+)\/move$/.exec(path);
    if (mv && store.files.has(mv[1])) {
      const id = `FAKEITEM${store.next++}`;
      store.files.set(id, store.files.get(mv[1]));
      store.files.delete(mv[1]);
      return json(200, { id, link: `https://contoso.sharepoint.example/:x:/r/${id}` });
    }
    if (path === '/__fake/make-file') {
      const id = `FAKEITEM${store.next++}`;
      const sheets = (body?.sheets || [{ name: 'Sheet1', rows: [] }]).map((sh, i) => Object.assign(newSheet(sh.name, i), { cells: (sh.rows || []).map((r) => [...r]) }));
      store.files.set(id, { name: body?.name || 'Tracker.xlsx', version: 1, sheets, readOnly: Boolean(body?.readOnly) });
      return json(200, { id, link: `https://contoso.sharepoint.example/:x:/r/${id}` });
    }
    const m = /^\/__fake\/files\/([^/]+)(\/edit|\/sort|\/insert-row|\/delete-row|\/pivot|\/protect|\/merge|\/save)?$/.exec(path);
    const f = m && store.files.get(m[1]);
    if (!f) return json(404, { error: 'no such file' });
    if (!m[2]) {
      return json(200, { ...f, sheets: f.sheets.map((s) => ({ ...s, rows: s.cells.map((row) => [...(row || [])].map((v) => v ?? '')) })) });
    }
    const sheet = f.sheets.find((s) => s.name === body?.title) || f.sheets[0];
    if (m[2] === '/edit') {
      for (const e of body.edits || []) {
        if (e.format) setFormat(sheet, e.row, e.col, e.format);
        if (e.typed) typeLikeExcel(sheet, e.row, e.col, e.value);
        else if (!e.format || 'value' in e) setCell(sheet, e.row, e.col, e.value);
      }
    } else if (m[2] === '/sort') {
      const [header, ...rest] = sheet.cells;
      sheet.cells = [header, ...rest.reverse()];
    } else if (m[2] === '/insert-row') {
      sheet.cells.splice(body.row, 0, body.values || []);
    } else if (m[2] === '/delete-row') {
      sheet.cells.splice(body.row, 1);
    } else if (m[2] === '/save') {
      delete sheet.saved; // the saved file catches up
    } else if (m[2] === '/merge') {
      // Home > Merge: Excel keeps only the top-left value of the block.
      // `late`: the saved file (/content) still shows the sheet from before
      // until /save, as when Excel's file trails what Graph reads.
      if (body.late && !sheet.saved) sheet.saved = { cells: sheet.cells.map((row) => [...(row || [])]), merges: [...(sheet.merges || [])] };
      const area = parseAddress(body.range);
      for (let r = area.r1; r <= area.r2; r += 1) for (let c = area.c1; c <= area.c2; c += 1) if (r !== area.r1 || c !== area.c1) setCell(sheet, r, c, '');
      sheet.merges = [...(sheet.merges || []), { r1: area.r1, c1: area.c1, r2: area.r2, c2: area.c2 }];
    } else if (m[2] === '/protect') {
      sheet.protected = body.on !== false; // Review > Protect Sheet (or off)
    } else if (m[2] === '/pivot') {
      // A PivotTable the PM made at `at` (0-based row/col): its cells hold
      // its labels and counts, and Excel won't let anything move them.
      const rows = body.rows || [['Row Labels', 'Count']];
      rows.forEach((line, r) => line.forEach((v, c) => setCell(sheet, body.at.row + r, body.at.col + c, v)));
      sheet.pivots = [...(sheet.pivots || []), { r1: body.at.row, c1: body.at.col, r2: body.at.row + rows.length - 1, c2: body.at.col + Math.max(...rows.map((l) => l.length)) - 1 }];
    }
    touch(f, body?.by || FAKE_WORKBOOK_EDITOR, body?.at || null);
    return json(200, { ok: true });
  }

  // --- Graph ---------------------------------------------------------------
  if (!authed(req)) return gErr(401, 'InvalidAuthenticationToken', 'Access token is empty or invalid.');
  if (method === 'GET' && path === '/v1.0/me') {
    return json(200, { id: 'fake-ms-user', displayName: 'Pat Manager', mail: FAKE_MS_EMAIL, userPrincipalName: FAKE_MS_EMAIL });
  }
  if (method === 'GET' && path === '/v1.0/me/drive') return json(200, { id: DRIVE, driveType: store.driveType });
  // Folders for "Save in": the top holds Survey and Jobs; the rest are empty.
  const kids = /^\/v1\.0\/me\/drive\/root(?::\/(.+):)?\/children$/.exec(path);
  if (method === 'GET' && kids) {
    const at = kids[1] || '';
    const names = at === '' ? ['Jobs', 'Survey'] : [];
    return json(200, { value: names.map((name) => ({ name, folder: { childCount: 0 } })) });
  }
  const put = /^\/v1\.0\/me\/drive\/root:\/(?:.+\/)?([^/]+)\.xlsx:\/content$/.exec(path);
  if (method === 'PUT' && put) {
    const names = new Set([...store.files.values()].map((f) => f.name.toLowerCase()));
    let name = `${put[1]}.xlsx`;
    for (let i = 1; names.has(name.toLowerCase()); i += 1) name = `${put[1]} ${i}.xlsx`;
    const id = `FAKEITEM${store.next++}`;
    const sheets = uploadedSheets(new Uint8Array(await req.arrayBuffer()))
      .map(({ name: sheetName, header, hidden, frozen, textColumns, wrapColumns, validations }, i) => {
        const sheet = newSheet(sheetName, i);
        if (header.length) sheet.cells[0] = header;
        Object.assign(sheet, { hidden, frozen, textColumns, wrapColumns, validations });
        return sheet;
      });
    const f = { name, version: 1, sheets: sheets.length ? sheets : [newSheet('Sheet1', 0)] };
    store.files.set(id, f);
    return json(201, itemJson(id, f));
  }

  // A pasted link (Graph /shares): a workbook made with /__fake/make-file.
  const share = /^\/v1\.0\/shares\/u!([^/]+)\/driveItem$/.exec(path);
  if (method === 'GET' && share) {
    const b64 = share[1].replace(/_/g, '/').replace(/-/g, '+');
    const url = new TextDecoder().decode(Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0)));
    const hit = /\/:x:\/r\/([A-Z0-9]+)$/.exec(url);
    const sf = hit && store.files.get(hit[1]);
    if (!sf) return gErr(404, 'itemNotFound', 'The sharing link no longer exists.');
    return json(200, { ...itemJson(hit[1], sf), file: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, parentReference: { driveId: DRIVE, driveType: store.driveType, name: 'Jobs' } });
  }
  const m = /^\/v1\.0\/drives\/([^/]+)\/items\/([^/]+)(.*)$/.exec(path);
  if (!m || m[1] !== DRIVE) return gErr(404, 'itemNotFound', 'The resource could not be found.');
  const f = store.files.get(m[2]);
  if (!f) return gErr(404, 'itemNotFound', 'The resource could not be found.');
  const rest = m[3];
  if (method === 'GET' && rest === '') return json(200, itemJson(m[2], f));
  // The file itself: only the parts readMerges reads (tab names and merged
  // areas), sheets deflated like a real .xlsx.
  if (method === 'GET' && rest === '/content') return new Response(await xlsxOf(f), { status: 200 });
  if (store.driveType === 'personal' && rest.startsWith('/workbook')) {
    return gErr(400, 'NotSupported', 'Workbooks on OneDrive Consumer are not supported.');
  }
  if (method === 'POST' && rest === '/workbook/createSession') {
    const id = `fake-ms-session-${store.next++}`;
    store.sessions.add(id);
    return json(201, { id, persistChanges: Boolean(body?.persistChanges) });
  }
  if (method === 'POST' && rest === '/workbook/closeSession') { store.sessions.delete(req.headers.get('workbook-session-id')); return json(204); }
  if (!rest.startsWith('/workbook/')) return gErr(400, 'BadRequest', `fake msgraph: no route for ${method} ${path}`);
  if (!store.sessions.has(req.headers.get('workbook-session-id'))) return gErr(404, 'InvalidSession', 'The session has expired.');
  const wb = rest.slice('/workbook/'.length);

  if (method === 'GET' && wb === 'worksheets') {
    return json(200, { value: f.sheets.map(({ id, name, position, visibility }) => ({ id, name, position, visibility })) });
  }
  if (method === 'POST' && wb === 'worksheets/add') {
    if (f.readOnly) return gErr(403, 'AccessDenied', 'You cannot perform the requested operation.');
    const name = String(body?.name || `Sheet${f.sheets.length + 1}`);
    if (f.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) return gErr(400, 'ItemAlreadyExists', 'A resource with the same name or identifier already exists.');
    const sheet = newSheet(name, f.sheets.length);
    f.sheets.push(sheet);
    touch(f);
    return json(201, { id: sheet.id, name: sheet.name, position: sheet.position, visibility: sheet.visibility });
  }
  const ws = /^worksheets\/([^/(]+)(.*)$/.exec(wb);
  const sheet = ws && f.sheets.find((s) => s.id === ws[1]);
  if (!sheet) return gErr(404, 'ItemNotFound', 'The requested resource doesn\'t exist.');
  const tail = ws[2];
  if (method === 'DELETE' && tail === '') {
    f.sheets = f.sheets.filter((s) => s !== sheet);
    f.sheets.forEach((s, i) => { s.position = i; });
    touch(f);
    return json(204);
  }
  // Review > Protect Sheet: read and set as in Graph; while on, every
  // write to the sheet is refused 403 AccessDenied (real Graph 11-10).
  if (method === 'GET' && /^\/protection(\?|$)/.test(tail)) return json(200, { protected: Boolean(sheet.protected) });
  if (method === 'POST' && (tail === '/protection/protect' || tail === '/protection/unprotect')) {
    sheet.protected = tail.endsWith('/protect');
    touch(f);
    return json(204);
  }
  if (method !== 'GET' && sheet.protected && tail.startsWith('/range(')) return gErr(403, 'AccessDenied', 'You cannot perform the requested operation.');
  if (method === 'GET' && tail.startsWith('/usedRange')) return json(200, usedRange(sheet));
  // The used rows of some columns only (where new rows go); 404 when blank, as in Excel.
  const colsUsed = /^\/range\(address='([A-Z]+):([A-Z]+)'\)\/usedRange/.exec(tail);
  if (method === 'GET' && colsUsed) {
    const [c1, c2] = [colIndex(colsUsed[1]), colIndex(colsUsed[2])];
    let r1 = -1; let r2 = -1;
    sheet.cells.forEach((row, r) => {
      if ((row || []).some((v, c) => c >= c1 && c <= c2 && v !== '' && v != null)) { if (r1 < 0) r1 = r; r2 = r; }
    });
    if (r2 < 0) return gErr(404, 'ItemNotFound', 'The requested resource doesn\'t exist.');
    return json(200, { rowIndex: r1, rowCount: r2 - r1 + 1 });
  }
  // Real Graph has no freeze-panes or data-validation API (v1.0 and beta
  // answer this 400; checked in a real tenant 11-09 and 11-10).
  if (/^\/freezePanes\b|\/dataValidation$|\/conditionalFormats\b/.test(tail)) {
    return gErr(400, 'BadRequest', `Resource not found for the segment '${/freezePanes|dataValidation|conditionalFormats/.exec(tail)[0]}'.`);
  }
  // Cell formats (widths, wrap, fill): kept as a log the tests read.
  const look = /^\/range\(address='([^']+)'\)(\/format(?:\/fill(?:\/clear)?)?)$/.exec(tail);
  if (look && (method === 'PATCH' || method === 'POST')) {
    sheet.looks = [...(sheet.looks || []), `${method} ${look[1]}${look[2]} ${JSON.stringify(body || {})}`];
    return json(200, {});
  }
  const range = /^\/range\(address='([^']+)'\)(\/delete|\/insert|\/clear)?$/.exec(tail);
  const a = range && parseAddress(range[1]);
  if (!a) return gErr(400, 'BadRequest', `fake msgraph: no route for ${method} ${path}`);
  // A PivotTable a test put on the sheet (`sheet.pivots`, 0-based boxes):
  // Excel refuses to move part of one or write into it (real Excel 11-10).
  const pivots = sheet.pivots || [];
  const pivotRefusal = () => gErr(409, 'PivotTableRangeConflict', 'The operation failed because it conflicts with a pivot table range.');
  const colsOf = (q) => (q.wholeRows ? [0, Infinity] : [q.c1, q.c2]);
  const meets = (p, q) => { const [c1, c2] = colsOf(q); return p.c1 <= c2 && p.c2 >= c1; };
  if ((range[2] === '/insert' || range[2] === '/delete') && method === 'POST') {
    if (a.wholeCols) return gErr(400, 'BadRequest', 'fake msgraph: no column inserts or deletes');
    const n = a.r2 - a.r1 + 1;
    const ins = range[2] === '/insert';
    // Rows shifting through a pivot's columns at or above its bottom move part of it.
    if (pivots.some((p) => meets(p, a) && (a.wholeRows ? (ins ? a.r1 > p.r1 && a.r1 <= p.r2 : a.r1 <= p.r2 && a.r2 >= p.r1) : a.r1 <= p.r2))) return pivotRefusal();
    if (a.wholeRows) {
      if (ins) sheet.cells.splice(a.r1, 0, ...Array.from({ length: n }, () => []));
      else sheet.cells.splice(a.r1, n);
      for (const p of pivots) if (p.r1 >= a.r1) { p.r1 += ins ? n : -n; p.r2 += ins ? n : -n; }
    } else {
      const last = Math.max(sheet.cells.length, a.r2 + 1) + n;
      for (let c = a.c1; c <= a.c2; c += 1) {
        const column = Array.from({ length: last }, (_, r) => cellAt(sheet, r, c));
        if (ins) column.splice(a.r1, 0, ...Array(n).fill('')); else column.splice(a.r1, n);
        column.forEach((v, r) => { if (v !== '' || sheet.cells[r]?.[c] !== undefined) setCell(sheet, r, c, v); });
      }
    }
    touch(f);
    return json(204);
  }
  if (range[2] === '/clear' && method === 'POST') {
    if (pivots.some((p) => meets(p, a) && p.r1 <= a.r2 && p.r2 >= a.r1)) return pivotRefusal();
    for (let r = a.r1; r <= a.r2; r += 1) for (let c = a.c1; c <= a.c2; c += 1) if (sheet.cells[r]?.[c] !== undefined) sheet.cells[r][c] = '';
    touch(f);
    return json(204);
  }
  if (method === 'PATCH' && body?.values && pivots.some((p) => meets(p, a) && p.r1 <= a.r2 && p.r2 >= a.r1)) return pivotRefusal();
  // Hiding works on any range and hides its whole columns, as in Excel.
  if (method === 'PATCH' && body?.columnHidden !== undefined) {
    if (body.columnHidden) for (let c = a.c1; c <= a.c2; c += 1) sheet.hidden.push(`${colName(c)}:${colName(c)}`);
    return json(200, {});
  }
  if (method === 'PATCH' && body?.numberFormat && !body?.values) {
    const formats = body.numberFormat;
    if (formats.length !== a.r2 - a.r1 + 1 || formats.some((line) => line.length !== a.c2 - a.c1 + 1)) {
      return gErr(400, 'InvalidArgument', 'The number of rows or columns in the input array doesn\'t match the size or dimensions of the range.');
    }
    sheet.textColumns = [...new Set([...(sheet.textColumns || []), ...perColumn(a)])];
    return json(200, {});
  }
  if (method === 'PATCH') {
    const values = body?.values || [];
    if (values.length !== a.r2 - a.r1 + 1 || values.some((line) => line.length !== a.c2 - a.c1 + 1)) {
      return gErr(400, 'InvalidArgument', 'The number of rows or columns in the input array doesn\'t match the size or dimensions of the range.');
    }
    // A null leaves its cell as it is, as in real Graph.
    // A cell inside a merged block (not its top-left) keeps nothing, as in Excel.
    const covered = (r, c) => (sheet.merges || []).some((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2 && (r !== g.r1 || c !== g.c1));
    values.forEach((line, r) => line.forEach((v, c) => { if (v !== null && !covered(a.r1 + r, a.c1 + c)) setCell(sheet, a.r1 + r, a.c1 + c, typed(v)); }));
    // Formats sent with the values (a null leaves the cell's format alone).
    if (Array.isArray(body.numberFormat)) {
      body.numberFormat.forEach((line, r) => (line || []).forEach((fmt, c) => { if (fmt != null) setFormat(sheet, a.r1 + r, a.c1 + c, fmt); }));
    }
    touch(f);
    return json(200, {});
  }
  if (method === 'GET') {
    const box = Array.from({ length: a.r2 - a.r1 + 1 }, (_, r) => Array.from({ length: a.c2 - a.c1 + 1 }, (_, c) => cellAt(sheet, a.r1 + r, a.c1 + c)));
    return json(200, { values: box, text: box.map((l) => l.map(String)), numberFormat: box.map((l) => l.map(() => 'General')) });
  }
  return gErr(400, 'BadRequest', `fake msgraph: no route for ${method} ${path}`);
}

/** A fetch that answers from the fake, for node tests. */
export const fakeMsgraphFetch = (input, init) => fakeMsgraphHandler(input instanceof Request ? input : new Request(input, init));
