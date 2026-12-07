# Sync / Realtime inventory (code, not live counts)

Docker is not installed here. `scripts/e2e-local-supabase.mjs` was not started. Live sockets were aborted (`context.route` blocks non-localhost). Counts below are **constructors that still run** for a signed-in open document, not observed SUBSCRIBED events.

## Still constructed

- `anno-{documentId}-{client}` — `src/services/annotationDocSync.js` (Yjs WAL: `annotation_updates` + `annotation_snapshots`)
- `anno-live:{documentId}` — `src/services/annotationLiveBus.js`
- `yjs:{documentId}` — `src/PDFViewer.jsx` (~23710)
- `ydoc-shared-state:{documentId}:{suffix}` — `src/components/collab/YDocProvider.jsx` (~1626), plus `setInterval(refreshSharedState, 30_000)` (~1641). Comment in file: up to two reads per tick, **~240 requests an hour per open document**, skipped while the tab is hidden.
- `document-presence:{documentId}` — `src/services/documentAnnotationService.js`
- `document-lock:{documentId}:{random}` — `src/services/documentLockService.js`
- `mark-comments:{documentId}:{random}` — `src/hooks/useMarkComments.js`
- `mark-library:{userId}:{projectId}:{id}` — `src/markLibrary/markLibraryStore.js` (when the library is open)

`AppShell.jsx` ~6439 wraps every tab in `<YDocProvider docId={tab.file?.id}>`. That provider imports `createSupabaseYjsProvider` (`src/lib/collab/SupabaseYjsProvider.js`).

## Dead at runtime

- PDFViewer `subscribeToDocumentAnnotations` effect: first statement is `return;` (~21976). Channel name `document-annotations:{id}` is leftover.
- `src/lib/collab/snapshotStore.js` — gzip JSON into `doc_yjs_state`. Importers: `src/lib/collab/__tests__/snapshotStore.watermark.test.mjs` and `agent-cli/survey-roundtrip.mjs` only.
- `src/lib/collab/HocuspocusYjsProvider.js` — unused factory.

## Y.Docs

`annotationDocSync` still keeps several Y.Docs (active, accepted, persisted, checkpointMirror) besides YDocProvider’s ydoc. Dual-write into `document_annotations` is the leftover table in #2124.
