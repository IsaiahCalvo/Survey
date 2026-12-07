#!/usr/bin/env node
// (a) Monthly OpenAI $ at 10 / 50 / 200 active users vs $150 Survey / $50 Walkthru.
// Spend $0. Rates from watch 4 budget (busy field tech mix).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const MIX = {
  survey_talk_turns: 400,
  survey_live: 4,
  survey_stt_clips: 200,
  survey_stt_sec: 200 * 8,
  survey_looks: 40,
  survey_speak: 200,
  walkthru_walks: 12,
  walkthru_min: 12 * 20,
};

const PER_USER = {
  survey_talk_cached: 0.104,
  survey_talk_uncached: 0.784,
  survey_look: 0.32,
  survey_stt: 0.08,
  survey_speak: 0.30,
  survey_live: 6.00,
  walkthru_stt: 1.08,
  walkthru_notes: 0.009,
};

const PER_USE = {
  survey_talk_cached: PER_USER.survey_talk_cached / MIX.survey_talk_turns,
  survey_look: PER_USER.survey_look / MIX.survey_looks,
  survey_stt_clip: PER_USER.survey_stt / MIX.survey_stt_clips,
  survey_speak: PER_USER.survey_speak / MIX.survey_speak,
  survey_live: 1.5,
  walkthru_stt_min: 0.0045,
  walkthru_notes: PER_USER.walkthru_notes / MIX.walkthru_walks,
};

const SURVEY_TODAY = +(PER_USER.survey_talk_cached + PER_USER.survey_look + PER_USER.survey_stt + PER_USER.survey_speak + PER_USER.survey_live).toFixed(3);
const WALKTHU_TODAY = +(PER_USER.walkthru_stt + PER_USER.walkthru_notes).toFixed(3);
const SURVEY_AFTER = 0.05; // leftover notes after grammar skip + drop Live + local STT/TTS/OCR
const WALKTHU_AFTER = 0;

const POCKET = { survey: 150, walkthru: 50 };
const USERS = [10, 50, 200];

function row(n, perUser, pocket) {
  const spend = +(n * perUser).toFixed(2);
  const delta = +(pocket - spend).toFixed(2);
  return {
    users: n,
    per_user: perUser,
    spend,
    pocket,
    over: spend > pocket,
    remaining_or_over: delta,
    users_the_pocket_covers: perUser > 0 ? Math.floor(pocket / perUser) : Infinity,
  };
}

const survey = USERS.map((n) => row(n, SURVEY_TODAY, POCKET.survey));
const walkthu = USERS.map((n) => row(n, WALKTHU_TODAY, POCKET.walkthru));
const surveyAfter = USERS.map((n) => row(n, SURVEY_AFTER, POCKET.survey));
const walkthuAfter = USERS.map((n) => row(n, WALKTHU_AFTER, POCKET.walkthru));

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  mix: MIX,
  per_use: PER_USE,
  per_typical_user_month: { ...PER_USER, survey_today: SURVEY_TODAY, walkthu_today: WALKTHU_TODAY },
  pockets: POCKET,
  survey_today: survey,
  walkthu_today: walkthu,
  survey_after_replacement: surveyAfter,
  walkthu_after_replacement: walkthuAfter,
};

writeFileSync(join(here, 'results/watch4-users.json'), JSON.stringify(payload, null, 2));

const money = (n) => `$${n.toFixed(2)}`;
const md = [
  '# Watch 4 (a) — monthly OpenAI $ at 10 / 50 / 200 users',
  '',
  `${payload.when}. Spend **$0**. Busy-tech mix: 400 Talk, 4 Live, 200×8 s STT, 40 Look, 200 Speak; 12 walks × 20 min + 12 summaries. Call-site rates from watch 4 budget. Pockets **$150 Survey / $50 Walkthru**.`,
  '',
  '## Per use (OpenAI list)',
  '',
  '| Call | $ |',
  '| --- | ---: |',
  `| Survey Talk turn (prefix cached) | ${PER_USE.survey_talk_cached.toFixed(5)} |`,
  `| Survey Look | ${PER_USE.survey_look.toFixed(3)} |`,
  `| Survey STT 8 s clip | ${PER_USE.survey_stt_clip.toFixed(4)} |`,
  `| Survey Speak | ${PER_USE.survey_speak.toFixed(4)} |`,
  `| Survey Live session | **${PER_USE.survey_live.toFixed(2)}** |`,
  `| Walkthru STT / min | ${PER_USE.walkthru_stt_min.toFixed(4)} |`,
  `| Walkthru Summary | ${PER_USE.walkthru_notes.toFixed(4)} |`,
  '',
  `Typical user / month: Survey **${money(SURVEY_TODAY)}** (Live is ${money(PER_USER.survey_live)} of that). Walkthru **${money(WALKTHU_TODAY)}** (STT is ${money(PER_USER.walkthru_stt)}).`,
  '',
  '## Survey $150',
  '',
  '| Users | Spend | Pocket | Status | Users $150 covers |',
  '| ---: | ---: | ---: | --- | ---: |',
];
for (const r of survey) {
  md.push(`| ${r.users} | ${money(r.spend)} | $150 | ${r.over ? `**over by ${money(-r.remaining_or_over)}**` : `under by ${money(r.remaining_or_over)}`} | ${r.users_the_pocket_covers} |`);
}
md.push('');
md.push('## Walkthru $50');
md.push('');
md.push('| Users | Spend | Pocket | Status | Users $50 covers |');
md.push('| ---: | ---: | ---: | --- | ---: |');
for (const r of walkthu) {
  md.push(`| ${r.users} | ${money(r.spend)} | $50 | ${r.over ? `**over by ${money(-r.remaining_or_over)}**` : `under by ${money(r.remaining_or_over)}`} | ${r.users_the_pocket_covers} |`);
}
md.push('');
md.push('## After the replacement map (drop Live, local STT/TTS, grammar skip, OCR Look, rules Summary)');
md.push('');
md.push('| App | 10 | 50 | 200 | Pocket |');
md.push('| --- | ---: | ---: | ---: | ---: |');
md.push(`| Survey @ $${SURVEY_AFTER}/user | ${money(surveyAfter[0].spend)} | ${money(surveyAfter[1].spend)} | ${money(surveyAfter[2].spend)} | $150 covers **${Math.floor(150 / SURVEY_AFTER)}** |`);
md.push(`| Walkthru @ $0/user | $0 | $0 | $0 | unlimited |`);
md.push('');
md.push('10 typical users fit both pockets today. 50 Survey users blow $150 by **$190** (Live). 50 Walkthru users blow $50 by **$4.45** (STT). 200 is 9× Survey / 4× Walkthru. No new issue: #2195 / Walkthu #843.');
writeFileSync(join(here, 'results/watch4-users.md'), md.join('\n'));
console.log(JSON.stringify({ SURVEY_TODAY, WALKTHU_TODAY, survey: survey.map((r) => [r.users, r.spend, r.over]), walkthu: walkthu.map((r) => [r.users, r.spend, r.over]) }));
