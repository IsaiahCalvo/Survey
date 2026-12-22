#!/usr/bin/env node
// Moves the live database from Supabase's 0.5 GB machine to the 1 GB one
// (KAL-974). Isaiah said yes on 2026-12-22 19:11Z. On the Pro plan both cost
// the same. `check` only reads; `apply` makes the change once.
//
//   node scripts/database-size.mjs check|apply

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_ID: ref } = process.env;
const apply = process.argv[2] === 'apply';
if (!token || !ref) throw new Error('SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID are needed.');

const base = `https://api.supabase.com/v1/projects/${ref}`;
const call = async (path, init = {}) => {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase answered ${response.status} to ${path}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};

const addons = await call('/billing/addons');
const size = (addons.selected_addons ?? []).find((item) => item.type === 'compute_instance');
const sizes = (addons.available_addons ?? []).find((item) => item.type === 'compute_instance')?.variants ?? [];
const now = size?.variant?.id ?? 'none chosen (the 0.5 GB start size)';
console.log(`Size now: ${now}`);
for (const item of sizes.slice(0, 3)) console.log(`  ${item.id}: ${item.name}, ${JSON.stringify(item.price)}`);
console.log(`Project status: ${(await call('')).status}`);

if (apply) {
  // Never step down from a bigger machine somebody chose meanwhile.
  if (size && size.variant.id !== 'ci_nano') throw new Error(`A size is already chosen: ${now}. Nothing changed.`);
  const micro = sizes.find((item) => item.id === 'ci_micro');
  if (!micro) throw new Error('Supabase does not offer ci_micro here. Nothing changed.');
  await call('/billing/addons', {
    method: 'PATCH',
    body: JSON.stringify({ addon_type: 'compute_instance', addon_variant: 'ci_micro' }),
  });
  console.log(`${new Date().toISOString()} Asked Supabase for ci_micro.`);
  const until = Date.now() + 15 * 60_000;
  let last = '';
  while (Date.now() < until) {
    await new Promise((done) => setTimeout(done, 10_000));
    const status = await call('').then((project) => project.status, (error) => `no answer (${error.message.slice(0, 80)})`);
    if (status !== last) console.log(`${new Date().toISOString()} ${status}`);
    last = status;
    if (status === 'ACTIVE_HEALTHY' && Date.now() > until - 12 * 60_000) break;
  }
  const after = await call('/billing/addons');
  console.log(`Size after: ${(after.selected_addons ?? []).find((item) => item.type === 'compute_instance')?.variant?.id ?? 'none'}`);
}
