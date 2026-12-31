import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetSyncPublicBase } from '../supabase/functions/_shared/sheetSync/publicBase.js';
import { answerAccountsDrive } from '../functions/_lib/accountsDrive.js';

const at = (path, init) => new Request(`https://accounts.kalvoe.com${path}`, init);
const redirect = (to) => new Response(null, { status: 302, headers: { Location: to } });

test('Google and Microsoft come back to accounts.kalvoe.com and the server gets the same visit', async () => {
  const asked = [];
  const fetchImpl = async (address, init) => {
    asked.push([address, init.redirect]);
    return redirect('https://survey.kalvoe.com/google-connected.html?result=finish#claim=abc');
  };
  for (const path of ['/drive/oauth/callback?code=a%2Fb&state=s', '/drive/oauth/msgraph/callback?code=c&state=s', '/drive/oauth/msgraph/admin']) {
    const answer = await answerAccountsDrive(at(path), { fetchImpl });
    assert.equal(answer.status, 302);
    assert.equal(answer.headers.get('location'), 'https://survey.kalvoe.com/google-connected.html?result=finish#claim=abc');
    assert.equal(answer.headers.get('cache-control'), 'no-store');
  }
  assert.deepEqual(asked, [
    ['https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/sheet-sync/oauth/callback?code=a%2Fb&state=s', 'manual'],
    ['https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/sheet-sync/oauth/msgraph/callback?code=c&state=s', 'manual'],
    ['https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/sheet-sync/oauth/msgraph/admin', 'manual'],
  ]);
});

test('no answer, or a wrong one, ends on our own page with a way to try again', async () => {
  const lost = async () => { throw new Error('lost'); };
  const broken = async () => new Response('oops', { status: 500 });
  for (const fetchImpl of [lost, broken]) {
    const google = await answerAccountsDrive(at('/drive/oauth/callback?code=a'), { fetchImpl });
    assert.equal(google.headers.get('location'), 'https://survey.kalvoe.com/google-connected.html?result=failed');
    const microsoft = await answerAccountsDrive(at('/drive/oauth/msgraph/callback?code=a'), { fetchImpl });
    assert.equal(microsoft.headers.get('location'), 'https://survey.kalvoe.com/google-connected.html?provider=msgraph&result=failed');
  }
});

test('nothing else is passed on', async () => {
  const fetchImpl = async () => { throw new Error('must not ask'); };
  assert.equal(await answerAccountsDrive(at('/drive/sync'), { fetchImpl }), null);
  assert.equal(await answerAccountsDrive(at('/drive/oauth/callback/x'), { fetchImpl }), null);
  assert.equal(await answerAccountsDrive(at('/sign-in'), { fetchImpl }), null);
  assert.equal((await answerAccountsDrive(at('/drive/oauth/callback?code=a', { method: 'HEAD' }), { fetchImpl })).status, 405);
});

test('the live server comes back through accounts.kalvoe.com; a local stack and a set address keep their own', () => {
  const live = { SUPABASE_URL: 'https://cvamwtpsuvxvjdnotbeg.supabase.co' };
  assert.equal(sheetSyncPublicBase(live), 'https://accounts.kalvoe.com/drive');
  assert.equal(sheetSyncPublicBase({ SUPABASE_URL: `${live.SUPABASE_URL}/` }), 'https://accounts.kalvoe.com/drive');
  assert.equal(sheetSyncPublicBase({ SUPABASE_URL: 'http://kong:8000' }), 'http://kong:8000/functions/v1/sheet-sync');
  assert.equal(sheetSyncPublicBase({ ...live, SHEET_SYNC_PUBLIC_URL: 'http://127.0.0.1:55321/functions/v1/sheet-sync/' }), 'http://127.0.0.1:55321/functions/v1/sheet-sync');
});
