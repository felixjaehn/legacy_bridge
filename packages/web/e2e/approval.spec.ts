import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, seed, signIn } from './helpers.ts';

test.describe('approval screen', () => {
  test('has no axe violations and shows the change summary', async ({ page }) => {
    const id = await seed(page);
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    const table = page.getByRole('table', { name: 'Change to approve' });
    for (const col of ['Position', 'Old / New', 'Deviation', 'Valid from', 'Source', 'Checks', 'Action'])
      await expect(table.getByRole('columnheader', { name: col })).toBeVisible();
    await expect(table.locator('mark').first()).toHaveText('13.10');
    await expectNoAxeViolations(page);
  });

  test('can be operated with the keyboard only, with visible focus', async ({ page }) => {
    const id = await seed(page);
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    const correct = page.getByLabel('Correct new price (optional)');
    await correct.focus();
    await expect(correct).toBeFocused();
    const outline = await correct.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
    // Enter in a field must not approve (nothing preselected).
    await page.keyboard.press('Enter');
    await expect(page.getByText('Approvals: 0 of 1')).toBeVisible();
    await page.keyboard.press('Tab'); // valid from
    await page.keyboard.press('Tab'); // reason
    await expect(page.getByLabel('Reason (required to reject)')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Approve' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Approvals: 1 of 1')).toBeVisible();
  });

  test('reject requires a reason; correction is shown as agent proposed / human set', async ({ page }) => {
    const id = await seed(page);
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    await page.getByLabel('Correct new price (optional)').fill('13.05');
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('agent proposed 13.1, human set 13.05').first()).toBeVisible();

    const other = await seed(page);
    await page.goto(`/approve/${other}`);
    await page.getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByLabel('Reason (required to reject)')).toBeFocused();
    await page.getByLabel('Reason (required to reject)').fill('Not agreed.');
    await page.getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText('Decided: rejected.')).toBeVisible();
  });

  test('above the threshold a second, different approver must confirm', async ({ page }) => {
    const id = await seed(page, { newPrice: '14.5', second: true });
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    await expect(page.getByText('above the 10 % threshold')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('You gave the first approval. A different person must confirm.')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, 'carol');
    await page.goto(`/approve/${id}`);
    await page.getByRole('button', { name: 'Confirm as second approver' }).click();
    await expect(page.getByText('Approvals: 2 of 2')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('sensitive values are masked; Reveal shows one value in place with the keyboard and announces it', async ({
    page,
  }) => {
    const r = await page.request.post('/__e2e/seed-sensitive', { data: {} });
    expect(r.ok()).toBe(true);
    const { id } = (await r.json()) as { id: string };
    await signIn(page, 'bob');
    await page.goto(`/approve/${id}`);
    await expect(page.getByText('DE89 **** **** **** 3000').first()).toBeVisible();
    expect(await page.content()).not.toContain('DE89370400440532013000');
    await expectNoAxeViolations(page);
    const reveal = page.getByRole('button', { name: 'Reveal Iban' });
    await reveal.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('DE89370400440532013000').first()).toBeVisible();
    await expect(page.getByRole('status')).toContainText('recorded in the Book of the Dead');
    await expectNoAxeViolations(page);
  });
});
