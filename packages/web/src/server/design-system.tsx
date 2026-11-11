/** @jsxImportSource hono/jsx */
/**
 * Public, read-only design system page at /design-system: an example dashboard in the manner of the Profound
 * Command Center, the foundations (colour, type, font-size, weight, spacing, radius, shadow, motion and layer tokens
 * with measured contrast) and a component gallery, each section with an "On this page" list of anchors. Everything
 * here is composed from @legacy-bridge/ui-kit with invented example data. The page
 * reads no audit log, no approval store and no session; the only input is the query string, validated against fixed
 * lists. See docs/design-system.md for the research behind it and the rules for using the components.
 */
import type { Child } from 'hono/jsx';
import {
  ActivityFeed,
  AppShell,
  Badge,
  BarChart,
  BarList,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  DashboardCell,
  DashboardGrid,
  DataTable,
  DeltaBadge,
  DonutChart,
  EmptyState,
  FONT_SIZE_NAMES,
  FacetFilter,
  LineChart,
  Meter,
  MetricCard,
  MetricGrid,
  NEUTRAL_STEPS,
  PageHeader,
  RankedTable,
  SectionHeader,
  SegmentedControl,
  Sparkline,
  StatusBadge,
  TOKENS,
  TYPE_STYLE_NAMES,
  TabNav,
  contrastRatio,
  formatCompact,
  formatDelta,
  swatchClass,
  type ActivityEvent,
  type ButtonVariant,
  type ColorTokens,
  type FontSizeName,
  type LayerTokens,
  type Mode,
  type MotionTokens,
  type WeightName,
} from '@legacy-bridge/ui-kit';

const MODES = ['audit', 'dark'] as const;
const RANGES = ['24h', '7d', '30d', 'all'] as const;
const CATEGORIES = ['all', 'read', 'write', 'critical'] as const;
type Range = (typeof RANGES)[number];
type Category = (typeof CATEGORIES)[number];

export interface DesignSystemQuery {
  mode: Mode;
  range: Range;
  category: Category;
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/** Validates the query string against the allowed lists; anything else falls back to the default. */
export function designSystemQuery(q: Record<string, string | undefined>): DesignSystemQuery {
  return {
    mode: pick(q.mode, MODES, 'audit'),
    range: pick(q.range, RANGES, '30d'),
    category: pick(q.category, CATEGORIES, 'all'),
  };
}

/** Link to this page with some settings changed; defaults are left out so the plain URL stays /design-system. */
function selfHref(q: DesignSystemQuery, change: Partial<DesignSystemQuery> = {}, hash = ''): string {
  const n = { ...q, ...change };
  const p = new URLSearchParams();
  if (n.range !== '30d') p.set('range', n.range);
  if (n.mode !== 'audit') p.set('mode', n.mode);
  if (n.category !== 'all') p.set('category', n.category);
  const s = p.toString();
  return `/design-system${s ? `?${s}` : ''}${hash}`;
}

// ---------------------------------------------------------------- invented example data, static per range

const DAY = 86_400_000;
const END = Date.UTC(2026, 10, 7);
const dayLabel = (t: number) =>
  new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];

interface RangeSpec {
  labels: string[];
  /** Calls per point relative to one day. */
  scale: number;
  comparison: string;
  hint: string;
  xLabel: string;
  approvals: [now: number, before: number];
}

