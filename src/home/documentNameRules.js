// One set of rules for renaming a document, from Home, a project or its tab.
import { withoutTextFlips } from '../utils/searchText.js';

// The database column is varchar(255). A longer name came back as the raw
// database error (#2662).
export const DOCUMENT_NAME_MAX = 255;
export const DOCUMENT_NAME_TOO_LONG = `Document names can be up to ${DOCUMENT_NAME_MAX} characters.`;

/** The name a rename saves. A PDF keeps its .pdf: "Plan.docx" on a PDF read as a Word file (#2627). */
export function renamedDocumentName(currentName, nextName) {
  const name = withoutTextFlips(nextName).trim();
  if (!name || !/\.pdf$/i.test(String(currentName ?? '').trim()) || /\.pdf$/i.test(name)) return name;
  return `${name}.pdf`;
}
