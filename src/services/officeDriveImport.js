export const OFFICE_IMPORT_ACCEPT = 'application/pdf,.pdf,.xlsx,.xlsm,.vsdx';
const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function officeImportKind(name) {
  return /\.pdf$/i.test(name) ? 'pdf' : /\.xlsx$|\.xlsm$/i.test(name) ? 'excel' : /\.vsdx$/i.test(name) ? 'visio' : null;
}

export async function officeImportPdf(file) {
  const kind = officeImportKind(file.name);
  if (kind === 'pdf') return file.type === 'application/pdf' ? file : new File([file], file.name, { type: 'application/pdf' });
  if (!kind) throw new Error('Choose a PDF, Excel workbook, or Visio drawing.');
  if (file.size > MAX_FILE_BYTES) throw new Error('The file exceeds Survey’s 100 MB import limit.');
  const data = new Uint8Array(await file.arrayBuffer());
  const bytes = kind === 'visio'
    ? await (await import('../utils/visioImport.js')).visioToPdf(data, file.name)
    : await (await import('../utils/workbookPdfImport.js')).workbookToPdf(data);
  return new File([bytes], file.name.replace(/\.[^.]+$/, '.pdf'), { type: 'application/pdf' });
}
