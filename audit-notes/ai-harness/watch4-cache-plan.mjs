#!/usr/bin/env node
// Watch 4 probe (d): prompt-caching + batching plan vs the $200/mo split
// ($150 Survey / $50 Walkthru). Token math from watch 3 probe 7 + watch 4 probe 6.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const budget = JSON.parse(readFileSync(join(here, 'results/watch3-prompt-budget.json'), 'utf8'));
const w4raw = JSON.parse(readFileSync(join(here, 'results/watch4-budget.json'), 'utf8'));
const w4 = w4raw.dollars_per_typical_user_month;
const w4users = w4raw.users_covered;

const PRICE_TALK_IN = 0.40 / 1e6; // gpt-4.1-mini
const PRICE_TALK_OUT = 1.60 / 1e6;
const PRICE_CACHED_IN = PRICE_TALK_IN * 0.5; // OpenAI auto prefix cache ~50%
const PRICE_STT_MINI = 0.003 / 60; // gpt-4o-mini-transcribe / sec
const PRICE_STT_WALK = 0.0045; // / min
const PRICE_TTS = 0.015 / 60; // ~$/sec speak
const LIVE_HOLD = 1.5;
const NOTES_IN = 0.10 / 1e6; // gpt-6-luna
const NOTES_OUT = 0.50 / 1e6;

const MIX = {
  talk_sessions: 20, // 16 site days, 400 turns / 20
  talk_turns: 400,
  live: 4,
  stt_clips: 200,
  stt_sec: 8,
  looks: 40,
  speak: 200,
  speak_chars: 80,
  walk_walks: 12,
  walk_min: 20,
};

const talkUncachedTok = budget.typical.survey_talk_tokens_if_every_byte_billed;
const talkCachedTok = budget.typical.survey_talk_tokens_if_prefix_cached;
const lookTok = budget.typical.survey_look_tokens;
const notesTok = budget.typical.walkthru_15min_notes_tokens;

function usd(n) {
  return Number(n.toFixed(4));
}

const today = {
  talk_uncached: MIX.talk_sessions * (talkUncachedTok * PRICE_TALK_IN + 400 * PRICE_TALK_OUT),
  talk_openai_autocache: MIX.talk_sessions * (
    (talkUncachedTok * 0.93) * PRICE_CACHED_IN + (talkUncachedTok * 0.07) * PRICE_TALK_IN + 400 * PRICE_TALK_OUT
  ),
  live: MIX.live * LIVE_HOLD,
  stt: MIX.stt_clips * MIX.stt_sec * PRICE_STT_MINI,
  look: MIX.looks * lookTok * PRICE_TALK_IN,
  speak: MIX.speak * MIX.speak_chars * PRICE_TTS / 14, // ~14 chars/s
  walk_stt: MIX.walk_walks * MIX.walk_min * PRICE_STT_WALK,
  walk_notes: MIX.walk_walks * (notesTok * NOTES_IN + 800 * NOTES_OUT),
};

const S0 = w4.survey_openai_prefix_cached;
const W0 = w4.walkthu_openai;
const steps = [
  {
    id: '0-today',
    title: 'Today (OpenAI, autocache only on Talk prefix)',
    survey: S0,
    walkthu: W0,
    do: 'Nothing. Live hold + Walkthru STT dominate.',
  },
  {
    id: '1-sha-stt-look-speak',
    title: 'SHA / idempotency on Survey STT, Look, Speak (#2231)',
    survey: usd(S0 - 0.004),
    walkthu: W0,
    do: 'Hash clip bytes + hint string. withRetries hits the hash. Saves timeout double-bills, not the typical bill.',
    save_survey: 0.004,
  },
  {
    id: '2-pin-tools',
    title: 'Pin Talk tools JSON for the session',
    survey: usd(S0 - 0.004 - 0.05),
    walkthu: W0,
    do: 'Do not flip annotations/photos mid-walk (prefix overlap 97% → 44%). OpenAI cached-input stays 50% of 5.5k static tokens every turn.',
    save_survey: 0.05,
  },
  {
    id: '3-batch-talk',
    title: 'Batch consecutive tool-less Talk turns (compact later)',
    survey: usd(S0 - 0.004 - 0.05 - 0.03),
    walkthu: W0,
    do: 'compactHistory fires at turn 16 (#2243). Raise to 40 and send at most one model call per 2s burst of yes/no. Saves ~30% of leftover Talk $0.10.',
    save_survey: 0.03,
  },
  {
    id: '4-drop-live',
    title: 'Drop Live (or keep it Nightly-only)',
    survey: usd(S0 - 0.004 - 0.05 - 0.03 - 6.0),
    walkthu: W0,
    do: 'Four $1.50 holds = $6.00. This is the Survey pocket. PTT Talk already exists.',
    save_survey: 6.0,
  },
  {
    id: '5-local-stt',
    title: 'Local whisper for Survey STT + Walkthru Transcribe',
    survey: usd(S0 - 0.004 - 0.05 - 0.03 - 6.0 - 0.08),
    walkthu: usd(W0 - 1.08),
    do: 'Survey 200×8 s × $0.003/min ≈ $0.08. Walkthru 12×20 min × $0.0045 = $1.08. Timing diarize stays off.',
    save_survey: 0.08,
    save_walkthu: 1.08,
  },
  {
    id: '6-rules-notes',
    title: 'Rules Summary + local Look/Speak leftover',
    survey: usd(w4.after_replacement_survey_openai),
    walkthu: 0,
    do: 'Fallback + tag extractor. gpt-6-luna notes are $0.009/mo. Batching notes is irrelevant once rules run.',
    save_walkthu: 0.009,
  },
];

