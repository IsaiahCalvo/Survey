/* Nightly 'audio-note': Drawboard's Insert > Audio note.
 *   - Audio note in the Text group (AUDIO_NOTE_OPEN_EVENT) opens "New audio
 *     note": Record (the same recorder as Survey Marker notes, kept small) or
 *     Choose file, listen back, then Insert pins a speaker badge mid-page in
 *     view (one save, one Undo step, picked). Clips stop at 2 minutes.
 *   - Play on the picked bar (AUDIO_NOTE_PLAY_EVENT) plays the picked note;
 *     the button reads Stop while it plays, and stops it. Someone who can
 *     only look has no bar: a tap on the badge itself plays and stops it.
 * The mark and its rules: utils/audioNote.js. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import DialogCard from './DialogCard.jsx';
import Icon from '../Icons';
import { SurveyAudioRecorderBar, useAudioRecorder } from './SurveyMediaCapture.jsx';
import { placeLibraryItem } from '../markLibrary/markLibraryPlacement.js';
import { showToast } from '../utils/toast';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import AudioNoteSheet from '../mobile/AudioNoteSheet.jsx';
import {
  AUDIO_NOTE_BADGE_SVG,
  AUDIO_NOTE_BITRATE,
  AUDIO_NOTE_MAX_MS,
  AUDIO_NOTE_OPEN_EVENT,
  AUDIO_NOTE_PLAY_EVENT,
  audioNoteItem,
  audioNoteProblem,
  formatAudioDuration,
  setPlayingAudioNote,
} from '../utils/audioNote.js';
import './AudioNoteHost.css';

const readAsDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error || new Error('read failed'));
  reader.readAsDataURL(blob);
});

let badgeCache = null;
async function badgePng() {
  if (badgeCache) return badgeCache;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(AUDIO_NOTE_BADGE_SVG)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  canvas.getContext('2d').drawImage(img, 0, 0, 96, 96);
  badgeCache = canvas.toDataURL('image/png');
  return badgeCache;
}

// A clip's length, read from the file when the recorder did not time it.
const clipDuration = (src) => new Promise((resolve) => {
  const audio = new Audio();
  const timer = setTimeout(() => done(0), 3000);
  const done = (ms) => {
    clearTimeout(timer);
    audio.onloadedmetadata = audio.onerror = null;
    audio.src = '';
    resolve(ms);
  };
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0);
  audio.onerror = () => done(0);
  audio.src = src;
});

export function AudioNoteDialog({ open, onSubmit, onCancel }) {
  const [clip, setClip] = useState(null); // { src, durationMs, name }
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const readId = useRef(0);
  const [reading, setReading] = useState(false);
  const phone = usePhoneLayout();
  const [stream, setStream] = useState(null); // what the phone's bars listen to
  const take = useCallback(async (blob, durationMs, name) => {
    const id = ++readId.current;
    setClip(null);
    setError('');
    setReading(true);
    try {
      const src = await readAsDataUrl(blob);
      if (id !== readId.current) return;
      const ms = durationMs || await clipDuration(src);
      if (id !== readId.current) return;
      const problem = audioNoteProblem({ src, durationMs: ms });
      if (problem) { setError(problem); return; }
      setError('');
      setClip({ src, durationMs: ms, name: name || 'Audio note' });
    } catch {
      if (id === readId.current) setError('That clip could not be read.');
    } finally {
      if (id === readId.current) setReading(false);
    }
  }, []);
  const recorder = useAudioRecorder({
    bitsPerSecond: AUDIO_NOTE_BITRATE,
    onRecorded: (file, durationMs) => take(file, durationMs, 'Audio note'),
    onStream: phone ? setStream : null,
  });
  const { state: recState, elapsedMs, stop: stopRec, cancel: cancelRec } = recorder;
  // Clips stop at the cap on their own.
  useEffect(() => {
    if (recState === 'recording' && elapsedMs >= AUDIO_NOTE_MAX_MS) stopRec();
  }, [recState, elapsedMs, stopRec]);
  useLayoutEffect(() => {
    if (open) return () => { readId.current += 1; };
    setReading(false);
    setClip(null);
    setError('');
    cancelRec();
  }, [open, cancelRec]);
  const recording = recState !== 'idle';
  const takeFile = (file) => take(file, 0, file.name.replace(/\.[^.]+$/, ''));
  if (phone) {
    return (
      <AudioNoteSheet
        open={open}
        clip={clip}
        recorder={recorder}
        stream={stream}
        reading={reading}
        error={error}
        onError={setError}
        onRecord={() => { setError(''); recorder.start(); }}
        onFile={takeFile}
        onSubmit={() => clip && onSubmit?.(clip)}
        onClose={onCancel}
      />
    );
  }
  return (
    <DialogCard
      open={open}
      title="New audio note"
      ariaLabel="New audio note"
      // Escape, the X or a press outside ends a recording and keeps it here;
      // the Cancel button throws it away (KAL-1043).
      onClose={recState === 'recording' || recState === 'paused' ? stopRec : onCancel}
      width={380}
      zIndex={1400}
      cardProps={{ 'data-audio-note-dialog': 'create' }}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="hub-btn hub-btn--primary dialog-touch-pad"
            data-audio-note-submit=""
            disabled={!clip || recording || reading}
            onClick={() => clip && onSubmit?.(clip)}
          >
            Insert
          </button>
        </>
      )}
    >
      {/* One height for ready, recording and recorded: the window never jumps. */}
      <div className="audio-note-dialog__body">
      {recording ? (
        <SurveyAudioRecorderBar recorder={recorder} ownCancel={false} />
      ) : (
        <div className="audio-note-dialog__actions">
          <button type="button" className="hub-btn dialog-touch-pad" data-audio-note-record="" disabled={reading} onClick={() => { setError(''); recorder.start(); }}>
            <Icon name="mic" size={16} color="currentColor" />
            <span>{clip ? 'Record again' : 'Record'}</span>
          </button>
          <button type="button" className="hub-btn dialog-touch-pad" data-audio-note-file="" onClick={() => fileRef.current?.click()}>
            <Icon name="paperclip" size={16} color="currentColor" />
            <span>Choose file</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            hidden
            data-audio-note-file-input=""
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) takeFile(file);
            }}
          />
        </div>
      )}
      {clip && !recording && (
        <div className="audio-note-dialog__clip" data-audio-note-clip="">
          {/* Plays only when the person presses play. */}
          <audio controls preload="metadata" src={clip.src} />
          <span className="audio-note-dialog__length">{formatAudioDuration(clip.durationMs)}</span>
        </div>
      )}
      {reading && <p role="status" className="audio-note-dialog__hint">Reading audio…</p>}
      {!clip && !recording && !error && !reading && (
        <p className="audio-note-dialog__hint">Record up to 2 minutes, or choose an audio file.</p>
      )}
      {error && <div role="alert" className="audio-note-dialog__error">{error}</div>}
      </div>
    </DialogCard>
  );
}

