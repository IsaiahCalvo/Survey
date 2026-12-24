// Open a PDF that needs a password (KAL-1001). The PDF is unlocked in the
// browser with the same engine as the free Unlock PDF tool, and only for as
// long as the tab is open: the stored file keeps its password, so the next
// open asks again. The password itself is never kept or sent.
import { unlockPdf } from '../tools/qpdf.js';

/** The same PDF, unlocked. Throws an error whose message can be shown. */
export async function unlockPdfFile(source, bytes, password, run) {
  // The same bytes every time, so page changes still match the file.
  const out = await unlockPdf((data, args) => run(data, ['--deterministic-id', ...args]), new Uint8Array(bytes), { password });
  return Object.assign(new File([out], source?.name || 'document.pdf', { type: 'application/pdf' }), {
    projectId: source?.projectId,
    filePath: source?.filePath,
    supabaseFilePath: source?.supabaseFilePath,
    user_id: source?.user_id || null,
    id: source?.id,
    contentSha256: source?.contentSha256,
    unlockedForThisTab: true,
  });
}
