import { all, checkHtml, parseHtml, textContent, type HtmlNode } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { APP_CSS } from '../src/server/assets.ts';
import { SEED_USERS } from '../src/server/users.ts';
import { BASE, setup } from './helpers.ts';

const signInPage = async (o: Parameters<typeof setup>[0] = {}, path = '/login?next=%2Fapprovals') => {
  const res = await setup(o).app.request(`${BASE}${path}`);
  return { status: res.status, html: await res.text() };
};

const byClass = (root: HtmlNode, cls: string) => all(root, (e) => (e.attrs.class ?? '').split(/\s+/).includes(cls));

const CSS = APP_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
/** Joined bodies of every rule whose selector list contains exactly `sel` (also inside media queries). */
const rule = (sel: string) =>
  [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.split(',').some((s) => s.trim() === sel))
    .map((m) => m[2]!)
    .join(';');
/** Every rule whose selector mentions a sign-in class. */
const signInRules = () =>
  [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.auth|main\.auth/.test(m[1]!)).map((m) => m[2]!);

describe('sign-in screen markup', () => {
  it('keeps the form contract: one radio per demo user, password, hidden next, one submit button', async () => {
    const { status, html } = await signInPage();
    expect(status).toBe(200);
    const root = parseHtml(html);
    const form = all(root, (e) => e.tag === 'form' && e.attrs.action === '/login')[0]!;
    expect(form.attrs.method).toBe('post');
    const radios = all(form, (e) => e.tag === 'input' && e.attrs.type === 'radio');
    expect(radios.map((r) => r.attrs.name)).toEqual(SEED_USERS.map(() => 'user'));
    expect(radios.map((r) => r.attrs.value)).toEqual(SEED_USERS.map((u) => u.id));
    expect(
      all(form, (e) => e.tag === 'input' && e.attrs.type === 'password' && e.attrs.name === 'password'),
    ).toHaveLength(1);
    const next = all(form, (e) => e.tag === 'input' && e.attrs.type === 'hidden' && e.attrs.name === 'next');
    expect(next.map((n) => n.attrs.value)).toEqual(['/approvals']);
    expect(all(form, (e) => e.tag === 'button')).toHaveLength(1);
    expect(html).toContain('Review changes, run endpoints or audit what happened.');
  });

  it('says "Sign in" only on the heading and the button', async () => {
    const { html } = await signInPage();
    const main = all(parseHtml(html), (e) => e.tag === 'main')[0]!;
    expect(textContent(main).match(/sign in/gi) ?? []).toHaveLength(2);
  });

  it('puts the form first, the product promise in a side panel, and no card around the form', async () => {
    const { html } = await signInPage();
    const root = parseHtml(html);
    const grid = byClass(root, 'auth-grid')[0]!;
    const columns = grid.children.filter((c): c is HtmlNode => typeof c !== 'string');
    expect(columns.map((c) => c.attrs.class)).toEqual(['auth-form', 'auth-side']);
    expect(textContent(all(columns[0]!, (e) => e.tag === 'h1')[0]!)).toBe('Sign in');
    expect(textContent(byClass(columns[1]!, 'auth-promise')[0]!)).toBe(
      'Any legacy interface. One command. Every call on the record.',
    );
    expect(byClass(root, 'ui-card')).toEqual([]);
    expect(byClass(root, 'auth-card')).toEqual([]);
  });

  it('shows the demo people as one list: radio, name, role and user id; no avatar, badge or long role text', async () => {
    const { html } = await signInPage();
    const root = parseHtml(html);
    expect(byClass(root, 'auth-people-list')).toHaveLength(1);
    const rows = byClass(root, 'auth-person');
    expect(rows).toHaveLength(SEED_USERS.length);
    for (const [i, row] of rows.entries()) {
      const u = SEED_USERS[i]!;
      expect(byClass(row, 'ui-badge')).toEqual([]);
      expect(byClass(row, 'ui-avatar')).toEqual([]);
      expect(textContent(byClass(row, 'auth-person-id')[0]!)).toBe(u.id);
      expect(textContent(row)).not.toMatch(/Cannot approve own requests|Read-only\./);
    }
    expect(textContent(byClass(rows[0]!, 'auth-person-name')[0]!)).toMatch(/^Alice · Requester$/);
  });

  it('keeps the side panel short: promise, one lead line and the roles; no point list, no icons', async () => {
    const { html } = await signInPage();
    const side = byClass(parseHtml(html), 'auth-side')[0]!;
    const roles = byClass(side, 'auth-roles')[0]!;
    expect(all(roles, (e) => e.tag === 'dt').map(textContent)).toEqual(['Requester', 'Approver', 'Auditor']);
    expect(byClass(side, 'auth-points')).toEqual([]);
    expect(all(side, (e) => e.tag === 'svg' || e.tag === 'ul')).toEqual([]);
  });

  it('is dark like the landing page: a decorative same-origin photo under the scrim beside the form', async () => {
    const { html } = await signInPage();
    const side = byClass(parseHtml(html), 'auth-side')[0]!;
    const photo = byClass(side, 'public-photo')[0]!;
    const imgs = all(photo, (e) => e.tag === 'img');
    expect(imgs).toHaveLength(1);
    const img = imgs[0]!;
    expect(img.attrs.alt).toBe('');
    expect(img.attrs.src).toMatch(/^\/assets\/images\/review-1200\.jpg\?v=[0-9a-f]{10}$/);
    expect([img.attrs.width, img.attrs.height]).toEqual(['1200', '900']);
    expect(img.attrs.loading).toBeUndefined();
    // The brand row links home instead of repeating an icon.
    expect(all(byClass(parseHtml(html), 'auth-brand')[0]!, (e) => e.tag === 'a')[0]!.attrs.href).toBe('/');
  });

  it('has no accessibility findings with dev login, without it and with an error, in audit and dark mode', async () => {
    const pages = [
      (await signInPage()).html,
      (await signInPage({ devLogin: false })).html,
      await (
        await setup().app.request(`${BASE}/login`, {
          method: 'POST',
          headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ user: 'nobody', next: '/approvals' }),
        })
      ).text(),
    ];
    expect(pages[2]).toContain('Sign-in failed');
    for (const html of pages) {
      expect(checkHtml(html)).toEqual([]);
      expect(html).toMatch(/<html lang="en" data-mode="dark">/);
      expect(checkHtml(html.replace('data-mode="dark"', 'data-mode="audit"'))).toEqual([]);
      expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/i);
    }
  });
});

