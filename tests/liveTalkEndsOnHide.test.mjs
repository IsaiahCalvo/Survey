// Tester #1905: "Back to Survey" during Live talk hides the chat but kept the
// mic live and never sent live_end. Hiding the panel now hangs up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/components/SurveyAgentPanel.jsx'), 'utf8');

test('#1905: hiding the agent chat ends Live talk', () => {
  assert.match(src, /useEffect\(\(\) => \{\n\s*if \(view !== 'chat'\) liveRef\.current\?\.stop\(\);\n\s*\}, \[view\]\);/);
});

test('#1905: the panel still hangs up when it unmounts', () => {
  assert.match(src, /useEffect\(\(\) => \(\) => \{ liveRef\.current\?\.stop\(\); \}, \[\]\);/);
});
