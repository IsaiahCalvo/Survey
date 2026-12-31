import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptTemplateVersion, bindUsedTemplate, needsTemplateVersionChoice, keepsTemplateVersion, templateFingerprint, templateBindingKey, withExcelLinkFrom, isRetainedSurveyTemplate, isSurveyTemplateRestorationReady, hasSurveyTemplateMarks, startSurveyTemplateObservation, observeUnusedSurveyTemplateUpdate } from '../src/utils/surveyTemplateBinding.js';
const original = { id:'t', name:'Test', modules:[{id:'m', categories:[{id:'c',name:'Wall',checklist:[]}]}], entities:[] };
const revised = { ...original, name: 'Revised' };
test('never used templates do not prompt, meaningful used versions do',()=>{
  assert.equal(needsTemplateVersionChoice(null,revised),false);
  const binding=bindUsedTemplate(original);
  assert.equal(needsTemplateVersionChoice(binding,{...original,updatedAt:'later'}),false);
  assert.equal(needsTemplateVersionChoice(binding,revised),true);
  assert.equal(templateFingerprint({...original,updatedAt:'later'}),templateFingerprint(original));
});
test('keeping a version keeps its definitions; only a later new edit prompts again',()=>{
  const binding=acceptTemplateVersion(bindUsedTemplate(original),revised,false);
  assert.deepEqual(binding.snapshot,original);
  assert.equal(needsTemplateVersionChoice(binding,revised),false);
  assert.equal(needsTemplateVersionChoice(binding,{...revised,name:'Third'}),true);
  assert.strictEqual(bindUsedTemplate(revised,binding),binding);
});
test('a version kept by choice exports without asking again, until the template changes once more',()=>{
  const used=bindUsedTemplate(original);
  assert.equal(keepsTemplateVersion(null,revised),false);
  assert.equal(keepsTemplateVersion(used,revised),false);
  const kept=acceptTemplateVersion(used,revised,false);
  assert.equal(keepsTemplateVersion(kept,revised),true);
  assert.equal(keepsTemplateVersion(kept,{...revised,name:'Third'}),false);
  assert.equal(keepsTemplateVersion(acceptTemplateVersion(used,revised,true),revised),false);
});
test('using latest replaces the binding without mutating either version; document/user keys differ',()=>{
  const binding=acceptTemplateVersion(bindUsedTemplate(original),revised,true);
  assert.deepEqual(binding.snapshot,revised);
  assert.equal(needsTemplateVersionChoice(binding,revised),false);
  assert.notStrictEqual(binding.snapshot,revised);
  assert.notEqual(templateBindingKey('a','u','t'),templateBindingKey('b','u','t'));
  assert.notEqual(templateBindingKey('a','u','t'),templateBindingKey('a','v','t'));
});

const observe = (observation, active = original, latest = original, extra = {}) => observeUnusedSurveyTemplateUpdate(observation, { active, latest, restorationReady: true, ...extra });
test('only an observed shared revision updates a known-unused active Survey', () => {
  const initial = observe(null);
  assert.equal(initial.update, null);
  assert.strictEqual(observe(initial.observation, original, revised).update, revised);
  assert.equal(isRetainedSurveyTemplate(null, original, revised), false);
  assert.equal(observe(null, original, revised).update, null, 'an initial mismatch is not an observed shared edit');
  assert.equal(observe(initial.observation, original, { ...original, updatedAt: 'later' }).update, null);
});
test('a delayed restore blocks adoption and retained/late marks keep the old version', () => {
  const initial = observe(null);
  const pending = observe(initial.observation, original, revised, { restorationReady: false });
  assert.equal(pending.update, null);
  assert.strictEqual(observe(pending.observation, original, revised).update, revised, 'a known-empty restore can adopt the queued shared edit');
  const marksArrive = observe(pending.observation, original, revised, { hasMarks: true });
  assert.equal(marksArrive.update, null);
  assert.equal(marksArrive.observation.pendingBase, null);
  const used = bindUsedTemplate(original);
  assert.equal(observe(pending.observation, original, revised, { binding: used }).update, null);
  const kept = acceptTemplateVersion(used, revised, false);
  assert.equal(observe(pending.observation, original, revised, { binding: kept }).update, null);
  assert.equal(isRetainedSurveyTemplate(kept, original, revised), true);
  assert.deepEqual(kept.snapshot, original);
});
test('local drafts and failed/stale shared saves cannot replace the active selection', () => {
  const initial = observe(null);
  const draft = { ...original, modules: [...original.modules, { id: 'local', name: 'Local category module', categories: [] }] };
  assert.equal(observe(initial.observation, draft, original).update, null);
  assert.equal(observe(initial.observation, draft, revised).update, null);
  const pending = observe(initial.observation, original, revised, { restorationReady: false });
  assert.equal(observe(pending.observation, draft, revised).update, null);
  assert.equal(observe(initial.observation, draft, draft).update, null, 'publishing the local draft is not an incoming revision');
});
test('restoration requires PDF data/import and the current cloud document snapshot', () => {
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: true }), false);
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: false }), true);
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: false, loadFailed: true }), false);
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: false, documentId: 'doc', hydration: { ready: false, documentId: 'doc' } }), false);
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: false, documentId: 'doc', hydration: { ready: true, documentId: 'old-doc' } }), false);
  assert.equal(isSurveyTemplateRestorationReady({ isLoadingPDF: false, documentId: 'doc', hydration: { ready: true, documentId: 'doc' } }), true);
  const marks = { restored: { moduleId: 'm' } };
  assert.equal(hasSurveyTemplateMarks(original, marks), true);
  assert.equal(hasSurveyTemplateMarks(original, {}, { 1: { objects: [{ moduleId: 'm' }] } }), true);
  assert.equal(hasSurveyTemplateMarks(original, { unrelated: { moduleId: 'other' } }), false);
});

