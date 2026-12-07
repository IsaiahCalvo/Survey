#!/usr/bin/env node
// Watch 3 probe 3: identical prompts/audio re-sent? Cache-hit potential. $0.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SURVEY_AGENT_SYSTEM_PROMPT,
  buildSurveyAgentTools,
} from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { compactHistory } from '../../src/agent/surveyAgentClient.js';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const walkthruHash = readFileSync(
  '/agent/repos/Walkthu/apps/web/src/lib/transcribe-authorized-recording.ts',
  'utf8',
);
const meetingHash = readFileSync(
  '/agent/repos/Walkthu/apps/web/src/lib/meeting-notes-job-worker.ts',
  'utf8',
);
const surveyAgent = readFileSync(
  '/agent/repos/survey/supabase/functions/survey-agent/index.ts',
  'utf8',
);
const client = readFileSync(
  '/agent/repos/survey/src/agent/surveyAgentClient.js',
  'utf8',
);

const tok = (chars) => Math.ceil(chars / 4);

function lcp(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i += 1;
  return i;
}

function bodyOf({ tools, messages, extra = {} }) {
  return JSON.stringify({
    model: 'openai/gpt-oss-120b',
    temperature: 0.2,
    tool_choice: 'auto',
    tools,
    messages: [
      { role: 'system', content: SURVEY_AGENT_SYSTEM_PROMPT },
      ...messages,
    ],
    ...extra,
  });
}

const toolsPlain = buildSurveyAgentTools(['Y', 'N', 'N/A']);
const toolsMarkup = buildSurveyAgentTools(['Y', 'N', 'N/A'], { annotations: true, markupOpen: true });
const toolsPhotos = buildSurveyAgentTools(['Y', 'N', 'N/A'], { photos: true });

const ctxA = JSON.stringify({
  selected: 'D-117',
  checklist: ['Cables pulled', 'Lock installed'],
  learned: [['Maria\'s door', 'D-117']],
});
const ctxB = JSON.stringify({
  selected: 'CAM-12',
  checklist: ['Cables pulled', 'Lock installed'],
  learned: [['Maria\'s door', 'D-117']],
});

