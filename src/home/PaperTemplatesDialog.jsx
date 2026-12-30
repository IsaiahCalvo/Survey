// New / Import > More: "New from template". Every paper Survey can make, in
// Drawboard PDF's groups (Notetaking, Grids and graphs, Music), each a tile
// with a small drawing of the real page. Pick one, set the name, size, pages
// and orientation, and the PDF is made in the browser (utils/blankPdf.js) and
// goes through the same upload as a dropped file, then opens. The four papers
// used most are one press in the window itself (SuiteImportModal.jsx).

import { useMemo, useRef, useState } from 'react';
import BodyPortal from '../components/BodyPortal';
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import ValueSelect from '../components/ValueSelect.jsx';
import Spinner from '../components/Spinner';
import { C } from '../uiPalette';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { readUnits } from '../utils/annotationPreferences.js';
import { isFeatureOn } from '../featureFlags.js';
import { failureWords } from '../utils/failureWords.js';
import { showToast } from '../utils/toast';
import {
  BLANK_PAGE_SIZES, MAX_BLANK_PAGES, blankPageBox, buildBlankPdf, clampBlankPages, uniqueDocumentName,
} from '../utils/blankPdf.js';
import { ChoiceRow, ORIENTATIONS } from './ChoiceRow.jsx';
import { sheetPaths } from './newImport.js';
import './paperTemplates.css';
import { PAPER_TEMPLATES, TEMPLATE_GROUPS, templateLabel, templatePreviewPaths } from './paperTemplates.js';

const defaultSizeId = () => (isFeatureOn('default-units') && readUnits() === 'metric' ? 'a4' : 'letter');

// The basic papers (utils/blankPdf.js) stand among the templates too.
const BASIC_PAPERS = [
  { id: 'lined', group: 'notes', label: 'Lined' },
  { id: 'dots', group: 'notes', label: 'Dots' },
  { id: 'grid', group: 'grids', label: 'Grid' },
];
const isBasic = (id) => BASIC_PAPERS.some((paper) => paper.id === id);
const inGroup = (group) => {
  const own = PAPER_TEMPLATES.filter((paper) => paper.group === group && paper.id !== 'blank');
  const basic = BASIC_PAPERS.filter((paper) => paper.group === group);
  return [...PAPER_TEMPLATES.filter((paper) => paper.group === group && paper.id === 'blank'), ...basic, ...own];
};
const nameFor = (id) => ({ blank: 'Blank document', lined: 'Lined paper', dots: 'Dot paper', grid: 'Grid paper' }[id] || templateLabel(id));

const PREVIEW = { width: 42, height: 54 };

export function TemplatePreview({ id }) {
  const box = isBasic(id) ? PREVIEW : blankPageBox('letter');
  const paths = useMemo(() => (isBasic(id) ? sheetPaths(id, box) : templatePreviewPaths(id, box)), [id, box]);
  return (
    <svg className="paper-template-preview" viewBox={`0 0 ${box.width} ${box.height}`} {...PREVIEW} aria-hidden="true">
      {Object.entries(paths).map(([tone, d]) => (
        <path key={tone} d={d} className={`paper-tone paper-tone--${tone}`} strokeWidth={tone === 'rule' ? 0.5 : 0.8} vectorEffect="non-scaling-stroke" fill="none" />
      ))}
    </svg>
  );
}

