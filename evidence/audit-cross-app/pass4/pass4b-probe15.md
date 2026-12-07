# Pass 4b probe 15 — PDF upload once, storage not doubled

Local e2e, 2026-12-07 08:57 UTC. Olive. Throwaway **P12 Survey 292665** (`e9a208d7-646b-4b24-b4e2-9152e096f871`). Unique file **P15-once-292665.pdf** (23183 bytes). Seed untouched. No production.

## Upload

Review-sheet dialog → Upload **2071 ms**. Survey **Files 1**.

## Storage (not doubled)

One POST `200` to `/storage/v1/object/documents/7a846ec4-e0db-45b9-b18f-9013f7af8081/19726118-dcb5-4e3e-b292-4c5596dcb156.pdf`. One `documents` row, same id in the path, **size 23183**. One object info `200`. Not stored twice.

## Other apps

| App | Sees the PDF? | Opens it? |
| --- | --- | --- |
| Survey | yes, Files 1 | yes (this app) |
| Walkthru project page | **P15-once-292665.pdf** listed under Survey documents | **Open in Survey** (does not copy). **Send from Survey to import** still there (not clicked — that would copy). |
| Plot project | **0 documents** / No Plot documents in this project yet | no |

Walkthru lists the Survey object without a second storage write. Plot still does not show Survey PDFs — [#2174](https://github.com/IsaiahCalvo/Survey/issues/2174). No new duplication issue.

JSON: `pass4b-probe15-files.json`. Screenshots: `p15b-*.png`.
