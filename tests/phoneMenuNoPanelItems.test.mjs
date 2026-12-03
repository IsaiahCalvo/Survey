// #2053: Edit note and Edit subject open the properties panel, which never
// shows on a phone, so the phone mark menu leaves them out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the phone mark menu has no Edit note or Edit subject', () => {
  const menu = readFileSync(new URL('../src/hooks/useAnnotationContextMenu.jsx', import.meta.url), 'utf8');
  assert.match(menu, /const subjectEditOn = !mobileMode && isFeatureOn\('mark-subject'\)/);
  assert.match(menu, /const noteEditOn = !mobileMode && isFeatureOn\('mark-note'\)/);
  // The panel itself is what a phone lacks; if that changes, so must this.
  const panel = readFileSync(new URL('../src/components/SelectionPropertiesPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /const active = docked \|\| \(flagOn && enabled && !phone && open/);
  // The menu's phone flag and the panel's phone flag are the same viewer state.
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /<SelectionPropertiesPanel[\s\S]{0,200}phone=\{Boolean\(isMobileViewer\)\}/);
});
