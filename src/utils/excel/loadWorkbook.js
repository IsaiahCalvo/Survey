import { zipSync } from 'fflate';
import { safeUnzip } from '../visio/safe-unzip.ts';

// Excel opens workbooks that ExcelJS stops at. Reports made by other programs
// often name every tag with a prefix (<x:row>), leave out a cell's address, or
// carry a document-details part ExcelJS doesn't know, or give a table's whole
// path. This writes the same workbook the way Excel does.
const tidyXml = (xml) => {
  const prefixes = [...(xml.match(/<(?![?!])[^>]*>/)?.[0] || '').matchAll(/\sxmlns:([\w.-]+)="([^"]*)"/g)]
    .filter(([, , space]) => /\/spreadsheetml\/2006\/main$|\/spreadsheetml\/main$|\/package\/2006\/(relationships|content-types)$/.test(space));
  return prefixes.reduce((text, [, prefix]) => text
    .replace(new RegExp(`(</?)${prefix}:`, 'g'), '$1')
    .replace(new RegExp(`\\sxmlns:${prefix}=`), ' xmlns='), xml);
};

const columnName = (n) => (n > 26 ? columnName(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const columnNumber = (name) => [...name].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

const addressCells = (xml) => {
  let row = 0;
  let column = 0;
  return xml.replace(/<(row|c)(?=[\s/>])([^>]*)>/g, (tag, name, rest) => {
    const at = rest.match(/\sr="([A-Z]*)(\d+)"/);
    if (name === 'row') { row = at ? Number(at[2]) : row + 1; column = 0; return at ? tag : `<row r="${row}"${rest}>`; }
    column = at ? columnNumber(at[1]) : column + 1;
    return at ? tag : `<c r="${columnName(column)}${row}"${rest}>`;
  });
};

function tidied(data) {
  const files = {};
  for (const [name, bytes] of Object.entries(safeUnzip(data))) {
    if (/^docProps\//.test(name)) continue;
    if (!/\.(xml|rels)$/.test(name)) { files[name] = bytes; continue; }
    const xml = tidyXml(new TextDecoder().decode(bytes)).replaceAll('Target="/xl/tables/', 'Target="../tables/');
    files[name] = new TextEncoder().encode(/^xl\/worksheets\/[^/]+\.xml$/.test(name) ? addressCells(xml) : xml);
  }
  return zipSync(files, { level: 1 });
}

// ExcelJS never ends on a drop-down list put on whole columns: it keeps one for every cell.
const READ_ONLY = { ignoreNodes: ['dataValidations'] };

/** A new ExcelJS workbook read from a file's bytes, to look at. Its drop-down lists are left out, so never save it. */
export async function loadWorkbook(ExcelJS, data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  try {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes, READ_ONLY);
    return book;
  } catch (error) {
    try {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(tidied(bytes), READ_ONLY);
      return book;
    } catch { throw error; }
  }
}
