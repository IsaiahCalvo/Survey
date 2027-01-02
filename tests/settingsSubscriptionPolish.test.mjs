// Settings > Plan and billing polish (KAL-652 batch 16, KAL-1088).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/SettingsPlan.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/home/settingsWindow.css', import.meta.url), 'utf8');
const usage = readFileSync(new URL('../src/components/UsageIndicator.jsx', import.meta.url), 'utf8');

test('Your plan is a quiet status with a tick, not an accent button look', () => {
  assert.equal((jsx.match(/<Icon name="check"[^>]*\/>Your plan/g) || []).length, 1, 'one card draws all three plans');
  assert.match(jsx, /current=\{tier === 'free'\}[^]*current=\{tier === 'pro'\}[^]*current=\{tier === 'enterprise'\}/);
  const rule = css.match(/\.kvset-plan__mine \{([^}]*)\}/)[1];
  assert.doesNotMatch(rule, /background|border/);
  assert.match(rule, /color: var\(--kv-text-3\)/);
  assert.match(css, /\.kvset-plan\[data-current\] \.kvset-plan__mine \{ color: var\(--kv-text\);/);
});

test('Recommended is a pill, not coral words in brackets', () => {
  assert.ok(!jsx.includes('(Recommended)'));
  assert.match(css, /\.kvset-plan__tag \{[^}]*background: var\(--ks-wash\)/);
});

test('the Free nudge names the limit that set it off', async () => {
  const src = usage.match(/export const freeNudgeTitle = [\s\S]*?\n\};\n/)[0].replace('export ', '');
  const freeNudgeTitle = new Function(`${src}; return freeNudgeTitle;`)();
  assert.equal(freeNudgeTitle({ storagePercentage: 0, projectsPercentage: 100, documentsPercentage: 40 }), "You've used all your free projects");
  assert.equal(freeNudgeTitle({ storagePercentage: 0, projectsPercentage: 0, documentsPercentage: 80 }), "You're close to your free documents limit");
  assert.equal(freeNudgeTitle({ storagePercentage: 85, projectsPercentage: 0, documentsPercentage: 40 }), 'Running low on space');
  assert.equal(freeNudgeTitle({ storagePercentage: 100, projectsPercentage: 100, documentsPercentage: 0 }), 'Your storage is full');
  assert.ok(!/>\s*Running low on space\?/.test(usage), 'the old fixed heading is gone');
});

test('someone who had a plan or a trial is offered Pro, never a second trial (KAL-1046)', () => {
  assert.match(jsx, /supabase\.rpc\('had_suite_plan'\)/);
  assert.match(jsx, /setTrialUsed\(hadPlan \|\| data\?\.status === 'canceled'\)/);
  assert.match(jsx, /trialUsed \? 'Upgrade to Pro' : yearly \? 'Start annual trial'/);
});

test('whoever bought the whole Suite reads its name, not "Pro" alone (KAL-1046)', () => {
  assert.match(jsx, /supabase\.rpc\('holds_suite_plan'\)/);
  assert.match(jsx, /const planName = holdsSuite && tier === 'pro' \? 'Kal Voe Suite' : titled\(tier\);/);
  assert.match(jsx, /<Row id="plan-current"[^>]*state=\{planName\}>/);
});
