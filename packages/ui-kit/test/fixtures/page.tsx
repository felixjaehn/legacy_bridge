/** @jsxImportSource hono/jsx */
import {
  AppShell,
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardHeader,
  CheckboxGroup,
  CodeBlock,
  DataTable,
  DownloadLink,
  EmptyState,
  FeatureGrid,
  Field,
  Hero,
  KeyValue,
  PageHeader,
  SearchField,
  SiteNav,
  StatCard,
  StatGrid,
  StatusBadge,
  Steps,
  TabNav,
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
