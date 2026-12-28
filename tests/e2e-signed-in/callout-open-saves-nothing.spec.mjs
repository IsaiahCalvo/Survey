// KAL-1031: opening a file with a Callout and changing nothing saves nothing.
// The sheet is 11x17: an open used to redraw the Callout as if the page were
// US Letter until the real size was known, and saved it twice.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const PAGE = '.survey-pdfjs-page-div[data-page-number="1"]';
const calloutBox = (page) => page.evaluate(() => {
  const root = '[data-overlay-page="1"] [data-callout-id]';
  const node = document.querySelector(`${root} [data-callout-part="textBox"], ${root}[data-callout-part="textBox"]`);
  const sheet = document.querySelector('.survey-pdfjs-page-div[data-page-number="1"]');
  if (!node || !sheet) return null;
  const a = node.getBoundingClientRect();
  const b = sheet.getBoundingClientRect();
  return { left: (a.left - b.left) / b.width, width: a.width / b.width };
});

test('opening a file with a Callout saves nothing, and the Callout stays where it was', async ({ page }) => {
  test.setTimeout(240_000);
  const sheet = await seedSheet('Callout open', { size: [1224, 792], pages: 3 });
  const admin = adminClient();
  const savedRows = async () => {
    const { data, error } = await admin.from('annotation_updates').select('seq').eq('document_id', sheet.id).order('seq');
    if (error) throw new Error(`[E2E_SIGNED_IN] annotation_updates: ${error.message}`);
    return data.map((row) => row.seq);
  };
  // What an unwanted save holds, readable: the update's own words and keys.
  const savedAfter = async (seqs) => {
    const { data } = await admin.from('annotation_updates').select('seq, data').eq('document_id', sheet.id).gt('seq', seqs.at(-1)).order('seq');
    return (data || []).map((row) => `${row.seq}: ${Buffer.from(String(row.data).replace(/^\\x/, ''), 'hex').toString('latin1').replace(/[^\x20-\x7e]+/g, ' ')}`).join('\n');
  };
  const shown = async () => {
    await expect(page.locator(`${PAGE} canvas`).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => calloutBox(page), { timeout: 30_000 }).not.toBeNull();
  };
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.locator(`${PAGE} canvas`).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1_500);
    const box = await page.locator(PAGE).filter({ visible: true }).first().boundingBox();
    await page.keyboard.press('q');
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.7);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.type('Leak');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await savedRows()).length, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(4_000);
    const drawn = await calloutBox(page);
    expect(drawn?.width).toBeGreaterThan(0);

    const before = await savedRows();
    for (let open = 1; open <= 2; open += 1) {
      await page.reload();
      await shown();
      await page.waitForTimeout(6_000);
      expect(await savedAfter(before), `open ${open} saved something`).toBe('');
      const now = await calloutBox(page);
      expect(Math.abs(now.left - drawn.left), `open ${open}: left ${drawn.left} -> ${now.left}`).toBeLessThan(0.01);
      expect(Math.abs(now.width - drawn.width), `open ${open}: width ${drawn.width} -> ${now.width}`).toBeLessThan(0.01);
    }
  } finally {
    await sheet.remove();
  }
});
