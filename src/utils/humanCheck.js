// The "are you a person?" check at sign-in (Cloudflare Turnstile), for every
// place a person signs in from (KAL-1086).
//
// Cloudflare draws its check only on addresses it has on file, and a desktop
// app, a phone app or a Nightly has none it could keep there. So one small page
// on accounts.kalvoe.com runs it, inside a frame, and hands the pass to the
// app. It is asked for only when the sign-in server asks, so the server decides
// when the check is on and no app shows a box that does nothing. Most people
// never see it: the frame shows only if Cloudflare wants a press.
//
// One copy for the suite: Walkthru and Plot carry this file byte for byte. It
// must import nothing.

export const HUMAN_CHECK_PAGE = 'https://accounts.kalvoe.com/check';
const QUIET_MS = 25_000; // no press asked for, and no answer
const PRESS_MS = 3 * 60_000;

export const wantsHuman = (error) => error?.code === 'captcha_failed' || /captcha/i.test(String(error?.message || ''));

/** Runs the check. Resolves with its pass, or '' when there was none. */
export function askHuman({ action = 'sign-in', page = HUMAN_CHECK_PAGE, win = window } = {}) {
  const { document } = win;
  const origin = new URL(page).origin;
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const box = document.createElement('dialog');
  box.setAttribute('aria-label', 'Quick check that you are a person');
  box.dataset.humanCheck = '';
  // On the page but out of sight until it is needed: a frame that moves or has
  // no room stops working.
  const hidden = 'display:block;position:fixed;inset:auto 0 0 auto;margin:0;opacity:0;pointer-events:none;';
  const look = 'box-sizing:border-box;width:332px;max-width:calc(100vw - 16px);padding:16px;border-radius:10px;'
    + 'border:1px solid var(--border,#3f3f43);background:var(--surface-2,#1c1c1e);color:var(--text-1,#e8e7e2);'
    + 'font:400 13px/20px var(--font-ui,Geist,system-ui,sans-serif);';
  box.style.cssText = hidden + look;
  const words = document.createElement('p');
  words.textContent = 'One quick check that you are a person.';
  words.style.cssText = 'margin:0 0 12px;';
  const frame = document.createElement('iframe');
  frame.title = 'Check that you are a person';
  frame.style.cssText = 'display:block;width:300px;max-width:100%;height:65px;border:0;';
  frame.src = `${page}?${new URLSearchParams({ action, theme })}`;
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Cancel';
  stop.style.cssText = 'margin-top:12px;min-height:32px;padding:0 14px;border:1px solid var(--border-strong,#737378);'
    + 'border-radius:6px;background:transparent;color:inherit;font:600 13px/1 inherit;cursor:pointer;';
  box.append(words, frame, stop);

  return new Promise((resolve) => {
    let timer;
    const end = (pass) => {
      win.clearTimeout(timer);
      win.removeEventListener('message', hear);
      if (box.open) box.close();
      box.remove();
      resolve(pass);
    };
    const hear = (event) => {
      if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.kalvoe !== 'human-check') return;
      if (event.data.pass) end(String(event.data.pass));
      else if (event.data.failed) end('');
      else if (event.data.show && !box.open) {
        win.clearTimeout(timer);
        timer = win.setTimeout(() => end(''), PRESS_MS);
        box.style.cssText = look;
        box.showModal();
      }
    };
    win.addEventListener('message', hear);
    stop.addEventListener('click', () => end(''));
    box.addEventListener('cancel', (event) => { event.preventDefault(); end(''); });
    timer = win.setTimeout(() => end(''), QUIET_MS);
    document.body.append(box);
  });
}

let asks = false;
let asking = 0;
/** The check is on screen or on its way: a wait for the server's answer waits for the person too. */
export const isAskingHuman = () => asking > 0;

/**
 * A call to the sign-in server that may want the check: `call(pass)` answers
 * { data, error }. Without a pass it goes first as it is; once the server has
 * asked, every later call here brings one along.
 */
export async function withHumanCheck(call, { action, pass = '', ask = askHuman } = {}) {
  if (pass || !asks) {
    const answer = await call(pass);
    if (!wantsHuman(answer?.error)) return answer;
    asks = true;
  }
  asking += 1;
  const fresh = await ask({ action }).finally(() => { asking -= 1; });
  return fresh ? call(fresh) : { data: { user: null, session: null }, error: Object.assign(new Error('The check that you are a person did not finish. Try again.'), { code: 'human_check_failed' }) };
}
