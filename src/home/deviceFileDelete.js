import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { dismissToast, showToast } from '../utils/toast.js';
import { afterUndoWindow } from '../utils/undoWindow.js';

const DELETE_UNDO_MS = 6_000;

// The toast queue drops duplicate messages and only keeps four. Give every
// file still in the undo window one shared Undo, even across rapid swipes.
export function createDeviceFileDelete({ remove, announce, show = showToast, dismiss = dismissToast }) {
  const hiddenIds = new Set();
  let pending = null;

  function deleteFiles(rows) {
    const ids = [...new Set(rows.map((row) => row?.id))];
    if (!ids.length || ids.some((id) => !isDeviceDocumentId(id) || hiddenIds.has(id))) return false;
    if (pending) {
      pending.callOff();
      dismiss(pending.toast);
    }
    const batch = { ids: [...(pending?.ids || []), ...ids] };
    pending = batch;
    ids.forEach((id) => hiddenIds.add(id));
    announce();

    const reveal = () => {
      batch.ids.forEach((id) => hiddenIds.delete(id));
      announce();
    };
    const undo = () => {
      if (pending !== batch) return;
      pending = null;
      batch.callOff?.();
      reveal();
    };
    const subject = batch.ids.length === 1 ? rows[0].name || 'Document' : `${batch.ids.length} files`;
    batch.toast = show(`${subject} deleted from this device`, 'info', {
      duration: DELETE_UNDO_MS,
      action: { label: 'Undo', onClick: undo },
      onEvict: undo,
    });
    // A duplicate or a full queue may drop Undo before show() returns.
    if (!batch.toast || pending !== batch) { undo(); return false; }
    batch.callOff = afterUndoWindow(async () => {
      if (pending !== batch) return;
      pending = null;
      dismiss(batch.toast);
      const results = await Promise.allSettled(batch.ids.map(async (id) => remove(id)));
      reveal();
      const failed = results.filter((result) => result.status === 'rejected' || !result.value).length;
      if (failed) show(`Could not delete ${failed === 1 ? '1 file' : failed + ' files'} from this device. Try again.`, 'error');
    }, DELETE_UNDO_MS);
    return true;
  }
  return { hiddenIds, deleteFiles };
}
