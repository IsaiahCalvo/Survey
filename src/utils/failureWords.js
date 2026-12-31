// The words for something that failed (KAL-1003, suite rule "Five versions of
// every screen"): what failed, why, and whose fault it is, never the server's
// own words. "Couldn’t rename the project. We can’t reach the server. Check
// your connection and try again."
//
// Imports nothing: Walkthru and Plot carry this file byte for byte.

const NETWORK = /failed to fetch|load failed|dynamically imported module|importing a module script|networkerror|network request failed|network error|err_(internet|network|connection|name)|econn|etimedout|enotfound|failed to send a request to the edge function|fetch failed|connection (closed|lost|refused|reset)/i;
const OURS = /statement timeout|too many connections|internal server error|bad gateway|service (temporarily )?unavailable|gateway time-?out|remaining connection slots|deadlock detected/i;
const SIGN_IN = /\bjwt\b|token (is|has) expired|invalid (refresh )?token|refresh token|auth session missing|not authenticated|session (has )?expired/i;
const REFUSED = /permission denied|row-level security|insufficient privilege|not authorized|access denied/i;
const BUSY = /rate limit|too many requests/i;
// A company's web filter answers with a page of its own, or with only the
// status's name. Our server always says why (KAL-1053).
const FILTERED = /^HTTP 4(?!29)\d\d( error)?$|^(Forbidden|Bad Request|Proxy Authentication Required|Unavailable For Legal Reasons)$|unexpected token '?<|web page answered in the server|^\s*<(!doctype|html|head|body)/i;

// Words only a server, a parser or a program writes. Our own sentences pass.
const RAW = [
  /^\s*(?:[{[<]|"[^"]*"\s*$)/, // a raw body
  /\bJSON\b|unexpected (token|end)|unterminated/i,
  /violates|duplicate key|constraint|syntax error|does not exist|schema cache|invalid input|PGRST/i,
  /permission denied for|row-level security/i,
  /non-2xx|status code|\bHTTP \d{3}\b|\b(undefined|null|NaN)\b|is not a function|is not iterable|cannot read propert/i,
  /^(Type|Reference|Range|Syntax|Abort|Not[A-Z]\w+)Error\b|dynamically imported module|\[object /i,
  /did not match the expected pattern|\b(operation|request|signal|user)\b.* abort/i, // a browser's own
  /^unknown error\.?$|^failed to [^:]+: /i,
  /https?:\/\//i,
  /(?:^|[^\w./"“‘-])[a-z]+(?:_[a-z]+)+\b(?![.\w"”’-])/, // a code name (edge_invoke_failed), never a file's (site_plan.pdf)
];

const textOf = (err) => {
  if (typeof err === 'string') return err.trim();
  const message = err?.message ?? err?.error?.message ?? err?.error ?? '';
  return typeof message === 'string' ? message.trim() : '';
};
const statusOf = (err) => Number(err?.status ?? err?.statusCode ?? err?.context?.status ?? err?.cause?.status) || 0;

const KNOWN = [NETWORK, FILTERED, OURS, SIGN_IN, REFUSED, BUSY];

/** True for words a server, a parser or the browser wrote, never fit for a person. */
export function isRawWords(message) {
  const text = String(message ?? '').trim();
  return [...RAW, ...KNOWN].some((re) => re.test(text));
}

/** True for a sentence we wrote ourselves, fit for a person to read. */
export function isOwnSentence(message) {
  const text = String(message ?? '').trim();
  if (isRawWords(text)) return false;
  if (/^[\p{Lu}\d“"'‘]/u.test(text)) return /\s/.test(text);
  // One that opens with a name ("gmail.com is a public mail service, …") starts
  // small. A server's small-letter words are a fragment with no full stop.
  return /^\S+(\s+\S+){3,}[.!?]$/u.test(text);
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Why it failed and what to do, in one or two short sentences. */
export function failureReason(err, { isOnline = online() } = {}) {
  const text = textOf(err);
  const status = statusOf(err);
  const code = String(err?.code ?? '');
  if (FILTERED.test(text) && status < 500 && !OURS.test(text)) return 'Your network may be blocking this. Try again, or use another connection.';
  if (NETWORK.test(text)) {
    return isOnline
      ? 'We can’t reach the server. Check your connection and try again.'
      : 'You’re offline. Connect and try again.';
  }
  // A sentence of ours knows more than a status number does.
  if (isOwnSentence(text)) return /[.!?]$/.test(text) ? text : `${text}.`;
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303' || SIGN_IN.test(text)) {
    return 'Your sign-in has ended. Sign in again, then try once more.';
  }
  if (status === 403 || code === '42501' || REFUSED.test(text)) return 'You don’t have permission to do this.';
  if (status === 429 || BUSY.test(text)) return 'That was too many tries. Wait a minute, then try again.';
  if (status >= 500 || code === '57014' || OURS.test(text) || /timed? ?out/i.test(text)) {
    return 'The problem is on our side, not yours. Try again in a minute.';
  }
  const shown = /^[A-Za-z0-9]{3,10}$/.test(code) ? code : status || '';
  return shown ? `Try again. If it keeps failing, tell us code ${shown}.` : 'Try again.';
}

const ENDS_WITH_RETRY = /[\s.,]*(please )?try again\.?$/i;

/**
 * The whole message. `what` says what failed ("Couldn’t save the pin"). A
 * sentence of our own already says that, so it stands alone unless
 * `alwaysSay` is set.
 */
export function failureWords(what, err, { alwaysSay = false, isOnline } = {}) {
  const text = textOf(err);
  const lead = String(what).trim().replace(ENDS_WITH_RETRY, '').replace(/[.:]$/, '');
  if (!alwaysSay && isOwnSentence(text)) return text;
  return `${lead}. ${failureReason(err, isOnline === undefined ? {} : { isOnline })}`;
}
