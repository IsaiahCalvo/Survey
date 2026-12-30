import { useRef } from 'react';
import Spinner from '../components/Spinner';
import Icon from '../Icons';
import { C } from '../uiPalette';
import DialogCard from '../components/DialogCard.jsx';
import { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import { PROJECT_NAME_MAX } from './projectNameRules.js';
import BusyLabel from '../components/BusyLabel';

const COLORS = C;

export default function CreateProjectModal({
  busy = false,
  // #2461: picked files are being checked; Create waits for the check.
  checking = false,
  files = [],
  name = '',
  onCancel,
  onConfirm,
  onFilesChange,
  onNameChange,
  onRemoveFile,
  open,
  error = '',
}) {
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  if (!open) return null;
  const canSubmit = !!name.trim() && !busy && !checking;

  // Design review 2026-10-27: this was its own card (an 18px title, a rule
  // under the header, 44px fields and buttons on a mouse too). It now sits on
  // the one dialog shell (DialogCard: KAL-66 focus trap, Escape cancels, not
  // while creating, the name field takes focus, focus goes back to "New
  // project") with the shared field; touch screens still get 44px targets
  // from hub.css (dialog-prompt-input, dialog-touch-pad).
  return (
    <DialogCard
      open
      title="Create project"
      ariaLabel="Create project"
      message="Add PDFs now or start with an empty project."
      onClose={onCancel}
      busy={busy}
      width={440}
      zIndex={2100}
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onCancel} className="hub-btn dialog-touch-pad">Cancel</button>
          <button type="button" disabled={!canSubmit} onClick={onConfirm} className="hub-btn hub-btn--primary dialog-touch-pad">
            {/* KAL-73: a ring while the project (and any PDFs) persist. */}
            <BusyLabel busy={busy} doing="Creating project…">Create project</BusyLabel>
          </button>
        </>
      )}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, minWidth: 0 }}>
        <label style={{ display: 'block', minWidth: 0 }}>
          <span style={DIALOG_LABEL_STYLE}>Project name</span>
          <input
            ref={inputRef}
            className="dialog-prompt-input"
            aria-label="Project name"
            value={name}
            maxLength={PROJECT_NAME_MAX}
            disabled={busy}
            onChange={(event) => onNameChange?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && canSubmit) {
                event.preventDefault();
                onConfirm?.();
              }
            }}
            style={DIALOG_FIELD_STYLE}
          />
        </label>

        {/* T7 deep test 2026-11-10: the browser's own "Choose Files / No
            file chosen" text read as a stray system control on the phone.
            The real input stays (hidden) and the app's button opens it; the
            chosen names show as the rows below. */}
        <div style={{ minWidth: 0 }}>
          <span id="create-project-files-label" style={DIALOG_LABEL_STYLE}>PDF files (optional)</span>
          <input
            ref={fileInputRef}
            data-testid="create-project-files"
            className="create-project-file-input"
            type="file"
            accept="application/pdf"
            multiple
            disabled={busy}
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              onFilesChange?.(Array.from(event.target.files || []));
              event.target.value = '';
            }}
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
          />
          <button
            type="button"
            disabled={busy || checking}
            aria-busy={checking || undefined}
            aria-labelledby="create-project-files-label create-project-files-pick"
            onClick={() => fileInputRef.current?.click()}
            className="hub-btn dialog-touch-pad"
            style={{ gap: 6 }}
          >
            {/* The spinner takes the plus's place, so the button keeps its size. */}
            {checking ? <Spinner size={13} color="currentColor" /> : <Icon name="plus" size={13} />}
            <span id="create-project-files-pick">{files.length > 0 ? 'Add more PDFs' : 'Choose PDFs'}</span>
          </button>
        </div>

        {files.length > 0 ? (
          <div aria-label="Selected PDF files" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4, minWidth: 0 }}>
            {files.map((file, index) => (
              <div key={`${file.name}-${file.size}-${index}`} style={{ minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', minHeight: 32, display: 'flex', alignItems: 'center', gap: 8, padding: '2px 4px 2px 10px', borderRadius: 'var(--radius-sm)', border: `1px solid ${COLORS.rule}`, background: COLORS.deep }}>
                <span style={{ minWidth: 0, flex: '1 1 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: COLORS.ink }}>{file.name}</span>
                <button type="button" disabled={busy} onClick={() => onRemoveFile?.(index)} className="hub-icon-btn dialog-close-touch-pad" aria-label={`Remove ${file.name}`} style={{ flexShrink: 0 }}><Icon name="close" size={13} /></button>
              </div>
            ))}
          </div>
        ) : null}
        {error ? (
          <p role="alert" style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.45, color: 'var(--danger-text)', whiteSpace: 'pre-line' }}>{error}</p>
        ) : null}
      </div>
    </DialogCard>
  );
}
