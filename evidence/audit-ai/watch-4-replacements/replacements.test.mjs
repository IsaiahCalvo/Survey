import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteTalkTurn } from './talkGrammar.mjs';
import { planOfflineTurn } from '../../../src/agent/offlineHelper.js';
import { fakeBridge } from '../watch4-drawing.mjs';
import { lookTagsFromOcr, lookNeedsVision, squeezeOcr } from './lookTags.mjs';
import { speakPlan, chooseSpeakEngine } from './speakDevice.mjs';
import { evenCues, splitSentences } from './evenCues.mjs';
import { buildFallbackMeetingIntelligence } from './fallbackSummary.mjs';
import { ttsWorkerPlan } from './deviceTts.mjs';

const DICT = ['D-117', 'D-104', 'Door 4.2', '310H-R1409', 'CAM-2-14', 'VAV-12'];

test('1 Talk: grammar then planOfflineTurn, no model', () => {
  const text = rewriteTalkTurn('uh D one seventeen lock installed yes').text;
  const plan = planOfflineTurn(text, fakeBridge());
  assert.ok(plan);
  assert.ok(plan.calls?.length);
});

test('2 Look OCR squeeze + tags; empty OCR needs vision', () => {
  assert.equal(squeezeOcr('D- 104  310H - R1409'), 'D-104 310H-R1409');
  const tags = lookTagsFromOcr('D- 117 VON DUPRIN 99', DICT).tags;
  assert.ok(tags.includes('D-117'));
  assert.equal(lookNeedsVision('D-117 lock', DICT), false);
  assert.equal(lookNeedsVision('', DICT), true);
  assert.equal(lookNeedsVision('the closer is damaged', DICT), true);
});

test('3 Speak uses device engine; never openai', () => {
  assert.equal(chooseSpeakEngine({ pocketOk: true, cloudConfigured: true }), 'pocket');
  assert.equal(chooseSpeakEngine({ pocketOk: false, cloudConfigured: true }), 'speechSynthesis');
  const plan = speakPlan('Set D-117 card reader to Y.', { pocketOk: false });
  assert.equal(plan.engine, 'speechSynthesis');
  assert.match(plan.spoken, /D 117/);
});

test('4 Walkthru even cues keep Door 4.2 and Rev. A in one line', () => {
  const parts = splitSentences('See Rev. A. Door 4.2 is loose.');
  assert.deepEqual(parts, ['See Rev. A.', 'Door 4.2 is loose.']);
  const cues = evenCues('Door 4.2 is loose. Confirm the closer.', 10_000);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'Door 4.2 is loose.');
  assert.ok(cues[1].startMs > 0);
});

test('5 Summary fallback copies; no invented owner/due', () => {
  const out = buildFallbackMeetingIntelligence('Confirm power at D-117. The lobby is noisy.');
  assert.equal(out.actionItems[0].owner, null);
  assert.equal(out.actionItems[0].due, null);
  assert.match(out.actionItems[0].title, /Confirm power/i);
});

test('6 Walkthru TTS worker never POSTs OpenAI even if a key is set', () => {
  const plan = ttsWorkerPlan({ openaiKey: 'sk-test', text: 'Hello' });
  assert.equal(plan.action, 'device');
  assert.equal(plan.openai, false);
  assert.equal(ttsWorkerPlan({ openaiKey: 'sk-test', text: '  ' }).action, 'skip');
});
