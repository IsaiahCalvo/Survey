#!/usr/bin/env node
// Watch probe: cost per Talk session and per Walkthru walk summary,
// then 10 / 100 / 1,000 walks vs $150 Survey / $50 Walkthru.
// Prices and prompt text from the product files. No live key.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const surveyRoot = join(here, '../..');
const walkRoot = '/agent/repos/Walkthu';
const usd = (n) => Math.round(n * 1e6) / 1e6;
const tokensFromChars = (chars) => Math.ceil(chars / 4); // same as chatHoldMicros

const spec = readFileSync(join(surveyRoot, 'supabase/functions/_shared/surveyAgentSpec.js'), 'utf8');
const live = readFileSync(join(surveyRoot, 'supabase/functions/_shared/surveyAgentLive.js'), 'utf8');
const notesSrc = readFileSync(join(walkRoot, 'packages/shared/src/meeting-intelligence.ts'), 'utf8');
const tools = readFileSync(join(surveyRoot, 'supabase/functions/_shared/surveyAgentSpec.js'), 'utf8');

const systemMatch = spec.match(/export const SURVEY_AGENT_SYSTEM_PROMPT = `([\s\S]*?)`;/);
const systemPrompt = systemMatch ? systemMatch[1] : '';
const liveNote = 'This is a live voice conversation. Speak briefly and naturally:';
const notesPromptHead = notesSrc.slice(
  notesSrc.indexOf('You are producing Zoom-style'),
  notesSrc.indexOf('BEGIN_UNTRUSTED_TRANSCRIPT_JSON'),
);
const toolsJson = JSON.stringify(tools).length;

// One 15-min walk of speech: ~130 wpm construction talk ≈ 1,950 words ≈ 11,700 chars.
const transcript15minChars = 11_700;
const notesPromptChars = notesPromptHead.length + transcript15minChars + 80;
const notesInTokens = tokensFromChars(notesPromptChars);
const notesOutTokens = 800;
const talkSystemTokens = tokensFromChars(systemPrompt.length);
const talkToolsTokens = tokensFromChars(8000); // tool JSON in the chat request (~2k tokens typical)
const talkTurnIn = talkSystemTokens + talkToolsTokens + 80; // short user clip
const talkTurnOut = 120; // short tool call + confirm

const PRICES = {
  groqSttPerMin: 0.00072,
  openaiSttPerMin: 0.003,
  gpt41miniIn: 0.4 / 1e6,
  gpt41miniOut: 1.6 / 1e6,
  gptTranscribePerMin: 0.0045,
  gpt6lunaIn: 0.1 / 1e6,
  gpt6lunaOut: 0.5 / 1e6,
  liveHold: 1.5,
  livePerMinCeiling: 0.1,
  tts80chars: 0.0015,
};

const session = {
  talk_system_chars: systemPrompt.length,
  talk_system_tokens: talkSystemTokens,
  talk_turn_in_tokens: talkTurnIn,
  talk_turn_out_tokens: talkTurnOut,
  notes_prompt_head_chars: notesPromptHead.length,
  notes_15min_in_tokens: notesInTokens,
  notes_out_tokens: notesOutTokens,
};

const openaiTurn = talkTurnIn * PRICES.gpt41miniIn + talkTurnOut * PRICES.gpt41miniOut;
const openaiNotes = notesInTokens * PRICES.gpt6lunaIn + notesOutTokens * PRICES.gpt6lunaOut;

