import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');

// KAL-1053: a sign-in that ended while a mark was being drawn put the
// "Welcome back" window over the plan, so the mark was lost. In the browser:
// scripts/evals/areas/access.mjs, "the sign-in ends while drawing".
test('a sign-in that ends in an open document does not put the sign-in window over it', () => {
  const src = read('../src/components/OptionalAuthPrompt.jsx');
  const hook = src.slice(src.indexOf('export const useOptionalAuth'));
  assert.match(hook, /setEndedInDocument\(!isAuthenticated && documentOpen\);/);
  assert.match(hook, /else if \(endedInDocument && !documentOpen\) setEndedInDocument\(false\);/);
  assert.match(hook, /!authPromptDismissed && !endedInDocument && !showAuthModal/);
  // A saved sign-in found dead at start still asks: there is no work to cover.
  assert.match(hook, /const signedIn = isAuthenticated && !restoringStoredSession;/);
  assert.match(read('../src/AppShell.jsx'), /useOptionalAuth\(\{ documentOpen: activeTabId !== HOME_TAB_ID \}\)/);
});
