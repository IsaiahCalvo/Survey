/* The phone's Audio note drawer (KAL-1064). The clip, the recorder and their
   rules are AudioNoteDialog's, the computer's card. The bars are the sound
   itself: what the microphone hears, then the clip. Every state has the same
   two lines and the same buttons' places, so nothing in the drawer moves. */
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import { getMicLevel, startStreamMeter } from '../utils/micLevel.js';
import { AUDIO_BARS, clipBars } from '../utils/audioBars.js';
import { AUDIO_NOTE_MAX_MS, formatAudioDuration } from '../utils/audioNote.js';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetActions, SheetButton, SheetSay } from './SheetForm.jsx';
import './AudioNoteSheet.css';

const STILL = Array(AUDIO_BARS).fill(0);
const LIVE_STEP_MS = 90;

function Bars({ bars, played, live }) {
  return (
    <div className="mobile-tool-sheet__preview audio-sheet__bars" aria-hidden="true" data-live={live ? '' : undefined}>
      <svg viewBox="0 5 345 86" preserveAspectRatio="xMidYMid meet">
        {bars.map((level, i) => (
          <rect
            key={i}
            x={12 + i * 5.8}
            y="23"
            width="3"
            height="50"
            data-on={level > 0 && i / AUDIO_BARS < played ? '' : undefined}
            style={{ transform: `scaleY(${(0.06 + level * 0.94).toFixed(3)})` }}
          />
        ))}
      </svg>
    </div>
  );
}

/** What the microphone hears: the newest sound comes in at the right. While the
 *  take is paused they stand still. */
function useLiveBars(stream, held) {
  const [bars, setBars] = useState(STILL);
  const heldRef = useRef(held);
  heldRef.current = held;
  useEffect(() => {
    if (!stream) return undefined;
    setBars(STILL);
    const meter = startStreamMeter(stream);
    const timer = setInterval(() => {
      if (!heldRef.current) setBars((list) => [...list.slice(1), getMicLevel()]);
    }, LIVE_STEP_MS);
    return () => { clearInterval(timer); meter.stop(); };
  }, [stream]);
  return bars;
}

function useClipBars(src) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!src) return undefined;
    let gone = false;
    // A clip the phone can play but not read still shows it is there.
    void clipBars(src).then((bars) => { if (!gone) setFound({ src, bars: bars || STILL.map(() => 0.3) }); });
    return () => { gone = true; };
  }, [src]);
  return src && found?.src === src ? found.bars : STILL;
}

/** Plays the clip in the drawer. `at` is how far it has got, 0 to 1. */
function useClipPlayer(clip, onFail) {
  const [at, setAt] = useState(null);
  const audioRef = useRef(null);
  const stop = useCallback(() => {
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) { audio.onended = audio.onpause = null; audio.pause(); }
    setAt(null);
  }, []);
  useEffect(() => stop, [clip, stop]);
  useEffect(() => {
    if (at === null) return undefined;
    const timer = setInterval(() => {
      const audio = audioRef.current;
      if (audio) setAt(Math.min(1, (audio.currentTime * 1000) / Math.max(1, clip?.durationMs || 0)));
    }, 80);
    return () => clearInterval(timer);
  }, [at === null, clip]);
  const toggle = () => {
    if (audioRef.current) { stop(); return; }
    const audio = new Audio(clip.src);
    audioRef.current = audio;
    // A headset or the phone's own controls can pause it.
    audio.onended = audio.onpause = stop;
    setAt(0);
    audio.play().catch(() => { if (audioRef.current === audio) { stop(); onFail(); } });
  };
  return { at, toggle, stop };
}

export default function AudioNoteSheet({ open, clip, recorder, stream, reading, error, onError, onRecord, onFile, onSubmit, onClose }) {
  const fileRef = useRef(null);
  const paused = recorder.state === 'paused';
  const recording = recorder.state === 'recording' || paused;
  const busy = recorder.state !== 'idle';
  const liveBars = useLiveBars(stream, paused);
  const heard = useClipBars(clip?.src);
  const player = useClipPlayer(clip, () => onError('This clip could not be played here.'));
  const playing = player.at !== null;
  const length = formatAudioDuration(clip?.durationMs);
  let words = 'Record up to 2 minutes, or choose an audio file.';
  if (recording) words = `${paused ? 'Paused at ' : ''}${formatAudioDuration(recorder.elapsedMs)} of ${formatAudioDuration(AUDIO_NOTE_MAX_MS)}`;
  else if (busy) words = 'Starting microphone…';
  else if (reading) words = 'Reading audio…';
  else if (error) words = error;
  else if (clip) words = playing ? `${formatAudioDuration(player.at * clip.durationMs)} of ${length}` : length;
  return (
    <PhoneSheet
      open={open}
      onClose={onClose}
      // A tap beside it ends a recording and keeps it here (KAL-1043).
      locked={recording ? recorder.stop : false}
      title="Audio note"
      label="New audio note"
      data-audio-note-dialog="create"
    >
      <div className="sheet-form">
        <Bars live={Boolean(stream)} bars={stream ? liveBars : heard} played={stream || !playing ? 1 : player.at} />
        <SheetSay
          key={error && !busy && !reading ? 'error' : 'say'}
          role={error && !busy && !reading ? 'alert' : undefined}
          className={`sheet-say audio-sheet__say${error && !busy && !reading ? ' is-problem' : ''}`}
        >
          {words}
        </SheetSay>
        <SheetActions>
          {busy ? (
            <>
              <SheetButton key="pause" disabled={!recording} data-audio-note-pause="" onClick={paused ? recorder.resume : recorder.pause}>
                <Icon name={paused ? 'play' : 'pause'} size={18} color="currentColor" />{paused ? 'Resume' : 'Pause'}
              </SheetButton>
              <SheetButton key="stop" kind="danger" disabled={!recording} data-audio-note-stop="" onClick={recorder.stop}>
                <Icon name="stop" size={18} color="currentColor" />End recording
              </SheetButton>
            </>
          ) : (
            <>
              {clip && (
                <SheetButton key="play" data-audio-note-clip="" onClick={player.toggle}>
                  <Icon name={playing ? 'stop' : 'play'} size={18} color="currentColor" />{playing ? 'Stop' : 'Play'}
                </SheetButton>
              )}
              <SheetButton key="record" kind={clip ? '' : 'main'} disabled={reading} data-audio-note-record="" onClick={() => { player.stop(); onRecord(); }}>
                <Icon name={clip ? 'retry' : 'mic'} size={18} color="currentColor" />{clip ? 'Record again' : 'Record'}
              </SheetButton>
              {!clip && (
                <SheetButton key="file" disabled={reading} data-audio-note-file="" onClick={() => fileRef.current?.click()}>
                  <Icon name="paperclip" size={18} color="currentColor" />Choose file
                </SheetButton>
              )}
            </>
          )}
        </SheetActions>
        <div className="audio-sheet__add">
          <SheetButton kind="main" disabled={!clip || busy || reading} data-audio-note-submit="" onClick={() => { player.stop(); onSubmit(); }}>Add audio note</SheetButton>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          hidden
          data-audio-note-file-input=""
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onFile(file);
          }}
        />
      </div>
    </PhoneSheet>
  );
}
