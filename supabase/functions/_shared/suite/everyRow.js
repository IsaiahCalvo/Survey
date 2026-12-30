// The database gives at most 1,000 rows an answer and says nothing of the rest. Every version of a drawing is a
// row, so a Project of 100 drawings sent ten times over is past that, and a drawing left out of the list came in
// a second time with none of the crew's work (KAL-1055).

const PART = 1000;

/**
 * Every row of a query that asks for `id`, in the shape one read gives: { data, error }. A list with room to spare is one read.
 * @param {() => object} makeQuery  makes the query anew for each part
 */
export async function everyRow(makeQuery) {
  const first = await makeQuery();
  if (first.error || (first.data || []).length < PART) return first;
  // Too many for one answer: read in parts, in an order that stays the same from one part to the next.
  const rows = new Map();
  for (let from = 0; ; from += PART) {
    const { data, error } = await makeQuery().order('id').range(from, from + PART - 1);
    if (error) return { data: null, error };
    for (const row of data || []) rows.set(row.id, row);
    if ((data || []).length < PART) return { data: [...rows.values()], error: null };
  }
}
