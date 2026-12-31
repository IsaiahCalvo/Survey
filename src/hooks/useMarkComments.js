// src/hooks/useMarkComments.js
//
// A document's comments and the people who can be @mentioned, kept live:
// other screens' new comments, edits and deletes arrive through Realtime
// (rowNotes.js: the changed row is read, so its select policy applies).
// Multiple mounts for the same document (e.g. CommentsPanel + PagePinsHost)
// share one visibility-gated listener to avoid duplicate
// Realtime subscriptions and pause while the browser tab is hidden.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { listCommentPeople, listMarkComments, mapCommentRow, mergeComment, saveCommentSheets, savePinTurns } from '../services/markComments.js';
import { commentMoves, seenCommentSheets, seenPinTurns, setCommentRows, useCommentSheets } from '../services/commentSheets.js';
import { commentSheetChanges, noteCommentSheets, placeComments } from '../utils/commentSheets.js';
import { notePinTurns, pinTurnChanges, turnPins } from '../utils/pinTurns.js';
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { listenToRows } from '../services/rowNotes.js';
import { createVisibilityGatedSubscription } from '../utils/realtimePolicy.js';
import { onServerBack } from '../utils/serverReachable.js';
import { readStoredAuthUser } from '../utils/storedAuthUser.js';

const sharedCommentSubscriptions = new Map();

export function acquireMarkCommentsRealtime(documentId, { onRow, onResume, client = supabase, doc } = {}) {
  if (!documentId || typeof client?.channel !== 'function') {
    return () => {};
  }
  const key = documentId;
  let entry = sharedCommentSubscriptions.get(key);
  if (!entry) {
    const listeners = new Set();
    const gatedSub = createVisibilityGatedSubscription({
      doc,
      subscribe: () => listenToRows(client, {
        scope: 'document',
        id: documentId,
        tables: { mark_comments: '*' },
        onChange: (_table, { new: row }) => {
          if (!row?.id || row.document_id !== documentId) return;
          for (const listener of listeners) listener.onRow?.(row);
        },
      }),
      onResume: () => {
        for (const listener of listeners) listener.onResume?.();
      },
    });
    entry = { listeners, gatedSub };
    sharedCommentSubscriptions.set(key, entry);
  }
  const listener = { onRow, onResume };
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) {
      sharedCommentSubscriptions.delete(key);
      entry.gatedSub.dispose();
    }
  };
}

// Until the list of people is in (or with no internet), your own comment
// carries your name, not "Former member".
function justMe() {
  const me = readStoredAuthUser(supabase?.auth?.storageKey);
  const about = me?.user_metadata || {};
  return me ? [{ id: me.id, name: about.full_name || about.name || [about.first_name, about.last_name].filter(Boolean).join(' ') || null, email: me.email || null, guest: false }] : [];
}

export function useMarkComments(documentId, { enabled = true } = {}) {
  const [comments, setComments] = useState([]);
  const [people, setPeople] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const loadRef = useRef(null);

  useEffect(() => {
    setComments([]);
    setPeople([]);
    // A file opened with no account is not on the server: nothing to ask it.
    if (!enabled || !documentId || isDeviceDocumentId(documentId)) {
      setStatus('idle');
      return undefined;
    }
    setPeople(justMe());
    let cancelled = false;
    let failed = false;
    const loadComments = () => {
      failed = false;
      setStatus('loading');
      Promise.all([listMarkComments(supabase, documentId), listCommentPeople(supabase, documentId).catch(justMe)])
        .then(([list, who]) => {
          if (cancelled) return;
          setComments((live) => live.reduce(mergeComment, list));
          setPeople(who);
          setStatus('ready');
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('[comments] could not load', err?.message || err);
          failed = true;
          setStatus('error');
        });
    };
    loadRef.current = loadComments;
    loadComments();
    // Opened with no internet: ask again once the server answers.
    const unwatch = onServerBack(() => { if (failed) loadComments(); });
    const releaseChannel = acquireMarkCommentsRealtime(documentId, {
      onRow: (row) => {
        if (cancelled) return;
        setComments((current) => mergeComment(current, mapCommentRow(row)));
      },
      onResume: () => {
        if (cancelled) return;
        if (failed) { loadComments(); return; }
        listMarkComments(supabase, documentId)
          .then((list) => {
            if (cancelled) return;
            setComments((live) => live.reduce(mergeComment, list));
          })
          .catch(() => {});
      },
    });
    return () => {
      cancelled = true;
      loadRef.current = null;
      unwatch();
      releaseChannel();
    };
  }, [documentId, enabled]);

  // The writer's own change shows at once, before Realtime echoes it.
  const applyLocal = useCallback((comment) => {
    if (comment?.id) setComments((current) => mergeComment(current, comment));
  }, []);

  const reload = useCallback(() => loadRef.current?.(), []);

  // Each comment shows on the page its sheet has now (utils/commentSheets.js).
  const sheets = useCommentSheets(documentId);
  const placed = useMemo(() => {
    const seen = seenCommentSheets(documentId);
    if (sheets.settled) noteCommentSheets(comments, sheets.keys, seen);
    const onPages = placeComments(comments, sheets.keys, seen, commentMoves(documentId));
    // A pin turns with its page (utils/pinTurns.js).
    const turned = seenPinTurns(documentId);
    if (sheets.settled) notePinTurns(onPages, sheets.turns, turned);
    return turnPins(onPages, sheets.turns, turned);
  }, [comments, sheets, documentId]);
  useEffect(() => { if (status === 'ready') setCommentRows(documentId, comments); }, [documentId, comments, status]);
  // Once the pages have settled, say so in the database, for everything that
  // reads a page number there. Someone else's save comes back as new rows.
  useEffect(() => {
    if (status !== 'ready' || !sheets.settled || !sheets.keys || !sheets.canComment) return undefined;
    const timer = setTimeout(() => {
      const change = commentSheetChanges(comments, sheets.keys, seenCommentSheets(documentId));
      if (Object.keys(change.keys).length || (change.moved && sheets.canEdit)) {
        saveCommentSheets(supabase, documentId, { sheets: sheets.keys, keys: change.keys });
      }
      const pins = pinTurnChanges(placed, sheets.turns, seenPinTurns(documentId), { canEdit: sheets.canEdit });
      if (Object.keys(pins).length) savePinTurns(supabase, documentId, pins);
    }, 600);
    return () => clearTimeout(timer);
  }, [documentId, comments, placed, status, sheets]);

  return { comments: placed, people, status, applyLocal, reload };
}