const pockets = steps.map((s) => ({
  ...s,
  survey_users: Math.floor(150 / Math.max(s.survey, 0.0001)),
  walkthu_users: s.walkthu <= 0 ? 'unlimited' : Math.floor(50 / s.walkthu),
}));

const batching = [
  {
    site: 'Survey Talk',
    today: 'One POST /chat/completions per turn. Prefix 97% static. No prompt_cache_key.',
    plan: 'Set prompt_cache_key = sha256(system+tools). Keep tools JSON pinned. compactHistory maxMessages 40. Collapse yes/no bursts to one call.',
    tokens: `turn 1 ≈ ${budget.turnSizes[0].tokens} tok; 20-turn uncached ${talkUncachedTok}; prefix-cached ${talkCachedTok}.`,
    usd_mo: '$0.10 cached / $0.78 uncached typical. After pin+batch ~$0.07.',
  },
  {
    site: 'Survey STT / Look / Speak',
    today: 'No SHA. withRetries = 3 identical POSTs (#2231).',
    plan: 'Cache key = sha256(bytes|jpeg|text + model + hints). TTL 24 h per user. Do not batch clips (each is a different utterance).',
    tokens: 'STT billed by seconds not tokens. Look ≈ 2125 vision tokens/photo.',
    usd_mo: 'STT $0.08, Look $0.32, Speak $0.30 typical. SHA saves retries only.',
  },
  {
    site: 'Survey Live',
    today: '$1.50 hold / session, billed on audio tokens.',
    plan: 'Do not cache. Do not batch. Drop or Nightly-only.',
    tokens: 'Realtime audio in $10 / out $20 per 1M.',
    usd_mo: '$6.00 typical (4 sessions). $150 = 100 sessions = 1 heavy user.',
  },
  {
    site: 'Walkthru STT',
    today: 'ai_jobs reuse on recording version, not bytes. Optional 2nd diarize POST.',
    plan: 'Keep timing model off. Byte-hash reuse across re-uploads. Local whisper for new audio.',
    tokens: 'Audio minutes. 12×20 min = 240 min.',
    usd_mo: '$1.08 typical. $50 pocket = 45 users. Diarize on would be +$0.02/min = +$4.80.',
  },
  {
    site: 'Walkthru Summary',
    today: 'sha256(transcript) hit. One OpenAI responses call per walk.',
    plan: 'Already one call per walk — nothing to batch. Static Zoom wrapper is 11% of a 15 min prompt. Drop wrapper; run rules.',
    tokens: '15 min ≈ 3440 tok. 3 h over 120k (#859).',
    usd_mo: '$0.009 typical. Irrelevant vs STT.',
  },
];

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  split: { survey_usd: 150, walkthu_usd: 50, total: 200 },
  mix: MIX,
  steps: pockets,
  batching,
  today_users: { survey: w4users.survey_openai_cached_today, walkthu: w4users.walkthu_openai_today },
};

writeFileSync(join(here, 'results/watch4-cache-plan.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 probe (d) — caching and batching vs $200/mo',
  '',
  `${payload.when}. Spend **$0**. Split is **$150 Survey / $50 Walkthru** (the $200 OpenAI default cap). Mix = busy tech from probe 6.`,
  '',
  '| Step | Survey $/user | Users on $150 | Walkthru $/user | Users on $50 |',
  '| --- | ---: | ---: | ---: | ---: |',
];
for (const s of pockets) {
  md.push(`| ${s.title} | ${s.survey.toFixed(2)} | ${s.survey_users} | ${Number(s.walkthu).toFixed(3)} | ${s.walkthu_users} |`);
}
md.push('');
md.push('## Per-site plan');
md.push('');
md.push('| Site | Today | Plan | $/mo typical |');
md.push('| --- | --- | --- | --- |');
for (const b of batching) {
  md.push(`| ${b.site} | ${b.today} | ${b.plan} | ${b.usd_mo} |`);
}
md.push('');
md.push('Live is the Survey pocket. Walkthru STT is the $50 pocket. Talk prefix cache and notes batching do not move the needle. File nothing new: #2231 (SHA), #2243 (compactHistory), #2195 (Live).');
writeFileSync(join(here, 'results/watch4-cache-plan.md'), md.join('\n'));
console.log(pockets.map((s) => `${s.id} S$${s.survey} n=${s.survey_users} W$${s.walkthu} n=${s.walkthu_users}`).join('\n'));
