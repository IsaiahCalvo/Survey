// Team page extras (flag team-plus): the CSV rules in src/teamPlus/teamCsv.js
// and the flag row in supabase/migrations/20261114140000_team_plus_flag.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  csvCells, parseInviteCsv, csvRoleSummary, teamCsv, teamCsvFileName, INVITE_CSV_EXAMPLE, INVITE_CSV_MAX,
} from '../src/teamPlus/teamCsv.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';
import { textOfBytes } from '../src/utils/textOfBytes.js';

test('cells split on commas, semicolons and tabs, and keep quoted commas', () => {
  assert.deepEqual(csvCells('a@b.co, Editor'), ['a@b.co', 'Editor']);
  assert.deepEqual(csvCells('"Lee, Sam";viewer'), ['Lee, Sam', 'viewer']);
  assert.deepEqual(csvCells('"say ""hi"""\tx'), ['say "hi"', 'x']);
});

test('the example file reads back as two people', () => {
  const { rows, problems } = parseInviteCsv(INVITE_CSV_EXAMPLE);
  assert.deepEqual(rows, [{ email: 'alex@example.com', role: 'Editor' }, { email: 'sam@example.com', role: 'Viewer' }]);
  assert.deepEqual(problems, []);
});

test('columns are found by header in any order; Drawboard role words map over', () => {
  const text = '﻿Name,Role,E-mail address\r\nAl,Collaborator,AL@Example.com\r\nBo,Reader,bo@example.com\r\nCy,Super collaborator,cy@example.com\r\n';
  assert.deepEqual(parseInviteCsv(text).rows, [
    { email: 'al@example.com', role: 'Editor' },
    { email: 'bo@example.com', role: 'Viewer' },
    { email: 'cy@example.com', role: 'Editor' },
  ]);
});

test('no header: first column email, second role; missing role takes the fallback', () => {
  const { rows } = parseInviteCsv('a@x.io\nb@x.io,viewer\n', { fallbackRole: 'Viewer' });
  assert.deepEqual(rows, [{ email: 'a@x.io', role: 'Viewer' }, { email: 'b@x.io', role: 'Viewer' }]);
});

test('bad lines are named, repeats dropped, unknown roles fall back with a note', () => {
  const { rows, problems } = parseInviteCsv('Email,Role\nnot-an-email,Editor\na@x.io,Owner\nA@x.io,Viewer\n');
  assert.deepEqual(rows, [{ email: 'a@x.io', role: 'Editor' }]);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^Line 2: "not-an-email" is not an email address\.$/);
  assert.match(problems[1], /role "Owner" is not Viewer or Editor, so a@x.io gets Editor/);
  assert.deepEqual(parseInviteCsv('  \n').problems, ['The file is empty.']);
});

test('a Commenter line stays a Commenter, and is never made an Editor', () => {
  const text = 'Email,Role\nc@x.io,Commenter\n';
  assert.deepEqual(parseInviteCsv(text, { commenterOn: true }), { rows: [{ email: 'c@x.io', role: 'Commenter' }], problems: [] });
  const off = parseInviteCsv(text);
  assert.deepEqual(off.rows, [{ email: 'c@x.io', role: 'Viewer' }]);
  assert.match(off.problems[0], /role "Commenter" is not Viewer or Editor, so c@x.io gets Viewer/);
  assert.equal(csvRoleSummary([{ role: 'Editor' }, { role: 'Commenter' }, { role: 'Viewer' }]), '1 Editor, 1 Commenter and 1 Viewer');
});

