// The Share menu of an open document (KAL-1001): one list, one order, in
// Survey, Walkthru and Plot. Invite or link, Send to the other two apps, every export,
// Save to a drive and the live sheet, then a copy of the document, with a thin
// line between the groups. The word is "Export", never "Download". The desktop
// top bar and the phone's rail both draw these rows; a row whose handler is
// missing is left out. A row with an `offReason` (from `extra`) stays, dimmed,
// and a press says why (KAL-1001). Pure.

const GROUPS = Object.freeze([
  [
    { id: 'share', label: 'Invite people or copy link…', icon: 'share', title: 'Choose who can open this document, or get a link to send.' },
  ],
  [
    { id: 'sendWalkthru', label: 'Send to Walkthru', icon: 'walkthruApp' },
    { id: 'sendPlot', label: 'Send to Plot', icon: 'plotApp' },
  ],
  [
    { id: 'exportPdf', label: 'Export PDF…', icon: 'filePdf', title: 'Annotated, flattened or plain, and which pages.' },
    { id: 'print', label: 'Print…', icon: 'printer' },
    { id: 'exportPptx', label: 'Export PowerPoint (.pptx)', icon: 'powerPoint', title: 'One slide a page, with the marks on it.' },
    { id: 'exportXlsx', label: 'Export Excel (.xlsx)', icon: 'excel', title: 'Your survey items and their checklists as a spreadsheet.' },
    { id: 'surveyReport', label: 'Export survey report…', icon: 'survey', title: 'A report of this survey as PowerPoint, PDF, Excel or CSV.' },
    { id: 'exportXfdf', label: 'Export annotations (XFDF)', icon: 'fileDown', title: 'Your marks in a separate file for Acrobat or Bluebeam. Your PDF stays the same.' },
    { id: 'exportZip', label: 'Export review package (ZIP)', icon: 'fileArchive', title: 'Your marks, a log of changes and page pictures in one ZIP file. Your PDF stays the same.' },
    { id: 'pdfTools', label: 'PDF tools…', icon: 'document', title: 'Merge, split, compress, make searchable and more. The result is saved as a new document.' },
  ],
  [
    { id: 'saveOneDrive', label: 'Save to OneDrive…', icon: 'oneDrive' },
    { id: 'saveGoogle', label: 'Save to Google Drive…', icon: 'googleDrive' },
    { id: 'driveSync' },
    { id: 'liveSheet', label: 'Sync Excel or Google Sheets…', icon: 'excel', title: 'Keep this survey and a live workbook in step.' },
  ],
  [
    { id: 'jobFile', label: 'Save a copy of this document', icon: 'package', title: 'The PDF, its marks and its survey items in one .kvjob file. Open it again in Survey, or in Walkthru or Plot.' },
  ],
]);

/** handlers: { [row id]: function }; extra: what is only known at run time ({ driveSync: { label, icon } }). */
export function shareMenuRows(handlers = {}, extra = {}) {
  return GROUPS.flatMap((group) => group
    .filter((row) => typeof handlers[row.id] === 'function')
    .map((row, index) => ({
      ...row,
      ...extra[row.id],
      ...(index === 0 ? { separatorBefore: true } : {}),
      onSelect: handlers[row.id],
    })));
}
