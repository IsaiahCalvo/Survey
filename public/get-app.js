// What get-app.html says and does (KAL-991). The same file in Survey,
// Walkthru and Plot; Survey holds the source. The page's <html> tag names the
// app and, once they exist, its store pages.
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
        'survey-device-files-v1': ['meta'],
        'survey-agent': ['waiting']
      },
      keys: /^survey\.templatesDraft\./
    },
    walkthru: {
      stores: {
        'walkthru-pending-media': ['media'],
        'walkthru-pending-recordings': ['recordings'],
        'walkthru-recording-chunks': ['takes'],
        'walkthru-device-files': ['files']
      },
      keys: /^walkthru:(?:pending-|comment-outbox:)|^walkthrough:[^:]+:(?:node:[^:]+:(?:title|notes)|notes)$/
    },
    plot: { stores: {}, keys: /^plot\.site\.revisions\.v1$/ }
  }[app];

  function hasSavedKeys(pattern) {
    if (!pattern) return false;
    for (var i = 0; i < window.localStorage.length; i += 1) {
      var key = window.localStorage.key(i) || '';
      if (pattern.test(key) && !/^(?:|\[\]|\{\}|null)$/.test(window.localStorage.getItem(key) || '')) return true;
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

  document.addEventListener('DOMContentLoaded', function () {
    var agent = window.navigator.userAgent;
    var apple = /iPhone|iPod/.test(agent);
    var android = /Android/.test(agent);
    var appStore = android ? '' : root.getAttribute('data-app-store');
    var googlePlay = apple ? '' : root.getAttribute('data-google-play');
    var send = byId('send');
    var copy = byId('copy');

    if (appStore || googlePlay) {
      show('title', 'Get the ' + name + ' app');
      show('text', 'On a phone, ' + name + ' runs in its own app. Install it, then open your link again.');
      if (appStore) show('appStore').href = appStore;
      if (googlePlay) show('googlePlay').href = googlePlay;
      show('note', 'On a computer or tablet, ' + name + ' opens in the browser.');
    } else {
      show('title', 'Open ' + name + ' on a computer');
      show('text', app === 'plot'
        ? 'Plot needs a bigger screen than a phone. Send yourself this link and open it on a computer.'
        : name + ' no longer runs in a phone\u2019s browser, and the phone app isn\u2019t out yet. Send yourself this link and open it on a computer or tablet.');
      if (window.navigator.share) send.hidden = false;
      else copy.className = 'button main';
    }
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

    hasSavedWork().then(function (saved) {
      if (!saved) return;
      show('savedText', 'This phone may hold ' + name + ' work that isn\u2019t saved online yet.');
      show('saved');
    });
    byId('openSaved').addEventListener('click', function () {
      try { window.sessionStorage.setItem(gate.KEEP, '1'); } catch (e) { /* storage is blocked */ }
      window.location.href = target;
    });
  });
})();
