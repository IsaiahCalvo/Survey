// History rows for what a live sheet round brought into the survey (#1966).
//
// The app writes a History row for every edit made in Survey, but a change
// typed in the Excel workbook (or Google Sheet) reached the markers with no
// row, so History said "Up to date" with no trace of it. A round now writes
// one row per marker the sheet changed, in the same shape the app's own
// buildSurveyMarkerUpdateHistoryRow writes (src/services/surveyMarkerHistory.js),
// marked as coming from the sheet so the panel can say "in Excel".

// Changed By / Changed Date: a round also fills these when they are blank
// (round.js fillBlankStamps). That is Survey stamping its own rows, not an edit
// in the sheet, so a marker whose only change is a stamp gets no row.
const STAMP_KEYS = new Set(['changedBy', 'changedDate']);

const stable = (v) => {
  if (v == null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
};

/** The fields of `next` that differ from `was`, stamps left out. */
export function sheetChangedFields(was, next) {
  if (!next || typeof next !== 'object') return [];
  const keys = new Set([...Object.keys(was || {}), ...Object.keys(next)]);
  return [...keys].filter((k) => !STAMP_KEYS.has(k) && stable(was?.[k]) !== stable(next[k])).sort();
}

// "JD (sheet)" (round.js sheetEditorLabel) → "JD". "Sheet" means the provider
// could not say who, so the row says Someone.
function editorName(marker) {
  const by = String(marker?.changedBy ?? '').trim();
  const m = /^(.+?)\s*\(sheet\)$/i.exec(by);
  return m && m[1].trim() ? m[1].trim() : 'Someone';
}

/**
 * @param {object} args
 * @param {string} args.documentId
 * @param {string} args.provider        'msgraph' (Excel) or 'google'
 * @param {Object<string, object>} args.before  the markers as the round found them
 * @param {Object<string, object>} args.after   the markers as the round saved them
 * @param {string} args.roundId         unique per save, keeps client_event_id unique
 * @param {string} [args.at]            ISO time
 * @returns {object[]} rows for document_history_events
 */
export function buildSheetEditHistoryRows({ documentId, provider, before, after, roundId, at = new Date().toISOString() }) {
  const where = provider === 'google' ? 'Google Sheets' : 'Excel';
  const origin = provider === 'google' ? 'sheet-import' : 'excel-import';
  const rows = [];
  for (const [markerId, next] of Object.entries(after || {})) {
    const was = before?.[markerId];
    const fields = sheetChangedFields(was, next);
    if (!fields.length) continue;
    const added = !was;
    const pageNumber = Number.isFinite(Number(next?.pageNumber)) ? Number(next.pageNumber) : null;
    const name = String(next?.name ?? '').trim();
    const actorName = editorName(next);
    const clientEventId = ['sheet-sync', roundId, markerId].join(':');
    rows.push({
      document_id: documentId,
      user_id: null,
      client_event_id: clientEventId,
      event_type: added ? 'survey_marker_added' : 'survey_marker_updated',
      source: 'sheet-sync',
      page_number: pageNumber,
      annotation_id: markerId,
      summary: `${actorName} ${added ? 'added' : 'edited'} Survey Marker${name ? ` "${name}"` : ''} in ${where}`,
      payload: {
        actionType: added ? 'create' : 'update',
        rawActionType: added ? 'survey_marker_added' : 'survey_marker_updated',
        annotationType: 'surveyMarker',
        annotationId: markerId,
        actorName,
        pageNumber,
        origin,
        provider,
        fields,
      },
      is_undoable: false,
      is_checkpoint: false,
      occurred_at: at,
    });
  }
  return rows;
}
