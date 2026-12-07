# Survey Look — 5 fixtures, OCR vs vision

Spend **$0**. Vision model not called. Tesseract 5 + pdftotext on repo fixtures (tag-sheet, sample plan, welcome sheet, made-up Von Duprin plate, door-tags).

Product Look (`action: look`) sends the **whole JPEG** to Groq/OpenAI. Survey already ships `tesseract.js` for plan OCR. Look does not call it.

| fixture | gold | OCR / PDF text | deterministic? | what Look still needs a model for |
| --- | --- | --- | --- | --- |
| tag-sheet.pdf | 54 × 310H-F03-Cxx | PDF text 54/54; raster OCR **0/54** | **yes — pdf.js text** | nothing if the sheet is a PDF |
| sample-floor-plan.pdf | 7 room names | rooms OK; dims `10°-0"` / `12.0"` | **yes — OCR + room list** | counting rooms by geometry if text is missing |
| welcome/sheet.webp | Outlet 1–8 table | body OK; headers garbled | **yes — table OCR, or the xlsx itself** | nothing |
| hardware plate | VON DUPRIN 99, D-117 | perfect | **yes — regex** | “is this mounted” if the photo showed a door |
| door-tags.pdf | D-101…D-106, SD-110, D-201/202 | OCR `D- 104` space | **yes — squeeze spaces** | nothing |

Vision still earns its keep for mounted / pulled / damaged. Printed tags and vector sheets should not leave the device.

Related: #2150 (Look may guess a label). This probe is the unused OCR path, not the guess.
