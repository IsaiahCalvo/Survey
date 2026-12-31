/**
 * KAL-441 — write the values a user typed into a PDF's own form fields back
 * into the exported/printed document's AcroForm.
 *
 * Filling ships already: `PdfjsFormLayer` renders the document's Widget
 * annotations as live inputs and `usePdfjsFormFieldPersistence` stores every
 * edit as a `form-field` object inside `annotationsByPage`. Until this module
 * existed, nothing carried those values into the bytes we hand back, so an
 * exported PDF opened with its form fields blank — silent data loss on a paid
 * feature.
 *
 * UX DECISION (KAL-441, 2026-08-19): exported fields stay EDITABLE, with the
 * typed value baked into each field's appearance stream so Acrobat, macOS
 * Preview, Chrome and the app itself all show it.
 *   - Why not flatten: the whole export path is "keep it a real PDF" — app
 *     annotations are written as genuine PDF annotation objects, not painted
 *     into the page. Flattening form fields would be the one destructive step
 *     in an otherwise lossless export: the recipient could not correct a typo,
 *     re-opening the exported file in Survey would no longer show live fields,
 *     and the value could never be read back out of the form. Engineering firms
 *     pass these documents on to be checked and completed, so a live field that
 *     already reads correctly everywhere is strictly the more useful artefact.
 *   - A baked-flat output is still available: Print with markup renders the
 *     page (appearance streams included), which is the "send this as a record"
 *     route.
 *
 * Field identity: `PdfjsFormLayer` keys each value by the pdf.js annotation id,
 * which is the widget's PDF object reference rendered as `"<num>R"` /
 * `"<num>R<gen>"`. Resolving that ref straight back to the widget dictionary is
 * exact — it survives duplicate field names, and it is the only way to know
 * WHICH radio button in a group the user ticked (the app persists a plain
 * true/false per widget, so the chosen option lives in the widget's own
 * on-state, not in the stored value).
 */
import {
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFTextField,
  PDFBool,
  PDFString,
  defaultDropdownAppearanceProvider,
  defaultOptionListAppearanceProvider,
  defaultTextFieldAppearanceProvider,
  layoutMultilineText,
  setFontAndSize,
  showText,
} from 'pdf-lib';
import { splitPickedRows } from '../components/pdfjsFormLocalValueGuard.js';
import { autoMultilineFontSize } from '../components/pdfjsFormTextSizing.js';
import { keepTagInSight } from './pdfPagePresentation.js';
import {
  buildTextFontRuns, embedUnicodeFallbackFonts, encodeTextRun, fontCoversCodePoint, segmentGraphemes, widthOfTextRunsAtSize,
} from './pdfUnicodeText.js';

export const FORM_FIELD_OBJECT_TYPE = 'form-field';

/** True for the carrier object `usePdfjsFormFieldPersistence` stores per field. */
export const isFormFieldObject = (obj) => (
  obj?.data?.type === FORM_FIELD_OBJECT_TYPE || obj?.type === FORM_FIELD_OBJECT_TYPE
);

/**
 * Pull every persisted form value out of `annotationsByPage`, newest wins when
 * the same field somehow appears twice on a page.
 */
export const collectFormFieldValues = (annotationsByPage = {}) => {
  const byKey = new Map();
  Object.entries(annotationsByPage || {}).forEach(([pageKey, pageData]) => {
    const pageNumber = Number.parseInt(pageKey, 10);
    const objects = Array.isArray(pageData?.objects) ? pageData.objects : [];
    objects.forEach((obj) => {
      if (!isFormFieldObject(obj)) return;
      const data = obj.data || {};
      const fieldId = data.fieldId;
      if (fieldId == null) return;
      byKey.set(`${pageNumber}:${fieldId}`, {
        pageNumber,
        fieldId: String(fieldId),
        fieldName: data.fieldName ?? null,
        fieldType: data.fieldType ?? null,
        rect: Array.isArray(data.rect) ? data.rect : null,
        value: data.value,
      });
    });
  });
  return [...byKey.values()];
};

const emptyFormDiagnostics = () => ({
  formFieldValuesConsidered: 0,
  formFieldValuesWritten: 0,
  formFieldValuesSkipped: 0,
  formFieldSkipReasons: {},
  formFieldAppearancesUpdated: false,
  formFieldAppearanceError: null,
});

const recordFormSkip = (diagnostics, reason) => {
  diagnostics.formFieldValuesSkipped += 1;
  diagnostics.formFieldSkipReasons[reason] = (diagnostics.formFieldSkipReasons[reason] || 0) + 1;
};

