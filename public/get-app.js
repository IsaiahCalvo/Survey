// What get-app.html does (KAL-991): sends a phone straight to the app's store
// page. It shows itself only when it has to: the store didn't open, this
// browser holds work that isn't saved online yet, or (Plot) there is no phone
// app. The same file in Survey, Walkthru and Plot; Survey holds the source.
// The page's <html> tag names the app; the store links are in phone-gate.js.
(function () {
  var root = document.documentElement;
  var gate = window.kalvoePhoneGate;
  var app = root.getAttribute('data-app');
  // The suite's Appearance choice (SUITE-RULES, "Light and dark"), before the
  // first paint. Dark until the person picks.
  try {
    var look = window.localStorage.getItem('kalvoe.appearance');
    if (look === 'light' || (look === 'system' && !window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      root.setAttribute('data-theme', 'light');
    }
  } catch (e) { /* storage is blocked */ }
  var name = { survey: 'Survey', walkthru: 'Walkthru', plot: 'Plot' }[app];

  // The page the person was after. Only ever a page of this same site.
  var target = window.location.origin + '/';
  try {
    var asked = new URL(decodeURIComponent(window.location.hash.slice(1)) || '/', window.location.origin);
    if (asked.origin === window.location.origin && !/^\/get-app(?:\.html)?$/.test(asked.pathname)) target = asked.href;
  } catch (e) { /* a broken link: the front page */ }

  // A link passed on from a phone and opened on a computer goes to the app.
  if (gate && (gate.isInstalledApp() || !gate.isPhone())) {
    window.location.replace(target);
    return;
  }

  // Work that is only in this browser until it reaches the server.
  var WORK = {
    survey: {
      stores: {
        'survey-annotation-outbox-v2': ['pending', 'quarantined'],
        'survey-media-uploads': ['queued'],
        'survey-pending-uploads-v1': ['files'],
        'survey-device-files-v1': ['meta'],
        'survey-agent': ['waiting']
      },
      keys: /^survey(?:\.(?:templatesDraft|offlineLibrary|projectItems\.outbox)\.|:leaving-edit:)/
    },
    walkthru: {
      stores: {
        'walkthru-pending-media': ['media'],
        'walkthru-pending-recordings': ['recordings'],
        'walkthru-recording-chunks': ['takes'],
        'walkthru-device-files': ['files'],
        'walkthru-new-walks': ['walks']
      },
      keys: /^walkthru:(?:pending-|comment-outbox:|form-values-waiting:|bookmarks-waiting:)|^walkthrough:[^:]+:(?:node:[^:]+:(?:title|notes)|notes)$/
    },
    plot: { stores: {}, keys: /^plot\.site\.revisions\.v1$/ }
  }[app];

  // A queue with nothing in it may still hold a list to show with no signal.
  function hasSavedKeys(pattern) {
    if (!pattern) return false;
    for (var i = 0; i < window.localStorage.length; i += 1) {
      var key = window.localStorage.key(i) || '';
      if (pattern.test(key) && !/^(?:|\[\]|\{\}|null)$|^\{"ops":\[\]/.test(window.localStorage.getItem(key) || '')) return true;
    }
    return false;
  }
  function countRows(dbName, stores) {
    return new Promise(function (resolve, reject) {
      // No version, so this never makes or changes a database.
      var request = window.indexedDB.open(dbName);
      request.onupgradeneeded = function () { request.transaction.abort(); };
      request.onerror = function () { reject(request.error); };
      request.onblocked = function () { reject(new Error('blocked')); };
      request.onsuccess = function () {
        var db = request.result;
        var present = stores.filter(function (store) { return db.objectStoreNames.contains(store); });
        if (!present.length) { db.close(); resolve(0); return; }
        var total = 0;
        var tx = db.transaction(present, 'readonly');
        present.forEach(function (store) {
          var count = tx.objectStore(store).count();
          count.onsuccess = function () { total += count.result; };
        });
        tx.oncomplete = function () { db.close(); resolve(total); };
        tx.onabort = tx.onerror = function () { db.close(); reject(tx.error); };
      };
    });
  }
  // True too when the browser won't say: a person must never lose work here.
  function hasSavedWork() {
    var slow = new Promise(function (resolve) { setTimeout(function () { resolve(true); }, 3000); });
    var look = Promise.resolve().then(function () {
      if (hasSavedKeys(WORK.keys)) return true;
      if (!Object.keys(WORK.stores).length) return false;
      return window.indexedDB.databases().then(function (listed) {
        var mine = listed.map(function (entry) { return entry.name; }).filter(function (dbName) { return WORK.stores[dbName]; });
        return Promise.all(mine.map(function (dbName) { return countRows(dbName, WORK.stores[dbName]); }));
      }).then(function (counts) { return counts.some(function (count) { return count > 0; }); });
    }).catch(function () { return true; });
    return Promise.race([look, slow]);
  }

  function byId(id) { return document.getElementById(id); }
  function show(id, words) {
    var el = byId(id);
    if (words) el.textContent = words;
    el.hidden = false;
    return el;
  }

  function openHere() {
    try { window.sessionStorage.setItem(gate.KEEP, '1'); } catch (e) { /* storage is blocked */ }
    window.location.href = target;
  }

  // On Android the same link opens the app if it is there and Google Play if
  // it isn't (developer.chrome.com/docs/android/intents). A page inside
  // another app (wv) can't use it. iPhones have no such link: a person who has
  // the app gets the store's own Open button.
  function storeLink(store) {
    var id = /[?&]id=([\w.]+)/.exec(store.page);
    var agent = window.navigator.userAgent;
    if (store.name !== 'Google Play' || !id || /; wv\)/.test(agent)) return store.page;
    return 'intent://' + target.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=' + id[1] +
      ';S.browser_fallback_url=' + encodeURIComponent(store.page) + ';end';
  }

  function showPage() { byId('page').hidden = false; }

  function computerPage() {
    var send = byId('send');
    var copy = byId('copy');
    show('title', 'Open ' + name + ' on a computer');
    show('text', name + ' needs a bigger screen than a phone. Send yourself this link and open it on a computer.');
    if (window.navigator.share) send.hidden = false;
    else copy.className = 'button main';
    copy.hidden = false;
    send.addEventListener('click', function () {
      window.navigator.share({ title: name, url: target }).catch(function () { /* closed without sending */ });
    });
    copy.addEventListener('click', function () {
      Promise.resolve().then(function () { return window.navigator.clipboard.writeText(target); }).then(function () {
        byId('said').textContent = 'Link copied';
      }, function () {
        byId('said').textContent = 'Press and hold the link to copy it';
        show('link', target);
      });
    });
    showPage();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var store = gate && app !== 'plot' ? gate.storeFor(app) : null;
    byId('openSaved').addEventListener('click', openHere);
    var saved = hasSavedWork().then(function (found) {
      if (!found) return false;
      show('savedText', 'This phone may hold ' + name + ' work that isn\u2019t saved online yet.');
      show('saved');
      return true;
    });

    if (app === 'plot') { computerPage(); return; }

    show('title', 'Get the ' + name + ' app');
    if (!store || !store.page) {
      // Only ?phoneGate=1 gets here: the gate leaves a phone alone until its
      // store has the app.
      show('text', 'The ' + name + ' app isn\u2019t in ' + (store && store.name === 'Google Play' ? 'Google Play' : 'the App Store') +
        ' yet. Until it is, ' + name + ' opens in this browser.');
      show('store', 'Open ' + name).addEventListener('click', function (event) { event.preventDefault(); openHere(); });
      showPage();
      return;
    }
    var link = storeLink(store);
    var front = /^https?:\/\/[^/]+\/(?:\?sign(?:in|up)=1)?$/.test(target);
    show('text', 'On a phone, ' + name + ' runs in its own app.' + (front ? '' : ' Once you have it, tap your link again.'));
    show('store', 'Open ' + (store.name === 'App Store' ? 'the App Store' : store.name)).href = link;
    show('note', 'On a computer or tablet, ' + name + ' opens in the browser.');
    saved.then(function (found) {
      if (found) { showPage(); return; }
      // replace, so Back goes to the page before, not round again.
      window.location.replace(link);
      setTimeout(showPage, 1500);
    });
    window.addEventListener('pageshow', function (event) { if (event.persisted) showPage(); });
  });
})();
