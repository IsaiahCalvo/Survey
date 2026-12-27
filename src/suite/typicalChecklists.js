// The checklists a Plot job file brings (KAL-1012): each Typical has its own,
// and they become a Survey Category's checklist. Pure, so the Node tests run it.

/**
 * The checklist for one Category, from the Typicals its devices have in Plot
 * (KAL-1012). Several different Typicals share only the steps they all have,
 * and one plain step takes the place of "Is the fixed camera installed?".
 * @param {Array<{code:string|null, items:string[]}>} lists
 */
export function sharedChecklist(lists) {
  const full = (lists || []).map((list) => list.items).filter((items) => items?.length);
  const [first = [], ...rest] = full;
  const shared = first.filter((step) => rest.every((items) => items.includes(step)));
  if (rest.length && shared.length < Math.max(...full.map((items) => items.length)) && !shared.some((step) => / installed\?$/.test(step))) {
    shared.splice(shared[0] === first[0] ? 1 : 0, 0, 'Is the device installed?');
  }
  return shared;
}

/** The steps as a Category keeps them. */
export const checklistItems = (steps, newId) => (steps || []).map((text) => ({ id: newId(), text }));