/** `"12R"` / `"12R3"` (a pdf.js widget id) → the matching pdf-lib object ref. */
const parseWidgetRef = (fieldId) => {
  const match = /^(\d+)R(\d*)$/.exec(String(fieldId || ''));
  if (!match) return null;
  return PDFRef.of(Number.parseInt(match[1], 10), match[2] ? Number.parseInt(match[2], 10) : 0);
};

const decodeTextValue = (value) => {
  if (!value) return null;
  if (typeof value.decodeText === 'function') return value.decodeText();
  return null;
};

/** Fully-qualified field name: every /T from the field root down to this node. */
const fullyQualifiedFieldName = (context, widgetDict) => {
  const parts = [];
  let node = widgetDict;
  let guard = 0;
  while (node instanceof PDFDict && guard < 32) {
    guard += 1;
    const title = decodeTextValue(context.lookup(node.get(PDFName.of('T'))));
    if (title) parts.unshift(title);
    const parent = node.get(PDFName.of('Parent'));
    node = parent ? context.lookupMaybe(parent, PDFDict) : null;
  }
  return parts.length ? parts.join('.') : null;
};

const sameRect = (context, widgetDict, rect) => {
  const own = context.lookup(widgetDict.get(PDFName.of('Rect')));
  const numbers = own?.asArray?.().map((value) => context.lookup(value)?.asNumber?.());
  const edges = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  return numbers?.length === 4 && edges(numbers).every((value, i) => Math.abs(value - edges(rect)[i]) < 0.5);
};

/**
 * The box an answer belongs to. Its number finds it, but a PDF its maker locked
 * gets new numbers when the lock comes off: the old one then names no box, or
 * another thing altogether. So the box must have the answer's name (and place,
 * when known), else it is looked for by those (KAL-1055).
 */
const findWidget = (pdfDoc, entry) => {
  const { context } = pdfDoc;
  const fits = (dict) => dict instanceof PDFDict
    && (!entry.fieldName || fullyQualifiedFieldName(context, dict) === entry.fieldName);
  const ref = parseWidgetRef(entry.fieldId);
  const own = ref ? context.lookup(ref) : null;
  if (fits(own) && own.has(PDFName.of('Rect')) && (!entry.rect || sameRect(context, own, entry.rect))) return own;
  const last = own instanceof PDFDict ? own : null;
  if (!entry.fieldName) return last;
  const onPage = (page) => (page.node.Annots()?.asArray() || []).map((annot) => context.lookup(annot)).filter(fits);
  const pages = pdfDoc.getPages();
  const page = pages[entry.pageNumber - 1];
  const named = page ? onPage(page) : [];
  const boxes = named.length ? named : pages.flatMap(onPage);
  const placed = entry.rect ? boxes.find((box) => sameRect(context, box, entry.rect)) : null;
  if (placed || boxes.length < 2) return placed || boxes[0] || last;
  if (fits(own)) return own;
  // Boxes of one name that each stand for another answer can't be told apart by it.
  return new Set(boxes.map((box) => widgetOnStateName(context, box))).size > 1 ? null : boxes[0];
};

/** The nearest dictionary carrying /FT — the terminal field for this widget. */
const terminalFieldDict = (context, widgetDict) => {
  let node = widgetDict;
  let guard = 0;
  while (node instanceof PDFDict && guard < 32) {
    guard += 1;
    if (node.get(PDFName.of('FT'))) return node;
    const parent = node.get(PDFName.of('Parent'));
    node = parent ? context.lookupMaybe(parent, PDFDict) : null;
  }
  return null;
};

/**
 * The widget's "on" state name (e.g. `Good`, `Yes`) read from its normal
 * appearance dictionary. This is what identifies one radio option or the ticked
 * state of a checkbox.
 */
const widgetOnStateName = (context, widgetDict) => {
  const ap = context.lookupMaybe(widgetDict?.get(PDFName.of('AP')), PDFDict);
  const normal = ap ? context.lookupMaybe(ap.get(PDFName.of('N')), PDFDict) : null;
  if (!normal) return null;
  const names = normal.keys()
    .map((key) => (typeof key?.decodeText === 'function' ? key.decodeText() : null))
    .filter((name) => name && name !== 'Off');
  return names[0] || null;
};

