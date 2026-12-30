/**
 * One send into a Project at a time (KAL-1055). Two people who send the same walk or job at once each read the Project before the
 * other one's drawings are there, and every drawing and device would come in twice. The second send waits for the first, then reads the Project again.
 */

// The server gives a turn for 150 seconds; a tab in the background may run its timers once a minute only.
const KEEP_EVERY_MS = 40_000;
const ASK_EVERY_MS = 3_000;
const LONGEST_WAIT_MS = 15 * 60_000;

export const SEND_WAITS = 'Another send into this project is running. Yours starts when it ends.';
export const SEND_STILL_WAITS = 'Another send into this project is still running. Try again in a few minutes.';

const rest = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Whether this send has the turn. A server that can't say (an older database, a dropped call) never stops a send. */
async function take(client, projectId, token) {
  try {
    const { data, error } = await client.rpc('take_project_send', { p_project_id: projectId, p_token: token });
    return error ? null : data === true;
  } catch { return null; }
}

/**
 * Runs `work` when no other send into the Project is running.
 * @param {(waited: boolean) => Promise<any>} opts.work  `waited`: another send ran just before, so what was read of the Project is old
 * @param {() => void} [opts.onWait]  called once, when it has to wait
 */
export async function inSendTurn({ client, projectId, token = globalThis.crypto.randomUUID(), work, onWait, longest = LONGEST_WAIT_MS, pause = rest, now = Date.now }) {
  if (!projectId || !client?.rpc) return work(false);
  const since = now();
  let mine = await take(client, projectId, token);
  const waited = mine === false;
  if (waited) onWait?.();
  while (mine === false) {
    if (now() - since > longest) throw new Error(SEND_STILL_WAITS);
    await pause(ASK_EVERY_MS);
    mine = await take(client, projectId, token);
  }
  const keep = mine && setInterval(() => { void take(client, projectId, token); }, KEEP_EVERY_MS);
  try {
    return await work(waited);
  } finally {
    clearInterval(keep);
    if (mine) try { await client.rpc('end_project_send', { p_project_id: projectId, p_token: token }); } catch { /* it ends by itself */ }
  }
}
