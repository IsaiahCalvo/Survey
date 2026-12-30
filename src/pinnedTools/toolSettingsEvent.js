// A pinned tool's Settings button (components/PinnedToolsDock.jsx, KAL-1066)
// arms the pin, then asks the app to show that tool's own settings: the
// settings sheet on a phone, the settings row under the tool bar on a
// computer. Survey and Walkthru each answer this one event with the sheet and
// the row they already have; the pin keeps what is changed there.
export const OPEN_TOOL_SETTINGS_EVENT = 'kv-open-tool-settings';

/** Ask the app to show the armed tool's settings. */
export function askForToolSettings(tool, { keyboard = false } = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_TOOL_SETTINGS_EVENT, { detail: { tool, keyboard } }));
}

const SHOW_ROW_MS = 600;

/**
 * Point at the settings row on a computer: a soft wash of the accent that
 * fades. Opened from the keyboard, the row's first control takes the focus.
 */
export function showToolSettingsRow(row, { wash, keyboard = false } = {}) {
  if (!row) return;
  if (keyboard) {
    [...row.querySelectorAll('button:not(:disabled), input:not(:disabled)')]
      .find((el) => el.getClientRects().length > 0)?.focus({ preventScroll: true });
  }
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // Painted on a sheet of its own over the row, which has a fill already.
  const sheet = document.createElement('span');
  sheet.setAttribute('aria-hidden', 'true');
  Object.assign(sheet.style, { position: 'absolute', inset: '0', pointerEvents: 'none', background: wash });
  if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
  row.appendChild(sheet);
  const done = () => sheet.remove();
  if (typeof sheet.animate !== 'function') { done(); return; }
  sheet.animate(
    still ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }],
    { duration: SHOW_ROW_MS, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' },
  ).finished.then(done, done);
}
