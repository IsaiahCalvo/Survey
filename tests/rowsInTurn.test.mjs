import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FIRST_ROWS, TURN_ROWS, nextReach, setHomeCovered, expectDocumentOverHome, isHomeCovered } from '../src/home/rowsInTurn.js';

const ledger = fs.readFileSync(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
const tiles = fs.readFileSync(new URL('../src/home/HomeLibraryBits.jsx', import.meta.url), 'utf8');
const shell = fs.readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');

test('a long list starts with the first rows, a short one is whole at once', () => {
  assert.equal(nextReach(FIRST_ROWS, 900), FIRST_ROWS + TURN_ROWS);
  assert.equal(nextReach(880, 900), 900);
  assert.equal(nextReach(900, 900), 900);
  // A search takes it down with it, so clearing the search goes in turns again.
  assert.equal(nextReach(900, 12), FIRST_ROWS);
  assert.equal(nextReach(FIRST_ROWS, 12), FIRST_ROWS);
});

test('Home is covered while a document is on it, and a link holds it until the shell says otherwise', () => {
  assert.equal(isHomeCovered(), false);
  setHomeCovered(true);
  assert.equal(isHomeCovered(), true);
  setHomeCovered(false);
  expectDocumentOverHome(60_000);
  assert.equal(isHomeCovered(), true);
  setHomeCovered(false); // also stops the link's own wait
  assert.equal(isHomeCovered(), false);
});

test('a link whose document never opens lets the list go on by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  expectDocumentOverHome(500);
  t.mock.timers.tick(499);
  assert.equal(isHomeCovered(), true);
  t.mock.timers.tick(1);
  assert.equal(isHomeCovered(), false);
});

test('every layout of the Documents list draws its rows in turn, and the shell says when Home is covered', () => {
  assert.doesNotMatch(ledger, /\) : docs\.map\(|: docs\.map\(renderMobileCard\)/);
  assert.equal((ledger.match(/<RowsInTurn\s/g) || []).length, 2);
  assert.match(tiles, /<RowsInTurn items=\{docs\}/);
  assert.match(shell, /if \(isDocumentOpen\) setHomeCovered\(true\);/);
});
