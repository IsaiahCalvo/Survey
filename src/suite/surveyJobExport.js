import { readAhead } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import JSZip from 'jszip';
import { JOB_FORMAT, JOB_VERSION } from './jobPackage.js';
import { MEDIA_ROOM, markerMedia, packMedia } from './jobMedia.js';
import { checklistWords, fieldEvidence, PLOT_MARK_PIECE, pointToPage } from './jobReturn.js';
import { changedParts, markPrint, surveyMarkups } from './surveyMarkup.js';
import { factsToTell } from './markFacts.js';
import { takeRedactions } from './walkMarkup.js';
import { MEASURE_UNITS, metaScaleForPage, normalizeMeasureScaleMeta, pageScaleFromObjects } from '../utils/measure/measureScale.js';
import { DEFAULT_LAYER_ID, normalizeLayerState } from '../utils/layers.js';
import { waitingTypeOf } from './templateRule.js';
import { isWaitingMarker } from './waitingDevices.js';
import { pageNameOf } from './sourcePages.js';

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

// A device that waits for a Category goes back under the name it came with.
const incomingName = (marker) => (isWaitingMarker(marker) ? waitingTypeOf(marker).name : '');

// readMedia(ref) gives a photo's Blob; onMediaLeftOut(sentence) says what stayed out; onPacked({ manifest, markers, objects, sentPages }) says what is in it: the markers, marks and page lists by id, as they were when it was made.
export async function exportSurveyJob({ project, documents, readDocument, pageSizes, categoryOf, checklistLabelOf, readMedia = async () => null, onMediaLeftOut = () => {}, onPacked = () => {}, cut = null }) {
  const zip = new JSZip();
  const source = (nativeId) => ({ app: 'survey', nativeId, version: 1 });
  const pages = [];
  const items = [];
  const annotations = [];
  const media = new Map();
  const went = { markers: new Map(), objects: new Map(), sentPages: new Map() };
  let bytes = 0;

  // Page 2 before page 10, whatever order the list came in.
  const inOrder = [...documents].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true }));
  for await (const [doc, read] of readAhead(inOrder, readDocument)) {
    const { pdf, markers, annotationsByPage, pageLocations, measureScales, layers, native, versions, sentPages, inWalk, earlierIds } = read;
    went.sentPages.set(doc.id, sentPages);
    const wordsOf = checklistWords(checklistLabelOf, versions);
    bytes += pdf.size;
    if (bytes > limit) throw new Error('The project PDFs exceed the 150 MB transfer limit.');
    const sizes = await pageSizes(pdf);
    const file = `pages/${doc.id}.pdf`;
    const scales = normalizeMeasureScaleMeta(measureScales);
    // A mark on the layer every document starts with needs no name for it.
    const layerNames = new Map(normalizeLayerState(layers).layers.filter(({ id }) => id !== DEFAULT_LAYER_ID).map(({ id, name }) => [id, name]));
    const marks = [];
    const entries = Object.entries(markers || {});
    const pageIdOf = (n) => `${doc.id}:${pageNameOf(sentPages, n)}`;
    const cameFrom = (nativeId) => (nativeId ? { cameFrom: { app: 'walkthru', jobId: inWalk.jobId, nativeId } } : {});
    // Which of the walk's marks it is, and what the crew changed of it: the rest Plot has already.
    const ofTheWalk = ({ id }, objects, page) => {
      const whole = String(id || '').replace(PLOT_MARK_PIECE, '');
      const entry = inWalk?.marks.get(whole);
      const object = entry && objects?.find((one) => String(one?.data?.id || one?.id || '') === whole);
      if (!object) return {};
      const size = entry.page || page;
      const { changedFacts } = factsToTell(object, entry);
      const parts = entry.print && markPrint(object, size) === entry.print ? [] : changedParts(object, entry, size);
      return {
        ...cameFrom(entry.sourceId + id.slice(whole.length)),
        ...(parts && !parts.length && changedFacts && !changedFacts.length ? { untouched: true } : { changedParts: parts, changedFacts }),
      };
    };
    // A device the walk gave no Tag goes by its Category here. That name is not news to Plot, which gave it one of its own.
    const walkTag = (marker, suiteId) => {
      const tag = inWalk?.tags.get(suiteId);
      return tag !== undefined && tag !== (marker.name || '') && marker.suiteWalkBaseline?.name === marker.name ? { walkTag: tag } : {};
    };
    const pageNumbers = new Map();
    for (let index = 1; sizes(index); index += 1) {
      const page = sizes(index);
      const pageId = pageIdOf(index);
      pageNumbers.set(pageId, index);
      const objects = annotationsByPage?.[index]?.objects;
      for (const object of objects || []) went.objects.set(String(object?.data?.id || object?.id || ''), object);
      const scale = metaScaleForPage(scales, index) || pageScaleFromObjects(objects);
      pages.push({
        pageId, pageIndex: index - 1, file, title: doc.name,
        widthPt: page.width, heightPt: page.height, rotation: page.rotation || 0,
        ...placeOfPage(pageLocations, entries, index),
        ...(scale ? { scale, inPerRealIn: scale.ptPerUnit / 72 / MEASURE_UNITS[scale.unit].inches } : {}),
        source: source(pageId), ...(earlierIds?.length ? { earlier: earlierIds.map((id) => id + pageId.slice(doc.id.length)) } : {}), ...cameFrom(inWalk?.pages.get(index)),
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
        const own = markerMedia(marker, { suiteId, markerId: marker.id || key, stepOf: wordsOf.step });
        for (const record of own) if (!media.has(record.mediaId)) media.set(record.mediaId, record);
        went.markers.set(marker.id || key, marker);
        items.push({
          suiteId, tag: marker.name || '', pageId, ...walkTag(marker, suiteId),
          position: { x: clamp(position.x), y: clamp(position.y) },
          library: {
            categoryName: incomingName(marker) || 'Survey marker', ...categoryOf(marker),
            ...(marker.libraryEntryId ? { categoryEntryId: marker.libraryEntryId } : {}),
            ...(marker.libraryTypeEntryId ? { typeEntryId: marker.libraryTypeEntryId } : {}),
          },
          ...fieldEvidence(marker, wordsOf),
          building: marker.building, wing: marker.wing, floor: marker.floor, location: marker.location,
          mediaIds: own.map((record) => record.mediaId), source: source(marker.id || key),
        });
      }
      marks.push(...surveyMarkups(annotationsByPage?.[index], {
        pageId, page, scale, pageAt: sizes, pageIdOf: (n) => (sizes(n) ? pageIdOf(n) : undefined), layerName: (id) => layerNames.get(id),
      }).map((mark) => ({ ...mark, ...ofTheWalk(mark, objects, page) })));
    }
    // What a redaction hides leaves neither in the page nor as a mark over it.
    const { kept, boxes } = takeRedactions(marks);
    annotations.push(...kept);
    let sent = await pdf.arrayBuffer();
    // Answers typed into the PDF's own form boxes go out in those boxes.
    if (Object.values(annotationsByPage || {}).some((entry) => entry?.objects?.some((mark) => mark?.data?.type === 'form-field'))) {
      sent = await (await import('../utils/pdfFormFieldExport.js')).withFormAnswers(sent, annotationsByPage);
    }
    // A mark that came inside the PDF goes out as a mark: once, and not at all when it was deleted.
    if (native) sent = await (await import('../utils/pdfAnnotationsPdfLib.js')).withoutNativeCopies(sent, native);
    if (boxes.size) {
      const cutRedactions = cut || (await import('../utils/cutRedactions.js')).cutRedactions;
      sent = await cutRedactions(new Uint8Array(sent), [...boxes].map(([pageId, list]) => ({ pageNumber: pageNumbers.get(pageId), boxes: list })));
    }
    zip.file(file, sent);
  }
  if (!pages.length) throw new Error('Add a PDF to the project before sending it.');
  const { packed, left } = await packMedia({ zip, media: [...media.values()], read: readMedia, room: Math.max(0, MEDIA_ROOM - bytes) });
  const inFile = new Set(packed.map((record) => record.mediaId));
  for (const item of items) item.mediaIds = item.mediaIds.filter((id) => inFile.has(id));
  if (left) onMediaLeftOut(left);
  const manifest = {
    format: JOB_FORMAT, version: JOB_VERSION, sourceApp: 'survey', exportedAt: new Date().toISOString(),
    job: { suiteJobId: project.id, name: project.name || 'Survey project', source: source(project.id) },
    pages, items, annotations, media: packed,
    // Plot takes a photo off a device once it is gone here, never one that only didn't fit.
    mediaLeftOut: [...media.values()].map((record) => record.mediaId).filter((id) => !inFile.has(id)),
  };
  zip.file('package.json', JSON.stringify(manifest));
  onPacked({ manifest, ...went });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
