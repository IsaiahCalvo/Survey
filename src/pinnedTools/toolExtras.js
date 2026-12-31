// The settings a pin keeps beyond colour, width, fill and line style
// (KAL-1066, owner 2026-12-30: two pens "with different annotation features",
// "I could do this for any annotation"): the pen's type, an arrow's heads, a
// polyline's curve, the eraser's mode, a cloud's bump and a text box's words.
//
// They live in several places in the viewer. PDFViewer's readToolStyle and
// writeToolStyle pass them on as one object, `more`, which pinnedTools.js
// keeps on the pin.
import { getPenType, setPenType, subscribePenType } from '../utils/penTypes.js';
import {
  getLineEndingDefaults, readLastArrowhead, setLineEndingDefault, subscribeLineEndingDefaults, writeLastArrowhead,
} from '../utils/lineEndingDefaults.js';
import { readPolylineCurve, subscribeAnnotationPreferences, writePolylineCurve } from '../utils/annotationPreferences.js';

const CLOUD_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'text', 'callout']);

/** `io`: { eraserMode, cloudIntensity, textStyles } as the viewer holds them. */
export function readToolExtras(tool, io) {
  const more = {};
  if (tool === 'eraser') more.mode = io.eraserMode;
  if (tool === 'pen' || tool === 'highlighter') more.penType = getPenType();
  if (tool === 'line' || tool === 'arrow') {
    const { start, end } = getLineEndingDefaults(tool);
    more.startHead = start;
    more.endHead = end;
  }
  if (tool === 'polyline') more.curved = readPolylineCurve();
  if (tool === 'callout') more.endHead = readLastArrowhead();
  if (CLOUD_TOOLS.has(tool)) more.bump = Number(io.cloudIntensity) || 2;
  if (io.textStyles?.[tool]) more.words = io.textStyles[tool];
  return more;
}

/** `io`: { setEraserMode, setCloudIntensity, setArrowheadStyle, setTextStyle(tool, style) }. */
export function writeToolExtras(tool, more, io) {
  if (!more) return;
  if (tool === 'eraser' && (more.mode === 'entire' || more.mode === 'partial')) io.setEraserMode(more.mode);
  if (tool === 'pen' || tool === 'highlighter') setPenType(more.penType);
  if (tool === 'line' || tool === 'arrow') {
    setLineEndingDefault(tool, 'start', more.startHead);
    setLineEndingDefault(tool, 'end', more.endHead);
  }
  if (tool === 'polyline' && typeof more.curved === 'boolean' && more.curved !== readPolylineCurve()) writePolylineCurve(more.curved);
  if (tool === 'callout' && more.endHead) {
    writeLastArrowhead(more.endHead);
    io.setArrowheadStyle(readLastArrowhead());
  }
  if (CLOUD_TOOLS.has(tool) && more.bump >= 1 && more.bump <= 20) io.setCloudIntensity(more.bump);
  if (more.words) io.setTextStyle(tool, more.words);
}

const savedListeners = new Set();

/**
 * The viewer calls this once a tool's saved settings change. A slide of Width
 * shows its number in the bar first and saves it on release; the number is
 * the same by then, so nothing else tells the pin that it was saved.
 */
export function toolStyleSaved() {
  savedListeners.forEach((listener) => listener());
}

/** The ones the viewer's own state does not hold tell the bar themselves. */
export function subscribeToolExtras(listener) {
  savedListeners.add(listener);
  const stops = [() => savedListeners.delete(listener), subscribePenType(listener), subscribeLineEndingDefaults(listener), subscribeAnnotationPreferences(listener)];
  return () => stops.forEach((stop) => stop());
}
