const documentOpeners = new Set();

export function registerAgentDocumentOpener(open) {
  documentOpeners.add(open);
  return () => documentOpeners.delete(open);
}

export function activeAgentDocumentOpener() {
  return [...documentOpeners].at(-1);
}
