// scripts/e2e-fake-persist.mjs — keeps a fake's in-memory store (the fake
// Google, the fake Microsoft) alive across edge workers in the signed-in E2E
// stack (scripts/e2e-local-supabase.mjs). Never deployed.
//
// Why: the edge runtime retires a function's worker after a set lifetime
// (~400 s) and starts a fresh one for the next request. The fakes kept their
// workbooks in module Maps, so a workbook a test had just made could vanish
// between two calls: Graph's /shares answered 404 for the pasted link, and the
// sheet-sync layout specs failed once and passed on retry (Dec 2026: 102 of
// ~1,700 runs of sheet-sync-layouts*.spec.mjs). Now every request reads the
// store from the stack's own Storage first, and writes it back when it
// changed, before it answers. Within one worker, requests run one at a time.
//
// The store only round-trips through JSON when a new worker takes over (or
// another worker wrote since); otherwise the fake keeps using its own objects.

const BUCKET = 'e2e-fakes';

export function persisted(name, handler, dump, load) {
  const env = globalThis.Deno?.env;
  const base = env?.get('SUPABASE_URL');
  const key = env?.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) return handler;
  const auth = { apikey: key, authorization: `Bearer ${key}` };
  const objectUrl = `${base}/storage/v1/object/${BUCKET}/${name}.json`;
  let known = null;
  let queue = Promise.resolve();

  async function read() {
    const res = await fetch(objectUrl, { headers: auth });
    if (!res.ok) {
      const why = await res.text();
      // Nothing kept yet (a fresh stack): the fake starts empty. Any other
      // failure stops the request, so an empty store never overwrites the
      // kept one.
      if (res.status === 404 || /not.?found/i.test(why)) return;
      throw new Error(`[${name}] could not read the fake's store: ${res.status} ${why}`);
    }
    const text = await res.text();
    if (text !== known) { load(text); known = text; }
  }

  async function write(text) {
    const put = () => fetch(objectUrl, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json', 'x-upsert': 'true', 'cache-control': 'no-store' },
      body: text,
    });
    let res = await put();
    if (!res.ok) {
      // First write in a fresh stack: make the (private) bucket, then retry.
      await res.body?.cancel();
      const made = await fetch(`${base}/storage/v1/bucket`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
      });
      await made.body?.cancel();
      res = await put();
    }
    if (!res.ok) throw new Error(`[${name}] could not keep the fake's store: ${res.status} ${await res.text()}`);
    await res.body?.cancel();
    known = text;
  }

  return (req) => {
    const run = queue.then(async () => {
      await read();
      const res = await handler(req);
      const text = dump();
      if (text !== known) await write(text);
      return res;
    });
    queue = run.catch(() => {});
    return run;
  };
}
