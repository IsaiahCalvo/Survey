// Fired on window once a document is deleted forever, so the tab that still
// shows it closes: there is nothing left to open, mark up or save.
export const DOCUMENT_GONE_EVENT = 'survey:document-gone';

/** `items` are Archive's own rows; only documents have a tab. */
export function announceDocumentsGone(items) {
  for (const item of items || []) {
    if (item?.type !== 'document') continue;
    try {
      globalThis.dispatchEvent?.(new CustomEvent(DOCUMENT_GONE_EVENT, { detail: { documentId: item.id } }));
    } catch { /* No DOM events here (tests). */ }
  }
}
