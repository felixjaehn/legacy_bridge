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
import { Badge, Button, Table, TrafficLight } from '@legacy-bridge/ui-kit';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Child } from 'hono/jsx';
import type { JSX } from 'hono/jsx/jsx-runtime';
import { IrSummary, Message, OperationRow, StopwatchView, stopwatchFor, type Stopwatch } from './assistant.tsx';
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

const BRAND = 'Legacy Bridge · Console';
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

/** Project navigation. The audit page is for auditors, so others do not get a link they cannot follow. */
function ProjectNav(props: {
  id: string;
  current: 'overview' | 'flow' | 'data-map' | 'host' | 'audit';
  user: DemoUser;
}) {
  const all: Array<[typeof props.current, string, string]> = [
    ['overview', `/projects/${props.id}`, 'Overview'],
    ['flow', `/projects/${props.id}/flow`, 'Build flow'],
    ['data-map', `/projects/${props.id}/data-map`, 'Data map'],
    ['host', `/projects/${props.id}/host`, 'Host'],
    ['audit', `/projects/${props.id}/audit`, 'Audit'],
  ];
  const items = all.filter(([k]) => k !== 'audit' || props.user.roles.includes('auditor'));
  return (
    <nav aria-label="Project">
      <a href="/projects">All projects</a>
      {items.map(([k, href, label]) =>
        k === props.current ? (
          <a href={href} aria-current="page">
            <strong>{label}</strong>
          </a>
        ) : (
          <a href={href}>{label}</a>
        ),
      )}
    </nav>
  );
}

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
  return (
    <Layout title="Projects" user={props.user} csrf={props.csrf} brand={BRAND}>
      <h1>Projects</h1>
      <p class="lead">
        <strong>Upload an interface description. Get a guarded, audited MCP endpoint.</strong>
      </p>
      <p>
        One project per legacy system. Upload its description, confirm what the generator could not decide, then host a
        guarded MCP endpoint. Every call passes the Gatekeeper, the PII guard and the audit log.
      </p>
      {mayUpload(props.user) ? (
        <p>
          <a class="ui-button" href="/projects/new">
            New project
          </a>
        </p>
      ) : (
        ''
      )}
      {props.projects.length ? (
        <Table
          caption="Projects"
          id="projects"
          columns={[
            'Project',
            'Kind',
            'Operations',
            'Unconfirmed operations',
            'Unconfirmed fields',
            'Build flow',
            'Endpoint',
            'time-to-MCP',
          ]}
        >
          {props.projects.map((x) => (
            <tr data-project={x.project.id}>
              <td>
                <a href={`/projects/${x.project.id}`}>{x.project.name}</a>
                <br />
                <small>{x.project.id}</small>
              </td>
              <td>{x.project.kind}</td>
              <td>{x.operations}</td>
              <td>
                <Badge tone={x.unconfirmedOperations ? 'bad' : 'ok'}>{x.unconfirmedOperations}</Badge>
              </td>
              <td>
                <Badge tone={x.unconfirmedFields ? 'warn' : 'ok'}>{x.unconfirmedFields}</Badge>
              </td>
              <td data-flow-done={String(x.flow.done)}>
                <a href={`/projects/${x.project.id}/flow`}>
                  {x.flow.done} of {x.flow.total} stages done
                  <span class="visually-hidden"> for {x.project.name}</span>
                </a>
              </td>
              <td data-endpoint={x.running ? 'running' : 'stopped'}>
                <TrafficLight status={x.running ? 'green' : 'amber'} label={x.running ? 'running' : 'stopped'} />
              </td>
              <td>{x.sw.seconds !== undefined ? `${x.sw.seconds.toFixed(1)} s` : x.sw.droppedAt ? 'running' : '-'}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>No projects yet.</p>
      )}
    </Layout>
  );
}

export function NewProjectPage(props: { user: DemoUser; csrf: string; maxKiB: number; error?: string | undefined }) {
  return (
    <Layout title="New project" user={props.user} csrf={props.csrf} brand={BRAND}>
      <p>
        <a href="/projects">← all projects</a>
      </p>
      <h1>New project</h1>
      <Message error={props.error} />
      <form method="post" action="/projects" enctype="multipart/form-data">
        <input type="hidden" name="csrf" value={props.csrf} />
        <div class="ui-field">
          <label for="description">Legacy description</label>
          <input
            id="description"
            type="file"
            name="description"
            required
            accept={CONSOLE_EXTENSIONS.join(',')}
            aria-describedby="description-hint"
          />
          <p class="hint" id="description-hint">
            OData $metadata (.edmx, .xml), WSDL (.wsdl, .xsd), RFC signature (.rfc.json) or COBOL copybook (.cpy, .cbl,
            .cob), UTF-8 text, at most {props.maxKiB} KiB. The file is treated as data: it is parsed, never run.
          </p>
        </div>
        <div class="ui-field">
          <label for="systemId">Project id (optional)</label>
          <input id="systemId" type="text" name="systemId" aria-describedby="systemId-hint" autocomplete="off" />
          <p class="hint" id="systemId-hint">
            Lowercase letters, digits, "_" or "-". Default: derived from the description.
          </p>
        </div>
        <div class="ui-field">
          <label for="baseUrl">Target base URL (optional)</label>
          <input id="baseUrl" type="url" name="baseUrl" aria-describedby="baseUrl-hint" autocomplete="off" />
          <p class="hint" id="baseUrl-hint">
            For example http://localhost:4710. Only allowed hosts are accepted. Never put credentials here.
          </p>
        </div>
        <div class="ui-field">
          <label for="servicePath">Service path (optional, OData)</label>
          <input id="servicePath" type="text" name="servicePath" autocomplete="off" />
        </div>
        <div class="ui-actions">
          <Button>Upload and generate</Button>
        </div>
      </form>
      <p class="notice">
        Every operation stays <strong>critical</strong> until a person confirms its classification, and every inferred
        personal field stays masked until a person confirms it.
      </p>
    </Layout>
  );
}

const sensitivityTone = (s: Sensitivity) => (s === 'secret' ? 'bad' : s === 'personal' ? 'warn' : 'neutral');

function FieldRow(props: { r: FieldReviewRow; i: number; id: string; csrf: string; canConfirm: boolean }) {
  const { r, i } = props;
  const p = r.proposal;
  const source = r.field.sensitivitySource ?? 'inferred';
  return (
    <tr data-field={`${r.operation.id} ${r.path}`}>
      <td>
        <code>{r.operation.toolName}</code>
      </td>
      <td>
        <code>{r.path}</code>
      </td>
      <td>{r.field.category ?? 'other'}</td>
      <td>
        <Badge tone={sensitivityTone(r.effective)}>{r.effective}</Badge>
        <br />
        <small>
          {source}
          {source === 'inferred' && r.field.confidence !== undefined ? `, confidence ${r.field.confidence}` : ''}
        </small>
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
          <form method="post" action={`/projects/${props.id}/fields/confirm`}>
            <input type="hidden" name="csrf" value={props.csrf} />
            <input type="hidden" name="operation" value={r.operation.id} />
            <input type="hidden" name="path" value={r.path} />
            <label for={`fld-${i}-cat`}>Category</label>{' '}
            <select id={`fld-${i}-cat`} name="category">
              <option value="">Keep</option>
              {DATA_CATEGORIES.map((c) => (
                <option value={c}>{c}</option>
              ))}
            </select>{' '}
            <label for={`fld-${i}-sens`}>Sensitivity</label>{' '}
            <select id={`fld-${i}-sens`} name="sensitivity">
              <option value="">Keep</option>
              {SENSITIVITIES.map((s) => (
                <option value={s}>{s}</option>
              ))}
            </select>{' '}
            <Button>Confirm</Button>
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
  return (
    <Layout title={`Project · ${project.name}`} user={props.user} csrf={props.csrf} brand={BRAND}>
      <ProjectNav id={project.id} current="overview" user={props.user} />
      <h1>{project.name}</h1>
      <Message error={props.error} notice={props.notice} />
      <StopwatchView sw={props.sw} startHint="start the endpoint on the Host page and make the first call." />
      <p>
        Uploaded by <strong>{project.updatedBy}</strong> at {project.updatedAt} UTC · endpoint{' '}
        <TrafficLight status={props.running ? 'green' : 'amber'} label={props.running ? 'running' : 'stopped'} />
      </p>
      <IrSummary ir={ir} rows={props.rows} />
      <h2 id="ops-heading">Operations</h2>
      <Table
        caption="Operations and their classification"
        id="operations"
        columns={['Tool', 'Effective', 'Agent proposal', 'Your decision']}
      >
        {props.rows.map((r) => (
          <OperationRow r={r} action={`/projects/${project.id}/confirm`} csrf={props.csrf} canConfirm={canConfirm} />
        ))}
      </Table>
      <h2 id="fields-heading">Fields that need a human</h2>
      <p>
        Inferred fields that look personal or secret, or whose meaning is uncertain. Until a person confirms them they
        are treated as at least personal: the agent sees placeholders such as <code>[[PERSON_1a2b]]</code>.
      </p>
      {props.fields.length ? (
        <Table
          caption="Fields waiting for confirmation"
          id="fields"
          columns={['Tool', 'Field', 'Category', 'Sensitivity', 'Agent proposal', 'Your decision']}
        >
          {props.fields.map((r, i) => (
            <FieldRow r={r} i={i} id={project.id} csrf={props.csrf} canConfirm={canConfirm} />
          ))}
        </Table>
      ) : (
        <p>Every field was declared by the description or confirmed by a person.</p>
      )}
    </Layout>
  );
}

const permitList = (ps: Array<{ policy: string; principal: string }>) =>
  ps.length ? ps.map((p) => `${p.policy} (${p.principal})`).join(', ') : '-';

export function DataMapPage(props: { user: DemoUser; csrf: string; project: ProjectRecord; map: DataMap }) {
  return (
    <Layout title={`Data map · ${props.project.name}`} user={props.user} csrf={props.csrf} brand={BRAND}>
      <ProjectNav id={props.project.id} current="data-map" user={props.user} />
      <h1>Data map: {props.project.name}</h1>
      <p>
        Record of processing: which tool reads or writes which data categories, which fields are sensitive or still
        unconfirmed, and which Cedar policies permit the call. "Clear values for" lists who receives personal or secret
        results in clear text (readSensitive); everyone else gets placeholders.
      </p>
      <Table
        caption="Tools and the data they touch"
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
        {props.map.rows.map((r) => (
          <tr>
            <td>
              <code>{r.tool}</code>
            </td>
            <td>{r.classification}</td>
            <td>{r.categories.join(', ') || '-'}</td>
            <td>{r.sensitiveFields.join(', ') || '-'}</td>
            <td>{r.unconfirmedFields.join(', ') || '-'}</td>
            <td>{permitList(r.policies)}</td>
            <td>{permitList(r.unmaskedBy)}</td>
          </tr>
        ))}
      </Table>
    </Layout>
  );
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
  token?: { value: string; principal: string; groups: string[] } | undefined;
  error?: string | undefined;
  notice?: string | undefined;
}) {
  const { project, endpoint } = props;
  const id = project.id;
  const canOperate = isApprover(props.user);
  return (
    <Layout title={`Host · ${project.name}`} user={props.user} csrf={props.csrf} brand={BRAND}>
      <ProjectNav id={id} current="host" user={props.user} />
      <h1>Hosted MCP endpoint: {project.name}</h1>
      <Message error={props.error} notice={props.notice} />
      <StopwatchView sw={props.sw} startHint="start the endpoint below and make the first call." />
      <section aria-labelledby="endpoint-heading">
        <h2 id="endpoint-heading">Endpoint</h2>
        <p id="endpoint-status" data-endpoint={endpoint ? 'running' : 'stopped'}>
          <TrafficLight status={endpoint ? 'green' : 'amber'} label={endpoint ? 'running' : 'stopped'} />{' '}
          {endpoint
            ? `since ${endpoint.startedAt} UTC, started by ${endpoint.startedBy}.`
            : 'Calls are refused until an approver starts it.'}
        </p>
        <dl>
          <dt>URL</dt>
          <dd>
            <code id="endpoint-url">{props.url}</code>
          </dd>
          <dt>Audience</dt>
          <dd>
            <code>{projectAudience(id)}</code> (tokens for any other audience are refused)
          </dd>
        </dl>
        {canOperate ? (
          <form method="post" action={`/projects/${id}/host/${endpoint ? 'stop' : 'start'}`}>
            <input type="hidden" name="csrf" value={props.csrf} />
            <Button variant={endpoint ? 'reject' : 'approve'}>{endpoint ? 'Stop endpoint' : 'Start endpoint'}</Button>
          </form>
        ) : (
          <p>Only approvers can start or stop the endpoint.</p>
        )}
      </section>

      <section aria-labelledby="token-heading">
        <h2 id="token-heading">Access tokens</h2>
        {props.token ? (
          <div class="notice" role="status">
            <p>
              Token for <strong>{props.token.principal}</strong> ({props.token.groups.join(', ')}). Copy it now: it is
              shown once and only its SHA-256 hash is stored.
            </p>
            <p>
              <label for="issued-token">Token</label>{' '}
              <input id="issued-token" type="text" readonly value={props.token.value} autocomplete="off" />
            </p>
          </div>
        ) : (
          ''
        )}
        {mayUpload(props.user) ? (
          <form method="post" action={`/projects/${id}/tokens`}>
            <input type="hidden" name="csrf" value={props.csrf} />
            <p>
              The token works on behalf of you (<strong>{props.user.id}</strong>): every call is recorded under your id,
              and your writes must be approved by another person. Tokens are personal; each person gets their own.
            </p>
            <fieldset>
              <legend>Groups</legend>
              {starterGroups(id).map((g, i) => (
                <label>
                  <input type="checkbox" name="groups" value={g} {...(i === 0 ? { checked: true } : {})} /> {g}
                </label>
              ))}
            </fieldset>
            <div class="ui-field">
              <label for="label">Label (optional)</label>
              <input id="label" type="text" name="label" maxlength={60} autocomplete="off" />
            </div>
            <div class="ui-actions">
              <Button>Issue token</Button>
            </div>
          </form>
        ) : (
          <p>Auditors do not get tokens: the audit view is read-only.</p>
        )}
      </section>

      <section aria-labelledby="client-heading">
        <h2 id="client-heading">MCP client configuration</h2>
        <p>
          Add this to your MCP client (for Kiro: <code>.kiro/settings/mcp.json</code>) and set{' '}
          <code>{tokenVar(id)}</code> to the token in your environment.
        </p>
        <pre id="client-config">{clientConfig(id, props.url)}</pre>
      </section>

      <section aria-labelledby="kill-heading">
        <h2 id="kill-heading">Kill switch</h2>
        <p id="kill-status" data-writes-killed={props.writesKilled ? 'yes' : 'no'}>
          {props.writesKilled
            ? 'All writes of this project are blocked. Reads keep working.'
            : 'Writes are allowed (each one still waits for a second person).'}
        </p>
        {canOperate ? (
          <form method="post" action={`/projects/${id}/kill-switch`}>
            <input type="hidden" name="csrf" value={props.csrf} />
            <input type="hidden" name="writes" value={props.writesKilled ? 'release' : 'block'} />
            <Button variant={props.writesKilled ? 'default' : 'reject'}>
              {props.writesKilled ? 'Allow writes again' : 'Block all writes'}
            </Button>
          </form>
        ) : (
          ''
        )}
      </section>

      <section aria-labelledby="pending-heading">
        <h2 id="pending-heading">Writes waiting for a second person</h2>
        {props.pending.length ? (
          <Table caption="Pending approvals" id="pending" columns={['Tool', 'Requested by', 'Created (UTC)', 'Review']}>
            {props.pending.map((a) => (
              <tr>
                <td>
                  <code>{a.tool}</code>
                </td>
                <td>{a.principal}</td>
                <td>{a.createdAt}</td>
                <td>
                  <a href={`/projects/${id}/approve/${a.id}`}>Review {a.tool}</a>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <p>No pending approvals.</p>
        )}
      </section>
    </Layout>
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
    <Layout title={`Audit · ${props.project.name}`} user={props.user} csrf={props.csrf} brand={BRAND}>
      <ProjectNav id={props.project.id} current="audit" user={props.user} />
      <h1>Audit log: {props.project.name}</h1>
      <p>This project's own chain. Read-only.</p>
      <ChainBanner status={props.status} jump={false} />
      {props.cases.length ? (
        <Table
          caption="Cases (newest first)"
          id="cases"
          columns={['Started (UTC)', 'Principal', 'Tools', 'Policies', 'Result', 'Correlation id']}
        >
          {props.cases.map((x) => (
            <tr data-correlation={x.correlationId}>
              <td>{x.startedAt}</td>
              <td>{x.principal || '-'}</td>
              <td>{x.tools.join(', ') || x.entries.map((e) => String(e.data?.type ?? e.kind)).join(', ')}</td>
              <td>{x.policies.join(', ') || '-'}</td>
              <td>{x.lastResult}</td>
              <td>
                <code>{x.correlationId}</code>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>No entries yet.</p>
      )}
    </Layout>
  );
}

const STATUS_TONE: Record<FlowStatus, 'ok' | 'warn' | 'neutral'> = {
  done: 'ok',
  'needs-human': 'warn',
  waiting: 'neutral',
  'not-started': 'neutral',
};

const listOr = (xs: string[], none: string) => (xs.length ? xs.join(', ') : none);

/** One stage card: title, status as text, what Legacy Bridge did there, the real artifact and where it is handled. */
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
      <h2>
        <span class="flow-step">Step {props.n} of 8</span>
        {props.title}
      </h2>
      <p class="flow-status">
        Status:{' '}
        <span class={`ui-badge ui-badge-${STATUS_TONE[stage.status]}`} data-flow-status>
          {STATUS_TEXT[stage.status]}
        </span>
      </p>
      <p class="flow-did">{props.did}</p>
      {props.children}
      <p>
        <a href={props.link.href}>{props.link.label}</a>
      </p>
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
  return (
    <Layout
      title={`Build flow · ${f.project.name}`}
      user={props.user}
      csrf={props.csrf}
      brand={BRAND}
      scripts={['/assets/flow.js']}
    >
      <ProjectNav id={id} current="flow" user={props.user} />
      <h1>Build flow: {f.project.name}</h1>
      <p>
        How Legacy Bridge turned <code>{f.description.file}</code> into a guarded, audited MCP endpoint, from the upload
        to the first audited call. Every status below is read from the project folder and its Audit log.
      </p>
      <div class="flow-head">
        <p id="flow-done">
          {done} of {stages.length} stages done
        </p>
        <p>
          <a href={`${base}/flow`}>Refresh</a>
        </p>
      </div>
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
    </Layout>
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
