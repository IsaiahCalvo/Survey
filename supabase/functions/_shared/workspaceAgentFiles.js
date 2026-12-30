import { openJobFile, jobFileDownload, jobToWalk } from './suite/jobPackage.js';
import { buildReturnManifest, jobPagesOf, markupsFromPage, returnFileName, withReturnPageSizes, writeReturnJob } from './suite/jobReturn.js';
import { matchCategories } from './suite/walkthruHandoff.js';
import { SEND_STILL_WAITS, inSendTurn } from './suite/sendTurn.js';
import { sendWalkToProject } from './suite/walkthruHandoffRun.js';
import { withFreeProjectName } from './suite/projectFileName.js';
import { readColumnMap, readSheetMap } from './services/excelSheetMap.js';
import { categoriesOf, checklistOf, itemText, modulesOf } from './services/templateConfigShape.js';
import { linkDocumentTemplates } from './services/linkDocumentTemplates.js';
import { createWorkspaceTemplate, getWorkspaceTemplate, requireWorkspaceProject, storeWorkspacePdf } from './workspaceAgentData.js';
import { decodeAgentFile, encodeAgentFile, validateWorkspaceInput, WorkspaceToolError } from './workspaceAgentInputs.js';
import { AGENT_FILE_LIMIT, WORKSPACE_AGENT_TOOLS } from './workspaceAgentSpec.js';
import { pdfPageInfo, pdfStreamBudget } from './workspaceAgentPdf.js';

const MAX_UNPACKED_BYTES = 12 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 512;
const JOB_BYTES = 64 * 1024 * 1024;
const JOB_ENTRIES = 1000;
const TRANSFER_BUCKET = 'survey-agent-kvjobs';

// Count central directory records before JSZip can collapse duplicate names.
function checkJobEntryCount(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = Math.max(0, bytes.length - 22 - 65535);
  for (let end = bytes.length - 22; end >= first; end--) {
    if (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== bytes.length) continue;
    const total = view.getUint16(end + 10, true);
    const offset = view.getUint32(end + 16, true);
    const size = view.getUint32(end + 12, true);
    if (total > JOB_ENTRIES) throw new WorkspaceToolError('The archive has too many entries.');
    if (offset + size !== end || view.getUint32(end + 4, true) !== 0 || view.getUint16(end + 8, true) !== total) break;
    let cursor = offset;
    for (let count = 0; count < total; count++) {
      if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) break;
      cursor += 46 + view.getUint16(cursor + 28, true) + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
      if (count === total - 1 && cursor === end) return;
    }
    break;
  }
  throw new WorkspaceToolError('Could not read the job archive directory.');
}

// Limit actual expansion, not the byte counts advertised in the ZIP.
export async function checkedArchive(bytes, maxBytes = MAX_UNPACKED_BYTES, maxEntries = MAX_ZIP_ENTRIES) {
  const { default: JSZip } = await import('jszip');
  let zip;
  try { zip = await JSZip.loadAsync(bytes); }
  catch { throw new WorkspaceToolError('Could not read the archive.'); }
  const entries = Object.values(zip.files);
  if (entries.length > maxEntries) throw new WorkspaceToolError('The archive has too many entries.');
  let unpacked = 0;
  for (const file of entries) {
    const path = file.dir ? file.name.slice(0, -1) : file.unsafeOriginalName;
    if (/[\\\u0000-\u001f]/.test(path) || path?.split('/').some((part) => !part || part === '.' || part === '..')
      || (!file.dir && path !== file.name)) throw new WorkspaceToolError('The archive contains an invalid path.');
    if (file.dir) continue;
    await new Promise((resolve, reject) => {
      const stream = file.internalStream('uint8array');
      stream.on('data', (chunk) => {
        unpacked += chunk.length;
        if (unpacked > maxBytes) {
          stream.pause();
          reject(new WorkspaceToolError(`The archive expands beyond ${maxBytes / (1024 * 1024)} MiB.`));
        }
      }).on('error', () => reject(new WorkspaceToolError('Could not decompress the archive.')))
        .on('end', resolve).resume();
    });
  }
  return zip;
}

