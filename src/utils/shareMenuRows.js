// The Share menu of an open document (KAL-1001): one list, one order, in
// Survey, Walkthru and Plot. Invite or link, Send to the other two apps, every export,
// Save to a drive, then the job file, with a thin line between the groups.
// The word is "Export", never "Download", except for the job file. The desktop
// top bar and the phone's rail both draw these rows; a row whose handler is
// missing is left out. Pure.

const GROUPS = Object.freeze([
  [
    { id: 'share', label: 'Invite people or copy link…', icon: 'share', title: 'Choose who can open this document, or get a link to send.' },
  ],
  [
    { id: 'sendWalkthru', label: 'Send to Walkthru', icon: 'sendToWalkthru' },
    { id: 'sendPlot', label: 'Send to Plot', icon: 'sendToPlot' },
  ],
  [
    { id: 'exportPdf', label: 'Export PDF…', icon: 'filePdf', title: 'Annotated, flattened or plain, and which pages.' },
    { id: 'print', label: 'Print…', icon: 'printer' },
    { id: 'exportPptx', label: 'Export PowerPoint (.pptx)', icon: 'presentation', title: 'One slide a page, with the marks on it.' },
    { id: 'exportXlsx', label: 'Export Excel (.xlsx)', icon: 'fileSpreadsheet', title: 'This survey as a spreadsheet.' },
    { id: 'exportXfdf', label: 'Export annotations (XFDF)', icon: 'fileDown', title: 'Your marks in a separate file for Acrobat or Bluebeam. Your PDF stays the same.' },
    { id: 'exportZip', label: 'Export review package (ZIP)', icon: 'fileArchive', title: 'Your marks, a log of changes and page pictures in one ZIP file. Your PDF stays the same.' },
    { id: 'pdfTools', label: 'PDF tools…', icon: 'document', title: 'Merge, split, compress, make searchable and more. The result is saved as a new document.' },
  ],
  [
    { id: 'saveOneDrive', label: 'Save to OneDrive…', icon: 'cloudUpload' },
    { id: 'saveGoogle', label: 'Save to Google Drive…', icon: 'driveUpload' },
    { id: 'driveSync' },
  ],
  [
    { id: 'jobFile', label: 'Download job file (.kvjob)', icon: 'package', title: 'This document, its marks and its survey items in one file that Survey, Walkthru and Plot open.' },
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
