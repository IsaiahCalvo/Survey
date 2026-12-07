export async function exportMarkedUpPdf(page) {
  const share = page.getByRole('button', { name: 'Share or export', exact: true });
  if (!(await share.isVisible())) {
    await page.getByRole('button', { name: 'Export annotated PDF', exact: true }).first().click();
    return;
  }
  await share.click();
  const annotated = page.getByRole('menuitem', { name: 'Export annotated PDF', exact: true });
  const options = page.getByRole('menuitem', { name: 'Export PDF…', exact: true });
  await annotated.or(options).waitFor();
  if (await annotated.isVisible()) {
    await annotated.click();
    return;
  }
  await options.click();
  // The dialog starts with annotated marks and all pages selected.
  await page.getByRole('dialog', { name: 'Export PDF' }).getByRole('button', { name: 'Export', exact: true }).click();
}
