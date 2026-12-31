// A link to another document of Survey's, at one of its pages (?docId=&page=). In the app it opens in a tab here;
// from a printed PDF or a mail it opens Survey.
export const DOCUMENT_LINK_ORIGIN = 'https://survey.kalvoe.com';
const HOSTS = new Set(['survey.kalvoe.com', 'surveytool.app', 'www.surveytool.app']);

const pageOf = (value) => (/^\d{1,5}$/.test(value || '') && Number(value) > 0 ? Number(value) : 1);

export function documentLinkHref(documentId, pageNumber = 1) {
  const url = new URL(`${DOCUMENT_LINK_ORIGIN}/`);
  url.searchParams.set('docId', documentId);
  if (pageNumber > 1) url.searchParams.set('page', String(pageNumber));
  return url.href;
}

/** { documentId, pageNumber } of such a link, or null. A comment link is its own kind. */
export function readDocumentLink(href, location = globalThis.location) {
  let url;
  try { url = new URL(href); } catch { return null; }
  if (!HOSTS.has(url.hostname) && url.origin !== location?.origin) return null;
  const documentId = url.searchParams.get('docId');
  if (!documentId || url.pathname !== '/' || url.searchParams.has('comment')) return null;
  return { documentId, pageNumber: pageOf(url.searchParams.get('page')) };
}

let opener = null;

/** AppShell says how a document opens in a tab. Returns the way to stop. */
export function onDocumentLink(open) {
  opener = open;
  return () => { if (opener === open) opener = null; };
}

/**
 * Open a document by its id alone, wherever it is now, for a link that names
 * its Project too. Asks after `wait`, so the Project's own list goes first, and
 * again until the document list is in. Returns the way to stop.
 */
export function openLinkedDocument(documentId, { wait = 1500, tries = 20, onAsked } = {}) {
  let left = tries;
  let timer = null;
  const ask = () => {
    left -= 1;
    if (opener?.({ documentId: String(documentId), pageNumber: 1 })) onAsked?.();
    else if (left > 0) timer = setTimeout(ask, 1000);
  };
  timer = setTimeout(ask, wait);
  return () => clearTimeout(timer);
}

let waiting = null;

/** True when this href is a document that opened in the app. */
export function openDocumentLink(href) {
  const link = readDocumentLink(href);
  if (!link || !opener?.(link)) return false;
  showDocumentPage(link);
  return true;
}

/** The page a document opens at, kept until its viewer is up. */
export function showDocumentPage({ documentId, pageNumber }) {
  waiting = pageNumber > 1 ? { documentId: String(documentId), pageNumber } : null;
}

export const waitsForPage = (documentId) => Boolean(waiting && waiting.documentId === String(documentId || ''));

/** That page, taken once, or null. */
export function takeDocumentPage(documentId) {
  if (!waitsForPage(documentId)) return null;
  const { pageNumber } = waiting;
  waiting = null;
  return pageNumber;
}
