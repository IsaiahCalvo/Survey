import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/AccountSettings.css', import.meta.url), 'utf8');
const jsx = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');

// Polish round 6: the phone page follows the surface rule (tokens.css) the way
// Sign in does — page/sheet --panel-bg, fields and cards --panel-well. The rail
// of sections keeps the grey ground (settingsRail.css, KAL-1088). Desktop keeps its own rules outside the media block.
test('phone settings: page is --panel-bg, fields and cards are --panel-well', () => {
  const mobile = css.slice(css.indexOf('@media (max-width: 768px)'));
  const group = (token) => {
    const at = mobile.indexOf(`background: var(${token});`);
    assert.notEqual(at, -1, `a ${token} rule exists in the phone block`);
    return mobile.slice(mobile.lastIndexOf('}', at), at);
  };
  const sheet = group('--panel-bg');
  for (const sel of ['.account-settings-modal', '.account-settings-content']) {
    assert.ok(sheet.includes(sel), `${sel} is --panel-bg on the phone`);
  }
  const well = group('--panel-well');
  for (const sel of ['.account-form-group input', '.account-connected-account', '.account-subscription-card']) {
    assert.ok(well.includes(sel), `${sel} is --panel-well on the phone`);
  }
});

test('account settings nav exposes tab semantics', () => {
  assert.match(jsx, /className="settings-rail account-settings-sidebar" role="tablist" aria-orientation="vertical"/);
  assert.match(jsx, /role="tab"\s+aria-selected=\{activeTab === one\.id\}\s+tabIndex=\{activeTab === one\.id \? 0 : -1\}/);
  assert.match(jsx, /role="tabpanel"/);
});

test('the Settings window has a name for a screen reader', () => {
  const window_ = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');
  assert.match(window_, /role="dialog"\s+aria-modal="true"\s+aria-label="Settings"/);
});
