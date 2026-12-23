/* The page a computer downloads the app from (KAL-993). The same file in
   Survey, Walkthru and Plot; Survey holds the source. The page names its app
   on <html data-app>; the installers are files of that repo's newest release. */
(function () {
  var root = document.documentElement;
  var app = { survey: ['Survey', 'Survey'], walkthru: ['Walkthru', 'Walkthu'], plot: ['Plot', 'Plot'] }[root.getAttribute('data-app')];
  if (!app) return;
  try {
    var look = window.localStorage.getItem('kalvoe.appearance');
    var light = look === 'light' || (look === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
    if (light) root.setAttribute('data-theme', 'light');
  } catch (e) { /* no storage: dark */ }

  function start() {
    var files = 'https://github.com/IsaiahCalvo/' + app[1] + '/releases/latest/download/' + app[0];
    document.getElementById('macApple').href = files + '-mac-arm64.dmg';
    document.getElementById('macIntel').href = files + '-mac-x64.dmg';
    document.getElementById('windows').href = files + '-windows.exe';
    // This computer's own system comes first. An iPad says it is a Mac, and has no installer.
    if (/Windows/.test(navigator.userAgent)) {
      var windows = document.getElementById('forWindows');
      windows.parentNode.insertBefore(windows, windows.parentNode.firstChild);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
