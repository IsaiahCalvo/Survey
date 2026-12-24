/**
 * crashReporter.js — sends each crash recorded by crashLog.js to the
 * client_errors table (supabase/migrations/20261021141000_client_errors.sql),
 * so crashes can be counted across everyone, not only seen on one device.
 *
 * No personal data leaves the device: no user id, no email, and no typed
 * text or the list of pressed buttons. Messages and stacks are scrubbed of
 * emails, file names, long ids and URL query strings before they are sent.
 * At most MAX_PER_PAGE reports go out per page load; the server caps the
 * overall rate as well. "Send usage statistics" off (Settings -> Privacy)
 * keeps every note on the device, as in Walkthru and Plot.
 */
import { DEDUPE_MS, markCrashReportsSent, onCrashRecorded, readCrashReports } from './crashLog.js';

export const MAX_PER_PAGE = 5;
// What a test robot still sends: real crashes, not the notes its own way of
// driving the page causes (pages closed mid-use, long waits).
const ROBOT_KINDS = new Set(['react', 'error']);
// Records written before the reporter existed, or while offline, are sent on
// the next load if they are this recent.
const BACKLOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Strip what could identify a person or a document from crash text. */
export function scrubCrashText(text, max) {
  if (!text) return text || null;
  let out = String(text)
    // Quoted text is usually a document, file or project name, or something
    // the person typed. Short single-quoted words ('x' in "reading 'x'") stay.
    .replace(/"[^"\n]*"/g, '"[text]"')
    .replace(/\u201c[^\u201d\n]*\u201d/g, '"[text]"')
    .replace(/`[^`\n]*`/g, '"[text]"')
    .replace(/'([^'\n]*)'/g, (all, inner) => (/\s/.test(inner) || inner.length > 40 ? "'[text]'" : all))
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g, '$1')
    // An unquoted file name may hold spaces ("Site Plan v2.pdf: failed"), so
    // take the words before it back to the last punctuation mark.
    .replace(/(?:[^\s/\\'"`()<>:;,]+ )*[^\s/\\'"`()<>:;,]+\.(?:pdf|xlsx?|csv|docx?|png|jpe?g|heic|zip)\b/gi, '[file]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\b(?:eyJ[\w-]+\.){2}[\w-]+/g, '[token]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[id]')
    .replace(/\b\d{7,}\b/g, '[n]');
  if (max && out.length > max) out = `${out.slice(0, max - 1)}…`;
  return out;
}

export function platformOf(win = (typeof window !== 'undefined' ? window : null)) {
  if (!win) return 'unknown';
  const native = win.Capacitor?.getPlatform?.();
  if (native === 'ios' || native === 'android') return `${native}-app`;
  if (win.electronAPI) return 'electron-app';
  const narrow = (win.innerWidth || 0) < 768;
  return narrow ? 'web-phone' : 'web-desktop';
}

export function browserOf(userAgent = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const ua = String(userAgent || '');
  const pick = [
    [/Edg\/(\d+)/, 'Edge'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/CriOS\/(\d+)/, 'Chrome iOS'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]* .*Safari/, 'Safari'],
  ];
  for (const [re, name] of pick) {
    const match = ua.match(re);
    if (match) return `${name} ${match[1]}`;
  }
  return 'other';
}

function loopStack(stack) {
  const lines = String(stack || '').split('\n').filter(Boolean);
  return lines.length > 2 ? [lines[0], lines[lines.length - 1]].join('\n') : lines.join('\n');
}

export function toReport(record, { win, userAgent, robot = false } = {}) {
  // The screen's component stack says which part of the app fell over; the
  // JS stack alone often names only React's own functions.
  // A render loop's trace (KAL-954) names the loop; it must fit in the 1,500
  // characters the server keeps, so its JS stack keeps only the message and
  // the last frame (the rest are React's own functions).
  const jsStack = record.updateTrace ? loopStack(record.stack) : record.stack;
  const stack = [
    jsStack,
    record.componentStack ? `Component:\n${record.componentStack}` : null,
    record.updateTrace ? `Updating: ${record.updateTrace}` : null,
  ].filter(Boolean).join('\n');
  return {
    p_kind: record.kind,
    p_message: scrubCrashText(record.message, 300) || 'Unknown error',
    p_stack: scrubCrashText(stack, 1500),
    p_route: scrubCrashText(record.route, 120),
    p_build: record.build ? String(record.build).slice(0, 64) : null,
    p_platform: platformOf(win),
    p_browser: robot ? `${browserOf(userAgent)} (automated)` : browserOf(userAgent),
    p_occurred_at: record.at || null,
    p_repeats: record.count || 1,
    // Random per record (crashLog.js), so another tab sending it too is a no-op.
    p_report_id: record.id ? String(record.id).slice(0, 40) : null,
  };
}

/**
 * Start sending. `supabase` is the app client; returns a stop function.
 * Each record waits until crashLog.js can no longer fold repeats into it, so
 * the count that goes out is final. `maySend` is asked before each one. `now`, `storage`, `win`, `userAgent` and
 * `schedule` are for tests.
 */
export function installCrashReporter(supabase, {
  now = () => Date.now(), storage, win, userAgent, schedule = (fn, ms) => setTimeout(fn, ms),
  maySend = () => true,
} = {}) {
  if (!supabase?.rpc) return () => {};
  // Test robots (Playwright, other WebDriver runs) close pages mid-use on
  // purpose, which reads as "the page closed by itself" on their next load:
  // most of the live table's crash reports in Nov 2026 were those runs, so
  // those notes stay on the device.
  // KAL-954: a robot's real crashes (the "Something went wrong" screen, an
  // uncaught error) still go out, marked "(automated)": an AI tester hit
  // React's update-depth crash four times on the live site and none of it
  // reached this table. The closed / freeze / request notes stay on the device.
  const nav = (win || (typeof window !== 'undefined' ? window : null))?.navigator;
  const robot = nav?.webdriver === true;
  let sent = 0;
  let stopped = false;
  const timers = [];
  const send = async (id) => {
    const record = readCrashReports(storage).find((r) => r.id === id);
    if (stopped || !record || record.sentAt || sent >= MAX_PER_PAGE) return;
    if (robot && !ROBOT_KINDS.has(record.kind)) return;
    if (!maySend()) return;
    sent += 1;
    try {
      const { data, error } = await supabase.rpc('report_client_error', toReport(record, { win, userAgent, robot }));
      // false: the server's flood guard refused it; try again on a later load.
      if (!error && data === true) markCrashReportsSent([record.id], { storage });
    } catch { /* offline: it goes out with the next load's backlog */ }
  };
  const queue = (record) => {
    if (!record || record.sentAt || (robot && !ROBOT_KINDS.has(record.kind))) return;
    const wait = Math.max(0, Date.parse(record.at) + DEDUPE_MS + 1000 - now());
    timers.push(schedule(() => { send(record.id); }, wait));
  };
  readCrashReports(storage)
    .filter((record) => !record.sentAt && now() - Date.parse(record.at) < BACKLOG_MAX_AGE_MS)
    .forEach(queue);
  const unsubscribe = onCrashRecorded(queue);
  return () => {
    stopped = true;
    unsubscribe();
    timers.forEach((t) => { try { clearTimeout(t); } catch { /* fake timer */ } });
  };
}
