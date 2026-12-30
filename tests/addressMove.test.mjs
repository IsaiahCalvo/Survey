import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MS_STATE_TAG,
  NEW_ORIGIN,
  hasLocalOnlyWork,
  isNewAddressMicrosoftReturn,
  moveToNewAddressIfSafe,
  planAddressMove,
} from '../src/utils/addressMove.js';
import { microsoftStateFor } from '../src/utils/microsoftOAuthRouting.js';

const fakeWindow = (href, extra = {}) => {
  const url = new URL(href);
  const win = {
    location: {
      href: url.href,
      origin: url.origin,
      protocol: url.protocol,
      hostname: url.hostname,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      replaced: null,
      replace(target) { this.replaced = target; },
    },
    navigator: { onLine: true, userAgent: 'Mozilla/5.0 Chrome/140' },
    document: { documentElement: { dataset: {} } },
    ...extra,
  };
  if (!('top' in extra)) win.top = win;
  return win;
};

// A tiny IndexedDB stand-in: { dbName: { storeName: rowCount } }.
const fakeIdb = (dbs, { listable = true, failOpen = false } = {}) => {
  const opened = [];
  const idb = {
    opened,
    open(name) {
      opened.push(name);
      const request = {};
      setTimeout(() => {
        if (failOpen) {
          request.error = new Error('nope');
          request.onerror?.();
          return;
        }
        const stores = dbs[name] || {};
        request.result = {
          objectStoreNames: { contains: (store) => store in stores },
          close() {},
          transaction(names) {
            const tx = {
              objectStore: (store) => {
                const countRequest = {};
                setTimeout(() => {
                  countRequest.result = stores[store];
                  countRequest.onsuccess?.();
                }, 0);
                return { count: () => countRequest };
              },
            };
            setTimeout(() => tx.oncomplete?.(), 5);
            assert.ok(names.every((n) => n in stores));
            return tx;
          },
        };
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
  if (listable) idb.databases = async () => Object.keys(dbs).map((name) => ({ name, version: 1 }));
  return idb;
};

test('plain web visits to surveytool.app move with path, query and hash', () => {
  assert.deepEqual(planAddressMove(fakeWindow('https://surveytool.app/projects?id=7#p2')), {
    target: `${NEW_ORIGIN}/projects?id=7#p2`,
    needsDataCheck: true,
  });
  assert.equal(planAddressMove(fakeWindow('https://www.surveytool.app/')).target, `${NEW_ORIGIN}/`);
});

test('other addresses never move', () => {
  for (const href of [
    'https://survey.kalvoe.com/',
    'https://survey-nightly.kalvoe.com/',
    'http://localhost:5173/',
    'https://surveytool-nightly.vercel.app/',
    'https://kalvoe.com/',
  ]) {
    assert.equal(planAddressMove(fakeWindow(href)), null, href);
  }
});

test('phone, desktop, Teams, embedded and offline visits stay', () => {
  const stays = [
    fakeWindow('https://surveytool.app/mobile'),
    fakeWindow('https://surveytool.app/mobile/doc/1'),
    fakeWindow('https://surveytool.app/teams'),
    fakeWindow('https://surveytool.app/?nativeShell=expo'),
    fakeWindow('https://surveytool.app/', { ReactNativeWebView: { postMessage() {} } }),
    fakeWindow('https://surveytool.app/', { electronAPI: {} }),
    fakeWindow('https://surveytool.app/', { Capacitor: { isNativePlatform: () => true } }),
    fakeWindow('https://surveytool.app/', { top: {} }),
    fakeWindow('https://surveytool.app/', { navigator: { onLine: false, userAgent: '' } }),
    fakeWindow('https://surveytool.app/', { navigator: { onLine: true, userAgent: 'Survey Electron/33.0' } }),
  ];
  const shell = fakeWindow('https://surveytool.app/');
  shell.document.documentElement.dataset.nativeShell = 'capacitor';
  stays.push(shell);
  for (const win of stays) assert.equal(planAddressMove(win), null, win.location.href);
});

test('sign-in, invite, reset, agent and API addresses stay', () => {
  for (const href of [
    'https://surveytool.app/?code=abc',
    'https://surveytool.app/?code=abc&state=xyz',
    'https://surveytool.app/?error=access_denied&state=xyz',
    'https://surveytool.app/#access_token=a&refresh_token=b&type=recovery',
    'https://surveytool.app/?token_hash=t&type=signup',
    'https://surveytool.app/invite/abc',
    'https://surveytool.app/reset-password',
    'https://surveytool.app/agent-link?c=1',
    'https://surveytool.app/oauth/consent?authorization_id=1',
    'https://surveytool.app/agentid/callback',
    'https://surveytool.app/sign/abc',
    'https://surveytool.app/api/onedrive-open',
    'https://surveytool.app/mcp',
    'https://surveytool.app/.well-known/assetlinks.json',
  ]) {
    assert.equal(planAddressMove(fakeWindow(href)), null, href);
  }
});

test('a plain #section hash still moves', () => {
  assert.equal(planAddressMove(fakeWindow('https://surveytool.app/#settings')).target, `${NEW_ORIGIN}/#settings`);
});

test('a Microsoft return started on the new address moves without a data check', () => {
  const href = `https://surveytool.app/?code=c1&state=abc${MS_STATE_TAG}`;
  assert.equal(isNewAddressMicrosoftReturn(new URL(href)), true);
  assert.deepEqual(planAddressMove(fakeWindow(href)), {
    target: `${NEW_ORIGIN}/?code=c1&state=abc${MS_STATE_TAG}`,
    needsDataCheck: false,
  });
  const cancelled = `https://surveytool.app/?error=access_denied&error_description=no&state=abc${MS_STATE_TAG}`;
  assert.equal(planAddressMove(fakeWindow(cancelled)).needsDataCheck, false);
  assert.equal(isNewAddressMicrosoftReturn(new URL('https://surveytool.app/?code=c1&state=abc')), false);
});

test('Microsoft state needs no tag now that the new address is registered', () => {
  assert.equal(microsoftStateFor('s1', new URL('https://survey.kalvoe.com/projects')), 's1');
  assert.equal(microsoftStateFor('s1', new URL('https://surveytool.app/')), 's1');
  assert.equal(microsoftStateFor('s1', new URL('http://localhost:5173/')), 's1');
});

test('local-only work keeps the visit on surveytool.app', async () => {
  assert.equal(await hasLocalOnlyWork(fakeIdb({})), false);
  assert.equal(await hasLocalOnlyWork(fakeIdb({ 'survey-pdf-cache-v1': { files: 9 } })), false);
  assert.equal(await hasLocalOnlyWork(fakeIdb({
    'survey-annotation-outbox-v2': { pending: 0, quarantined: 0, accepted: 40 },
  })), false);
  for (const dbs of [
    { 'survey-annotation-outbox-v2': { pending: 1, quarantined: 0 } },
    { 'survey-annotation-outbox-v2': { pending: 0, quarantined: 2 } },
    { 'survey-media-uploads': { queued: 1 } },
    { 'survey-device-files-v1': { meta: 1, bytes: 1 } },
    { 'survey-agent': { waiting: 1 } },
    { 'survey-tools-handoff': { files: 1 } },
  ]) {
    assert.equal(await hasLocalOnlyWork(fakeIdb(dbs)), true, JSON.stringify(dbs));
  }
});

test('when local data cannot be read, the visit stays', async () => {
  assert.equal(await hasLocalOnlyWork(undefined), true);
  assert.equal(await hasLocalOnlyWork(fakeIdb({}, { listable: false })), true);
  assert.equal(await hasLocalOnlyWork(fakeIdb({ 'survey-media-uploads': { queued: 0 } }, { failOpen: true })), true);
  const slow = { open() { return {}; }, databases: () => new Promise(() => {}) };
  assert.equal(await hasLocalOnlyWork(slow, { timeoutMs: 20 }), true);
});

test('only listed databases are opened, so none are created', async () => {
  const idb = fakeIdb({ 'survey-media-uploads': { queued: 0 } });
  assert.equal(await hasLocalOnlyWork(idb), false);
  assert.deepEqual(idb.opened, ['survey-media-uploads']);
});

test('moveToNewAddressIfSafe replaces the page only when safe', async () => {
  const clean = fakeWindow('https://surveytool.app/projects', { indexedDB: fakeIdb({}) });
  assert.equal(await moveToNewAddressIfSafe(clean), true);
  assert.equal(clean.location.replaced, `${NEW_ORIGIN}/projects`);

  const busy = fakeWindow('https://surveytool.app/', { indexedDB: fakeIdb({ 'survey-media-uploads': { queued: 3 } }) });
  assert.equal(await moveToNewAddressIfSafe(busy), false);
  assert.equal(busy.location.replaced, null);

  const msReturn = fakeWindow(`https://surveytool.app/?code=c&state=s${MS_STATE_TAG}`, {
    indexedDB: fakeIdb({ 'survey-media-uploads': { queued: 3 } }),
  });
  assert.equal(await moveToNewAddressIfSafe(msReturn), true);

  const newHome = fakeWindow('https://survey.kalvoe.com/', { indexedDB: fakeIdb({}) });
  assert.equal(await moveToNewAddressIfSafe(newHome), false);
  assert.equal(await moveToNewAddressIfSafe(null), false);
});

test('an Issue still waiting to go keeps the visit on this address (KAL-1018)', async () => {
  const storage = (value) => ({ length: 1, key: () => 'survey.projectItems.outbox.v1:me:p1', getItem: () => value });
  const visit = (value) => fakeWindow('https://surveytool.app/', { indexedDB: fakeIdb({}), localStorage: storage(value) });
  assert.equal(await moveToNewAddressIfSafe(visit('{"ops":[{"type":"create"}],"rows":[]}')), false);
  assert.equal(await moveToNewAddressIfSafe(visit('{"ops":[],"rows":[{"id":"a"}]}')), true);
});
