// What the free plan sends out a month before it warns, then stops the
// project (supabase.com/pricing, read 2026-12-22). It doesn't count calls.
export const FREE_EGRESS_GB = 5;

// How often each action happens on a busy day, set so that the apps as they
// were on 2026-12-21 make the 97,000 calls the live API log shows for that
// day. Nearly all of those were the test agents, not people.
export const ACTION_MIX = Object.freeze({
  'walkthru: Home, new browser': 200,
  'walkthru: Home, again': 200,
  'walkthru: open a walk': 400,
  'walkthru: walk left open, 60 s': 3000,
  'survey: open Home': 300,
  // Home fills a new device with its files once, then is quiet.
  'survey: Home left open, 60 s': 60,
  'survey: open a document': 200,
  'survey: document left open, 60 s': 3000,
});

export function scoreActions(actions, mix = ACTION_MIX) {
  const total = { apiCalls: 0, databaseSeconds: 0, writtenMB: 0, egressGBPerMonth: 0 };
  for (const action of actions) {
    const times = mix[action.name] || 0;
    total.apiCalls += action.api * times;
    total.databaseSeconds += (action.ms * times) / 1000;
    total.writtenMB += (action.wal * times) / 1e6;
    total.egressGBPerMonth += (action.bytes * times * 30) / 1e9;
  }
  // The machine works a little all day with nobody doing anything (the change
  // poll, health checks). An action costs what it adds to that.
  const idle = actions.filter((action) => action.name.includes('left open'));
  const idleRate = idle.length ? Math.min(...idle.map((action) => action.cpu / action.seconds)) : 0;
  const added = actions.reduce((sum, action) =>
    sum + Math.max(0, action.cpu - idleRate * action.seconds) * (mix[action.name] || 0), 0);
  // The change poll runs about twice a second while anyone is connected; at
  // most all day.
  const polls = actions.map((action) => action.poll).filter((poll) => poll?.calls > 0);
  const pollCalls = polls.reduce((sum, poll) => sum + poll.calls, 0);
  const pollMs = pollCalls ? polls.reduce((sum, poll) => sum + poll.ms, 0) / pollCalls : 0;
  return {
    apiCalls: Math.round(total.apiCalls),
    databaseSeconds: Math.round(total.databaseSeconds),
    processorSeconds: Math.round((added + idleRate * 86_400) / 1000),
    idleProcessorSeconds: Math.round((idleRate * 86_400) / 1000),
    realtimePollSeconds: Math.round((pollMs * 2 * 86_400) / 1000),
    writtenMB: Math.round(total.writtenMB),
    // Counted before compression, for an account with 150 projects and 250
    // documents, so a ceiling and not a forecast.
    egressGBPerMonth: Math.round(total.egressGBPerMonth * 10) / 10,
    egressShareOfFree: Math.round((total.egressGBPerMonth / FREE_EGRESS_GB) * 100) / 100,
  };
}
