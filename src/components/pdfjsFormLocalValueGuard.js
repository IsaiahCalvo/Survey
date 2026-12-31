export function shouldApplyPersistedFormValue(localDirtyValues, fieldId, persistedValue) {
  if (!(localDirtyValues instanceof Map) || fieldId == null) return true;
  const key = String(fieldId);
  if (!localDirtyValues.has(key)) return true;
  if (!Object.is(localDirtyValues.get(key), persistedValue)) return false;
  localDirtyValues.delete(key);
  return true;
}

/**
 * A local value the parent already saved (`shown`, the saved values before this
 * change) is no longer newer than what arrives now. Without this, Undo changed
 * the saved answer while the field kept showing the undone one.
 */
export function forgetEchoedFormValues(localDirtyValues, shown) {
  for (const [key, value] of shown) {
    if (localDirtyValues.has(key) && Object.is(localDirtyValues.get(key), value)) localDirtyValues.delete(key);
  }
}

/** The value a widget has in the file itself, as its control would hold it. */
export function pdfFormFieldFileValue(widget) {
  if (widget?.checkBox) return widget.fieldValue === widget.exportValue && widget.fieldValue !== 'Off';
  if (widget?.radioButton) return widget.fieldValue != null && widget.fieldValue === widget.buttonValue;
  const value = Array.isArray(widget?.fieldValue) ? joinPickedRows(widget.fieldValue) : widget?.fieldValue;
  return value == null ? '' : String(value);
}

/**
 * The fields whose saved value went away (Undo of the first answer), each with
 * its own value from the file. A radio takes its whole group along: the button
 * the file had picked must be picked again.
 */
export function formValuesBackToFile(shown, saved, fileValues) {
  const back = new Set();
  for (const id of shown.keys()) {
    const own = fileValues.get(id);
    if (saved.has(id) || !own) continue;
    back.add(id);
    if (own.group == null) continue;
    for (const [other, info] of fileValues) if (info.group === own.group && !saved.has(other)) back.add(other);
  }
  return [...back].map((id) => ({ fieldId: id, value: fileValues.get(id).value }));
}

/**
 * A list box that takes more than one row keeps them as one saved answer, a row
 * to a line. Only its first row used to be saved, so the others were gone the
 * next time the document opened and in the exported PDF.
 */
export const joinPickedRows = (rows) => rows.filter((row) => row != null).join('\n');
export const splitPickedRows = (value) => (value == null || value === '' ? [] : String(value).split('\n'));

const takesManyRows = (control) => control?.tagName === 'SELECT' && control.multiple === true;

/** What a text, drop-down or list field holds now, as it is saved. */
export function formControlValue(control) {
  return takesManyRows(control)
    ? joinPickedRows(Array.from(control.selectedOptions, (option) => option.value))
    : control.value;
}

/** Shows a saved answer in a text, drop-down or list field. */
export function showFormControlValue(control, value) {
  const want = value == null ? '' : String(value);
  if (formControlValue(control) === want) return;
  if (!takesManyRows(control)) {
    control.value = want;
    return;
  }
  const rows = new Set(splitPickedRows(want));
  for (const option of control.options) option.selected = rows.has(option.value);
}
