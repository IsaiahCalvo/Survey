// Settings > Sync, for all three apps (KAL-1088): the words and choices for
// how work gets online, which files save back to OneDrive and Google Drive,
// and what this device keeps. Survey holds the one copy; Walkthru and Plot
// carry it byte for byte. It must import nothing.

/** How often a file saves back after a change, in minutes; 'off' stops it. */
export const SAVE_BACK_CHOICES = Object.freeze([
  ['off', 'Off'], ['1', 'Every minute'], ['5', 'Every 5 min'], ['15', 'Every 15 min'], ['30', 'Every 30 min'], ['60', 'Every hour'],
].map(([value, label]) => Object.freeze({ value, label })));

/** The choice in force for a linked file. */
export const saveBackChoice = ({ off, minutes }) => (off ? 'off' : String([1, 5, 15, 30, 60].includes(Number(minutes)) ? Number(minutes) : 5));

/** What a choice changes: { syncOff, syncMinutes }. */
export const saveBackPatch = (choice) => (choice === 'off' ? { syncOff: true } : { syncOff: false, syncMinutes: Number(choice) });

/** The line under a linked file. */
export function saveBackLine({ place, off, error, savedAt }, ago) {
  if (off) return `Does not save back to ${place}.`;
  if (error) return error;
  return savedAt ? `Saved to ${place} ${ago(savedAt)}.` : `Saves to ${place} after your next change.`;
}

/**
 * The sync state in words: { state, label, detail, canSend }. `waiting` is how
 * many documents (or `thing`s) hold work the server does not have yet.
 */
export function syncWords({ online, waiting, sending = false, thing = 'document' }) {
  const things = `${waiting} ${thing}${waiting === 1 ? '' : 's'}`;
  if (!online) {
    return {
      state: 'offline', label: 'Offline', canSend: false,
      detail: waiting ? `Changes to ${things} are kept on this device. They go online when you are back.` : 'Your work is kept on this device. It goes online when you are back.',
    };
  }
  if (sending && waiting) return { state: 'saving', label: 'Saving...', detail: `Sending your changes to ${things}.`, canSend: false };
  if (waiting) return { state: 'waiting', label: 'Not saved', detail: `Changes to ${things} are only on this device.`, canSend: true };
  return { state: 'ok', label: 'Up to date', detail: 'Work syncs by itself as you go. Nothing on this device is waiting.', canSend: false };
}

export const KEPT_HERE = Object.freeze({
  title: 'Kept on this device',
  hint: 'These open with no internet. Removing one frees space here and keeps it online.',
  waiting: 'Has changes that are not online yet.',
});
export const SAVE_BACK = Object.freeze({
  title: 'Save back to OneDrive and Google Drive',
  hint: 'Your marks save into these files as you work. Pick how often, or turn it off.',
  failed: 'We could not load your linked files.',
  notSaved: 'Could not change that file.',
});
