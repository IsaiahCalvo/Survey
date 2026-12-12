// Serve edge functions for the signed-in E2E suite without the Supabase edge
// runtime (some sandboxes cannot start its container). Each function calls
// Deno.serve when imported; this collects those handlers and serves them all
// on one port, at /<name> and /functions/v1/<name>.
//   deno run -A scripts/e2e-serve-functions.ts delete-account export-account
// With no names it serves every function in supabase/functions, because the
// app sends all its calls here once VITE_SUPABASE_FUNCTIONS_URL points at it
// (scripts/e2e-local-supabase.mjs writes that when E2E_FUNCTIONS_URL is set).
// A function that fails to load is reported and skipped, not fatal.
// Needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
type Handler = (req: Request) => Response | Promise<Response>;

const handlers = new Map<string, Handler>();
const realServe = Deno.serve.bind(Deno);

function allFunctionNames() {
  const names: string[] = [];
  for (const entry of Deno.readDirSync(new URL('../supabase/functions/', import.meta.url))) {
    if (entry.isDirectory && !entry.name.startsWith('_') && !entry.name.startsWith('.')) names.push(entry.name);
  }
  return names.sort();
}
const names = Deno.args.length ? Deno.args : allFunctionNames();

for (const name of names) {
  Object.defineProperty(Deno, 'serve', {
    configurable: true,
    value: (handler: Handler) => { handlers.set(name, handler); },
  });
  if (name.startsWith('e2e-fake-')) {
    // A test fake (scripts/e2e-fake-*.mjs), served the way the stack serves it.
    const fake = await import(new URL(`./${name}.mjs`, import.meta.url).href);
    const handler = Object.entries(fake).find(([key, value]) => /^fake\w*Handler$/.test(key) && typeof value === 'function');
    if (handler) handlers.set(name, handler[1] as Handler);
    continue;
  }
  try {
    await import(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url).href);
  } catch (error) {
    if (Deno.args.length) throw error;
    console.warn(`[e2e-functions] skipped ${name}: ${error instanceof Error ? error.message : error}`);
  }
}
console.log(`[e2e-functions] serving ${[...handlers.keys()].join(', ')}`);
Object.defineProperty(Deno, 'serve', { configurable: true, value: realServe });

const port = Number(Deno.env.get('E2E_FUNCTIONS_PORT') || 8000);
realServe({ port, hostname: '127.0.0.1' }, (req) => {
  const name = new URL(req.url).pathname.replace(/^\/(functions\/v1\/)?/, '').split('/')[0];
  const handler = handlers.get(name);
  return handler ? handler(req) : new Response('No such function', { status: 404 });
});
