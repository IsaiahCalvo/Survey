// The Kal Voe sign-in page (accounts/index.html), before its first paint:
// light or dark as the app that sent the person here (?theme=), else the
// choice kept on this address, else dark (docs/suite/SUITE-RULES.md, "Light
// and dark"). A browser that blocks storage still gets the page.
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
})();
