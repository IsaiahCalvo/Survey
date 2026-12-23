// evals/db/play.mjs — plays the calls run.mjs --record kept back at a steady
// rate, against any Supabase address. machine.mjs uses it on the local stack,
// free.mjs on a real free project.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { HEAVY, PASSWORD } from './run.mjs';
import { ACTION_MIX } from './score.mjs';

const GIVE_UP_MS = 60_000;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const roleOf = (authorization = '') => {
  try { return JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()).role; } catch { return ''; }
};
export const quantile = (sorted, share) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0);

// The same made-up people arrive at the same moments for the same seed, so two
// runs differ only by the machine.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sign-ins are the player's own, and no server functions run on either machine.
export function readRecording(file) {
  const actions = JSON.parse(fs.readFileSync(file, 'utf8')).actions
    .map(({ name, calls = [] }) => ({ weight: ACTION_MIX[name] || 0, calls: calls.filter((call) => !/^\/(auth\/v1\/token|functions)/.test(call.path)) }))
    .filter(({ weight, calls }) => weight && calls.length);
  if (!actions.length) throw new Error(`no calls in ${file}; run run.mjs --label recorded --record first`);
  return actions;
}

/** Signs in and returns `check()` and `play(rate, minutes)`. `keys` holds the target's own two keys. */
export async function openPlayer({ url, keys, actions, seed = 1, listen = 'notes' }) {
  const random = randomFrom(seed);
  const weights = actions.reduce((sum, { weight }) => sum + weight, 0);
  const callsPerAction = actions.reduce((sum, { weight, calls }) => sum + weight * calls.length, 0) / weights;
  const pick = () => {
    let at = random() * weights;
    return actions.find(({ weight }) => (at -= weight) <= 0) || actions[0];
  };

  const client = createClient(url, keys.anon, { auth: { persistSession: false } });
  let bearer = '';
  let person = '';
  const signIn = async () => {
    const { data, error } = await client.auth.signInWithPassword({ email: HEAVY, password: PASSWORD });
    if (error) throw error;
    bearer = `Bearer ${data.session.access_token}`;
    person = data.user.id;
  };
  await signIn();
  // A token lasts an hour; a long run needs new ones.
  const renew = setInterval(() => signIn().catch(() => {}), 40 * 60_000);
  // One open app listens, as on any day: for the notes the tables post
  // (KAL-985), or for the change poll that installed older apps still start.
  const join = () => new Promise((resolve, reject) => {
    const channel = listen === 'poll'
      ? client.channel('machine-eval').on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, () => {})
      : client.channel(`rows:user:${person}`, { config: { private: true } }).on('broadcast', { event: 'rows' }, () => {});
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') resolve();
      else if (status !== 'CLOSED') reject(error || new Error(`listener: ${status}`));
    });
  });
  // A new project makes its live tables only once someone joins.
  for (let i = 0; listen !== 'none'; i += 1) {
    try { await join(); break; } catch (error) { if (i >= 20) throw error; }
    await client.removeAllChannels();
    await sleep(10_000);
  }

  // Each call goes out as the person or the server it was recorded for.
  const headersFor = (headers) => {
    const role = roleOf(headers.authorization);
    const { apikey, authorization, ...rest } = headers;
    if (role === 'service_role') return { ...rest, apikey: keys.service, authorization: `Bearer ${keys.service}` };
    return { ...rest, apikey: keys.anon, ...(role ? { authorization: role === 'authenticated' ? bearer : `Bearer ${keys.anon}` } : {}) };
  };

  // Every recorded call once, slowly. None is refused on the local stack, so a
  // refusal means the copy lacks something and the machine would do less work.
  const check = async () => {
    const refused = new Map();
    const seen = new Set();
    for (const call of actions.flatMap(({ calls }) => calls)) {
      const key = `${call.method} ${call.path} ${call.body || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const res = await fetch(url + call.path, { method: call.method, headers: headersFor(call.headers), body: call.body ? Buffer.from(call.body, 'base64') : undefined, signal: AbortSignal.timeout(GIVE_UP_MS) });
      const text = await res.text();
      if (res.status < 400) continue;
      const kind = `${call.method} ${call.path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '…')} ${res.status} ${text.slice(0, 160)}`;
      refused.set(kind, (refused.get(kind) || 0) + 1);
    }
    return { calls: seen.size, refused: [...refused].map(([kind, count]) => `${count} x ${kind}`) };
  };

  const play = async (rate, minutes) => {
    const waits = [];
    const statuses = {};
    const open = new Set();
    const count = (status) => { statuses[status] = (statuses[status] || 0) + 1; };
    // What a person would notice: a call that failed or took ten seconds.
    const trouble = [];
    const note = (call, status, began) => {
      const ms = Date.now() - began;
      if (status < 500 && ms < 10_000) return;
      if (trouble.length < 40) trouble.push(`${new Date(began).toISOString().slice(11, 19)} ${call.method} ${call.path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '…')} ${status} ${ms} ms`);
    };
    const send = (call) => {
      const started = Date.now();
      const done = (status) => { count(status); note(call, status, started); };
      const request = fetch(url + call.path, {
        method: call.method, headers: headersFor(call.headers), body: call.body ? Buffer.from(call.body, 'base64') : undefined, signal: AbortSignal.timeout(GIVE_UP_MS),
      }).then(async (res) => { await res.arrayBuffer(); done(res.status); }).catch((error) => done(`no answer (${error.cause?.code || error.name})`))
        .then(() => { waits.push(Date.now() - started); open.delete(request); });
      open.add(request);
    };
    const started = Date.now();
    let sent = 0;
    while (Date.now() - started < minutes * 60_000) {
      const { calls } = pick();
      for (const call of calls) setTimeout(() => { sent += 1; send(call); }, call.at);
      // Unevenly spaced, as people are, at the asked-for rate on average.
      const gap = (0.5 + random()) * (callsPerAction / rate) * 60_000;
      await sleep(Math.min(gap, Math.max(0, started + minutes * 60_000 - Date.now())));
    }
    const seconds = (Date.now() - started) / 1000;
    await Promise.race([Promise.all(open), sleep(GIVE_UP_MS)]); // the last calls' answers count too
    const sorted = [...waits].sort((a, b) => a - b);
    return {
      seconds, askedPerMinute: rate, sentPerMinute: Math.round((sent / seconds) * 60), answered: waits.length, stillWaiting: open.size,
      failed: Object.entries(statuses).reduce((sum, [status, n]) => sum + (Number(status) < 500 ? 0 : n), 0),
      refused: Object.entries(statuses).reduce((sum, [status, n]) => sum + (Number(status) >= 400 && Number(status) < 500 ? n : 0), 0),
      statuses, trouble, p50Ms: quantile(sorted, 0.5), p95Ms: quantile(sorted, 0.95), p99Ms: quantile(sorted, 0.99), over2s: waits.filter((ms) => ms > 2000).length, slowestMs: sorted.at(-1) || 0,
    };
  };
  const close = async () => { clearInterval(renew); await client.removeAllChannels(); };
  return { play, check, close };
}