export default function AudioNoteHost({
  isActive = true,
  readOnly = false,
  selectedAudio = null, // { id, src, durationMs, name } for the one picked audio note
}) {
  const [open, setOpen] = useState(false);
  const playingRef = useRef(null); // { id, audio }
  const stopPlaying = useCallback(() => {
    const playing = playingRef.current;
    playingRef.current = null;
    setPlayingAudioNote(null);
    if (playing) { try { playing.audio.pause(); playing.audio.src = ''; } catch { /* gone */ } }
  }, []);
  useEffect(() => {
    if (isActive) return;
    setOpen(false);
    stopPlaying();
  }, [isActive, stopPlaying]);
  useEffect(() => stopPlaying, [stopPlaying]);
  useEffect(() => {
    if (!isActive) return undefined;
    const onOpen = () => { if (!readOnly) setOpen(true); };
    window.addEventListener(AUDIO_NOTE_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(AUDIO_NOTE_OPEN_EVENT, onOpen);
  }, [isActive, readOnly]);

  const selectedRef = useRef(selectedAudio);
  selectedRef.current = selectedAudio;
  useEffect(() => {
    if (!isActive) return undefined;
    const onPlay = (event) => {
      const picked = event.detail || selectedRef.current; // a view-only tap names its note
      if (!picked) return;
      const same = playingRef.current?.id === picked.id;
      stopPlaying();
      if (same) return; // a second press stops it
      const audio = new Audio(picked.src);
      playingRef.current = { id: picked.id, audio };
      setPlayingAudioNote(picked.id);
      const over = () => {
        if (playingRef.current?.audio !== audio) return false;
        playingRef.current = null;
        setPlayingAudioNote(null);
        return true;
      };
      audio.onended = over;
      // A headset or the phone's own controls can pause it.
      audio.onpause = over;
      audio.play().catch(() => {
        if (!over()) return; // stopped before it began
        showToast('This audio note could not be played here.', 'warn');
      });
    };
    window.addEventListener(AUDIO_NOTE_PLAY_EVENT, onPlay);
    return () => window.removeEventListener(AUDIO_NOTE_PLAY_EVENT, onPlay);
  }, [isActive, stopPlaying]);

  // Placement is global to the active viewer. A different tab must never
  // receive this clip while the badge image is still being decoded.
  const placement = useRef(0);
  useLayoutEffect(() => {
    if (readOnly) setOpen(false);
    return () => { placement.current += 1; };
  }, [isActive, readOnly]);
  const submit = useCallback(async (clip) => {
    if (!isActive || readOnly) return;
    const id = ++placement.current;
    setOpen(false);
    try {
      const badgeSrc = await badgePng();
      if (id !== placement.current) return;
      const item = audioNoteItem({ badgeSrc, ...clip });
      if (!item || !placeLibraryItem(item, { center: true })) showToast('The audio note could not be placed.', 'error');
    } catch {
      if (id === placement.current) showToast('The audio note could not be placed.', 'error');
    }
  }, [isActive, readOnly]);

  return <AudioNoteDialog open={open} onSubmit={submit} onCancel={() => setOpen(false)} />;
}
