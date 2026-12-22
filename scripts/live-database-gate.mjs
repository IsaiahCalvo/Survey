#!/usr/bin/env node
// Keeps a database update from taking the live apps down.
//
// On 2026-12-22 a deploy applied three migrations while the live database was
// already slow. Each migration makes the data API (PostgREST) read the whole
// table map again. The slow machine could not finish that read in time, so
// every data call in Survey, Walkthru and Plot answered 503 (PGRST002) for
// seven hours, until the project was restarted by hand (KAL-974).
//
//   before   Before the migrations: the data API must answer quickly. If it
//            does not, stop here. Nothing has changed yet, and Deploy
//            production asks again in 15 minutes.
//   after    After the migrations: wait for the data API to answer again.
//   recover  From the hourly monitor, when the data API does not answer.
//
// `after` and `recover` restart the project once if it stays down, but only
// when DB_AUTO_RESTART is "on". A restart loses no data and costs nothing. It
// cuts every connection for about a minute, which is why they wait first and
// restart only an API that answers nothing at all.

import { pathToFileURL } from 'node:url';

export const LIMITS = {
  tryMs: 15_000,
  // A normal answer takes 0.1 to 0.7 s. On 2026-12-22 it took 8 to 20 s in
  // the minutes before the outage.
  slowMs: 3_000,
  beforeTries: 5,
  beforeRounds: 3,
  beforeRestMs: 30_000,
  goodInARow: 3,
  everyMs: 5_000,
  afterMs: 5 * 60_000,
  restartMs: 10 * 60_000,
};

const middle = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
const sleepFor = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function makeProbe({ url, key, fetchImpl = fetch, now = Date.now, limits = LIMITS }) {
  return async () => {
    const start = now();
    try {
      const response = await fetchImpl(`${url}/rest/v1/documents?select=id&limit=1`, {
        headers: { apikey: key },
        signal: AbortSignal.timeout(limits.tryMs),
      });
      await response.arrayBuffer();
      return { ok: response.ok, status: response.status, ms: now() - start };
    } catch {
      return { ok: false, status: 0, ms: now() - start };
    }
  };
}

export async function checkBefore({ probe, sleep = sleepFor, log = console.log, limits = LIMITS }) {
  for (let round = 1; round <= limits.beforeRounds; round += 1) {
    if (round > 1) await sleep(limits.beforeRestMs);
    const answers = [];
    for (let i = 0; i < limits.beforeTries; i += 1) answers.push(await probe());
    const failed = answers.filter((answer) => !answer.ok).length;
    const ms = middle(answers.map((answer) => answer.ms));
    log(`Round ${round}: ${failed} of ${answers.length} calls failed, middle answer ${ms} ms.`);
    if (failed === 0 && ms < limits.slowMs) return true;
  }
  return false;
}

export async function waitUntilUp({ probe, forMs, sleep = sleepFor, now = Date.now, limits = LIMITS }) {
  const end = now() + forMs;
  let good = 0;
  for (;;) {
    good = (await probe()).ok ? good + 1 : 0;
    if (good >= limits.goodInARow) return true;
    if (now() >= end) return false;
    await sleep(limits.everyMs);
  }
}

export async function bringBack({
  probe, restart, mayRestart, sleep = sleepFor, now = Date.now, log = console.log, limits = LIMITS,
}) {
  const wait = (forMs) => waitUntilUp({ probe, forMs, sleep, now, limits });
  if (await wait(limits.afterMs)) return 'up';

  // Some calls still get through: slow, but not down. A restart would cut
  // people off for nothing.
  const answers = [];
  for (let i = 0; i < limits.goodInARow; i += 1) answers.push(await probe());
  if (answers.some((answer) => answer.ok)) return 'slow';

  if (!mayRestart) return 'down';
  log('The data API answers nothing. Restarting the project once.');
  await restart();
  // Let the old one go first, or its last answers would count as "up".
  await sleep(30_000);
  return (await wait(limits.restartMs)) ? 'restarted' : 'down';
}

export function makeRestart({ projectRef, token, fetchImpl = fetch }) {
  return async () => {
    const response = await fetchImpl(`https://api.supabase.com/v1/projects/${projectRef}/restart`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Supabase refused the restart: HTTP ${response.status}`);
  };
}

const WORDS = {
  up: 'The data API answers.',
  slow: 'The data API answers only some calls. Not restarted. Run no migration until it is quick again.',
  restarted: 'The data API was down, so the project was restarted. It answers again.',
  down: 'The data API is down. Restart the project in Supabase: Project Settings, General, Restart project.',
};

async function main() {
  const mode = process.argv[2];
  const { SUPABASE_PROJECT_ID, SUPABASE_ANON_KEY, SUPABASE_ACCESS_TOKEN, DB_AUTO_RESTART } = process.env;
  if (!['before', 'after', 'recover'].includes(mode)) throw new Error('Usage: live-database-gate.mjs before | after | recover');
  if (!/^[a-z0-9]{20}$/.test(SUPABASE_PROJECT_ID ?? '')) throw new Error('Set SUPABASE_PROJECT_ID');
  if (!SUPABASE_ANON_KEY) throw new Error('Set SUPABASE_ANON_KEY');
  const probe = makeProbe({ url: `https://${SUPABASE_PROJECT_ID}.supabase.co`, key: SUPABASE_ANON_KEY });

  if (mode === 'before') {
    if (await checkBefore({ probe })) return;
    console.log('::error::The live database is slow or down, so no migration was run. Nothing changed. Deploy production tries again in 15 minutes.');
    process.exitCode = 1;
    return;
  }

  const result = await bringBack({
    probe,
    restart: makeRestart({ projectRef: SUPABASE_PROJECT_ID, token: SUPABASE_ACCESS_TOKEN }),
    mayRestart: DB_AUTO_RESTART === 'on' && Boolean(SUPABASE_ACCESS_TOKEN),
  });
  console.log(`${result === 'up' ? '' : result === 'restarted' ? '::warning::' : '::error::'}${WORDS[result]}`);
  if (result === 'slow' || result === 'down') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
