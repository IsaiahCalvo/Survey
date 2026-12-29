// KAL-1046: someone on Survey Free who pays for Walkthru may make any number
// of projects and invite people to them; the database says so. Survey told
// them to upgrade first.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the windows that invite to a project, and the project limit, ask about a Walkthru plan', () => {
  assert.match(read('src/home/ManageTeamModal.jsx'), /const canInvite = PAID_TIERS\.has\(tier\) \|\| walkthruPlan;/);
  // A document or a template is Survey's own: only a project counts there.
  assert.match(read('src/home/ShareModal.jsx'), /useWalkthruPlan\(kind === 'project' \? currentUser\?\.id : null, tier\)/);
  assert.match(read('src/hooks/useSubscriptionLimits.js'), /if \(walkthruPlan\) return \{ \.\.\.own, projects: TIER_LIMITS\.pro\.projects \};/);
});

test('the database holds the same rule for making a project and for inviting', () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const all = readdirSync(dir).sort().map((name) => readFileSync(new URL(name, dir), 'utf8')).join('\n');
  const limit = all.slice(all.toLowerCase().lastIndexOf('function public.get_project_limit'));
  assert.match(limit.slice(0, 900), /has_walkthru_paid_plan/);
  assert.match(all, /project_invites_need_paid_plan[\s\S]{0,400}has_walkthru_paid_plan/);
});