export async function uploadWorkspacePdf(db, userId, args) {
  await requireWorkspaceProject(db, args.project_id, 'editor');
  const bytes = decodeAgentFile(args.file_base64);
  const pages = await pdfPageInfo(bytes);
  const template = args.template_id ? await getWorkspaceTemplate(db, args.template_id) : null;
  if (template && template.user_id !== userId) {
    throw new WorkspaceToolError('Choose a template you own to link to the PDF.');
  }
  const stored = await storeWorkspacePdf(db, userId, args.project_id, args.filename, bytes, pages.length, pages);
  if (template && !await linkDocumentTemplates({ client: db, documentId: stored.id, userId, templateRowIds: [template.id] })) {
    throw new WorkspaceToolError('Could not link the template. Retry with the same PDF to finish linking it.');
  }
  return { ...stored, pages: pages.map(({ width, height }, index) => ({ page: index + 1, width, height })) };
}

export function workbookTemplate(workbook, { name, header_row = 1, module_name = 'Imported' }) {
  const sheets = readSheetMap(workbook);
  const columns = readColumnMap(workbook);
  const modules = new Map();
  for (const sheet of workbook.worksheets) {
    if (sheet.state !== 'visible' || sheet.name === '_SurveyMetadata' || (sheets.size && !sheets.has(sheet.name))) continue;
    const mapping = sheets.get(sheet.name);
    const moduleId = mapping?.moduleId ?? null;
    const [categoryName, mappedModuleName] = sheet.name.split(' - ');
    const module = modules.get(moduleId) ?? {
      name: mapping && mappedModuleName ? mappedModuleName : module_name,
      categories: [],
    };
    const mappedColumns = columns.get(sheet.name);
    const checklist = [];
    sheet.getRow(header_row).eachCell((cell) => {
      const value = cell.result ?? cell.value;
      const header = value instanceof Date ? value.toISOString()
        : Array.isArray(value?.richText) ? value.richText.map((part) => part.text).join('')
        : ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';
      const text = header.trim();
      if (!text) return;
      const itemId = mappedColumns?.get(text);
      if (!mappedColumns) checklist.push(text);
      else if (itemId) checklist.push(text);
    });
    if (!checklist.length) throw new WorkspaceToolError(`Sheet "${sheet.name}" has no usable checklist headers in row ${header_row}.`);
    module.categories.push({
      name: mapping ? categoryName : sheet.name,
      checklist,
    });
    modules.set(moduleId, module);
  }
  if (!modules.size) throw new WorkspaceToolError('The workbook has no visible sheets to turn into categories.');
  return { name, modules: [...modules.values()] };
}

const MAX_WORKBOOK_SHEETS = 50;
const MAX_WORKSHEET_ROW = 50_000;
const MAX_WORKSHEET_COLUMN = 1_024;
const MAX_WORKSHEET_CELLS = 100_000;
const reservedSheetNames = new Set(['__proto__', 'constructor', 'prototype']);

function checkWorksheetAddress(address) {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,4})$/.exec(address);
  if (!match) throw new WorkspaceToolError('The workbook has an invalid or out-of-bounds cell address.');
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  if (column > MAX_WORKSHEET_COLUMN || Number(match[2]) > MAX_WORKSHEET_ROW) {
    throw new WorkspaceToolError('The workbook exceeds 50,000 rows or 1,024 columns.');
  }
}

