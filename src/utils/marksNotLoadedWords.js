import { failureReason } from './failureWords.js';

/** What the page says when a document's marks could not be read. */
export function marksNotLoadedWords(err, options) {
  const code = String(err?.code || '');
  if (code === 'ANNOTATION_DOCUMENT_DELETED') return { text: 'This document was deleted.', canRetry: false };
  if (code === '42501' || /permission denied|row.level security/i.test(err?.message || '')) {
    return { text: 'You don’t have access to the marks on this document.', canRetry: true };
  }
  // The button beside the words already says "Try again".
  const reason = failureReason(err, options).replace(/^Try again\.\s*/, '');
  return { text: `The marks on this document didn’t load.${reason ? ` ${reason}` : ''}`, canRetry: true };
}
