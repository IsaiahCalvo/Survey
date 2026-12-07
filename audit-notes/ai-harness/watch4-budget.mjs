#!/usr/bin/env node
// Watch 4 probe 6: monthly users the $150 / $50 pockets cover, from measured tokens.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const budget = JSON.parse(readFileSync(join(here, 'results/watch3-prompt-budget.json'), 'utf8'));
const map = {
  // Watch 3 probe 1 typical OpenAI user/month (busy field tech, 16 site days).
  survey_talk_turns_month: 400,
  survey_live_sessions: 4,
  survey_stt_clips: 200,
  survey_stt_sec: 200 * 8,
  survey_looks: 40,
  survey_speak: 200,
  walkthru_walks: 12,
  walkthru_min: 12 * 20,
};

const PRICE = {
  gpt41mini_in: 0.4 / 1e6,
  gpt41mini_out: 1.6 / 1e6,
  mini_transcribe_per_min: 0.003,
  gpt_transcribe_per_min: 0.0045,
  look_openai_est: 0.008,
  speak_openai_est: 0.0015,
  live_hold: 1.5,
  notes_in: 0.1 / 1e6,
  notes_out: 0.5 / 1e6,
};

const t = budget.typical;
// Measured Talk: uncached 20-turn session $0.0552; prefix-cached $0.0052; Groq $0.
const talkPerSessionUncached = t.survey_session_usd_openai_uncached - (40 * PRICE.look_openai_est); // wait, session includes 2 looks
// typical.survey_session_usd_openai_uncached is 20 turns + 2 looks = 0.0552
// 400 turns / 20 = 20 sessions/month
const sessions = map.survey_talk_turns_month / 20;
const talkUncachedMonth = sessions * (t.survey_session_usd_openai_uncached - 2 * 0.008);
const talkCachedMonth = sessions * (t.survey_session_usd_openai_cached - 0); // cached figure already talk-only ~0.0052? check
// From watch3 md: uncached Talk $0.0552 includes 4250 look tokens. Look ~$0.008*2.
// Recalc from tokens:
const talkTokensUncached = t.survey_talk_tokens_if_every_byte_billed; // 133755
const talkTokensCached = t.survey_talk_tokens_if_prefix_cached; // 8709
const lookTokens = t.survey_look_tokens; // 4250 per session (2 photos)
const inShare = 0.8; // most Talk tokens are input
const talkUsdUncachedOne = talkTokensUncached * (PRICE.gpt41mini_in * inShare + PRICE.gpt41mini_out * (1 - inShare));
const talkUsdCachedOne = talkTokensCached * (PRICE.gpt41mini_in * 0.1 + PRICE.gpt41mini_out * 0.9); // leftover is mostly new out+tail
// Use the already-measured dollar figures from probe 7 rather than re-deriving:
const oneSessionTalkUncached = 0.0552 - 0.016; // 2 looks at $0.008
const oneSessionTalkCached = 0.0052;
const oneSessionLooks = 0.016;

const typicalOpenAI = {
  talk_uncached: +(sessions * oneSessionTalkUncached).toFixed(4),
  talk_cached: +(sessions * oneSessionTalkCached).toFixed(4),
  looks: +( (map.survey_looks / 2) * oneSessionLooks ).toFixed(4), // 40 looks = 20 session-pairs
  stt: +((map.survey_stt_sec / 60) * PRICE.mini_transcribe_per_min).toFixed(4),
  speak: +(map.survey_speak * PRICE.speak_openai_est).toFixed(4),
  live: +(map.survey_live_sessions * PRICE.live_hold).toFixed(4),
  walkthru_stt: +(map.walkthru_min * PRICE.gpt_transcribe_per_min).toFixed(4),
  walkthru_notes: +(map.walkthru_walks * (t.walkthru_15min_notes_tokens * PRICE.notes_in + 800 * PRICE.notes_out)).toFixed(4),
};

// 40 looks / 2 = 20, * 0.016 = 0.32. Good.

typicalOpenAI.looks = +(map.survey_looks * PRICE.look_openai_est).toFixed(4);

const surveyTodayCached = +(typicalOpenAI.talk_cached + typicalOpenAI.looks + typicalOpenAI.stt + typicalOpenAI.speak + typicalOpenAI.live).toFixed(4);
const surveyTodayUncached = +(typicalOpenAI.talk_uncached + typicalOpenAI.looks + typicalOpenAI.stt + typicalOpenAI.speak + typicalOpenAI.live).toFixed(4);
const walkthuToday = +(typicalOpenAI.walkthru_stt + typicalOpenAI.walkthru_notes).toFixed(4);

// After replacement map: drop Live, local STT, grammar skips ~83% Talk, OCR skips most Look, Pocket TTS, Walkthru local STT + rules notes.
const leftoverNotesTalk = 0.17 * typicalOpenAI.talk_cached; // 83% skip; leftover still needs a model if not Groq
const after = {
  survey_openai: +(leftoverNotesTalk + 0 /*live*/ + 0 /*stt*/ + 0 /*speak*/ + 0.1 * typicalOpenAI.looks).toFixed(4),
  survey_groq: 0, // Talk/Look/STT already $0; live dropped
  walkthu: +(map.walkthru_walks * (t.walkthru_15min_notes_tokens * PRICE.notes_in + 800 * PRICE.notes_out)).toFixed(4), // notes only if OpenAI; $0 if fallback/rules
  walkthu_rules: 0,
};

function users(pocket, perUser) {
  if (perUser <= 0) return Infinity;
  return Math.floor(pocket / perUser);
}

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  measured_from: 'watch3-prompt-budget.json + replacement-map typical mix',
  mix: map,
  dollars_per_typical_user_month: {
    survey_openai_prefix_cached: surveyTodayCached,
    survey_openai_uncached: surveyTodayUncached,
    survey_openai_parts: typicalOpenAI,
    walkthu_openai: walkthuToday,
    after_replacement_survey_openai: after.survey_openai,
    after_replacement_survey_groq: after.survey_groq,
    after_replacement_walkthu_openai_notes_only: after.walkthu,
    after_replacement_walkthu_rules: after.walkthu_rules,
  },
  pockets: {
    survey: 150,
    walkthu: 50,
  },
  users_covered: {
    survey_openai_cached_today: users(150, surveyTodayCached),
    survey_openai_uncached_today: users(150, surveyTodayUncached),
    survey_after_replacement: users(150, after.survey_openai),
    survey_groq_today_live_only: users(150, typicalOpenAI.live),
    survey_groq_after_drop_live: 'unlimited at $0',
    walkthu_openai_today: users(50, walkthuToday),
    walkthu_after_local_stt: users(50, after.walkthu),
    walkthu_after_rules: 'unlimited at $0',
    heavy_live_100: users(150, 150), // 100 live = $150
  },
  notes: {
    live_dominates: '4 × $1.50 = $6 of typical Survey. 100 Live fills the $150 pocket alone (#2195).',
    talk_tokens: `20-turn session ${talkTokensUncached} tok uncached / ${talkTokensCached} prefix-cached. compactHistory at turn ${t.compact_fires_at_turn} (#2243).`,
    walkthru_stt: 'STT is audio minutes not tokens. 12 × 20 min × $0.0045 = $1.08.',
    groq: 'GROQ_API_KEY not in this VM env. Groq Talk/Look/STT hold $0 (#2210) when wired.',
  },
};

writeFileSync(join(here, 'results/watch4-budget.json'), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload.dollars_per_typical_user_month, null, 2));
console.log('users', payload.users_covered);