describe('sign-in screen CSS', () => {
  it('draws one bordered list; rows only have a hairline between them', () => {
    expect(rule('.auth-people-list')).toMatch(/border:1px solid var\(--color-line\)/);
    expect(rule('.auth-people-list')).toMatch(/border-radius:var\(--radius/);
    const row = rule('.auth-person');
    expect(row).not.toMatch(/border(-radius)?\s*:/);
    expect(row).not.toMatch(/background\s*:/);
    expect(rule('.auth-person + .auth-person')).toMatch(/border-top:1px solid var\(--color-line\)/);
  });

  it('keeps "Sign in" the largest text: the side-panel promise is smaller than the h1 at every width', () => {
    const size = (sel: string) => [...rule(sel).matchAll(/font-size:([^;]+)/g)].map((m) => m[1]!.trim());
    expect(size('.auth-title')).toEqual(['var(--font-size-2xl)']);
    expect(size('.auth-promise')).toEqual(['var(--font-size-xl)']);
    expect(CSS).not.toMatch(/\.auth-point/);
    expect(CSS).not.toMatch(/\.auth-person \.ui-avatar/);
  });

  it('marks the chosen person with an ink edge and a neutral background, never with a shadow', () => {
    expect(rule('.auth-person:has(input:checked)')).toMatch(/background:var\(--color-neutral-bg\)/);
    expect(rule('.auth-person:has(input:checked)::before')).toMatch(/background:var\(--color-ink\)/);
    for (const body of signInRules()) expect(body).not.toMatch(/box-shadow/);
  });

  it('uses no tinted surface and no card frame on the sign-in screen', () => {
    for (const body of signInRules()) {
      expect(body).not.toMatch(/color-mix|--color-(ok|warn|bad|info|accent)-bg|--color-accent\b/);
      expect(body).not.toMatch(/gradient\(/);
    }
    expect(rule('.auth-side')).toMatch(/background:var\(--color-canvas\)/);
    expect(CSS).not.toMatch(/\.auth-card|\.auth-person-can/);
  });
});