function checkWorkbookXml(SaxesParser, xml, checkTag, stripDefinedNames = false) {
  const parser = new SaxesParser();
  const kept = [];
  let cursor = 0;
  let depth = 0;
  let skipDepth = 0;
  let tagStart = 0;
  parser.on('doctype', () => { throw new WorkspaceToolError('Workbook XML may not use a document type declaration.'); });
  parser.on('opentagstart', () => { tagStart = xml.lastIndexOf('<', parser.position - 1); });
  parser.on('opentag', (tag) => {
    if (++depth > 64) throw new WorkspaceToolError('Workbook XML is nested too deeply.');
    if (skipDepth) return;
    if (stripDefinedNames && tag.name.split(':').at(-1) === 'definedNames') {
      kept.push(xml.slice(cursor, tagStart));
      skipDepth = depth;
    } else {
      checkTag(tag);
    }
  });
  parser.on('closetag', () => {
    if (depth === skipDepth) {
      cursor = parser.position;
      skipDepth = 0;
    }
    depth--;
  });
  parser.write(xml).close();
  return kept.length ? kept.join('') + xml.slice(cursor) : xml;
}

export async function checkedWorkbook(zip) {
  const [{ default: JSZip }, { SaxesParser }] = await Promise.all([import('jszip'), import('saxes')]);
  const clean = new JSZip();
  const workbookPath = 'xl/workbook.xml';
  if (!zip.file(workbookPath)) throw new WorkspaceToolError('Provide an .xlsx workbook.');
  let sheets = 0;
  let worksheets = 0;
  let cells = 0;
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue;
    const path = file.name;
    let xml;
    if (path === workbookPath) {
      xml = checkWorkbookXml(SaxesParser, await file.async('string'), ({ name, attributes }) => {
        if (name !== 'sheet') return;
        if (++sheets > MAX_WORKBOOK_SHEETS) throw new WorkspaceToolError('The workbook has more than 50 sheets.');
        if (!attributes.name || reservedSheetNames.has(attributes.name)) {
          throw new WorkspaceToolError('The workbook uses a reserved or empty sheet name.');
        }
        if (!/^[1-9][0-9]{0,3}$/.test(attributes.sheetId) || reservedSheetNames.has(attributes['r:id'])) {
          throw new WorkspaceToolError('The workbook has an invalid sheet identifier.');
        }
      }, true);
    } else if (/^xl\/worksheets\/sheet[0-9]+\.xml$/.test(path)) {
      if (++worksheets > MAX_WORKBOOK_SHEETS) throw new WorkspaceToolError('The workbook has more than 50 sheets.');
      xml = checkWorkbookXml(SaxesParser, await file.async('string'), ({ name, attributes }) => {
        if ((name === 'row' || name === 'c') && ++cells > MAX_WORKSHEET_CELLS) {
          throw new WorkspaceToolError('The workbook has too many worksheet rows and cells.');
        }
        if (name === 'row' && (!/^[1-9][0-9]{0,4}$/.test(attributes.r) || Number(attributes.r) > MAX_WORKSHEET_ROW)) {
          throw new WorkspaceToolError('The workbook exceeds 50,000 rows or has an invalid row number.');
        }
        if (name === 'c') checkWorksheetAddress(attributes.r);
        if (name === 'dimension' && attributes.ref) {
          for (const address of attributes.ref.split(':')) checkWorksheetAddress(address);
        }
        if (name === 'col' && [attributes.min, attributes.max].some((value) =>
          !/^[1-9][0-9]{0,3}$/.test(value) || Number(value) > MAX_WORKSHEET_COLUMN)) {
          throw new WorkspaceToolError('The workbook exceeds 1,024 columns or has an invalid column number.');
        }
      });
    } else if (/^xl\/(?:sharedStrings\.xml|styles\.xml|_rels\/workbook\.xml\.rels|worksheets\/_rels\/sheet[0-9]+\.xml\.rels)$/.test(path)) {
      xml = checkWorkbookXml(SaxesParser, await file.async('string'), ({ name, attributes }) => {
        if (name === 'Relationship' && reservedSheetNames.has(attributes.Id)) {
          throw new WorkspaceToolError('The workbook has a reserved relationship identifier.');
        }
      });
    }
    if (xml !== undefined) clean.file(path, xml);
  }
  return clean.generateAsync({ type: 'uint8array' });
}

