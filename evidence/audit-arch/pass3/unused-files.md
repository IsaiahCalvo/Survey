# Fallow dead-code (`npm run audit:dead`)

Fallow 3.54.0, 737 ms, **1253** findings. Raw: [fallow.json](./fallow.json). Compact: [fallow-summary.json](./fallow-summary.json).

The run itself warns `incomplete-import-graph` (hidden dirs, skipped sources). Treat unused-export counts as leads, not a delete list.

## Unused files (42)

Six are under `src/`:

| Path | Real? |
| --- | --- |
| `src/home/hubControls.js` | Yes. Only exports `closeButtonStyle`. Comment names `components/dialogPrompts.jsx` as the last caller; that import is gone. No other importer. |
| `src/utils/hooks.js` | Yes. `useKeyPress` (and the file header’s other hooks) have no importer. |
| `src/tools/main.js` | No. Vite MPA entry for `tools/**/index.html` (`scripts/build-free-tools.mjs`). Fallow did not credit HTML `<script type="module">`. |
| `src/tools/hub.js` | No. Same free-tools pages. |
| `src/tools/openInSurvey.js` | No. Same. |
| `src/tools/tools.css` | No. Same. |

The other 36 unused files are `debug/**`, `public/welcome`, `public/kal-voe/static`, one Functions Pages stub, and a GitHub native-flow helper.

## Other Fallow notes

- **848** unused exports under `src/` — mostly the incomplete graph around `PDFViewer.jsx`. Do not delete from this list.
- **8** unused dependencies: Capacitor iOS/Android packages are used by `npx cap`, not JS imports; Expo demo leftovers in `mobile-demos/` and `mobile-expo`.
- **13** unlisted dependencies: `@hocuspocus/provider` is a documented optional dynamic import in `src/lib/collab/HocuspocusYjsProvider.js` (not the live transport). Others are tests, edge functions, or optional natives (`canvas`, `@napi-rs/canvas`).
- **1** circular: `DialogCard.jsx` → `HubShell.jsx` → `HelpSupportDialog.jsx` → `DialogCard.jsx`.
- `react-scan` flagged as a production import of a `devDependency`. The import in `src/entry.jsx` returns immediately unless `import.meta.env.DEV`. The hashed `dist/` has no `react-scan` filename. Not a prod bundle leak.

## Dist check

`vite build` (3.50 s) → `dist/assets` 454 JS files, 20.3 MB uncompressed. Top: tesseract wasm 3.90 MB, `PDFViewer-CFRP7PSF.js` 2.15 MB, equation render 1.64 MB, `main-CUu63OzO.js` 1.17 MB. No `react-scan` in `dist`.
