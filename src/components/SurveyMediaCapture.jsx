// Survey media capture (owner 2026-10-01, audit §4): ONE "Upload media" tile
// that opens a menu - Take photo, Record video, Record audio, Choose files -
// plus the in-app audio recorder. iOS has no audio option for <input capture>,
// so audio is recorded here with getUserMedia + MediaRecorder.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { watchLightPopover } from './dismissRules';
import { useMenuFocus } from '../hooks/useMenuFocus.js';
import { showToast } from '../utils/toast';
import { useTooltip } from './Tooltip';
import './SurveyAudioRecorderBar.css';

const isIOS = () => {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent || '')
    || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
};

/** The recording format: AAC in MP4 on iOS (WebKit records nothing else),
 *  Opus in WebM in Chrome and Electron. */
export function pickAudioRecordingMime(win = typeof window !== 'undefined' ? window : null) {
  const Recorder = win?.MediaRecorder;
  if (!Recorder) return '';
  const order = isIOS()
    ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return order.find((type) => {
    try { return Recorder.isTypeSupported?.(type); } catch { return false; }
  }) || '';
}

export const formatMediaDuration = (ms) => {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
};

const recordingFileName = (mime) => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
  return `Audio ${stamp}.${mime.startsWith('audio/mp4') ? 'm4a' : 'webm'}`;
};

// A shorter take, left behind when its panel closes, was a slip.
const KEPT_TAKE_MS = 1000;

// The device's main pointer is a finger.
const isPhoneOrTablet = () => Boolean(window.matchMedia?.('(pointer: coarse), (hover: none)')?.matches);

// How long a take has recorded, its pauses left out.
const takenMs = ({ startedAt, pausedAt, pausedMs }) => (startedAt ? (pausedAt || Date.now()) - startedAt - pausedMs : 0);

/**
 * The in-app recorder. `onRecorded(file, durationMs)` gets the finished clip;
 * cancel() discards it. pause() holds the take and resume() goes on with it:
 * the time between is in neither the clip nor `elapsedMs`. The microphone is released on stop, cancel and unmount.
 * keepOnLeave: closing the panel ends the take and keeps it (one second or
 * more), as `onRecorded(file, durationMs, { left: true })`.
 */
