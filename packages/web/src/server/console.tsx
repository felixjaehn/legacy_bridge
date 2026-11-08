/** @jsxImportSource hono/jsx */
/**
 * Console (/projects): upload a legacy description, review what the generator understood, confirm what needs a
 * human, and host the guarded MCP endpoint at /mcp/<project>. One project per system, each with its own state
 * directory. Reuses the generator assistant's components; runs on 127.0.0.1 only (see docs/hosted-console.md).
 */
import { randomUUID } from 'node:crypto';
import { AuditLog } from '@legacy-bridge/audit-log';
import {
  buildDataMap,
  confirmField,
  confirmOperation,
  fieldReviewRows,
  readConfirmations,
  readProposal,
  renderDerived,
  reviewRows,
  type DataMap,
  type DataMapProbe,
  type FieldReviewRow,
  type ReviewRow,
} from '@legacy-bridge/generator';
import { PolicyEngine, probePermits, type Approval, type RateLimitOptions } from '@legacy-bridge/gatekeeper';
import {
  CLASSIFICATIONS,
  DATA_CATEGORIES,
  SENSITIVITIES,
  type Classification,
  type DataCategory,
  type BridgeIR,
  type Sensitivity,
} from '@legacy-bridge/ir';
import {
  HostRegistry,
  BridgeEnvironment,
  issueProjectToken,
  loadTarget,
  prepareTarget,
  projectAudience,
  type HostedEndpoint,
} from '@legacy-bridge/runtime';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  CardBody,
  CardHeader,
  CheckboxGroup,
  CodeBlock,
  DataTable,
  EmptyState,
  Icon,
  KeyValue,
  PageHeader,
  StatCard,
  StatGrid,
  StatusBadge,
  TabNav,
  Table,
  TrafficLight,
  type Column,
  type Crumb,
  type IconName,
} from '@legacy-bridge/ui-kit';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Child } from 'hono/jsx';
import type { JSX } from 'hono/jsx/jsx-runtime';
import { IrSummary, OperationRow, StopwatchView, stopwatchFor, type Stopwatch } from './assistant.tsx';
import { buildCases, chainStatus, readChain, type AuditCase, type ChainStatus } from './audit.ts';
import { ChainBanner } from './audit-pages.tsx';
import {
  STATUS_TEXT,
  flowStages,
  flowStatusJson,
  readFlow,
  stagesDone,
  type FlowStage,
  type FlowState,
  type FlowStatus,
  type StageId,
  STAGE_IDS,
} from './flow.ts';
import { correctionsFromForm, decideApproval } from './decide.ts';
import { ApprovalPage, Layout, NotFoundPage } from './pages.tsx';
import { ConsoleError, ProjectStore, type ProjectRecord } from './projects.ts';
import { approvalLookup, protectCorrections } from './sensitive.ts';
import {
  CONSOLE_EXTENSIONS,
  DEFAULT_MAX_UPLOAD_BYTES,
  DEFAULT_TARGET_HOSTS,
  decodeUpload,
  validateTargetSettings,
  validateUpload,
} from './upload.ts';
import type { DemoUser } from './users.ts';
import { approvalView } from './view.ts';

export interface ConsoleOptions {
  /** Console root: projects live in `<root>/projects/<id>/`. */
  root: string;
  /** Upload limit in bytes. Default 2 MiB. */
  maxUploadBytes?: number;
  /** Hosts a target base URL may point to. Default localhost only. */
  allowedTargetHosts?: string[];
  /** Adapter settings merged over bridge.config.json when an endpoint starts (tests pass an in-process fetch). */
  adapterOverrides?: (ir: BridgeIR) => Record<string, unknown> | undefined;
  /** Registry of hosted endpoints; pass one to close it on shutdown. Default: a new registry. */
  hosts?: HostRegistry;
  /** Rate limit per principal and tool of hosted endpoints (default as for `bridge serve`). */
  rateLimit?: RateLimitOptions | false;
}

type Status = 200 | 400 | 403 | 404 | 409 | 500;

export interface ConsoleDeps {
  signedIn: (c: Context) => { user: DemoUser; session: { csrf: string } } | undefined;
  csrfOk: (c: Context, s: { session: { csrf: string } }, token: unknown) => boolean;
  page: (c: Context, el: JSX.Element, status?: Status) => Response | Promise<Response>;
  toLogin: (c: Context) => Response;
  hosts: HostRegistry;
}

type Signed = NonNullable<ReturnType<ConsoleDeps['signedIn']>>;

