// #2425: a cut upload must not leave a normal-looking file behind. The row
// goes in before its bytes; when the bytes never land, the upload that made
// the row takes it back out, unless a tab already has it open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
const start = src.indexOf('const uploadBrowserPdf = async');
const body = src.slice(start, src.indexOf("const [photoUploadOn]", start));

test('a failed background upload takes back the row it made', () => {
  assert.ok(start > 0, 'uploadBrowserPdf found');
  assert.match(body, /if \(file\.createdNew && !openedBeforeStored\) \{/);
  assert.match(body, /setDocuments\(\(prev\) => prev\.filter\(\(d\) => d\.id !== resolvedDoc\.id\)\)/);
  assert.match(body, /deleteDocumentEverywhere\(\{ docId: resolvedDoc\.id, filePath: resolvedDoc\.file_path, source: 'upload-cut-rollback' \}\)/);
  assert.match(body, /It was not added\. Check your connection and upload it again\./);
});

test('a document opened before its bytes landed keeps its row', () => {
  assert.match(body, /const openedBeforeStored = !openWhenStored && wantsOpen\(\);\s*if \(!openWhenStored\) openUploaded\(\);/);
});
