/*
 * The phone's Share drawer (KAL-1064, owner 2026-12-30: "should be similar to
 * Desktop or Web"): the web Share menu's own rows (utils/shareMenuRows.js), in
 * its order, with its icons and the makers' logos. Two of a kind stand side by
 * side and the exports are tiles, so nothing scrolls. A tile's short word is
 * for the eye; its name is the web row's full words.
 */
import { useRef } from 'react';
import Icon from '../Icons.jsx';
import { useMenuFocus } from '../hooks/useMenuFocus.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import PhoneSheet from './PhoneSheet.jsx';
import './ShareSheet.css';

const SHORT = {
  exportPdf: 'PDF', print: 'Print', exportPptx: 'PowerPoint', exportXlsx: 'Excel', surveyReport: 'Report',
  exportXfdf: 'Annotations', exportZip: 'Review ZIP', pdfTools: 'PDF tools',
  saveOneDrive: 'OneDrive…', saveGoogle: 'Google Drive…',
};

/** The rows in the drawer's groups; `cap` names a group whose short words need
    it. A row this file does not know keeps its own line, so none is lost. */
export const SHARE_GROUPS = Object.freeze([
  { kind: 'rows', ids: ['share'] },
  { kind: 'pair', ids: ['sendWalkthru', 'sendPlot'] },
  { kind: 'tiles', cap: 'Export', ids: ['exportPdf', 'print', 'exportPptx', 'exportXlsx', 'surveyReport', 'exportXfdf', 'exportZip', 'pdfTools'] },
  { kind: 'pair', cap: 'Save to', ids: ['saveOneDrive', 'saveGoogle'] },
  { kind: 'rows', ids: ['driveSync', 'liveSheet', 'jobFile'] },
]);

export function groupShareRows(rows) {
  const known = new Set(SHARE_GROUPS.flatMap((group) => group.ids));
  const groups = SHARE_GROUPS.map((group) => ({ ...group, rows: group.ids.map((id) => rows.find((row) => row.id === id)).filter(Boolean) }));
  const rest = rows.filter((row) => !known.has(row.id));
  groups[groups.length - 1].rows.push(...rest);
  return groups.filter((group) => group.rows.length > 0);
}

function ShareRows({ rows, close }) {
  const ref = useRef(null);
  useMenuFocus(ref, true);
  return (
    <div role="menu" aria-label="Share or export" className="share-sheet" ref={ref}>
      {groupShareRows(rows).map((group) => (
        <div key={group.ids[0]} role="group" aria-label={group.cap} className="share-sheet__group">
          {group.cap && <p className="share-sheet__cap" aria-hidden="true">{group.cap}</p>}
          <div className={`share-sheet__${group.kind}`}>
            {group.rows.map((row) => (
              <button
                key={row.id}
                type="button"
                role="menuitem"
                aria-label={row.label}
                aria-disabled={row.offReason ? true : undefined}
                onClick={() => {
                  if (!row.offReason) close();
                  activateOrExplain(row.offReason, row.onSelect);
                }}
              >
                <Icon name={row.icon} size={group.kind === 'tiles' ? 20 : 18} color="currentColor" />
                <span>{group.kind === 'rows' ? row.label : SHORT[row.id] || row.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A pressed row takes the drawer away at once and a copy slides down, so Share
    can be pressed again while its file is on the way. */
export default function ShareSheet({ open, onClose, rows }) {
  return (
    <PhoneSheet open={open} onClose={onClose} title="Share" label="Share or export" className="is-share" data-share-sheet="true">
      <ShareRows rows={rows} close={onClose} />
    </PhoneSheet>
  );
}
