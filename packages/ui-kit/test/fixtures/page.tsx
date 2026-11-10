/** @jsxImportSource hono/jsx */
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
  CardHeader,
  CheckboxGroup,
  CodeBlock,
  DashboardCell,
  DashboardGrid,
  DataTable,
  DonutChart,
  DownloadLink,
  EmptyState,
  FacetFilter,
  FeatureGrid,
  Field,
  Hero,
  KeyValue,
  LineChart,
  Meter,
  MetricCard,
  MetricGrid,
  PageHeader,
  RankedTable,
  SearchField,
  SectionHeader,
  SegmentedControl,
  SiteNav,
  StatCard,
  StatGrid,
  StatusBadge,
  Steps,
  TabNav,
  formatDelta,
} from '../../src/index.ts';

/** A console page built only from the design system, with invented test data. */
export function dashboardPage(mode: 'audit' | 'dark' = 'audit'): string {
  const page = (
    <html lang="en" data-mode={mode}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Projects - Legacy Bridge</title>
      </head>
      <body>
        <AppShell
          brand={{ name: 'Legacy Bridge', href: '/' }}
          nav={[
            {
              items: [
                { label: 'Projects', href: '/projects', icon: 'folder-kanban', current: true },
                { label: 'Approvals', href: '/approvals', icon: 'list-checks', badge: 2 },
              ],
            },
            { label: 'Audit', items: [{ label: 'Audit log', href: '/audit', icon: 'scroll-text' }] },
          ]}
          user={{
            name: 'Bob Example',
            role: 'Integration engineer',
            signOut: <Button variant="ghost">Sign out</Button>,
          }}
          context="Projects"
          search={<SearchField action="/audit/search" name="q" label="Search document number" />}
        >
          <PageHeader
            eyebrow="Console"
            title="Projects"
            description="Upload an interface description. Get a guarded, audited MCP endpoint."
            breadcrumb={[{ label: 'Home', href: '/' }, { label: 'Projects' }]}
            actions={
              <ButtonLink href="/projects/new" variant="primary" icon="upload">
                Upload description
              </ButtonLink>
            }
          />
          <TabNav
            label="Project sections"
            items={[
              { label: 'Overview', href: '/projects/inforecord', current: true },
              { label: 'Build flow', href: '/projects/inforecord/flow' },
              { label: 'Data map', href: '/projects/inforecord/data-map', count: 4 },
            ]}
          />
          <StatGrid label="Key figures">
            <StatCard label="Tools" value="6" hint="2 write tools" icon="workflow" />
            <StatCard label="Open approvals" value="2" hint="waiting for a second person" icon="clock" tone="warn" />
            <StatCard label="Audit chain" value="intact" hint="checked 2 minutes ago" icon="shield-check" tone="ok" />
          </StatGrid>
          <Callout tone="warn" title="Classification needed">
            Two operations are not classified yet. They are treated as critical.
          </Callout>
          <Callout tone="bad" title="Upload refused">
            The file is not an OData $metadata document.
          </Callout>
          <DataTable
            title="Audit log"
            description="Every call on the record."
            badge={<Badge tone="accent">Hash chained</Badge>}
            caption="Latest audit log entries"
            columns={['Time', 'Tool', 'Status', { label: 'Actions', hidden: true, align: 'end' }]}
            footer={
              <ButtonLink href="/audit" variant="link" iconRight="arrow-right">
                View all
              </ButtonLink>
            }
          >
            <tr>
              <td>2026-11-07 10:00</td>
              <td>
                <code>inforecord_update_price</code>
              </td>
              <td>
                <StatusBadge status="approved" />
              </td>
              <td class="ui-align-end">
                <DownloadLink href="/audit/case/1.json" label="case 1" />
              </td>
            </tr>
          </DataTable>
          <DataTable
            title="Invoices"
            caption="Invoices"
            columns={['Number', 'Status']}
            empty={<EmptyState icon="file-text" title="No entries yet" text="Entries appear after the first call." />}
          />
          <Card>
            <CardHeader title="Endpoint" description="Local on 127.0.0.1" />
            <CardBody>
              <KeyValue
                items={[
                  { key: 'URL', value: 'http://127.0.0.1:4700/mcp', mono: true },
                  { key: 'Status', value: <StatusBadge status="running" /> },
                ]}
              />
              <CodeBlock label="Kiro MCP configuration" id="cfg" code={'{ "url": "http://127.0.0.1:4700/mcp" }'} copy />
              <form method="post" action="/projects/inforecord/tokens">
                <Field id="reason" label="Reason" name="reason" hint="Shown in the audit log" />
                <CheckboxGroup
                  legend="Scopes"
                  name="scope"
                  options={[
                    { value: 'read', label: 'Read', checked: true },
                    { value: 'write', label: 'Write' },
                  ]}
                />
                <Button variant="primary" icon="key-round">
                  Issue token
                </Button>
              </form>
            </CardBody>
          </Card>
        </AppShell>
      </body>
    </html>
  );
  return `<!doctype html>${String(page)}`;
}

