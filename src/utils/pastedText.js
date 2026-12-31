// Words copied from Word, PowerPoint, a web page or a file's properties carry
// signs nobody sees: a "line break" sign that shows as a small box, soft
// hyphens, direction marks round a date. They printed as gaps and hyphens,
// and made two names that look the same not match. A paste with such signs is
// put in without them; any other paste is the browser's own.

const LINE_BREAKS = /\r\n|[\u000b\u000c\u0085\u2028\u2029]/g;
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f]/g;
const UNSEEN = /[\u00ad\u2060\ufeff]/g;
// Thai, Lao, Burmese and Khmer mark where a word ends with U+200B.
const WORD_ENDS = /\u200b/g;
const NEEDS_WORD_ENDS = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/;
// Hebrew and Arabic need the direction marks.
const DIRECTIONS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const READS_FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** `text` with the signs nobody sees taken out, and every kind of line break as "\n". */
export function cleanPastedText(text) {
  let out = String(text ?? '').replace(LINE_BREAKS, '\n').replace(CONTROLS, '').replace(UNSEEN, '');
  if (!NEEDS_WORD_ENDS.test(out)) out = out.replace(WORD_ENDS, '');
  if (!READS_FROM_RIGHT.test(out)) out = out.replace(DIRECTIONS, '');
  return out;
}

const LINE_INPUTS = new Set(['text', 'search', 'url', 'tel', 'email', '']);

function onPaste(event) {
  if (event.defaultPrevented) return;
  const el = event.target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])');
  if (!el || el.readOnly || el.disabled) return;
  const isInput = el.tagName === 'INPUT';
  // Never a password: what is pasted there goes in as it is.
  if (isInput && !LINE_INPUTS.has(el.type)) return;
  const text = event.clipboardData?.getData('text/plain') || '';
  const plain = text.replace(/\r\n/g, '\n');
  const clean = cleanPastedText(text);
  if (!text || clean === plain) return;
  const words = isInput ? clean.replace(/\n+/g, ' ') : clean;
  // insertText keeps the browser's own undo, and tells the field as typing does.
  const put = words ? document.execCommand('insertText', false, words) : true;
  if (put) event.preventDefault();
}

/** Once, at the start. In the bubble phase, so a field with a paste of its own goes first. */
export function cleanEveryPaste(win = window) {
  win.addEventListener('paste', onPaste);
}