const per = {
  survey_clip_session_groq: {
    what: '40 × 3 s clips, Groq STT + Groq turns (free)',
    usd: 40 * (3 / 60) * PRICES.groqSttPerMin,
  },
  survey_clip_session_openai: {
    what: '40 × 3 s clips, OpenAI STT + 20 model turns (grammar takes half)',
    usd: 40 * (3 / 60) * PRICES.openaiSttPerMin + 20 * openaiTurn,
  },
  survey_clip_session_openai_spoken: {
    what: 'Same + OpenAI TTS on 20 replies (~80 chars)',
    usd: 40 * (3 / 60) * PRICES.openaiSttPerMin + 20 * openaiTurn + 20 * PRICES.tts80chars,
  },
  survey_live_10min: {
    what: 'One live Talk session, 10 min, settle at $0.10/min ceiling',
    usd: 10 * PRICES.livePerMinCeiling,
  },
  survey_live_15min_hold: {
    what: 'One live Talk session, hold never settled down (15 min cap)',
    usd: PRICES.liveHold,
  },
  walkthru_stt_15min: {
    what: '15 min gpt-transcribe (default cloud)',
    usd: 15 * PRICES.gptTranscribePerMin,
  },
  walkthru_summary_only: {
    what: 'gpt-6-luna notes on a 15 min transcript (prompt + JSON)',
    usd: openaiNotes,
  },
  walkthru_walk: {
    what: '15 min STT + gpt-6-luna summary (default walk)',
    usd: 15 * PRICES.gptTranscribePerMin + openaiNotes,
  },
};

const counts = [10, 100, 1000];
const SURVEY_POCKET = 150;
const WALK_POCKET = 50;
const DAILY_SECONDS = 3 * 3600;
const DAYS = 30;
const gptTranscribePerUserMonthCap = (DAILY_SECONDS / 60) * DAYS * PRICES.gptTranscribePerMin;

const scale = counts.map((n) => ({
  walks: n,
  survey_groq: usd(n * per.survey_clip_session_groq.usd),
  survey_openai_clips: usd(n * per.survey_clip_session_openai.usd),
  survey_live_10min: usd(n * per.survey_live_10min.usd),
  survey_live_hold: usd(n * per.survey_live_15min_hold.usd),
  walkthru_summary_only: usd(n * per.walkthru_summary_only.usd),
  walkthru_stt_plus_summary: usd(n * per.walkthru_walk.usd),
}));

const findings = {
  survey_live_hits_pocket_at: Math.floor(SURVEY_POCKET / per.survey_live_10min.usd),
  survey_live_hold_hits_pocket_at: Math.floor(SURVEY_POCKET / per.survey_live_15min_hold.usd),
  walkthru_stt_hits_pocket_at: Math.floor(WALK_POCKET / per.walkthru_walk.usd),
  walkthru_per_user_daily_cap_usd_per_month: usd(gptTranscribePerUserMonthCap),
  users_at_daily_cap_to_blow_50: Math.ceil(WALK_POCKET / gptTranscribePerUserMonthCap),
  survey_openai_user_cap_usd: 200,
  survey_openai_request_cap: 3000,
};

const report = {
  ran: new Date().toISOString(),
  live_key: false,
  pockets: { survey: SURVEY_POCKET, walkthru: WALK_POCKET },
  session,
  openai_turn_usd: usd(openaiTurn),
  openai_notes_usd: usd(openaiNotes),
  per,
  scale,
  findings,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'cost-scale.json'), JSON.stringify(report, null, 2));

const fmt = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const flag = (n, pocket) => (n > pocket ? ` **over ${fmt(pocket)}**` : '');

