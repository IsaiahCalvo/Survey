// The open Survey Marker's Notes block and Media strip (owner 2026-10-01,
// audit §3 chunk B), shared by the phone accordion and the desktop rail. It
// replaces the phone's separate Notes screen and the desktop's 600px Note
// dialog: the note is edited in place and saved when you leave the field;
// media is uploaded to storage (surveyMediaService) and kept on the note as
// references in `note.media`. Every write goes through `onUpdateNote`, a
// functional patch of the marker's `note`, so sync, localStorage and the
// Excel row see the same marker change the old dialogs made.
import { endTypingAfterPress } from '../utils/endTypingAfterPress.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { showToast } from '../utils/toast';
import { mergeNoteEdit } from '../utils/noteMerge.js';
import { useConfirmDialog } from './dialogPrompts';
import {
  SURVEY_MEDIA_BUCKET,
  buildNoteWithMedia,
  checkSurveyMediaLimits,
  classifyMediaFile,
  notMediaMessage,
  migrateLegacyNoteMedia,
  normalizeNoteMedia,
  noteHasLegacyMedia,
  uploadSurveyMedia,
} from '../services/surveyMediaService';
import { extractWalkthruNoteText } from '../suite/walkthruNoteText.js';
import { deleteSurveyMediaOrQueue, retrySurveyMediaDeletesSoon } from '../services/surveyMediaDeleteQueue';
import { isWaitForSignalError, removeQueuedSurveyMedia, waitingFileWords } from '../services/surveyMediaUploadQueue.js';
import { keepMarkerMedia } from '../services/waitingMarkerMedia.js';
import { useWaitingMedia, withWaiting } from './useWaitingMedia.js';
import SurveyMediaStrip, { mediaKindLabel } from './SurveyMediaStrip';
import { SurveyAudioRecorderBar, SurveyMediaUploadTile, useAudioRecorder } from './SurveyMediaCapture';
import { useTooltip } from './Tooltip';
import { revealInSheet } from '../mobile/useMobileSheetMotion.js';
import { revealInOwnScroller } from '../utils/revealInOwnScroller.js';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';
import Expander from './Expander.jsx';
import './surveyMarkerNotes.css';

const SAVED_TICK_MS = 1600;
// How long after a save another screen's note may still have been made at
// the same instant, unseen.
const LOST_SAVE_MS = 10_000;
// One background migration per marker per session (audit §4: legacy base64
// photos/videos move to files once, by an editor who opens the marker).
const migrationsStarted = new Set();

const noteText = (note) => {
  if (typeof note === 'string') {
    // A note can be plain text, an object that arrived as JSON text, or TipTap JSON.
    try {
      const parsed = note.trim().startsWith('{') ? JSON.parse(note) : null;
      if (parsed && typeof parsed === 'object') {
        if (parsed.type === 'doc') return extractWalkthruNoteText(parsed);
        return typeof parsed.text === 'string' ? extractWalkthruNoteText(parsed.text) : '';
      }
    } catch { /* plain text */ }
    return note;
  }
  return typeof note?.text === 'string' ? extractWalkthruNoteText(note.text) : '';
};
// The service's errors (SurveyMediaError) carry a sentence the UI can show
// as-is - "Media storage isn't set up yet.", a size limit, no permission ...
const mediaErrorMessage = (error, fallback) => (error?.code && error?.message ? error.message : fallback);

