// Supabase can cap a read below the requested number of rows. Keep going
// until an empty page, advancing by what the server actually returned.
// Each caller orders by a stable key and finally by id to break ties.
// A row that comes twice means the list moved under the read (someone added or
// restored one): read it again from the start, a few times, before giving up.
const MOVED_TRIES = 4;
export async function readProjectRows(makeQuery) {
  let result = null;
  for (let attempt = 0; attempt < MOVED_TRIES; attempt += 1) {
    result = await readOnce(makeQuery);
    if (!result.moved) return result;
  }
  return { error: result.error };
}

async function readOnce(makeQuery) {
  const rows = [];
  const seen = new Set();
  for (let start = 0; ; ) {
    const { data, error } = await makeQuery().order('id', { ascending: true }).range(start, start + 499);
    if (error) return { error };
    if (!Array.isArray(data)) return { error: new Error('Missing project data.') };
    if (!data.length) return { data: rows };
    for (const row of data) {
      if (row?.id == null || seen.has(row.id)) {
        return { moved: row?.id != null, error: new Error('The project changed while loading. Please retry.') };
      }
      seen.add(row.id);
      rows.push(row);
    }
    start += data.length;
  }
}
