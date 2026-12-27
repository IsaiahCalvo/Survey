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
  const value = Array.isArray(widget?.fieldValue) ? widget.fieldValue[0] : widget?.fieldValue;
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
