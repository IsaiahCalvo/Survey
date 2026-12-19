// Survey #2374: a template's second invite to the same address is refused
// with words that name no missing button (templates have no Resend invite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMPLATE_ALREADY_INVITED_WORDS } from '../src/services/pendingInviteCheck.js';
import { summarizeInviteSend } from '../src/home/inviteSendSummary.js';

test('template refusal words name nothing that is not there', () => {
  assert.equal(TEMPLATE_ALREADY_INVITED_WORDS, "They're already invited. Ask them to open the invite email they already have");
  assert.doesNotMatch(TEMPLATE_ALREADY_INVITED_WORDS, /Resend|Revoke|Manage/);
});

test('the template service refuses with the template words, not the project ones', () => {
  const src = readFileSync(new URL('../src/services/templateInviteService.js', import.meta.url), 'utf8');
  assert.match(src, /alreadyInvited: true, error: TEMPLATE_ALREADY_INVITED_WORDS/);
  assert.doesNotMatch(src, /\bALREADY_INVITED_WORDS\b/);
});

test('the Share window shows it as one sentence', () => {
  const s = summarizeInviteSend([{ email: 'a@x.test', result: { success: false, alreadyInvited: true, error: TEMPLATE_ALREADY_INVITED_WORDS } }], { roleLabel: 'Viewer' });
  assert.equal(s.message, "Couldn't invite a@x.test. They're already invited. Ask them to open the invite email they already have.");
});
