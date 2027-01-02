import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/SettingsPlan.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/home/settingsWindow.css', import.meta.url), 'utf8');

test('"Your plan" is a mark, not a disabled button the shared rule fades', () => {
  assert.doesNotMatch(jsx, /<button[^>]* disabled>/);
  assert.match(jsx, /current \? <span className="kvset-plan__mine"><Icon name="check" size=\{14\} \/>Your plan<\/span>/);
});

test('the plans draw no rule under their cards', () => {
  assert.doesNotMatch(css.match(/\n\.kvset-plans \{([^}]*)\}/)[1], /border/);
});

test('the print notice wears the toast look, not gold on black', () => {
  const print = readFileSync(new URL('../src/components/BrowserPrintDocument.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(print, /#f6d77b|#5f5130/);
  assert.match(print, /\.survey-browser-print-progress \{[\s\S]*?background: var\(--surface-2\);[\s\S]*?color: var\(--text-1\);/);
});

test('Activity shows your avatar letters from your name, like the account button', () => {
  const act = readFileSync(new URL('../src/projectItems/ProjectActivityPanel.jsx', import.meta.url), 'utf8');
  assert.match(act, /const ownName = user\?\.name \|\| meta\.full_name \|\| \[meta\.first_name, meta\.last_name\]/);
  assert.match(act, /presenceInitials\(who === 'You' \? \(ownName \|\| 'You'\) : who\)/);
});
