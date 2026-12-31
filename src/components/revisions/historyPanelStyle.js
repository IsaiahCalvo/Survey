// The History panel's look, in a file of its own so Walkthru's History panel
// wears the same one (it copies this file, KAL-999).

const HISTORY_PANEL_STYLE_ID = 'document-history-panel-style';

// UX (option A): the panel's own sheet — hairline rows edge to edge, no card
// per row, glyph-only controls with no plates (states.css), gold only on the
// selected line's glyph, the selection blue (#4a90e2) for the "pointing at
// this mark on the page" bar. Desktop sizes first; the phone sheet
// (.dh-panel--phone) only resizes (44px tap rows, 14px type).
export function ensureHistoryPanelStyle() {
  if (typeof document === 'undefined' || document.getElementById(HISTORY_PANEL_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = HISTORY_PANEL_STYLE_ID;
  style.textContent = `
    .dh-panel { --dh-edge: 12px; --dh-row-pad: 9px; --dh-type: 13px; --dh-meta: 12px; --dh-glyph: 18px;
      /* Status colors (RULED 2026-09-29 owner): added blue, edited green,
         deleted red, restored a light teal (lighter than the blue, so the two
         read apart). Dots only; the verb gets a light tint. */
      --dh-c-created: #4a90e2; --dh-c-edited: var(--success, #548c71); --dh-c-deleted: var(--danger, #d95a56);
      --dh-c-restored: #6fd3d8; --dh-c-other: var(--text-3);
      display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--panel-bg, var(--surface-2)); color: var(--text-2); }
    .dh-panel--phone { --dh-edge: var(--sheet-pad-x, 16px); --dh-row-pad: 11px; --dh-type: 14px; --dh-meta: 12px; --dh-glyph: 20px; background: var(--sheet-bg, var(--surface-2)); font-family: var(--sheet-font, inherit); }
    .dh-head { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 8px var(--dh-edge) 10px; border-bottom: 1px solid var(--border); }
    .dh-headrow { display: flex; align-items: center; gap: 8px; min-height: 28px; }
    .dh-count { flex: 1; display: flex; align-items: baseline; gap: 8px; color: var(--text-3); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dh-title { color: var(--text-1); font-size: 13px; font-weight: 600; }
    .dh-ib { width: 28px; height: 28px; display: grid; place-items: center; flex: none; padding: 0; border: 0; background: none; color: var(--text-3); cursor: pointer; }
    .dh-ib:hover { color: var(--text-1); }
    .dh-ib > * { transition: transform .08s; }
    .dh-ib:active > * { transform: scale(.86); }
    .dh-search { flex: 1; min-width: 0; height: 28px; border: 0; border-bottom: 1px solid var(--border); background: none; color: var(--text-1);
      font: inherit; font-size: 13px; padding: 0 2px; outline: none; -webkit-appearance: none; appearance: none; }
    .dh-search::-webkit-search-cancel-button { display: none; }
    .dh-search:focus { border-bottom-color: var(--text-3); }
    /* 2026-11-10 polish: the app's one joined-choice look (ButtonGroup):
       one outline, hairlines between (it was a dark well with a raised grey
       chip). History keeps its gold for the chosen row's glyph alone, so the
       chosen filter is bright ink on the soft fill, like the legend beside it. */
    .dh-chips { display: flex; background: var(--surface-1); border: 1px solid var(--border); border-radius: var(--radius-sm); }
    /* In the side panel a control starts 8px in and words 12px, as in every other panel. */
    .dh-panel:not(.dh-panel--phone) .dh-chips { margin-inline: -4px; }
    .dh-chip { flex: 1 1 0; min-height: 26px; border: 0; border-radius: 0; background: none; color: var(--text-2); padding: 0 6px; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
      transition: color var(--motion-state) var(--ease-out), background-color var(--motion-state) var(--ease-out); }
    .dh-chip + .dh-chip { border-left: 1px solid var(--border); }
    .dh-chip:first-child { border-radius: var(--radius-sm) 0 0 var(--radius-sm); }
    .dh-chip:last-child { border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }
    @media (hover: hover) { .dh-chip:not(.on):hover { color: var(--text-1); background: var(--hover); } }
    .dh-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
    .dh-chip.on { color: var(--text-1); background: var(--surface-3); }
    .dh-legend { display: flex; flex-wrap: nowrap; align-items: center; column-gap: 4px; row-gap: 2px; color: var(--text-3); font-size: 11px; line-height: 16px; }
    .dh-legend > button { border: 0; padding: 3px 2px; background: transparent; color: inherit; font: inherit; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .dh-legend > button[aria-pressed='true'] { color: var(--text-1); background: var(--surface-3); border-radius: 4px; }
    /* The legend filters and the rows take the panel's hover fill, like every other side-panel row (they only brightened their words). */
    @media (hover: hover) {
      .dh-legend > button:not([aria-pressed='true']):hover { color: var(--text-1); background: var(--hover); border-radius: 4px; }
      .dh-row:not(.sel):hover { background: var(--hover); }
    }
    .dh-legend > button:active { border-radius: 4px; }
    .dh-legend i, .dh-st { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: none; background: var(--dh-c, var(--dh-c-other)); }
    .dh-legend i { width: 6px; height: 6px; }
    .dh-panel [data-status="created"] { --dh-c: var(--dh-c-created); }
    .dh-panel [data-status="edited"] { --dh-c: var(--dh-c-edited); }
    .dh-panel [data-status="deleted"] { --dh-c: var(--dh-c-deleted); }
    .dh-panel [data-status="restored"] { --dh-c: var(--dh-c-restored); }
    .dh-panel [data-status="other"] { --dh-c: var(--dh-c-other); }
    .dh-markchip { display: inline-flex; align-items: center; align-self: flex-start; gap: 2px; max-width: 100%; min-width: 0;
      padding: 0 2px 0 10px; border-radius: 999px; background: var(--surface-3); color: var(--text-1); font-size: 12px; line-height: 24px; }
    .dh-markchip > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dh-markchip button { width: 22px; height: 22px; flex: none; display: grid; place-items: center; padding: 0; border: 0; background: none; color: var(--text-3); cursor: pointer; }
    .dh-markchip button:hover { color: var(--text-1); }
    .dh-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; outline: none; }
    /* Reached with Tab: the ring is on the list until the arrows put it on a row. */
    .dh-body:focus-visible:not(:has(.dh-row.focus)) { outline: 2px solid var(--focus); outline-offset: -2px; }
    .dh-day { position: sticky; top: 0; z-index: 2; padding: 12px var(--dh-edge) 6px; font-size: 11px; font-weight: 600; letter-spacing: 0;
      color: var(--text-3); background: inherit; border-bottom: 1px solid var(--border); }
    .dh-panel .dh-day { background: var(--panel-bg, var(--surface-2)); }
    .dh-panel--phone .dh-day { background: var(--surface-2); }
    .dh-row { position: relative; display: grid; grid-template-columns: 7px var(--dh-glyph) minmax(0, 1fr); column-gap: 9px; align-items: start;
      padding: var(--dh-row-pad) var(--dh-edge); border-bottom: 1px solid var(--border); cursor: pointer; }
    .dh-row .dh-st { margin-top: calc((var(--dh-type) * 1.35 - 7px) / 2); }
    .dh-row .dh-g { color: var(--text-3); line-height: 0; }
    .dh-row.sel .dh-g { color: var(--accent); }
    .dh-row .dh-s { color: var(--text-2); font-size: var(--dh-type); line-height: 1.35; overflow-wrap: anywhere; }
    .dh-row .dh-s b { color: var(--text-1); font-weight: 600; }
    .dh-row .dh-v { color: color-mix(in srgb, var(--dh-c, var(--text-2)) 45%, var(--text-1)); }
    .dh-row[data-status="other"] .dh-v { color: inherit; }
    .dh-row:hover .dh-s, .dh-row.sel .dh-s { color: var(--text-1); }
    .dh-row .dh-m { margin-top: 2px; color: var(--text-3); font-size: var(--dh-meta); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dh-row.linked::before { content: ""; position: absolute; left: 0; top: 5px; bottom: 5px; width: 3px; border-radius: 0 2px 2px 0; background: #4a90e2; }
    .dh-row.focus::after { content: ""; position: absolute; inset: 0; box-shadow: inset 0 0 0 2px var(--focus); pointer-events: none; }
    .dh-row.del .dh-g { opacity: .7; }
    .dh-row.child { padding-left: calc(var(--dh-edge) + 16px); background: rgba(255,255,255,.015); }
    .dh-fold { display: inline-flex; align-items: center; gap: 2px; margin-left: 4px; padding: 0; border: 0; background: none; color: var(--text-3);
      font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; vertical-align: baseline; }
    .dh-fold:hover { color: var(--text-1); }
    .dh-fold > span:last-child { display: inline-grid; transition: transform .15s; }
    .dh-fold.open > span:last-child { transform: rotate(180deg); }
    .dh-sw { display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; color: var(--text-3); font-size: 12px; }
    .dh-sw i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
    .dh-quote { margin-top: 6px; padding-left: 8px; border-left: 2px solid var(--border); color: var(--text-3); font-size: 12px; overflow-wrap: anywhere; }
    .dh-note { color: var(--text-3); font-size: var(--dh-meta); }
    .dh-detail { margin-top: 6px; }
    .dh-act { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 8px; }
    .dh-restore { display: inline-flex; align-items: center; gap: 5px; padding: 0; border: 0; background: none; color: var(--text-1);
      font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
    .dh-restore:hover { color: #4a90e2; }
    .dh-restore:disabled { color: var(--text-3); cursor: wait; }
    .dh-restore > span:first-child { display: inline-grid; transition: transform .08s; }
    .dh-restore:active > span:first-child { transform: scale(.86); }
    .dh-peek { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 7px; background: var(--surface-0); }
    .dh-peek > span { padding: 0 6px 0 4px; color: var(--text-3); font-size: 11px; }
    .dh-peek button { border: 0; background: none; color: var(--text-3); font: inherit; font-size: 12px; padding: 3px 8px; border-radius: 5px; cursor: pointer; }
    .dh-peek button.on { background: var(--surface-3); color: var(--text-1); }
    /* One empty line for every side panel (design review 2026-10-27): centred, 32px down, as Search and Bookmarks. */
    .dh-empty { padding: 32px var(--dh-edge); text-align: center; text-wrap: balance; color: var(--text-3); font-size: 13px; line-height: 1.4; }
    .dh-more { display: block; margin: 6px auto 10px; padding: 6px 10px; border: 0; background: none; color: var(--text-3);
      font: inherit; font-size: 12px; cursor: pointer; }
    .dh-more:hover { color: var(--text-1); }
    .dh-more:disabled { cursor: wait; }
    .dh-foot { flex: none; padding: 9px var(--dh-edge); border-top: 1px solid var(--border); color: var(--text-3); font-size: 12px; }
    .dh-link { padding: 0; border: 0; background: none; color: var(--text-2); font: inherit; font-size: 12px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
    .dh-link:hover { color: var(--text-1); }
    /* Phone: the shared PHONE SHEET SCALE (src/styles/tokens.css, owner
       2026-10-01 "consistency across all bottom panels") - a 16/700 title,
       12/600 day labels in sentence case (no caps or tracking on the phone),
       12px meta and the sheet's empty-state line. */
    .dh-panel--phone .dh-title { font: var(--sheet-title); }
    .dh-panel--phone .dh-day { font: var(--sheet-section); letter-spacing: 0; text-transform: none; }
    .dh-panel--phone .dh-empty { font: var(--sheet-empty); }
    .dh-panel--phone .dh-row .dh-m { font: var(--sheet-row-meta); }
    .dh-panel--phone .dh-row { min-height: 44px; }
    .dh-panel--phone .dh-chip { min-height: 44px; font-size: 13px; }
    .dh-panel--phone .dh-legend { font-size: 12px; }
    .dh-panel--phone .dh-legend > button { position: relative; }
    .dh-panel--phone .dh-legend > button::after { content: ''; position: absolute; inset: -8px -2px -12px; }
    .dh-panel--phone .dh-markchip { font-size: 13px; line-height: 32px; }
    .dh-panel--phone .dh-markchip button { width: 32px; height: 32px; }
    .dh-panel--phone .dh-ib { width: 44px; height: 44px; margin-right: -8px; }
    .dh-panel--phone .dh-restore { font-size: 14px; min-height: 44px; }
    .dh-panel--phone .dh-peek button { padding: 10px 14px; font-size: 13px; }
    .dh-panel--phone .dh-fold { font-size: 13px; padding: 8px 0; margin: -8px 0 -8px 4px; }
    .dh-panel--phone .dh-more { min-height: 44px; font-size: 13px; }
    .dh-panel--phone .dh-body { padding-bottom: var(--mobile-bottom-inset, 10px); }
    .dh-panel--phone .dh-foot { padding-bottom: calc(var(--mobile-bottom-inset, 10px) + 8px); }
    @media (prefers-reduced-motion: reduce) { .dh-fold > span:last-child { transition: none; } }
  `;
  document.head.appendChild(style);
}
