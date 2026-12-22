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
    case 'cloud':
      return end && buildBoundaryShapeCommitJSON({
        ...style, tool: mark.shape === 'ellipse' ? 'ellipse' : 'rect',
        start, end: points[2] ?? end,
        strokeWidth: 0, minimumSize: 0, lineBorderStyle: mark.shape === 'cloud' ? 'cloud' : 'solid',
      });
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

export function importJobMarkups({ handle, floor, pageSize, jobId, newId }) {
  const byPage = { ...handle.getByPage() };
  const imported = [...(handle.getMeta(JOB_MARKUPS_META) || [])];
  const seen = new Set(imported.filter((entry) => entry.jobId === jobId).map((entry) => entry.key));
  const target = new Set();
  let renumbered = false;
  for (const { mark, pageNumber } of floor.markups) {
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
    const object = editableMark(mark, page, pageNumber, id);
    if (!object) continue;
    if (['rectangle', 'ellipse', 'cloud'].includes(mark.shape)) object.strokeWidth = 1;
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