const isTruthyCheckValue = (value) => (
  value === true
  || value === 'true'
  || value === 'on'
  || value === 'Yes'
  || (typeof value === 'string' && value !== '' && value !== 'Off' && value !== 'false')
);

/**
 * Last-resort writer for a field pdf-lib will not hand us as a typed object
 * (unusual /FT, a field the form index does not expose). Writes /V straight
 * onto the field dictionary and asks viewers to build the appearance.
 */
const writeRawFieldValue = (pdfDoc, widgetDict, entry) => {
  const context = pdfDoc.context;
  const fieldDict = terminalFieldDict(context, widgetDict);
  if (!fieldDict) return false;
  const fieldType = decodeTextValue(context.lookup(fieldDict.get(PDFName.of('FT'))))
    || (context.lookup(fieldDict.get(PDFName.of('FT')))?.asString?.() || '').replace('/', '');
  if (fieldType === 'Btn') {
    const onState = widgetOnStateName(context, widgetDict) || 'Yes';
    const state = isTruthyCheckValue(entry.value) ? onState : 'Off';
    fieldDict.set(PDFName.of('V'), PDFName.of(state));
    widgetDict.set(PDFName.of('AS'), PDFName.of(state));
    return true; // a tick is one of the looks the box already carries
  }
  fieldDict.set(PDFName.of('V'), PDFHexString.fromText(entry.value == null ? '' : String(entry.value)));
  try {
    pdfDoc.catalog.getOrCreateAcroForm().dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
  } catch { /* a viewer-side regeneration hint only — never fail the export for it */ }
  return true;
};

/** A word wider than its box goes on to the next line, as it does on screen. pdf-lib let it run out of the box. */
const breakWideWords = (text, fits) => text.replace(/\S+/g, (word) => {
  if (fits(word)) return word;
  const parts = [''];
  for (const letter of segmentGraphemes(word)) {
    if (parts.at(-1) && !fits(parts.at(-1) + letter)) parts.push('');
    parts[parts.length - 1] += letter;
  }
  return parts.join('\n');
});

const brokenForBox = (text, font, size, width) => breakWideWords(text, (word) => {
  try { return font.widthOfTextAtSize(word, size) < width; } catch { return true; }
});

/** Whether notes need more lines than their box holds. The tails of the last line (g, y) hang under the lines counted here. */
const runsOverBox = (text, font, fontSize, bounds) => {
  const layout = layoutMultilineText(brokenForBox(text, font, fontSize, bounds.width), { alignment: 0, fontSize, font, bounds });
  return layout.lines.length * layout.lineHeight + fontSize * 0.25 > bounds.height;
};

/**
 * A notes field with a set text size draws only the lines that fit its box: the
 * rest of what was typed was missing from the exported page, on paper and in
 * every viewer that shows the drawn field. When the text runs over, draw it
 * smaller, as the field does on screen.
 *
 * @returns a function that gives the field its own size back, for whoever
 *   fills it in next
 */
const fitMultilineText = (field, font) => {
  let restore = () => {};
  try {
    if (!(field instanceof PDFTextField) || !field.isMultiline()) return restore;
    const text = field.getText() || '';
    let fits = Infinity;
    let set = 0;
    field.acroField.getWidgets().forEach((widget) => {
      let size = Number(widgetFontSize(widget) ?? widgetFontSize(field.acroField));
      if (!(size > 0)) return;
      set = Math.max(set, size);
      const { width, height } = widget.getRectangle();
      const turned = (widget.getAppearanceCharacteristics()?.getRotation() || 0) % 180 !== 0;
      const inset = ((widget.getBorderStyle()?.getWidth() ?? 0) + 1) * 2;
      const bounds = { x: 0, y: 0, width: (turned ? height : width) - inset, height: (turned ? width : height) - inset };
      while (size > 4 && runsOverBox(text, font, size, bounds)) size = Math.max(4, size - 0.5);
      fits = Math.min(fits, size);
    });
    if (fits < set) {
      const DA = PDFName.of('DA');
      const kept = [field.acroField.dict, ...field.acroField.getWidgets().map((widget) => widget.dict)]
        .map((dict) => [dict, dict.get(DA)]).filter(([, look]) => look);
      restore = () => kept.forEach(([dict, look]) => dict.set(DA, look));
      kept.forEach(([dict, look]) => dict.set(DA, PDFString.of(
        decodeTextValue(look).replace(/(\/\S+\s+)-?[\d.]+(\s+Tf)/, `$1${fits}$2`),
      )));
    }
  } catch { /* a letter the font lacks: the flattened copy draws that field itself */ }
  return restore;
};

