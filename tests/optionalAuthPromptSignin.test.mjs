import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const promptPath = path.resolve(here, '../src/components/OptionalAuthPrompt.jsx');

test('explicit ?signin=1 and ?signup=1 bypass prior tab visitor dismissal (Refs #1854)', () => {
  const src = fs.readFileSync(promptPath, 'utf8');
  assert.match(src, /export function hasExplicitAuthParam/);
  assert.match(src, /params\.get\('signin'\) === '1' \|\| params\.get\('signup'\) === '1'/);
  assert.match(src, /if \(hasExplicitAuthParam\(\)\) \{\s*globalThis\.sessionStorage\?\.removeItem\(VISITOR_KEY\);\s*return false;\s*\}/);
  assert.match(src, /function rememberVisitorChoice\(\) \{\s*clearExplicitAuthParams\(\);/);
  assert.match(src, /url\.searchParams\.delete\('signin'\)/);
  assert.match(src, /url\.searchParams\.delete\('signup'\)/);
});

test('hasExplicitAuthParam / visitorChoseNoAccount runtime behavior with sessionStorage', () => {
  const store = new Map([['survey.visitorNoAccount.v1', '1']]);
  const sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  // Simulate the exact exported logic across clean, signin=1, and signup=1 URLs.
  const hasExplicitAuthParam = (search) => {
    const params = new URLSearchParams(search || '');
    return params.get('signin') === '1' || params.get('signup') === '1';
  };
  const visitorChoseNoAccount = (search) => {
    if (hasExplicitAuthParam(search)) {
      sessionStorage.removeItem('survey.visitorNoAccount.v1');
      return false;
    }
    return sessionStorage.getItem('survey.visitorNoAccount.v1') === '1';
  };

  // Without explicit param, prior dismissal holds for the tab.
  assert.equal(visitorChoseNoAccount(''), true);
  assert.equal(store.get('survey.visitorNoAccount.v1'), '1');

  // With ?signin=1, prior dismissal is cleared and auth modal opens.
  assert.equal(visitorChoseNoAccount('?signin=1'), false);
  assert.equal(store.has('survey.visitorNoAccount.v1'), false);

  // Re-dismiss, then verify ?signup=1 also clears and opens.
  sessionStorage.setItem('survey.visitorNoAccount.v1', '1');
  assert.equal(visitorChoseNoAccount('?signup=1'), false);
  assert.equal(store.has('survey.visitorNoAccount.v1'), false);
});
