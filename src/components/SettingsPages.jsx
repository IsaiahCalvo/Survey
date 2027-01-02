/**
 * The smaller Settings pages (KAL-1088): General, Annotations, Photos and
 * audio, Notifications, Privacy and data, Help and about. The names come from
 * home/settingsSections.js; every row here is one the search can find.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import { isFeatureOn } from '../featureFlags.js';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import { readAppearance, writeAppearance } from '../appearance.js';
import { IMPROVE_SURVEY_POLICY_VERSION } from '../legal/legalVersions';
import { GUEST_LINK_DURATIONS, guestLinkDefaultDuration } from '../services/guestLinks.js';
import { downloadMyData } from '../services/accountExport';
import { HELP_LINKS, versionLine } from '../help/helpSupport.js';
import {
  readAnnotationSnapping, readSnapAngle, readSnapContent, readTextboxAutoFit, readUnits, SNAP_ANGLE_CHOICES, subscribeAnnotationPreferences,
  writeAnnotationSnapping, writeSnapAngle, writeSnapContent, writeTextboxAutoFit, writeUnits,
} from '../utils/annotationPreferences';
import { failureWords } from '../utils/failureWords.js';
import { isHoldToShapeEnabled, setHoldToShapeEnabled } from '../utils/holdToShapeSetting.js';
import { openKeyboardShortcuts } from '../utils/keyboardShortcuts.js';
import { DRAW_MODES, getPencilModeState, setDrawMode, subscribePencilMode } from '../utils/pencilMode.js';
import { readAudioQuality, readPhotoSize, writeAudioQuality, writePhotoSize } from '../utils/mediaQuality.js';
import { readStartAt, writeStartAt } from '../utils/startScreen.js';
import { readUsageStatsOff, writeUsageStatsOff } from '../utils/surveyAnalytics';
import CrashReportsPanel from './CrashReportsPanel';
import { Button, ChoiceRow, Part, Pick, Row, SwitchRow, useSettings } from './settingsRows.jsx';

const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
const BUILD = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : '';
const PRIVACY = 'https://kalvoe.com/privacy';

export const APPEARANCES = [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Match system' }];
const START = [{ value: 'last', label: 'Last documents' }, { value: 'home', label: 'Home' }];
const SIZES = [{ value: 'standard', label: 'Standard' }, { value: 'smaller', label: 'Smaller' }];
const QUALITIES = [{ value: 'low', label: 'Low' }, { value: 'std', label: 'Standard' }, { value: 'high', label: 'High' }];
const labelOf = (options, value) => options.find((one) => one.value === value)?.label || '';

// Saves a choice on the account, shows it at once, and puts it back if the save fails.
function useAccountChoice(read, patch) {
  const { user, updateProfile } = useAuth();
  const { fail } = useSettings();
  const [value, setValue] = useState(() => read(user));
  const save = async (next) => {
    const before = value;
    fail('');
    setValue(next);
    try { await updateProfile(patch(next, user)); } catch (error) {
      setValue(before);
      fail(failureWords('Could not save that setting. Try again.', error));
    }
  };
  return [value, save];
}

/** What a setting of this device is set to, for the search and the phone's list. */
export function deviceValue(id) {
  switch (id) {
    case 'appearance': return labelOf(APPEARANCES, readAppearance());
    case 'units': return readUnits() === 'metric' ? 'Metric' : 'Imperial';
    case 'start': return labelOf(START, readStartAt());
    case 'snapping': return readAnnotationSnapping() ? 'On' : 'Off';
    case 'snap-drawing': return readSnapContent() ? 'On' : 'Off';
    case 'shift-angle': return `${readSnapAngle()}°`;
    case 'pen-only': return getPencilModeState().drawMode === DRAW_MODES.PEN ? 'Stylus only' : 'Finger or stylus';
    case 'hold-to-shape': return isHoldToShapeEnabled() ? 'On' : 'Off';
    case 'text-fit': return readTextboxAutoFit() ? 'On' : 'Off';
    case 'photo-size': return labelOf(SIZES, readPhotoSize());
    case 'audio-quality': return labelOf(QUALITIES, readAudioQuality());
    case 'usage-stats': return readUsageStatsOff() ? 'Off' : 'On';
    case 'version': return VERSION && VERSION !== 'unknown' ? VERSION : '';
    default: return '';
  }
}

function GuestLinks() {
  const [value, save] = useAccountChoice(guestLinkDefaultDuration, (next) => ({ guest_link_expiry: next }));
  return (
    <Row id="guest-links" line="For new guest links. You can change each one as you make it.">
      <Pick label="Guest links stop after" value={value} options={GUEST_LINK_DURATIONS.map((one) => ({ value: one, label: one }))} onChange={save} />
    </Row>
  );
}

