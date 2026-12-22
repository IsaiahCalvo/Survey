import { escapeCSVValue } from './csvValue.js';
import { normalizePageRegions } from './annotationVisibilityRules.js';
import { markKindOf, markKindTitle } from './markKind.js';
import { regionContainsPoint } from './regionMath.js';
import { getAnnotationWorldAABB } from './svgBoundingBox.js';

const fixed = (value) => (Number.isFinite(value) ? value.toFixed(2) : '');

export function buildSpaceCSVContent(space, annotationsByPage) {
  const headers = [
    'Space Name', 'Page', 'Mode', 'Region Count', 'Annotation Type', 'Annotation ID',
    'Left', 'Top', 'Width', 'Height', 'Stroke Color', 'Fill Color', 'Stroke Width',
    'Notes', 'Checklist Items', 'Status', 'Attachments',
  ];
  const rows = [headers.map(escapeCSVValue).join(',')];

  (space.assignedPages || []).forEach((page) => {
    const pageNumber = page.pageId;
    if (!pageNumber) return;
    const mode = page.wholePageIncluded === false ? 'region' : 'full';
    const regions = normalizePageRegions(page.regions || []);
    const pageAnnotations = annotationsByPage[pageNumber]?.objects || [];

    pageAnnotations.forEach((object) => {
      if (!object) return;
      const objectSpaceId = object.spaceId || null;
      if (space.id && objectSpaceId && objectSpaceId !== space.id) return;
      // The box Properties shows. Ink keeps left and top 0 and its place in its
      // path, so its own numbers put every stroke in the page's corner: out of
      // every region, and 0.00 in the file.
      const { left, top, width, height } = getAnnotationWorldAABB(object);
      const centerX = left + width / 2;
      const centerY = top + height / 2;
      if (mode === 'region' && regions.length > 0) {
        const inRegion = regions.some((region) => regionContainsPoint(centerX, centerY, region, 1));
        if (!inRegion) return;
      }
      const attachmentCount = Array.isArray(object.attachments) ? object.attachments.length : '';
      rows.push([
        escapeCSVValue(space.name || ''),
        escapeCSVValue(pageNumber),
        escapeCSVValue(mode),
        escapeCSVValue(regions.length),
        escapeCSVValue(markKindTitle(markKindOf(object))),
        escapeCSVValue(object.id || ''),
        escapeCSVValue(fixed(left)),
        escapeCSVValue(fixed(top)),
        escapeCSVValue(width ? fixed(width) : ''),
        escapeCSVValue(height ? fixed(height) : ''),
        escapeCSVValue(object.stroke || ''),
        escapeCSVValue(object.fill || ''),
        escapeCSVValue(object.strokeWidth || ''),
        escapeCSVValue(object.note || ''),
        escapeCSVValue((object.checklistItems || []).join?.('; ') || ''),
        escapeCSVValue(object.status || ''),
        escapeCSVValue(attachmentCount),
      ].join(','));
    });
  });

  if (Array.isArray(space.categories)) {
    space.categories.forEach((category) => {
      rows.push([
        escapeCSVValue(space.name || ''), '', 'category', '', '', '', '', '', '', '', '', '', '',
        escapeCSVValue(category?.name || ''), escapeCSVValue(category?.checklist?.length || 0), '', '',
      ].join(','));
    });
  }

  return rows.join('\n');
}
