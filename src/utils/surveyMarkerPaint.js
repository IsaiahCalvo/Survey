/**
 * Survey Markers as the marks painter draws them. The overlay and "Copy area
 * as image" both take them from here, so a copied picture shows the markers
 * that are on screen (KAL-1044: it left them out).
 */
import { getMarkerShape, projectMarkerShape } from '../survey/markerShapes.js';
import { isAnnotationVisibleInContext } from './annotationVisibilityRules.js';

export function surveyMarkerPaintObjects(surveyMarkers, context) {
  const { pageNumber } = context;
  return (surveyMarkers || [])
    .filter((marker) => marker && isAnnotationVisibleInContext({ annotation: marker, ...context }))
    .map((marker, index) => ({
      type: 'rect',
      annotationId: marker.annotationId || `survey-marker-${pageNumber}-${index}`,
      moduleId: marker.moduleId ?? null,
      regionId: marker.regionId ?? null,
      layer: marker.layer || null,
      left: Number(marker.x) || 0,
      top: Number(marker.y) || 0,
      width: Number(marker.width) || 0,
      height: Number(marker.height) || 0,
      fill: marker.needsEntity ? 'transparent' : (marker.color || 'rgba(255,235,59,0.25)'),
      stroke: marker.needsEntity ? '#4A90E2' : 'transparent',
      strokeWidth: marker.needsEntity ? 2 : 0,
      strokeDashArray: marker.needsEntity ? [5, 5] : null,
      // UX 2026-07-14 (zoom-scaling unification): the SVG marker border is a
      // page-unit stroke now (no vector-effect pin), so the painter must NOT
      // divide by displayScale either — flag dropped on both surfaces so the
      // border scales with zoom like rect/ellipse strokes.
      globalCompositeOperation: 'multiply',
      opacity: 1,
      scaleX: 1,
      scaleY: 1,
      angle: Number(marker.angle) || 0,
      // Owner 2026-10-13: a freehand / smart-fill marker paints its outline
      // (annotationCanvasPainter drawSurveyMarkerShape), not its box.
      ...(() => {
        const shape = getMarkerShape(marker);
        const surveyMarkerShape = shape ? projectMarkerShape(shape, marker) : null;
        return surveyMarkerShape ? { surveyMarkerShape, needsEntity: Boolean(marker.needsEntity) } : {};
      })(),
    }));
}
