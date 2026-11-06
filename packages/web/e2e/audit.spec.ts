import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, seed, signIn } from './helpers.ts';

test.describe('auditor view', () => {
  test('reverse search by document number opens the case; no axe violations', async ({ page }) => {
    const id = await seed(page);
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    await page.getByRole('button', { name: 'Approve' }).click();
    const applied = await page.request.post(`/__e2e/apply/${id}`);
    const { documentNumber } = (await applied.json()) as { documentNumber: string };
    await page.getByRole('button', { name: 'Sign out' }).click();

    await signIn(page, 'erin');
    await page.goto('/audit');
    await expect(page.locator('[data-chain-light="green"]')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByLabel('Document number from the target system').fill(documentNumber);
    await page.getByRole('button', { name: 'Find case' }).click();
    await expect(page).toHaveURL(/\/audit\/case\/.+#source$/);
    await expect(page.getByRole('table', { name: 'Timeline (oldest first)' })).toBeVisible();
    await expect(page.getByText(`document ${documentNumber}`)).toBeVisible();
    await expect(page.getByText('Source mail mail-00000000000000e2')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('tampering a line in the book file turns the light red and links to the broken entry', async ({ page }) => {
    await seed(page);
    await signIn(page, 'erin');
    const t = await page.request.post('/__e2e/tamper');
    const { tamperedLine } = (await t.json()) as { tamperedLine: number };
    await page.goto('/audit');
    await expect(page.locator('[data-chain-light="red"]')).toBeVisible();
    await page.getByRole('link', { name: `Jump to the first broken entry (line ${tamperedLine})` }).click();
    await expect(page).toHaveURL(new RegExp(`/audit/line/${tamperedLine}$`));
    await expect(page.getByText('This is the first broken entry')).toBeVisible();
    await expect(page.getByText('mallory')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('CSV and PDF exports download', async ({ page }) => {
    await seed(page);
    await signIn(page, 'erin');
    await page.goto('/audit');
    const csv = await page.request.get('/audit/export.csv');
    expect(csv.headers()['content-type']).toContain('text/csv');
    const pdf = await page.request.get('/audit/export.pdf');
    expect((await pdf.body()).subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
  });
});