/** The note, edited in place: grows with its text, saves when you leave it. */
function SurveyNoteField({ text, onSave, variant, autoFocus, onAutoFocused, readOnly, accessory }) {
  const tip = useTooltip();
  const [draft, setDraft] = useState(text);
  const [savedVisible, setSavedVisible] = useState(false);
  const fieldRef = useRef(null);
  const focusedRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const savedRef = useRef(text);
  savedRef.current = text;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const savedTimerRef = useRef(0);
  // The note as it stood when typing began: another screen's save meanwhile
  // is kept beside these words, not replaced by them (round 5 #15).
  const baseRef = useRef(text);

  // This screen's last save, for a few seconds: a save from another screen
  // made at the same instant can win over it (round 5 #15).
  const lastSaveRef = useRef(null);

  // Someone else's edit (or an Excel pull) lands while you are not typing.
  useEffect(() => {
    if (focusedRef.current) return;
    const last = lastSaveRef.current;
    // Our own save coming back is not someone else's.
    if (last && text !== last.mine) lastSaveRef.current = null;
    // Both screens saved at once and the other one's words won: add ours
    // back after theirs. Only the screen whose save lost sees this, so the
    // note is joined once.
    if (last && Date.now() - last.at < LOST_SAVE_MS && text !== last.mine) {
      const edit = mergeNoteEdit({ base: last.base, theirs: text, mine: last.mine });
      if (edit?.merged) {
        onSaveRef.current(edit.text);
        savedRef.current = edit.text;
        baseRef.current = edit.text;
        draftRef.current = edit.text;
        setDraft(edit.text);
        showToast('This note changed on another screen while you typed. Both are kept.', 'info');
        return;
      }
    }
    setDraft(text);
    baseRef.current = text;
  }, [text]);

  // The field keeps its own text (no `value` prop): React rewrites a value
  // textarea's default text on every key, and that ends the browser's typing
  // run, so Ctrl+Z took back one letter at a time (#2449).
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    if (el.value !== draft) el.value = draft;
    el.style.height = 'auto';
    // border-box: the height also carries the 1px border, or a one-line
    // note loses 2px to its own edge.
    const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${height}px`;
    // Phone: the field is drawn at --note-scale (surveyMarkerNotes.css), so
    // give back the layout space the scale takes off its height.
    const scale = parseFloat(getComputedStyle(el).getPropertyValue('--note-scale')) || 1;
    el.style.marginBottom = scale < 1 ? `${-height * (1 - scale)}px` : '';
  }, [draft]);

  useEffect(() => {
    if (!autoFocus || !fieldRef.current) return;
    const el = fieldRef.current;
    el.focus({ preventScroll: false });
    const end = el.value.length;
    try { el.setSelectionRange(end, end); } catch { /* not focusable yet */ }
    onAutoFocused?.();
  }, [autoFocus, onAutoFocused]);

  const commit = useCallback(() => {
    const edit = mergeNoteEdit({ base: baseRef.current, theirs: savedRef.current, mine: draftRef.current });
    if (!edit) {
      // Nothing new typed here: show the note as it is now.
      if (draftRef.current !== savedRef.current && !focusedRef.current) setDraft(savedRef.current);
      baseRef.current = savedRef.current;
      return false;
    }
    lastSaveRef.current = { base: baseRef.current, mine: edit.text, at: Date.now() };
    onSaveRef.current(edit.text);
    savedRef.current = edit.text;
    baseRef.current = edit.text;
    if (edit.merged) {
      draftRef.current = edit.text;
      setDraft(edit.text);
      showToast('This note changed on another screen while you typed. Both are kept.', 'info');
    }
    return true;
  }, []);

  // iOS WKWebView does not blur a field when you tap plain content outside
  // it, so the keyboard would stay up and the note unsaved: any press outside
  // the field ends the typing (and still does what it was aimed at, see
  // endTypingAfterPress).
  useEffect(() => {
    const onDown = (event) => {
      const el = fieldRef.current;
      if (!el || document.activeElement !== el) return;
      const target = event.target;
      if (target === el || (target?.nodeType === 1 && el.contains(target))) return;
      endTypingAfterPress(event, el);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Collapsing the marker (or the sheet) while typing still keeps the words;
  // so does leaving the app.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') commit(); };
    // A reload or a closed tab while typing keeps the words too.
    const onLeave = () => commit();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
      window.clearTimeout(savedTimerRef.current);
      commit();
    };
  }, [commit]);

  return (
    // Owner 2026-10-01 (second pass): no "Notes" heading on a row of its
    // own - the field says what it is ("Add a note…"), and the media button
    // (`accessory`, a paperclip) sits inside it at its end.
    <div className={`survey-notes survey-notes--${variant}`} data-testid="survey-notes">
      <div className={`survey-notes__box${readOnly ? ' is-readonly' : ''}`}>
        <div className="survey-notes__text">
          <textarea
            ref={fieldRef}
            className="survey-notes__field"
            aria-label="Survey Marker notes"
            placeholder={readOnly ? 'No notes' : 'Add a note\u2026'}
            rows={1}
            readOnly={readOnly}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => { focusedRef.current = true; setSavedVisible(false); }}
            onBlur={() => {
              focusedRef.current = false;
              if (commit()) {
                setSavedVisible(true);
                window.clearTimeout(savedTimerRef.current);
                savedTimerRef.current = window.setTimeout(() => setSavedVisible(false), SAVED_TICK_MS);
              }
            }}
            onKeyDown={(event) => {
              // Enter saves the note and leaves the field, the same as
              // clicking away; Shift+Enter starts a new line (tester #1716:
              // a note ended with Enter stayed unsaved and a reload lost it).
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing && !readOnly) {
                event.preventDefault();
                event.currentTarget.blur();
                return;
              }
              if (event.key === 'Escape') {
                event.stopPropagation();
                setDraft(savedRef.current);
                draftRef.current = savedRef.current;
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        {/* "Saved": for a moment after you leave the field, a green check
            takes the paperclip's place (the word is read out, and is its
            tooltip) - nothing covers the note's own words. */}
        <div className="survey-notes__aside" onPointerDown={() => setSavedVisible(false)}>
          {accessory}
          <span
            className={`survey-notes__saved${savedVisible ? ' is-visible' : ''}`}
            aria-live="polite"
            {...tip(savedVisible ? 'Saved' : undefined, 'below')}
            data-testid="survey-notes-saved"
          >
            {savedVisible ? (<><Icon name="check" size={variant === 'phone' ? 16 : 14} color="currentColor" /><span className="survey-notes__saved-word">Saved</span></>) : null}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function SurveyMarkerNotes({
  variant = 'desktop',
  note,
  markerId,
  documentId: documentIdProp,
  canEdit = true,
  onUpdateNote,
  autoFocusNote = false,
  onAutoFocused,
}) {
  // DEV only: the ?testPdf= route opens a local file with no document id;
  // headless checks name one here to exercise uploads (stripped from builds).
  const documentId = documentIdProp
    || (import.meta.env.DEV ? globalThis.__surveyMediaTestDocumentId : null)
    || null;
  const [pending, setPending] = useState([]);
  // Files waiting on this device for a signal (#1978), after the saved ones.
  const waiting = useWaitingMedia(documentId, markerId);
  // Its own confirm, portalled above the phone sheet and the media viewer
  // (the rail's shared one renders inside the rail, under the sheet).
  const [askConfirm, confirmDialogElement] = useConfirmDialog();
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  // A Photo or Signature line's media shows on its line, not here.
  const items = useMemo(() => withWaiting(normalizeNoteMedia(note || {}), waiting).filter((item) => !item.lineId), [note, waiting]);

  const saveText = useCallback((text) => {
    onUpdateNote((prev) => ({ ...prev, text }));
  }, [onUpdateNote]);

  const uploadFiles = useCallback((files, { durationMs } = {}) => {
    if (!canEdit) return;
    if (!documentId) {
      showToast('Save this document to your account before adding media.', 'warn');
      return;
    }
    files.forEach((file) => {
      const kind = classifyMediaFile(file);
      if (!kind) {
        showToast(notMediaMessage([file]), 'warn');
        return;
      }
      // Videos and audio are checked before upload; a photo is checked by the
      // service after it is scaled down.
      const limitError = kind === 'photo' ? null : checkSurveyMediaLimits({ kind, size: file.size, name: file.name });
      if (limitError) {
        showToast(limitError.message, 'warn');
        return;
      }
      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = kind === 'photo' && typeof URL !== 'undefined' ? URL.createObjectURL(file) : null;
      setPending((list) => [...list, { key, kind, name: file.name, progress: 0, previewUrl }]);
      const finish = () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        if (mountedRef.current) setPending((list) => list.filter((entry) => entry.key !== key));
      };
      uploadSurveyMedia({
        documentId,
        markerId,
        file,
        kind,
        durationMs,
        onProgress: (progress) => {
          if (!mountedRef.current) return;
          setPending((list) => list.map((entry) => (entry.key === key ? { ...entry, progress } : entry)));
        },
      }).then((ref) => {
        onUpdateNote((prev) => buildNoteWithMedia(prev, [...normalizeNoteMedia(prev), ref]), { requireExisting: true });
        finish();
        // Storage is reachable: retry any media removal that failed earlier.
        retrySurveyMediaDeletesSoon();
      }).catch(async (error) => {
        if (isWaitForSignalError(error)) {
          // #1978: no signal, or our server is down. The file waits on this device and uploads when
          // it can (SurveySpacesRail flushes the queue).
          const { onDevice } = await keepMarkerMedia({ documentId, markerId, file, kind, durationMs });
          finish();
          showToast(waitingFileWords(`"${file.name || mediaKindLabel(kind).toLowerCase()}"`, onDevice, error), onDevice ? 'info' : 'warn', onDevice ? {} : { duration: 12000 });
          return;
        }
        finish();
        console.warn('[surveyMedia] upload failed', error);
        showToast(
          mediaErrorMessage(error, `Couldn't upload "${file.name || mediaKindLabel(kind).toLowerCase()}".`),
          error?.code === 'not-set-up' || error?.code === 'too-large' ? 'warn' : 'error',
        );
      });
    });
  }, [canEdit, documentId, markerId, onUpdateNote]);

  // Escape, another Survey Marker or a closed panel ends the take and keeps it
  // (KAL-1043). It waits on this device first, so it lands on the marker even
  // when the whole document is closed (services/waitingMarkerMedia.js).
  const keepLeftTake = async (file, durationMs) => {
    if (!documentId) { showToast('Save this document to your account before adding media.', 'warn'); return; }
    try {
      await keepMarkerMedia({ documentId, markerId, file, kind: 'audio', durationMs });
      showToast('Recording saved on the Survey Marker.', 'success');
    } catch {
      uploadFiles([file], { durationMs });
    }
  };
  const recorder = useAudioRecorder({
    keepOnLeave: canEdit,
    onRecorded: (file, durationMs, { left } = {}) => (left ? keepLeftTake(file, durationMs) : uploadFiles([file], { durationMs })),
  });

  const removeItem = useCallback(async (item) => {
    const kind = mediaKindLabel(item.kind).toLowerCase();
    const confirmed = await askConfirm({ title: `Remove this ${kind}?`, message: item.queued ? 'It has not been uploaded yet, so there is no other copy.' : 'It is removed from this Survey Marker for everyone.', confirmLabel: 'Remove', danger: true });
    if (!confirmed) return;
    if (item.queued) { await removeQueuedSurveyMedia(item.queued); return; }
    // Legacy ids are positional ("legacy-photo-0"), so a legacy item must
    // also match its bytes to be the one that was on screen.
    const isTarget = (entry) => entry.id === item.id && (entry.legacyDataUrl || null) === (item.legacyDataUrl || null);
    onUpdateNote((prev) => buildNoteWithMedia(prev, normalizeNoteMedia(prev).filter((entry) => !isTarget(entry))), { requireExisting: true });
    // The stored file goes next. If storage cannot be reached its path is
    // kept and retried later (surveyMediaDeleteQueue); a file this user may
    // not remove (another editor's upload) is left for its uploader or the
    // document owner.
    if (item.path && (!item.bucket || item.bucket === SURVEY_MEDIA_BUCKET)) void deleteSurveyMediaOrQueue(item);
  }, [askConfirm, onUpdateNote]);

  // Legacy inline photos/videos: move them to storage once, in the
  // background. A failure leaves them where they are, still viewable.
  useEffect(() => {
    if (!canEdit || !documentId || !markerId || !noteHasLegacyMedia(note)) return;
    const key = `${documentId}:${markerId}`;
    if (migrationsStarted.has(key)) return;
    migrationsStarted.add(key);
    migrateLegacyNoteMedia({ documentId, markerId, note })
      .then((migrated) => {
        if (!migrated || migrated === note) return;
        // The migrated list (refs where the base64 was, anything that failed
        // still inline) plus anything uploaded meanwhile; the text as it is now.
        onUpdateNote((prev) => {
          const migratedItems = normalizeNoteMedia(migrated);
          const ids = new Set(migratedItems.map((entry) => entry.id));
          const addedMeanwhile = normalizeNoteMedia(prev).filter((entry) => entry.path && !ids.has(entry.id));
          return buildNoteWithMedia(prev, [...migratedItems, ...addedMeanwhile]);
        }, { requireExisting: true });
      })
      .catch((error) => console.warn('[surveyMedia] legacy media stays inline for now', error));
    // Once per marker: later note changes must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, documentId, markerId]);

  // Desktop: files dropped anywhere on the note block are added (the strip
  // is not drawn until there is media, so it cannot be the drop target).
  const [dragOver, setDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const dropHandlers = variant === 'desktop' && canEdit ? {
    onDragEnter: (event) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepthRef.current += 1; setDragOver(true); },
    onDragOver: (event) => { if (!hasFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; },
    onDragLeave: () => { dragDepthRef.current = Math.max(0, dragDepthRef.current - 1); if (!dragDepthRef.current) setDragOver(false); },
    onDrop: (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      dragDepthRef.current = 0;
      setDragOver(false);
      const files = Array.from(event.dataTransfer.files || []);
      if (files.length) uploadFiles(files);
    },
  } : {};
  const hasMedia = items.length > 0 || pending.length > 0;

  // The recorder's buttons and a file just added open under the note, which
  // can be the last line on screen: bring them into view.
  const notesRef = useRef(null);
  const recording = recorder.state !== 'idle';
  const adding = pending.length > 0;
  useEffect(() => {
    if (!recording && !adding) return undefined;
    const block = notesRef.current;
    const reveal = () => (variant === 'desktop' ? revealInOwnScroller(block) : revealInSheet(block));
    reveal();
    if (!recording) return undefined;
    // The recorder folds open: the rail's list follows its foot down, and the
    // phone's sheet makes room once it is whole.
    const growing = variant === 'desktop' && typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null;
    growing?.observe(block);
    const whole = setTimeout(() => { growing?.disconnect(); reveal(); }, prefersReducedMotion() ? 0 : MOTION_MS.collapse);
    return () => { growing?.disconnect(); clearTimeout(whole); };
  }, [recording, adding, variant]);

  return (
    <div
      ref={notesRef}
      className={`survey-marker-notes survey-marker-notes--${variant}${dragOver ? ' is-drag-over' : ''}`}
      data-testid="survey-marker-notes"
      {...dropHandlers}
    >
      <SurveyNoteField
        key={markerId}
        text={noteText(note)}
        onSave={saveText}
        variant={variant}
        autoFocus={autoFocusNote}
        onAutoFocused={onAutoFocused}
        readOnly={!canEdit}
        accessory={canEdit ? (
          <SurveyMediaUploadTile
            variant={variant}
            recording={recorder.state !== 'idle'}
            onFiles={uploadFiles}
            onRecordAudio={recorder.start}
          />
        ) : null}
      />
      <Expander open={recording} className="survey-marker-notes__recorder">
        <SurveyAudioRecorderBar recorder={recorder} />
      </Expander>
      {/* Thumbnails only once there is media: no empty strip, no heading. */}
      {hasMedia ? (
        <SurveyMediaStrip
          variant={variant}
          items={items}
          pending={pending}
          canRemove={canEdit}
          onRemove={removeItem}
          onDropFiles={null}
        />
      ) : null}
      {dragOver ? <div className="survey-media__drop-hint">Drop photos, videos or audio to add them</div> : null}
      {typeof document !== 'undefined'
        ? createPortal(<div className="survey-media-confirm-layer">{confirmDialogElement}</div>, document.body)
        : null}
    </div>
  );
}