export function GeneralPage() {
  const { user } = useAuth();
  const { close } = useSettings();
  const phone = usePhoneLayout();
  const [appearance, setAppearance] = useState(readAppearance);
  const [units, setUnits] = useState(readUnits);
  const [start, setStart] = useState(readStartAt);
  return (
    <>
      <Part>
        <ChoiceRow id="appearance" value={appearance} options={APPEARANCES} onChange={(next) => setAppearance(writeAppearance(next))} />
        {isFeatureOn('default-units') && (
          <ChoiceRow id="units" line="For the page scale, and new blank pages: Letter or A4." value={units} options={[{ value: 'imperial', label: 'Imperial' }, { value: 'metric', label: 'Metric' }]} onChange={(next) => setUnits(writeUnits(next))} />
        )}
        {user && <ChoiceRow id="start" value={start} options={START} onChange={(next) => setStart(writeStartAt(next))} />}
        {user && isFeatureOn('guest-links') && <GuestLinks key={user.id} />}
      </Part>
      {!phone && <Part><Row id="shortcuts" line="Every key Survey knows."><Button onClick={() => { close(); openKeyboardShortcuts(); }}>Open</Button></Row></Part>}
    </>
  );
}

export function AnnotationsPage() {
  const phone = usePhoneLayout();
  const read = () => ({
    snapping: readAnnotationSnapping(), content: readSnapContent(), angle: readSnapAngle(), fit: readTextboxAutoFit(), hold: isHoldToShapeEnabled(), pen: getPencilModeState().drawMode,
  });
  const [now, setNow] = useState(read);
  const look = () => setNow(read());
  useEffect(() => {
    const stops = [subscribeAnnotationPreferences(look), subscribePencilMode(look)];
    return () => stops.forEach((stop) => stop());
  }, []);
  const change = (write) => { write(); look(); };
  return (
    <>
      <Part title="Snapping">
        <SwitchRow id="snapping" on={now.snapping} line={`Lines marks up with the ones beside them.${phone ? '' : ' Shift+S does the same. Hold Alt to skip it once.'}`} onChange={(on) => change(() => writeAnnotationSnapping(on))} />
        {isFeatureOn('snap-content') && <SwitchRow id="snap-drawing" on={now.content} line="Pulls marks onto the lines and corners in the PDF." onChange={(on) => change(() => writeSnapContent(on))} />}
        {!phone && <ChoiceRow id="shift-angle" value={now.angle} line="Hold Shift to keep a line on these steps." options={SNAP_ANGLE_CHOICES.map((deg) => ({ value: deg, label: `${deg}°`, says: `${deg} degrees` }))} onChange={(deg) => change(() => writeSnapAngle(deg))} />}
      </Part>
      <Part title="Pen and touch">
        <ChoiceRow
          id="pen-only" value={now.pen} line={now.pen === DRAW_MODES.PEN ? 'A finger only moves the page.' : 'A finger draws too.'}
          options={[{ value: DRAW_MODES.TOUCH, label: 'Finger or stylus' }, { value: DRAW_MODES.PEN, label: 'Stylus only' }]}
          onChange={(mode) => change(() => setDrawMode(mode))}
        />
        <SwitchRow id="hold-to-shape" on={now.hold} line="Draw a shape and hold still: the sketch turns into a clean one." onChange={(on) => change(() => setHoldToShapeEnabled(on))} />
      </Part>
      <Part title="Text">
        <SwitchRow id="text-fit" on={now.fit} line={now.fit ? 'A new box shrinks to what you type, until you resize it.' : 'A box keeps the size you draw.'} onChange={(on) => change(() => writeTextboxAutoFit(on))} />
      </Part>
    </>
  );
}

export function MediaPage() {
  const [photo, setPhoto] = useState(readPhotoSize);
  const [audio, setAudio] = useState(readAudioQuality);
  return (
    <Part>
      <ChoiceRow id="photo-size" value={photo} line={photo === 'smaller' ? 'About half the size. Uploads faster on a weak signal.' : 'Sharp on a full screen.'} options={SIZES} onChange={(next) => setPhoto(writePhotoSize(next))} />
      <ChoiceRow id="audio-quality" value={audio} line={{ low: 'Half the size. Fine in a quiet room.', std: 'Right for speech, even in a noisy room.', high: 'Twice the size. For quiet voices far away.' }[audio]} options={QUALITIES} onChange={(next) => setAudio(writeAudioQuality(next))} />
    </Part>
  );
}

const EMAIL_KINDS = ['mentions', 'assigned'];
const emailsOff = (user) => (Array.isArray(user?.user_metadata?.email_off) ? user.user_metadata.email_off.filter((kind) => EMAIL_KINDS.includes(kind)) : []);
export const emailValue = (user, id) => (emailsOff(user).includes(id === 'email-mentions' ? 'mentions' : 'assigned') ? 'Off' : 'On');

