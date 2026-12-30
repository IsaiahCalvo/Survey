// The Share menu's live sheet row opens the panel under the Survey panel's
// "Live sync" button. That button may not be on screen yet (Survey is off, or
// its rail is folded), so the ask waits here until the button takes it.
const EVENT = 'survey-open-sheet-panel';
const KEEP_MS = 30 * 1000;
let asked = null; // { documentId, at }

export function askForSheetPanel(documentId, now = Date.now()) {
  asked = documentId ? { documentId: String(documentId), at: now } : null;
  if (asked && typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** True once, for the document it was asked for. */
export function takeSheetPanelRequest(documentId, now = Date.now()) {
  if (!asked || asked.documentId !== String(documentId ?? '')) return false;
  const fresh = now - asked.at < KEEP_MS;
  asked = null;
  return fresh;
}

export function onSheetPanelRequest(run) {
  window.addEventListener(EVENT, run);
  return () => window.removeEventListener(EVENT, run);
}
