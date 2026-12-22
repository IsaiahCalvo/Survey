/**
 * The newest step that is not on the Undo timeline: deleting a Survey category
 * changes the template, which has no history. Its toast has an Undo, but Ctrl+Z
 * went past it and took back an older, unrelated step. This holds that one
 * step until anything else changes the timeline.
 *
 * `key` is a string made from the tops of the history stacks: a step is only
 * the newest while the key is what it was when the step was made.
 */
export function createOffTimelineUndo() {
  let step = null;
  return {
    set(key, run) { step = { key, run }; },
    clear() { step = null; },
    ready: (key) => step !== null && step.key === key,
    /** Runs the step if it is still the newest. Returns whether it ran. */
    undo(key) {
      if (step === null || step.key !== key) return false;
      const { run } = step;
      step = null;
      run();
      return true;
    },
  };
}