/** Landing page built from the marketing components. */
export function landingPage(): string {
  const page = (
    <html lang="en" data-mode="dark">
      <head>
        <title>Legacy Bridge</title>
      </head>
      <body>
        <SiteNav
          brand={{ name: 'Legacy Bridge', href: '/' }}
          links={[
            { label: 'How it works', href: '#how' },
            { label: 'Audit log', href: '#audit' },
          ]}
          signIn={{ label: 'Sign in', href: '/login' }}
          cta={{ label: 'Open console', href: '/projects' }}
        />
        <main id="content">
          <Hero
            announcement={{ label: 'Kiroween 2026 build', href: '#how', linkLabel: 'See how' }}
            title="Any legacy interface."
            titleAccent="One command."
            text="Every call on the record."
            cta={{ label: 'Open console', href: '/projects' }}
            secondary={{ label: 'Read the docs', href: '/docs' }}
            preview={<p>Preview of the console</p>}
          />
          <FeatureGrid
            id="features"
            title="What you get"
            items={[
              { icon: 'shield-check', title: 'Gatekeeper', text: 'Default deny.' },
              { icon: 'scroll-text', title: 'Audit log', text: 'Hash chained.' },
            ]}
          />
          <Steps
            id="how"
            title="How it works"
            items={[
              { title: 'Drop a description', text: 'OData, SOAP, RFC or COBOL.' },
              { title: 'Approve writes', text: 'A second person decides.' },
            ]}
          />
        </main>
      </body>
    </html>
  );
  return `<!doctype html>${String(page)}`;
}

const DAYS = Array.from({ length: 15 }, (_, i) => `Nov ${i + 1}`);
const ALLOWED = [120, 150, 180, 170, 220, 260, 240, 300, 340, 310, 290, 330, 360, 350, 380];
const BLOCKED = [4, 6, 3, 8, 5, 9, 4, 7, 6, 5, 3, 4, 6, 2, 3];