const APPROVAL_ID_RE = /^[0-9a-f-]{36}$/;
const starterGroups = (id: string) => [`${id}-readers`, `${id}-writers`];
const tokenVar = (id: string) => `BRIDGE_TOKEN_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
const isApprover = (u: DemoUser) => u.roles.includes('approver');
const mayUpload = (u: DemoUser) => u.roles.includes('approver') || u.roles.includes('requester');

/** MCP client configuration (Kiro and other clients that speak Streamable HTTP) with a token placeholder. */
export function clientConfig(id: string, url: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [`bridge-${id}`]: { url, headers: { Authorization: `Bearer \${${tokenVar(id)}}` } },
      },
    },
    null,
    2,
  );
}

type Tab = 'overview' | 'flow' | 'data-map' | 'host' | 'audit';

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  flow: 'Build flow',
  'data-map': 'Data map',
  host: 'Host',
  audit: 'Audit',
};

/** Project tabs. The audit tab is for auditors, so others do not get a link they cannot follow. */
function ProjectTabs(props: { id: string; current: Tab; user: DemoUser }) {
  const base = `/projects/${props.id}`;
  const all: Array<[Tab, string, IconName]> = [
    ['overview', base, 'layout-dashboard'],
    ['flow', `${base}/flow`, 'workflow'],
    ['data-map', `${base}/data-map`, 'database'],
    ['host', `${base}/host`, 'server'],
    ['audit', `${base}/audit`, 'scroll-text'],
  ];
  return (
    <TabNav
      label="Project"
      items={all
        .filter(([k]) => k !== 'audit' || props.user.roles.includes('auditor'))
        .map(([k, href, icon]) => ({
          label: TAB_LABEL[k],
          href,
          icon,
          ...(k === props.current ? { current: true } : {}),
        }))}
    />
  );
}

const KIND_SHORT: Record<string, string> = { odata: 'OData', soap: 'SOAP', rfc: 'RFC', copybook: 'Copybook' };
const kindLabel = (kind: string) => KIND_SHORT[kind] ?? kind;

const crumbsFor = (p: ProjectRecord, tab: Tab): Crumb[] =>
  tab === 'overview'
    ? [{ label: 'Projects', href: '/projects' }, { label: p.name }]
    : [
        { label: 'Projects', href: '/projects' },
        { label: p.name, href: `/projects/${p.id}` },
        { label: TAB_LABEL[tab] },
      ];

const endpointBadge = (running: boolean) => <StatusBadge status={running ? 'running' : 'stopped'} />;

/** Frame of every project page: breadcrumb, header with the source type, the project tabs. */
function ProjectFrame(props: {
  user: DemoUser;
  csrf: string;
  project: ProjectRecord;
  tab: Tab;
  description: Child;
  meta?: Child;
  actions?: Child;
  scripts?: string[];
  children?: Child;
}) {
  const p = props.project;
  return (
    <Layout
      title={props.tab === 'overview' ? `Project · ${p.name}` : `${TAB_LABEL[props.tab]} · ${p.name}`}
      user={props.user}
      csrf={props.csrf}
      breadcrumbs={crumbsFor(p, props.tab)}
      {...(props.scripts ? { scripts: props.scripts } : {})}
    >
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="file-text">
            {kindLabel(p.kind)}
          </Badge>
        }
        title={p.name}
        description={props.description}
        meta={props.meta}
        actions={props.actions}
      />
      <ProjectTabs id={p.id} current={props.tab} user={props.user} />
      {props.children}
    </Layout>
  );
}

/** Result of a form post: errors are announced, notices are read as a status message. */
function Notice(props: { error?: string | undefined; notice?: string | undefined }) {
  return (
    <>
      {props.error ? (
        <Callout tone="bad" title="Not done">
          <p>{props.error}</p>
        </Callout>
      ) : (
        ''
      )}
      {props.notice ? (
        <div role="status">
          <Callout tone="ok" title="Done">
            <p>{props.notice}</p>
          </Callout>
        </div>
      ) : (
        ''
      )}
    </>
  );
}

/** Card with a titled header and a scrolling table, for tables whose heading is a link target. */
function TableCard(props: {
  title: string;
  titleId: string;
  caption: string;
  columns: Column[];
  id?: string;
  description?: Child;
  badge?: Child;
  empty?: Child;
  children?: Child;
}) {
  return (
    <section class="ui-card ui-table-card" aria-labelledby={props.titleId}>
      <CardHeader title={props.title} titleId={props.titleId} description={props.description} badge={props.badge} />
      {props.empty ? (
        <div class="ui-card-body">{props.empty}</div>
      ) : (
        <div class="ui-table-scroll">
          <Table caption={props.caption} captionHidden columns={props.columns} {...(props.id ? { id: props.id } : {})}>
            {props.children}
          </Table>
        </div>
      )}
    </section>
  );
}

const timeToMcp = (sw: Stopwatch) =>
  sw.seconds !== undefined ? `${sw.seconds.toFixed(1)} s` : sw.droppedAt ? 'running' : '-';

export interface ProjectSummary {
  project: ProjectRecord;
  operations: number;
  unconfirmedOperations: number;
  unconfirmedFields: number;
  running: boolean;
  sw: Stopwatch;
  /** Build flow stages done (of `total`). */
  flow: { done: number; total: number };
}

export function ProjectsPage(props: { user: DemoUser; csrf: string; projects: ProjectSummary[] }) {
  const xs = props.projects;
  const running = xs.filter((x) => x.running).length;
  const open = xs.reduce((n, x) => n + x.unconfirmedOperations + x.unconfirmedFields, 0);
  const newButton = mayUpload(props.user) ? (
    <ButtonLink href="/projects/new" variant="primary" icon="upload">
      New project
    </ButtonLink>
  ) : (
    ''
  );
  return (
    <Layout title="Projects" user={props.user} csrf={props.csrf}>
      <PageHeader
        title="Projects"
        description="Upload an interface description. Get a guarded, audited MCP endpoint."
        actions={newButton}
      />
      <p class="lead">
        One project per legacy system. Upload its description, confirm what the generator could not decide, then host a
        guarded MCP endpoint. Every call passes the Gatekeeper, the PII guard and the audit log.
      </p>
      <StatGrid label="Project figures">
        <StatCard label="Projects" value={String(xs.length)} hint="one per legacy system" icon="folder-kanban" />
        <StatCard
          label="Running endpoints"
          value={String(running)}
          hint={running ? 'accepting calls with personal tokens' : 'no endpoint accepts calls'}
          icon="server"
          tone={running ? 'ok' : 'neutral'}
        />
        <StatCard
          label="Open confirmations"
          value={String(open)}
          hint={open ? 'operations and fields waiting for a person' : 'nothing waits for a person'}
          icon="list-checks"
          tone={open ? 'warn' : 'ok'}
        />
      </StatGrid>
      <DataTable
        title="All projects"
        caption="Projects"
        description="Unconfirmed operations count as critical and unconfirmed fields as personal until a person decides."
        id="projects"
        columns={[
          'Project',
          'Source',
          { label: 'Operations', align: 'end' },
          'Needs a human',
          'Build flow',
          'Endpoint',
          { label: 'time-to-MCP', align: 'end' },
        ]}
        {...(xs.length
          ? {}
          : {
              empty: (
                <EmptyState
                  icon="upload"
                  title="No projects yet."
                  text="Upload an OData $metadata, WSDL, RFC signature or COBOL copybook to create the first one."
                  action={newButton}
                />
              ),
            })}
      >
        {xs.map((x) => (
          <tr data-project={x.project.id}>
            <td>
              <a class="cell-main" href={`/projects/${x.project.id}`}>
                {x.project.name}
              </a>
              <span class="cell-sub mono">{x.project.id}</span>
            </td>
            <td>
              <Badge tone="neutral">{kindLabel(x.project.kind)}</Badge>
            </td>
            <td class="ui-align-end">{x.operations}</td>
            <td>
              <span class="badge-row">
                <Badge tone={x.unconfirmedOperations ? 'warn' : 'ok'}>
                  {x.unconfirmedOperations} operation{x.unconfirmedOperations === 1 ? '' : 's'}
                </Badge>
                <Badge tone={x.unconfirmedFields ? 'warn' : 'ok'}>
                  {x.unconfirmedFields} field{x.unconfirmedFields === 1 ? '' : 's'}
                </Badge>
              </span>
            </td>
            <td data-flow-done={String(x.flow.done)}>
              <a href={`/projects/${x.project.id}/flow`}>
                {x.flow.done} of {x.flow.total} stages done
                <span class="visually-hidden"> for {x.project.name}</span>
              </a>
              <span class="progress" aria-hidden="true">
                <span class={`progress-bar progress-${Math.round((x.flow.done / x.flow.total) * 8)}`}></span>
              </span>
            </td>
            <td data-endpoint={x.running ? 'running' : 'stopped'}>{endpointBadge(x.running)}</td>
            <td class="ui-align-end mono">{timeToMcp(x.sw)}</td>
          </tr>
        ))}
      </DataTable>
    </Layout>
  );
}

const SUPPORTED: Array<{ kind: string; what: string; files: string }> = [
  { kind: 'OData', what: 'SAP OData V2/V4 $metadata', files: '.edmx, .xml' },
  { kind: 'SOAP', what: 'WSDL 1.1 with XSD', files: '.wsdl, .xsd' },
  { kind: 'RFC', what: 'RFC/BAPI signature', files: '.rfc.json' },
  { kind: 'Copybook', what: 'COBOL copybook', files: '.cpy, .cbl, .cob' },
];

export function NewProjectPage(props: { user: DemoUser; csrf: string; maxKiB: number; error?: string | undefined }) {
  return (
    <Layout
      title="New project"
      user={props.user}
      csrf={props.csrf}
      breadcrumbs={[{ label: 'Projects', href: '/projects' }, { label: 'New project' }]}
    >
      <PageHeader
        title="New project"
        description="Upload one interface description. Legacy Bridge parses it into the Bridge IR, proposes a classification for every operation and generates a guarded MCP server."
      />
      <Notice error={props.error} />
      <div class="split">
        <section class="ui-card" aria-labelledby="upload-heading">
          <CardHeader
            title="Interface description"
            titleId="upload-heading"
            description="The file is treated as data: it is parsed, never run."
          />
          <CardBody>
            <form method="post" action="/projects" enctype="multipart/form-data">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="ui-field dropzone">
                <label for="description">Legacy description</label>
                <span class="dropzone-icon" aria-hidden="true">
                  <Icon name="upload" size={20} />
                </span>
                <input
                  id="description"
                  type="file"
                  name="description"
                  required
                  accept={CONSOLE_EXTENSIONS.join(',')}
                  aria-describedby="description-hint"
                />
                <p class="hint" id="description-hint">
                  Choose a file or drop it on the field. OData $metadata (.edmx, .xml), WSDL (.wsdl, .xsd), RFC
                  signature (.rfc.json) or COBOL copybook (.cpy, .cbl, .cob), UTF-8 text, at most {props.maxKiB} KiB.
                </p>
              </div>
              <div class="ui-field">
                <label for="systemId">Project id (optional)</label>
                <input id="systemId" type="text" name="systemId" aria-describedby="systemId-hint" autocomplete="off" />
                <p class="hint" id="systemId-hint">
                  Lowercase letters, digits, "_" or "-". Default: derived from the description.
                </p>
              </div>
              <fieldset>
                <legend>Target system (optional)</legend>
                <div class="ui-field">
                  <label for="baseUrl">Target base URL</label>
                  <input id="baseUrl" type="url" name="baseUrl" aria-describedby="baseUrl-hint" autocomplete="off" />
                  <p class="hint" id="baseUrl-hint">
                    For example http://localhost:4710. Only allowed hosts are accepted. Never put credentials here.
                  </p>
                </div>
                <div class="ui-field">
                  <label for="servicePath">Service path (OData)</label>
                  <input id="servicePath" type="text" name="servicePath" autocomplete="off" />
                </div>
              </fieldset>
              <div class="ui-actions">
                <Button variant="primary" icon="upload">
                  Upload and generate
                </Button>
              </div>
            </form>
          </CardBody>
        </section>
        <div class="split-side">
          <section class="ui-card" aria-labelledby="supported-heading">
            <CardHeader title="Supported inputs" titleId="supported-heading" level={2} />
            <CardBody>
              <ul class="plain-list">
                {SUPPORTED.map((x) => (
                  <li>
                    <Badge tone="neutral">{x.kind}</Badge> {x.what} <span class="meta">({x.files})</span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </section>
          <Callout tone="info" title="Nothing is trusted by default">
            <p>
              Every operation stays <strong>critical</strong> until a person confirms its classification, and every
              inferred personal field stays masked until a person confirms it.
            </p>
          </Callout>
        </div>
      </div>
    </Layout>
  );
}

const sensitivityTone = (s: Sensitivity) => (s === 'secret' ? 'bad' : s === 'personal' ? 'warn' : 'neutral');
const classTone = (c: string) => (c === 'read' ? 'ok' : c === 'write' ? 'warn' : 'bad');

function FieldRow(props: { r: FieldReviewRow; i: number; id: string; csrf: string; canConfirm: boolean }) {
  const { r, i } = props;
  const p = r.proposal;
  const source = r.field.sensitivitySource ?? 'inferred';
  return (
    <tr data-field={`${r.operation.id} ${r.path}`}>
      <td>
        <code class="cell-main">{r.path}</code>
        <span class="cell-sub mono">{r.operation.toolName}</span>
      </td>
      <td>
        <Badge tone="neutral">{r.field.category ?? 'other'}</Badge>
      </td>
      <td>
        <Badge tone={sensitivityTone(r.effective)}>{r.effective}</Badge>
        <span class="cell-sub">
          {source}
          {source === 'inferred' && r.field.confidence !== undefined ? `, confidence ${r.field.confidence}` : ''}
        </span>
      </td>
      <td>
        {p ? (
          <>
            {p.category ?? '-'} / {p.sensitivity ?? '-'}
            {p.rationale ? (
              <p>
                <small>Agent rationale (untrusted text): {p.rationale}</small>
              </p>
            ) : (
              ''
            )}
          </>
        ) : (
          'no proposal'
        )}
      </td>
      <td>
        {props.canConfirm ? (
          <form method="post" action={`/projects/${props.id}/fields/confirm`} class="inline-form">
            <input type="hidden" name="csrf" value={props.csrf} />
            <input type="hidden" name="operation" value={r.operation.id} />
            <input type="hidden" name="path" value={r.path} />
            <span class="inline-field">
              <label for={`fld-${i}-cat`}>Category</label>
              <select id={`fld-${i}-cat`} name="category">
                <option value="">Keep</option>
                {DATA_CATEGORIES.map((c) => (
                  <option value={c}>{c}</option>
                ))}
              </select>
            </span>
            <span class="inline-field">
              <label for={`fld-${i}-sens`}>Sensitivity</label>
              <select id={`fld-${i}-sens`} name="sensitivity">
                <option value="">Keep</option>
                {SENSITIVITIES.map((s) => (
                  <option value={s}>{s}</option>
                ))}
              </select>
            </span>
            <Button size="sm" icon="check-circle">
              Confirm
            </Button>
          </form>
        ) : (
          <p>Only approvers can confirm.</p>
        )}
      </td>
    </tr>
  );
}

export function ProjectPage(props: {
  user: DemoUser;
  csrf: string;
  project: ProjectRecord;
  ir: BridgeIR;
  rows: ReviewRow[];
  fields: FieldReviewRow[];
  sw: Stopwatch;
  running: boolean;
  error?: string | undefined;
  notice?: string | undefined;
}) {
  const { ir, project } = props;
  const canConfirm = isApprover(props.user);
  const unconfirmed = props.rows.filter((r) => r.op.classificationSource === 'unknown').length;
  const count = (c: Classification) => props.rows.filter((r) => r.effective === c).length;
  const open = props.fields.filter((r) => r.needsReview).length;
  return (
    <ProjectFrame
      user={props.user}
      csrf={props.csrf}
      project={project}
      tab="overview"
      description={
        <>
          Uploaded by <strong>{project.updatedBy}</strong> at {project.updatedAt} UTC from{' '}
          <code>{project.sourceFile}</code>.
        </>
      }
      meta={
        <>
          <span class="meta-label">Endpoint</span> {endpointBadge(props.running)}
        </>
      }
    >
      <Notice error={props.error} notice={props.notice} />
      <StatGrid label="Project figures">
        <StatCard
          label="Operations"
          value={String(ir.operations.length)}
          hint={`${count('read')} read, ${count('write')} write, ${count('critical')} critical`}
          icon="list-checks"
        />
        <StatCard
          label="Unconfirmed operations"
          value={String(unconfirmed)}
          hint={unconfirmed ? 'treated as critical until confirmed' : 'every classification confirmed'}
          icon="shield-check"
          tone={unconfirmed ? 'warn' : 'ok'}
        />
        <StatCard
          label="Fields that need a human"
          value={String(open)}
          hint={open ? 'treated as at least personal' : 'nothing waits for a person'}
          icon="eye-off"
          tone={open ? 'warn' : 'ok'}
        />
        <StatCard
          label="time-to-MCP"
          value={timeToMcp(props.sw)}
          hint="from upload to the first audited call"
          icon="clock"
          tone={props.sw.seconds !== undefined ? 'ok' : 'neutral'}
        />
      </StatGrid>
      <div class="stopwatch-line">
        <StopwatchView sw={props.sw} startHint="start the endpoint on the Host page and make the first call." />
      </div>
      <section class="ui-card ir-card" aria-labelledby="ir-heading">
        <CardHeader
          title="Bridge IR"
          titleId="ir-heading"
          description="What the generator understood from the description."
        />
        <CardBody>
          <IrSummary ir={ir} rows={props.rows} />
        </CardBody>
      </section>
      <TableCard
        title="Operations"
        titleId="ops-heading"
        caption="Operations and their classification"
        id="operations"
        description="Read passes the Gatekeeper; write and critical wait for a second person. Confirm what the agent proposed or set it yourself."
        columns={['Tool', 'Effective', 'Agent proposal', 'Your decision']}
      >
        {props.rows.map((r) => (
          <OperationRow r={r} action={`/projects/${project.id}/confirm`} csrf={props.csrf} canConfirm={canConfirm} />
        ))}
      </TableCard>
      <TableCard
        title="Fields that need a human"
        titleId="fields-heading"
        caption="Fields waiting for confirmation"
        id="fields"
        badge={
          <Badge tone={open ? 'warn' : 'ok'} icon={open ? 'alert-triangle' : 'check-circle'}>
            {open} open
          </Badge>
        }
        description={
          <>
            Inferred fields that look personal or secret, or whose meaning is uncertain. Until a person confirms them
            they are treated as at least personal: the agent sees placeholders such as <code>[[PERSON_1a2b]]</code>.
          </>
        }
        columns={['Field', 'Category', 'Sensitivity', 'Agent proposal', 'Your decision']}
        {...(props.fields.length
          ? {}
          : {
              empty: (
                <EmptyState
                  icon="check-circle"
                  title="Nothing to confirm."
                  text="Every field was declared by the description or confirmed by a person."
                />
              ),
            })}
      >
        {props.fields.map((r, i) => (
          <FieldRow r={r} i={i} id={project.id} csrf={props.csrf} canConfirm={canConfirm} />
        ))}
      </TableCard>
    </ProjectFrame>
  );
}

const permitChips = (ps: Array<{ policy: string; principal: string }>, tone: 'info' | 'accent') =>
  ps.length ? (
    <span class="badge-row">
      {ps.map((p) => (
        <Badge tone={tone}>
          {p.policy} ({p.principal})
        </Badge>
      ))}
    </span>
  ) : (
    <span class="meta">-</span>
  );

const chips = (xs: string[], tone: 'neutral' | 'warn', mono = false) =>
  xs.length ? (
    <span class="badge-row">
      {xs.map((x) => (
        <Badge tone={tone} {...(mono ? { class: 'mono' } : {})}>
          {x}
        </Badge>
      ))}
    </span>
  ) : (
    <span class="meta">-</span>
  );

export function DataMapPage(props: { user: DemoUser; csrf: string; project: ProjectRecord; map: DataMap }) {
  const rows = props.map.rows;
  const sensitiveTools = rows.filter((r) => r.sensitiveFields.length).length;
  const unconfirmed = rows.reduce((n, r) => n + r.unconfirmedFields.length, 0);
  return (
    <ProjectFrame
      user={props.user}
      csrf={props.csrf}
      project={props.project}
      tab="data-map"
      description="Record of processing: which tool reads or writes which data categories, which fields are sensitive or still unconfirmed, and which Cedar policies permit the call."
    >
      <StatGrid label="Data map figures">
        <StatCard label="Tools" value={String(rows.length)} icon="list-checks" />
        <StatCard
          label="Tools with personal or secret data"
          value={String(sensitiveTools)}
          hint="results reach the agent as placeholders"
          icon="eye-off"
          tone={sensitiveTools ? 'warn' : 'ok'}
        />
        <StatCard
          label="Unconfirmed fields"
          value={String(unconfirmed)}
          hint="treated as at least personal"
          icon="alert-triangle"
          tone={unconfirmed ? 'warn' : 'ok'}
        />
      </StatGrid>
      <DataTable
        title="Tools and the data they touch"
        caption="Tools and the data they touch"
        description={
          <>
            "Clear values for" lists who receives personal or secret results in clear text (readSensitive); everyone
            else gets placeholders.
          </>
        }
        id="data-map"
        columns={[
          'Tool',
          'Class',
          'Data categories',
          'Sensitive fields',
          'Unconfirmed',
          'Permitted by',
          'Clear values for',
        ]}
      >
        {rows.map((r) => (
          <tr>
            <td>
              <code>{r.tool}</code>
            </td>
            <td>
              <Badge tone={classTone(r.classification)}>{r.classification}</Badge>
            </td>
            <td>{chips(r.categories, 'neutral')}</td>
            <td>{chips(r.sensitiveFields, 'warn', true)}</td>
            <td>{chips(r.unconfirmedFields, 'warn', true)}</td>
            <td>{permitChips(r.policies, 'info')}</td>
            <td>{permitChips(r.unmaskedBy, 'accent')}</td>
          </tr>
        ))}
      </DataTable>
    </ProjectFrame>
  );
}

/** A token as recorded in the project's audit log (never the token itself). */
export interface IssuedToken {
  at: string;
  label: string;
  principal: string;
  groups: string[];
  by: string;
}

/** Who sees which issued tokens: approvers and auditors see all of the project, everyone else only their own. */
export const seesAllTokens = (u: DemoUser) => u.roles.includes('approver') || u.roles.includes('auditor');

export function visibleTokens(user: DemoUser, all: IssuedToken[]): IssuedToken[] {
  return seesAllTokens(user) ? all : all.filter((t) => t.principal === user.id);
}

export function HostPage(props: {
  user: DemoUser;
  csrf: string;
  project: ProjectRecord;
  endpoint?: HostedEndpoint | undefined;
  url: string;
  sw: Stopwatch;
  writesKilled: boolean;
  pending: Approval[];
  issued?: IssuedToken[];
  token?: { value: string; principal: string; groups: string[] } | undefined;
  error?: string | undefined;
  notice?: string | undefined;
}) {
  const { project, endpoint } = props;
  const id = project.id;
  const canOperate = isApprover(props.user);
  const issued = props.issued ?? [];
  return (
    <ProjectFrame
      user={props.user}
      csrf={props.csrf}
      project={project}
      tab="host"
      description="Host the guarded MCP endpoint, hand out personal tokens and stop all writes with one switch."
      meta={
        <>
          <span class="meta-label">Endpoint</span> {endpointBadge(!!endpoint)}
          {props.writesKilled ? (
            <Badge tone="bad" icon="ban">
              writes blocked
            </Badge>
          ) : (
            ''
          )}
        </>
      }
    >
      <Notice error={props.error} notice={props.notice} />
      <div class="stopwatch-line">
        <StopwatchView sw={props.sw} startHint="start the endpoint below and make the first call." />
      </div>
      <div class="host-grid">
        <section class="ui-card" aria-labelledby="endpoint-heading">
          <CardHeader
            title="Endpoint"
            titleId="endpoint-heading"
            badge={
              <Badge tone="neutral" icon="server">
                Streamable HTTP
              </Badge>
            }
            actions={
              canOperate ? (
                <form method="post" action={`/projects/${id}/host/${endpoint ? 'stop' : 'start'}`}>
                  <input type="hidden" name="csrf" value={props.csrf} />
                  <Button variant={endpoint ? 'reject' : 'approve'} icon={endpoint ? 'square' : 'play'}>
                    {endpoint ? 'Stop endpoint' : 'Start endpoint'}
                  </Button>
                </form>
              ) : (
                ''
              )
            }
          />
          <CardBody>
            <p id="endpoint-status" data-endpoint={endpoint ? 'running' : 'stopped'}>
              {endpointBadge(!!endpoint)}{' '}
              {endpoint
                ? `since ${endpoint.startedAt} UTC, started by ${endpoint.startedBy}.`
                : 'Calls are refused until an approver starts it.'}
            </p>
            <KeyValue
              items={[
                { key: 'URL', value: <code id="endpoint-url">{props.url}</code> },
                {
                  key: 'Audience',
                  value: (
                    <>
                      <code>{projectAudience(id)}</code>{' '}
                      <span class="meta">(tokens for any other audience are refused)</span>
                    </>
                  ),
                },
              ]}
            />
            {canOperate ? '' : <p class="meta">Only approvers can start or stop the endpoint.</p>}
          </CardBody>
        </section>

        <section class="ui-card" aria-labelledby="client-heading">
          <CardHeader
            title="MCP client configuration"
            titleId="client-heading"
            description={
              <>
                Add this to your MCP client (for Kiro: <code>.kiro/settings/mcp.json</code>) and set{' '}
                <code>{tokenVar(id)}</code> to the token in your environment.
              </>
            }
          />
          <CardBody>
            <CodeBlock code={clientConfig(id, props.url)} label="mcp.json" id="client-config" copy />
          </CardBody>
        </section>
      </div>

      <section class="ui-card" aria-labelledby="token-heading">
        <CardHeader
          title="Access tokens"
          titleId="token-heading"
          description="Tokens are personal: every call is recorded under the person's id, and their writes must be approved by another person. Only the SHA-256 hash of a token is stored."
          badge={
            <Badge tone="neutral" icon="key-round">
              {issued.length} {seesAllTokens(props.user) ? 'issued' : 'yours'}
            </Badge>
          }
        />
        <CardBody>
          {props.token ? (
            <div role="status">
              <Callout tone="warn" title="Copy the token now">
                <p>
                  Token for <strong>{props.token.principal}</strong> ({props.token.groups.join(', ')}). It is shown once
                  and only its SHA-256 hash is stored.
                </p>
                <p class="token-field">
                  <label for="issued-token">Token</label>
                  <input
                    id="issued-token"
                    class="mono"
                    type="text"
                    readonly
                    value={props.token.value}
                    autocomplete="off"
                  />
                </p>
              </Callout>
            </div>
          ) : (
            ''
          )}
          {mayUpload(props.user) ? (
            <form method="post" action={`/projects/${id}/tokens`} class="token-form">
              <input type="hidden" name="csrf" value={props.csrf} />
              <p>
                The token works on behalf of you (<strong>{props.user.id}</strong>): every call is recorded under your
                id, and your writes must be approved by another person. Tokens are personal; each person gets their own.
              </p>
              <CheckboxGroup
                legend="Groups"
                name="groups"
                options={starterGroups(id).map((g, i) => ({
                  value: g,
                  label: g,
                  ...(i === 0 ? { checked: true } : {}),
                }))}
              />
              <div class="ui-field">
                <label for="label">Label (optional)</label>
                <input id="label" type="text" name="label" maxlength={60} autocomplete="off" />
              </div>
              <div class="ui-actions">
                <Button variant="primary" icon="key-round">
                  Issue token
                </Button>
              </div>
            </form>
          ) : (
            <p>Auditors do not get tokens: the audit view is read-only.</p>
          )}
        </CardBody>
        {issued.length ? (
          <div class="ui-table-scroll">
            <Table
              caption={
                seesAllTokens(props.user)
                  ? 'Issued tokens (from the audit log, newest first)'
                  : 'Your tokens (from the audit log, newest first)'
              }
              captionHidden
              id="issued-tokens"
              columns={['Created (UTC)', 'Label', 'For', 'Groups', 'Issued by', 'Status']}
            >
              {issued.map((t) => (
                <tr>
                  <td class="mono">{t.at}</td>
                  <td>{t.label}</td>
                  <td>{t.principal}</td>
                  <td>{chips(t.groups, 'neutral')}</td>
                  <td>{t.by}</td>
                  <td>
                    <StatusBadge status="active" />
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        ) : (
          ''
        )}
      </section>

      <TableCard
        title="Writes waiting for a second person"
        titleId="pending-heading"
        caption="Pending approvals"
        id="pending"
        columns={['Tool', 'Requested by', 'Created (UTC)', 'Status', { label: 'Review', align: 'end' }]}
        {...(props.pending.length
          ? {}
          : {
              empty: (
                <EmptyState
                  icon="check-circle"
                  title="No pending approvals."
                  text="When an agent asks for a write through this endpoint, it waits here for a second person."
                />
              ),
            })}
      >
        {props.pending.map((a) => (
          <tr>
            <td>
              <code>{a.tool}</code>
            </td>
            <td>{a.principal}</td>
            <td class="mono">{a.createdAt}</td>
            <td>
              <StatusBadge status="pending" />
            </td>
            <td class="ui-align-end">
              <ButtonLink href={`/projects/${id}/approve/${a.id}`} variant="outline" size="sm" iconRight="arrow-right">
                Review {a.tool}
              </ButtonLink>
            </td>
          </tr>
        ))}
      </TableCard>

      <section class="ui-card danger-zone" aria-labelledby="kill-heading">
        <CardHeader
          title="Kill switch"
          titleId="kill-heading"
          badge={
            <Badge tone="bad" icon="ban">
              Danger zone
            </Badge>
          }
          description="Blocks every write of this project at once. Reads keep working. Each switch is recorded in the audit log."
          actions={
            canOperate ? (
              <form method="post" action={`/projects/${id}/kill-switch`}>
                <input type="hidden" name="csrf" value={props.csrf} />
                <input type="hidden" name="writes" value={props.writesKilled ? 'release' : 'block'} />
                <Button variant={props.writesKilled ? 'default' : 'reject'} icon={props.writesKilled ? 'play' : 'ban'}>
                  {props.writesKilled ? 'Allow writes again' : 'Block all writes'}
                </Button>
              </form>
            ) : (
              ''
            )
          }
        />
        <CardBody>
          <p id="kill-status" data-writes-killed={props.writesKilled ? 'yes' : 'no'}>
            <StatusBadge
              status={props.writesKilled ? 'blocked' : 'allowed'}
              label={props.writesKilled ? 'writes blocked' : 'writes allowed'}
            />{' '}
            {props.writesKilled
              ? 'All writes of this project are blocked. Reads keep working.'
              : 'Writes are allowed (each one still waits for a second person).'}
          </p>
        </CardBody>
      </section>
    </ProjectFrame>
  );
}

export function ProjectAuditPage(props: {
  user: DemoUser;
  csrf: string;
  project: ProjectRecord;
  status: ChainStatus;
  cases: AuditCase[];
}) {
  return (
    <ProjectFrame
      user={props.user}
      csrf={props.csrf}
      project={props.project}
      tab="audit"
      description="This project's own hash-chained audit log. Read-only."
    >
      <ChainBanner status={props.status} jump={false} />
      <DataTable
        title="Cases"
        caption="Cases (newest first)"
        description="One case per correlation id: intent, decision and outcome of one action. Newest first, times in UTC."
        id="cases"
        badge={
          <Badge tone="neutral" icon="scroll-text">
            {props.cases.length} case{props.cases.length === 1 ? '' : 's'}
          </Badge>
        }
        columns={['Started (UTC)', 'Principal', 'Tools', 'Policies', 'Result']}
        {...(props.cases.length
          ? {}
          : {
              empty: (
                <EmptyState icon="scroll-text" title="No entries yet." text="The first call or event appears here." />
              ),
            })}
      >
        {props.cases.map((x) => (
          <tr data-correlation={x.correlationId}>
            <td>
              <span class="cell-main mono">{x.startedAt}</span>
              <span class="cell-sub mono">{x.correlationId}</span>
            </td>
            <td>{x.principal || '-'}</td>
            <td>
              {x.tools.length ? (
                chips(x.tools, 'neutral', true)
              ) : (
                <span class="mono">{x.entries.map((e) => String(e.data?.type ?? e.kind)).join(', ')}</span>
              )}
            </td>
            <td>{x.policies.length ? chips(x.policies, 'neutral') : <span class="meta">-</span>}</td>
            <td>
              <StatusBadge status={x.lastResult} />
            </td>
          </tr>
        ))}
      </DataTable>
    </ProjectFrame>
  );
}

const STATUS_TONE: Record<FlowStatus, 'ok' | 'warn' | 'neutral'> = {
  done: 'ok',
  'needs-human': 'warn',
  waiting: 'neutral',
  'not-started': 'neutral',
};

const listOr = (xs: string[], none: string) => (xs.length ? xs.join(', ') : none);

/** One stage: numbered step, status as text, what Legacy Bridge did there, the real artifact and where it is handled. */
function StageCard(props: {
  n: number;
  stage: FlowStage;
  title: string;
  did: string;
  link: { href: string; label: string };
  children?: Child;
}) {
  const { stage } = props;
  return (
    <li
      class="flow-stage"
      id={`stage-${stage.id}`}
      data-stage={stage.id}
      data-status={stage.status}
      data-title={props.title}
    >
      <span class="flow-num" aria-hidden="true">
        <span class="flow-num-text">{props.n}</span>
      </span>
      <div class="flow-body">
        <div class="flow-top">
          <h2>
            <span class="flow-step">Step {props.n} of 8</span>
            {props.title}
          </h2>
          <p class="flow-status">
            <span class="visually-hidden">Status: </span>
            <span class={`ui-badge ui-badge-${STATUS_TONE[stage.status]}`} data-flow-status>
              {STATUS_TEXT[stage.status]}
            </span>
          </p>
        </div>
        <p class="flow-did">{props.did}</p>
        {props.children}
        <p class="flow-link">
          <a href={props.link.href}>
            {props.link.label}
            <Icon name="arrow-right" />
          </a>
        </p>
      </div>
    </li>
  );
}

export function FlowPage(props: { user: DemoUser; csrf: string; flow: FlowState; animate: boolean }) {
  const f = props.flow;
  const id = f.project.id;
  const stages = flowStages(f);
  const by = Object.fromEntries(stages.map((x) => [x.id, x])) as Record<StageId, FlowStage>;
  const done = stagesDone(stages);
  const base = `/projects/${id}`;
  const isAuditor = props.user.roles.includes('auditor');
  const call = f.firstCall.call;
  const sw = f.firstCall.sw;
  return (
    <ProjectFrame
      user={props.user}
      csrf={props.csrf}
      project={f.project}
      tab="flow"
      scripts={['/assets/flow.js']}
      description={
        <>
          How Legacy Bridge turned <code>{f.description.file}</code> into a guarded, audited MCP endpoint, from the
          upload to the first audited call. Every status below is read from the project folder and its Audit log.
        </>
      }
      actions={
        <ButtonLink href={`${base}/flow`} variant="outline" size="sm">
          Refresh
        </ButtonLink>
      }
    >
      <StatGrid label="Build flow figures">
        <StatCard
          label="Stages done"
          value={<span id="flow-done">{`${done} of ${stages.length} stages done`}</span>}
          icon="workflow"
          tone={done === stages.length ? 'ok' : 'neutral'}
        />
        <StatCard
          label="time-to-MCP"
          value={sw.seconds !== undefined ? `${sw.seconds.toFixed(1)} s` : sw.droppedAt ? 'running' : '-'}
          hint="from upload to the first audited call"
          icon="clock"
          tone={sw.seconds !== undefined ? 'ok' : 'neutral'}
        />
        <StatCard
          label="Endpoint"
          value={f.endpoint.running ? 'running' : 'stopped'}
          hint={f.endpoint.writesKilled ? 'all writes blocked' : 'writes wait for a second person'}
          icon="server"
          tone={f.endpoint.running ? 'ok' : 'neutral'}
        />
      </StatGrid>
      <p id="flow-live" class="visually-hidden" role="status" aria-live="polite"></p>
      <ol
        class="flow"
        id="flow"
        aria-label="Build flow stages"
        data-animate={props.animate ? 'yes' : 'no'}
        data-poll={done < stages.length ? 'yes' : 'no'}
        data-api={`${base}/flow.json`}
      >
        <StageCard
          n={1}
          stage={by.description}
          title="Interface description"
          did="Stored the file as data: it is parsed, never run, and the upload is on the record."
          link={{ href: base, label: 'Open the overview' }}
        >
          <dl>
            <dt>File</dt>
            <dd>
              <code>{f.description.file}</code>
            </dd>
            <dt>Kind</dt>
            <dd>{f.description.kind}</dd>
            <dt>Size</dt>
            <dd>{f.description.bytes.toLocaleString('en-US')} bytes</dd>
            <dt>Uploaded</dt>
            <dd>
              by {f.description.by} at {f.description.at} UTC
            </dd>
          </dl>
        </StageCard>
        <StageCard
          n={2}
          stage={by.ir}
          title="Parsed into Bridge IR"
          did="Parsed the description into the Bridge IR, the one model every adapter and tool is built from."
          link={{ href: `${base}#ir-summary`, label: 'See the IR summary' }}
        >
          <dl>
            <dt>Entities</dt>
            <dd>{f.ir.entities}</dd>
            <dt>Operations</dt>
            <dd>{f.ir.operations}</dd>
            <dt>Fields</dt>
            <dd>{f.ir.fields}</dd>
            <dt>IR hash</dt>
            <dd>
              <code title={f.ir.irHash}>{f.ir.irHash.slice(0, 16)}…</code>
            </dd>
          </dl>
        </StageCard>
        <StageCard
          n={3}
          stage={by.classified}
          title="Operations classified"
          did="Proposed read, write or critical for every operation. An operation nobody could classify counts as critical until a person confirms it."
          link={{ href: `${base}#ops-heading`, label: 'Review the operations' }}
        >
          <dl>
            <dt>Read</dt>
            <dd>{f.classified.read}</dd>
            <dt>Write</dt>
            <dd>{f.classified.write}</dd>
            <dt>Critical</dt>
            <dd>{f.classified.critical}</dd>
            <dt>Unconfirmed</dt>
            <dd>
              {f.classified.unconfirmed}
              {f.classified.unconfirmed ? ' (critical until confirmed)' : ''}
            </dd>
            <dt>Confirmed by a person</dt>
            <dd>
              {f.classified.confirmed} of {f.ir.operations}
            </dd>
          </dl>
        </StageCard>
        <StageCard
          n={4}
          stage={by.data}
          title="Data understood"
          did="Tagged every field with a data category. Personal fields reach the agent only as placeholders."
          link={{ href: `${base}/data-map`, label: 'Open the data map' }}
        >
          <dl>
            <dt>Categories</dt>
            <dd>{listOr(f.data.categories, 'none')}</dd>
            <dt>Sensitive fields</dt>
            <dd>
              {f.data.sensitiveFields} in {f.data.toolsWithSensitive} tool(s)
            </dd>
            <dt>Unconfirmed fields</dt>
            <dd>
              {f.data.unconfirmedFields}
              {f.data.unconfirmedFields ? ' (treated as at least personal)' : ''}
            </dd>
          </dl>
        </StageCard>
        <StageCard
          n={5}
          stage={by.policy}
          title="Guarded by policy"
          did="Default deny: only what a Cedar policy permits is allowed. Every write waits for a second person."
          link={{ href: `${base}/data-map`, label: 'See who is permitted what' }}
        >
          <dl>
            <dt>Policy files</dt>
            <dd>{f.policy.files.length ? f.policy.files.join(', ') : 'none, so every call is denied'}</dd>
            <dt>May read</dt>
            <dd>{listOr(f.policy.mayRead, 'nobody')}</dd>
            <dt>May request writes</dt>
            <dd>{listOr(f.policy.mayWrite, 'nobody')}</dd>
            <dt>Approves writes</dt>
            <dd>an approver who is not the requester</dd>
            <dt>Clear values for</dt>
            <dd>{listOr(f.policy.mayReadClear, 'nobody (placeholders only)')}</dd>
            <dt>May reveal on approval</dt>
            <dd>{listOr(f.policy.mayReveal, 'nobody')}</dd>
          </dl>
        </StageCard>
        <StageCard
          n={6}
          stage={by.tools}
          title="MCP tools generated"
          did="Generated one typed MCP tool per operation, each wrapped by the Gatekeeper, the PII guard and the Audit log."
          link={{ href: `${base}/host#client-heading`, label: 'Get the client configuration' }}
        >
          <ul>
            {f.tools.map((t) => (
              <li>
                <code>{t.name}</code>{' '}
                <Badge tone={t.classification === 'read' ? 'ok' : t.classification === 'write' ? 'warn' : 'bad'}>
                  {t.classification}
                </Badge>
              </li>
            ))}
          </ul>
        </StageCard>
        <StageCard
          n={7}
          stage={by.endpoint}
          title="Hosted endpoint"
          did="Hosts the endpoint with its own audience and personal tokens. The kill switch blocks all writes at once."
          link={{ href: `${base}/host`, label: 'Open the Host page' }}
        >
          <dl>
            <dt>Endpoint</dt>
            <dd>
              <code>{f.endpoint.path}</code>{' '}
              <TrafficLight
                status={f.endpoint.running ? 'green' : 'amber'}
                label={f.endpoint.running ? 'running' : 'stopped'}
              />
            </dd>
            {f.endpoint.startedAt ? (
              <>
                <dt>Since</dt>
                <dd>{f.endpoint.startedAt} UTC</dd>
              </>
            ) : (
              ''
            )}
            <dt>Tokens issued</dt>
            <dd>{f.endpoint.tokens}</dd>
            <dt>Kill switch</dt>
            <dd>{f.endpoint.writesKilled ? 'all writes blocked' : 'writes allowed, each one approved'}</dd>
          </dl>
        </StageCard>
        <StageCard
          n={8}
          stage={by['first-call']}
          title="First audited call"
          did="Recorded intent and outcome of the first call in the hash-chained Audit log and stopped the stopwatch."
          link={
            isAuditor
              ? { href: `${base}/audit`, label: 'Open the Audit log' }
              : { href: `${base}/host`, label: 'See the stopwatch on the Host page' }
          }
        >
          <p id="flow-seconds">
            {f.firstCall.sw.seconds !== undefined
              ? `time-to-MCP: ${f.firstCall.sw.seconds.toFixed(1)} s from upload to the first audited call.`
              : f.endpoint.running
                ? 'Waiting for the first call. This stage updates by itself.'
                : 'Start the endpoint and make the first call.'}
          </p>
          {call ? (
            <dl>
              <dt>Tool</dt>
              <dd>
                <code>{call.tool}</code>
              </dd>
              <dt>Intent</dt>
              <dd>{call.intentAt ? `${call.intentAt} UTC` : 'not found'}</dd>
              <dt>Outcome</dt>
              <dd>
                {call.outcomeStatus} at {call.outcomeAt} UTC
              </dd>
              <dt>Policy</dt>
              <dd>{listOr(call.policies, '-')}</dd>
              <dt>Correlation id</dt>
              <dd>
                <code>{call.correlationId}</code>
              </dd>
            </dl>
          ) : (
            ''
          )}
          <dl>
            <dt>Chain</dt>
            <dd>
              <TrafficLight
                status={f.firstCall.chain.light}
                label={
                  f.firstCall.chain.ok
                    ? `intact, ${f.firstCall.chain.entries} entries${f.firstCall.chain.open ? `, ${f.firstCall.chain.open} without outcome yet` : ''}`
                    : 'broken: open the Audit log'
                }
              />
            </dd>
          </dl>
        </StageCard>
      </ol>
    </ProjectFrame>
  );
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Adds the console routes. The MCP route itself (`/mcp/*`) is mounted by createApprovalApp before its middleware. */
export function mountConsole(app: Hono, o: ConsoleOptions, d: ConsoleDeps): void {
  const store = new ProjectStore(o.root);
  const max = o.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const targetHosts = o.allowedTargetHosts ?? DEFAULT_TARGET_HOSTS;
  const envs = new Map<string, BridgeEnvironment>();
  const origin = (c: Context) => new URL(c.req.url).origin;
  const approvalBase = (c: Context, id: string) => `${origin(c)}/projects/${id}`;

  /** The hosted environment while the endpoint runs (same kill switch and approvals), else a cached one. */
  const envFor = (c: Context, id: string): BridgeEnvironment => {
    const hosted = d.hosts.get(id);
    if (hosted) return hosted.prepared.env;
    let env = envs.get(id);
    if (!env) {
      const t = loadTarget(store.generatedDir(id));
      env = BridgeEnvironment.open({
        home: store.home(id),
        policies: t.policies,
        approvalBaseUrl: approvalBase(c, id),
        ...(o.rateLimit !== undefined ? { rateLimit: o.rateLimit } : {}),
      });
      envs.set(id, env);
    }
    return env;
  };

  const sw = (id: string, ir: BridgeIR) => stopwatchFor(AuditLog.open(store.bookDir(id), { readOnly: true }), ir);

  const flowOf = (p: ProjectRecord) => {
    const hosted = d.hosts.get(p.id);
    return readFlow(store, p, { running: !!hosted, startedAt: hosted?.startedAt, path: d.hosts.pathFor(p.id) });
  };

  const notFound = (c: Context, s: Signed, id: string) =>
    d.page(
      c,
      <NotFoundPage
        user={s.user}
        csrf={s.session.csrf}
        title="Project not found"
        message={`No project "${id}". Open /projects and pick one, or upload its description.`}
        back={{ href: '/projects', label: 'Back to projects' }}
      />,
      404,
    );

  /** Signed-in user and existing project, or the response to send instead. */
  const guard = (c: Context, id: string): { s: Signed; p: ProjectRecord } | { res: Response | Promise<Response> } => {
    const s = d.signedIn(c);
    if (!s) return { res: c.req.method === 'GET' ? d.toLogin(c) : c.text('Sign in first, then try again.', 401) };
    const p = store.get(id);
    if (!p) return { res: notFound(c, s, id) };
    return { s, p };
  };

  /** Session, existing project, same origin and CSRF token for every POST. */
  const postGuard = async (c: Context, id: string) => {
    const s = d.signedIn(c);
    if (!s) return { res: c.text('Sign in first, then try again.', 401) };
    const form = await c.req.parseBody({ all: true });
    if (!d.csrfOk(c, s, form.csrf)) return { res: c.text('Refused: reload the page and try again.', 403) };
    const p = store.get(id);
    if (!p) return { res: notFound(c, s, id) };
    return { s, p, form };
  };

  const projectPage = (
    c: Context,
    s: Signed,
    p: ProjectRecord,
    extra: { error?: string; notice?: string } = {},
    status: Status = 200,
  ) => {
    const dir = store.generatedDir(p.id);
    const ir = store.readIr(p.id);
    let proposal;
    let error = extra.error;
    try {
      proposal = readProposal(dir);
    } catch (e) {
      error ??= (e as Error).message;
    }
    const review = reviewRows(ir, proposal, readConfirmations(dir));
    const rows = review.stale ? review.rows.map(({ proposal: _p, ...r }) => r) : review.rows;
    return d.page(
      c,
      <ProjectPage
        user={s.user}
        csrf={s.session.csrf}
        project={p}
        ir={ir}
        rows={rows}
        fields={fieldReviewRows(ir, review.stale ? undefined : proposal).filter((r) => r.needsReview || r.proposal)}
        sw={sw(p.id, ir)}
        running={d.hosts.isRunning(p.id)}
        error={error}
        notice={extra.notice}
      />,
      status,
    );
  };

  const hostPage = (
    c: Context,
    s: Signed,
    p: ProjectRecord,
    extra: { error?: string; notice?: string; token?: { value: string; principal: string; groups: string[] } } = {},
    status: Status = 200,
  ) => {
    const env = envFor(c, p.id);
    const issued = readChain(AuditLog.open(store.bookDir(p.id), { readOnly: true }))
      .flatMap((l) => (l.entry?.kind === 'event' && l.entry.data?.type === 'token-issued' ? [l.entry] : []))
      .map((e): IssuedToken => ({
        at: e.ts,
        label: str(e.data?.label),
        principal: str(e.data?.for),
        groups: Array.isArray(e.data?.groups) ? e.data.groups.map(str) : [],
        by: str(e.data?.by),
      }))
      .reverse();
    return d.page(
      c,
      <HostPage
        user={s.user}
        csrf={s.session.csrf}
        project={p}
        endpoint={d.hosts.get(p.id)}
        url={`${origin(c)}${d.hosts.pathFor(p.id)}`}
        sw={sw(p.id, store.readIr(p.id))}
        writesKilled={env.killSwitch.state().writesKilled}
        pending={env.approvals.list((a) => a.status === 'pending' && !env.approvals.isExpired(a))}
        issued={visibleTokens(s.user, issued)}
        {...extra}
      />,
      status,
    );
  };

  const newPage = (c: Context, s: Signed, error?: string, status: Status = 200) =>
    d.page(
      c,
      <NewProjectPage user={s.user} csrf={s.session.csrf} maxKiB={Math.round(max / 1024)} error={error} />,
      status,
    );

  app.get('/projects', (c) => {
    const s = d.signedIn(c);
    if (!s) return d.toLogin(c);
    const projects = store.list().flatMap((p): ProjectSummary[] => {
      try {
        const ir = store.readIr(p.id);
        return [
          {
            project: p,
            operations: ir.operations.length,
            unconfirmedOperations: ir.operations.filter((x) => x.classificationSource === 'unknown').length,
            unconfirmedFields: fieldReviewRows(ir, undefined).filter((r) => r.needsReview).length,
            running: d.hosts.isRunning(p.id),
            sw: sw(p.id, ir),
            flow: { done: stagesDone(flowStages(flowOf(p))), total: STAGE_IDS.length },
          },
        ];
      } catch {
        return [];
      }
    });
    return d.page(c, <ProjectsPage user={s.user} csrf={s.session.csrf} projects={projects} />);
  });

  app.get('/projects/new', (c) => {
    const s = d.signedIn(c);
    if (!s) return d.toLogin(c);
    return newPage(c, s);
  });

  // Cap the request body before it is parsed (multipart overhead allowed on top of the file limit).
  app.post(
    '/projects',
    bodyLimit({
      maxSize: max + 64 * 1024,
      onError: (c) =>
        c.text(`The upload is larger than ${Math.round(max / 1024)} KiB. Upload a smaller description.`, 413),
    }),
    async (c) => {
      const s = d.signedIn(c);
      if (!s) return c.text('Sign in first, then upload again.', 401);
      const form = await c.req.parseBody();
      if (!d.csrfOk(c, s, form.csrf)) return c.text('Upload refused: reload the page and try again.', 403);
      if (!mayUpload(s.user))
        return newPage(c, s, `${s.user.id} cannot upload descriptions. Ask a requester or an approver.`, 403);
      const file = form.description;
      if (!(file instanceof File)) return newPage(c, s, 'Choose a description file to upload.', 400);
      const checked = validateUpload(file, { maxBytes: max });
      if (!checked.ok) return newPage(c, s, checked.message, 400);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = decodeUpload(bytes);
      if (!decoded.ok) return newPage(c, s, decoded.message, 400);
      const target = validateTargetSettings({ baseUrl: form.baseUrl, servicePath: form.servicePath }, targetHosts);
      if (!target.ok) return newPage(c, s, target.message, 400);
      try {
        const { project } = store.importDescription(
          {
            name: checked.name,
            bytes,
            by: s.user.id,
            adapter: target.settings,
            ...(str(form.systemId).trim() ? { systemId: str(form.systemId).trim() } : {}),
          },
          { isRunning: (id) => d.hosts.isRunning(id) },
        );
        envs.delete(project.id);
        return c.redirect(`/projects/${project.id}/flow?from=upload`, 303);
      } catch (e) {
        if (e instanceof ConsoleError) return newPage(c, s, e.message, e.status);
        throw e;
      }
    },
  );

  app.get('/projects/:id', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    return projectPage(c, g.s, g.p);
  });

  app.get('/projects/:id/flow', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    return d.page(
      c,
      <FlowPage
        user={g.s.user}
        csrf={g.s.session.csrf}
        flow={flowOf(g.p)}
        animate={c.req.query('from') === 'upload'}
      />,
    );
  });

  // Polled by the build flow page: statuses and counts only, same session check and same 404 as the page.
  app.get('/projects/:id/flow.json', (c) => {
    const s = d.signedIn(c);
    if (!s) return c.json({ error: 'Sign in first, then reload the page.' }, 401);
    const p = store.get(c.req.param('id'));
    if (!p) return c.json({ error: `No project "${c.req.param('id')}". Open /projects and pick one.` }, 404);
    return c.json(flowStatusJson(flowOf(p)));
  });

  app.post('/projects/:id/confirm', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p, form } = g;
    if (!isApprover(s.user))
      return projectPage(c, s, p, { error: `${s.user.id} cannot confirm classifications. Ask an approver.` }, 403);
    const cls = str(form.classification);
    if (!(CLASSIFICATIONS as readonly string[]).includes(cls))
      return projectPage(c, s, p, { error: 'Choose a classification: read, write or critical.' }, 400);
    const dir = store.generatedDir(p.id);
    try {
      const r = confirmOperation(
        dir,
        {
          id: str(form.id),
          classification: cls as Classification,
          confirmedBy: s.user.id,
          acceptNaming: form.naming === 'yes',
        },
        { book: AuditLog.open(store.bookDir(p.id)), render: (ir) => renderDerived(dir, ir) },
      );
      return projectPage(c, s, p, { notice: `${str(form.id)}: ${r.message}` });
    } catch (e) {
      return projectPage(c, s, p, { error: (e as Error).message }, 409);
    }
  });

  app.post('/projects/:id/fields/confirm', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p, form } = g;
    if (!isApprover(s.user))
      return projectPage(c, s, p, { error: `${s.user.id} cannot confirm field meanings. Ask an approver.` }, 403);
    const category = str(form.category);
    const sensitivity = str(form.sensitivity);
    if (category && !(DATA_CATEGORIES as readonly string[]).includes(category))
      return projectPage(c, s, p, { error: `"${category}" is not a data category.` }, 400);
    if (sensitivity && !(SENSITIVITIES as readonly string[]).includes(sensitivity))
      return projectPage(c, s, p, { error: 'Choose public, internal, personal or secret.' }, 400);
    if (!category && !sensitivity)
      return projectPage(c, s, p, { error: 'Choose a category or a sensitivity, then confirm.' }, 400);
    const dir = store.generatedDir(p.id);
    try {
      const r = confirmField(
        dir,
        {
          operation: str(form.operation),
          path: str(form.path),
          ...(category ? { category: category as DataCategory } : {}),
          ...(sensitivity ? { sensitivity: sensitivity as Sensitivity } : {}),
          confirmedBy: s.user.id,
        },
        { book: AuditLog.open(store.bookDir(p.id)), render: (ir) => renderDerived(dir, ir) },
      );
      return projectPage(c, s, p, { notice: `${str(form.path)}: ${r.message}` });
    } catch (e) {
      return projectPage(c, s, p, { error: (e as Error).message }, 409);
    }
  });

  app.get('/projects/:id/data-map', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const t = loadTarget(store.generatedDir(g.p.id));
    const engine = PolicyEngine.load({ appPolicies: t.policies });
    const probe: DataMapProbe = (ir, op, action) =>
      probePermits(engine, t.policies, { system: ir.system.id, tool: op.toolName, action });
    return d.page(
      c,
      <DataMapPage user={g.s.user} csrf={g.s.session.csrf} project={g.p} map={buildDataMap([t.ir], { probe })} />,
    );
  });

  app.get('/projects/:id/host', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    return hostPage(c, g.s, g.p);
  });

  const operatorOnly = (c: Context, s: Signed, p: ProjectRecord, what: string) =>
    isApprover(s.user) ? undefined : hostPage(c, s, p, { error: `${s.user.id} cannot ${what}. Ask an approver.` }, 403);

  app.post('/projects/:id/host/start', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p } = g;
    const denied = operatorOnly(c, s, p, 'start endpoints');
    if (denied) return denied;
    if (d.hosts.isRunning(p.id)) return hostPage(c, s, p, { error: 'The endpoint is already running.' }, 409);
    try {
      const ir = store.readIr(p.id);
      const adapter = o.adapterOverrides?.(ir);
      const prepared = await prepareTarget(store.generatedDir(p.id), {
        home: store.home(p.id),
        approvalBaseUrl: approvalBase(c, p.id),
        ...(adapter ? { adapter } : {}),
        ...(o.rateLimit !== undefined ? { rateLimit: o.rateLimit } : {}),
      });
      d.hosts.start(p.id, prepared, { by: s.user.id });
      envs.set(p.id, prepared.env);
      const note = prepared.target.policies.length
        ? ''
        : ' No policies are loaded, so every call is denied (default deny).';
      return hostPage(c, s, p, { notice: `Endpoint started.${note}` });
    } catch (e) {
      return hostPage(c, s, p, { error: `The endpoint could not start: ${(e as Error).message}` }, 500);
    }
  });

  app.post('/projects/:id/host/stop', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p } = g;
    const denied = operatorOnly(c, s, p, 'stop endpoints');
    if (denied) return denied;
    try {
      const stopped = await d.hosts.stop(p.id, { by: s.user.id });
      return hostPage(c, s, p, {
        notice: stopped ? 'Endpoint stopped. Calls are refused.' : 'The endpoint was not running.',
      });
    } catch (e) {
      return hostPage(
        c,
        s,
        p,
        { error: `The endpoint stopped, but the stop was not recorded: ${(e as Error).message}` },
        500,
      );
    }
  });

  app.post('/projects/:id/tokens', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p, form } = g;
    if (!mayUpload(s.user))
      return hostPage(c, s, p, { error: `${s.user.id} cannot get tokens. Ask a requester or an approver.` }, 403);
    // Tokens are personal. A token for someone else would let one person act as two (issue for "alice", then
    // approve "her" writes), so the principal is always the signed-in person.
    const asked = str(form.principal).trim();
    const principal = s.user.id;
    if (asked && asked !== principal)
      return hostPage(
        c,
        s,
        p,
        {
          error: `Tokens are issued only for yourself (${principal}). Ask ${asked} to sign in and get their own token, so every call and every approval stays with a real person.`,
        },
        403,
      );
    const raw = form.groups;
    const groups = [...new Set((Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(str))];
    const allowed = starterGroups(p.id);
    if (!groups.length || groups.some((x) => !allowed.includes(x)))
      return hostPage(c, s, p, { error: `Choose one or more of these groups: ${allowed.join(', ')}.` }, 400);
    const label = str(form.label)
      .replace(/[^\w .-]/g, '')
      .trim()
      .slice(0, 60);
    try {
      const value = issueProjectToken(envFor(c, p.id), p.id, {
        principal,
        groups,
        ...(label ? { label } : {}),
        by: s.user.id,
      });
      return hostPage(c, s, p, { token: { value, principal, groups } });
    } catch (e) {
      return hostPage(c, s, p, { error: `No token was issued: ${(e as Error).message}` }, 500);
    }
  });

  app.post('/projects/:id/kill-switch', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p, form } = g;
    const denied = operatorOnly(c, s, p, 'use the kill switch');
    if (denied) return denied;
    const writes = str(form.writes);
    if (writes !== 'block' && writes !== 'release')
      return hostPage(c, s, p, { error: 'Choose block or release.' }, 400);
    const env = envFor(c, p.id);
    const record = () =>
      env.book.append({
        kind: 'event',
        correlationId: randomUUID(),
        system: p.id,
        principal: s.user.id,
        data: { type: 'kill-switch', writesKilled: writes === 'block', by: s.user.id },
      });
    try {
      // Blocking is the safe direction: switch first, then record. Releasing needs the record first.
      if (writes === 'block') {
        env.killSwitch.setWritesKilled(true);
        record();
      } else {
        record();
        env.killSwitch.setWritesKilled(false);
      }
    } catch (e) {
      return hostPage(c, s, p, { error: `Kill switch not recorded: ${(e as Error).message}` }, 500);
    }
    return hostPage(c, s, p, {
      notice: writes === 'block' ? 'All writes are blocked. Reads keep working.' : 'Writes are allowed again.',
    });
  });

  app.get('/projects/:id/audit', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p } = g;
    if (!s.user.roles.includes('auditor'))
      return d.page(
        c,
        <NotFoundPage
          user={s.user}
          csrf={s.session.csrf}
          title="Not allowed"
          message={`${s.user.id} is not an auditor. Ask an administrator for the auditor role in users.json.`}
        />,
        403,
      );
    const book = AuditLog.open(store.bookDir(p.id), { readOnly: true });
    const lines = readChain(book);
    const status = chainStatus(book, lines);
    const cases = buildCases(lines, status).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return d.page(
      c,
      <ProjectAuditPage user={s.user} csrf={s.session.csrf} project={p} status={status} cases={cases} />,
    );
  });

  const approvalPage = (c: Context, s: Signed, p: ProjectRecord, aid: string, error?: string, status: Status = 200) => {
    const env = envFor(c, p.id);
    const a = APPROVAL_ID_RE.test(aid) ? env.approvals.get(aid) : undefined;
    if (!a)
      return d.page(
        c,
        <NotFoundPage user={s.user} csrf={s.session.csrf} message="Check the link the agent gave you." />,
        404,
      );
    return d.page(
      c,
      <ApprovalPage
        view={approvalView(a, env.approvals.isExpired(a), approvalLookup(env.piiGuard, a), env.piiGuard.fingerprint)}
        user={s.user}
        csrf={s.session.csrf}
        canReveal={false}
        base={`/projects/${p.id}`}
        backHref={`/projects/${p.id}/host`}
        {...(error ? { error } : {})}
      />,
      status,
    );
  };

  app.get('/projects/:id/approve/:aid', (c) => {
    const g = guard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    return approvalPage(c, g.s, g.p, c.req.param('aid'));
  });

  app.post('/projects/:id/approve/:aid', async (c) => {
    const g = await postGuard(c, c.req.param('id'));
    if ('res' in g) return g.res;
    const { s, p, form } = g;
    const aid = c.req.param('aid');
    const env = envFor(c, p.id);
    const a = APPROVAL_ID_RE.test(aid) ? env.approvals.get(aid) : undefined;
    if (!a) return approvalPage(c, s, p, aid);
    const flat = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
    const parsed = correctionsFromForm(a, flat);
    const r = parsed.ok
      ? decideApproval(
          env.approvals,
          s.user,
          aid,
          { verdict: flat.verdict, reason: flat.reason, corrections: parsed.corrections },
          (x, corr) => protectCorrections(env.piiGuard, x, corr),
        )
      : ({ ok: false, status: 400, message: parsed.message } as const);
    if (r.ok) return c.redirect(`/projects/${p.id}/approve/${aid}`, 303);
    return approvalPage(c, s, p, aid, r.message, r.status === 500 ? 500 : r.status);
  });
}