export async function importWorkspaceExcel(db, userId, args) {
  const bytes = decodeAgentFile(args.file_base64);
  const zip = await checkedArchive(bytes);
  const { Workbook } = (await import('exceljs')).default;
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(await checkedWorkbook(zip), { ignoreNodes: ['mergeCells', 'dataValidations', 'conditionalFormatting', 'drawing', 'extLst'] });
  } catch (error) {
    if (error instanceof WorkspaceToolError) throw error;
    throw new WorkspaceToolError('Could not read the .xlsx workbook.');
  }
  const template = workbookTemplate(workbook, args);
  validateWorkspaceInput(WORKSPACE_AGENT_TOOLS.find(({ name }) => name === 'create_template').inputSchema, template);
  return createWorkspaceTemplate(db, userId, template);
}

export async function prepareWorkspaceJobUpload(db, userId, args) {
  await requireWorkspaceProject(db, args.project_id, 'editor');
  const path = `${userId}/input/${crypto.randomUUID()}.kvjob`;
  const { data, error } = await db.storage.from(TRANSFER_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) throw new WorkspaceToolError('Could not prepare the job upload.');
  return { storage_path: path, upload_url: data.signedUrl, upload_token: data.token };
}

async function readJob(db, args) {
  if (Boolean(args.file_base64) === Boolean(args.storage_path)) {
    throw new WorkspaceToolError('Give either file_base64 or storage_path.');
  }
  let bytes;
  if (args.storage_path) {
    if (!/^[0-9a-f-]{36}\/input\/[0-9a-f-]{36}\.kvjob$/.test(args.storage_path)) {
      throw new WorkspaceToolError('Use the storage_path from prepare_kvjob_upload.');
    }
    const { data, error } = await db.storage.from(TRANSFER_BUCKET).download(args.storage_path);
    if (error || !data) throw new WorkspaceToolError('Could not download the uploaded job.');
    if (data.size > JOB_BYTES) throw new WorkspaceToolError('The job exceeds 64 MiB.');
    bytes = new Uint8Array(await data.arrayBuffer());
  } else {
    bytes = decodeAgentFile(args.file_base64);
  }
  checkJobEntryCount(bytes);
  await checkedArchive(bytes, JOB_BYTES, JOB_ENTRIES);
  try {
    const data = await openJobFile(bytes);
    const { pages, items } = data.manifest;
    if (Number(data.manifest.version) !== 1 || !Array.isArray(pages) || pages.length > 100
      || (items != null && (!Array.isArray(items) || items.length > 5000))) {
      throw new WorkspaceToolError('The job needs version 1, up to 100 pages and 5,000 tracked items.');
    }
    const ids = pages.map((page) => typeof page?.pageId === 'string' ? page.pageId.trim() : '');
    if (ids.includes('') || new Set(ids).size !== ids.length) {
      throw new WorkspaceToolError('Every drawing page in the job needs a unique page id.');
    }
    return data;
  } catch (error) {
    if (error instanceof WorkspaceToolError) throw error;
    throw new WorkspaceToolError('Could not read the version 1 .kvjob package.');
  }
}