const md = [
  '# Cost per Talk session and per walk summary (10 / 100 / 1,000 walks)',
  '',
  'No live key. Prices and prompt text from the product files on 2026-12-07. Token estimate is `ceil(chars/4)`, the same rule as Survey `chatHoldMicros`. Pockets are the audit targets **$150 Survey / $50 Walkthru**, not Stripe plans.',
  '',
  '## Token counts from the files',
  '',
  `| Piece | Chars | Tokens |`,
  `| --- | --- | --- |`,
  `| Survey Talk system prompt | ${session.talk_system_chars} | ${session.talk_system_tokens} |`,
  `| One Talk turn in (system + tools + short clip) | — | ${session.talk_turn_in_tokens} |`,
  `| One Talk turn out (tool call + short confirm) | — | ${session.talk_turn_out_tokens} |`,
  `| Walkthru notes prompt head (no transcript) | ${session.notes_prompt_head_chars} | ${tokensFromChars(session.notes_prompt_head_chars)} |`,
  `| Notes in, 15 min transcript (~11.7k chars) | ${notesPromptChars} | ${notesInTokens} |`,
  `| Notes out (JSON summary) | — | ${notesOutTokens} |`,
  '',
  `One OpenAI Talk turn at gpt-4.1-mini: **${fmt(openaiTurn)}**. One gpt-6-luna summary: **${fmt(openaiNotes)}**.`,
  '',
  '## Cost of one session / one walk',
  '',
  '| Session | USD |',
  '| --- | --- |',
];
for (const [id, row] of Object.entries(per)) {
  md.push(`| ${id}: ${row.what} | ${fmt(row.usd)} |`);
}

md.push(
  '',
  '## Monthly at 10 / 100 / 1,000 walks',
  '',
  '| Walks | Survey Groq clips | Survey OpenAI clips | Survey live 10 min | Survey live hold | Walkthru summary only | Walkthru STT+summary |',
  '| --- | --- | --- | --- | --- | --- | --- |',
);
for (const row of scale) {
  md.push(
    `| ${row.walks} | ${fmt(row.survey_groq)} | ${fmt(row.survey_openai_clips)}${flag(row.survey_openai_clips, SURVEY_POCKET)} | ${fmt(row.survey_live_10min)}${flag(row.survey_live_10min, SURVEY_POCKET)} | ${fmt(row.survey_live_hold)}${flag(row.survey_live_hold, SURVEY_POCKET)} | ${fmt(row.walkthru_summary_only)} | ${fmt(row.walkthru_stt_plus_summary)}${flag(row.walkthru_stt_plus_summary, WALK_POCKET)} |`,
  );
}

md.push(
  '',
  '## What actually spends the pockets',
  '',
  `- **Survey live Talk** hits $150 at **${findings.survey_live_hits_pocket_at} sessions** of 10 min (or **${findings.survey_live_hold_hits_pocket_at}** if holds never settle). Clip Talk on Groq is still cents at 1,000 walks. OpenAI clip Talk at 1,000 walks is still under $150.`,
  `- **Walkthru Summary** (gpt-6-luna) is **${fmt(per.walkthru_summary_only.usd)}** per walk — **${fmt(scale[2].walkthru_summary_only)}** at 1,000 walks. Noise on a $50 pocket.`,
  `- **Walkthru cloud STT** is the spender: **${fmt(per.walkthru_walk.usd)}** per 15 min walk. **${fmt(scale[1].walkthru_stt_plus_summary)}** at 100 walks (ok). **${fmt(scale[2].walkthru_stt_plus_summary)}** at 1,000 walks — **over $50**.`,
  `- The 3-hour/day paid-ai-guard is **per user**. One user at that cap all month is **${fmt(findings.walkthru_per_user_daily_cap_usd_per_month)}** of gpt-transcribe. **${findings.users_at_daily_cap_to_blow_50} users** at the daily cap blow the $50 pocket. There is no product-wide monthly seconds cap.`,
  '- Survey Talk\'s own OpenAI cap defaults to **$200 per user** (SURVEY_AGENT_MONTHLY_CAP_USD), which is **above** the $150 product pocket. One live-Talk user can spend the suite.',
  '',
  '## Cut order if the pocket is the constraint',
  '',
  '1. Survey live (`gpt-realtime-2.1-mini`) — 100 sessions ≈ $150.',
  '2. Walkthru `gpt-transcribe` — local Whisper is $0; 1,000 walks of cloud STT ≈ $67.',
  '3. Survey OpenAI turns — grammar already in `offlineHelper.js` is $0.',
  '4. Walkthru notes model — keep or replace with the rule summary; it is cents.',
);
writeFileSync(join(outDir, 'cost-scale.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
