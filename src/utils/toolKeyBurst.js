// Tool letters (and the Space tap that toggles Pan) typed faster than the page can draw (someone types a sentence
// after a text box closed). Each pick costs several commits, and React stops
// the app (error #185) after 50 commits in a row that still leave work to do.
// So a lone letter picks its tool at once, and in a fast run only the first
// and the last letter do.

/** Letters closer together than this are one run. Hands on V then T are slower. */
export const TOOL_KEY_BURST_MS = 200;
/** How long after the last letter of a run its tool is picked. */
export const TOOL_KEY_SETTLE_MS = 120;

export function createToolKeyBurst({
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let lastAt = -Infinity;
  let waiting = null;
  let timer = null;
  const flush = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    const run = waiting;
    waiting = null;
    run?.();
  };
  return {
    /** `at` is the key event's own time, so a slow page still sees a fast run. */
    press(run, at) {
      const inRun = at - lastAt < TOOL_KEY_BURST_MS;
      lastAt = at;
      if (!inRun) {
        waiting = null;
        flush();
        run();
        return;
      }
      waiting = run;
      if (timer !== null) clearTimer(timer);
      timer = setTimer(flush, TOOL_KEY_SETTLE_MS);
    },
    /** A press or another key wants the picked tool now. */
    flush,
    /** A press ends the run: nobody types and points at once, so the next letter counts at once. */
    end() {
      flush();
      lastAt = -Infinity;
    },
    cancel() {
      waiting = null;
      flush();
    },
  };
}
