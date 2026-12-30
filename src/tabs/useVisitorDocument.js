/**
 * Brings a visitor's open file back after a refresh, or after the phone ended
 * the page (rules in ./visitorDocument.js). Signed in, useTabSession does it.
 */
import { useEffect, useRef } from 'react';
import { keepVisitorFile, visitorFileToReopen } from './visitorDocument.js';

const OPENED_WELL_MS = 10_000;

export function useVisitorDocument({ loading, signedIn, documentId, read, onReopen }) {
  // What was open at the start, read before anything here writes over it.
  const askedRef = useRef(undefined);
  if (askedRef.current === undefined) askedRef.current = visitorFileToReopen();
  const settledRef = useRef(false);
  const documentIdRef = useRef(documentId);
  documentIdRef.current = documentId;
  const onReopenRef = useRef(onReopen);
  onReopenRef.current = onReopen;

  useEffect(() => {
    if (loading || settledRef.current) return;
    const asked = askedRef.current;
    if (signedIn || !asked || documentIdRef.current) {
      settledRef.current = true;
      return;
    }
    keepVisitorFile(asked.id, { tries: asked.tries + 1 });
    void Promise.resolve(read(asked.id)).catch(() => null).then((file) => {
      settledRef.current = true;
      // Not over something the person opened in the meantime.
      if (file && !documentIdRef.current) onReopenRef.current?.(file);
      else if (!documentIdRef.current) keepVisitorFile(null);
    });
  }, [loading, signedIn, read]);

  useEffect(() => {
    // Nothing to write while the last file is still on its way.
    if (loading || (!settledRef.current && !documentId)) return undefined;
    if (signedIn || !documentId) {
      keepVisitorFile(null);
      return undefined;
    }
    // A file that came back by itself counts as well opened after a while.
    const again = askedRef.current?.id === documentId;
    const keep = () => keepVisitorFile(documentId);
    const timer = again ? setTimeout(() => { askedRef.current = null; keep(); }, OPENED_WELL_MS) : null;
    if (!again) keep();
    // Leaving the app starts the clock of "the same visit".
    const leave = () => { if (document.visibilityState === 'hidden') keep(); };
    document.addEventListener('visibilitychange', leave);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', leave);
    };
  }, [loading, signedIn, documentId]);
}