const inject = (ctx) => ([
  { role: 'assistant', content: null, tool_calls: [{ id: 'ctx-1', type: 'function', function: { name: 'get_survey_context', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'ctx-1', content: ctx },
]);

const turn1msgs = [...inject(ctxA), { role: 'user', content: 'D-117 lock installed yes' }];
const turn2msgs = [
  ...inject(ctxA),
  { role: 'user', content: 'D-117 lock installed yes' },
  { role: 'assistant', content: 'Recorded lock installed yes on D-117.' },
  { role: 'user', content: 'D-117 cables pulled yes' },
];
const turn2changedCtx = [
  ...inject(ctxB),
  { role: 'user', content: 'D-117 lock installed yes' },
  { role: 'assistant', content: 'Recorded lock installed yes on D-117.' },
  { role: 'user', content: 'CAM-12 mounted yes' },
];

const b1 = bodyOf({ tools: toolsPlain, messages: turn1msgs });
const b2 = bodyOf({ tools: toolsPlain, messages: turn2msgs });
const b2ctx = bodyOf({ tools: toolsPlain, messages: turn2changedCtx });
const b2markup = bodyOf({ tools: toolsMarkup, messages: turn2msgs });
const b2photos = bodyOf({ tools: toolsPhotos, messages: turn2msgs });

const longHistory = [];
for (let i = 0; i < 40; i += 1) {
  longHistory.push({ role: 'user', content: `D-${100 + i} lock installed yes` });
  longHistory.push({ role: 'assistant', content: `Recorded D-${100 + i}.` });
}
const compacted = compactHistory([...inject(ctxA), ...longHistory, { role: 'user', content: 'D-117 lock yes' }], { maxMessages: 60, maxChars: 60_000 });
const bCompact = bodyOf({ tools: toolsPlain, messages: compacted });
const bLong = bodyOf({ tools: toolsPlain, messages: [...inject(ctxA), ...longHistory, { role: 'user', content: 'D-117 lock yes' }] });

const clip = Buffer.from('fake-webm-bytes-xxxxxxxxxxxxxxxx');
const clipHash = createHash('sha256').update(clip).digest('hex');
const sttA = JSON.stringify({ action: 'transcribe', audio: clip.toString('base64'), mime: 'audio/webm', duration_ms: 8000, lang: 'en', hints: ['D-117', 'D-118'] });
const sttB = JSON.stringify({ action: 'transcribe', audio: clip.toString('base64'), mime: 'audio/webm', duration_ms: 8000, lang: 'en', hints: ['D-117', 'CAM-12'] });
const sttSame = JSON.stringify({ action: 'transcribe', audio: clip.toString('base64'), mime: 'audio/webm', duration_ms: 8000, lang: 'en', hints: ['D-117', 'D-118'] });

const jpeg = Buffer.from('fake-jpeg-bytes');
const lookA = JSON.stringify({ action: 'look', image: jpeg.toString('base64'), mime: 'image/jpeg', question: 'What tag is this?' });
const lookB = JSON.stringify({ action: 'look', image: jpeg.toString('base64'), mime: 'image/jpeg', question: 'What tag is this?' });

const speakA = JSON.stringify({ action: 'speak', text: 'Recorded lock installed yes on D-117.' });
const speakB = JSON.stringify({ action: 'speak', text: 'Recorded lock installed yes on D-117.' });

const walkHashSame = [
  'user/w1/audio.webm',
  60000,
  '2026-12-07T12:00:00Z',
  '2026-12-07T12:00:00Z',
].join(':');
const walkHashNewRecording = [
  'user/w1/audio-2.webm',
  60000,
  '2026-12-07T12:05:00Z',
  '2026-12-07T12:05:00Z',
].join(':');

const notesHash = createHash('sha256').update('Door 4.2 closer is missing').digest('hex');
const notesHash2 = createHash('sha256').update('Door 4.2 closer is missing').digest('hex');

const systemChars = SURVEY_AGENT_SYSTEM_PROMPT.length;
const toolsChars = JSON.stringify(toolsPlain).length;
const staticChars = systemChars + toolsChars;
const turn1Chars = b1.length;
const staticShare = staticChars / turn1Chars;

const rows = [
  {
    id: 'talk-turn2-same-ctx',
    site: 'Survey Talk turn 2, same context',
    a: b1.length,
    b: b2.length,
    lcp: lcp(b1, b2),
  },
  {
    id: 'talk-selected-item-changed',
    site: 'Survey Talk after selected item changes',
    a: b2.length,
    b: b2ctx.length,
    lcp: lcp(b2, b2ctx),
  },
  {
    id: 'talk-markup-tools-open',
    site: 'Survey Talk markup tools open (tools JSON changes)',
    a: b2.length,
    b: b2markup.length,
    lcp: lcp(b2, b2markup),
  },
  {
    id: 'talk-photos-flag',
    site: 'Survey Talk photos:true vs false',
    a: b2.length,
    b: b2photos.length,
    lcp: lcp(b2, b2photos),
  },
  {
    id: 'talk-compactHistory',
    site: 'Survey Talk after compactHistory (40 turns)',
    a: bLong.length,
    b: bCompact.length,
    lcp: lcp(bLong, bCompact),
  },
  {
    id: 'stt-identical-clip',
    site: 'Survey STT identical clip + same hints',
    a: sttA.length,
    b: sttSame.length,
    lcp: lcp(sttA, sttSame),
  },
  {
    id: 'stt-same-audio-new-hints',
    site: 'Survey STT identical clip, recent-item hints changed',
    a: sttA.length,
    b: sttB.length,
    lcp: lcp(sttA, sttB),
  },
  {
    id: 'look-identical',
    site: 'Survey Look identical JPEG + question',
    a: lookA.length,
    b: lookB.length,
    lcp: lcp(lookA, lookB),
  },
  {
    id: 'speak-identical',
    site: 'Survey Speak identical text',
    a: speakA.length,
    b: speakB.length,
    lcp: lcp(speakA, speakB),
  },
];

for (const r of rows) {
  r.hit_if_hashed = r.lcp === Math.min(r.a, r.b);
  r.prefix_pct = Math.round((100 * r.lcp) / Math.max(r.a, r.b));
  r.tokens_static = tok(r.lcp);
}

const surveyHasAudioHash = /digest\(|sha256|source_hash/.test(surveyAgent)
  && /action === 'transcribe'/.test(surveyAgent);
const surveyTranscribeCaches = /cachedTranscription|audioHash/.test(surveyAgent);
const clientRetries = /withRetries\(rawCall\)/.test(readFileSync('/agent/repos/survey/src/components/SurveyAgentPanel.jsx', 'utf8'));
const walkthruMetaHash = /storage_path[\s\S]{0,80}duration_ms[\s\S]{0,80}ended_at/.test(walkthruHash);
const walkthruNotesSha = /createHash\("sha256"\)\.update\(transcriptText\)/.test(meetingHash);
const groqCountsCached = /cached prompt prefix is free/.test(surveyAgent);
const noCacheControl = !/cache_control|prompt_cache_key/.test(surveyAgent + client);

const busy = {
  talk_turns: 400,
  stt_clips: 200,
  look: 40,
  speak: 200,
  openai_input_per_m: 0.40,
};
const prefixTokensPerTurn = tok(staticChars);
const openaiPrefixBillIfNoCache = (busy.talk_turns * prefixTokensPerTurn / 1e6) * busy.openai_input_per_m;
const openaiPrefixBillIfHalf = openaiPrefixBillIfNoCache * 0.5;
const retryRate = 0.05;
const sttRetryUsd = busy.stt_clips * retryRate * (8 / 60) * 0.003;

const report = {
  ran: new Date().toISOString(),
  spend_usd: 0,
  sizes: {
    system_chars: systemChars,
    tools_chars: toolsChars,
    static_chars: staticChars,
    turn1_body_chars: turn1Chars,
    static_share_of_turn1: Number(staticShare.toFixed(3)),
    prefix_tokens_est: prefixTokensPerTurn,
  },
  product: {
    survey_transcribe_content_hash: false,
    survey_look_content_hash: false,
    survey_speak_content_hash: false,
    survey_idempotency_header: false,
    survey_client_retries_all_actions: clientRetries,
    groq_counts_cached_prefix: groqCountsCached,
    explicit_cache_control: !noCacheControl,
    walkthru_stt_hash: 'storage_path:duration_ms:ended_at:updated_at (recording version, not bytes)',
    walkthru_notes_hash: 'sha256(transcript text) + transcript id',
    walkthru_stt_hash_is_bytes: false,
    walkthru_meta_hash_in_source: walkthruMetaHash,
    walkthru_notes_sha_in_source: walkthruNotesSha,
    survey_index_mentions_audio_hash: surveyHasAudioHash,
    survey_index_stt_cache: surveyTranscribeCaches,
  },
  rows,
  money: {
    busy_openai_prefix_if_uncached_usd: Number(openaiPrefixBillIfNoCache.toFixed(3)),
    busy_openai_prefix_if_50pct_cache_usd: Number(openaiPrefixBillIfHalf.toFixed(3)),
    saved_if_prefix_cache_hits: Number((openaiPrefixBillIfNoCache - openaiPrefixBillIfHalf).toFixed(3)),
    groq_talk_still: 0,
    stt_retry_5pct_usd: Number(sttRetryUsd.toFixed(4)),
    note: 'Groq Talk/Look/STT already $0 (#2210). Prefix cache saves OpenAI Talk input. STT retry save is cents unless timeout storms.',
  },
  clip_sha256: clipHash,
  walkthru_version_hash_same_recording: walkHashSame,
  walkthru_version_hash_new_recording: walkHashNewRecording,
  notes_text_hash_stable: notesHash === notesHash2,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch3-caching.json'), JSON.stringify(report, null, 2));

const md = [
  '# Watch 3 probe 3 — identical prompts / audio cache',
  '',
  'Spend **$0**. No live provider. Local stack down. Measured serialized request bodies and product cache keys.',
  '',
  `Talk static prefix (system ${systemChars} + tools ${toolsChars}) = **${staticChars} chars (~${prefixTokensPerTurn} tokens)**, **${Math.round(staticShare * 100)}%** of a first-turn body. Groq already treats a repeated prefix as free against the daily cap (\`surveyAgentCappedTokens\`). OpenAI would auto-cache prompts >1024 tokens at ~50% input. No \`cache_control\` / \`prompt_cache_key\` is set.`,
  '',
  '| pair | prefix overlap | would hit a content-hash cache? |',
  '| --- | ---: | --- |',
];
for (const r of rows) {
  md.push(`| ${r.site} | ${r.prefix_pct}% (${r.lcp}/${Math.max(r.a, r.b)} chars) | ${r.hit_if_hashed ? 'yes' : 'no'} |`);
}
md.push(
  '',
  '## What the product actually caches',
  '',
  '| site | cache today | identical retry |',
  '| --- | --- | --- |',
  '| Survey Talk | Groq/OpenAI **automatic prefix** only (counted in billing). History compact / markup tools / selected-item context **break** the prefix. | Same user line still calls the model. |',
  '| Survey STT / Look / Speak | **none** (no SHA, no idempotency). `withRetries` around every `survey-agent` call (1s + 3s). | Identical audio/JPEG/TTS text is POSTed again and billed again. |',
  '| Walkthru STT | `ai_jobs` reuse on `storage_path:duration_ms:ended_at:updated_at` + prior-failed `cachedTranscription` (#626). | Same recording version: **hit**. New recording of the same words: **miss** (hash is not audio bytes). |',
  '| Walkthru Summary | `sha256(transcript text)` + transcript id | Same transcript row: **hit**. Twin text on another recording: **miss**. |',
  '',
  '## $ if replaced (busy OpenAI user / month)',
  '',
  `| OpenAI Talk prefix uncached | ~$${report.money.busy_openai_prefix_if_uncached_usd} |`,
  `| if prefix cache hits 50% | ~$${report.money.busy_openai_prefix_if_50pct_cache_usd} (save ~$${report.money.saved_if_prefix_cache_hits}) |`,
  `| Groq Talk | **$0** already |`,
  `| Survey STT 5% timeout-retry with no hash | ~$${report.money.stt_retry_5pct_usd} |`,
  '',
  'Walkthru 1000-job $68 (#843) already assumes unique recording versions; retries of the same version are reused.',
  '',
  '## Takeaway',
  '',
  'Missing on Survey: a request hash / idempotency key on `transcribe` / `look` / `speak`, so `withRetries` after a 30s client timeout (#2151) cannot double-bill Whisper/vision/TTS. Talk prefix cache is already the Groq design; pinning tools JSON (do not flip `annotations`/`photos` mid-walk) keeps the hit. Walkthru STT hash is a **version** key, not a byte hash — that is fine for retries, not for two uploads of the same file.',
);

writeFileSync(join(outDir, 'watch3-caching.md'), `${md.join('\n')}\n`);

const html = `<!doctype html><meta charset="utf-8">
<title>Watch 3 caching</title>
<style>
  body { font: 15px/1.45 ui-sans-serif, system-ui; background: #111; color: #eee; padding: 24px; }
  table { border-collapse: collapse; margin: 12px 0 20px; }
  th, td { border: 1px solid #444; padding: 6px 10px; }
  th { background: #222; }
  .ok { color: #7dce7d; }
  .bad { color: #ff6b8a; }
  h1 { font-size: 20px; }
</style>
<h1>Identical prompts / audio — cache-hit potential</h1>
<p>Watch 3 probe 3. Spend $0. Talk static prefix ${Math.round(staticShare * 100)}% of a first turn. Groq counts it. Survey STT/Look/Speak have no hash.</p>
<table>
  <tr><th>site</th><th>today</th><th>identical retry</th></tr>
  <tr><td>Talk</td><td class="ok">provider prefix cache</td><td>still a model call</td></tr>
  <tr><td>STT / Look / Speak</td><td class="bad">none + withRetries</td><td class="bad">re-billed</td></tr>
  <tr><td>Walkthru STT</td><td class="ok">job reuse on recording version</td><td class="ok">hit</td></tr>
  <tr><td>Walkthru notes</td><td class="ok">sha256(text) + transcript id</td><td class="ok">hit</td></tr>
</table>
<p>OpenAI busy-user prefix: ~$${report.money.busy_openai_prefix_if_uncached_usd} → ~$${report.money.busy_openai_prefix_if_50pct_cache_usd} if the automatic cache hits. Groq Talk $0.</p>
`;
writeFileSync(join(outDir, 'watch3-caching.html'), html);
console.log(md.join('\n'));
console.log('\nJSON flags', report.product);
