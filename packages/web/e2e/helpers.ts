import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export async function signIn(page: Page, user: string) {
  await page.goto('/login');
  await page.getByLabel('User').selectOption(user);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function seed(page: Page, body: { newPrice?: string; second?: boolean } = {}): Promise<string> {
  const r = await page.request.post('/__e2e/seed', { data: body });
  expect(r.ok()).toBe(true);
  return ((await r.json()) as { id: string }).id;
}

/** Fails on any axe violation with impact critical or serious (WCAG 2.1 A/AA rules). */
export async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}
