# Pass 70 — slow CPU and slow network

Local e2e only. Olive Owner. Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live Sign in not opened. Kong `:54421`. Throwaway **P70ZIG307e**. Production not written. Live Plot Sign in not opened.

Chrome CDP. Fast 3G: **562.5 ms** RTT, **180 KB/s** down, **84 KB/s** up. Slow 3G: **2000 ms** RTT, **50 KB/s**. High latency: **800 ms** RTT with Fast 3G throughput. CPU **4×** and **6×**. Local Vite JS is **uncompressed** (fair compare across the three apps, not production gzip).

## Cold first usable (signed out)

| App | Profile | goto ms | usable ms | spinner | What you see |
| --- | --- | ---: | ---: | ---: | --- |
| Survey `/` | clear | 1 764 | **410** | 0 | Home / Sign in |
| Walkthu `/auth` | clear | 1 850 | **19** | 0 | Welcome back |
| Plot `/` | clear | **19 574** | detector miss | 0 | Landing card (New Project). Detector looked for STENCIL/Issue |
| Survey | Fast 3G | 47 986 | **never** | 0 | Blank dark. Faint rail. No “Loading…” |
| Walkthu | Fast 3G | 59 728 (goto 45 s timeout) | **12 542** | 0 | Welcome back / Sign in |
| Plot | Fast 3G | 80 342 | detector miss | 0 | Landing card after wait |
| Survey | Slow 3G | 67 608 | **never** | 0 | Blank dark |
| Walkthu | Slow 3G | 109 392 (55 s timeout) | **never** | 0 | Blank white |
| Plot | Slow 3G | 109 807 (55 s timeout) | **never** | 0 | Blank white |
| Survey | high-lat 800 ms | 43 774 | **never** | 0 | Blank dark |
| Survey | CPU 4× | 3 417 | **1 313** | 13 | Documents + “Loading documents…” + Welcome back |
| Survey | CPU 6× | 4 568 | **1 700** | 13 | same, “Loading documents…” |
| Walkthu | CPU 4× | 2 080 | **50** | 0 | Welcome back |
| Plot | CPU 4× | **24 866** | detector miss | 0 | Landing card |

Pass 41 Slow 3G Survey was **21 193 ms** still blank. Pass 70 waited longer: Survey Fast 3G and Slow 3G still blank, and **Walkthu Fast 3G does paint Sign in at 12.5 s**.

## Local Vite JS transfer (cold, unthrottled)

| App | JS files | JS transfer | Biggest |
| --- | ---: | ---: | --- |
| Survey | 247 | **14.25 MB** | react-dom 3.13 MB, supabase-js 1.27 MB, AppShell 1.08 MB |
| Walkthu `/auth` | 249 | **10.12 MB** | react-dom 2.82 MB, `dist-DtmjAeDO.js` **2.24 MB** (PDF engine on sign-in) |
| Plot | 84 | **5.65 MB** | **pdfjs-dist 2.42 MB** on the landing graph |

Slow 3G cut the download mid-graph (Survey 1.51 MB / 46 scripts; Walkthu 2.84 MB; Plot 3.24 MB) — still blank.

## Open / zoom / markup / pin / save / hop

| Action | Profile | ms | Told? | Result |
| --- | --- | ---: | --- | --- |
| Survey open 6-page sheet | CPU 4× | **5 927** | spinner 0 | Canvas. Page 1 letter |
| Survey wheel zoom | CPU 4× | — | — | **21 FPS**, 37 frames, 9 gaps >50 ms, **2 >200 ms**, 11 long tasks, max **554 ms** |
| Survey wheel zoom | CPU 6× | — | — | **8 FPS**, 14 frames, 4 gaps >200 ms, 24 long tasks, max **1028 ms** |
| Survey rectangle | CPU 4× | **2 782** | no toast | Markup on page 1 |
| Walkthu open walk | CPU 4× | **2 444** | “Loading annotations…” | Plan on screen |
| Walkthu wheel zoom | CPU 4× | — | — | **53 FPS**, 96 frames, **0** gaps >50 ms, 2 long tasks, max **296 ms** |
| Walkthu pin | CPU 4× | 1 974 | Mic blocked | **0** nodes (Start is record, not pin) |
| Plot Add Sheet dblclick | CPU 4× | 1 642 | Saved | Tabs **B** and **B1** (one extra, not two) |
| Plot camera C | CPU 4× | 810 | Saved | Empty sheet still “Place floor plan” — C did not land |
| Survey + New issue dblclick | Slow 3G + CPU 4× | 7 191 | none | SQL 1→1. No dialog. Button still enabled |
| Survey issue title save | Slow 3G + CPU 4× | **10 108** | none, spin 0 | SQL `P70ZIG307e slow-save`. Synced · Pro |
| Survey Send to Walkthru dblclick | Slow 3G + CPU 4× | 14 058 | none | Walks 1→1 (already linked). No duplicate |

No silent timeout on save: the title landed. New issue and Send to Walkthru under Slow 3G + 4× CPU did **not** duplicate; they also showed **no busy state**.

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P70ZIG307e` projects/walks **0** after wipe. Plot jobs only **P12Pass12Job**.
