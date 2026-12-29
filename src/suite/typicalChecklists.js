// The checklists a Plot job file brings (KAL-1012): each Typical has its own,
// and they become a Survey Category's checklist. Pure, so the Node tests run it.

const PLAIN_STEPS = ['Is the cable pulled and labeled?', 'Is the device installed?', 'Is the cable landed on its port?', 'Does it work?'];

/**
 * The checklist for one Category, from the Typicals its devices have in Plot
 * (KAL-1012). Several different Typicals share only the steps they all have,
 * and one plain step takes the place of "Is the fixed camera installed?".
 * With no Typical at all, a device still has the steps every one of its kind has
 * (KAL-1055): the cable ones only when Plot says where its cable lands.
 * @param {Array<{code:string|null, items:string[], lands?:boolean}>} lists
 */
export function sharedChecklist(lists) {
  const full = (lists || []).map((list) => list.items).filter((items) => items?.length);
  if (!full.length && lists?.length) return lists.some((list) => list.lands) ? PLAIN_STEPS : ['Is the device installed?'];
  const [first = [], ...rest] = full;
  const shared = first.filter((step) => rest.every((items) => items.includes(step)));
  if (rest.length && shared.length < Math.max(...full.map((items) => items.length)) && !shared.some((step) => / installed\?$/.test(step))) {
    shared.splice(shared[0] === first[0] ? 1 : 0, 0, 'Is the device installed?');
  }
  return shared;
}

/** The steps as a Category keeps them. */
export const checklistItems = (steps, newId) => (steps || []).map((text) => ({ id: newId(), text }));
