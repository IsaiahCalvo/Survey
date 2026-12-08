// Survey #2381: a bad phone-signature link gets the error card with a way
// home, and /reset-password with no link answers at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recoveryLinkIn, resolveRecoveryPhase } from '../src/components/authFlow.js';

test('a reset address with no code or token is not a link', () => {
  assert.equal(recoveryLinkIn(''), false);
  assert.equal(recoveryLinkIn('?next=/'), false);
  assert.equal(recoveryLinkIn('#error=access_denied&error_code=otp_expired'), false);
  assert.equal(recoveryLinkIn('?code=abc'), true);
  assert.equal(recoveryLinkIn('#access_token=a&type=recovery'), true);
  assert.equal(recoveryLinkIn('?token_hash=x&type=recovery'), true);
  assert.equal(recoveryLinkIn('?barcode=1'), false);
});

test('no link: invalid as soon as boot shows no session, without the grace wait', () => {
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: true, graceElapsed: false, linkInUrl: false }), 'invalid');
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: false, graceElapsed: false, linkInUrl: false }), 'checking');
  assert.equal(resolveRecoveryPhase({ hasSession: true, bootFinished: true, graceElapsed: false, linkInUrl: false }), 'ready');
  // A real link still gets the grace time.
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: true, graceElapsed: false, linkInUrl: true }), 'checking');
});

test('the reset page reads the address as it booted', () => {
  const src = readFileSync(new URL('../src/components/ResetPasswordPage.jsx', import.meta.url), 'utf8');
  assert.match(src, /useState\(recoveryLinkAtBoot\)/);
  assert.match(src, /graceElapsed,\s*linkInUrl,\s*\}\);/);
});

test('a bad signature link shows the card and Back to Survey', () => {
  const src = readFileSync(new URL('../src/home/PhoneSignPage.jsx', import.meta.url), 'utf8');
  const bad = src.slice(src.indexOf("status === 'bad-link' && ("), src.indexOf("status === 'sent' && ("));
  assert.match(bad, /className="phone-sign-card"/);
  assert.match(bad, /This link doesn&apos;t work/);
  assert.match(bad, /onClick=\{goHome\}>Back to Survey<\/button>/);
  const css = readFileSync(new URL('../src/components/SignatureCard.css', import.meta.url), 'utf8');
  assert.match(css, /\.phone-sign-page--card \{[^}]*align-items: center/);
});
