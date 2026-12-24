// Download from Home (KAL-1001, E43; first built 2026-11-09 after Drawboard's
// file list). Marks live beside the PDF, not in it, so the list asks with this
// event and then hands Dashboard the row as if to open it. Dashboard makes the
// marked PDF there and then (home/homeDownloadRun.js): Home stays on screen.
export const HOME_DOWNLOAD_EVENT = 'survey-home-download';

export function requestHomeDownload(documentId, win = typeof window !== 'undefined' ? window : null) {
  if (!win || documentId == null) return;
  win.dispatchEvent(new CustomEvent(HOME_DOWNLOAD_EVENT, { detail: { documentId: String(documentId) } }));
}

// The request is good only for the row handed over in the same click, so a
// later open of that document is still an open.
export function createHomeDownloadGate({ later = (run) => queueMicrotask(run) } = {}) {
  let asked = null;
  return {
    ask(documentId) {
      const mine = { id: String(documentId) };
      asked = mine;
      later(() => { if (asked === mine) asked = null; });
    },
    /** True once when `doc` is the one the list asked to download. */
    takes(doc) {
      if (!asked || doc?.id == null || asked.id !== String(doc.id)) return false;
      asked = null;
      return true;
    },
  };
}