// onStream(stream | null): the open mic while recording, then null (the
// Survey agent's mic pulses with it).
// bitsPerSecond: an optional bitrate (the Audio note tool keeps clips small).
export function useAudioRecorder({ onRecorded, onStream = null, bitsPerSecond = 0, keepOnLeave = false }) {
  const [state, setState] = useState('idle'); // 'idle' | 'starting' | 'recording' | 'paused'
  const [elapsedMs, setElapsedMs] = useState(0);
  const sessionRef = useRef(null);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;
  const onStreamRef = useRef(onStream);
  onStreamRef.current = onStream;
  const keepOnLeaveRef = useRef(keepOnLeave);
  keepOnLeaveRef.current = keepOnLeave;

  const release = useCallback((session) => {
    if (!session) return;
    window.clearInterval(session.timer);
    if (session.streamShown) { session.streamShown = false; onStreamRef.current?.(null); }
    session.stream?.getTracks?.().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
  }, []);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (session?.recorder && session.recorder.state !== 'inactive') {
      try { session.recorder.stop(); }
      catch { session.recorder.onerror(); }
    }
  }, []);

  const start = useCallback(async () => {
    if (sessionRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') {
      showToast('This device cannot record audio here.', 'warn');
      return;
    }
    const session = { cancelled: false, chunks: [], startedAt: 0, pausedAt: 0, pausedMs: 0, timer: 0, stream: null, recorder: null };
    sessionRef.current = session;
    setState('starting');
    setElapsedMs(0);
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      // A previous permission prompt can close after the next take has begun.
      if (session.cancelled || sessionRef.current !== session) return;
      sessionRef.current = null;
      setState('idle');
      const blocked = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
      showToast(blocked
        ? 'Microphone access is off. Allow it for Survey in Settings to record audio.'
        : 'Could not start the microphone.', 'warn');
      return;
    }
    if (session.cancelled) { release(session); return; }
    const mimeType = pickAudioRecordingMime();
    let recorder;
    try {
      const options = {
        ...(mimeType ? { mimeType } : {}),
        ...(bitsPerSecond > 0 ? { audioBitsPerSecond: bitsPerSecond } : {}),
      };
      recorder = new window.MediaRecorder(session.stream, Object.keys(options).length ? options : undefined);
    } catch {
      release(session);
      sessionRef.current = null;
      setState('idle');
      showToast('This device cannot record audio here.', 'warn');
      return;
    }
    session.recorder = recorder;
    recorder.ondataavailable = (event) => { if (event.data?.size) session.chunks.push(event.data); };
    const finish = () => {
      if (session.finished) return;
      session.finished = true;
      // A mic cut off by a call ends the recorder too, before its own event.
      if (session.stream?.getTracks?.().some((track) => track.readyState === 'ended')) session.interrupted = true;
      const durationMs = takenMs(session);
      release(session);
      if (sessionRef.current !== session) return;
      sessionRef.current = null;
      setState('idle');
      if (session.cancelled || !session.chunks.length) return;
      // The bucket allows plain media types: drop the codecs parameter.
      const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
      const file = new File(session.chunks, recordingFileName(type), { type });
      onRecordedRef.current?.(file, durationMs, { left: session.left === true });
      if (session.interrupted) showToast('Recording stopped. The part you recorded is kept.', 'info');
    };
    recorder.onstop = finish;
    // #2259: a phone call takes the mic, or the app goes to the background.
    // The take ends there and is kept, and the person is told.
    session.stream.getTracks?.().forEach((track) => {
      track.addEventListener?.('ended', () => {
        if (session.finished || session.cancelled || sessionRef.current !== session) return;
        session.interrupted = true;
        stop();
      });
    });
    session.startedAt = Date.now();
    recorder.onerror = () => {
      if (sessionRef.current !== session) return;
      if (session.chunks.length) { session.interrupted = true; finish(); return; }
      session.cancelled = true;
      sessionRef.current = null;
      release(session);
      setState('idle');
      showToast('Could not record audio. Try again.', 'warn');
    };
    try { recorder.start(1000); }
    catch { recorder.onerror(); return; }
    session.streamShown = true;
    onStreamRef.current?.(session.stream);
    session.timer = window.setInterval(() => setElapsedMs(takenMs(session)), 250);
    setState('recording');
  }, [release, stop, bitsPerSecond]);

  const pause = useCallback(() => {
    const session = sessionRef.current;
    if (session?.recorder?.state !== 'recording') return;
    try { session.recorder.pause(); }
    catch { return; }
    session.pausedAt = Date.now();
    setElapsedMs(takenMs(session));
    setState('paused');
  }, []);

  const resume = useCallback(() => {
    const session = sessionRef.current;
    if (session?.recorder?.state !== 'paused') return;
    try { session.recorder.resume(); }
    catch { return; }
    session.pausedMs += Date.now() - session.pausedAt;
    session.pausedAt = 0;
    setState('recording');
  }, []);

  // A phone freezes or mutes a page put in the background: end the take there
  // rather than run a timer over silence. A computer keeps recording.
  useEffect(() => {
    if ((state !== 'recording' && state !== 'paused') || !isPhoneOrTablet()) return undefined;
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || !sessionRef.current) return;
      sessionRef.current.interrupted = true;
      stop();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [state, stop]);

  const cancel = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    session.cancelled = true;
    sessionRef.current = null;
    try { if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop(); }
    catch { /* The tracks are released below even if Stop failed. */ }
    release(session);
    setState('idle');
  }, [release]);

  useEffect(() => () => {
    const session = sessionRef.current;
    if (!session) return;
    if (keepOnLeaveRef.current && takenMs(session) >= KEPT_TAKE_MS) {
      session.left = true;
      stop(); // its own `finish` hands the take over
      return;
    }
    session.cancelled = true;
    sessionRef.current = null;
    try { if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop(); } catch { /* ignore */ }
    release(session);
  }, [release, stop]);

  return { state, elapsedMs, start, pause, resume, stop, cancel };
}

/** The recorder: a red dot, the clock and Cancel, over Pause and End recording,
 * the same two as a walk's recording in Walkthru. A window that has its own
 * Cancel (New audio note) takes `ownCancel={false}`: one Cancel. A bar that
 * folds shut keeps what it last showed until it is gone. */
export function SurveyAudioRecorderBar({ recorder, ownCancel = true }) {
  const lastRef = useRef(null);
  if (recorder.state !== 'idle') lastRef.current = { state: recorder.state, elapsedMs: recorder.elapsedMs };
  const shown = lastRef.current;
  if (!shown) return null;
  const paused = shown.state === 'paused';
  const starting = shown.state === 'starting';
  return (
    <div className="survey-media-recorder" role="group" aria-label="Recording audio" data-testid="survey-media-recorder" data-state={shown.state}>
      <div className="survey-media-recorder__line">
        <span className={`survey-media-recorder__dot${shown.state === 'recording' ? ' is-live' : ''}`} aria-hidden="true" />
        <span className="survey-media-recorder__time" aria-live="off">{formatMediaDuration(shown.elapsedMs)}</span>
        <span className="survey-media-recorder__label" role="status">{starting ? 'Starting microphone' : paused ? 'Paused' : 'Recording'}</span>
        {ownCancel && <button type="button" className="hub-btn hub-btn--tertiary survey-media-recorder__cancel" onClick={recorder.cancel}>Cancel</button>}
      </div>
      <div className="survey-media-recorder__actions">
        <button type="button" className="hub-btn survey-media-recorder__pause" disabled={starting} onClick={paused ? recorder.resume : recorder.pause}>
          <Icon name={paused ? 'play' : 'pause'} size={18} color="currentColor" />
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="hub-btn hub-btn--primary is-danger survey-media-recorder__stop" disabled={starting} onClick={recorder.stop}>
          <Icon name="stop" size={18} color="currentColor" />
          End recording
        </button>
      </div>
    </div>
  );
}

