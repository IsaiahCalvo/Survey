// The Share menu's "Print…" in the phone apps (KAL-1018). They have no print
// window: the PDF, with its marks drawn in as Print draws them, goes to the
// phone's share sheet, which has Print in it. Walkthru does the same.
import { failureWords } from './failureWords.js';
import { dismissToast, showToast } from './toast.js';

const PREPARING = 'print-on-phone';
let running = false;

/** `exportPdf` is the open viewer's exportPdfWithOptions. A second press while the file is made does nothing. */
export async function printOnPhone(exportPdf) {
  if (running) return;
  running = true;
  showToast('Preparing to print…', 'info', { id: PREPARING, duration: Infinity });
  try {
    const result = await exportPdf({ mode: 'flattened', deliver: false });
    dismissToast(PREPARING);
    if (!result?.ok) {
      showToast(failureWords('Could not open Print', result?.error), 'error');
      return;
    }
    const { deliverPdf } = await import('./exportPdfBytes.js'); // carries pdf-lib
    await deliverPdf(result.bytes, result.fileName, { title: 'Print' });
  } catch (error) {
    dismissToast(PREPARING);
    showToast(failureWords('Could not open Print', error), 'error');
  } finally {
    running = false;
  }
}
