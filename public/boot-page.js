/* Which screen this start leads to, for the rails on the first frame
   (rail-paint.js): Home when index.html's boot script found nothing to reopen,
   a document when the address names one or this browser had one open. Unsure
   means none, so a wrong screen is never drawn. */
(function () {
  try {
    var root = document.documentElement;
    if (root.hasAttribute('data-boot-rail')) { root.setAttribute('data-boot-page', 'home'); return; }
    var loc = window.location;
    var app = loc.pathname === '/' || loc.pathname === '/index.html'
      || (loc.protocol === 'file:' && /\/index\.html$/.test(loc.pathname));
    if (app) root.setAttribute('data-boot-page', 'doc');
  } catch (e) { /* the app draws its own */ }
})();
