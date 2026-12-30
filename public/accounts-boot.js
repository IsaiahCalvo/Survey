// The Kal Voe sign-in page (accounts/index.html), before its first paint:
// light or dark as the app that sent the person here (?theme=), else the
// choice kept on this address, else dark (docs/suite/SUITE-RULES.md, "Light
// and dark"). A browser that blocks storage still gets the page.
//
// It also looks after a dropped file. This page is the only way in to all
// three apps, and one script lost on a weak connection leaves it blank. So it
// loads again by itself, twice at most, then says so with a Try again button.
(function () {
  var KEY = 'kalvoe.appearance';
  var root = document.documentElement;
  var store = null;
  try { store = window.localStorage; } catch (e) {}
  var mode = null;
  try {
    var asked = new URLSearchParams(location.search).get('theme');
    if (asked === 'light' || asked === 'dark') {
      mode = asked;
      if (store) store.setItem(KEY, asked);
    }
  } catch (e) {}
  if (!mode) {
    var kept = null;
    try { kept = store && store.getItem(KEY); } catch (e) {}
    if (kept === 'system' && window.matchMedia) {
      kept = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    mode = kept === 'light' ? 'light' : 'dark';
  }
  root.setAttribute('data-look', 'suite');
  root.setAttribute('data-accounts', '');
  root.setAttribute('data-theme', mode);
  root.style.colorScheme = mode;
  root.style.background = mode === 'light' ? '#f4f4f6' : '#131315';

  var TRIES = 'kalvoe.accounts.reloads';
  var failed = false;
  // A script tag's error covers every file it imports.
  window.addEventListener('error', function (event) {
    var lost = event.target;
    if (failed || !lost || lost.tagName !== 'SCRIPT' || lost.type !== 'module') return;
    failed = true;
    var recent = null;
    try {
      recent = (JSON.parse(sessionStorage.getItem(TRIES)) || []).filter(function (at) {
        return Date.now() - at < 60000;
      });
      if (recent.length < 2) sessionStorage.setItem(TRIES, JSON.stringify(recent.concat(Date.now())));
    } catch (e) { recent = null; }
    if (recent && recent.length < 2) {
      setTimeout(function () { location.reload(); }, recent.length ? 1500 : 300);
    } else {
      sayItFailed();
    }
  }, true);

  function sayItFailed() {
    var dark = mode !== 'light';
    var box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;'
      + 'justify-content:center;gap:16px;padding:24px;text-align:center;font:15px/1.5 Geist,system-ui,sans-serif;'
      + 'color:' + (dark ? '#e8e7e2' : '#131313');
    var words = document.createElement('p');
    words.style.margin = '0';
    words.textContent = 'The sign-in page didn\u2019t load. Check your connection and try again.';
    var again = document.createElement('button');
    again.type = 'button';
    again.textContent = 'Try again';
    again.style.cssText = 'height:36px;padding:0 16px;border:0;border-radius:6px;cursor:pointer;font:inherit;font-weight:600;'
      + (dark ? 'background:#e8e7e2;color:#131315' : 'background:#131313;color:#ffffff');
    again.addEventListener('click', function () { location.reload(); });
    box.appendChild(words);
    box.appendChild(again);
    document.body.appendChild(box);
  }
})();
