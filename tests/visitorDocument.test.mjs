// A visitor (no account) comes back to the file they had open after a refresh,
// and in the phone apps after the phone ended the page (KAL-1018).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_TRIES, SAME_VISIT_MS, VISITOR_FILE_KEY, keepVisitorFile, visitorFileToReopen,
} from '../src/tabs/visitorDocument.js';

const store = () => {
  const kept = new Map();
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => { kept.set(key, String(value)); },
    removeItem: (key) => { kept.delete(key); },
  };
};
const ID = 'device-0b5e4b1c-52a7-4a39-9d1b-1f1c4b1f0a11';
const T = 1_800_000_000_000;

test('in a browser the file belongs to the tab, not to the next visit', () => {
  const session = store();
  const local = store();
  keepVisitorFile(ID, { session, local, native: false, now: T });
  assert.equal(visitorFileToReopen({ session, local, native: false, now: T + SAME_VISIT_MS * 9 })?.id, ID);
  assert.equal(local.getItem(VISITOR_FILE_KEY), null);
  assert.equal(visitorFileToReopen({ session: store(), local, native: false, now: T }), null);
});

test('in a phone app it outlives the page, for the length of a visit', () => {
  const local = store();
  keepVisitorFile(ID, { session: store(), local, native: true, now: T });
  assert.equal(visitorFileToReopen({ session: store(), local, native: true, now: T + 60_000 })?.id, ID);
  assert.equal(visitorFileToReopen({ session: store(), local, native: true, now: T + SAME_VISIT_MS }), null);
});

test('back on Home it is forgotten, and an account document is never kept', () => {
  const both = { session: store(), local: store(), native: true, now: T };
  keepVisitorFile(ID, both);
  keepVisitorFile(null, both);
  assert.equal(visitorFileToReopen(both), null);
  keepVisitorFile('0b5e4b1c-52a7-4a39-9d1b-1f1c4b1f0a11', both);
  assert.equal(visitorFileToReopen(both), null);
});

test('a file that ends the page each time it opens does not hold the app shut', () => {
  const both = { session: store(), local: store(), native: true, now: T };
  keepVisitorFile(ID, { ...both, tries: MAX_TRIES - 1 });
  assert.equal(visitorFileToReopen(both)?.id, ID);
  keepVisitorFile(ID, { ...both, tries: MAX_TRIES });
  assert.equal(visitorFileToReopen(both), null);
});

test('the app asks for it, and the sign-in card stays off it', () => {
  const shell = readFileSync('src/AppShell.jsx', 'utf8');
  assert.match(shell, /useVisitorDocument\(\{[\s\S]{0,300}onReopen: \(file\) => handleDocumentSelect\(file\)/);
  const card = readFileSync('src/components/OptionalAuthPrompt.jsx', 'utf8');
  assert.match(card, /if \(!visitorFileToReopen\(\)\) return false;/);
});
