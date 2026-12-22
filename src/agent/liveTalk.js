// Live talk with the Survey agent (KAL-527, Nightly flag survey-agent-live):
// the person and OpenAI's realtime voice model talk over WebRTC, the way a
// phone call works, with no record button and no gap while a reply is made.
// The survey-agent function hands out a short-lived key for one session and
// holds its most possible cost on the AI credit; the model asks for the
// Survey tools, which run here on the open document exactly as in a typed
// turn; when the session stops, its token use goes back to the server, which
// settles the hold.
import { addLiveUsage, emptyLiveUsage } from '../../supabase/functions/_shared/surveyAgentLive.js';
import { heardForLines } from './saidLines.js';
import { CLAIM_CHECK, DENIES, SHORT_CLAIM, SHOW_TOOLS, WRITE_TOOLS, unbackedClaim } from './surveyAgentClient.js';

export const canTalkLive = () => typeof window !== 'undefined'
  && typeof window.RTCPeerConnection === 'function'
  && Boolean(navigator?.mediaDevices?.getUserMedia);

/** The microphone, cleaned up for talk (echo cancelling keeps the reply out of it). */
export async function openLiveMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

/**
 * WebRTC to OpenAI: the mic goes up, the voice comes back on an <audio>, and
 * events go both ways on the 'oai-events' data channel.
 */
export async function connectLive({ key, callsUrl, mic }) {
  const pc = new RTCPeerConnection();
  const audio = document.createElement('audio');
  audio.autoplay = true;
  pc.ontrack = (e) => { audio.srcObject = e.streams[0]; };
  for (const track of mic.getAudioTracks()) pc.addTrack(track, mic);
  const channel = pc.createDataChannel('oai-events');
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  const res = await fetch(callsUrl, {
    method: 'POST',
    body: offer.sdp,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/sdp' },
  });
  if (!res.ok) {
    pc.close();
    throw Object.assign(new Error('Live talk could not connect. Try again in a moment.'), { code: 'live_unavailable', status: res.status });
  }
  await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
  return {
    channel,
    onDrop(fn) {
      pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) fn(); };
    },
    close() {
      try { channel.close(); } catch { /* already closed */ }
      try { pc.close(); } catch { /* already closed */ }
      audio.srcObject = null;
    },
  };
}

// How long the voice link may take to open before live talk gives up (#2288).
export const CONNECT_WAIT_MS = 15000;
export const LIVE_NO_CONNECT_MESSAGE = 'Live talk could not connect. Try again, or type your question.';
export const LIVE_MIC_REFUSED_MESSAGE = 'Allow the microphone to use Live talk.';
export const LIVE_DROPPED_MESSAGE = 'Live talk lost its connection. Start it again, or type your question.';

// How long a tool call waits for the person's words to be written down.
const WORDS_WAIT_MS = 3000;
// Tries at settling a session's hold when it ends, and the wait between.
const END_TRIES = 3;
const END_RETRY_MS = 1500;

const parseArgs = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || '{}'); } catch { return null; }
};

// Tools that keep something but hand back no change to undo.
const KEEPS = /^(remember|forget|undo_last_turn|offer_|attach_|take_photo)/;
const ASKS = /\?\s*$|^\s*(what|which|is|are|did|does|do|how|where|when|who|can|could|has|have|tell|read|show)\b/i;

/** What a live reply claims that no tool did this turn: 'show', 'write' or null (#2149). */
export function liveClaim(reply, { did = {}, wrote = false, words = '' } = {}) {
  const kept = wrote || did.kept;
  const claim = unbackedClaim(reply, { shown: did.shown, wrote: kept });
  if (claim || kept) return claim;
  // With a look-up this turn, or a question, the same line may be the answer
  // to it, unless a write was tried and refused.
  if (!did.refused && (did.ran || ASKS.test(words))) return null;
  const text = String(reply || '');
  if (!text || DENIES.test(text)) return null;
  // After a refused write, any plain statement leaves the person thinking it
  // went in, unless it says what is in the way ("There is no D-9 here.").
  return SHORT_CLAIM.test(text) || (did.refused && !/\bno\b/i.test(text)) ? 'write' : null;
}
const CLAIM_TRUTH = { show: 'I did not show it.', write: 'I did not change anything.' };