test('a name that looks like a formula never runs in Excel', () => {
  assert.match(teamCsv([{ name: '=1+1', email: 'a@x.io' }]), /\r\n'=1\+1,a@x\.io/);
});

test('at most INVITE_CSV_MAX people at once', () => {
  const lines = Array.from({ length: INVITE_CSV_MAX + 5 }, (_, i) => `p${i}@x.io`).join('\n');
  const { rows, problems } = parseInviteCsv(lines);
  assert.equal(rows.length, INVITE_CSV_MAX);
  assert.match(problems.at(-1), /Only the first 200/);
});

test('role summary reads plainly', () => {
  assert.equal(csvRoleSummary([{ role: 'Editor' }, { role: 'Viewer' }, { role: 'Viewer' }]), '1 Editor and 2 Viewers');
  assert.equal(csvRoleSummary([]), 'nobody');
});

test('team list CSV quotes what needs it; file name is safe and dated', () => {
  const out = teamCsv([{ name: 'Lee, Sam', email: 's@x.io', role: 'Editor', status: 'Active', access: 'Company', added: 'Nov 14' }]);
  assert.equal(out, 'Name,Email,Role,Status,Access,Added\r\n"Lee, Sam",s@x.io,Editor,Active,Company,Nov 14\r\n');
  assert.equal(teamCsvFileName('Tower: A/B', new Date(2026, 10, 4)), 'Tower A B team 2026-11-04.csv');
  assert.equal(teamCsvFileName('', new Date(2026, 0, 9)), 'Project team 2026-01-09.csv');
});

test('flag is a stable (rollout) flag; its row was seeded off', () => {
  assert.equal(FEATURE_FLAGS['team-plus']?.stage, 'rollout');
  const sql = readFileSync(new URL('../supabase/migrations/20261114140000_team_plus_flag.sql', import.meta.url), 'utf8');
  assert.match(sql, /'team-plus',\s*'off'/);
});

test('a list saved by Excel in Europe: "sep=;" on top, semicolons, its letters', () => {
  const lines = 'sep=;\r\nRole;E-mail;Name\r\nViewer;ana@example.com;José Muñoz\r\n';
  assert.deepEqual(parseInviteCsv(lines), { rows: [{ email: 'ana@example.com', role: 'Viewer' }], problems: [] });
  const utf16 = Uint8Array.from([0xff, 0xfe, ...Buffer.from(lines, 'utf16le')]);
  assert.deepEqual(parseInviteCsv(textOfBytes(utf16)).rows, [{ email: 'ana@example.com', role: 'Viewer' }]);
});

test('the words of a text file, however its letters were written', () => {
  assert.equal(textOfBytes(Uint8Array.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x80])), 'Café €');
  assert.equal(textOfBytes(Buffer.from('Café, 日本', 'utf8')), 'Café, 日本');
  assert.equal(textOfBytes(Buffer.from('\ufeffCafé', 'utf8')), 'Café');
});

test('a title over the headings, blank lines, names beside addresses, and Outlook lists with line breaks', () => {
  const read = (text) => parseInviteCsv(text);
  assert.deepEqual(read('Hill School email list,,\r\n,,\r\nName,Email,Role\r\nAna,ana@x.io,Viewer\r\n'), { rows: [{ email: 'ana@x.io', role: 'Viewer' }], problems: [] });
  assert.deepEqual(read('Email\r\nAna Lee <Ana@x.io>\r\n"Lee, Bo <bo@x.io>"\r\n,,\r\n').rows.map((row) => row.email), ['ana@x.io', 'bo@x.io']);
  assert.deepEqual(read('Name,Business Address,E-mail Address\r\nAna,"1 Main St\r\nTown, NJ",ana@x.io\r\nBo,,bo@x.io\r\n'), { rows: [{ email: 'ana@x.io', role: 'Editor' }, { email: 'bo@x.io', role: 'Editor' }], problems: [] });
  assert.deepEqual(read('Name\tEmail\n\tana@x.io\n').rows, [{ email: 'ana@x.io', role: 'Editor' }]);
  assert.deepEqual(read('Email|Role\nana@x.io|Viewer\n').rows, [{ email: 'ana@x.io', role: 'Viewer' }]);
  // The line it names is the line in the file, and a quote that never shuts spoils its own line only.
  assert.match(read('Email,Role\n\n\nnobody,Editor\n').problems[0], /^Line 4: /);
  assert.deepEqual(read('Name,Email\n5" pipe,ana@x.io\nBo,bo@x.io\n').rows.map((row) => row.email).at(-1), 'bo@x.io');
});
