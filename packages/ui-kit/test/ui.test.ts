import { raw } from 'hono/html';
import { describe, expect, it } from 'vitest';
import {
  AppShell,
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  CheckboxGroup,
  CodeBlock,
  DataTable,
  DownloadLink,
  EmptyState,
  FeatureGrid,
  Hero,
  ICON_NAMES,
  Icon,
  KeyValue,
  PageHeader,
  SearchField,
  SiteNav,
  StatCard,
  StatGrid,
  StatusBadge,
  Steps,
  TabNav,
  Table,
  UI_CSS,
  all,
  checkHtml,
  focusOrder,
  parseHtml,
  statusTone,
  textContent,
} from '../src/index.ts';
import { dashboardPage, landingPage } from './fixtures/page.tsx';

const render = (el: unknown) => String(el);
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body><main>${body}</main></body></html>`;

/** The CSP forbids inline styles and inline scripts, so no component may emit them. */
function expectCspSafe(html: string) {
  expect(html).not.toMatch(/\sstyle\s*=/i);
  expect(html).not.toMatch(/<style[\s>]/i);
  expect(html).not.toMatch(/<script[\s>]/i);
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
}

describe('Icon', () => {
  it('renders an inline, decorative SVG with currentColor strokes', () => {
    const html = render(Icon({ name: 'shield-check' }));
    expect(html).toMatch(/^<svg /);
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('fill="none"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('focusable="false"');
    expect(html).toContain('class="ui-icon"');
    expect(html).toContain('width="16" height="16"');
    expectCspSafe(html);
  });

  it('takes a size and an extra class', () => {
    const html = render(Icon({ name: 'x', size: 20, class: 'menu-close' }));
    expect(html).toContain('width="20" height="20"');
    expect(html).toContain('class="ui-icon menu-close"');
  });

  it.each(ICON_NAMES.map((n) => [n]))('%s has at least one shape', (name) => {
    const html = render(Icon({ name }));
    expect(html).toMatch(/<(path|circle|rect|ellipse) /);
    expect(html).toContain(`data-icon="${name}"`);
  });

  it('covers the icons the console needs', () => {
    for (const n of ['scroll-text', 'ban', 'eye-off', 'layout-dashboard', 'sparkles', 'download'] as const)
      expect(ICON_NAMES).toContain(n);
  });
});

describe('Button and ButtonLink', () => {
  it('keeps the old markup for the old props', () => {
    expect(render(Button({ variant: 'approve', name: 'verdict', value: 'approve', children: 'Approve' }))).toBe(
      '<button class="ui-button ui-button-approve" type="submit" name="verdict" value="approve">Approve</button>',
    );
    expect(render(Button({ children: 'Save' }))).toBe(
      '<button class="ui-button ui-button-default" type="submit">Save</button>',
    );
  });

  it.each(['default', 'primary', 'secondary', 'outline', 'ghost', 'approve', 'reject', 'link'] as const)(
    'variant %s sets its class',
    (variant) => {
      expect(render(Button({ variant, children: 'Go' }))).toContain(`class="ui-button ui-button-${variant}"`);
    },
  );

  it('adds size classes, icons, disabled and data attributes', () => {
    const html = render(
      Button({
        variant: 'primary',
        size: 'lg',
        icon: 'play',
        disabled: true,
        type: 'button',
        data: { reveal: 'r1' },
        children: 'Start',
      }),
    );
    expect(html).toContain('class="ui-button ui-button-primary ui-button-lg"');
    expect(html).toContain('type="button"');
    expect(html).toContain('disabled');
    expect(html).toContain('data-reveal="r1"');
    expect(html).toMatch(/<svg [^>]*data-icon="play"/);
    expectCspSafe(html);
  });

  it('an icon-only button needs a label and gets it as its accessible name', () => {
    const html = page(render(Button({ size: 'icon', icon: 'copy', label: 'Copy URL', variant: 'ghost' })));
    expect(html).toContain('aria-label="Copy URL"');
    expect(html).toContain('ui-button-icon');
    expect(checkHtml(html)).toEqual([]);
  });

  it('ButtonLink renders an <a> with the same classes', () => {
    const html = render(
      ButtonLink({ href: '/projects', variant: 'primary', size: 'lg', iconRight: 'arrow-right', children: 'Open' }),
    );
    expect(html).toMatch(/^<a class="ui-button ui-button-primary ui-button-lg" href="\/projects">/);
    expect(html).toMatch(/Open<svg [^>]*data-icon="arrow-right"/);
    expect(render(ButtonLink({ href: '/a', current: true, children: 'A' }))).toContain('aria-current="page"');
    expectCspSafe(html);
  });

  it('DownloadLink names what it downloads', () => {
    const html = page(render(DownloadLink({ href: '/x.json', label: 'case 7' })));
    const a = all(parseHtml(html), (n) => n.tag === 'a')[0]!;
    expect(a.attrs['aria-label']).toBe('Download case 7');
    expect(a.attrs.download).toBe('');
    expect(checkHtml(html)).toEqual([]);
  });
});

describe('Badge and StatusBadge', () => {
  it('keeps the old Badge markup and adds new tones and an icon', () => {
    expect(render(Badge({ tone: 'warn', children: 'pending' }))).toBe(
      '<span class="ui-badge ui-badge-warn">pending</span>',
    );
    const html = render(Badge({ tone: 'accent', icon: 'sparkles', children: 'New' }));
    expect(html).toContain('class="ui-badge ui-badge-accent"');
    expect(html).toContain('data-icon="sparkles"');
    expect(render(Badge({ tone: 'info', children: 'i' }))).toContain('ui-badge-info');
  });

  it.each([
    ['paid', 'ok'],
    ['approved', 'ok'],
    ['pending', 'warn'],
    ['waiting', 'warn'],
    ['failed', 'bad'],
    ['rejected', 'bad'],
  ] as const)('%s maps to %s, shows a decorative dot and prints the word', (status, tone) => {
    const html = render(StatusBadge({ status }));
    expect(html).toContain(`ui-badge-${tone}`);
    expect(html).toContain('<span class="ui-badge-dot" aria-hidden="true"></span>');
    expect(html).not.toContain('data-icon=');
    expect(html).toContain(`data-status="${status}"`);
    expect(textContent(parseHtml(html))).toBe(status);
    expect(checkHtml(page(html))).toEqual([]);
  });

  it('unknown words stay neutral, are still printed and a label can override the word', () => {
    expect(statusTone('Something else')).toBe('neutral');
    expect(statusTone('NEEDS-HUMAN')).toBe('warn');
    expect(textContent(parseHtml(render(StatusBadge({ status: 'archived' }))))).toBe('archived');
    const html = render(StatusBadge({ status: 'done', label: 'Done' }));
    expect(textContent(parseHtml(html))).toBe('Done');
    expect(html).toContain('ui-badge-ok');
    expect(render(StatusBadge({ status: 'x', tone: 'bad' }))).toContain('ui-badge-bad');
  });
});

describe('Table and DataTable', () => {
  it('keeps the old Table markup', () => {
    expect(render(Table({ caption: 'Rows', columns: ['A'], children: raw('<tr><td>1</td></tr>') }))).toBe(
      '<table class="ui-table"><caption>Rows</caption><thead><tr><th scope="col">A</th></tr></thead>' +
        '<tbody><tr><td>1</td></tr></tbody></table>',
    );
  });

  it('DataTable wraps the table in a card with a header, an overflow wrapper and a footer', () => {
    const html = page(
      render(
        DataTable({
          title: 'Billing history',
          description: 'Invented test data',
          badge: Badge({ tone: 'accent', children: 'Live' }),
          actions: ButtonLink({ href: '/all', variant: 'outline', children: 'Export' }),
          caption: 'Invoices',
          id: 'inv',
          columns: ['Invoice', { label: 'Amount', align: 'end' }, { label: 'Actions', hidden: true }],
          footer: ButtonLink({ href: '/all', variant: 'link', children: 'View all' }),
          children: raw('<tr><td>INV-1</td><td class="ui-align-end">10.00</td><td>-</td></tr>'),
        }),
      ),
    );
    const root = parseHtml(html);
    const card = all(root, (n) => n.attrs.class?.split(' ').includes('ui-table-card') ?? false)[0]!;
    expect(card.tag).toBe('section');
    expect(all(card, (n) => n.tag === 'h2').map(textContent)).toEqual(['Billing history']);
    expect(all(card, (n) => n.attrs.class === 'ui-table-scroll')).toHaveLength(1);
    const table = all(card, (n) => n.tag === 'table')[0]!;
    expect(table.attrs.id).toBe('inv');
    expect(all(table, (n) => n.tag === 'caption').map(textContent)).toEqual(['Invoices']);
    const ths = all(table, (n) => n.tag === 'th');
    expect(ths.map((t) => t.attrs.scope)).toEqual(['col', 'col', 'col']);
    expect(ths[1]!.attrs.class).toBe('ui-align-end');
    expect(all(ths[2]!, (n) => n.attrs.class === 'visually-hidden').map(textContent)).toEqual(['Actions']);
    expect(textContent(card)).toContain('View all');
    expect(checkHtml(html)).toEqual([]);
    expectCspSafe(html);
  });

  it('DataTable shows the empty state instead of an empty table', () => {
    const html = render(
      DataTable({
        title: 'Invoices',
        caption: 'Invoices',
        columns: ['A'],
        empty: EmptyState({ title: 'No invoices', text: 'Nothing billed yet.', icon: 'file-text' }),
      }),
    );
    expect(html).not.toContain('<table');
    expect(html).toContain('No invoices');
  });
});

describe('Card, StatCard and PageHeader', () => {
  it('Card with header, body and footer', () => {
    const html = page(
      render(
        Card({
          id: 'c',
          children: [
            CardHeader({
              title: 'Endpoint',
              description: 'Local',
              actions: Button({ variant: 'outline', children: 'Stop' }),
              level: 3,
            }),
            CardBody({ children: 'Body' }),
            CardFooter({ children: 'Foot' }),
          ],
        }),
      ),
    );
    expect(html).toContain('<section class="ui-card" id="c"');
    expect(html).toMatch(/<h3 class="ui-card-title"[^>]*>Endpoint<\/h3>/);
    expect(html).toContain('class="ui-card-description"');
    expect(html).toContain('class="ui-card-body"');
    expect(html).toContain('class="ui-card-footer"');
    expect(checkHtml(html)).toEqual([]);
  });

  it('StatCard prints label, value and hint; tone is not the only signal', () => {
    const html = render(
      StatGrid({
        label: 'Figures',
        children: StatCard({ label: 'Open approvals', value: '3', hint: 'waiting', icon: 'clock', tone: 'warn' }),
      }),
    );
    expect(html).toContain('class="ui-stat-grid"');
    expect(html).toContain('ui-stat ui-stat-warn');
    const text = textContent(parseHtml(html));
    expect(text).toContain('Open approvals');
    expect(text).toContain('3');
    expect(text).toContain('waiting');
  });

  it('PageHeader has one h1, an eyebrow, actions and a breadcrumb trail', () => {
    const html = page(
      render(
        PageHeader({
          title: 'Projects',
          eyebrow: 'Console',
          description: 'All projects',
          breadcrumb: [{ label: 'Home', href: '/' }, { label: 'Projects' }],
          actions: ButtonLink({ href: '/new', variant: 'primary', children: 'New' }),
        }),
      ),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'h1').map(textContent)).toEqual(['Projects']);
    const nav = all(root, (n) => n.tag === 'nav')[0]!;
    expect(nav.attrs['aria-label']).toBe('Breadcrumb');
    expect(all(nav, (n) => n.attrs['aria-current'] === 'page').map(textContent)).toEqual(['Projects']);
    expect(html).toContain('ui-badge-accent');
    expect(html).toContain('class="ui-page-actions"');
    expect(checkHtml(html)).toEqual([]);
  });
});

describe('TabNav, EmptyState, Callout, KeyValue, CodeBlock and form fields', () => {
  it('TabNav is a labelled list of links with aria-current on the active one only', () => {
    const html = page(
      render(
        TabNav({
          label: 'Project sections',
          items: [
            { label: 'Overview', href: '/o', current: true, icon: 'layout-dashboard' },
            { label: 'Build flow', href: '/f' },
            { label: 'Data map', href: '/d', count: 4 },
          ],
        }),
      ),
    );
    const root = parseHtml(html);
    const nav = all(root, (n) => n.tag === 'nav')[0]!;
    expect(nav.attrs['aria-label']).toBe('Project sections');
    const links = all(nav, (n) => n.tag === 'a');
    expect(links).toHaveLength(3);
    expect(links.map((a) => a.parent!.tag)).toEqual(['li', 'li', 'li']);
    expect(links.filter((a) => a.attrs['aria-current'] === 'page').map(textContent)).toEqual(['Overview']);
    expect(textContent(links[2]!)).toBe('Data map 4');
    expect(checkHtml(html)).toEqual([]);
  });

  it('EmptyState shows icon, title, text and an action', () => {
    const html = render(
      EmptyState({
        icon: 'file-text',
        title: 'No invoices',
        text: 'Nothing yet.',
        action: ButtonLink({ href: '/u', children: 'Upload' }),
      }),
    );
    expect(html).toContain('class="ui-empty"');
    expect(html).toContain('data-icon="file-text"');
    const text = textContent(parseHtml(html));
    for (const part of ['No invoices', 'Nothing yet.', 'Upload']) expect(text).toContain(part);
  });

  it('Callout uses role=alert only for errors and always prints its title', () => {
    for (const tone of ['info', 'warn', 'ok'] as const) {
      const html = render(Callout({ tone, title: 'T', children: 'body' }));
      expect(html).toContain(`ui-callout ui-callout-${tone}`);
      expect(html).not.toContain('role="alert"');
    }
    const bad = render(Callout({ tone: 'bad', title: 'Refused', children: 'why' }));
    expect(bad).toContain('role="alert"');
    expect(bad).toContain('data-icon="x-circle"');
    expect(textContent(parseHtml(bad))).toMatch(/^Refused\s*why$/);
  });

  it('KeyValue renders a description list', () => {
    const html = render(
      KeyValue({
        items: [
          { key: 'URL', value: 'http://x', mono: true },
          { key: 'Owner', value: 'Bob' },
        ],
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'dl')[0]!.attrs.class).toBe('ui-kv');
    expect(all(root, (n) => n.tag === 'dt').map(textContent)).toEqual(['URL', 'Owner']);
    expect(all(root, (n) => n.tag === 'dd').map(textContent)).toEqual(['http://x', 'Bob']);
    expect(html).toContain('<dd class="mono">');
  });

  it('CodeBlock escapes the code and offers copy only as hidden progressive enhancement', () => {
    const html = page(render(CodeBlock({ label: 'Config', code: '<a href="x">&</a>', id: 'cfg', copy: true })));
    expect(html).toContain('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    expect(html).toContain('<figcaption class="ui-code-label">Config</figcaption>');
    const button = all(parseHtml(html), (n) => n.tag === 'button')[0]!;
    expect('hidden' in button.attrs).toBe(true);
    expect(button.attrs['data-copy']).toBe('cfg');
    expect(checkHtml(html)).toEqual([]);
    expectCspSafe(html);
  });

  it('CheckboxGroup is a fieldset of labelled chips; SearchField has a label', () => {
    const html = page(
      render(
        CheckboxGroup({
          legend: 'Categories',
          name: 'cat',
          options: [
            { value: 'personal', label: 'Personal', checked: true },
            { value: 'secret', label: 'Secret' },
          ],
        }),
      ) + render(SearchField({ action: '/search', name: 'q', label: 'Search', value: '4500' })),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'legend').map(textContent)).toEqual(['Categories']);
    expect(all(root, (n) => n.tag === 'fieldset')[0]!.attrs.class).toBe('ui-chips');
    expect(all(root, (n) => n.attrs.type === 'checkbox' && 'checked' in n.attrs)).toHaveLength(1);
    const form = all(root, (n) => n.tag === 'form')[0]!;
    expect(form.attrs.method).toBe('get');
    expect(form.attrs.role).toBe('search');
    expect(checkHtml(html)).toEqual([]);
  });
});

describe('AppShell', () => {
  const shell = () =>
    render(
      AppShell({
        brand: { name: 'Legacy Bridge', href: '/' },
        nav: [
          {
            label: 'Work',
            items: [
              { label: 'Projects', href: '/projects', icon: 'folder-kanban', current: true },
              { label: 'Approvals', href: '/approvals', icon: 'list-checks', badge: 3 },
            ],
          },
        ],
        user: { name: 'Bob Example', role: 'Approver', signOut: Button({ variant: 'ghost', children: 'Sign out' }) },
        context: 'Projects',
        actions: ButtonLink({ href: '/help', variant: 'ghost', children: 'Help' }),
        children: raw('<h1>Projects</h1>'),
      }),
    );

  it('starts with a skip link to main#content', () => {
    const html = `<!doctype html><html lang="en"><head><title>t</title></head><body>${shell()}</body></html>`;
    const first = focusOrder(html)[0]!;
    expect(first).toEqual({ tag: 'a', name: 'Skip to content' });
    const main = all(parseHtml(html), (n) => n.tag === 'main')[0]!;
    expect(main.attrs.id).toBe('content');
    expect(checkHtml(html)).toEqual([]);
    expectCspSafe(html);
  });

  it('has a labelled sidebar nav with aria-current, a user card and a no-JS mobile menu', () => {
    const root = parseHtml(shell());
    const navs = all(root, (n) => n.tag === 'nav');
    expect(navs.map((n) => n.attrs['aria-label'])).toEqual(['Main', 'Main menu']);
    for (const nav of navs)
      expect(all(nav, (n) => n.attrs['aria-current'] === 'page').map(textContent)).toEqual(['Projects']);
    expect(all(root, (n) => n.tag === 'details' && n.attrs.class === 'ui-mobile-menu')).toHaveLength(1);
    expect(all(root, (n) => n.tag === 'summary').map(textContent)).toEqual(['Menu']);
    const user = all(root, (n) => n.attrs.class === 'ui-user')[0]!;
    expect(textContent(user)).toContain('Bob Example');
    expect(textContent(user)).toContain('Approver');
    expect(textContent(user)).toContain('Sign out');
    expect(all(root, (n) => n.tag === 'header' && n.attrs.class === 'ui-topbar')).toHaveLength(1);
    expect(textContent(root)).toContain('Approvals 3');
  });
});

describe('marketing components', () => {
  it('SiteNav has a brand, labelled links, sign in, CTA and a <details> mobile menu', () => {
    const html = render(
      SiteNav({
        brand: { name: 'Legacy Bridge', href: '/' },
        links: [{ label: 'Docs', href: '/docs' }],
        signIn: { label: 'Sign in', href: '/login' },
        cta: { label: 'Get started', href: '/projects' },
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'header')[0]!.attrs.class).toBe('ui-sitenav');
    expect(all(root, (n) => n.tag === 'nav').map((n) => n.attrs['aria-label'])).toEqual(['Site', 'Site menu']);
    expect(html).toContain('ui-button-ghost');
    expect(html).toContain('ui-button-primary');
    expect(all(root, (n) => n.tag === 'details')).toHaveLength(1);
    expectCspSafe(html);
  });

  it('Hero has the announcement label, a flat headline, a primary CTA and a preview slot', () => {
    const html = render(
      Hero({
        announcement: { label: 'New', href: '/n', linkLabel: 'Read more' },
        title: 'Any legacy interface.',
        titleAccent: 'One command.',
        text: 'Every call on the record.',
        cta: { label: 'Start', href: '/s' },
        preview: raw('<p>preview</p>'),
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'h1').map(textContent)).toEqual(['Any legacy interface. One command.']);
    expect(html).toContain('class="ui-hero-accent"');
    expect(html).not.toMatch(/gradient|ui-hero-glow/);
    expect(html).toContain('class="ui-pill"');
    expect(html).toContain('class="ui-button ui-button-primary ui-button-lg"');
    expect(html).toContain('class="ui-hero-preview"');
    expect(html).not.toContain('ui-hero-preview-bar');
    expectCspSafe(html);
  });

  it('Hero renders no empty decorative element (no glow)', () => {
    const root = parseHtml(render(Hero({ title: 'T', cta: { label: 'Start', href: '/s' } })));
    const decorative = all(root, (n) => n.attrs['aria-hidden'] === 'true' && n.children.length === 0);
    expect(decorative.filter((n) => n.tag === 'div')).toEqual([]);
  });

  it('FeatureGrid and Steps are lists', () => {
    const f = parseHtml(render(FeatureGrid({ title: 'F', items: [{ icon: 'lock', title: 'A', text: 'a' }] })));
    expect(all(f, (n) => n.tag === 'ul' && n.attrs.class === 'ui-features')).toHaveLength(1);
    const s = parseHtml(render(Steps({ title: 'S', items: [{ title: 'One', text: '1' }] })));
    expect(all(s, (n) => n.tag === 'ol' && n.attrs.class === 'ui-steps')).toHaveLength(1);
  });

  it('FeatureGrid prints an icon only when the item has one', () => {
    const f = parseHtml(
      render(
        FeatureGrid({
          items: [
            { icon: 'lock', title: 'A', text: 'a' },
            { title: 'B', text: 'b' },
          ],
        }),
      ),
    );
    const items = all(f, (n) => n.attrs.class === 'ui-feature');
    expect(items.map((i) => all(i, (n) => n.attrs.class === 'ui-feature-icon').length)).toEqual([1, 0]);
  });

  it('Steps number their items as two-digit mono labels', () => {
    const s = parseHtml(
      render(
        Steps({
          items: [
            { title: 'One', text: '1' },
            { title: 'Two', text: '2' },
          ],
        }),
      ),
    );
    expect(all(s, (n) => n.attrs.class === 'ui-step-number').map(textContent)).toEqual(['01', '02']);
  });
});

describe('whole pages', () => {
  it.each(['audit', 'dark'] as const)('a dashboard made of the components passes the checker (%s)', (mode) => {
    const html = dashboardPage(mode);
    expect(checkHtml(html)).toEqual([]);
    expectCspSafe(html);
    expect(all(parseHtml(html), (n) => n.tag === 'h1')).toHaveLength(1);
  });

  it('a landing page made of the marketing components passes the checker', () => {
    const html = landingPage();
    expect(checkHtml(html)).toEqual([]);
    expectCspSafe(html);
  });
});

describe('stylesheet', () => {
  it('has no external references and respects reduced motion', () => {
    expect(UI_CSS).not.toMatch(/url\(/);
    expect(UI_CSS).not.toMatch(/@import/);
    expect(UI_CSS).not.toMatch(/Poppins/);
    expect(UI_CSS).toContain('@media (min-width: 40rem)');
    expect(UI_CSS).toContain('@media (min-width: 64rem)');
    expect(UI_CSS).toContain('@keyframes ui-fade-in');
    expect(UI_CSS).toContain('@keyframes ui-slide-down');
    // Every animation sits inside a no-preference block.
    const outside = UI_CSS.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, '');
    expect(outside).not.toMatch(/animation:/);
  });

  it('styles every class the components emit', () => {
    const html = dashboardPage() + landingPage();
    const classes = new Set(
      all(parseHtml(html), (n) => !!n.attrs.class)
        .flatMap((n) => n.attrs.class!.split(/\s+/))
        .filter((c) => c.startsWith('ui-')),
    );
    const missing = [...classes].filter((c) => !UI_CSS.includes(`.${c}`));
    expect(missing).toEqual([]);
  });

  it('keeps the selectors the current web pages rely on', () => {
    for (const sel of [
      'header.site',
      'footer.site',
      '.notice',
      '.error',
      '.untrusted',
      'blockquote[data-untrusted]',
      'mark',
      '.meta',
      '.visually-hidden',
      '.ui-field',
      '.ui-actions',
      'table.ui-table',
      '.ui-light .word',
      '.ui-button-link',
      'a:focus-visible',
      'button:focus-visible',
      'input:focus-visible',
    ])
      expect(UI_CSS, sel).toContain(sel);
  });
});
