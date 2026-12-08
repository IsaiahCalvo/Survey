export function shouldWarnBeforeUnloadForTab(tab) {
  if (!tab || tab.isHome || !tab.file) return false;
  // #2351: a document with an id keeps its marks in Survey (the cloud, or this
  // device's own copy for a Ctrl+O file). It only has something unwritten
  // while it is linked to its PDF on this computer and that file is behind.
  if (tab.file.id) return tab.localFileBehind === true;
  return tab.hasUnsavedAnnotations === true;
}
