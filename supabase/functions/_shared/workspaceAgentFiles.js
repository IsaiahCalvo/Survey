import { openJobFile, jobFileDownload, jobToWalk } from '../../../src/suite/jobPackage.js';
import { buildReturnManifest, jobPagesOf, markupsFromPage, returnFileName, writeReturnJob } from '../../../src/suite/jobReturn.js';
import { matchCategories } from '../../../src/suite/walkthruHandoff.js';
import { sendWalkToProject } from '../../../src/suite/walkthruHandoffRun.js';
import { withFreeProjectName } from '../../../src/suite/projectFileName.js';
import { readColumnMap, readSheetMap } from '../../../src/services/excelSheetMap.js';
import { categoriesOf, modulesOf } from '../../../src/services/templateConfigShape.js';
import { linkDocumentTemplates } from '../../../src/services/sharedTemplates.js';
import { createWorkspaceTemplate, getWorkspaceTemplate, requireWorkspaceProject, storeWorkspacePdf } from './workspaceAgentData.js';
import { decodeAgentFile, encodeAgentFile, validateWorkspaceInput, WorkspaceToolError } from './workspaceAgentInputs.js';
import { AGENT_FILE_LIMIT, WORKSPACE_AGENT_TOOLS } from './workspaceAgentSpec.js';

const MAX_UNPACKED_BYTES = 12 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 512;

// Limit actual expansion, not the byte counts advertised in the ZIP.
async function checkedArchive(bytes) {
  const { default: JSZip } = await import('jszip');
  let zip;
  try { zip = await JSZip.loadAsync(bytes); }
  catch { throw new WorkspaceToolError('Could not read the archive.'); }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) throw new WorkspaceToolError('The archive has too many entries.');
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
        if (unpacked > MAX_UNPACKED_BYTES) {
          stream.pause();
          reject(new WorkspaceToolError('The archive expands beyond 12 MiB.'));
        }
      }).on('error', () => reject(new WorkspaceToolError('Could not decompress the archive.')))
        .on('end', resolve).resume();
    });
  }
  return zip;
}

async function pdfPageInfo(bytes) {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    throw new WorkspaceToolError('Provide a valid PDF file.');
  }
  const { PDFDocument } = await import('pdf-lib');
  try {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    const pages = pdf.getPages().map((page) => {
      const box = page.getCropBox();
      const rotation = ((page.getRotation().angle % 360) + 360) % 360;
      return rotation === 90 || rotation === 270
        ? { width: box.height, height: box.width, rotation }
        : { width: box.width, height: box.height, rotation };
    });
    if (pages.length) return pages;
  } catch { /* Report a file-specific error below. */ }
  throw new WorkspaceToolError('Could not read the PDF pages. Check that the PDF opens without a password.');
}

export async function uploadWorkspacePdf(db, userId, args) {
  await requireWorkspaceProject(db, args.project_id, 'editor');
  const bytes = decodeAgentFile(args.file_base64);
  const pages = await pdfPageInfo(bytes);
  return storeWorkspacePdf(db, userId, args.project_id, args.filename, bytes, pages.length);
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
      // The template uses headers only. Formulae, hyperlinks and other cell
      // objects are irrelevant as checklist text.
      if (typeof cell.value !== 'string') return;
      const text = cell.value.trim();
      if (!text) return;
      const itemId = mappedColumns?.get(text);
      if (!mappedColumns) checklist.push(text);
      else if (itemId) checklist.push(text);
    });
    module.categories.push({
      name: mapping ? categoryName : sheet.name,
      checklist,
    });
    modules.set(moduleId, module);
  }
  if (!modules.size) throw new WorkspaceToolError('The workbook has no visible sheets to turn into categories.');
  return { name, modules: [...modules.values()] };
}

export async function importWorkspaceExcel(db, userId, args) {
  const bytes = decodeAgentFile(args.file_base64);
  const zip = await checkedArchive(bytes);
  if (!zip.file('xl/workbook.xml')) throw new WorkspaceToolError('Provide an .xlsx workbook.');
  const { Workbook } = (await import('exceljs')).default;
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(bytes, { ignoreNodes: ['mergeCells', 'dataValidations', 'conditionalFormatting', 'drawing', 'extLst'] });
  } catch {
    throw new WorkspaceToolError('Could not read the .xlsx workbook.');
  }
  const template = workbookTemplate(workbook, args);
  validateWorkspaceInput(WORKSPACE_AGENT_TOOLS.find(({ name }) => name === 'create_template').inputSchema, template);
  return createWorkspaceTemplate(db, userId, template);
}

async function readJob(input) {
  const bytes = decodeAgentFile(input);
  await checkedArchive(bytes);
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
  const { manifest, library, zip } = await readJob(args.file_base64);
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
  const pagesFor = async (blob) => {
    let pages = sizes.get(blob);
    if (!pages) {
      pages = await pdfPageInfo(new Uint8Array(await blob.arrayBuffer()));
      sizes.set(blob, pages);
    }
    return pages;
  };
  for (const floor of walk.floors) {
    if (floor.asset.format !== 'pdf') continue;
    const { data: blob, error } = await download(floor.asset.storage_path);
    if (error || !blob) throw new WorkspaceToolError('A drawing listed in the job is missing.');
    await pagesFor(blob);
    inputs.set(floor.asset.storage_path, { data: blob, error: null });
  }
  const result = await sendWalkToProject({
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
  const categories = categoriesOf(module).length;
  return { ...result, source: walk.source, extras: walk.extras, categories };
}

export async function exportWorkspaceJob(db, args, readDoc) {
  await requireWorkspaceProject(db, args.project_id, 'viewer');
  const { manifest, zip } = await readJob(args.file_base64);
  const jobPageIds = new Set(manifest.pages.map(({ pageId }) => pageId.trim()));
  const jobItemIds = new Set((manifest.items ?? []).map((item) => item?.suiteId?.trim?.()).filter(Boolean));
  const { data: rows, error } = await db.from('documents').select('id, name').eq('project_id', args.project_id)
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
    documents.push({ documentId: row.id, name: row.name, markers: matchingMarkers });
    marksByDoc.set(row.id, byPage);
  }
  const pages = jobPagesOf(documents, manifest);
  if (!pages.size && !documents.some(({ markers }) => Object.values(markers).some((marker) => jobItemIds.has(marker?.suiteId)))) {
    throw new WorkspaceToolError('No drawings in this Project match the original job.');
  }
  const markups = [];
  for (const page of pages.values()) {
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
    libraryOf: (marker) => {
      const category = categories.get(marker.categoryId);
      return category ? {
        categoryName: category.name,
        typeName: category.types?.find((type) => type.libraryEntryId && type.libraryEntryId === marker.libraryTypeEntryId)?.name,
      } : null;
    },
  });
  const blob = await writeReturnJob(zip, result);
  if (blob.size > AGENT_FILE_LIMIT) throw new WorkspaceToolError('The return package exceeds 3 MiB. Export the file from Survey.');
  return { filename: returnFileName(manifest), file_base64: encodeAgentFile(new Uint8Array(await blob.arrayBuffer())), counts };
}
