import JSZip from 'jszip';
import { JOB_FORMAT, JOB_VERSION } from './jobPackage.js';
import { markerMedia, packMedia } from './jobMedia.js';
import { fieldEvidence, markupsFromPage, pointToPage } from './jobReturn.js';

const limit = 150 * 1024 * 1024;
const clamp = (value) => Math.min(1, Math.max(0, value));
const words = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

// Plot keeps Building and Floor on the page, not the device, so a page says where it
// is: what the walk said, else what its first placed marker says (as the viewer does).
function placeOfPage(saved, entries, index) {
  const parts = (from) => Object.fromEntries(['building', 'wing', 'floor'].flatMap((key) => (words(from?.[key]) ? [[key, words(from[key])]] : [])));
  const own = parts(saved?.[index]);
  if (Object.keys(own).length) return own;
  return entries.filter(([, marker]) => marker?.pageNumber === index && !marker.deleted && !marker.deletedAt)
    .map(([, marker]) => parts(marker)).find((place) => Object.keys(place).length) || {};
}

// A Category that came with a job and is in no template here still has its name in the
// id incomingJobCategories gave it.
const incomingName = (categoryId) => /^suite:name:(.+)$/s.exec(String(categoryId ?? ''))?.[1];

// readMedia(ref) gives a photo's Blob; onMediaLeftOut(sentence) says what stayed out.
export async function exportSurveyJob({ project, documents, readDocument, pageSizes, categoryOf, checklistLabelOf, readMedia = async () => null, onMediaLeftOut = () => {} }) {
  const zip = new JSZip();
  const source = (nativeId) => ({ app: 'survey', nativeId, version: 1 });
  const pages = [];
  const items = [];
  const annotations = [];
  const media = new Map();
  let bytes = 0;

  for (const doc of documents) {
    const { pdf, markers, annotationsByPage, pageLocations } = await readDocument(doc);
    bytes += pdf.size;
    if (bytes > limit) throw new Error('The project PDFs exceed the 150 MB transfer limit.');
    const sizes = await pageSizes(pdf);
    const file = `pages/${doc.id}.pdf`;
    zip.file(file, await pdf.arrayBuffer());
    const entries = Object.entries(markers || {});
    for (let index = 1; sizes(index); index += 1) {
      const page = sizes(index);
      const pageId = `${doc.id}:${index}`;
      pages.push({
        pageId, pageIndex: index - 1, file, title: doc.name,
        widthPt: page.width, heightPt: page.height, rotation: page.rotation || 0,
        ...placeOfPage(pageLocations, entries, index),
        source: source(pageId),
      });
      for (const [key, marker] of entries) {
        const bounds = marker?.bounds;
        if (!bounds || marker.deleted || marker.deletedAt || marker.pageNumber !== index) continue;
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const position = pointToPage(x, y, page);
        if (!position) continue;
        const suiteId = marker.suiteId || marker.id || key;
        const own = markerMedia(marker, { suiteId, markerId: marker.id || key });
        for (const record of own) if (!media.has(record.mediaId)) media.set(record.mediaId, record);
        items.push({
          suiteId, tag: marker.name || '', pageId,
          position: { x: clamp(position.x), y: clamp(position.y) },
          library: {
            categoryName: incomingName(marker.categoryId) || 'Survey marker', ...categoryOf(marker),
            ...(marker.libraryEntryId ? { categoryEntryId: marker.libraryEntryId } : {}),
            ...(marker.libraryTypeEntryId ? { typeEntryId: marker.libraryTypeEntryId } : {}),
          },
          ...fieldEvidence(marker, checklistLabelOf),
          building: marker.building, wing: marker.wing, floor: marker.floor, location: marker.location,
          mediaIds: own.map((record) => record.mediaId), source: source(marker.id || key),
        });
      }
      annotations.push(...markupsFromPage(annotationsByPage?.[index], { pageId, page }));
    }
  }
  if (!pages.length) throw new Error('Add a PDF to the project before sending it.');
  const { packed, left } = await packMedia({ zip, media: [...media.values()], read: readMedia, room: limit - bytes });
  const inFile = new Set(packed.map((record) => record.mediaId));
  for (const item of items) item.mediaIds = item.mediaIds.filter((id) => inFile.has(id));
  if (left) onMediaLeftOut(left);
  zip.file('package.json', JSON.stringify({
    format: JOB_FORMAT, version: JOB_VERSION, sourceApp: 'survey', exportedAt: new Date().toISOString(),
    job: { suiteJobId: project.id, name: project.name || 'Survey project', source: source(project.id) },
    pages, items, annotations, media: packed,
  }));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}

// Keep all incoming device categories available to the existing importer, even
// when there is no template with matching categories on this account.
export function incomingJobCategories(walk, templates) {
  const candidates = (templates || []).flatMap((template) =>
    (template.modules || template.spaces || template.config?.modules || [])
      .map((module) => ({ template, module })));
  const types = walk.nodeTypes;
  const match = (category, type) => (type.library_entry_id && category.libraryEntryId === type.library_entry_id)
    || (type.name && category.name?.trim().toLowerCase() === type.name.trim().toLowerCase());

  const best = candidates.reduce((result, candidate) => {
    const categories = candidate.module.categories || candidate.module.cats || [];
    const score = types.filter((type) => categories.some((category) => match(category, type))).length;
    return score > (result?.score || 0) ? { ...candidate, categories, score } : result;
  }, null);
  const moduleId = best?.module.id || 'suite-transfer';
  const categories = [...(best?.categories || [])];
  const categoryFor = Object.create(null);
  for (const type of types) {
    const category = categories.find((entry) => match(entry, type)) || {
      id: `suite:${type.id}`, name: type.name || 'Imported marker', libraryEntryId: type.library_entry_id,
    };
    if (!categories.includes(category)) categories.push(category);
    categoryFor[type.id] = category.id;
  }
  return { template: { ...best?.template, modules: [{ ...best?.module, id: moduleId, categories }] }, moduleId, categoryFor };
}
