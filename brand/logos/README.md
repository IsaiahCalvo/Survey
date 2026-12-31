# Other makers' logos

These files are exactly what each owner publishes, fetched on 2026-12-30 (KAL-1072).
Never redraw, recolour, stretch or trim one. To update a logo, fetch it again from the
address below, then run `node scripts/build-brand-logos.mjs`. That writes
`src/utils/brandLogos.js`, which Walkthru and Plot copy byte for byte.

| File | From |
| --- | --- |
| `onedrive.svg` | `https://res.cdn.office.net/files/fabric-cdn-prod_20261110.001/assets/brand-icons/product/svg/onedrive_48x1.svg` |
| `sharepoint.svg` | the same folder, `sharepoint_48x1.svg` (fetched 2026-12-31, KAL-1082) |
| `excel.svg`, `powerpoint.svg`, `visio.svg` | `https://res.cdn.office.net/files/fabric-cdn-prod_20261110.001/assets/item-types/16/` (`xlsx.svg`, `pptx.svg`, `vsdx.svg`) |
| `microsoft.svg` | `ms-symbollockup_mssymbol_19.svg` on learn.microsoft.com (sign-in branding) |
| `google-drive.svg` | `https://www.gstatic.com/images/branding/productlogos/drive_2026/v2/web/192px.svg` |
| `google-sheets.svg` | `https://www.gstatic.com/images/branding/productlogos/sheets_2026/v2/web/192px.svg` |
| `google.png` | `https://www.gstatic.com/images/branding/googleg_gradient/2x/googleg_gradient_standard_48dp.png` |

## What the owners allow

- **Microsoft:** the Fabric assets license (aka.ms/fluentui-assets-license) lets an app that
  works with a Microsoft service show that service's icon and the icons for its kinds of
  file. Use the current version, change only its size, put the name beside it, and never
  make it stand out more than our own name.
- **Google Drive and Sheets:** no approval is needed to show the icon for a real Drive or
  Sheets link. Change only its size. Write "Google Drive" and "Google Sheets" in full.
- **Google sign-in:** the G in its standard colours, never one colour.

## Kinds of file with no maker's logo

PDF, CAD (DWG, DXF) and CSV use our own drawings, in `scripts/build-brand-logos.mjs`: a page
with the kind on a band. Adobe's and Autodesk's logos may not stand for a file we make.