/**
 * One live session. onEvent receives:
 *   { type: 'state', state: 'connecting' | 'on' | 'off' }
 *   { type: 'hearing' }                    the person started talking
 *   { type: 'heard', text }                what the person said, written out
 *   { type: 'reply', text, changes, summary, offers, choice }
 *   { type: 'error', code, message }
 * call is the survey-agent caller; makeToolbox({ heard }) gives the toolbox,
 * with heard() the person's words the answers must come from (#2276).
 */
export function createLiveTalk({ call, makeToolbox, onEvent = () => {}, open = openLiveMic, connect = connectLive, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = 'off';
  let link = null;
  let mic = null;
  let liveId = null;
  let usage = emptyLiveUsage();
  let toolbox = null;
  let pending = { changes: [], summary: null, offers: [], choice: null };
  let said = '';
  let timer = null;
  let connectTimer = null;
  // Fails the wait for the link to open (a drop, a closed channel, a hang-up).
  let failConnect = null;
  let ending = null;
  // Bumped on every hang-up. A tool call that was still waiting for the
  // person's words when the call ended must not edit anything (#1923).
  let callNo = 0;

  const setState = (next) => {
    if (state === next) return;
    state = next;
    onEvent({ type: 'state', state });
  };

  // What the person said since the agent's last finished reply, one entry a
  // stretch of speech: a thought said in two goes is one turn, and a "yes"
  // answers the question before it.
  let spoken = [];
  // The last reply, with the words before it while it is still asking.
  let past = [];
  let lastWords = '';
  // The stretches a reply in the making is for; those are done with it.
  let answering = null;
  const answered = new Set();
  const words = () => spoken.map((w) => w.text).join('\n');
  const heardWords = () => heardForLines(words(), past);
  const replied = (text, wrote) => {
    past = [...(wrote ? [] : [...past, { role: 'user', content: words() }]), { role: 'assistant', content: text }];
    const done = answering || new Set([...heard.pending, ...spoken.map((w) => w.id)]);
    for (const id of done) { answered.add(id); heard.pending.delete(id); }
    spoken = spoken.filter((w) => !done.has(w.id));
    answering = null;
  };
  // What the tools did this turn, for the reply's claims (#2149).
  let did = {};
  let checked = false;

  // Which stretches of speech are still being written down.
  const heard = { pending: new Set(), waiters: [] };
  const heardNow = () => {
    heard.pending.clear();
    const waiters = heard.waiters.splice(0);
    for (const done of waiters) done();
  };
  const waitForWords = () => (heard.pending.size
    ? new Promise((resolve) => {
      const t = setTimer(() => { heard.waiters = heard.waiters.filter((w) => w !== finish); resolve(); }, WORDS_WAIT_MS);
      function finish() { clearTimer(t); resolve(); }
      heard.waiters.push(finish);
    })
    : Promise.resolve());

  const send = (event) => {
    if (link?.channel?.readyState === 'open') link.channel.send(JSON.stringify(event));
  };

  // Hung up after a tool already changed the drawing: the changes still go
  // to the chat, so they can be seen and undone (#2235).
  const flushChanges = () => {
    if (!pending.changes.length) return;
    onEvent({ type: 'reply', text: said, ...pending, cancelled: true });
    said = '';
    pending = { changes: [], summary: null, offers: [], choice: null };
  };

  const runCalls = async (calls, turnCall) => {
    for (const c of calls) {
      if (turnCall !== callNo) return;
      const args = parseArgs(c.arguments);
      // What the voice model asked for, so a tester can see it (#2276).
      console.info('[survey-agent] live call', c.name, c.arguments);
      const result = args
        ? await toolbox.run(c.name, args)
        : { content: 'The tool input was not valid JSON. Try again.', isError: true };
      did.ran = did.ran || !result.isError;
      if (result.isError) did.refused = did.refused || WRITE_TOOLS.test(c.name);
      else if (SHOW_TOOLS.has(c.name)) did.shown = true;
      else if (KEEPS.test(c.name)) did.kept = true;
      if (result.change) pending.changes.push(result.change);
      if (result.changes) pending.changes.push(...result.changes);
      if (result.summary) pending.summary = result.summary;
      if (result.offer) pending.offers.push(result.offer);
      if (result.choice) pending.choice = result.choice;
      if (turnCall !== callNo) { flushChanges(); return; }
      send({
        type: 'conversation.item.create',
        item: { type: 'function_call_output', call_id: c.call_id, output: result.isError ? `Error: ${result.content}` : String(result.content ?? '') },
      });
    }
    send({ type: 'response.create' });
  };

  const handle = async (event) => {
    switch (event?.type) {
      case 'input_audio_buffer.speech_started':
        // New words are coming: until their transcript lands, the last
        // turn's words must not decide what may be added (#1910).
        heard.pending.add(event.item_id || '');
        toolbox?.setTurnPending?.();
        onEvent({ type: 'hearing' });
        break;
      case 'response.created':
        answering = new Set([...heard.pending, ...spoken.map((w) => w.id)]);
        break;
      case 'conversation.item.input_audio_transcription.failed':
        // These words will never come: the turn stays unknown, so nothing is
        // written from it, but it need not wait the full time.
        heard.pending.delete(event.item_id || '');
        lastWords = '';
        if (!heard.pending.size) heardNow();
        break;
      case 'conversation.item.input_audio_transcription.completed': {
        usage = addLiveUsage(usage, event.usage, 'transcribe');
        const text = String(event.transcript || '').trim();
        const id = event.item_id || '';
        heard.pending.delete(id);
        if (text) {
          lastWords = text;
          if (!answered.has(id) || !id) spoken.push({ id, text });
          onEvent({ type: 'heard', text });
        }
        // A bang that turned out to be no words leaves the last words standing.
        if (!heard.pending.size) {
          if (lastWords) toolbox?.setTurnText?.(lastWords);
          heardNow();
        }
        break;
      }
      case 'response.output_audio_transcript.done':
      case 'response.output_text.done': {
        const text = String(event.transcript ?? event.text ?? '').trim();
        if (text) said = said ? `${said} ${text}` : text;
        break;
      }
      case 'response.done': {
        const response = event.response || {};
        usage = addLiveUsage(usage, response.usage);
        // The truth said out loud below; the chat already shows it.
        if (response.metadata?.survey === 'truth') { said = ''; break; }
        const calls = (Array.isArray(response.output) ? response.output : [])
          .filter((item) => item?.type === 'function_call' && item.call_id && item.name);
        if (calls.length && response.status !== 'cancelled') {
          // The model can answer before the person's words are written
          // down: wait a moment for them, so the add rule reads this turn.
          const turnCall = callNo;
          await waitForWords();
          // Hung up while waiting: drop the calls, nothing has run yet.
          if (turnCall !== callNo || state !== 'on') break;
          await runCalls(calls, turnCall);
          break;
        }
        const cancelled = response.status === 'cancelled';
        // The voice said it wrote or showed something no tool did (#2149):
        // one check, as a typed turn gets, then the plain truth out loud.
        const claim = cancelled ? null : liveClaim(said, { did, wrote: pending.changes.length > 0, words: words() });
        if (claim && !checked) {
          checked = true;
          said = '';
          send({ type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: CLAIM_CHECK[claim] }] } });
          send({ type: 'response.create' });
          break;
        }
        if (claim) {
          said = CLAIM_TRUTH[claim];
          send({ type: 'response.create', response: { metadata: { survey: 'truth' }, tool_choice: 'none', instructions: `Say exactly this and nothing else: "${said}"` } });
        }
        checked = false;
        if (cancelled) {
          // Talked over: the next reply may still speak of what was written.
          if (pending.changes.length) did.kept = true;
        } else {
          if (said) replied(said, pending.changes.length > 0);
          did = {};
        }
        // The answer in words: one chat entry for what was said and done.
        if (said || pending.changes.length || pending.summary || pending.offers.length || pending.choice) {
          onEvent({ type: 'reply', text: said, ...pending, cancelled });
        }
        said = '';
        pending = { changes: [], summary: null, offers: [], choice: null };
        break;
      }
      case 'error':
        onEvent({ type: 'error', code: event.error?.code || 'live_error', message: event.error?.message || 'The live voice had a problem.' });
        break;
      default:
        break;
    }
  };

  const api = {
    get state() { return state; },
    get usage() { return usage; },
    /** Opens the mic, starts a session and connects. Resolves once live. */
    async start(options = {}) {
      if (state !== 'off') return;
      setState('connecting');
      // The connect wait runs from the tap, over the mic, the session and
      // the link, and says so at once when it runs out (#2288 recheck: it
      // started after the link and waited on live_end, so ~19 s).
      connectTimer = setTimer(() => {
        connectTimer = null;
        if (state !== 'connecting') return;
        api.stop();
        onEvent({ type: 'error', code: 'live_unavailable', message: LIVE_NO_CONNECT_MESSAGE });
      }, CONNECT_WAIT_MS);
      usage = emptyLiveUsage();
      pending = { changes: [], summary: null, offers: [], choice: null };
      said = '';
      spoken = [];
      past = [];
      lastWords = '';
      answering = null;
      answered.clear();
      heard.pending.clear();
      did = {};
      checked = false;
      try {
        // The mic first: a refused mic costs nothing on the server.
        // Hung up while connecting: stop() already ran, so tidy what came after.
        const hungUp = () => state !== 'connecting';
        const opened = await open().catch((err) => {
          // The browser's own words ("Permission denied") say nothing to do.
          throw Object.assign(new Error(err?.name === 'NotAllowedError' ? LIVE_MIC_REFUSED_MESSAGE : 'The microphone could not start.'), { code: typeof err?.code === 'string' ? err.code : 'mic_denied' });
        });
        if (hungUp()) { for (const track of opened.getTracks()) track.stop(); return; }
        mic = opened;
        const session = await call({ action: 'live', ...options });
        if (hungUp()) { await call({ action: 'live_end', live_id: session.live_id, usage }).catch(() => {}); return; }
        liveId = session.live_id;
        toolbox = makeToolbox({ heard: heardWords });
        const joined = await connect({ key: session.key, callsUrl: session.calls_url, mic });
        if (hungUp()) { joined.close(); return; }
        link = joined;
        link.channel.onmessage = (e) => {
          let event = null;
          try { event = JSON.parse(e.data); } catch { return; }
          handle(event).catch((err) => onEvent({ type: 'error', code: 'live_error', message: err?.message || String(err) }));
        };
        // A link that fails while still connecting (no UDP, a firewall) used
        // to hang up with no word (#2288): fail the wait instead, so the catch
        // below says why. A drop once live says so too.
        link.onDrop?.(() => {
          if (failConnect) { failConnect(); return; }
          if (state !== 'on') return;
          api.stop();
          onEvent({ type: 'error', code: 'live_dropped', message: LIVE_DROPPED_MESSAGE });
        });
        await new Promise((resolve, reject) => {
          if (link.channel.readyState === 'open') { resolve(); return; }
          const done = (fn) => { failConnect = null; fn(); };
          failConnect = () => done(() => reject(Object.assign(new Error(LIVE_NO_CONNECT_MESSAGE), { code: 'live_unavailable' })));
          link.channel.onopen = () => done(resolve);
          link.channel.onerror = () => failConnect?.();
          link.channel.onclose = () => failConnect?.();
        });
        // What is on the plan, up front, as a typed turn sends it.
        const ctx = await toolbox.run('get_survey_context', {});
        if (!ctx.isError) {
          send({ type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: `Survey context (from get_survey_context):\n${ctx.content}` }] } });
        }
        if (connectTimer) clearTimer(connectTimer);
        connectTimer = null;
        timer = setTimer(() => { api.stop(); }, Math.max(60, Number(session.max_seconds) || 900) * 1000);
        setState('on');
      } catch (err) {
        // Hung up by the person while connecting: no error to show.
        // The message shows at once; the session settles after (live_end).
        const hungUpHere = state !== 'connecting';
        const stopping = api.stop();
        if (!hungUpHere) onEvent({ type: 'error', code: err?.code || 'live_unavailable', message: err?.message || 'The live voice could not start.' });
        await stopping;
      }
    },
    /** Hangs up and settles the session on the server. Safe to call again. */
    stop() {
      if (ending) return ending;
      callNo += 1;
      heardNow();
      ending = (async () => {
        if (timer) clearTimer(timer);
        timer = null;
        if (connectTimer) clearTimer(connectTimer);
        connectTimer = null;
        link?.close();
        link = null;
        failConnect?.();
        for (const track of mic?.getTracks?.() || []) track.stop();
        mic = null;
        const id = liveId;
        liveId = null;
        setState('off');
        flushChanges();
        // A failed end leaves the session's hold on the shared monthly
        // budget, so try again a few times (#1912).
        for (let attempt = 0; id && attempt < END_TRIES; attempt += 1) {
          try { await call({ action: 'live_end', live_id: id, usage }); break; } catch {
            if (attempt + 1 < END_TRIES) await new Promise((resolve) => setTimer(resolve, END_RETRY_MS * (attempt + 1)));
          }
        }
      })().finally(() => { ending = null; });
      return ending;
    },
  };
  return api;
}
