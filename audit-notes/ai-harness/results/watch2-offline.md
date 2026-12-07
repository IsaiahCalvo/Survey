# Watch 2 probe 10 — Offline / no-network AI UX

Spend **$0**. Code + existing tests. Local Supabase `127.0.0.1:54321` is down; no live network probe.

## Survey Talk

| Path | What happens with `navigator.onLine === false` | Lost? |
| --- | --- | --- |
| Typed / spoken turn | `makeSurveyAgentCaller` throws `offline` before `functions.invoke`. Job goes on the waiting line. Copy: “No signal. It will send when you are back online.” | No, if persist runs |
| Rule grammar (flag `survey-agent-offline`) | `runOfflineTurn` on device. Writes go through the same tap path. Chat shows “Done on this device, no signal needed.” | No |
| Device STT (downloaded helper) | Apple / Prompt API / Gemini Nano. No cloud Whisper. | No |
| Cloud Whisper | Not called while offline. Clip stays on the job until flush. | See files below |
| Live Talk | Needs the edge `live` action. Offline = cannot mint a session. | No recording of live audio on the waiting store (live is a WebRTC session, not a clip) |
| Photos / attached files on a waiting job | `enqueue` skips `keepWaiting` when `job.files?.length` (“Files stay in this session only; words and recorded audio survive a reload.”) | **Yes on reload:** the skip is the whole persist, so **said + clip are dropped too** when any file is attached |
| Words + clip, no files | IndexedDB `survey-agent` / `waiting`, 7 days (`MAX_AGE_MS`). Private window / blocked IDB = session only | Reload OK for 7 days |
| After 7 days | Stale rows deleted on `loadWaiting` | **Yes**, unsent jobs older than a week |
| Photos themselves | `surveyMediaUploadQueue` is a separate outbox; Talk attachments on a waiting job are not in that store | Reload loses Talk-attached files |

Client cannot skip the server: there is no local OpenAI key. Offline is fail-closed for cloud, fail-open for the queue.

## Walkthru Transcribe / record

| Path | What happens | Lost? |
| --- | --- | --- |
| Record while offline | Chunks in IndexedDB `walkthru-recording-chunks`. Comment: crash / closed laptop loses **at most the last 1–2 s**. | Last second or two only |
| Start never reached the server | Device mints `recordingId`, `offline: true`. `saveOfflineRecording` inserts the ended row on reconnect (#571 / #627). | No (row + chunks) |
| Stop while offline | `recording-lifecycle` ends later with Stop’s time (KAL-684). | No |
| Transcribe while offline | `paid-ai-guard` / cloud providers need the server. Job waits. Mode `offline` runs local whisper.cpp **with `hints=[]`**. | Audio kept; hints not used |
| Summary | Server job. Stays queued. Fallback heuristic only after a cloud attempt. | Transcript on the recording is kept |
| Private window / no IndexedDB | `openDb` returns null; chunks are not durable | **Yes** if the tab dies |
| Quota full | IndexedDB put can fail silently (`onerror` → null in Survey wait store; Walkthru chunk store same pattern) | Possible silent loss |

Walkthru outbox copy: “You are offline; changes are safe on this device and sync when you are back.” That is true for recordings that made it into the chunk store. It is not true for Survey Talk jobs that also have a photo attached.
