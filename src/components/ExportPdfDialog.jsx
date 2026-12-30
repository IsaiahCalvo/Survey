/* Export selected PDF pages to a PDF or PowerPoint deck.
   `kind` is the Share menu row that opened it: 'pdf', 'pptx', 'onedrive' or
   'google' (KAL-1001: each has its own row, so the dialog asks for marks and
   pages only; a drive also asks which file type).
   Marks: annotated (editable), flattened (burned in) or plain (none).
   Pages: every page, this page, pages with marks, or a typed list.
   The same card, head and foot as the PDF tools dialog, so it reads as one
   family. Owner 2026-11-09 ("looks like shit, make it more professional"):
   the mark choices are cards with a small page picture of what you get, the
   pages are a print-dialog style list with counts, and the foot says what
   will be made. The viewer does the work: api.exportPdfWithOptions(choice)
   resolves { ok, error?, canceled? }; api.exportPageInfo() gives the page
   count, the page on screen and the pages that carry marks.
   Export filters (Nightly, flag 'export-filters', Drawboard Projects round 2):
   when exportPageInfo() also lists `authors` / `layers` / `commentCount`, a
   "Who" and a "Layers" checklist keep only some people's marks or some
   layers, and "Comments (.csv)" saves the comment threads beside the PDF.
   Restrict editing (Nightly, flag 'restrict-editing', Drawboard Projects
   EX-09): the PDF opens freely, but changes need the password the viewer
   shows after the export. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../home/HubShell';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useDialogGrow } from '../hooks/useDialogGrow.js';
import { useDialogExit } from '../hooks/useMenuExit.js';
import Spinner from './Spinner';
import { useTooltip } from './Tooltip.jsx';
import Expander from './Expander.jsx';
import MotionPresence from './MotionPresence.jsx';
import { C } from '../uiPalette';
import { EXPORT_MARK_MODES, parsePageList } from '../utils/exportPdfModes.js';
import './PdfToolsDialog.css';
import ButtonGroup from './ButtonGroup.jsx';
import { isFeatureOn } from '../featureFlags.js';
import './ExportPdfDialog.css';
import OneDriveFileSaveModal from './OneDriveFileSaveModal.jsx';
import { checkOfficeDestination, safeHttpsUrl, saveOfficeExport } from '../services/officeDriveExport.js';
import { isMicrosoftConflict, microsoftProblem } from '../services/microsoftProblem.js';
import { showToast } from '../utils/toast';
import { DriveConnectDialog } from './DriveFilePicker.jsx';
import { saveToGoogleDrive } from '../services/googleDriveSave.js';
import { failureWords } from '../utils/failureWords.js';

const CLOUD = 'OneDrive / SharePoint';
const TITLES = { pdf: 'Export PDF', pptx: 'Export PowerPoint', onedrive: 'Save to OneDrive', google: 'Save to Google Drive' };
const FILE_TYPES = [{ value: 'pdf', label: 'PDF' }, { value: 'pptx', label: 'PowerPoint (.pptx)' }];

// A small page picture for each mark choice: editable marks carry handles,
// flattened marks are part of the page, plain is the bare drawing.
// A checklist of people or layers: every row on to start; the last one on
// can't be turned off (an export of nothing is the Plain choice).
function FilterList({ id, label, rows, off, onToggle }) {
  const onCount = rows.filter((r) => !off.has(r.id)).length;
  return (
    <div className="xpdf-section" data-export-filter={id}>
      <span className="xpdf-label" id={`export-pdf-${id}`}>{label}</span>
      <div className="xpdf-pages" role="group" aria-labelledby={`export-pdf-${id}`}>
        {rows.map((r) => {
          const on = !off.has(r.id);
          return (
            <button
              key={r.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              aria-label={`${r.name} (${r.count})`}
              // The last one on stays on. No aria-disabled: the house
              // disabled look (states.css) would grey it as if it were off.
              data-last-on={on && onCount === 1 ? 'true' : undefined}
              className={`xpdf-page${on ? ' is-on' : ''}`}
              onClick={() => { if (!(on && onCount === 1)) onToggle(r.id); }}
            >
              <span className="xpdf-check" aria-hidden="true">{on ? <Icon name="check" size={11} /> : null}</span>
              <span className="xpdf-page__label">{r.name}</span>
              <span className="xpdf-page__count">{r.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const toggleIn = (set, id) => {
  const next = new Set(set);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
};

function MarkModePreview({ mode }) {
  const marks = mode !== 'plain';
  return (
    <svg className="xpdf-preview" viewBox="0 0 64 48" aria-hidden="true" focusable="false">
      <rect x="14" y="3" width="36" height="42" rx="2" className="xpdf-preview__page" />
      <path d="M19 12h20M19 17h26M19 22h14M19 36h22M19 40h16" className="xpdf-preview__lines" />
      {marks && <rect x="22" y="25" width="18" height="8" rx="1" className="xpdf-preview__mark" />}
      {marks && <circle cx="42" cy="13" r="4.5" className="xpdf-preview__mark" />}
      {mode === 'annotated' && (
        <g className="xpdf-preview__handles">
          <rect x="20.5" y="23.5" width="3" height="3" />
          <rect x="38.5" y="23.5" width="3" height="3" />
          <rect x="20.5" y="31.5" width="3" height="3" />
          <rect x="38.5" y="31.5" width="3" height="3" />
        </g>
      )}
    </svg>
  );
}

export default function ExportPdfDialog({ open, kind = 'pdf', api, fileName = '', onClose, graphClient, ensureFreshToken, connectMicrosoft }) {
  const cardRef = useRef(null);
  // #2407: AppShell unmounts this dialog on close, so its scrim plays the exit here.
  const overlayRef = useRef(null);
  useDialogExit(overlayRef, open);
  const [mode, setMode] = useState('annotated');
  const [pages, setPages] = useState('all');
  const [custom, setCustom] = useState('');
  // The field can take focus only once its section has begun to open.
  const customInput = useRef(null);
  useEffect(() => {
    if (pages !== 'custom') return undefined;
    const frame = requestAnimationFrame(() => customInput.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [pages]);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offAuthors, setOffAuthors] = useState(() => new Set());
  const [offLayers, setOffLayers] = useState(() => new Set());
  const [withComments, setWithComments] = useState(false);
  const [restrictOn] = useState(() => isFeatureOn('restrict-editing'));
  const [restrict, setRestrict] = useState(false);
  // A drive's file type; the other rows name theirs.
  const [driveType, setDriveType] = useState('pdf');
  const [pending, setPending] = useState(null);
  const [conflict, setConflict] = useState(null);
  // An export waiting for Google to be connected (KAL-916).
  const [googleAsk, setGoogleAsk] = useState(null);
  const tip = useTooltip();
  useFocusTrap(cardRef, open && !pending && !googleAsk, { onEscape: busy ? undefined : onClose });
  useDialogGrow(cardRef, open);

  useEffect(() => {
    if (!open) return;
    setError('');
    setInfo(null);
    setDriveType('pdf');
    setPending(null);
    setConflict(null);
    setGoogleAsk(null);
    setOffAuthors(new Set());
    setOffLayers(new Set());
    setWithComments(false);
    setRestrict(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    Promise.resolve(api?.exportPageInfo?.()).then((next) => { if (live) setInfo(next || null); }).catch(() => {});
    return () => { live = false; };
  }, [open, api]);

  if (!open) return <MotionPresence open={false} />;

  const numPages = info?.numPages || 0;
  const marked = info?.marked || [];
  const pageChoices = [
    { id: 'all', label: 'All pages', count: numPages || null },
    { id: 'current', label: 'This page', detail: info?.currentPage ? `Page ${info.currentPage}` : '' , count: info?.currentPage ? 1 : null },
    { id: 'marked', label: 'Pages with marks', count: info ? marked.length : null, disabled: Boolean(info && !marked.length) },
    { id: 'custom', label: 'Choose pages', count: null },
  ];
  const customCheck = pages === 'custom' && custom.trim() && numPages ? parsePageList(custom, numPages) : null;
  const pageCount = pages === 'all' ? numPages
    : pages === 'current' ? 1
      : pages === 'marked' ? marked.length
        : customCheck?.pages?.length || 0;
  const cloud = kind === 'onedrive';
  const google = kind === 'google';
  const powerpoint = kind === 'pptx' || ((cloud || google) && driveType === 'pptx');
  // Made here and sent on, not downloaded: no comments CSV or lock beside it.
  const remote = cloud || google;
  const title = TITLES[kind] || TITLES.pdf;
  // Burn marks into the PDF before PowerPoint rasterizes each page.
  const exportMode = powerpoint && mode !== 'plain' ? 'flattened' : mode;
  const modeLabel = { annotated: 'editable marks', flattened: 'marks burned in', plain: 'no marks' }[exportMode] || '';
  const authors = Array.isArray(info?.authors) ? info.authors : [];
  const layers = Array.isArray(info?.layers) ? info.layers : [];
  const showFilters = mode !== 'plain';
  const showAuthors = showFilters && authors.length > 1;
  const showLayers = showFilters && layers.length > 1;
  const authorsOn = authors.filter((a) => !offAuthors.has(a.id));
  const layersOn = layers.filter((l) => !offLayers.has(l.id));
  const filter = {
    authors: showAuthors && authorsOn.length < authors.length ? authorsOn.map((a) => a.id) : null,
    layers: showLayers && layersOn.length < layers.length ? layersOn.map((l) => l.id) : null,
  };
  const filterBits = [
    filter.authors && `${authorsOn.length} of ${authors.length} people`,
    filter.layers && `${layersOn.length} of ${layers.length} layers`,
    !remote && !powerpoint && withComments && 'comments CSV',
    !remote && !powerpoint && restrict && 'editing locked',
  ].filter(Boolean);
  const summaryText = [pageCount ? `${pageCount} page${pageCount === 1 ? '' : 's'}` : '', modeLabel, ...filterBits].filter(Boolean).join(' · ');
  // Before the page count arrives the line starts with the mode ("editable marks").
  const summary = summaryText.charAt(0).toUpperCase() + summaryText.slice(1);

  const saveGoogle = async (exported) => {
    try {
      const saved = await saveToGoogleDrive(exported);
      const url = safeHttpsUrl(saved.webViewLink);
      showToast(`Saved ${saved.name} to Google Drive, in the ${saved.folder} folder.`, 'success', url ? {
        action: { label: 'Open in Google Drive', onClick: () => window.open(url, '_blank', 'noopener,noreferrer') },
      } : {});
      onClose();
    } catch (err) {
      if (err?.code === 'not_connected' || err?.code === 'reconnect') {
        setGoogleAsk(exported);
        return;
      }
      throw err;
    }
  };

  const run = async () => {
    if (!api?.exportPdfWithOptions) return;
    setBusy(true);
    setError('');
    try {
      if (cloud && !graphClient) {
        await connectMicrosoft();
        return;
      }
      const result = await api.exportPdfWithOptions({
        mode: exportMode,
        deliver: !remote && !powerpoint,
        pages,
        custom,
        ...(info?.authors ? { filter, commentsCsv: withComments && info.commentCount > 0 } : {}),
        ...(restrictOn && restrict && !remote && !powerpoint ? { restrict: true } : {}),
      });
      if (result?.ok && (remote || powerpoint)) {
        let exported = { bytes: result.bytes, fileName: result.fileName, extension: 'pdf', contentType: 'application/pdf' };
        if (powerpoint) {
          const { pdfToPowerPoint, PPTX_MIME } = await import('../utils/pptxExport.js');
          exported = {
            bytes: await pdfToPowerPoint(result.bytes, fileName),
            fileName: result.fileName.replace(/\.pdf$/i, '.pptx'),
            extension: 'pptx',
            contentType: PPTX_MIME,
          };
        }
        if (cloud) {
          setPending(exported);
        } else if (google) {
          await saveGoogle(exported);
        } else {
          const { deliverExportFile } = await import('../utils/exportPdfBytes.js');
          const outcome = await deliverExportFile(exported.bytes, exported.fileName, {
            extension: exported.extension,
            contentType: exported.contentType,
            title: 'Export PowerPoint',
          });
          if (outcome !== 'canceled') {
            showToast(`Exported ${exported.fileName}`, 'success');
            onClose();
          }
        }
        return;
      }
      if (result?.ok || result?.canceled) {
        if (result?.ok) onClose();
        return;
      }
      setError(failureWords('Could not export the PDF', result?.error));
    } catch (err) {
      setError(failureWords('Export failed.', err));
    } finally {
      setBusy(false);
    }
  };

  const save = async (selection, choice) => {
    if (busy) return;
    setBusy(true);
    try {
      // A sign-in that ended or a lost connection is told by the calls below.
      await ensureFreshToken?.();
      if (!choice) {
        const existing = await checkOfficeDestination(graphClient, selection);
        if (existing.exists) {
          setConflict({ selection, existing });
          return;
        }
      }
      const saved = await saveOfficeExport(graphClient, selection, pending, choice);
      const url = safeHttpsUrl(saved?.webUrl);
      showToast(`Saved ${saved?.name || selection.fileName} to ${CLOUD}.`, 'success', url ? {
        action: { label: `Open in ${CLOUD}`, onClick: () => window.open(url, '_blank', 'noopener,noreferrer') },
      } : {});
      setPending(null);
      setConflict(null);
      onClose();
    } catch (err) {
      // Changed, replaced or removed since it was looked at: look again, so
      // Overwrite never retries with a version that is gone.
      if (isMicrosoftConflict(err)) {
        const existing = await checkOfficeDestination(graphClient, selection).catch(() => null);
        if (existing) setConflict(existing.exists ? { selection, existing } : null);
      }
      showToast(microsoftProblem(err, 'The file could not be saved. Try again.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (googleAsk) return (
    <DriveConnectDialog
      provider="google"
      purpose="save"
      onClose={() => setGoogleAsk(null)}
      onDone={async () => {
        const exported = googleAsk;
        setGoogleAsk(null);
        setBusy(true);
        setError('');
        try { await saveGoogle(exported); } catch (err) { setError(failureWords('The file could not be saved.', err)); } finally { setBusy(false); }
      }}
    />
  );
  if (pending) return (
    <OneDriveFileSaveModal
      isOpen
      atRoot
      busy={busy}
      graphClient={graphClient}
      defaultFileName={pending.fileName.replace(/[<>:"/\\|?*]/g, '_')}
      extension={`.${pending.extension}`}
      title={`Save ${powerpoint ? 'PowerPoint' : 'PDF'} to ${CLOUD}`}
      onClose={() => { setPending(null); setConflict(null); }}
      onSave={save}
      taken={conflict && {
        canOverwrite: Boolean(conflict.existing.isFile && conflict.existing.eTag),
        onOverwrite: () => save(conflict.selection, { existing: conflict.existing }),
        onCopy: () => save(conflict.selection, { copy: true }),
        onBack: () => setConflict(null),
      }}
    />
  );

  return (
    <MotionPresence open>
      <div ref={overlayRef} className="pdft-overlay" style={{ background: C.scrim }} onClick={busy ? undefined : onClose}>
        <div ref={cardRef} role="dialog" aria-modal="true" aria-label={title} className="pdft-card" onClick={(e) => e.stopPropagation()}>
          <div className="pdft-head">
            <span className="xpdf-head-icon" aria-hidden="true"><Icon name="filePdf" size={16} /></span>
            <div className="pdft-title">
              <div className="pdft-h">{title}</div>
              {fileName ? <div className="pdft-sub">{fileName}</div> : null}
            </div>
            <button type="button" className="hub-icon-btn dialog-touch-pad" aria-label="Close" {...tip('Close', 'below')} onClick={onClose} disabled={busy}><Icon name="close" size={13} /></button>
          </div>
          <div className="pdft-body xpdf-body">
            {remote && (
              <div className="xpdf-section">
                <span className="xpdf-label" id="export-pdf-type">File type</span>
                <ButtonGroup
                  labelledBy="export-pdf-type"
                  fill
                  className="xpdf-modes"
                  value={driveType}
                  options={FILE_TYPES}
                  onChange={(value) => { setDriveType(value); setError(''); }}
                />
              </div>
            )}
            <div className="xpdf-section">
              <span className="xpdf-label" id="export-pdf-marks">Marks</span>
              <ButtonGroup
                labelledBy="export-pdf-marks"
                fill
                className="xpdf-modes"
                value={exportMode}
                // A slide is a picture of the page, so its marks can't stay editable.
                options={EXPORT_MARK_MODES.filter((m) => !(powerpoint && m.id === 'annotated')).map((m) => ({ value: m.id, label: m.label, ariaLabel: `${m.label}. ${m.short}` }))}
                onChange={setMode}
              />
              {/* What the chosen way looks like on the page, and what it means. */}
              <div className="xpdf-mode-detail" data-export-mode-detail={exportMode}>
                <MarkModePreview mode={exportMode} />
                <p>{powerpoint && exportMode === 'flattened' ? 'Marks are burned into the slides.' : EXPORT_MARK_MODES.find((m) => m.id === exportMode)?.short}</p>
              </div>
              {exportMode === 'annotated' && info?.onlyModule && (
                <p className="pdft-help" data-export-one-module="">
                  {`Only marks from ${info.onlyModule} go in, as on screen. For every module, exit Survey first or pick Flattened.`}
                </p>
              )}
            </div>
            <div className="xpdf-section">
              <span className="xpdf-label" id="export-pdf-pages">Pages</span>
              <div className="xpdf-pages" role="radiogroup" aria-labelledby="export-pdf-pages">
                {pageChoices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={pages === c.id}
                    aria-label={c.id === 'all' && numPages > 1 ? `All ${numPages} pages` : c.id === 'current' && info?.currentPage ? `This page (${info.currentPage})` : c.id === 'marked' && info ? `Pages with marks (${marked.length})` : c.label}
                    disabled={c.disabled}
                    className={`xpdf-page${pages === c.id ? ' is-on' : ''}`}
                    onClick={() => { setPages(c.id); setError(''); }}
                  >
                    <span className="xpdf-radio" aria-hidden="true" />
                    <span className="xpdf-page__label">{c.label}</span>
                    {c.detail ? <span className="xpdf-page__detail">{c.detail}</span> : null}
                    {c.count != null ? <span className="xpdf-page__count">{c.count}</span> : null}
                  </button>
                ))}
              </div>
              <Expander open={pages === 'custom'} className="xpdf-fold">
                <div className="xpdf-custom">
                  <input
                    className="pdft-input"
                    aria-label="Pages to export"
                    placeholder={numPages > 3 ? `Like 1-3, ${numPages}` : 'Like 1-2'}
                    value={custom}
                    ref={customInput}
                    onChange={(e) => { setCustom(e.target.value); setError(''); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !busy) run(); }}
                  />
                  <p className={`pdft-help${customCheck?.error ? ' is-error' : ''}`}>
                    {customCheck?.pages ? `${customCheck.pages.length} page${customCheck.pages.length === 1 ? '' : 's'}` : customCheck?.error || 'Pages and ranges, split by commas.'}
                  </p>
                </div>
              </Expander>
            </div>
            {showAuthors && (
              <FilterList id="authors" label="Who" rows={authors} off={offAuthors} onToggle={(id) => setOffAuthors((s) => toggleIn(s, id))} />
            )}
            {showLayers && (
              <FilterList id="layers" label="Layers" rows={layers} off={offLayers} onToggle={(id) => setOffLayers((s) => toggleIn(s, id))} />
            )}
            {!remote && !powerpoint && info?.commentCount > 0 && (
              <div className="xpdf-section">
                <div className="xpdf-pages">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={withComments}
                    className={`xpdf-page${withComments ? ' is-on' : ''}`}
                    data-export-comments-csv=""
                    onClick={() => setWithComments((on) => !on)}
                  >
                    <span className="xpdf-check" aria-hidden="true">{withComments ? <Icon name="check" size={11} /> : null}</span>
                    <span className="xpdf-page__label">Save comments as a separate CSV</span>
                    <span className="xpdf-page__count">{info.commentCount}</span>
                  </button>
                </div>
                <p className="pdft-help" data-export-comments-help="">
                  Comment threads are not drawn on the PDF. Turn this on to download them as a CSV file.
                </p>
              </div>
            )}
            {!remote && !powerpoint && restrictOn && (
              <div className="xpdf-section">
                <div className="xpdf-pages">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={restrict}
                    className={`xpdf-page${restrict ? ' is-on' : ''}`}
                    data-export-restrict=""
                    onClick={() => setRestrict((on) => !on)}
                  >
                    <span className="xpdf-check" aria-hidden="true">{restrict ? <Icon name="check" size={11} /> : null}</span>
                    <span className="xpdf-page__label">Restrict editing</span>
                  </button>
                </div>
                {restrict && <p className="pdft-help" data-export-restrict-help="">Opens without a password. Changes and new marks need the password shown after export.</p>}
              </div>
            )}
          </div>
          <div className="pdft-foot xpdf-foot">
            {busy
              ? <span className="pdft-busy" role="status"><Spinner size={14} color="currentColor" /> Preparing export…</span>
              // In the summary's place, so the window never grows for it.
              : error ? <span className="xpdf-summary is-error" role="alert">{error}</span>
              : <span className="xpdf-summary" aria-live="polite">{summary}</span>}
            <button type="button" className="hub-btn dialog-touch-pad" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad xpdf-go" onClick={run} disabled={busy || (pages === 'custom' && !customCheck?.pages)}>
              <Icon name="download" size={14} />
              <span>{cloud ? graphClient ? 'Choose destination' : 'Connect Microsoft' : google ? 'Save to Google Drive' : 'Export'}</span>
            </button>
          </div>
        </div>
      </div>
    </MotionPresence>
  );
}
