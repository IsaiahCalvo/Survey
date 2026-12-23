/* Whether to offer the desktop app (KAL-993): on a Mac or a Windows computer
   in a browser. The desktop app itself never offers it, and an iPad says it is
   a Mac, so touch tells them apart. The same rule is in Walkthru and Plot. */
export function offersDesktopApp(view = globalThis.window) {
  const { navigator } = view || {};
  if (!navigator || view.electronAPI) return false;
  return /Windows NT/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1));
}
