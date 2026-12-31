// src/electron/browserSignIn.cjs
//
// KAL-1078: signing in from the desktop app, in the person's own browser.
//
// Google refuses to sign anyone in inside an app's own window ("This browser or
// app may not be secure"). So the desktop app opens the page in the browser and
// waits for the answer at an address on this computer, as Google's and
// Microsoft's rules for desktop apps say (RFC 8252, loopback redirect).
//
//   start()          opens the listener: { returnTo, back }
//                      returnTo  http://127.0.0.1:<port>/<key>, for a sign-in
//                      back      "<port>-<key>", for the OneDrive and Google
//                                Drive page on the app's site, which makes the
//                                same address from it (google-connected.html)
//   open(url)        opens the page and waits: { url } with the answer in it,
//                    or { cancelled: true }
//   openConsent(url) opens a OneDrive or Google Drive page and comes back at
//                    once; each answer goes to onConsent({ provider, result, code })
//   cancel()         ends the wait
//
// The answer is a one-time code, never a token, and is no use without the
// secret the app kept (PKCE) or the account that asked. The key keeps
// other pages in the browser from answering in the person's place.
//
// Survey holds the source. Walkthru and Plot carry it byte for byte in desktop/.

const http = require('http');
const crypto = require('crypto');

const HOST = '127.0.0.1';
const WAIT_MS = 10 * 60 * 1000; // long enough to set up two-step sign-in
const CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const RESULT = /^[a-z_]{1,24}$/;

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title, text, script = '') {
  const nonce = crypto.randomBytes(16).toString('base64');
  return {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      Connection: 'close',
    },
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style nonce="${nonce}">:root{color-scheme:light dark;--ground:#f4f4f6;--panel:#fff;--line:#ececec;--text:#131313;--text-2:#4b4b4b}
@media (prefers-color-scheme:dark){:root{--ground:#131315;--panel:#1c1c1e;--line:#2c2c2f;--text:#e8e7e2;--text-2:#d2d1cc}}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:var(--ground);color:var(--text-2);font:400 14px/1.5 Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{width:100%;max-width:400px;padding:28px 24px;border:1px solid var(--line);border-radius:10px;background:var(--panel);text-align:center}
h1{margin:0 0 6px;font-size:18px;font-weight:600;color:var(--text)}p{margin:0}</style></head>
<body><main><h1 id="title">${escapeHtml(title)}</h1><p id="text">${escapeHtml(text)}</p></main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`,
  };
}

// The code leaves the address bar and the browser's history once it is used.
const TIDY = "try{history.replaceState(null,'','/')}catch(e){}";
// Some refusals come after a #, which a browser never sends: hand it over.
const READ_HASH = "if(location.hash.length>1){location.replace(location.pathname+'?'+location.hash.slice(1))}";

/** What a sign-in or a drive page left in the address. */
function readAnswer(params, isFinishPage = () => false) {
  if (params.has('result')) {
    const result = params.get('result');
    const code = params.get('code') || '';
    if (!RESULT.test(result) || (result === 'finish' && !CODE.test(code))) return null;
    return {
      consent: { provider: params.get('provider') === 'msgraph' ? 'msgraph' : 'google', result, code: result === 'finish' ? code : null },
      // A refusal is explained on the app's own page, so the browser goes back there.
      next: isFinishPage(params.get('next') || '') ? params.get('next') : '',
    };
  }
  return params.get('code') || params.get('error') || params.get('error_description') ? {} : null;
}

function createBrowserSignIn({ appName, isFinishPage, openExternal, onConsent = () => {}, onAnswer = () => {}, waitMs = WAIT_MS } = {}) {
  let current = null;

  function end(wait, answer) {
    if (!wait || wait.ended) return;
    wait.ended = true;
    clearTimeout(wait.timer);
    if (current === wait) current = null;
    wait.server.close();
    wait.settle(answer);
  }

  function reply(wait, request, response) {
    const send = (status, { headers, body }) => { response.writeHead(status, headers); response.end(body); };
    const url = new URL(request.url, wait.returnTo);
    // The Host check keeps a site that points its own name at this computer out.
    if (request.method !== 'GET' || request.headers.host !== `${HOST}:${wait.port}` || url.pathname !== `/${wait.key}`) {
      send(404, page('Nothing here', `Go back to ${appName}.`));
      return;
    }
    const answer = readAnswer(url.searchParams, isFinishPage);
    if (!answer) {
      send(200, page(`Go back to ${appName}`, `If ${appName} is still waiting, press Cancel there and try again.`, READ_HASH));
      return;
    }
    if (answer.consent) {
      const { consent, next } = answer;
      if (next && consent.result !== 'finish') {
        response.writeHead(302, { Location: next, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
        response.end();
      } else {
        send(200, page(`Go back to ${appName}`, `${appName} is finishing the connection. You can close this tab.`, TIDY));
      }
      onConsent(consent);
      // A home account can pick another one on that page, so that wait goes on.
      if (consent.result === 'personal') return;
      if (consent.result === 'finish' || consent.result === 'connected') onAnswer();
      end(wait, { url: url.href });
      return;
    }
    const refused = !url.searchParams.get('code');
    send(200, refused
      ? page('You are not signed in', `Go back to ${appName} to try again. You can close this tab.`, TIDY)
      : page(`Go back to ${appName}`, `${appName} is finishing your sign-in. You can close this tab.`, TIDY));
    onAnswer();
    end(wait, { url: url.href });
  }

  async function start() {
    end(current, { cancelled: true });
    const wait = { key: crypto.randomBytes(12).toString('hex'), ended: false };
    wait.done = new Promise((resolve) => { wait.settle = resolve; });
    wait.server = http.createServer((request, response) => {
      try { reply(wait, request, response); } catch { response.destroy(); }
    });
    await new Promise((resolve, reject) => {
      wait.server.once('error', reject);
      wait.server.listen(0, HOST, resolve);
    });
    wait.port = wait.server.address().port;
    wait.returnTo = `http://${HOST}:${wait.port}/${wait.key}`;
    wait.timer = setTimeout(() => end(wait, { timedOut: true }), waitMs);
    // Two starts at once: the later one wins.
    end(current, { cancelled: true });
    current = wait;
    return { returnTo: wait.returnTo, back: `${wait.port}-${wait.key}` };
  }

  async function show(url) {
    const wait = current;
    if (!wait) return null;
    try {
      await openExternal(url);
    } catch (error) {
      end(wait, { cancelled: true });
      throw error;
    }
    return wait;
  }

  return {
    start,
    async open(url) {
      const wait = await show(url);
      return wait ? wait.done : { cancelled: true };
    },
    async openConsent(url) {
      return Boolean(await show(url));
    },
    cancel() { end(current, { cancelled: true }); },
  };
}

module.exports = { createBrowserSignIn, readAnswer };
