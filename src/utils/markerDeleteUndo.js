import { shouldUndoLocalBeforeLegacy } from './historyStacks.js';

// A toast can restore only the exact deletion that created it. The normal
// Undo command, in contrast, may skip empty steps and reach an older edit.
export function isCurrentMarkerDelete(offer, { sequence, legacy, local, markers }) {
  if (!offer?.ids?.length || sequence !== offer.checkpointId) return false;
  if (offer.ids.some(id => markers?.[id])) return false;
  if (!shouldUndoLocalBeforeLegacy(local, legacy)) {
    return legacy?.checkpointId === sequence && legacy.reason === 'highlight:delete'
      && offer.ids.length === 1 && String(legacy.context?.annotationId) === offer.ids[0];
  }
  if (local.__historyMeta?.checkpointId !== sequence || local.type !== 'survey-marker:batch') return false;
  const deleted = new Set(offer.ids);
  return local.changes?.length === deleted.size
    && local.changes.every(change => change.before && change.after == null && deleted.delete(String(change.id)));
}
