#!/usr/bin/env node
// Watch 4 probe (b): every product OpenAI call site in Survey + Walkthru.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const sites = [
  {
    app: 'Survey',
    file: 'supabase/functions/survey-agent/index.ts',
    line: 679,
    config: '133,169',
    endpoint: 'POST /v1/chat/completions',
    model: 'gpt-4.1-mini (SURVEY_AGENT_MODEL)',
    purpose: 'Talk turn: tools + item answers on the open drawing',
    replace: 'deterministic now',
    how: 'grammar-v2 already handles 42/48 spoken turns. Leftover notes (set_notes, ambiguous item) → small local model, not frontier.',
  },
  {
    app: 'Survey',
    file: 'supabase/functions/survey-agent/index.ts',
    line: 804,
    config: '190–206',
    endpoint: 'POST /v1/chat/completions (image)',
    model: 'gpt-4.1-mini (SURVEY_AGENT_VISION_MODEL, same default)',
    purpose: 'Look: photo of a sheet → text',
    replace: 'deterministic now',
    how: 'OCR + room/tag regex. Tiny vision only if OCR empty. Not frontier.',
  },
  {
    app: 'Survey',
    file: 'supabase/functions/survey-agent/index.ts',
    line: 548,
    config: '234–238',
    endpoint: 'POST /v1/audio/transcriptions',
    model: 'gpt-4o-mini-transcribe (SURVEY_AGENT_STT_MODEL)',
    purpose: 'PTT / hands-free clip → words',
    replace: 'small local model',
    how: 'whisper.cpp small+hint WER 0.161; medium 0.135. Then the tag extractor (probe a).',
  },
  {
    app: 'Survey',
    file: 'supabase/functions/survey-agent/index.ts',
    line: 491,
    config: '251–261',
    endpoint: 'POST /v1/audio/speech',
    model: 'gpt-4o-mini-tts voice marin (SURVEY_AGENT_TTS_MODEL)',
    purpose: 'Speak: read the reply aloud',
    replace: 'deterministic now',
    how: 'Device speechSynthesis / Pocket TTS. No model needed.',
  },
  {
    app: 'Survey',
    file: 'supabase/functions/survey-agent/index.ts',
    line: 602,
    config: '214–225',
    endpoint: 'POST /v1/realtime/client_secrets',
    model: 'gpt-realtime-2.1-mini (SURVEY_AGENT_LIVE_MODEL)',
    purpose: 'Live duplex WebRTC session; $1.50 hold',
    replace: 'frontier',
    how: 'Only if duplex is required. Else drop Live. PTT Talk already covers the job.',
  },
  {
    app: 'Survey',
    file: 'supabase/functions/_shared/surveyAgentLive.js',
    line: 86,
    config: '22–25',
    endpoint: 'nested in Live session.audio.input.transcription',
    model: 'gpt-4o-mini-transcribe (SURVEY_AGENT_LIVE_TRANSCRIBE_MODEL)',
    purpose: 'Chat transcript of the Live session',
    replace: 'frontier',
    how: 'Tied to Live. Drops with Live. Not a separate product surface.',
  },
  {
    app: 'Walkthru',
    file: 'apps/web/src/lib/openai-transcription-provider.ts',
    line: 113,
    config: '25,77',
    endpoint: 'POST /v1/audio/transcriptions',
    model: 'gpt-transcribe (WALKTHROUGH_OPENAI_TRANSCRIBE_MODEL)',
    purpose: 'Walk Transcribe: recording → words',
    replace: 'small local model',
    how: 'Same whisper.cpp path as Survey STT. Hints already exist (#857 only OpenAI gets them).',
  },
  {
    app: 'Walkthru',
    file: 'apps/web/src/lib/openai-transcription-provider.ts',
    line: 131,
    config: '42,87,205',
    endpoint: 'POST /v1/audio/transcriptions (2nd pass)',
    model: 'gpt-4o-transcribe-diarize (WALKTHROUGH_OPENAI_TIMING_MODEL, off unless "on")',
    purpose: 'Line times + speakers; ~$0.02/min extra',
    replace: 'deterministic now',
    how: 'Keep off. Even spread of words already used when timing is off. Do not turn on.',
  },
  {
    app: 'Walkthru',
    file: 'apps/web/src/lib/meeting-intelligence-server.ts',
    line: 233,
    config: '199–202,326',
    endpoint: 'POST /v1/responses',
    model: 'gpt-6-luna (WALKTHROUGH_OPENAI_NOTES_MODEL; fallback gpt-4.1-mini)',
    purpose: 'Summary notes JSON from transcript',
    replace: 'deterministic now',
    how: 'buildFallbackMeetingIntelligence + tag extractor. 1–3B leaks Zoom sections (#795). Not frontier.',
  },
  {
    app: 'Walkthru',
    file: 'apps/web/src/app/actions/tts-actions.ts',
    line: 80,
    config: 'TtsProviderIdentity.name may be "openai"',
    endpoint: 'none — enqueue only',
    model: 'tts-1 appears in tests only',
    purpose: 'Queue a TTS job; no product worker POSTs api.openai.com',
    replace: 'deterministic now',
    how: 'Not a live OpenAI spend site. Leave queued / device voice.',
  },
];

const counts = {
  deterministic_now: sites.filter((s) => s.replace === 'deterministic now').length,
  small_local_model: sites.filter((s) => s.replace === 'small local model').length,
  frontier: sites.filter((s) => s.replace === 'frontier').length,
};

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  note: 'Product fetch() sites only. scripts/ai-bench is not shipped. Groq paths omitted.',
  counts,
  sites,
};

writeFileSync(join(here, 'results/watch4-callsites.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 probe (b) — OpenAI call sites',
  '',
  `${payload.when}. Spend **$0**. Product code only (Survey edge + Walkthru web).`,
  '',
  `| Replaceability | Sites |`,
  `| --- | ---: |`,
  `| deterministic now | ${counts.deterministic_now} |`,
  `| small local model | ${counts.small_local_model} |`,
  `| frontier | ${counts.frontier} |`,
  '',
  '| App | file:line | Model | Purpose | Replace |',
  '| --- | --- | --- | --- | --- |',
];
for (const s of sites) {
  md.push(`| ${s.app} | \`${s.file}:${s.line}\` | ${s.model} | ${s.purpose} | **${s.replace}** |`);
}
md.push('');
md.push('Frontier is only Live. Everything else is local STT or rules. Comment on #2195 / Walkthu #843.');
writeFileSync(join(here, 'results/watch4-callsites.md'), md.join('\n'));
console.log(JSON.stringify(counts));
for (const s of sites) console.log(`${s.app} ${s.file}:${s.line} ${s.replace}`);