export function NotificationsPage() {
  const [off, save] = useAccountChoice(emailsOff, (next) => ({ email_off: next }));
  const turn = (kind) => (on) => save(on ? off.filter((one) => one !== kind) : [...off, kind]);
  return (
    <>
      <Part title="Email me">
        <SwitchRow id="email-mentions" on={!off.includes('mentions')} line="Comments in Survey and Walkthru." onChange={turn('mentions')} />
        <SwitchRow id="email-assigned" on={!off.includes('assigned')} line="Issues and tasks in Survey." onChange={turn('assigned')} />
      </Part>
      <Part><Row name="Always sent" line="Invites, and changes to your password or how you sign in." /></Part>
    </>
  );
}

export function PrivacyPage() {
  const { user, updateProfile } = useAuth();
  const { fail, say } = useSettings();
  const [stats, setStats] = useState(() => !readUsageStatsOff());
  const [improve, saveImprove] = useAccountChoice((who) => who?.user_metadata?.improve_survey_opt_in?.on === true, (on) => ({ improve_survey_opt_in: { on, at: new Date().toISOString(), policy: IMPROVE_SURVEY_POLICY_VERSION } }));
  const [asking, setAsking] = useState(() => Boolean(user?.user_metadata?.ai_assistant_consent));
  const [progress, setProgress] = useState(null); // null, or { done, total }
  const download = async () => {
    fail('');
    setProgress({ done: 0, total: 0 });
    try {
      const result = await downloadMyData({ functionsClient: supabase.functions, storageBase: import.meta.env.VITE_SUPABASE_URL, onProgress: setProgress });
      if (result.canceled) return;
      const saved = result.parts > 1 ? `Your data was saved as ${result.parts} ZIP files.` : 'Your data was saved as a ZIP file.';
      say(result.failures.length ? `${saved} ${result.failures.length} file(s) could not be downloaded; the list is in errors.txt.` : saved);
    } catch (error) {
      fail(failureWords("Your data couldn't be downloaded.", error));
    } finally { setProgress(null); }
  };
  const turnOffAssistant = async () => {
    fail('');
    setAsking(false);
    try { await updateProfile({ ai_assistant_consent: null }); } catch (error) {
      setAsking(true);
      fail(failureWords('Could not save that setting. Try again.', error));
    }
  };
  return (
    <>
      <Part title="What we learn from you">
        <SwitchRow id="usage-stats" on={stats} line="Which tools get used and what failed, from Survey on this device. No names, files or drawings." onChange={(on) => { writeUsageStatsOff(!on); setStats(on); }} />
        {user && <SwitchRow id="improve" on={improve} line={<>Marks and Smart fill fixes in projects you own, to make these tools better for everyone. Never shown to others, never sold, and never files from Google or Microsoft. <a href={PRIVACY} target="_blank" rel="noreferrer">Privacy policy</a></>} onChange={saveImprove} />}
        {user && isFeatureOn('survey-agent') && (
          <Row id="ai-assistant" line={asking ? 'You let it read your documents when you ask it something.' : 'It asks you before it reads anything.'} state={asking ? 'On' : 'Off'}>
            {asking && <Button onClick={turnOffAssistant}>Turn off</Button>}
          </Row>
        )}
      </Part>
      {user && (
        <Part title="Your data">
          <Row id="download-data" line={progress ? (progress.total ? `Downloading files: ${progress.done} of ${progress.total}` : 'Gathering your data…') : 'Documents, jobs and walks from all three apps, with their marks, photos and audio, in one ZIP file.'}>
            <Button disabled={progress !== null} busy={progress !== null} doing="Working…" onClick={download}>Download</Button>
          </Row>
        </Part>
      )}
    </>
  );
}

const help = (id) => HELP_LINKS.find((one) => one.id === id);

export function HelpPage() {
  const outside = (id) => ({ href: help(id).url, ...(help(id).url.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' }) });
  return (
    <>
      <Part>
        <Row id="support" line={help('email').note}>
          <a className="kvset-btn" {...outside('docs')}>Guide</a>
          <a className="kvset-btn" {...outside('email')}>Email us</a>
        </Row>
        <Row id="whats-new"><a className="kvset-btn" aria-label="Open What’s new" {...outside('whats-new')}>Open</a></Row>
        <Row id="version" state={versionLine({ version: VERSION, build: BUILD })} />
        <Row name="Terms and privacy"><a className="kvset-btn" {...outside('terms')}>Terms</a><a className="kvset-btn" {...outside('privacy')}>Privacy</a></Row>
      </Part>
      <CrashReportsPanel />
    </>
  );
}