export async function importWorkspaceJob(db, userId, args, openDoc) {
  await requireWorkspaceProject(db, args.project_id, 'editor');
  const row = await getWorkspaceTemplate(db, args.template_id);
  const template = { ...row.config, modules: modulesOf(row.config) };
  const module = template.modules.find((entry) => entry.id === args.module_id);
  if (!module) throw new WorkspaceToolError('Choose a module id from get_template.');
  const { manifest, library, zip } = await readJob(db, args);
  const walk = jobToWalk(manifest, library);
  const mapping = matchCategories(walk.nodeTypes, template, args.module_id);
  const preview = { ...mapping, source: walk.source, drawings: walk.floors.length, extras: walk.extras };
  if (args.preview !== false) return preview;
  if (mapping.nameMatches.length && args.confirm_name_matches !== true) {
    throw new WorkspaceToolError('Confirm the exact-name category matches from the preview before importing.');
  }
  const categoryFor = { ...mapping.linked };
  for (const entry of mapping.nameMatches) categoryFor[entry.nodeTypeId] = entry.categoryId;

  // Preflight the package PDFs before the first database change. De-duplicating
  // drawings by content and devices by suiteId makes a partial import retryable.
  const download = jobFileDownload(zip);
  const inputs = new Map();
  const sizes = new WeakMap();
  const budget = pdfStreamBudget();
  const pagesFor = async (blob) => {
    let pages = sizes.get(blob);
    if (!pages) {
      pages = await pdfPageInfo(new Uint8Array(await blob.arrayBuffer()), budget);
      sizes.set(blob, pages);
    }
    return pages;
  };
  for (const floor of walk.floors) {
    if (floor.asset.format !== 'pdf' || inputs.has(floor.asset.storage_path)) continue;
    const { data: blob, error } = await download(floor.asset.storage_path);
    if (error || !blob) throw new WorkspaceToolError('A drawing listed in the job is missing.');
    await pagesFor(blob);
    inputs.set(floor.asset.storage_path, { data: blob, error: null });
  }
  const send = () => sendWalkToProject({
    // This is an offline package. Keep a job id from resolving live Walkthru
    // assets with the same id in the signed-in person's account.
    supabase: null, walk, template, moduleId: args.module_id, categoryFor,
    download: (path) => inputs.get(path),
    newId: () => crypto.randomUUID(),
    pageSizes: async (blob) => {
      const pages = await pagesFor(blob);
      return (page) => pages[page - 1] ?? null;
    },
    addPdfToProject: async (file) => {
      const safeName = file.name.slice(0, -4).replace(/[\\/\u0000-\u001f\u007f]/g, '-').slice(0, 220) || 'Drawing';
      const safeFile = new File([file], `${safeName}.pdf`, { type: 'application/pdf' });
      const named = await withFreeProjectName(safeFile, { supabase: db, projectId: args.project_id });
      const bytes = new Uint8Array(await named.arrayBuffer());
      return storeWorkspacePdf(db, userId, args.project_id, named.name, bytes, (await pdfPageInfo(bytes)).length);
    },
    openDoc,
    linkTemplate: row.user_id === userId ? async (documentId) => {
      if (!await linkDocumentTemplates({ client: db, documentId, userId, templateRowIds: [row.id] })) {
        throw new WorkspaceToolError('Could not link the template to an imported drawing. Retry with the same job.');
      }
    } : null,
  });
  // One send into a Project at a time (KAL-1055); a tool call can't wait as long as a person's window.
  let result;
  try {
    result = await inSendTurn({ client: db, projectId: args.project_id, longest: 45_000, work: send });
  } catch (error) {
    throw error?.message === SEND_STILL_WAITS ? new WorkspaceToolError(SEND_STILL_WAITS) : error;
  }
  const categories = categoriesOf(module).length;
  return { ...result, source: walk.source, extras: walk.extras, categories };
}

