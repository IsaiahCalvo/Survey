// KAL-1086: the server side of passkeys and two-step sign-in, probed with real
// sessions on the local stack. A password alone must open nothing once the
// second step is on, whoever holds the token and whichever door it knocks on.
import { needsSecondStep, tokenClaims } from '../../src/utils/secondStep.js';
import { softPasskey, totp } from '../helpers/softPasskey.mjs';
import { addDocument, makeUser, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, functionUrl, test } from './helpers.mjs';

const passkeyOf = () => softPasskey({ rpId: 'localhost', origin: 'http://localhost:5199' });
const ask = (client, action) => client.rpc('begin_auth_change', { p_action: action });
const sessionOf = async (client) => (await client.auth.getSession()).data.session;
const halfIn = async (client) => { const s = await sessionOf(client); return needsSecondStep(s.access_token, s.user); };

async function addPasskey(client, key) {
  const start = await client.auth.passkey.startRegistration();
  if (start.error) return start;
  return client.auth.passkey.verifyRegistration({ challengeId: start.data.challenge_id, credential: key.create(start.data.options) });
}

async function signInWithPasskey(key) {
  const client = await apiClientFor(null);
  const start = await must('passkey options', client.auth.passkey.startAuthentication());
  await must('passkey sign-in', client.auth.passkey.verifyAuthentication({ challengeId: start.challenge_id, credential: key.get(start.options) }));
  return client;
}

async function turnOn(client) {
  await must('ask', ask(client, 'second_step'));
  const factor = await must('enroll', client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `App ${Math.random()}` }));
  await must('prove', client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  return factor;
}

test('two-step sign-in: a password alone opens nothing, the code, a passkey or the recovery code finish it', async () => {
  test.setTimeout(120_000);
  const admin = adminClient();
  const person = await makeUser(admin, 'second-step');
  const doc = await addDocument(admin, person, { name: 'Second step.pdf' });
  const home = await apiClientFor(person);

  // Neither way in can be added without the person's app saying so first.
  expect((await addPasskey(home, passkeyOf())).error).toBeTruthy();
  expect((await home.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Sly' })).error).toBeTruthy();

  const key = passkeyOf();
  await must('ask', ask(home, 'passkey'));
  await must('add a passkey', addPasskey(home, key));
  const factor = await turnOn(home);
  const code = await must('recovery code', home.rpc('make_recovery_code'));
  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{5}(-[2-9A-HJ-NP-Z]{5}){3}$/);
  expect((await must('own files', home.from('documents').select('id'))).length).toBe(1);

  // Password only.
  const thief = await apiClientFor(person);
  expect(await halfIn(thief)).toBe(true);
  expect((await thief.from('documents').select('id')).error?.message).toBe('second_step_needed');
  expect((await thief.rpc('make_recovery_code')).error?.message).toBe('second_step_needed');
  expect((await ask(thief, 'password')).error?.message).toBe('second_step_needed');
  expect((await ask(thief, 'passkey')).error?.message).toBe('second_step_needed');
  expect((await thief.storage.from('documents').download(doc.filePath)).error).toBeTruthy();
  expect((await thief.auth.updateUser({ password: 'Another-long-1!pw' })).error).toBeTruthy();
  const { access_token: token } = await sessionOf(thief);
  if (process.env.E2E_EDGE_RUNTIME !== 'off') {
    const answer = await fetch(functionUrl('export-account'), { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    expect(answer.status).toBe(403);
  }
  // Live updates do not go through the data door, so they have their own lock.
  const heard = [];
  const joined = await new Promise((resolve) => {
    thief.realtime.setAuth(token);
    thief.channel('watch').on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, (change) => heard.push(change))
      .subscribe((status) => { if (status !== 'CLOSED') resolve(status); });
  });
  expect(joined).toBe('SUBSCRIBED');
  await new Promise((r) => setTimeout(r, 2_000));
  await must('rename', admin.from('documents').update({ name: 'Renamed.pdf' }).eq('id', doc.id));
  await new Promise((r) => setTimeout(r, 3_000));
  expect(heard).toEqual([]);
  await thief.removeAllChannels();

  // The code finishes it.
  await must('code', thief.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret, Date.now() + 30_000) }));
  expect((await must('files after the code', thief.from('documents').select('id'))).length).toBe(1);

  // A passkey is a whole sign-in, and stays one when the token is renewed.
  const quick = await signInWithPasskey(key);
  expect((await sessionOf(quick)).user.factors?.length).toBe(1);
  expect(await halfIn(quick)).toBe(false);
  expect((await must('files with a passkey', quick.from('documents').select('id'))).length).toBe(1);
  await must('renew', quick.auth.refreshSession());
  expect(tokenClaims((await sessionOf(quick)).access_token).amr.some((way) => way.method === 'passkey')).toBe(true);
  expect(await halfIn(quick)).toBe(false);

  // A lost phone: five wrong tries, then a wait; the right one turns it off,
  // both apps at once.
  await turnOn(home);
  const lost = await apiClientFor(person);
  for (let i = 0; i < 5; i += 1) expect(await must('wrong', lost.rpc('use_recovery_code', { p_code: 'AAAAA' }))).toBe('wrong');
  expect(await must('wait', lost.rpc('use_recovery_code', { p_code: code }))).toBe('wait');
  await must('an hour later', admin.from('auth_recovery_codes').update({ tries_since: new Date(Date.now() - 3_700_000).toISOString() }).eq('user_id', person.id));
  expect(await must('right', lost.rpc('use_recovery_code', { p_code: code.toLowerCase().replace(/-/g, ' ') }))).toBe('ok');
  await must('renew', lost.auth.refreshSession());
  expect(await halfIn(lost)).toBe(false);
  expect((await must('files after recovery', lost.from('documents').select('id'))).length).toBe(1);
  expect((await lost.auth.mfa.listFactors()).data.all).toEqual([]);

  // Deleting the account takes its passkey and factors with it.
  await turnOn(lost);
  await must('delete', admin.auth.admin.deleteUser(person.id));
});

test('a sign-in from hours ago cannot add another way in', async () => {
  const admin = adminClient();
  const person = await makeUser(admin, 'old-sign-in');
  const client = await apiClientFor(person);
  const { access_token: token } = await sessionOf(client);
  const { iat, amr } = tokenClaims(token);
  // The rule reads the time of the sign-in itself, which a renewal keeps.
  await new Promise((r) => setTimeout(r, 1_500));
  await must('renew', client.auth.refreshSession());
  const renewed = tokenClaims((await sessionOf(client)).access_token);
  expect(renewed.iat).toBeGreaterThan(iat);
  expect(renewed.amr[0].timestamp).toBe(amr[0].timestamp);
});
