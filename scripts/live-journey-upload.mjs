import { chooseFileFromHome } from '../tests/e2e-signed-in/homeNewImport.mjs';

export async function uploadJourneyPdf(page, fixture, { timeout = 60_000 } = {}) {
  await chooseFileFromHome(page, fixture, { timeout });
  // Both the review grid and the single-sheet check use this card. Wait for
  // its own Upload button to enable after Survey reads the title block.
  const upload = page.locator('[data-upload-check]').getByRole('button', { name: 'Upload', exact: true });
  await upload.click({ timeout });
}