/** The size in a widget's or field's /DA ("/Helv 12 Tf"), if it has one. */
const widgetFontSize = (node) => {
  const match = /\/\S+\s+(-?[\d.]+)\s+Tf/.exec(node.getDefaultAppearance?.() || '');
  return match ? match[1] : undefined;
};

// pdf.js draws one line with automatic text size at 9 points, or smaller in a
// low box (_setTextStyle); pdf-lib fills the box, so the same answer printed
// up to three times larger than it showed on screen.
const SHOWN_AUTO_SIZE = 9;
const LINE_FACTOR = 1.35;

/** The words a text box, drop-down or list shows. */
const wordsIn = (field) => {
  try {
    if (field instanceof PDFTextField) return field.getText() || '';
    if (field instanceof PDFDropdown) return field.getSelected().join(', ');
    if (field instanceof PDFOptionList) return field.getOptions().join('\n');
  } catch { /* an odd field: it shows nothing we can draw */ }
  return '';
};

/**
 * The fonts for what `entries` say and a PDF's own font can't draw (Chinese,
 * Arabic, a tick, 1/2 marks). Give them to applyFormFieldValuesToPdfDoc: it is
 * not async, and loading a font is.
 */
export const fontsForAnswers = async (pdfDoc, entries = []) => {
  if (!entries.length) return [];
  const texts = entries.map((entry) => (typeof entry?.value === 'string' ? entry.value : ''));
  try {
    const form = pdfDoc.getForm();
    texts.push(...form.getFields().filter((field) => field.needsAppearancesUpdate()).map(wordsIn));
    if (!texts.some((text) => /[^\x00-\x7f]/.test(text))) return [];
    return await embedUnicodeFallbackFonts(pdfDoc, { texts, probeFont: form.getDefaultFont() });
  } catch { return []; }
};

/**
 * `font` with `fallbacks` behind it, for pdf-lib's own layout of a field. A
 * line it can't write in one font is held as its runs; `inItsFonts` then
 * writes each run in its own font.
 */
const withFallbacks = (font, fallbacks) => {
  const runsOf = (text) => buildTextFontRuns(text, font, fallbacks).runs;
  return Object.create(font, {
    encodeText: { value: (text) => Object.assign(PDFHexString.of(''), { runs: runsOf(text) }) },
    widthOfTextAtSize: { value: (text, size) => widthOfTextRunsAtSize(runsOf(text), size) },
  });
};

const inItsFonts = (operators, font, used) => {
  let size = 0;
  return operators.flatMap((operator) => {
    const [first, second] = operator.args || [];
    if (operator.name === 'Tf') size = Number(second?.asNumber?.() ?? second);
    if (operator.name !== 'Tj' || !first?.runs) return [operator];
    return [
      ...first.runs.flatMap((run) => {
        used.add(run.font);
        return [setFontAndSize(run.font.name, size), showText(encodeTextRun(run, size))];
      }),
      setFontAndSize(font.name, size),
    ];
  });
};

const PROVIDERS = [
  [PDFTextField, defaultTextFieldAppearanceProvider],
  [PDFDropdown, defaultDropdownAppearanceProvider],
  [PDFOptionList, defaultOptionListAppearanceProvider],
];

/** pdf-lib's own drawing of a field, in as many fonts as its words need. */
const drawField = (field, font) => {
  const provider = PROVIDERS.find(([kind]) => field instanceof kind)?.[1];
  if (!provider) { field.defaultUpdateAppearances(font); return; }
  const used = new Map();
  field.updateAppearances(font, (_field, widget) => {
    const fonts = new Set();
    used.set(widget.dict, fonts);
    const size = Number(widgetFontSize(widget) ?? widgetFontSize(field.acroField));
    if (!(size > 0) || !(field instanceof PDFTextField) || !field.isMultiline()) return inItsFonts(provider(field, widget, font), font, fonts);
    const { width, height } = widget.getRectangle();
    const turned = (widget.getAppearanceCharacteristics()?.getRotation() || 0) % 180 !== 0;
    const inside = (turned ? height : width) - ((widget.getBorderStyle()?.getWidth() ?? 0) + 1) * 2;
    const lines = brokenForBox(field.getText() || '', font, size, inside);
    field.getText = () => lines;
    try { return inItsFonts(provider(field, widget, font), font, fonts); } finally { delete field.getText; }
  });
  field.acroField.getWidgets().forEach((widget) => {
    const look = widget.getAppearances()?.normal;
    const inLook = look?.dict?.lookup(PDFName.of('Resources'))?.lookup(PDFName.of('Font'));
    used.get(widget.dict)?.forEach((other) => inLook?.set(PDFName.of(other.name), other.ref));
  });
};

