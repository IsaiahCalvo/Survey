// The apps don't run in a phone's browser any more (owner 2026-12-23, KAL-991):
// a phone uses the installed app, a computer or tablet uses the web.
//
// A tapped link opens the installed app by itself, before any browser: the
// phone reads .well-known/apple-app-site-association and assetlinks.json.
// So a phone's browser only gets here without the app (or by a typed address).
// This hands it to get-app.html, which goes straight on to the App Store or
// Google Play and shows nothing unless the store doesn't open.
//
// Survey, Walkthru and Plot carry this file byte for byte; Survey holds the
// source (docs/suite/SUITE-RULES.md, "No phone browser version"). It is a
// plain script in the head, before the app's own, so the app never starts and
// never uses up a one-time link. The switch is on the tag that loads it:
//   <script src="/phone-gate.js" data-app="survey" data-on="no"></script>
// Even switched on, a phone keeps the web until its store link below is filled
// in: an app that isn't in that phone's store yet must never be shut.
// To see it while it is off, open any page with ?phoneGate=1 on a phone.
//
// Shutting someone out of the phone app or a computer would be far worse than
// letting one phone browser in, so anything unsure lets the page open.
(function () {
  // A small screen with a finger as its main pointer. By size alone a laptop at
  // 150% or 200%, or zoomed in Firefox, was taken for a phone (KAL-1056). A phone with a pen
  // names only that, but has nothing that hovers; one with a mouse is a touch
  // screen longer than a laptop's. Both count too.
  var PHONE = 'screen and (max-device-width: 599px) and (pointer: coarse), screen and (max-device-height: 599px) and (pointer: coarse), screen and (max-device-width: 599px) and (hover: none), screen and (max-device-height: 599px) and (hover: none), screen and (max-device-width: 599px) and (any-pointer: coarse) and (max-device-aspect-ratio: 5/9), screen and (max-device-height: 599px) and (any-pointer: coarse) and (min-device-aspect-ratio: 9/5)';
  var KEEP = 'kalvoe.phoneGate.open';
  var PREVIEW = 'kalvoe.phoneGate.preview';
  // appStore, googlePlay: the app's store pages, empty until it is there, e.g.
  // https://apps.apple.com/app/id123 and
  // https://play.google.com/store/apps/details?id=com.kalvoe.survey.
  // computerOnly: there is no phone app, so the page says to use a computer.
  // open: pages a phone's browser may still show. signIn: where an address
  // that brings a sign-in back (or a mail link) may land.
  var APPS = {
    survey: {
      appStore: '',
      googlePlay: '',
      open: /^\/(?:reset-password|sign|agent-link|oauth|agentid|auth|teams|flags|kits|privacy|terms|delete-account)(?:\/|$)/,
      signIn: /^\//
    },
    walkthru: {
      appStore: '',
      googlePlay: '',
      open: /^\/(?:auth\/(?:callback|confirm|update-password)|teams|privacy|terms|delete-account)(?:\/|$)/,
      signIn: /^\/auth(?:\/|$)/
    },
    plot: {
      computerOnly: true,
      open: /^\/(?:teams|privacy|terms)(?:\/|$)/,
      signIn: /^\//
    }
  };
  var QUERY = /[?&](?:code|error|error_code|error_description|token_hash|access_token)=/;
  // Not `token`: Walkthru's guest links are /guest#token=...
  var HASH = /[#&](?:access_token|refresh_token|provider_token|error|error_code|error_description)=/;

  function read(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key) {
    try { window.sessionStorage.setItem(key, '1'); } catch (e) { /* storage is blocked */ }
  }
  function isPhone() {
    return Boolean(window.matchMedia && window.matchMedia(PHONE).matches);
  }
  // The phone apps show these same pages, so they must always open there.
  function isInstalledApp() {
    var root = document.documentElement;
    var cap = window.Capacitor;
    return Boolean(
      window.ReactNativeWebView || window.__surveyNativeShell || window.__walkthruNativeShell || window.electronAPI ||
      (cap && (!cap.isNativePlatform || cap.isNativePlatform())) ||
      root.getAttribute('data-native-shell') ||
      /[?&]nativeShell=(?:expo|capacitor)(?:&|$)/.test(window.location.search) ||
      /\bElectron\//.test(window.navigator.userAgent)
    );
  }
  // Which store this phone uses: { name, page }, page '' when the app isn't
  // there yet. Null on a phone with neither store.
  function storeFor(appName) {
    var app = APPS[appName];
    var nav = window.navigator;
    if (/Android/.test(nav.userAgent)) return { name: 'Google Play', page: app.googlePlay || '' };
    // "Request desktop website" makes an iPhone say it is a Mac.
    if (/iPhone|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)) {
      return { name: 'App Store', page: app.appStore || '' };
    }
    return null;
  }
  window.kalvoePhoneGate = { isPhone: isPhone, isInstalledApp: isInstalledApp, storeFor: storeFor, KEEP: KEEP };

  try {
    var tag = document.currentScript;
    var appName = tag && tag.getAttribute('data-app');
    var app = appName && APPS[appName];
    var here = window.location;
    if (!app || !/^https?:$/.test(here.protocol) || window.top !== window) return;
    if (/[?&]phoneGate=1(?:&|$)/.test(here.search)) write(PREVIEW);
    if (read(PREVIEW) !== '1') {
      if (tag.getAttribute('data-on') !== 'yes') return;
      // Local builds, their tests, and the Capacitor app's own address.
      if (/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(here.hostname)) return;
      if (!app.computerOnly && !(storeFor(appName) || {}).page) return;
    }
    if (!isPhone() || read(KEEP) === '1') return;
    // Microsoft Teams on a phone opens /teams and goes on from there.
    if (isInstalledApp() || /^\/teams(?:\/|$)/.test(here.pathname)) { write(KEEP); return; }

    var mayOpen = function () {
      return app.open.test(here.pathname) ||
        (app.signIn.test(here.pathname) && (QUERY.test(here.search) || HASH.test(here.hash)));
    };
    // The address goes after the #, so a secret in a guest or share link
    // never reaches a server or its logs.
    var leave = function () {
      here.replace('/get-app.html#' + encodeURIComponent(here.pathname + here.search + here.hash));
    };
    if (!mayOpen()) {
      leave();
      // Turns the rest of the page into hidden text, so the app's own scripts
      // don't run while the browser is on its way.
      document.write('<plaintext style="display:none">');
      return;
    }
    // A reset or a confirm link ends by moving on into the app, with no new
    // page load. Two looks in a row, so a step in between isn't cut off.
    var outside = 0;
    var timer = window.setInterval(function () {
      if (read(KEEP) === '1' || isInstalledApp()) { window.clearInterval(timer); return; }
      outside = mayOpen() ? 0 : outside + 1;
      if (outside === 2) { window.clearInterval(timer); leave(); }
    }, 1000);
  } catch (e) { /* the app opens */ }
})();
