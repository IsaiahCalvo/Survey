// accounts.kalvoe.com/check (KAL-1086): runs Cloudflare's check for the app
// that holds this page in a frame, and hands it the pass. The other half is
// src/utils/humanCheck.js. Walkthru's phone app holds it in a web view of its
// own instead (HumanCheck.tsx). The page knows nothing about the person.
(function () {
  // The same public key as src/components/turnstileConfig.js.
  var KEY = '0x4AAAAAADvT0lMMs6ifYoKO';
  // Cloudflare's own test keys, on a developer's machine only.
  var TEST_KEYS = { pass: '1x00000000000000000000BB', press: '3x00000000000000000000FF', fail: '2x00000000000000000000BB' };
  var asked = new URLSearchParams(location.search);
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var key = (local && TEST_KEYS[asked.get('test')]) || KEY;

  // A phone app's web view has no frame: the page is its own top, and the app
  // listens at ReactNativeWebView. In a frame that name is never used.
  var phone = window.parent === window && window.ReactNativeWebView;

  // Who holds the frame. The desktop apps show pages from a file.
  var ours = /^(https:\/\/([a-z0-9-]+\.)*kalvoe\.com|https:\/\/([a-z0-9-]+\.)*surveytool\.app|file:\/\/|null|capacitor:\/\/localhost|https:\/\/localhost)$/;
  var holder = '';
  try { holder = (location.ancestorOrigins && location.ancestorOrigins[0]) || new URL(document.referrer).origin; } catch (e) {}
  if (!phone && (window.parent === window || !(ours.test(holder) || (local && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(holder))))) return;
  // A page from a file has no address of its own to name.
  var to = /^http/.test(holder) ? holder : '*';
  function tell(what) {
    what.kalvoe = 'human-check';
    if (phone) phone.postMessage(JSON.stringify(what));
    else window.parent.postMessage(what, to);
  }

  var script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onerror = function () { tell({ failed: true }); };
  script.onload = function () {
    window.turnstile.render('#check', {
      sitekey: key,
      action: (asked.get('action') || 'sign-in').replace(/[^\w-]/g, '').slice(0, 32),
      theme: asked.get('theme') === 'light' ? 'light' : 'dark',
      appearance: 'interaction-only',
      callback: function (pass) { tell({ pass: pass }); },
      'before-interactive-callback': function () { tell({ show: true }); },
      'error-callback': function () { tell({ failed: true }); return true; },
      'unsupported-callback': function () { tell({ failed: true }); },
    });
  };
  document.head.appendChild(script);
})();
