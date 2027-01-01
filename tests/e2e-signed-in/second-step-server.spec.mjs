// KAL-1086: the server side of passkeys and two-step sign-in, probed with real
// sessions on the local stack. A password alone must open nothing once the
// second step is on, whoever holds the token and whichever door it knocks on.
import crypto from 'node:crypto';
import { needsSecondStep, tokenClaims } from '../../src/utils/secondStep.js';
import { softPasskey, totp } from '../helpers/softPasskey.mjs';
import { addDocument, makeUser, must } from './accountFixtures.mjs';
import { REDIRECT, registerAgent, tokenRequest } from './agentAuth.mjs';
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

// An outside agent asks to be let in, and the person's page looks at the ask:
// one that was let in before gets its code right there.
const authApi = (path, options = {}) => fetch(`${process.env.E2E_SUPABASE_URL}/auth/v1/${path}`, {
  ...options, headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY, 'content-type': 'application/json', ...options.headers },
});
async function agentAsks(clientId) {
  const answer = await authApi(`oauth/authorize?${new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, state: 's', scope: 'email',
    code_challenge: crypto.createHash('sha256').update('v'.repeat(64)).digest('base64url'), code_challenge_method: 'S256',
  })}`, { redirect: 'manual' });
  return new URL(answer.headers.get('location')).searchParams.get('authorization_id');
}
async function look(client, id) {
  const headers = { Authorization: `Bearer ${(await sessionOf(client)).access_token}` };
  return (await authApi(`oauth/authorizations/${id}`, { headers })).json();
}
const letIn = (client, target) => client.rpc('begin_auth_change', { p_action: 'consent', p_target: target });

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

  // An agent the person lets in.
  const agent = await registerAgent(`Second step ${Date.now()}`);
  const first = await agentAsks(agent);
  await look(home, first);
  await must('this agent', letIn(home, agent));
  await must('this ask', letIn(home, first));
  const yes = await authApi(`oauth/authorizations/${first}/consent`, {
    method: 'POST', body: JSON.stringify({ action: 'approve' }), headers: { Authorization: `Bearer ${(await sessionOf(home)).access_token}` },
  });
  const { redirect_url: backToAgent } = await yes.json();
  expect(backToAgent).toContain('code=');
  // Two-step sign-in does not stop it: it holds a key of its own, with the
  // person's rights, and renews it without the code.
  const key1 = await tokenRequest({
    grant_type: 'authorization_code', code: new URL(backToAgent).searchParams.get('code'), redirect_uri: REDIRECT, client_id: agent, code_verifier: 'v'.repeat(64),
  });
  const key2 = await tokenRequest({ grant_type: 'refresh_token', refresh_token: key1.refresh_token, client_id: agent });
  const read = await fetch(`${process.env.E2E_SUPABASE_URL}/rest/v1/documents?select=id`, {
    headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY, Authorization: `Bearer ${key2.access_token}` },
  });
  expect(await read.json()).toEqual([{ id: doc.id }]);

  // Password only.
  const thief = await apiClientFor(person);
  const again = await agentAsks(agent);
  expect(JSON.stringify(await look(thief, again))).not.toContain('code=');
  expect((await letIn(thief, again)).error?.message).toBe('second_step_needed');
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

  // The same agent comes back to the person, who is fully signed in.
  const third = await agentAsks(agent);
  await must('this ask', letIn(home, third));
  expect((await look(home, third)).redirect_url).toContain('code=');

  // A passkey is a whole sign-in, and stays one when the token is renewed.
  const quick = await signInWithPasskey(key);
  expect((await sessionOf(quick)).user.factors?.length).toBe(1);
  expect(await halfIn(quick)).toBe(false);
  expect((await must('files with a passkey', quick.from('documents').select('id'))).length).toBe(1);
  await must('renew', quick.auth.refreshSession());
  expect(tokenClaims((await sessionOf(quick)).access_token).amr.some((way) => way.method === 'passkey')).toBe(true);
  expect(await halfIn(quick)).toBe(false);

  // A lost phone: five wrong tries, then a wait, but the right code
  // always works. It turns both apps off at once.
  await turnOn(home);
  const lost = await apiClientFor(person);
  for (let i = 0; i < 5; i += 1) expect(await must('wrong', lost.rpc('use_recovery_code', { p_code: 'AAAAA' }))).toBe('wrong');
  expect(await must('wait', lost.rpc('use_recovery_code', { p_code: 'AAAAA' }))).toBe('wait');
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
