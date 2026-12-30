// Which of the other two apps this account has work in (KAL-1067). New /
// Import offers an app only then: one walk that isn't in Archive, or one Plot
// job in a Project, is enough. One row of each is read, never the lists.

async function some(query) {
  const { data, error } = await query;
  if (error) throw error;
  return Boolean(data?.length);
}

/** `{ Walkthru, Plot }`, each true or false. Throws when either can't be read. */
export async function askOtherAppWork(client) {
  const [Walkthru, Plot] = await Promise.all([
    some(client.schema('walkthru').from('walkthroughs').select('id')
      .is('deleted_at', null).is('archived_at', null).limit(1)),
    some(client.rpc('plot_list_jobs').select('id').not('project_id', 'is', null).limit(1)),
  ]);
  return { Walkthru, Plot };
}