export default function PaperTemplatesDialog({ existingNames = [], start = null, onCreate, onClose }) {
  const phone = isPhoneLayout();
  const [templateId, setTemplateId] = useState('blank');
  const [name, setName] = useState(() => uniqueDocumentName(nameFor('blank'), existingNames));
  const [nameTouched, setNameTouched] = useState(false);
  const [sizeId, setSizeId] = useState(() => start?.sizeId || defaultSizeId());
  const [orientation, setOrientation] = useState(start?.orientation || 'portrait');
  const [pages, setPages] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Back, Cancel or Escape while the file is being made close the dialog at
  // once: the file is still made and listed, but it does not open over Home
  // a moment later (R4-C follow-up), and a slow upload never traps the dialog.
  const dismissedRef = useRef(false);
  const dismiss = () => {
    dismissedRef.current = true;
    onClose();
  };

  const pick = (id) => {
    setTemplateId(id);
    if (!nameTouched) setName(uniqueDocumentName(nameFor(id), existingNames));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const title = uniqueDocumentName(String(name).trim().replace(/\.pdf$/i, ''), existingNames);
    setBusy(true);
    setError('');
    try {
      const bytes = await buildBlankPdf({ title, sizeId, orientation, pages: clampBlankPages(pages), paper: templateId });
      await onCreate(new File([bytes], `${title}.pdf`, { type: 'application/pdf' }), { open: () => !dismissedRef.current });
      if (dismissedRef.current) showToast(`“${title}” was made. It is in your documents.`, 'success');
      else onClose();
    } catch (err) {
      console.error('[PaperTemplatesDialog] could not make the document', err);
      if (dismissedRef.current) {
        showToast(failureWords('Couldn’t make the document', err), 'error');
        return;
      }
      setError(failureWords('Couldn’t make the document', err));
      setBusy(false);
    }
  };

  const sizeOptions = BLANK_PAGE_SIZES.map((s) => ({ value: s.id, label: s.label }));

  return (
    <BodyPortal>
      <DialogCard
        as="form"
        title="New from template"
        onClose={dismiss}
        width={640}
        cardProps={{ onSubmit: submit, 'data-paper-templates-dialog': 'true' }}
        footer={(
          <>
            <button type="button" className="hub-btn dialog-touch-pad" onClick={dismiss}>Cancel</button>
            <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" disabled={busy || !name.trim()}>
              {busy ? (<><Spinner size={12} color="currentColor" />Creating…</>) : 'Create'}
            </button>
          </>
        )}
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="paper-template-groups">
            {TEMPLATE_GROUPS.map((g) => (
              <div key={g.id} role="radiogroup" aria-label={g.label}>
                <span style={DIALOG_LABEL_STYLE}>{g.label}</span>
                <div className="paper-template-tiles">
                  {inGroup(g.id).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={templateId === t.id}
                      data-paper-template={t.id}
                      // Focus starts on the paper: the names stay in view, and a phone brings up no keyboard.
                      data-autofocus={templateId === t.id ? '' : undefined}
                      disabled={busy}
                      className={`paper-template-tile${templateId === t.id ? ' is-picked' : ''}`}
                      onClick={() => pick(t.id)}
                    >
                      <TemplatePreview id={t.id} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <label>
            <span style={DIALOG_LABEL_STYLE}>Name</span>
            <input
              className="dialog-prompt-input"
              style={DIALOG_FIELD_STYLE}
              value={name}
              maxLength={120}
              disabled={busy}
              onChange={(e) => { setName(e.target.value); setNameTouched(true); }}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={DIALOG_LABEL_STYLE} aria-hidden="true">Page size</span>
              {phone ? (
                <select
                  aria-label="Page size"
                  className="dialog-prompt-input phone-pick"
                  style={DIALOG_FIELD_STYLE}
                  value={sizeId}
                  disabled={busy}
                  onChange={(e) => setSizeId(e.target.value)}
                >
                  {sizeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <ValueSelect label="Page size" value={sizeId} options={sizeOptions} disabled={busy} onChange={setSizeId} />
              )}
            </div>
            <label style={{ width: 84, flex: 'none' }}>
              <span style={DIALOG_LABEL_STYLE}>Pages</span>
              <input
                className="dialog-prompt-input"
                style={DIALOG_FIELD_STYLE}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_BLANK_PAGES}
                value={pages}
                disabled={busy}
                onChange={(e) => setPages(e.target.value)}
                onBlur={() => setPages(String(clampBlankPages(pages)))}
              />
            </label>
          </div>
          <ChoiceRow label="Orientation" options={ORIENTATIONS} value={orientation} onChange={setOrientation} disabled={busy} />
          {error ? <p role="alert" style={{ margin: 0, color: C.dangerText, fontSize: 12 }}>{error}</p> : null}
        </div>
      </DialogCard>
    </BodyPortal>
  );
}
