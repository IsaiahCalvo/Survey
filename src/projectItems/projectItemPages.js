// Supabase can cap a read below the requested number of rows. Keep going
// until an empty page, advancing by what the server actually returned.
// Each caller orders by a stable key and finally by id to break ties.
export async function readProjectRows(makeQuery) {
  const rows = [];
  const seen = new Set();
  for (let start = 0; ; ) {
    const { data, error } = await makeQuery().order('id', { ascending: true }).range(start, start + 499);
    if (error) return { error };
    if (!Array.isArray(data)) return { error: new Error('Missing project data.') };
    if (!data.length) return { data: rows };
    for (const row of data) {
      if (row?.id == null || seen.has(row.id)) {
        return { error: new Error('The project changed while loading. Please retry.') };
      }
      seen.add(row.id);
      rows.push(row);
    }
    start += data.length;
  }
}