/** Draws the field's answer, at the size it shows on screen when that is automatic. */
export const drawAsShown = (form, field, ownFont, fallbacks = []) => {
  const inOneFont = [...wordsIn(field)].every((letter) => /\s/.test(letter) || fontCoversCodePoint(ownFont, letter.codePointAt(0)));
  const font = inOneFont || !fallbacks.length ? ownFont : withFallbacks(ownFont, fallbacks);
  const textual = field instanceof PDFTextField || field instanceof PDFDropdown;
  const fieldLook = field.acroField.getDefaultAppearance();
  const formLook = decodeTextValue(form.acroForm.dict.lookup(PDFName.of('DA')));
  const autos = !textual ? [] : field.acroField.getWidgets().filter((widget) => (
    !(Number(widgetFontSize(widget) ?? widgetFontSize(field.acroField) ?? /\/\S+\s+(-?[\d.]+)\s+Tf/.exec(formLook || '')?.[1] ?? 0) > 0)
  ));
  if (!autos.length) {
    const restore = fitMultilineText(field, font);
    try { drawField(field, font); } finally { restore(); }
    return;
  }
  const text = field instanceof PDFTextField ? field.getText() || '' : field.getSelected().join(', ');
  const multiline = field instanceof PDFTextField && field.isMultiline();
  const before = autos.map((widget) => {
    const own = widget.getDefaultAppearance();
    const { width, height } = widget.getRectangle();
    const turned = (widget.getAppearanceCharacteristics()?.getRotation() || 0) % 180 !== 0;
    const [w, h] = turned ? [height, width] : [width, height];
    // Notes fill their box from the lines they hold (PdfjsFormLayer), one line stays small.
    let size = multiline ? autoMultilineFontSize(h, text.replace(/\r\n?/g, '\n')) : Math.min(SHOWN_AUTO_SIZE, Math.round(((h - 2) / LINE_FACTOR) * 10) / 10);
    const bounds = { x: 0, y: 0, width: w - 4, height: h - 4 };
    const runsOver = () => (multiline ? runsOverBox(text, font, size, bounds) : font.widthOfTextAtSize(text, size) > bounds.width);
    while (size > 4 && runsOver()) size -= 0.5;
    const look = own || fieldLook || formLook || '/Helv 0 Tf 0 g';
    const sized = /Tf/.test(look) ? look.replace(/(\/\S+\s+)-?[\d.]+(\s+Tf)/, `$1${size}$2`) : `/Helv ${size} Tf ${look}`;
    widget.setDefaultAppearance(sized);
    return { widget, own };
  });
  try {
    drawField(field, font);
  } finally {
    // The field itself stays automatic for whoever fills it in next.
    before.forEach(({ widget, own }) => {
      if (own) widget.setDefaultAppearance(own);
      else widget.dict.delete(PDFName.of('DA'));
    });
    if (fieldLook) field.acroField.setDefaultAppearance(fieldLook);
  }
};

/**
 * Apply persisted form values to an already-loaded pdf-lib document.
 *
 * Callers must save with `updateFieldAppearances: false` — this function has
 * already regenerated the appearances (inside its own try/catch) so a single
 * awkward field can never take the whole export down with it.
 *
 * `fallbacks` (fontsForAnswers) draw the letters the document's own font lacks.
 *
 * @returns diagnostics describing what was written and what was skipped.
 */
