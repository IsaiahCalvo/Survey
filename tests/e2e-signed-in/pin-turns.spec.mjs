// KAL-1055: a page pin stays on its spot of the plan when its page is turned,
// for the person who turns it, after Undo and a reload, and in a second window.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

const SIZE = [792, 612];
const PIN = { x: 120, y: 200 };
const TURNED = { x: SIZE[1] - PIN.y, y: PIN.x };

const pageOne = (page) => page.locator('.survey-pdfjs-page-div[data-page-number="1"]').filter({ visible: true }).first();
const pinOn = (page) => pageOne(page).locator('[data-page-pin-id]');

async function open(page, sheet) {
  await page.addInitScript(() => { for (const key of ['comment-pins', 'page-records', 'mark-comments']) localStorage.setItem(`survey.flag.${key}`, '1'); });
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  await expect(pageOne(page).locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await expect(pinOn(page)).toHaveCount(1);
}

/** Where the pin's tip is on its page, in points of the page as shown. */
async function spot(page, width) {
  const box = await pageOne(page).boundingBox();
  const pin = await pinOn(page).boundingBox();
  const scale = width / box.width;
  return { x: Math.round((pin.x - box.x) * scale), y: Math.round((pin.y + pin.height - box.y) * scale) };
}
const near = (want) => (at) => Math.abs(at.x - want.x) <= 3 && Math.abs(at.y - want.y) <= 3;
const standsAt = (page, width, want) => expect.poll(async () => {
  const at = await spot(page, width);
  return near(want)(at) || at;
}, { timeout: 15_000 }).toBe(true);

async function turn(page, way) {
  const box = await pageOne(page).boundingBox();
  await pageOne(page).click({ button: 'right', position: { x: box.width * 0.7, y: box.height * 0.7 } });
  await page.getByRole('menuitem', { name: 'Rotate or mirror page' }).click();
  await page.getByRole('menuitem', { name: way }).click();
}

test('a pin turns with its page', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const sheet = await seedSheet('Pin turns', { size: SIZE });
  const row = async () => (await adminClient().from('mark_comments').select('pin_x, pin_y, pin_turn').eq('document_id', sheet.id).single()).data;
  try {
    const api = await apiClientFor(E2E_ACCOUNTS.owner);
    // As an app without turns puts it.
    const { error } = await api.rpc('add_page_pin', { p_document_id: sheet.id, p_page_number: 1, p_x: PIN.x, p_y: PIN.y, p_kind: 'comment', p_body: 'This door' });
    expect(error).toBeNull();
    await open(page, sheet);
    await standsAt(page, SIZE[0], PIN);
    await page.keyboard.press('v');

    await turn(page, 'Rotate right');
    await standsAt(page, SIZE[1], TURNED);
    await expect.poll(row, { timeout: 10_000 }).toEqual({ pin_x: TURNED.x, pin_y: TURNED.y, pin_turn: 90 });

    await page.keyboard.press('Control+z');
    await standsAt(page, SIZE[0], PIN);
    await page.keyboard.press('Control+Shift+z');
    await standsAt(page, SIZE[1], TURNED);

    // Dragged on the turned page, then turned once more.
    const pin = await pinOn(page).boundingBox();
    const scale = (await pageOne(page).boundingBox()).width / SIZE[1];
    await page.mouse.move(pin.x + 13, pin.y + 13);
    await page.mouse.down();
    await page.mouse.move(pin.x + 13 - 50 * scale, pin.y + 13 + 50 * scale, { steps: 6 });
    await page.mouse.move(pin.x + 13 - 100 * scale, pin.y + 13 + 100 * scale, { steps: 6 });
    await page.mouse.up();
    const moved = { x: TURNED.x - 100, y: TURNED.y + 100 };
    await standsAt(page, SIZE[1], moved);
    await turn(page, 'Rotate right');
    const upsideDown = { x: SIZE[0] - moved.y, y: moved.x };
    await standsAt(page, SIZE[0], upsideDown);
    await expect.poll(async () => (await row()).pin_turn, { timeout: 10_000 }).toBe(180);
    await page.waitForTimeout(2500);

    const other = await (await browser.newContext()).newPage();
    await open(other, sheet);
    await standsAt(other, SIZE[0], upsideDown);
    await other.context().close();
  } finally {
    await sheet.remove();
  }
});
