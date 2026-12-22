/**
 * DuplicateUploadModal.jsx — the two ASK halves of the duplicate-upload flow
 * (decision 6, DECISION-BATCH-2026-07-07; KAL-277 + KAL-290).
 *
 * mode="version": the incoming file shares a name with an existing document but
 * the contents differ. Choices: open the existing document, or upload the new
 * file as a new version (its marks are brought across to the same spots and
 * the old copy is archived).
 *
 * mode="alias": the incoming bytes matched an existing document stored under a
 * different name. The document is reused either way; the only question is
 * whether to also keep the new name as an alias.
 *
 * mode="sheet" (Nightly flag 'sheet-revisions'): a different file name, but
 * its title block (or name) reads the same sheet number as an open document.
 * Choices: keep it as its own document, or upload it as that sheet's new
 * version. `sheet` = { label, revision, existingRevision }.
 *
 * onResolve(choice) fires with 'open-existing' | 'new-version' | 'add-alias' |
 * 'skip-alias' | 'keep-both'; onClose() means the user backed out (Escape/backdrop) — for
 * mode="version" the caller cancels the upload, for mode="alias" the caller
 * treats it like 'skip-alias'. This component just reports.
 */
import DialogCard from './DialogCard.jsx';
import { Z_INDEX } from '../theme';

const DuplicateUploadModal = ({
  isOpen,
  mode, // 'version' | 'alias' | 'sheet'
  incomingName = '',
  existingName = '',
  // version mode only: true when the existing doc's hash provably differs;
  // false for legacy rows with no hash yet (we can't claim "different").
  contentsKnownDifferent = true,
  sheet = null,
  // alias mode only: false when the file went into a project, which stays on
  // screen, so the document is not opened (#2450).
  willOpen = true,
  onResolve,
  onClose,
}) => {
  if (!isOpen) return null;

  const isVersion = mode === 'version';
  const isSheet = mode === 'sheet';
  const sheetLabel = sheet?.label || '';
  const revText = (rev) => (rev ? `, revision ${rev}` : '');
  // Both read the same revision: this is not a newer issue of the sheet, so
  // keeping it as its own file is the safe default.
  const sameRevision = isSheet && !!sheet?.revision && !!sheet?.existingRevision
    && String(sheet.revision).toUpperCase() === String(sheet.existingRevision).toUpperCase();
  const title = isSheet
    ? (sameRevision ? `You already have sheet ${sheetLabel}` : `New revision of sheet ${sheetLabel}?`)
    : (isVersion ? 'You already have this file name' : 'You already have this file');
  const body = isSheet
    ? `“${incomingName}” reads as sheet ${sheetLabel}${revText(sheet?.revision)}. “${existingName}” is the same sheet${revText(sheet?.existingRevision)}.`
    : isVersion
    ? (contentsKnownDifferent
      ? `A document named “${existingName}” already exists here, but its contents are different from the file you picked.`
      : `A document named “${existingName}” already exists here. It was added before content checking, so we can’t tell whether your file matches it.`)
    : `The file you picked is identical to “${existingName}”, so ${willOpen ? 'that document will be opened' : 'Survey keeps one copy'}. Keep “${incomingName}” as an extra name for it?`;
  const actions = isSheet
    ? [
        { id: 'keep-both', label: 'Keep as its own file', primary: sameRevision },
        { id: 'new-version', label: 'Upload as new version', primary: !sameRevision },
      ]
    : isVersion
    ? [
        // When we can't prove the contents differ, opening the existing copy
        // is the safe default action.
        { id: 'open-existing', label: 'Open existing', primary: !contentsKnownDifferent },
        { id: 'new-version', label: 'Upload as new version', primary: contentsKnownDifferent },
      ]
    : [
        { id: 'skip-alias', label: 'No thanks', primary: false },
        { id: 'add-alias', label: 'Keep both names', primary: true },
      ];

  // The app's one dialog shell. The safe default action takes the first focus.
  return (
    <DialogCard
      title={title}
      message={body}
      onClose={onClose}
      width={440}
      // Over an open document the home (and so this card) is inert; at the
      // screen root it still takes clicks (round 4 audit, r4d #1).
      atRoot
      zIndex={Z_INDEX.modalOverlay}
      footer={actions.map((a) => (
        <button
          key={a.id}
          type="button"
          data-autofocus={a.primary ? '' : undefined}
          className={a.primary ? 'hub-btn hub-btn--primary dialog-touch-pad' : 'hub-btn dialog-touch-pad'}
          onClick={() => onResolve?.(a.id)}
        >
          {a.label}
        </button>
      ))}
    >
      {isVersion ? 'A new version brings your marks across to the same spots. The old copy moves out of your active list.' : null}
      {isSheet ? 'Upload as new version brings your marks across to the same spots and moves the old copy out of your active list. Keep as its own file leaves both.' : null}
    </DialogCard>
  );
};

export default DuplicateUploadModal;
