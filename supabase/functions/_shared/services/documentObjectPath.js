/** The object a document owns outright: named by its row id, not its bytes. */
export function ownDocumentObjectPath(userId, documentId) {
  return `${userId}/${documentId}.pdf`;
}