export const applyFormFieldValuesToPdfDoc = (pdfDoc, entries = [], { fallbacks = [] } = {}) => {
  const diagnostics = emptyFormDiagnostics();
  const values = Array.isArray(entries) ? entries : [];
  if (!pdfDoc || values.length === 0) return diagnostics;

  let form = null;
  try {
    form = pdfDoc.getForm();
  } catch {
    form = null;
  }

  const context = pdfDoc.context;
  values.forEach((entry) => {
    diagnostics.formFieldValuesConsidered += 1;
    const widgetDict = findWidget(pdfDoc, entry);
    if (!widgetDict) {
      recordFormSkip(diagnostics, 'widget-not-found-in-pdf');
      return;
    }
    const fieldName = fullyQualifiedFieldName(context, widgetDict) || entry.fieldName;
    let field = null;
    if (form && fieldName) {
      try { field = form.getFieldMaybe(fieldName) || null; } catch { field = null; }
    }

    try {
      if (field instanceof PDFTextField) {
        field.setText(entry.value == null ? '' : String(entry.value));
      } else if (field instanceof PDFCheckBox) {
        if (isTruthyCheckValue(entry.value)) field.check();
        else field.uncheck();
      } else if (field instanceof PDFRadioGroup) {
        const onState = widgetOnStateName(context, widgetDict);
        if (isTruthyCheckValue(entry.value)) {
          if (!onState) {
            recordFormSkip(diagnostics, 'radio-option-unresolved');
            return;
          }
          // Not select(): it wants the option's label (/Opt), and the box only
          // knows its state, so a labelled group took the last-resort path.
          field.acroField.setValue(PDFName.of(onState));
        } else if (onState && field.acroField.getValue() === PDFName.of(onState)) {
          field.clear();
        }
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        const text = entry.value == null ? '' : String(entry.value);
        if (text === '') field.clear();
        else field.select(field instanceof PDFOptionList ? splitPickedRows(text) : text);
      } else if (!writeRawFieldValue(pdfDoc, widgetDict, entry)) {
        recordFormSkip(diagnostics, 'unsupported-field-type');
        return;
      }
      diagnostics.formFieldValuesWritten += 1;
    } catch (error) {
      // A single stubborn field (an option the document does not declare, an
      // exotic encoding) must never sink the export — fall back to the raw
      // write, and only then give up on that one field.
      if (writeRawFieldValue(pdfDoc, widgetDict, entry)) {
        diagnostics.formFieldValuesWritten += 1;
      } else {
        recordFormSkip(diagnostics, `write-failed:${error?.message || 'unknown'}`);
      }
    }
  });

  if (form && diagnostics.formFieldValuesWritten > 0) {
    // One field at a time: a letter the font lacks (Chinese in a Helvetica
    // box) must not leave the answers after it blank.
    let font = null;
    form.getFields().forEach((field) => {
      try {
        if (!field.needsAppearancesUpdate()) return;
        font ??= form.getDefaultFont();
        drawAsShown(form, field, font, fallbacks);
      } catch (error) {
        diagnostics.formFieldAppearanceError ??= error?.message || 'unknown';
      }
    });
    diagnostics.formFieldAppearancesUpdated = !diagnostics.formFieldAppearanceError;
    if (diagnostics.formFieldAppearanceError) {
      // The value is already in /V; without a generated appearance a viewer that
      // honours NeedAppearances still shows it, so keep the export alive.
      try {
        pdfDoc.catalog.getOrCreateAcroForm().dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
      } catch { /* noop */ }
    }
  }

  return diagnostics;
};

/**
 * The PDF with what people typed into its form fields. The job file sends this,
 * so a hand-off to Plot or Walkthru carries the answers (KAL-1025). The bytes
 * come back untouched when nobody typed anything.
 */
export async function withFormAnswers(bytes, annotationsByPage) {
  return fillFormFields(bytes, collectFormFieldValues(annotationsByPage));
}

// plainPdfBytes gives a locked PDF's boxes new numbers; this keeps the ones the answers name.
async function unlockedAsNumbered(bytes) {
  const { looksEncrypted } = await import('../tools/qpdf.js');
  if (!looksEncrypted(bytes)) return bytes;
  try {
    const locked = await import('@cantoo/pdf-lib');
    const doc = await locked.PDFDocument.load(bytes, { password: '', updateMetadata: false });
    return await doc.save({ updateFieldAppearances: false, addDefaultPage: false });
  } catch {
    return (await import('./plainPdf.js')).plainPdfBytes(bytes);
  }
}

/** The PDF with these answers in its form boxes, or the bytes untouched when none fits. */
export async function fillFormFields(bytes, answers) {
  if (!answers.length) return bytes;
  const pdfDoc = await PDFDocument.load(await unlockedAsNumbered(new Uint8Array(bytes)), { updateMetadata: false });
  const { formFieldValuesWritten } = applyFormFieldValuesToPdfDoc(pdfDoc, answers, { fallbacks: await fontsForAnswers(pdfDoc, answers) });
  return formFieldValuesWritten ? pdfDoc.save({ addDefaultPage: false, updateFieldAppearances: false, ...keepTagInSight(pdfDoc) }) : bytes;
}