/**
 * The note field's media button (a paperclip) and its menu. Phone: an action sheet from the
 * bottom of the screen. Desktop: a small menu under the tile, without the
 * camera items (a desktop browser opens a file picker for them anyway).
 */
export function SurveyMediaUploadTile({ variant, disabled, onFiles, onRecordAudio, recording }) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState(null);
  const tileRef = useRef(null);
  const menuRef = useRef(null);
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const filesRef = useRef(null);
  const isPhone = variant === 'phone';

  // KAL-66: keyboard focus goes into this menu as it opens, Up/Down move,
  // and focus returns to its button when it closes (mouse/touch unchanged).
  useMenuFocus(menuRef, open);
  useEffect(() => {
    if (!open) return undefined;
    return watchLightPopover({
      contains: (target) => Boolean(menuRef.current?.contains(target) || tileRef.current?.contains(target)),
      close: () => setOpen(false),
    });
  }, [open]);

  useLayoutEffect(() => {
    if (!open || isPhone || !tileRef.current) return;
    const rect = tileRef.current.getBoundingClientRect();
    const menuHeight = 72;
    const below = rect.bottom + 6 + menuHeight <= window.innerHeight;
    setMenuPos({
      left: Math.max(8, Math.min(rect.right - 200, window.innerWidth - 208)),
      top: below ? rect.bottom + 6 : Math.max(8, rect.top - 6 - menuHeight),
    });
  }, [open, isPhone]);

  const pick = (input) => {
    setOpen(false);
    // Synchronously, inside the tap: iOS only opens a picker from a gesture.
    input?.click();
  };
  const handleChange = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length) onFiles(files);
  };

  const items = [
    isPhone && { key: 'photo', icon: 'camera', label: 'Take photo', run: () => pick(photoRef.current) },
    isPhone && { key: 'video', icon: 'video', label: 'Record video', run: () => pick(videoRef.current) },
    { key: 'audio', icon: 'mic', label: 'Record audio', run: () => { setOpen(false); onRecordAudio(); }, disabled: recording },
    { key: 'files', icon: 'upload', label: 'Choose files', run: () => pick(filesRef.current) },
  ].filter(Boolean);

  const menu = open && typeof document !== 'undefined' ? createPortal(
    isPhone ? (
      <div className="survey-media-sheet-root">
        <div className="survey-media-sheet-backdrop" onClick={() => setOpen(false)} />
        <div ref={menuRef} className="survey-media-sheet" role="menu" aria-label="Upload media">
          <div className="survey-media-sheet__group">
            {items.map((item) => (
              <button key={item.key} type="button" role="menuitem" disabled={item.disabled} onClick={item.run}>
                <Icon name={item.icon} size={20} color="currentColor" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="survey-media-sheet__cancel" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </div>
    ) : (
      <div
        ref={menuRef}
        className="survey-media-menu"
        role="menu"
        aria-label="Upload media"
        style={menuPos ? { left: menuPos.left, top: menuPos.top } : { visibility: 'hidden' }}
      >
        {items.map((item) => (
          <button key={item.key} type="button" role="menuitem" disabled={item.disabled} onClick={item.run}>
            <Icon name={item.icon} size={15} color="currentColor" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    ),
    document.body,
  ) : null;

  return (
    <>
      {/* Owner 2026-10-01 (second pass: "the Add Media looks weird"): the
          media button is a paperclip glyph INSIDE the note field, at its end -
          no "+ Media" pill on a line of its own. Same menu as before. */}
      <button
        ref={tileRef}
        type="button"
        className="survey-notes__media-btn"
        aria-label="Add photo, video or audio"
        {...tip('Add photo, video or audio', 'below')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="paperclip" size={isPhone ? 18 : 15} color="currentColor" />
      </button>
      <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden onChange={handleChange} />
      <input ref={videoRef} type="file" accept="video/*" capture="environment" hidden onChange={handleChange} />
      <input ref={filesRef} type="file" accept="image/*,video/*,audio/*" multiple hidden onChange={handleChange} />
      {menu}
    </>
  );
}
