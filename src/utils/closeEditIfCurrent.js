// KAL-954: an open text editor commits when it unmounts (TextEditOverlay's
// "unmount = commit"). When it unmounts because a NEW edit replaced it (a
// double-click on another text box mid-typing), its commit runs from the old
// editor's closure and used to clear editingAnnotation outright, closing the
// editor that had just opened, with whatever was typed into it.
//
// Pass the edit the closing editor belongs to; the returned updater closes the
// edit only if it is still the open one.
export function closeEditIfCurrent(edit) {
  return (current) => (current === edit ? null : current);
}