/** Every dashboard component on one console page, with invented test data. */
export function dashboardKitPage(mode: 'audit' | 'dark' = 'audit'): string {
  const page = (
    <html lang="en" data-mode={mode}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Overview - Legacy Bridge</title>
      </head>
      <body>
        <AppShell
          brand={{ name: 'Legacy Bridge', href: '/' }}
          nav={[{ items: [{ label: 'Overview', href: '/overview', icon: 'layout-dashboard', current: true }] }]}
          context="Overview"
        >
          <PageHeader
            title="Overview"
            description="Calls, approvals and blocked actions across all projects."
            actions={
              <SegmentedControl
                label="Time range"
                items={[
                  { label: '24h', href: '?range=24h' },
                  { label: '7d', href: '?range=7d' },
                  { label: '30d', href: '?range=30d', current: true },
                  { label: 'All time', href: '?range=all' },
                ]}
              />
            }
          />
          <MetricGrid label="Key figures">
            <MetricCard
              label="Tool calls"
              value="4.1K"
              delta={formatDelta(4120, 3600)}
              hint="last 30 days"
              sparkline={ALLOWED}
              href="/audit"
            />
            <MetricCard
              label="Blocked calls"
              value="75"
              delta={formatDelta(75, 60)}
              positive="down"
              sparkline={BLOCKED}
            />
            <MetricCard label="Open approvals" value="3" delta={formatDelta(3, 3)} icon="clock" />
            <MetricCard label="Personal values masked" value="98.6" unit="%" delta={formatDelta(98.6, 97.9)} />
          </MetricGrid>
          <SectionHeader title="Usage" description="Every call on the record." />
          <DashboardGrid label="Usage">
            <DashboardCell span={8}>
              <Card>
                <CardHeader title="Tool calls per day" description="Allowed and blocked" />
                <CardBody>
                  <LineChart
                    title="Tool calls per day"
                    labels={DAYS}
                    variant="area"
                    series={[
                      { name: 'Allowed', values: ALLOWED },
                      { name: 'Blocked', values: BLOCKED },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={4}>
              <Card>
                <CardHeader title="Calls by system" />
                <CardBody>
                  <DonutChart
                    title="Calls by system"
                    centerValue="4.1K"
                    centerLabel="calls"
                    items={[
                      { label: 'SAP mock', value: 2400 },
                      { label: 'Parcel Tracking mock', value: 1100 },
                      { label: 'COBOL batch', value: 620 },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={6}>
              <Card>
                <CardHeader title="Calls by tool" />
                <CardBody>
                  <BarList
                    label="Calls by tool"
                    items={[
                      { label: 'inforecord_read', value: 2100, href: '/tools/inforecord_read' },
                      { label: 'po_create', value: 820 },
                      { label: 'payee_verify', value: 410 },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={6}>
              <Card>
                <CardHeader title="Approvals per weekday" />
                <CardBody>
                  <BarChart
                    title="Approvals per weekday"
                    labels={['Mon', 'Tue', 'Wed', 'Thu', 'Fri']}
                    stacked
                    series={[
                      { name: 'Approved', values: [5, 8, 6, 9, 4] },
                      { name: 'Rejected', values: [1, 0, 2, 1, 1] },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={6}>
              <Card>
                <CardHeader title="Most active agents" />
                <CardBody>
                  <RankedTable
                    caption="Most active agents"
                    captionHidden
                    nameLabel="Agent"
                    columns={[{ label: 'Calls' }, { label: 'Blocked' }]}
                    deltaLabel="Change"
                    rows={[
                      {
                        name: 'Procurement agent',
                        href: '/agents/procurement',
                        values: [2300, 41],
                        delta: formatDelta(2300, 2000),
                      },
                      { name: 'Payroll agent', values: [1200, 30], delta: formatDelta(1200, 1300) },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={3}>
              <Card>
                <CardHeader title="Limits" />
                <CardBody>
                  <Meter label="Rate limit" value={84} max={100} valueText="84 of 100 calls per minute" />
                  <Meter label="Result cap" value={120} max={500} />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={3}>
              <Card>
                <CardHeader title="Filter" />
                <CardBody>
                  <FacetFilter
                    title="Category"
                    items={[
                      { label: 'Reads', value: 'read', count: 3900, href: '?category=read', selected: true },
                      { label: 'Writes', value: 'write', count: 145, href: '?category=write' },
                      { label: 'Reveals', value: 'reveal', count: 12, href: '?category=reveal' },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
            <DashboardCell span={12}>
              <Card>
                <CardHeader title="Recent activity" />
                <CardBody>
                  <ActivityFeed
                    label="Recent activity"
                    events={[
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
                      {
                        id: 'evt_2',
                        action: 'tool.blocked',
                        occurredAt: '2026-11-07T09:58:00Z',
                        occurredAtText: '09:58 UTC',
                        actor: { type: 'agent', id: 'procurement-agent' },
                        targets: [{ type: 'tool', id: 'po_create' }],
                        status: 'blocked',
                      },
                    ]}
                  />
                </CardBody>
              </Card>
            </DashboardCell>
          </DashboardGrid>
        </AppShell>
      </body>
    </html>
  );
  return `<!doctype html>${String(page)}`;
}
