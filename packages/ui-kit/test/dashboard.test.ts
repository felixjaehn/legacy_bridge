import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ActivityFeed,
  BarChart,
  BarList,
  DashboardCell,
  DashboardGrid,
  DeltaBadge,
  DonutChart,
  FacetFilter,
  LineChart,
  Meter,
  MetricCard,
  MetricGrid,
  RankedTable,
  SectionHeader,
  SegmentedControl,
  Sparkline,
  UI_CSS,
  all,
  checkHtml,
  focusOrder,
  formatDelta,
  parseHtml,
  textContent,
  type HtmlNode,
} from '../src/index.ts';
import { dashboardKitPage } from './fixtures/page.tsx';

const render = (el: unknown) => String(el);
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body><main>${body}</main></body></html>`;
const hasClass = (n: HtmlNode, c: string) => n.attrs.class?.split(/\s+/).includes(c) ?? false;

/** CSP: no inline style attribute, no <style>, no <script>, no event handler attribute; checker passes. */
function expectSafe(html: string) {
  const full = html.startsWith('<!doctype') ? html : page(html);
  const root = parseHtml(full);
  expect(all(root, (n) => 'style' in n.attrs)).toEqual([]);
  expect(all(root, (n) => n.tag === 'style' || n.tag === 'script')).toEqual([]);
  expect(all(root, (n) => Object.keys(n.attrs).some((k) => /^on[a-z]+$/.test(k)))).toEqual([]);
  expect(checkHtml(full)).toEqual([]);
}

/** Every chart: role=img with a non-empty label and a data table behind 'Show data table'. */
function chartParts(html: string) {
  const root = parseHtml(html);
  const imgs = all(root, (n) => n.attrs.role === 'img');
  const details = all(root, (n) => n.tag === 'details');
  const rows = details.flatMap((d) => all(d, (n) => n.tag === 'tbody').flatMap((b) => all(b, (n) => n.tag === 'tr')));
  return { root, imgs, details, rows };
}

const DAYS = ['Nov 1', 'Nov 2', 'Nov 3', 'Nov 4', 'Nov 5'];

describe('DeltaBadge and MetricCard', () => {
  it('DeltaBadge shows a short change and a full sentence for screen readers', () => {
    const html = render(DeltaBadge({ delta: formatDelta(112.5, 100) }));
    const root = parseHtml(html);
    expect(hasClass(all(root)[0]!, 'ui-delta-good')).toBe(true);
    expect(html).toContain('data-icon="arrow-up-right"');
    const hidden = all(root, (n) => hasClass(n, 'visually-hidden')).map(textContent);
    expect(hidden).toEqual(['up 12.5% vs previous period']);
    expect(textContent(root)).toContain('+12.5%');
    expectSafe(html);
  });

  it('DeltaBadge tone follows the meaning: a rise in blocked calls is bad', () => {
    const up = formatDelta(20, 10);
    expect(render(DeltaBadge({ delta: up, positive: 'down' }))).toContain('ui-delta-bad');
    expect(render(DeltaBadge({ delta: formatDelta(5, 10), positive: 'down' }))).toContain('ui-delta-good');
    expect(render(DeltaBadge({ delta: up, positive: 'none' }))).toContain('ui-delta-neutral');
    expect(render(DeltaBadge({ delta: formatDelta(3, 3) }))).toContain('ui-delta-neutral');
    expect(render(DeltaBadge({ delta: formatDelta(3, 3) }))).toContain('data-icon="minus"');
  });

  it('MetricCard prints label, value, unit, delta sentence and a decorative sparkline', () => {
    const html = render(
      MetricGrid({
        label: 'Key figures',
        children: MetricCard({
          label: 'Tool calls',
          value: '12.4K',
          unit: 'calls',
          delta: formatDelta(12400, 11000),
          hint: 'last 7 days',
          sparkline: [1, 3, 2, 5, 4],
          href: '/audit',
          icon: 'scroll-text',
        }),
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => hasClass(n, 'ui-metric-grid'))[0]!.attrs.role).toBe('group');
    const text = textContent(root);
    for (const part of ['Tool calls', '12.4K', 'calls', 'up 12.7% vs previous period', 'last 7 days'])
      expect(text).toContain(part);
    expect(all(root, (n) => n.tag === 'a').map((a) => a.attrs.href)).toEqual(['/audit']);
    const spark = all(root, (n) => hasClass(n, 'ui-sparkline'))[0]!;
    expect(spark.attrs['aria-hidden']).toBe('true');
    expectSafe(html);
  });

  it('MetricCard works with only a label and a value', () => {
    const html = render(MetricCard({ label: 'Open approvals', value: '3' }));
    expect(textContent(parseHtml(html))).toMatch(/^Open approvals\s?3$/);
    expectSafe(html);
  });
});

describe('Sparkline', () => {
  it('is decorative without a label and an image with one', () => {
    const plain = parseHtml(render(Sparkline({ values: [1, 2, 3] })));
    expect(all(plain, (n) => n.tag === 'svg')[0]!.attrs['aria-hidden']).toBe('true');
    const labelled = render(Sparkline({ values: [1, 2, 3], label: 'Calls this week' }));
    const svg = all(parseHtml(labelled), (n) => n.tag === 'svg')[0]!;
    expect(svg.attrs.role).toBe('img');
    expect(svg.attrs['aria-label']).toBe('Calls this week, 3 points, from 1 to 3, last value 3');
    expectSafe(labelled);
  });

  it('renders nothing for an empty series', () => {
    expect(render(Sparkline({ values: [] }))).toBe('');
  });
});

describe('LineChart', () => {
  const chart = (variant: 'line' | 'area') =>
    render(
      LineChart({
        title: 'Tool calls per day',
        labels: DAYS,
        variant,
        series: [
          { name: 'Allowed', values: [120, 180, 340, 300, 310] },
          { name: 'Blocked', values: [4, 9, 2, 6, 3] },
        ],
      }),
    );

  it.each(['line', 'area'] as const)('%s: summarised image, ticks, x labels, legend and data table', (variant) => {
    const html = chart(variant);
    const { root, imgs, details, rows } = chartParts(html);
    expect(imgs).toHaveLength(1);
    expect(imgs[0]!.tag).toBe('svg');
    expect(imgs[0]!.attrs['aria-label']).toBe(
      'Tool calls per day, 2 series. Allowed: 5 points, from 120 to 340, last value 310. ' +
        'Blocked: 5 points, from 2 to 9, last value 3.',
    );
    expect(details).toHaveLength(1);
    expect(textContent(all(details[0]!, (n) => n.tag === 'summary')[0]!)).toBe('Show data table');
    expect(rows).toHaveLength(5);
    const headers = all(details[0]!, (n) => n.tag === 'th' && n.attrs.scope === 'col').map(textContent);
    expect(headers).toEqual(['Date', 'Allowed', 'Blocked']);
    const ticks = all(root, (n) => hasClass(n, 'ui-chart-y')).flatMap((n) => all(n, (x) => x.tag === 'li'));
    expect(ticks.map(textContent)).toEqual(['400', '300', '200', '100', '0']);
    const x = all(root, (n) => hasClass(n, 'ui-chart-x'))[0]!;
    expect(all(x, (n) => n.tag === 'li').map(textContent)).toEqual(['Nov 1', 'Nov 3', 'Nov 5']);
    const legend = all(root, (n) => hasClass(n, 'ui-chart-legend'))[0]!;
    expect(all(legend, (n) => n.tag === 'li').map(textContent)).toEqual(['Allowed', 'Blocked']);
    const paths = all(root, (n) => hasClass(n, 'ui-chart-line'));
    expect(paths.map((p) => hasClass(p, 'ui-series-1') || hasClass(p, 'ui-series-2'))).toEqual([true, true]);
    if (variant === 'area') expect(all(root, (n) => hasClass(n, 'ui-chart-area'))).toHaveLength(2);
    // Grid lines are horizontal only.
    for (const g of all(root, (n) => hasClass(n, 'ui-chart-gridline'))) expect(g.attrs.y1).toBe(g.attrs.y2);
    expect(html).toContain('preserveAspectRatio="none"');
    expectSafe(html);
  });

  it('shows an empty state instead of a broken chart', () => {
    const html = render(
      LineChart({ title: 'Tool calls per day', labels: [], series: [{ name: 'Allowed', values: [] }] }),
    );
    expect(html).not.toContain('role="img"');
    expect(html).toContain('ui-empty');
    expect(textContent(parseHtml(html))).toContain('No data for this period yet.');
    expectSafe(html);
  });
});

describe('BarChart', () => {
  it('draws one bar per value with a summary and a data table', () => {
    const html = render(
      BarChart({
        title: 'Approvals per weekday',
        labels: DAYS,
        series: [{ name: 'Approvals', values: [3, 5, 2, 8, 1] }],
      }),
    );
    const { root, imgs, rows } = chartParts(html);
    expect(imgs[0]!.attrs['aria-label']).toBe('Approvals per weekday, 5 points, from 1 to 8, last value 1');
    expect(all(root, (n) => hasClass(n, 'ui-chart-bar'))).toHaveLength(5);
    expect(rows).toHaveLength(5);
    expectSafe(html);
  });

  it('stacks several series', () => {
    const html = render(
      BarChart({
        title: 'Calls by result',
        labels: DAYS,
        stacked: true,
        series: [
          { name: 'Allowed', values: [3, 5, 2, 8, 1] },
          { name: 'Blocked', values: [1, 0, 2, 1, 0] },
        ],
      }),
    );
    const { root, rows } = chartParts(html);
    expect(all(root, (n) => hasClass(n, 'ui-chart-bar'))).toHaveLength(10);
    expect(all(root, (n) => hasClass(n, 'ui-series-2') && hasClass(n, 'ui-chart-bar'))).toHaveLength(5);
    expect(rows).toHaveLength(5);
    expectSafe(html);
  });

  it('shows an empty state for no series', () => {
    const html = render(BarChart({ title: 'Nothing', labels: [], series: [] }));
    expect(html).toContain('ui-empty');
    expect(html).not.toContain('role="img"');
  });
});

describe('DonutChart', () => {
  it('draws one segment per part with a centre label, legend with shares and a data table', () => {
    const html = render(
      DonutChart({
        title: 'Calls by system',
        centerValue: '1.2K',
        centerLabel: 'calls',
        items: [
          { label: 'SAP mock', value: 600 },
          { label: 'Parcel Tracking mock', value: 400 },
          { label: 'COBOL batch', value: 200 },
        ],
      }),
    );
    const { root, imgs, rows } = chartParts(html);
    expect(imgs[0]!.attrs['aria-label']).toBe(
      'Calls by system, 3 parts: SAP mock 600 (50.0%), Parcel Tracking mock 400 (33.3%), COBOL batch 200 (16.7%)',
    );
    expect(all(root, (n) => hasClass(n, 'ui-donut-segment'))).toHaveLength(3);
    expect(textContent(all(root, (n) => hasClass(n, 'ui-donut-center'))[0]!)).toBe('1.2K calls');
    const legend = all(root, (n) => hasClass(n, 'ui-chart-legend'))[0]!;
    expect(textContent(legend)).toContain('SAP mock 50.0%');
    expect(rows).toHaveLength(3);
    expectSafe(html);
  });

  it('shows an empty state when every part is zero', () => {
    const html = render(DonutChart({ title: 'Calls by system', items: [{ label: 'A', value: 0 }] }));
    expect(html).toContain('ui-empty');
    expect(html).not.toContain('role="img"');
  });
});

describe('BarList', () => {
  const items = [
    { label: 'inforecord_read', value: 340, href: '/tools/inforecord_read' },
    { label: 'po_create', value: 120 },
    { label: 'payee_verify', value: 60 },
  ];

  it('renders a ranked list with label, value and an SVG bar in a fixed viewBox', () => {
    const html = render(BarList({ label: 'Calls by tool', items }));
    const root = parseHtml(html);
    const list = all(root, (n) => n.tag === 'ul')[0]!;
    expect(list.attrs['aria-label']).toBe('Calls by tool');
    const lis = all(list, (n) => n.tag === 'li');
    expect(lis.map(textContent)).toEqual(['inforecord_read 340', 'po_create 120', 'payee_verify 60']);
    const svgs = all(root, (n) => n.tag === 'svg');
    for (const s of svgs) {
      // The parser lowercases attribute names.
      expect(s.attrs.viewbox).toBe('0 0 100 1');
      expect(s.attrs.preserveaspectratio).toBe('none');
      expect(s.attrs['aria-hidden']).toBe('true');
    }
    expect(all(root, (n) => n.tag === 'rect').map((r) => r.attrs.width)).toEqual(['100', '35.29', '17.65']);
    expect(all(root, (n) => n.tag === 'a').map((a) => a.attrs.href)).toEqual(['/tools/inforecord_read']);
    expectSafe(html);
  });

  it('PBT: bars never exceed the viewBox for any input', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ label: fc.string({ minLength: 1, maxLength: 8 }), value: fc.double() }), {
          minLength: 1,
          maxLength: 10,
        }),
        fc.option(fc.double(), { nil: undefined }),
        (rows, max) => {
          const root = parseHtml(render(BarList({ label: 'x', items: rows, ...(max === undefined ? {} : { max }) })));
          for (const r of all(root, (n) => n.tag === 'rect')) {
            const w = Number(r.attrs.width);
            expect(Number.isFinite(w)).toBe(true);
            expect(w).toBeGreaterThanOrEqual(0);
            expect(w).toBeLessThanOrEqual(100);
            expect(Number(r.attrs.x)).toBe(0);
          }
        },
      ),
    );
  });

  it('shows an empty state for no items', () => {
    expect(render(BarList({ label: 'Calls by tool', items: [] }))).toContain('ui-empty');
  });
});

describe('Meter', () => {
  it('is a labelled meter with value text and a threshold word', () => {
    const html = render(Meter({ label: 'Rate limit', value: 92, max: 100, valueText: '92 of 100 calls', warnAt: 0.8 }));
    const root = parseHtml(html);
    const meter = all(root, (n) => n.attrs.role === 'meter')[0]!;
    expect(meter.attrs['aria-label']).toBe('Rate limit');
    expect(meter.attrs['aria-valuenow']).toBe('92');
    expect(meter.attrs['aria-valuemin']).toBe('0');
    expect(meter.attrs['aria-valuemax']).toBe('100');
    expect(meter.attrs['aria-valuetext']).toBe('92 of 100 calls, near the limit');
    expect(hasClass(meter, 'ui-meter-warn')).toBe(true);
    expect(textContent(root)).toContain('near the limit');
    expectSafe(html);
  });

  it('clamps the bar to the track and marks the limit', () => {
    const html = render(Meter({ label: 'Rate limit', value: 140, max: 100 }));
    const fill = all(parseHtml(html), (n) => hasClass(n, 'ui-meter-fill'))[0]!;
    expect(fill.attrs.width).toBe('100');
    expect(html).toContain('ui-meter-bad');
    expect(textContent(parseHtml(html))).toContain('at the limit');
  });
});

describe('SegmentedControl and FacetFilter', () => {
  it('SegmentedControl marks exactly one link as current', () => {
    const html = render(
      SegmentedControl({
        label: 'Time range',
        items: [
          { label: '24h', href: '?range=24h' },
          { label: '7d', href: '?range=7d', current: true },
          { label: '30d', href: '?range=30d', current: true },
          { label: 'All time', href: '?range=all' },
        ],
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'nav')[0]!.attrs['aria-label']).toBe('Time range');
    expect(all(root, (n) => n.attrs['aria-current'] === 'page').map(textContent)).toEqual(['7d']);
    expectSafe(html);
  });

  it('FacetFilter lists options with live counts as links', () => {
    const html = render(
      FacetFilter({
        title: 'Category',
        items: [
          { label: 'Reads', value: 'read', count: 1204, href: '?category=read', selected: true },
          { label: 'Writes', value: 'write', count: 37, href: '?category=write' },
        ],
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'nav')[0]!.attrs['aria-label']).toBe('Filter by Category');
    const links = all(root, (n) => n.tag === 'a');
    expect(links.map(textContent)).toEqual(['Reads 1,204 entries', 'Writes 37 entries']);
    expect(links.filter((a) => a.attrs['aria-current'] === 'true')).toHaveLength(1);
    expectSafe(html);
  });

  it('FacetFilter can render checkboxes for a GET form', () => {
    const html = render(
      FacetFilter({
        title: 'Status',
        name: 'status',
        variant: 'checkboxes',
        items: [
          { label: 'Allowed', value: 'allowed', count: 12, selected: true },
          { label: 'Blocked', value: 'blocked', count: 3 },
        ],
      }),
    );
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'legend').map(textContent)).toEqual(['Status']);
    const boxes = all(root, (n) => n.tag === 'input');
    expect(boxes.map((b) => [b.attrs.name, b.attrs.value, 'checked' in b.attrs])).toEqual([
      ['status', 'allowed', true],
      ['status', 'blocked', false],
    ]);
    expectSafe(html);
  });
});

describe('RankedTable, ActivityFeed, DashboardGrid and SectionHeader', () => {
  it('RankedTable is a leaderboard with ranks, row headers and right-aligned numbers', () => {
    const html = render(
      RankedTable({
        caption: 'Most active agents',
        nameLabel: 'Agent',
        columns: [{ label: 'Calls' }, { label: 'Blocked' }],
        deltaLabel: 'Change',
        positive: 'up',
        rows: [
          { name: 'Kiro agent A', href: '/agents/a', values: [1240, 3], delta: formatDelta(1240, 1000) },
          { name: 'Kiro agent B', values: [410, 0], delta: formatDelta(410, 500) },
        ],
      }),
    );
    const root = parseHtml(html);
    const heads = all(root, (n) => n.tag === 'thead')
      .flatMap((h) => all(h, (n) => n.tag === 'th'))
      .map(textContent);
    expect(heads).toEqual(['Rank', 'Agent', 'Calls', 'Blocked', 'Change']);
    const rowHeaders = all(root, (n) => n.tag === 'th' && n.attrs.scope === 'row').map(textContent);
    expect(rowHeaders).toEqual(['Kiro agent A', 'Kiro agent B']);
    const ranks = all(root, (n) => hasClass(n, 'ui-rank')).map(textContent);
    expect(ranks).toEqual(['1', '2']);
    expect(all(root, (n) => n.tag === 'td' && hasClass(n, 'ui-align-end')).length).toBeGreaterThanOrEqual(4);
    expect(textContent(root)).toContain('1,240');
    expectSafe(html);
  });

  it('ActivityFeed lists events with actor, action, target, time and status', () => {
    const html = render(
      ActivityFeed({
        label: 'Recent activity',
        events: [
          {
            id: 'evt_1',
            action: 'approval.granted',
            occurredAt: '2026-11-07T10:00:00Z',
            occurredAtText: '10:00 UTC',
            actor: { type: 'user', id: 'usr_bob', name: 'Bob Example' },
            targets: [{ type: 'tool', id: 'inforecord_update_price' }],
            context: { location: '127.0.0.1' },
            status: 'approved',
          },
        ],
      }),
    );
    const root = parseHtml(html);
    const list = all(root, (n) => n.tag === 'ol')[0]!;
    expect(list.attrs['aria-label']).toBe('Recent activity');
    const time = all(root, (n) => n.tag === 'time')[0]!;
    expect(time.attrs.datetime).toBe('2026-11-07T10:00:00Z');
    const text = textContent(root);
    for (const p of [
      'Bob Example',
      'approval.granted',
      'inforecord_update_price',
      '10:00 UTC',
      '127.0.0.1',
      'approved',
    ])
      expect(text).toContain(p);
    expectSafe(html);
  });

  it('ActivityFeed escapes untrusted event text', () => {
    const html = render(
      ActivityFeed({
        label: 'Recent activity',
        events: [
          {
            id: 'e',
            action: '<img src=x onerror=alert(1)>',
            occurredAt: '2026-11-07T10:00:00Z',
            actor: { type: 'agent', id: 'a' },
            targets: [],
          },
        ],
      }),
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('ActivityFeed shows an empty state', () => {
    expect(render(ActivityFeed({ label: 'Recent activity', events: [] }))).toContain('ui-empty');
  });

  it('DashboardGrid maps spans to classes', () => {
    const html = render(
      DashboardGrid({
        label: 'Overview',
        children: [3, 4, 6, 8, 12].map((span) =>
          DashboardCell({ span: span as 3 | 4 | 6 | 8 | 12, children: String(span) }),
        ),
      }),
    );
    const root = parseHtml(html);
    expect(hasClass(all(root)[0]!, 'ui-dash-grid')).toBe(true);
    expect(all(root, (n) => (n.attrs.class ?? '').startsWith('ui-dash-cell')).map((n) => n.attrs.class)).toEqual([
      'ui-dash-cell ui-span-3',
      'ui-dash-cell ui-span-4',
      'ui-dash-cell ui-span-6',
      'ui-dash-cell ui-span-8',
      'ui-dash-cell ui-span-12',
    ]);
    expectSafe(html);
  });

  it('SectionHeader has a heading, description and actions', () => {
    const html = render(SectionHeader({ title: 'Usage', description: 'Last 30 days', actions: 'x', level: 3 }));
    const root = parseHtml(html);
    expect(all(root, (n) => n.tag === 'h3').map(textContent)).toEqual(['Usage']);
    expect(textContent(root)).toContain('Last 30 days');
    expectSafe(html);
  });
});

describe('dashboard kit page', () => {
  it.each(['audit', 'dark'] as const)('composes every dashboard component and passes the checker (%s)', (mode) => {
    const html = dashboardKitPage(mode);
    expectSafe(html);
    expect(all(parseHtml(html), (n) => n.tag === 'h1')).toHaveLength(1);
    const order = focusOrder(html);
    expect(order[0]).toEqual({ tag: 'a', name: 'Skip to content' });
    expect(order.map((f) => f.name)).toContain('Show data table');
    expect(order.every((f) => f.name.length > 0)).toBe(true);
  });

  it('styles every class the dashboard components emit', () => {
    const classes = new Set(
      all(parseHtml(dashboardKitPage()), (n) => !!n.attrs.class)
        .flatMap((n) => n.attrs.class!.split(/\s+/))
        .filter((c) => c.startsWith('ui-')),
    );
    const missing = [...classes].filter((c) => !UI_CSS.includes(`.${c}`));
    expect(missing).toEqual([]);
  });

  it('the stylesheet has a dashboard section that keeps series visible in forced colours', () => {
    expect(UI_CSS).toContain('Dashboard and data visualisation');
    for (let i = 1; i <= 8; i++) expect(UI_CSS).toContain(`.ui-series-${i}`);
    expect(UI_CSS).toMatch(/@media \(forced-colors: active\) \{[\s\S]*\.ui-chart-line[\s\S]*CanvasText/);
    expect(UI_CSS).toContain('tabular-nums');
  });

  it('in forced colours, bar, donut and legend-dot parts keep their series colour, outlined in CanvasText', () => {
    const blocks = [...UI_CSS.matchAll(/@media \(forced-colors: active\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]!);
    const rule = (sel: string) =>
      blocks.flatMap((b) => b.split('\n')).find((l) => l.includes(sel) && l.includes('forced-color-adjust')) ?? '';
    for (const sel of ['.ui-chart-bar', '.ui-donut-segment', '.ui-legend-dot']) {
      expect(rule(sel), sel).toContain('forced-color-adjust:none');
    }
    const css = blocks.join('\n');
    expect(css).not.toMatch(/\.ui-chart-bar, \.ui-donut-segment \{ fill:CanvasText/);
    expect(css).toMatch(/\.ui-chart-bar, \.ui-donut-segment[^}]*stroke:CanvasText/);
    expect(css).toMatch(/\.ui-legend-dot[^}]*border:1px solid CanvasText/);
  });

  it('LineChart places a shorter series on the same x slots as the labels', () => {
    const html = render(
      LineChart({
        title: 'Calls',
        labels: ['a', 'b', 'c', 'd', 'e'],
        series: [
          { name: 'Long', values: [1, 2, 3, 4, 5] },
          { name: 'Short', values: [1, 2, 3] },
        ],
      }),
    );
    const lines = all(parseHtml(html), (n) => hasClass(n, 'ui-chart-line')).map((n) => n.attrs.d ?? '');
    const xs = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) /g)].map((m) => Number(m[1]));
    expect(xs(lines[0]!)).toEqual([0, 150, 300, 450, 600]);
    expect(xs(lines[1]!)).toEqual([0, 150, 300]);
  });
});
