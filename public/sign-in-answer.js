// Microsoft's answer to a sign-in that Survey or Plot opened in a tab of its own
// (KAL-1076). The answer is left for the window that waits for it (src/home/signInTab.js),
// which holds the other half of the key, and this tab says how it ended.
// Second in the page's head, so nothing of the app draws or runs first.
// Survey holds the source; Plot carries it byte for byte.
(function () {
  var params = new URLSearchParams(location.search);
  var state = params.get('state') || '';
  var code = params.get('code');
  var error = params.get('error');
  if (!/^kv-tab-[a-f0-9-]{36}$/.test(state) || (!code && !error)) return;
  var result = code ? 'connected' : error === 'access_denied' ? 'cancelled' : 'failed';
  try {
    // The window that asked was closed, or asked again in a newer tab.
    if (localStorage.getItem('kalvoe.sign-in-wait') !== state) result = 'expired';
    else localStorage.setItem('kalvoe.sign-in-tab', JSON.stringify({ state: state, code: code, error: error }));
  } catch (e) { result = 'failed'; }
  location.replace('/google-connected.html?provider=msgraph&result=' + result);
})();
