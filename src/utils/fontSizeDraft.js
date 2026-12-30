/**
 * The phone "Text size" field's pending draft as the size to save, or null
 * when there is nothing to save (no draft, not a number, or the size it
 * already has). Clamped to the live editor's 6-200 range.
 */
export function resolveFontSizeDraft(pending, value) {
  if (pending === null || pending === undefined) return null;
  const parsed = Number.parseInt(pending, 10);
  if (!Number.isFinite(parsed)) return null;
  const fontSize = Math.max(6, Math.min(200, parsed));
  return fontSize !== Number(value) ? fontSize : null;
}
