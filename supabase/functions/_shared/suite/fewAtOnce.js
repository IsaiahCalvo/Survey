// A Project of 60 drawings took minutes, one drawing after the other, nearly
// all of it waiting for the network (KAL-1055). These do a few at a time.

/**
 * work(item, index) for each, `size` at a time. The answers come in the list's order.
 * When one fails no new one starts, and the error is thrown once the ones that run are done.
 */
export async function fewAtOnce(list, work, size = 4) {
  const items = [...(list || [])];
  const out = new Array(items.length);
  let next = 0;
  let failed = null;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length && !failed) {
      const at = next;
      next += 1;
      try { out[at] = await work(items[at], at); } catch (error) { failed ||= { error }; }
    }
  }));
  if (failed) throw failed.error;
  return out;
}

/** Reads each one while the ones before it are used: [item, what read(item) gave], in the list's order. */
export async function* readAhead(list, read, size = 3) {
  const items = [...(list || [])];
  const reading = [];
  let next = 0;
  for (const item of items) {
    while (reading.length < size && next < items.length) {
      reading.push(Promise.resolve(read(items[next])).then((value) => ({ value }), (error) => ({ error })));
      next += 1;
    }
    const got = await reading.shift();
    if ('error' in got) throw got.error;
    yield [item, got.value];
  }
}

/**
 * Saves that go on while the next drawing is made, `size` at a time.
 *   add(id, save)  starts a save, once there is room for it
 *   of(id)         waits for the one of this document, if it still runs
 *   all()          waits for all of them
 *   check()        throws what went wrong in one
 */
export function savesBehind(size) {
  const running = new Map();
  let failed = null;
  const all = async () => { while (running.size) await Promise.all([...running.values()]); };
  return {
    add: async (id, save) => {
      await running.get(id);
      while (running.size >= size) await Promise.race([...running.values()]);
      const run = (async () => {
        try { await save(); } catch (error) { failed ||= { error }; }
        running.delete(id);
      })();
      running.set(id, run);
    },
    of: async (id) => { await running.get(id); },
    all,
    check: () => { if (failed) throw failed.error; },
  };
}
