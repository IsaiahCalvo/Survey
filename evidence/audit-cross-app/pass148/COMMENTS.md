# Pass 148 — Pass 147 loose ends

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused.

## GitHub

- No new issue.
- Comment [Survey #2556](https://github.com/IsaiahCalvo/Survey/issues/2556): with a freshly drawn rectangle left selected (8 handles), Ctrl+C/V and Ctrl+D added copies; Delete/undo/redo worked.
- Comment [Survey #2313](https://github.com/IsaiahCalvo/Survey/issues/2313): Cloud drawn outside Survey mode is in XFDF (`subject="Cloud" style="cloudy"`) and the Annotated PDF. Survey mode was not retested.
- Comment [Survey #2143](https://github.com/IsaiahCalvo/Survey/issues/2143): live Survey marks exported XFDF (1247 B, four annots), no empty toast.
- Comment [Survey #2601](https://github.com/IsaiahCalvo/Survey/issues/2601): Flattened of a live-drawn Cloud burns the scallops in (3781 B, 0 /Annot). The imported-annot blank page in that ticket is a different surface.

## What held

- Text box: click on the page box opens the editor (X / Keep). Typing P148 TEXT and Keep persists, survives reload, and round-trips in Annotated PDF + XFDF. Pass 147 miss was harness (Escape on an empty box discards).
- Copy/paste/duplicate/delete/undo with an actual pick (handles visible).
- Annotated PDF: page 1 Square+Square+FreeText, page 2 Circle, page 3 empty. pdftoppm matches the viewer.
- XFDF lists Cloud, Rectangle, Text Box (`P148 TEXT`), Ellipse on the right pages.
- ZIP 52 KB with annotations.xfdf and page thumbnails.
- Flattened of a live Cloud: burned-in pixels, 0 annots.
- Reimport of the annotated PDF shows the same cloud, rectangle, and P148 TEXT.

## What did not

- First-pass V+click after the text step did not pick (handles 0). Copy/delete there no-op’d. Not a product bug.
- Multi-select (Shift+click) still showed one selected cloud, not two marks.
- There is no in-app XFDF import. New / Import is a PDF review card. Compared via the annotated PDF instead.
