// The document's comments as a CSV beside the exported PDF. Its own file, with
// no imports, so Walkthru's Export PDF window writes the same one (KAL-1017).

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) || /^[=+\-@]/.test(text)
    ? `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
    : text;
};

/**
 * The document's comments as CSV, one row per comment, threads together
 * (first comment, then its replies). Deleted comments are left out.
 * `nameOf(id)` turns an author id into a name.
 */
export function commentsCsv(comments, { nameOf = () => '', documentName = '' } = {}) {
  const list = (Array.isArray(comments) ? comments : []).filter((c) => c && !c.deletedAt);
  const roots = list.filter((c) => !c.threadId);
  const byThread = new Map(roots.map((r) => [r.id, []]));
  for (const c of list) if (c.threadId && byThread.has(c.threadId)) byThread.get(c.threadId).push(c);
  const rows = [['Document', 'Page', 'Thread', 'Reply', 'Author', 'Date', 'Edited', 'Comment']];
  roots
    .sort((a, b) => (a.pageNumber - b.pageNumber) || String(a.createdAt).localeCompare(String(b.createdAt)))
    .forEach((root, i) => {
      [root, ...byThread.get(root.id)].forEach((c, j) => {
        rows.push([
          documentName,
          c.pageNumber,
          i + 1,
          j === 0 ? '' : j,
          nameOf(c.authorId) || 'Someone',
          c.createdAt || '',
          c.editedAt ? 'yes' : '',
          c.body,
        ]);
      });
    });
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "Plan A-101 comments.csv" beside the PDF. */
export function commentsCsvFileName(pdfName) {
  const base = String(pdfName || 'Document').replace(/\.pdf$/i, '').trim() || 'Document';
  return `${base} comments.csv`;
}
