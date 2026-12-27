import {
  buildBoundaryShapeCommitJSON,
  buildFreehandCommitJSON,
  buildLineCommitJSON,
  buildPolyShapeCommitJSON,
} from '../utils/annotationCreationCommit.js';
import { buildNewTextCommitJSON } from '../utils/textEditCommit.js';
import { calloutToAnnotationObject } from '../utils/calloutAnnotationBridge.js';
import { pageToPoint } from './walkthruHandoff.js';
import { JOB_MARKUPS_META, jobMarkupKey } from './jobReturn.js';
import { walkMarkToSurvey } from './walkMarkToSurvey.js';

function editableMark(mark, page, pageNumber, id) {
  const points = (Array.isArray(mark.points) ? mark.points : [])
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map((p) => pageToPoint(p.x, p.y, page))
    .filter(Boolean)
    .map(([x, y]) => ({ x, y }));
  if (!points.length) return null;

  const strokeColor = /^#?[0-9a-f]{6}$/i.test(mark.color) ? '#' + mark.color.replace(/^#/, '') : '#ff0000';
  const style = { id, strokeColor, strokeOpacity: 100, strokeWidth: 1, fillColor: 'transparent', fillOpacity: 0 };
  const [start, end] = points;
  const text = mark.text ?? mark.label ?? (mark.shape === 'pin' ? 'Pin' : '');
  switch (mark.shape) {
    case 'line':
    case 'arrow':
      return end && buildLineCommitJSON({ ...style, tool: mark.shape, start, end, minimumLength: 0, arrowheadStyle: 'solidTriangle' });
    case 'polyline':
    case 'polygon':
      return buildPolyShapeCommitJSON({ ...style, tool: mark.shape, points });
    case 'pen':
      return end && buildFreehandCommitJSON({ ...style, tool: 'pen', points });
    case 'rectangle':
    case 'ellipse':
    case 'cloud': {
      if (!end) return null;
      // A drawn round comes as many points on its edge, not as four corners.
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const corners = points.length > 5
        ? { start: { x: Math.min(...xs), y: Math.min(...ys) }, end: { x: Math.max(...xs), y: Math.max(...ys) } }
        : { start, end: points[2] ?? end };
      return buildBoundaryShapeCommitJSON({
        ...style, tool: mark.shape === 'ellipse' ? 'ellipse' : 'rect', ...corners,
        strokeWidth: 0, minimumSize: 0, lineBorderStyle: mark.shape === 'cloud' ? 'cloud' : 'solid',
      });
    }
    case 'text':
    case 'pin':
    case 'note':
      return buildNewTextCommitJSON({
        text, left: start.x, top: start.y, innerWrapWidth: Math.max(48, String(text).length * 9),
        naturalInnerHeight: 20, fill: strokeColor, strokeWidth: 0, autoFit: false,
      });
    case 'callout': {
      if (!end || !text) return null;
      const fraction = ({ x, y }) => ({ x: x / page.width, y: y / page.height });
      return calloutToAnnotationObject({
        id, pageNumber, text, arrowTip: fraction(start), knee: fraction(end),
        textBoxPosition: fraction(points.at(-1)), textBoxWidth: 120 / page.width,
        textBoxHeight: 24 / page.height,
        style: { fontColor: strokeColor, lineColor: strokeColor, borderColor: strokeColor },
      }, page);
    }
    default:
      return null;
  }
}

/**
 * Survey numbers the pins of a series by their order in the file, from the
 * first one's start. A walk that lands as one file a page would then count
 * from the start again on each, so a file that holds only some of a series
 * starts it at the first number it has, and a gap starts a series of its own.
 */
function countersAsNumbered(entries) {
  const series = new Map();
  for (const entry of entries) {
    const counter = entry.mark?.shape === 'counter' ? entry.mark.counter : null;
    if (counter?.seriesId) series.set(counter.seriesId, [...(series.get(counter.seriesId) || []), entry]);
  }
  const changed = new Map();
  for (const [seriesId, pins] of series) {
    let run = null;
    let last = null;
    for (const entry of [...pins].sort((a, b) => a.mark.counter.displayNumber - b.mark.counter.displayNumber)) {
      const { counter } = entry.mark;
      if (last === null || counter.displayNumber !== last + 1) {
        run = { seriesId: last === null ? seriesId : `${seriesId}-${counter.displayNumber}`, seriesStart: counter.displayNumber };
      }
      last = counter.displayNumber;
      changed.set(entry, { ...entry, mark: { ...entry.mark, counter: { ...counter, ...run } } });
    }
  }
  return changed.size ? entries.map((entry) => changed.get(entry) || entry) : entries;
}

export function importJobMarkups({ handle, floor, pageSize, jobId, newId }) {
  const byPage = { ...handle.getByPage() };
  const imported = [...(handle.getMeta(JOB_MARKUPS_META) || [])];
  const seen = new Set(imported.filter((entry) => entry.jobId === jobId).map((entry) => entry.key));
  // A job file made here and opened again: its marks are still on this very file,
  // on a hidden layer too, and a second copy would lie on top of each. One that
  // sits somewhere else in the job still comes in beside it.
  const here = new Map(Object.values(byPage).flatMap((entry) => (entry?.objects || [])
    .flatMap((object) => [object?.data?.id, object?.id, object?.annotationId].filter(Boolean).map((id) => [String(id), object]))));
  const near = (a, b) => !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) < 0.5;
  const isHere = (mark, object) => {
    const id = String(mark.id || '');
    if (/:run:\d+$/.test(id)) return here.has(id.replace(/:run:\d+$/, ''));
    const own = here.get(id);
    return Boolean(own) && near(own.left, object.left) && near(own.top, object.top);
  };
  const target = new Set();
  let renumbered = false;
  for (const { mark, pageNumber, linkPage } of countersAsNumbered(floor.markups)) {
    const key = jobMarkupKey(mark);
    if (seen.has(key)) continue;
    // The same red line on a sheet Plot renumbered: only its page id is new.
    const earlier = mark.id ? imported.findIndex((entry) => entry.jobId === jobId
      && entry.sourceId === mark.id && entry.pageNumber === pageNumber) : -1;
    if (earlier >= 0) {
      imported[earlier] = { ...imported[earlier], key, pageId: mark.pageId };
      seen.add(key);
      renumbered = true;
      continue;
    }
    const page = pageSize(pageNumber);
    if (!page) continue;
    const id = newId();
    // Walkthru says how each mark was painted; Plot's red lines are plain.
    const painted = Boolean(mark.style && typeof mark.style === 'object');
    const object = painted ? walkMarkToSurvey(mark, { page, pageNumber, id, linkPage, pageSize }) : editableMark(mark, page, pageNumber, id);
    if (!object || isHere(mark, object)) continue;
    if (!painted && ['rectangle', 'ellipse', 'cloud'].includes(mark.shape)) object.strokeWidth = 1;
    object.id = id;
    object.data = { ...object.data, id };
    const entry = byPage[pageNumber] || {};
    byPage[pageNumber] = { ...entry, objects: [...(entry.objects || []), object] };
    imported.push({ key, id, jobId, pageNumber, pageId: mark.pageId, page, sourceId: mark.id || id });
    seen.add(key);
    target.add(String(pageNumber));
  }
  if (!target.size && !renumbered) return;
  if (target.size) handle.applyByPage(byPage, { onlyPages: [...target] });
  handle.setMeta(JOB_MARKUPS_META, imported);
}
