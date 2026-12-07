const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

// Links this app session already wrote, per client: "userId|documentId|templateId".
const linkedThisSession = new WeakMap();

/** Link my templates to a document (document_templates). Writes each link
 *  once per app session (a link is never removed while the document and the
 *  template exist). Never throws. */
export async function linkDocumentTemplates({ client, documentId, userId, templateRowIds = [] } = {}) {
  try {
    const ids = [...new Set((templateRowIds || []).filter(isUuid))];
    if (!client?.from || !isUuid(documentId) || !userId || ids.length === 0) return false;
    const done = linkedThisSession.get(client) || new Set();
    const todo = ids.filter((templateId) => !done.has(`${userId}|${documentId}|${templateId}`));
    if (todo.length === 0) return true;
    const rows = todo.map((templateId) => ({ document_id: documentId, template_id: templateId, linked_by: userId }));
    const { error } = await client.from('document_templates')
      .upsert(rows, { onConflict: 'document_id,template_id', ignoreDuplicates: true });
    if (error) return false;
    for (const templateId of todo) done.add(`${userId}|${documentId}|${templateId}`);
    linkedThisSession.set(client, done);
    return true;
  } catch {
    return false;
  }
}