export async function exportWorkspaceJob(db, args, readDoc, transfer) {
  await requireWorkspaceProject(db, args.project_id, 'viewer');
  const { manifest: sourceManifest, zip } = await readJob(db, args);
  const jobPageIds = new Set(sourceManifest.pages.map(({ pageId }) => pageId.trim()));
  const jobItemIds = new Set((sourceManifest.items ?? []).map((item) => item?.suiteId?.trim?.()).filter(Boolean));
  const { data: rows, error } = await db.from('documents').select('id, name, agent_page_sizes').eq('project_id', args.project_id)
    .eq('archived', false).is('user_archived_at', null).is('superseded_by', null).limit(101);
  if (error) throw new WorkspaceToolError('Could not read the Project drawings.');
  if (rows.length > 100) throw new WorkspaceToolError('This Project has more than 100 drawings. Use Survey’s Project return flow.');
  const documents = [];
  const marksByDoc = new Map();
  for (const row of rows) {
    const { markers, byPage } = await readDoc(row.id);
    const matchingMarkers = Object.fromEntries(Object.entries(markers).filter(([, marker]) => {
      const originId = marker?.suiteOrigin?.pageId;
      if (!originId) return true;
      return jobPageIds.has(originId);
    }));
    const pageSizes = Object.fromEntries((Array.isArray(row.agent_page_sizes) ? row.agent_page_sizes : [])
      .map((size, index) => [index + 1, size]));
    documents.push({ documentId: row.id, name: row.name, pageSizes, markers: matchingMarkers });
    marksByDoc.set(row.id, byPage);
  }
  const matchedPages = jobPagesOf(documents, sourceManifest);
  if (!matchedPages.size && !documents.some(({ markers }) => Object.values(markers).some((marker) => jobItemIds.has(marker?.suiteId)))) {
    throw new WorkspaceToolError('No drawings in this Project match the original job.');
  }
  const budget = pdfStreamBudget();
  const manifest = await withReturnPageSizes(sourceManifest, async (path) => {
    const file = zip.file(path);
    if (!file) return null;
    return pdfPageInfo(await file.async('uint8array'), budget);
  });
  const markups = [];
  for (const page of jobPagesOf(documents, manifest).values()) {
    const pageMarks = marksByDoc.get(page.documentId)?.[page.pageNumber];
    markups.push(...markupsFromPage(Array.isArray(pageMarks) ? pageMarks : pageMarks?.objects || [], { pageId: page.pageId, page: page.page }));
  }
  const { data: templates, error: templateError } = await db.from('templates').select('config').is('user_archived_at', null).limit(300);
  if (templateError) throw new WorkspaceToolError('Could not read the Project templates.');
  const categories = new Map();
  for (const { config } of templates) {
    for (const module of modulesOf(config)) {
      for (const category of categoriesOf(module)) categories.set(category.id, category);
    }
  }
  const { manifest: result, counts } = buildReturnManifest({
    manifest, documents, markups,
    checklistLabelOf: (marker, id) => {
      const line = checklistOf(categories.get(marker.categoryId)).find((entry) => entry.id === id);
      return line ? itemText(line) : null;
    },
    libraryOf: (marker) => {
      const category = categories.get(marker.categoryId);
      return category ? {
        categoryName: category.name,
        typeName: category.types?.find((type) => type.libraryEntryId && type.libraryEntryId === marker.libraryTypeEntryId)?.name,
      } : null;
    },
  });
  const blob = await writeReturnJob(zip, result);
  const filename = returnFileName(manifest);
  if (blob.size <= AGENT_FILE_LIMIT) {
    return { filename, file_base64: encodeAgentFile(new Uint8Array(await blob.arrayBuffer())), counts };
  }
  if (!transfer || blob.size > JOB_BYTES) throw new WorkspaceToolError('Could not transfer the return package.');
  const storage = transfer.admin.storage.from(TRANSFER_BUCKET);
  const path = `${transfer.userId}/return/${crypto.randomUUID()}.kvjob`;
  const { error: uploadError } = await storage.upload(path, blob, { contentType: 'application/octet-stream', upsert: false });
  if (uploadError) throw new WorkspaceToolError('Could not store the return package.');
  const expiresIn = 600;
  const { data, error: signError } = await storage.createSignedUrl(path, expiresIn, { download: filename });
  if (signError || !data?.signedUrl) {
    await storage.remove([path]);
    throw new WorkspaceToolError('Could not sign the return download.');
  }
  return { filename, download_url: data.signedUrl, expires_in: expiresIn, counts };
}
