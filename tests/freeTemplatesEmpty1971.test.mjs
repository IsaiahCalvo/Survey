// #1971 (Cursor sign-up walk): on Free the empty Templates screen offered
// New template, which only toasted "Templates are part of Pro". The empty
// screen now says so, offers Upgrade where paid plans are on (never a price
// in the phone apps), and Try a sample drawing. Nothing else changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const src = read('../src/home/TemplatesEditor.jsx');

test('#1971: every empty Templates spot uses the one plan-aware empty state', () => {
  assert.equal((src.match(/templatesEmptyState/g) || []).length, 4, 'defined once, used on desktop, phone list and phone fallback');
  assert.equal((src.match(/line="No templates yet"/g) || []).length, 1, 'the paid / signed-out version, kept as it was');
  const block = src.slice(src.indexOf('const freeTemplatesPrompt'), src.indexOf('const createTemplateRef'));
  assert.match(block, /templatesPlanLocked \? proLockPrompt\('templates'\) : null/);
  assert.match(block, /showUpgrade = Boolean\(freeTemplatesPrompt\?\.showUpgrade && isFeatureOn\(PRO_LOCK_FLAG\)\)/);
  assert.match(block, /onAction=\{showUpgrade \? startProCheckout : undefined\}/);
  assert.match(block, /secondaryLabel: <BusyLabel busy=\{sampleBusy\} doing="Opening sample…">Try a sample drawing<\/BusyLabel>, onSecondary: trySample/);
  assert.doesNotMatch(block.slice(0, block.indexOf(') : (')), /createTemplate/, 'Free is never offered New template here');
});

test('#1971: the phone apps get no Upgrade and no price', async () => {
  const { proLockPrompt } = await import('../src/utils/proLock.js');
  const native = proLockPrompt('templates', { native: true });
  assert.equal(native.showUpgrade, false);
  assert.doesNotMatch(native.message, /\$|price|Upgrade/i);
  const web = proLockPrompt('templates', { native: false });
  assert.equal(web.showUpgrade, true);
  assert.equal(web.upgradeLabel, 'Upgrade');
});

test('#1971: the sample drawing is one shared hook, wired to Templates', () => {
  assert.match(read('../src/home/useSampleDrawing.js'), /onDropFiles\(\[file\], \{ projectId: null, open: true, sample: true \}\)/);
  assert.match(read('../src/home/DocumentsLedger.jsx'), /useSampleDrawing\(onDropFiles, 'DocumentsLedger'\)/);
  assert.match(src, /useSampleDrawing\(onDropFiles, 'TemplatesEditor'\)/);
  assert.match(read('../src/home/SurveyHub.jsx'), /onShare=\{shareTemplate\}\s*onDropFiles=\{onDropFiles\}/);
  assert.match(read('../src/hooks/useProLock.js'), /export function startProCheckout\(\)/);
  assert.match(read('../src/home/HubShell.jsx'), /\{actionIcon \? <Icon name=\{actionIcon\} size=\{12\} \/> : null\}\{actionLabel\}/);
});
