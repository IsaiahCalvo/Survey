#!/usr/bin/env node
// Watch 4 — typical-mix Talk $ with measured 8/20 leftover vs watch-3 all-billed.
// Spend $0. Arithmetic only.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const TURNS = 400;
const LIVE_USD = 6.00;
const STT_LOOK_SPEAK = 0.80; // remainder of today's $6.80 after Live $6
const ALL_BILLED_20 = 0.0552;
const MIXED_20 = 0.022;
const POCKET = 150;

const allTalk = (TURNS / 20) * ALL_BILLED_20;
const mixTalk = (TURNS / 20) * MIXED_20;
const today = LIVE_USD + allTalk; // ~6.80 if Talk was all-billed; actual today used $6.80 with autocache
const withGrammar = LIVE_USD + mixTalk;
const usersToday = Math.floor(POCKET / 6.80);
const usersMix = Math.floor(POCKET / withGrammar);
const usersDropLive = Math.floor(POCKET / mixTalk);

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  turns_per_month: TURNS,
  leftover_rate: 8 / 20,
  talk_usd_all_billed: Number(allTalk.toFixed(3)),
  talk_usd_mixed_grammar: Number(mixTalk.toFixed(3)),
  live_usd: LIVE_USD,
  survey_usd_today_quoted: 6.80,
  survey_usd_with_grammar_skip: Number(withGrammar.toFixed(3)),
  users_on_150_today: usersToday,
  users_on_150_with_grammar: usersMix,
  users_on_150_drop_live_keep_leftover_talk: usersDropLive,
  note: 'Grammar skip saves ~$0.66 Talk / user. Live $6 still owns the $150 pocket (22 → 23 users). Drop Live: leftover Talk alone is $0.44 → 340 users.',
};

writeFileSync(join(here, 'results/watch4-talk-mix.json'), JSON.stringify(payload, null, 2));
writeFileSync(join(here, 'results/watch4-talk-mix.md'), [
  '# Watch 4 — typical mix Talk $ with 8/20 leftover',
  '',
  `${payload.when}. Spend **$0**. 400 Talk turns / month from probe 6. Per-20-turn $ from this run ($0.022 mixed) vs watch-3 all-billed ($0.0552).`,
  '',
  '| | Talk $/user | Survey $/user (Live $6 kept) | Users on $150 |',
  '| --- | ---: | ---: | ---: |',
  `| All 400 billed | $${payload.talk_usd_all_billed} | $6.80 quoted | **${usersToday}** |`,
  `| Mixed 8/20 leftover | **$${payload.talk_usd_mixed_grammar}** | **$${payload.survey_usd_with_grammar_skip}** | **${usersMix}** |`,
  `| Drop Live, leftover Talk only | $${payload.talk_usd_mixed_grammar} | $${payload.talk_usd_mixed_grammar} | **${usersDropLive}** |`,
  '',
  payload.note,
].join('\n'));
console.log(JSON.stringify(payload, null, 2));
