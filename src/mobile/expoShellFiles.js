// Survey's Expo phone app shows these pages in a web view, which can't
// download. The shell saves files instead: the page sends the bytes in pieces
// ('survey:file-chunk') and the shell opens the phone's share sheet, then
// answers with a 'survey-native-file-result' event
// (mobile-expo/src/nativeShellFiles.js). It says so with
// window.__surveyNativeShell.files; an older shell doesn't have it.

/** A multiple of 3, so each piece's base64 joins on to the last without padding. */
const PIECE_BYTES = 3 * 128 * 1024;
/** The person may leave the share sheet open for a while. */
const ANSWER_WAIT_MS = 15 * 60 * 1000;
export const SHELL_FILE_RESULT_EVENT = 'survey-native-file-result';

let lastId = 0;

export function inExpoShell(win = typeof window === 'undefined' ? null : window) {
  return typeof win?.ReactNativeWebView?.postMessage === 'function';
}

export function expoShellSavesFiles(win = typeof window === 'undefined' ? null : window) {
  return inExpoShell(win) && win.__surveyNativeShell?.files === true;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Hands a file to the shell. Rejects when the shell couldn't save it. */
export async function shareThroughExpoShell(blob, name, win = window) {
  const id = `file-${Date.now()}-${(lastId += 1)}`;
  const answer = new Promise((resolve) => {
    const finish = (ok) => {
      win.clearTimeout(timer);
      win.removeEventListener(SHELL_FILE_RESULT_EVENT, onResult);
      resolve(ok);
    };
    const onResult = (event) => { if (event?.detail?.id === id) finish(event.detail.ok === true); };
    const timer = win.setTimeout(() => finish(false), ANSWER_WAIT_MS);
    win.addEventListener(SHELL_FILE_RESULT_EVENT, onResult);
  });
  const pieces = Math.max(1, Math.ceil(blob.size / PIECE_BYTES));
  for (let index = 0; index < pieces; index += 1) {
    const data = await blobToBase64(blob.slice(index * PIECE_BYTES, (index + 1) * PIECE_BYTES));
    win.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'survey:file-chunk', id, index, last: index === pieces - 1, name, mime: blob.type, data,
    }));
  }
  if (!(await answer)) throw new Error('The phone could not save the file.');
}