test('a temporary missing shared list preserves the exact observed selection base', () => {
  const selected = startSurveyTemplateObservation(original);
  const missing = observeUnusedSurveyTemplateUpdate(selected, { active: original, latest: null, restorationReady: true });
  assert.strictEqual(missing.observation, selected);
  assert.equal(missing.update, null);
  assert.strictEqual(observe(missing.observation, original, revised).update, revised);
  const pending = observe(selected, original, revised, { restorationReady: false });
  const pendingMissing = observeUnusedSurveyTemplateUpdate(pending.observation, { active: original, latest: null });
  assert.strictEqual(observe(pendingMissing.observation, original, revised).update, revised);
  assert.equal(observe(missing.observation, original, revised, { binding: bindUsedTemplate(original) }).update, null);
  assert.equal(observe(missing.observation, original, revised, { hasMarks: true }).update, null);
});
test('explicit entry anchors a cold update but never overrides an unknown selection or local draft', () => {
  const selected = startSurveyTemplateObservation(original);
  assert.strictEqual(observe(selected, original, revised).update, revised);
  assert.equal(observe(null, original, revised).update, null);
  assert.equal(observe(selected, { ...original, name: 'Local draft' }, revised).update, null);
  assert.equal(observe(selected, original, revised, { restorationReady: false }).update, null);
  assert.equal(startSurveyTemplateObservation(null), null);
  const other = { ...original, id: 'other' };
  const missingOther = observeUnusedSurveyTemplateUpdate(selected, { active: other, latest: null });
  assert.equal(missingOther.observation, null);
});

test('a changed answer list is a new template version; older bindings do not prompt for nothing', () => {
  const sizes = [{ value: 'S', tone: 'neutral' }, { value: 'L', tone: 'neutral' }];
  const withSizes = { ...original, answerSet: sizes };
  assert.equal(templateFingerprint(original), templateFingerprint({ ...original, answerSet: undefined }));
  const binding = bindUsedTemplate(withSizes);
  assert.equal(needsTemplateVersionChoice(binding, withSizes), false);
  assert.equal(needsTemplateVersionChoice(binding, { ...withSizes, answerSet: [...sizes, { value: 'XL', tone: 'neutral' }] }), true);
  assert.equal(needsTemplateVersionChoice(binding, original), true);
  // Stored before answer lists were part of the fingerprint.
  const legacy = { ...binding, fingerprint: templateFingerprint(original) };
  assert.equal(needsTemplateVersionChoice(legacy, { ...withSizes, answerSet: sizes.map((a) => ({ tone: a.tone, value: a.value })) }), false);
  assert.equal(needsTemplateVersionChoice(legacy, { ...withSizes, answerSet: sizes.slice(0, 1) }), true);
  assert.equal(needsTemplateVersionChoice(acceptTemplateVersion(binding, { ...withSizes, answerSet: sizes.slice(0, 1) }, false), { ...withSizes, answerSet: sizes.slice(0, 1) }), false);
  // Kept (reviewed) before the change: a later answer-only edit still asks.
  const reviewed = { ...binding, fingerprint: 'older', reviewedFingerprint: templateFingerprint(original) };
  assert.equal(needsTemplateVersionChoice(reviewed, withSizes), false);
  assert.equal(needsTemplateVersionChoice(reviewed, { ...withSizes, answerSet: sizes.slice(0, 1) }), true);
});

test('the Excel layout and the Auto-mark as Complete switch are part of the version', () => {
  const base = { id: 't1', name: 'Doors', modules: [], entities: [] };
  const bound = bindUsedTemplate(base);
  for (const changed of [{ ...base, exportKitId: 'wireless-lock-schedule' }, { ...base, autoComplete: false }]) {
    assert.notEqual(templateFingerprint(changed), templateFingerprint(base));
    assert.equal(needsTemplateVersionChoice(bound, changed), true);
    // Bound before these joined the fingerprint, with the same setting: no question.
    const older = { ...bindUsedTemplate(changed), fingerprint: templateFingerprint(base) };
    assert.equal(needsTemplateVersionChoice(older, changed), false);
  }
  // The switch on is the default, the same version as unset.
  assert.equal(templateFingerprint({ ...base, autoComplete: true }), templateFingerprint(base));
  // A template with its own answers keeps the fingerprint it always had.
  const answers = [{ value: 'Y', tone: 'good' }];
  assert.equal(templateFingerprint({ ...base, answerSet: answers }), JSON.stringify({ answerSet: [{ tone: 'good', value: 'Y' }], entities: [], modules: [], name: 'Doors' }));
});

test('a kept version opens with the workbook the template is linked to now, or none',()=>{
  const linked={...original,linkedExcelPath:'/Users/a/walk.xlsx',isOneDrive:false};
  const kept=bindUsedTemplate(original).snapshot;
  assert.deepEqual(withExcelLinkFrom(kept,{...linked,name:'Revised'}),linked);
  assert.equal(templateFingerprint(withExcelLinkFrom(kept,linked)),templateFingerprint(original));
  assert.deepEqual(withExcelLinkFrom(linked,original),original);
  assert.strictEqual(withExcelLinkFrom(kept,original),kept);
});
