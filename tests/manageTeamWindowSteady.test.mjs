// Two windows that changed size under the hand (2026-12-29): Manage team grew
// when a note showed, New blank document when the page was turned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/home/${path}`, import.meta.url), 'utf8');

test('Manage team shows its note in the foot and lets Clear search work while typing', () => {
  const team = read('ManageTeamModal.jsx');
  assert.match(team, /data-team-note/);
  assert.match(team, /insideRefs=\{\[searchRootRef\]\}\s*passthroughSelector="\[data-clear-search\]"/);
  assert.match(team, /No teammates match\.\s*<ClearSearch query=\{search\}/);
});

test('New blank document keeps one room for the page sketch, upright or on its side', () => {
  assert.match(read('NewDocumentDialog.jsx'), /width: SKETCH_ROOM, height: SKETCH_ROOM/);
});