const RANGE_SPEC: Record<Range, RangeSpec> = {
  '24h': {
    labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`),
    scale: 1 / 16,
    comparison: 'vs previous 24 hours',
    hint: 'last 24 hours',
    xLabel: 'Hour (UTC)',
    approvals: [2, 3],
  },
  '7d': {
    labels: Array.from({ length: 7 }, (_, i) => dayLabel(END - (6 - i) * DAY)),
    scale: 1,
    comparison: 'vs previous 7 days',
    hint: 'last 7 days',
    xLabel: 'Day',
    approvals: [3, 3],
  },
  '30d': {
    labels: Array.from({ length: 30 }, (_, i) => dayLabel(END - (29 - i) * DAY)),
    scale: 1,
    comparison: 'vs previous 30 days',
    hint: 'last 30 days',
    xLabel: 'Day',
    approvals: [4, 6],
  },
  all: {
    labels: MONTHS.map((m) => `${m} 2026`),
    scale: 30,
    comparison: 'vs the year before',
    hint: 'since January 2026',
    xLabel: 'Month',
    approvals: [4, 0],
  },
};

/** Smooth, deterministic, never negative example series with a slight upward trend. */
const wave = (n: number, base: number, amp: number, phase: number) =>
  Array.from({ length: n }, (_, i) =>
    Math.max(0, Math.round(base + amp * Math.sin(i / 1.9 + phase) + (base * 0.5 * i) / Math.max(1, n - 1))),
  );

// Neutral example names: the web package is core, so no app vocabulary here (ARCH-01).
const SYSTEMS = [
  { name: 'OData service', base: 140, amp: 28, phase: 0 },
  { name: 'SOAP service', base: 62, amp: 14, phase: 1.3 },
  { name: 'COBOL batch', base: 24, amp: 8, phase: 2.4 },
];

const TOOLS = [
  { name: 'orders_list', share: 0.41, blocked: 0.002, trend: 1.12 },
  { name: 'shipment_get_status', share: 0.24, blocked: 0.001, trend: 1.05 },
  { name: 'vendor_find', share: 0.14, blocked: 0.01, trend: 0.94 },
  { name: 'order_propose_change', share: 0.09, blocked: 0.04, trend: 1.21 },
  { name: 'vendor_propose_bank_change', share: 0.07, blocked: 0.06, trend: 1.02 },
  { name: 'account_verify', share: 0.05, blocked: 0.003, trend: 0.88 },
];

const SHARES: Record<Exclude<Category, 'all'>, number> = { read: 0.93, write: 0.062, critical: 0.008 };

/**
 * Example audit events. `context.location` names a system or host, never a person's IP address: the audit rules
 * allow pseudonyms only.
 */
const EVENTS: Array<ActivityEvent & { category: Exclude<Category, 'all'> }> = [
  {
    id: 'evt_106',
    category: 'write',
    action: 'approval.granted',
    occurredAt: '2026-11-07T10:04:00Z',
    occurredAtText: 'Nov 7, 10:04 UTC',
    actor: { type: 'user', id: 'bob' },
    targets: [{ type: 'tool', id: 'order_propose_change' }],
    status: 'approved',
  },
  {
    id: 'evt_105',
    category: 'read',
    action: 'pii.revealed',
    occurredAt: '2026-11-07T10:02:00Z',
    occurredAtText: 'Nov 7, 10:02 UTC',
    actor: { type: 'user', id: 'bob' },
    targets: [{ type: 'field', id: '[[IBAN_20c2]]' }],
    status: 'allowed',
  },
  {
    id: 'evt_104',
    category: 'critical',
    action: 'tool.blocked',
    occurredAt: '2026-11-07T09:58:00Z',
    occurredAtText: 'Nov 7, 09:58 UTC',
    actor: { type: 'agent', id: 'example-agent' },
    targets: [
      { type: 'tool', id: 'vendor_apply_bank_change' },
      { type: 'person', id: '[[PERSON_4b1e]]' },
    ],
    context: { location: 'MCP runtime' },
    status: 'blocked',
  },
  {
    id: 'evt_103',
    category: 'write',
    action: 'approval.requested',
    occurredAt: '2026-11-07T09:51:00Z',
    occurredAtText: 'Nov 7, 09:51 UTC',
    actor: { type: 'agent', id: 'example-agent' },
    targets: [
      { type: 'tool', id: 'vendor_propose_bank_change' },
      { type: 'field', id: '[[IBAN_20c2]]' },
    ],
    context: { location: 'MCP runtime' },
    status: 'pending',
  },
  {
    id: 'evt_102',
    category: 'read',
    action: 'tool.called',
    occurredAt: '2026-11-07T09:47:00Z',
    occurredAtText: 'Nov 7, 09:47 UTC',
    actor: { type: 'agent', id: 'reporting-agent' },
    targets: [{ type: 'tool', id: 'orders_list' }],
    context: { location: 'MCP runtime' },
    status: 'done',
  },
  {
    id: 'evt_101',
    category: 'read',
    action: 'audit.verified',
    occurredAt: '2026-11-07T09:30:00Z',
    occurredAtText: 'Nov 7, 09:30 UTC',
    actor: { type: 'user', id: 'erin' },
    targets: [{ type: 'chain', id: 'chain.jsonl' }],
    status: 'intact',
  },
];

function rangeData(range: Range) {
  const spec = RANGE_SPEC[range];
  const n = spec.labels.length;
  const series = SYSTEMS.map((s) => ({
    name: s.name,
    values: wave(n, s.base * spec.scale, s.amp * spec.scale, s.phase),
  }));
  const perPoint = spec.labels.map((_, i) => series.reduce((sum, s) => sum + s.values[i]!, 0));
  const total = perPoint.reduce((a, b) => a + b, 0);
  const blockedPerPoint = perPoint.map((v, i) => Math.round(v * (0.012 + 0.006 * Math.sin(i))));
  const blocked = blockedPerPoint.reduce((a, b) => a + b, 0);
  const tools = TOOLS.map((t) => ({
    name: t.name,
    calls: Math.round(total * t.share),
    blocked: Math.round(total * t.share * t.blocked),
    previous: Math.round((total * t.share) / t.trend),
  }));
  return { spec, series, perPoint, total, blocked, blockedPerPoint, tools };
}

// ---------------------------------------------------------------- page parts

const ratio = (a: string, b: string) => `${contrastRatio(a, b).toFixed(2)}:1`;

function Swatch(props: { chip: string; name: string; value: string; ratio: string; note?: string }) {
  return (
    <li class="ui-swatch">
      <span class={props.chip} aria-hidden="true"></span>
      <span class="ui-swatch-name">{props.name}</span>
      <code class="ui-swatch-value">{props.value}</code>
      <span class="ui-swatch-ratio">{props.ratio}</span>
      {props.note ? <span class="ui-swatch-note">{props.note}</span> : ''}
    </li>
  );
}

const SURFACE_LABEL: Record<'bg' | 'panel' | 'canvas', string> = { bg: 'card', panel: 'panel', canvas: 'canvas' };
const STATUS_KEYS: Array<{ key: keyof ColorTokens; note: string }> = [
  { key: 'ok', note: 'success, approved, intact' },
  { key: 'warn', note: 'pending, waiting, near a limit' },
  { key: 'bad', note: 'blocked, rejected, broken chain' },
  { key: 'info', note: 'masked value, hint' },
  { key: 'accent', note: 'the one accent: links, current item, primary action' },
  { key: 'focus', note: 'keyboard focus ring' },
];
const SURFACE_KEYS: Array<{ key: keyof ColorTokens; note: string }> = [
  { key: 'canvas', note: 'app background behind cards' },
  { key: 'bg', note: 'cards, tables, inputs' },
  { key: 'panel', note: 'table headers, code, hover' },
  { key: 'line', note: 'hairline borders, drawn once' },
  { key: 'control', note: 'form control borders' },
  { key: 'muted', note: 'secondary text' },
  { key: 'ink', note: 'primary text' },
];

function ExampleDashboard(props: { q: DesignSystemQuery }) {
  const { q } = props;
  const d = rangeData(q.range);
  const { spec } = d;
  const opts = { comparison: spec.comparison };
  const callsBy: Record<Category, number> = {
    all: d.total,
    read: Math.round(d.total * SHARES.read),
    write: Math.round(d.total * SHARES.write),
    critical: Math.round(d.total * SHARES.critical),
  };
  // Facet counts describe what the facet filters: the example events, not the call totals.
  const eventCount = (c: Category) => EVENTS.filter((e) => c === 'all' || e.category === c).length;
  const events = EVENTS.filter((e) => q.category === 'all' || e.category === q.category);
  const rangeLabel: Record<Range, string> = { '24h': '24h', '7d': '7d', '30d': '30d', all: 'All time' };
  return (
    <section aria-labelledby="dashboard">
      <SectionHeader
        id="dashboard"
        title="Example dashboard"
        description={`Command Center for one bridge: calls, approvals and blocked actions, ${spec.hint}.`}
        actions={
          <SegmentedControl
            label="Time range"
            items={RANGES.map((r) => ({
              label: rangeLabel[r],
              href: selfHref(q, { range: r }, '#dashboard'),
              current: r === q.range,
            }))}
          />
        }
      />
      <MetricGrid label="Key figures">
        <MetricCard
          label="Tool calls"
          value={formatCompact(d.total)}
          delta={formatDelta(d.total, Math.round(d.total / 1.14), opts)}
          hint={spec.hint}
          sparkline={d.perPoint}
        />
        <MetricCard
          label="Approvals waiting"
          value={String(spec.approvals[0])}
          delta={formatDelta(spec.approvals[0], spec.approvals[1], opts)}
          positive="down"
          hint="a second person must decide"
          icon="clock"
        />
        <MetricCard
          label="Blocked calls"
          value={formatCompact(d.blocked)}
          delta={formatDelta(d.blocked, Math.round(d.blocked * 1.2), opts)}
          positive="down"
          hint="denied by a Cedar policy or the kill switch"
          sparkline={d.blockedPerPoint}
        />
        <MetricCard
          label="Audit chain status"
          value="Intact"
          hint="example: verified 2 minutes ago"
          icon="shield-check"
        />
      </MetricGrid>
      <DashboardGrid label="Example dashboard">
        <DashboardCell span={8}>
          <Card>
            <CardHeader level={3} title="Tool calls by system" description={`Calls per ${spec.xLabel.toLowerCase()}`} />
            <CardBody>
              <LineChart
                title={`Tool calls by system, ${spec.hint}`}
                labels={spec.labels}
                variant="area"
                xLabel={spec.xLabel}
                series={d.series}
              />
            </CardBody>
          </Card>
        </DashboardCell>
        <DashboardCell span={4}>
          <Card>
            <CardHeader level={3} title="Calls by classification" description="Unconfirmed counts as critical" />
            <CardBody>
              <DonutChart
                title={`Calls by classification, ${spec.hint}`}
                centerValue={formatCompact(d.total)}
                centerLabel="calls"
                xLabel="Classification"
                items={[
                  { label: 'Read', value: callsBy.read },
                  { label: 'Write', value: callsBy.write },
                  { label: 'Critical', value: callsBy.critical },
                ]}
              />
            </CardBody>
          </Card>
        </DashboardCell>
        <DashboardCell span={6}>
          <Card>
            <CardHeader level={3} title="Calls by tool" />
            <CardBody>
              <BarList
                label={`Calls by tool, ${spec.hint}`}
                items={d.tools.map((t) => ({ label: t.name, value: t.calls }))}
              />
            </CardBody>
          </Card>
        </DashboardCell>
        <DashboardCell span={6}>
          <Card>
            <CardHeader level={3} title="Busiest tools" />
            <CardBody>
              <RankedTable
                caption={`Busiest tools, ${spec.hint}`}
                captionHidden
                nameLabel="Tool"
                columns={[{ label: 'Calls' }, { label: 'Blocked' }]}
                deltaLabel="Change"
                rows={d.tools.slice(0, 5).map((t) => ({
                  name: <code>{t.name}</code>,
                  values: [t.calls, t.blocked],
                  delta: formatDelta(t.calls, t.previous, opts),
                }))}
              />
            </CardBody>
          </Card>
        </DashboardCell>
        <DashboardCell span={4}>
          <Card>
            <CardHeader level={3} title="Filter events" description="Counts are the events each option shows" />
            <CardBody>
              <FacetFilter
                title="Classification"
                countNoun="events"
                items={CATEGORIES.map((c) => ({
                  label: c === 'all' ? 'All' : c[0]!.toUpperCase() + c.slice(1),
                  value: c,
                  count: eventCount(c),
                  href: selfHref(q, { category: c }, '#activity'),
                  selected: c === q.category,
                }))}
              />
            </CardBody>
          </Card>
        </DashboardCell>
        <DashboardCell span={8}>
          <Card id="activity">
            <CardHeader
              level={3}
              title="Recent audit events"
              description="Personal values appear only as placeholders such as [[IBAN_20c2]]."
            />
            <CardBody>
              <ActivityFeed
                label="Recent audit events"
                events={events}
                empty={<EmptyState icon="scroll-text" title="No events in this category" />}
              />
            </CardBody>
          </Card>
        </DashboardCell>
      </DashboardGrid>
    </section>
  );
}

/** Anchor id of a block on this page, derived from its title: "Badge and StatusBadge" -> "badge-and-statusbadge". */
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** One titled block on the page: a card in the dashboard grid that a link in "On this page" can jump to. */
interface Block {
  id: string;
  title: string;
  description?: string;
  span?: 3 | 4 | 6 | 8 | 12;
  body: Child;
}

function BlockCard(props: { block: Block }) {
  const b = props.block;
  return (
    <DashboardCell span={b.span ?? 6}>
      <Card id={b.id} class="ui-anchor-target">
        <CardHeader level={3} title={b.title} description={b.description} />
        <CardBody>{b.body}</CardBody>
      </Card>
    </DashboardCell>
  );
}

/** List of links to every block of a section, so a reader can jump straight to one token group or component. */
function OnThisPage(props: { label: string; blocks: Block[] }) {
  return (
    <nav class="ui-toc" aria-label={props.label}>
      <ul class="ui-toc-list">
        {props.blocks.map((b) => (
          <li>
            <a href={`#${b.id}`}>{b.title}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const rem = (v: string) => `${Math.round(Number.parseFloat(v) * 16 * 100) / 100}px`;

const FONT_SIZE_USE: Record<FontSizeName, string> = {
  '3xs': 'miniature labels in previews',
  '2xs': 'captions, swatch values, legends',
  xs: 'table cells, badges, meta lines',
  sm: 'secondary text, buttons, inputs',
  md: 'card titles, navigation',
  base: 'body copy',
  lg: 'section titles',
  xl: 'small page titles',
  '2xl': 'page titles',
  '3xl': 'large figures',
  '4xl': 'metric values',
};
const WEIGHT_USE: Record<WeightName, string> = {
  regular: 'body copy and table cells',
  medium: 'labels, navigation, badges',
  semibold: 'headings and card titles',
  bold: 'metric values and strong emphasis',
};
const MOTION_USE: Record<keyof MotionTokens, string> = {
  fast: 'hover and colour changes',
  base: 'menus and panels opening',
  slow: 'larger elements appearing',
  entrance: 'one-time entrance of the landing hero',
  stagger: 'delay between staggered entrance items',
  easing: 'standard decelerating curve for every transition',
};
const LAYER_USE: Record<keyof LayerTokens, string> = {
  sticky: 'sticky top bar of the app shell',
  overlay: 'fixed landing navigation and its menu',
  skip: 'skip link, above everything',
};

function TokenRow(props: { name: string; value: string | number; note: string; sample?: Child }) {
  return (
    <li class="ui-specimen">
      <span class="ui-specimen-row">
        <span class="ui-specimen-meta">
          {props.name} · {String(props.value)}
        </span>
        <span class="ui-specimen-note">{props.note}</span>
      </span>
      {props.sample ?? ''}
    </li>
  );
}

function foundationBlocks(mode: Mode): Block[] {
  const t = TOKENS[mode];
  const surfaces = ['bg', 'panel', 'canvas'] as const;
  const radii: Array<{ cls: string; name: string; value: string; note: string }> = [
    { cls: 'ui-radius-sample-xs', name: 'radius-xs', value: t.radiusXs, note: 'highlights, legend dots' },
    { cls: 'ui-radius-sample-sm', name: 'radius-sm', value: t.radiusSm, note: 'inline code chips' },
    { cls: 'ui-radius-sample', name: 'radius', value: t.radius, note: 'controls, swatches' },
    { cls: 'ui-radius-sample-lg', name: 'radius-lg', value: t.radiusLg, note: 'cards, tables, callouts' },
    { cls: 'ui-radius-sample-xl', name: 'radius-xl', value: t.radiusXl, note: 'large framed previews' },
    { cls: 'ui-radius-sample-full', name: 'radius-full', value: t.radiusFull, note: 'pills, badges, meters' },
  ];
  return [
    {
      id: 'foundation-chart-palette',
      title: 'Chart palette',
      description:
        'Eight series colours in a fixed order (IBM Carbon order). Each reaches 3:1 against card, panel and canvas; the lowest ratio is printed.',
      span: 12,
      body: (
        <ul class="ui-swatch-grid">
          {t.chart.categorical.map((c, i) => {
            const low = surfaces
              .map((s) => ({ s, r: contrastRatio(c, t.color[s]) }))
              .reduce((a, b) => (b.r < a.r ? b : a));
            return (
              <Swatch
                chip={swatchClass('chart', i + 1)}
                name={`chart-${i + 1}`}
                value={c}
                ratio={`lowest ${low.r.toFixed(2)}:1 on ${SURFACE_LABEL[low.s]}`}
                note={`series ${i + 1}`}
              />
            );
          })}
        </ul>
      ),
    },
    {
      id: 'foundation-neutral-scale',
      title: 'Neutral scale',
      description: 'Twelve greys with one fixed meaning per step (Radix and Geist). Ratios against step 1.',
      span: 12,
      body: (
        <ul class="ui-swatch-grid">
          {t.neutral.map((c, i) => (
            <Swatch
              chip={swatchClass('neutral', i + 1)}
              name={`neutral-${i + 1}`}
              value={c}
              ratio={i === 0 ? 'reference surface' : `${ratio(c, t.neutral[0])} on neutral-1`}
              note={NEUTRAL_STEPS[i]}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-status-and-accent',
      title: 'Status and accent',
      description: 'Always paired with a word. Ratios on card.',
      body: (
        <ul class="ui-swatch-grid">
          {STATUS_KEYS.map((s) => (
            <Swatch
              chip={swatchClass('color', s.key)}
              name={s.key}
              value={t.color[s.key]}
              ratio={`${ratio(t.color[s.key], t.color.bg)} on card`}
              note={s.note}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-surfaces-and-text',
      title: 'Surfaces and text',
      description: 'Monochrome chrome. Ratios on card.',
      body: (
        <ul class="ui-swatch-grid">
          {SURFACE_KEYS.map((s) => (
            <Swatch
              chip={swatchClass('color', s.key)}
              name={s.key}
              value={t.color[s.key]}
              ratio={s.key === 'bg' ? 'reference surface' : `${ratio(t.color[s.key], t.color.bg)} on card`}
              note={s.note}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-sequential-palette',
      title: 'Sequential palette',
      description: `For ordered data, smallest value first; ${mode === 'dark' ? 'lighter' : 'darker'} means more. Cells always print their value.`,
      span: 12,
      body: (
        <ul class="ui-swatch-grid">
          {t.chart.sequential.map((c, i) => (
            <Swatch
              chip={swatchClass('seq', i + 1)}
              name={`seq-${i + 1}`}
              value={c}
              ratio={`${ratio(c, t.color.bg)} on card`}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-type-scale',
      title: 'Type scale',
      description: 'System fonts only. Size, line height, weight and tracking travel together.',
      span: 8,
      body: (
        <ul class="ui-specimen-list">
          {TYPE_STYLE_NAMES.map((n) => {
            const s = t.type[n];
            return (
              <li class="ui-specimen">
                <span class="ui-specimen-meta">
                  {n} · {s.size} / {s.lineHeight} · weight {s.weight}
                  {s.tracking !== '0' ? ` · tracking ${s.tracking}` : ''}
                </span>
                <span class={`ui-specimen-sample ui-text-${n}`}>Every call on the record: 4,120 calls</span>
              </li>
            );
          })}
        </ul>
      ),
    },
    {
      id: 'foundation-font-sizes',
      title: 'Font sizes',
      description: 'The scale behind every text style (--font-size-*). Each step is shown at its size.',
      span: 4,
      body: (
        <ul class="ui-specimen-list">
          {FONT_SIZE_NAMES.map((n) => (
            <TokenRow
              name={`font-size-${n}`}
              value={`${t.fontSize[n]} (${rem(t.fontSize[n])})`}
              note={FONT_SIZE_USE[n]}
              sample={<span class={`ui-specimen-sample ui-font-size-sample-${n}`}>4,120 calls</span>}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-weights',
      title: 'Weights',
      description: 'Four standard weights (--weight-*). System fonts render in-between values inconsistently.',
      span: 4,
      body: (
        <ul class="ui-specimen-list">
          {(Object.keys(t.weight) as WeightName[]).map((n) => (
            <TokenRow
              name={`weight-${n}`}
              value={t.weight[n]}
              note={WEIGHT_USE[n]}
              sample={<span class={`ui-specimen-sample ui-weight-sample-${n}`}>Every call on the record</span>}
            />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-spacing',
      title: 'Spacing',
      description: 'Gaps and padding between blocks (--space-*).',
      span: 4,
      body: (
        <ul class="ui-specimen-list">
          {Object.entries(t.space).map(([k, v]) => (
            <li class="ui-specimen">
              <span class="ui-specimen-meta">
                space-{k} · {v}
              </span>
              <span class={`ui-space-sample ui-space-sample-${k}`} aria-hidden="true"></span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-radius',
      title: 'Radius scale',
      description: 'Six corner radii (--radius-*). Circles use 50%.',
      span: 4,
      body: (
        <div class="ui-shape-grid">
          {radii.map((r) => (
            <span class={`ui-shape-sample ${r.cls}`}>
              <span>
                {r.name} {r.value}
              </span>
              <span class="ui-specimen-note">{r.note}</span>
            </span>
          ))}
        </div>
      ),
    },
    {
      id: 'foundation-shadow',
      title: 'Shadow',
      description: 'Used sparingly; borders separate surfaces first.',
      span: 4,
      body: (
        <div class="ui-shape-grid">
          <span class="ui-shape-sample ui-shadow-sample-sm">shadow-sm</span>
          <span class="ui-shape-sample ui-shadow-sample-md">shadow-md</span>
          <span class="ui-shape-sample ui-shadow-sample-lg">shadow-lg</span>
        </div>
      ),
    },
    {
      id: 'foundation-motion',
      title: 'Motion',
      description: 'Durations and easing (--motion-*). Applied only when the reader has not asked for reduced motion.',
      span: 6,
      body: (
        <ul class="ui-specimen-list">
          {(Object.keys(t.motion) as Array<keyof MotionTokens>).map((n) => (
            <TokenRow name={`motion-${n}`} value={t.motion[n]} note={MOTION_USE[n]} />
          ))}
        </ul>
      ),
    },
    {
      id: 'foundation-layers',
      title: 'Layers',
      description: 'Stacking order (--layer-*). No other z-index value is allowed in the stylesheets.',
      span: 6,
      body: (
        <ul class="ui-specimen-list">
          {(Object.keys(t.layer) as Array<keyof LayerTokens>).map((n) => (
            <TokenRow name={`layer-${n}`} value={t.layer[n]} note={LAYER_USE[n]} />
          ))}
        </ul>
      ),
    },
  ];
}

function Foundations(props: { mode: Mode }) {
  const blocks = foundationBlocks(props.mode);
  return (
    <section aria-labelledby="foundations">
      <SectionHeader
        id="foundations"
        title="Foundations"
        description={`Tokens of the ${props.mode === 'dark' ? 'dark' : 'audit (light)'} mode. Ratios are measured with the WCAG 2.2 formula on this mode's surfaces.`}
      />
      <OnThisPage label="Foundations on this page" blocks={blocks} />
      <DashboardGrid label="Foundations">
        {blocks.map((b) => (
          <BlockCard block={b} />
        ))}
      </DashboardGrid>
    </section>
  );
}

const BUTTON_VARIANTS: ButtonVariant[] = [
  'primary',
  'default',
  'secondary',
  'outline',
  'ghost',
  'link',
  'approve',
  'reject',
  'gradient',
];

/** A component specimen: title, usage note and the rendered component; its id comes from the title. */
const specimen = (title: string, description: string, body: Child, span?: Block['span']): Block => ({
  id: `component-${slug(title)}`,
  title,
  description,
  body,
  ...(span ? { span } : {}),
});

const COMPONENT_BLOCKS: Block[] = [
  specimen(
    'Button',
    'One primary action per page. Approve and reject only on the approval screen, gradient only on the landing page.',
    <div class="badge-row">
      {BUTTON_VARIANTS.map((v) => (
        <Button type="button" variant={v}>
          {v}
        </Button>
      ))}
    </div>,
  ),
  specimen(
    'Badge and StatusBadge',
    'The word carries the meaning; tone and icon only repeat it.',
    <div class="badge-row">
      <Badge>neutral</Badge>
      <Badge tone="accent">Hash chained</Badge>
      <Badge tone="info" icon="eye-off">
        masked
      </Badge>
      <StatusBadge status="approved" />
      <StatusBadge status="pending" />
      <StatusBadge status="blocked" />
      <StatusBadge status="intact" />
    </div>,
  ),
  specimen(
    'Callout',
    'Errors use role=alert; hints are read in page order.',
    <>
      <Callout tone="info" title="Masked value">
        The IBAN is shown as [[IBAN_20c2]].
      </Callout>
      <Callout tone="ok" title="Chain intact">
        43 entries verified.
      </Callout>
      <Callout tone="warn" title="Classification needed">
        Unconfirmed operations are treated as critical.
      </Callout>
    </>,
  ),
  specimen(
    'DeltaBadge and Sparkline',
    'Change with sign, arrow and a sentence for screen readers.',
    <>
      <div class="badge-row">
        <DeltaBadge delta={formatDelta(4120, 3600)} />
        <DeltaBadge delta={formatDelta(75, 60)} positive="down" />
        <DeltaBadge delta={formatDelta(3, 3)} />
      </div>
      <Sparkline label="Example trend of tool calls" values={[12, 18, 15, 22, 26, 24, 31, 35, 33, 38]} />
    </>,
  ),
  specimen(
    'Meter',
    'A value against a limit; warns from 80 percent and prints the numbers.',
    <>
      <Meter label="Rate limit" value={84} max={100} valueText="84 of 100 calls per minute" />
      <Meter label="Result cap" value={120} max={500} />
    </>,
  ),
  specimen(
    'BarChart',
    'Grouped or stacked bars with a legend and a data table alternative.',
    <BarChart
      title="Approvals per weekday (example)"
      labels={['Mon', 'Tue', 'Wed', 'Thu', 'Fri']}
      stacked
      series={[
        { name: 'Approved', values: [5, 8, 6, 9, 4] },
        { name: 'Rejected', values: [1, 0, 2, 1, 1] },
      ]}
    />,
  ),
  specimen(
    'DataTable',
    'Card with a captioned table; numbers right-aligned and tabular.',
    <DataTable level={3} caption="Example tools" columns={['Tool', 'Classification', { label: 'Calls', align: 'end' }]}>
      <tr>
        <td>
          <code>orders_list</code>
        </td>
        <td>
          <StatusBadge status="read" tone="neutral" />
        </td>
        <td class="ui-align-end">1,690</td>
      </tr>
      <tr>
        <td>
          <code>vendor_propose_bank_change</code>
        </td>
        <td>
          <StatusBadge status="write" tone="warn" />
        </td>
        <td class="ui-align-end">288</td>
      </tr>
    </DataTable>,
  ),
  specimen(
    'Card',
    'The surface for every block: header, body, optional footer.',
    <Card as="div">
      <CardHeader level={3} title="Endpoint" description="Example card" />
      <CardBody>
        <p>Cards hold one topic each. Borders are drawn once.</p>
      </CardBody>
      <CardFooter>
        <ButtonLink href="#components" variant="link" iconRight="arrow-right">
          Back to components
        </ButtonLink>
      </CardFooter>
    </Card>,
  ),
  specimen(
    'TabNav',
    'Links between pages of one area, with aria-current; not an ARIA tablist.',
    <TabNav
      label="Example sections"
      items={[
        { label: 'Example dashboard', href: '#dashboard', current: true },
        { label: 'Foundations', href: '#foundations' },
        { label: 'Components', href: '#components', count: 12 },
      ]}
    />,
  ),
  specimen(
    'EmptyState',
    'Says what is missing and what makes it appear.',
    <EmptyState icon="file-text" title="No entries yet" text="Entries appear after the first call." />,
  ),
];

function Components() {
  return (
    <section aria-labelledby="components">
      <SectionHeader
        id="components"
        title="Components"
        description="Server-rendered, CSP-safe, imported from @legacy-bridge/ui-kit. The dashboard above shows the metric card, segmented control, line, donut and bar list charts, ranked table, facet filter and activity feed."
      />
      <OnThisPage label="Components on this page" blocks={COMPONENT_BLOCKS} />
      <DashboardGrid label="Components">
        {COMPONENT_BLOCKS.map((b) => (
          <BlockCard block={b} />
        ))}
      </DashboardGrid>
    </section>
  );
}

const PRINCIPLES: Array<{ rule: string; detail: string }> = [
  {
    rule: 'Colour is for data and status only.',
    detail: 'Charts, deltas and status badges carry colour; nothing else.',
  },
  { rule: 'Every status has a word.', detail: 'Tone and icon repeat the word; they never replace it.' },
  { rule: 'The chrome stays monochrome.', detail: 'Surfaces, borders, navigation and text are greys.' },
  { rule: 'There is one accent.', detail: 'It marks links, the current item and the primary action.' },
  { rule: 'Numbers are tabular.', detail: 'Figures use tabular digits and align right, so columns line up.' },
];

function Principles() {
  return (
    <Card id="principles" class="ui-anchor-target">
      <CardHeader title="Principles" description="Five rules every screen follows. Details in docs/design-system.md." />
      <CardBody>
        <ol class="ui-principles">
          {PRINCIPLES.map((p) => (
            <li>
              <strong>{p.rule}</strong> {p.detail}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

export function DesignSystemPage(props: { query: DesignSystemQuery }) {
  const q = props.query;
  return (
    <html lang="en" data-mode={q.mode}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          name="description"
          content="The Legacy Bridge design system: an example dashboard, tokens with measured contrast and the component gallery."
        />
        <title>Design system · Legacy Bridge</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body>
        <AppShell
          brand={{ name: 'Legacy Bridge', href: '/' }}
          nav={[
            {
              label: 'Design system',
              items: [
                { label: 'Principles', href: '#principles', icon: 'list-checks' },
                { label: 'Example dashboard', href: '#dashboard', icon: 'layout-dashboard' },
                { label: 'Foundations', href: '#foundations', icon: 'square' },
                { label: 'Components', href: '#components', icon: 'workflow' },
              ],
            },
            {
              label: 'Product',
              items: [
                { label: 'Home', href: '/', icon: 'shield-check' },
                { label: 'Sign in', href: '/login', icon: 'key-round' },
              ],
            },
          ]}
          context="Design system"
          actions={
            <SegmentedControl
              label="Colour mode"
              items={MODES.map((m) => ({
                label: m === 'dark' ? 'Dark' : 'Light',
                href: selfHref(q, { mode: m }),
                current: m === q.mode,
              }))}
            />
          }
          footer={
            <p>
              Works with SAP systems; not affiliated with SAP SE. References and rules: docs/design-system.md in the
              repository.
            </p>
          }
        >
          <PageHeader
            eyebrow={<Badge tone="accent">Read-only showcase</Badge>}
            title="Design system"
            description="One design system for the console, the approval screen, the auditor view and the apps. Colour is for data and status only; the chrome stays monochrome."
          />
          <Callout tone="info" title="Example data">
            Every number, name and event on this page is invented example data. The page reads no audit log, approval or
            session, and personal values appear only as placeholders such as [[IBAN_20c2]].
          </Callout>
          <Principles />
          <ExampleDashboard q={q} />
          <Foundations mode={q.mode} />
          <Components />
        </AppShell>
      </body>
    </html>
  );
}
