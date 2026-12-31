// The Insert and Measure tools, and Redact area, for "Pin a tool" (KAL-1064).
// They keep no line or fill of their own, so a pin only picks the tool up
// (`plain`) or does what its button does (`action`). `flag` is the feature the
// tool belongs to: with it off, the tool is not offered and its pins don't show.
//
// A measure tool rides on Line, Polyline or Polygon; its kind says which
// (utils/measure/measureScale.js).
import { measureBaseTool } from '../utils/measure/measureScale.js';

// The Note pin arms Page comment wherever the document takes one (the dock's
// runPinAction), so there it wears that tool's name and icon, as the Insert row.
let pageComments = false;
export function setPinPageComments(on) { pageComments = Boolean(on); }

const measure = (key, label, iconName, words, flag = null) => ({
  id: `measure-${key}`,
  tool: measureBaseTool(key),
  label,
  iconName,
  group: 'Measure',
  words: `measure dimension ${words}`,
  plain: true,
  measure: key,
  flag,
  onArm: (_pin, api) => api.setMeasureMode?.(key),
  isArmed: (_pin, api) => api.measureMode === key,
});

export const MORE_PIN_KINDS = Object.freeze([
  { id: 'area-redact', tool: 'area-redact', label: 'Redact area', iconName: 'areaRedactTool', group: 'Text', words: 'black out hide cover', plain: true, flag: 'area-redact' },
  {
    id: 'note', tool: 'sticky-note', group: 'Insert', words: 'note comment sticky page', action: 'note', flag: 'note-tool',
    get label() { return pageComments ? 'Page comment' : 'Note'; },
    get iconName() { return pageComments ? 'pagePin' : 'stickyNote'; },
  },
  { id: 'hyperlink', tool: 'hyperlink', label: 'Hyperlink', iconName: 'hyperlink', group: 'Insert', words: 'link web address url', plain: true, flag: 'link-tool' },
  { id: 'audio-note', tool: 'audio-note', label: 'Audio note', iconName: 'audioNote', group: 'Insert', words: 'voice sound record', action: 'audio-note', flag: 'audio-note' },
  { id: 'snapshot', tool: 'snapshot', label: 'Copy area', iconName: 'snapshot', group: 'Insert', words: 'image picture snapshot screenshot', plain: true, flag: 'snapshot-tool' },
  { id: 'signature', tool: 'signature', label: 'Signature', iconName: 'signature', group: 'Insert', words: 'sign initials', action: 'signature', flag: 'signature-tool' },
  { id: 'stamp', tool: 'stamp', label: 'Stamp', iconName: 'stamp', group: 'Insert', words: 'approved symbol', action: 'stamp', flag: 'stamp-tool' },
  measure('length', 'Length', 'measureLength', 'distance ruler'),
  measure('polylength', 'Polylength', 'measurePolylength', 'distance run path', 'measure-depth'),
  measure('area', 'Area', 'measureArea', 'square feet size'),
  measure('perimeter', 'Perimeter', 'measurePerimeter', 'around edge'),
  measure('angle', 'Angle', 'measureAngle', 'degrees protractor', 'measure-angle'),
  measure('wallArea', 'Wall area', 'measureWallArea', 'height square feet', 'measure-depth'),
  measure('volume', 'Volume', 'measureVolume', 'depth cubic', 'measure-depth'),
  { id: 'ruler', tool: 'ruler', label: 'Ruler', iconName: 'ruler', group: 'Measure', words: 'straight edge', action: 'ruler', flag: 'ruler-tool' },
].map((entry) => Object.freeze(entry)));
