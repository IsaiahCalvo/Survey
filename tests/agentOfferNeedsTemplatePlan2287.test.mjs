/* #2287: on a Free account the agent offered a template line; Yes saved it
   only in this document (the database refuses a Free plan's template update,
   PGRST116), and "Survey template updated" then asked on every open. Offers
   now need a plan that can change templates, as the database checks. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLANS_THAT_EDIT_TEMPLATES, planEditsTemplates } from '../src/utils/templatePlan.js';
import { createSurveyAgentToolbox } from '../src/agent/surveyAgentTools.js';

test('only plans with templates can change one; no plan yet reads as Free', () => {
  assert.equal(planEditsTemplates('free'), false);
  assert.equal(planEditsTemplates(undefined), false);
  assert.equal(planEditsTemplates('nonsense'), false);
  for (const tier of ['pro', 'enterprise', 'developer']) assert.equal(planEditsTemplates(tier), true, tier);
});

test("the list matches the plans' features (TIER_LIMITS)", () => {
  const src = readFileSync(new URL('../src/hooks/useSubscriptionLimits.js', import.meta.url), 'utf8');
  const limits = src.slice(src.indexOf('export const TIER_LIMITS = {'), src.indexOf('\n};', src.indexOf('export const TIER_LIMITS = {')));
  const blocks = Object.fromEntries([...limits.matchAll(/\n {2}(\w+): \{([\s\S]*?)\n {2}\},?/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(blocks).sort(), ['developer', 'enterprise', 'free', 'pro']);
  for (const [tier, body] of Object.entries(blocks)) {
    assert.equal(/'templates'|'all'/.test(body), PLANS_THAT_EDIT_TEMPLATES.includes(tier), tier);
  }
});

test("the agent's bridge says the template can't be changed on a plan without templates", () => {
  const src = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(src, /const planCanEditTemplates = planEditsTemplates\(planTier\);/);
  const bridge = src.slice(src.indexOf('canEditTemplate: canEditSurveyMarkers'), src.indexOf('addChecklistLine:'));
  assert.match(bridge, /&& planCanEditTemplates\n/);
});

test('with canEditTemplate false the offer tools refuse, so nothing is offered', async () => {
  const template = { id: 't1', modules: [{ id: 'm1', name: 'Install', categories: [{ id: 'c1', name: 'Door', checklist: [{ id: 'i1', text: 'Hinge' }] }] }] };
  const bridge = { template, markers: {}, canEdit: true, canEditTemplate: false, addChecklistLine: () => {}, addCategory: () => {} };
  const toolbox = createSurveyAgentToolbox({ getBridge: () => bridge, offered: new Set() });
  const r = await toolbox.run('offer_checklist_line', { category_id: 'c1', text: 'Closer' });
  assert.equal(r.isError, true);
  assert.match(r.content, /cannot change the template, so do not offer/);
});

test("on a plan without templates the agent is told to say the plan can't save them, not 'not editable'", async () => {
  const src = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(src, /templatePlanBlocked: !planCanEditTemplates,/);
  const template = { id: 't1', modules: [{ id: 'm1', name: 'Install', categories: [{ id: 'c1', name: 'Door', checklist: [{ id: 'i1', text: 'Hinge' }] }] }] };
  const bridge = { template, markers: {}, canEdit: true, canEditTemplate: false, templatePlanBlocked: true, addChecklistLine: () => {}, addCategory: () => {} };
  const toolbox = createSurveyAgentToolbox({ getBridge: () => bridge, offered: new Set() });
  const r = await toolbox.run('offer_checklist_line', { category_id: 'c1', text: 'Closer' });
  assert.equal(r.isError, true);
  assert.match(r.content, /This plan can't save template changes; Pro, Enterprise and Developer plans can\./);
  const ctx = JSON.parse((await toolbox.run('get_survey_context', {})).content);
  assert.equal(ctx.template_editable, false);
  assert.match(ctx.template_note, /This plan can't save template changes/);
});
