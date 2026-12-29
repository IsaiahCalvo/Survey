// The iOS/Android app's web view ignores <a download> links: Capacitor has no
// download handler, so every export (PDF, Excel, CSV, XFDF, review ZIP) used to
// do nothing in the native app. On native only, catch those clicks, write the
// file to the app's cache folder and open the system share sheet (Save to
// Files, AirDrop, Mail...). The Expo phone app (mobile-expo) does the same
// through its shell (expoShellFiles.js). The web and Electron builds are
// untouched.

import { showToast } from '../utils/toast.js';
import { blobToBase64, expoShellSavesFiles, inExpoShell, shareThroughExpoShell } from './expoShellFiles.js';

export function installNativeDownloadShim(win = typeof window !== 'undefined' ? window : null) {
  const expo = inExpoShell(win);
  if (!expo && !win?.Capacitor?.isNativePlatform?.()) return false;
  const proto = win.HTMLAnchorElement?.prototype;
  if (!proto || proto.__surveyNativeDownload) return false;
  const originalClick = proto.click;
  proto.__surveyNativeDownload = true;
  proto.click = function click() {
    const name = this.getAttribute('download');
    const href = this.href || '';
    if (name === null || !/^(blob|data):/.test(href)) return originalClick.call(this);
    (expo ? shareFromExpo(href, name || 'download', win) : shareDownload(href, name || 'download')).catch((err) => {
      console.warn('[nativeDownload] share failed', err);
      // The export sheet has already closed, so say so instead of nothing.
      showToast(`Couldn't share ${name || 'the file'}. Try again.`, 'error');
    });
  };
  return true;
}

async function shareFromExpo(href, fileName, win) {
  // Read the bytes now: callers revoke the blob URL right after click().
  const blob = await fetch(href).then((r) => r.blob());
  if (expoShellSavesFiles(win)) return shareThroughExpoShell(blob, fileName, win);
  // A phone app from before the shell saved files: the page's own share sheet.
  const files = [new File([blob], fileName, { type: blob.type })];
  if (!win.navigator.canShare?.({ files })) throw new Error('This phone app cannot save files yet.');
  const share = () => win.navigator.share({ files });
  try {
    await share();
  } catch (err) {
    if (err?.name === 'AbortError') return; // closed without picking anything
    if (err?.name !== 'NotAllowedError') throw err;
    // A slow export outlasts the tap that started it, and iOS then wants a new one.
    showToast(`${fileName} is ready.`, 'success', { duration: 0, action: { label: 'Save', onClick: () => { share().catch(() => {}); } } });
  }
}

async function shareDownload(href, fileName) {
  // Read the bytes now: callers revoke the blob URL right after click().
  const blob = await fetch(href).then((r) => r.blob());
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const safeName = fileName.replace(/[\\/:*?"<>|]+/g, '_');
  const { uri } = await Filesystem.writeFile({
    path: safeName,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
  });
  try {
    await Share.share({ title: safeName, files: [uri] });
  } catch (err) {
    // Closing the share sheet without picking anything is not an error.
    if (!/cancel/i.test(String(err?.message || err))) throw err;
  }
}
