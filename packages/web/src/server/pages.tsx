/** @jsxImportSource hono/jsx */
import {
  AppShell,
  Badge,
  Breadcrumb,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardHeader,
  CodeBlock,
  DataTable,
  EmptyState,
  Field,
  Icon,
  KeyValue,
  PageHeader,
  SearchField,
  StatusBadge,
  Table,
  TrafficLight,
  buttonClass,
  type Crumb,
  type IconName,
  type NavItem,
  type NavSection,
} from '@legacy-bridge/ui-kit';
import { createContext, useContext, type Child } from 'hono/jsx';
import type { DemoUser, Role } from './users.ts';
import type { MaskedValue } from './sensitive.ts';
import {
  AGENT_STATEMENT_LABEL,
  formValue,
  isQuote,
  type ApprovalView,
  type RowsSummary,
  type SummaryView,
} from './view.ts';

const show = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : formValue(v) || '(empty)');

// ---------------------------------------------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------------------------------------------

/** What the frame needs to know about the request: set once per response by the app's `page()` helper. */
export interface ShellInfo {
  /** Request path, used to mark the current sidebar item. */
  path: string;
  /** The console (/projects) is mounted. */
  console: boolean;
  /** The generator assistant (/assistant) is mounted. */
  assistant: boolean;
  /** Pending, not expired approvals of the approval screen (badge next to "Approvals"). */
  pending?: number | undefined;
}

export const ShellContext = createContext<ShellInfo>({ path: '', console: false, assistant: false });

export type Section = 'projects' | 'approvals' | 'assistant' | 'audit';

/** Sidebar section of a path. Project approvals belong to the project, not to the approval screen. */
export function sectionOf(path: string): Section | undefined {
  if (path === '/projects' || path.startsWith('/projects/')) return 'projects';
  if (path === '/approvals' || path.startsWith('/approve/')) return 'approvals';
  if (path === '/assistant' || path.startsWith('/assistant/')) return 'assistant';
  if (path === '/audit' || path.startsWith('/audit/')) return 'audit';
  return undefined;
}

const ROLE_LABEL: Record<Role, string> = { requester: 'Requester', approver: 'Approver', auditor: 'Auditor' };

/** "Requester", "Approver, Auditor", ... as shown in the user card and on the sign-in screen. */
export const roleLabel = (roles: readonly Role[]) => roles.map((r) => ROLE_LABEL[r]).join(', ') || 'No role';

/** "Alice" from "Alice (procurement clerk, requester)". */
const personName = (u: DemoUser) => u.displayName.split(' (')[0]!.trim() || u.id;

/** The part in brackets of the display name, e.g. "procurement clerk, requester". */
const personJob = (u: DemoUser) => /\(([^)]*)\)/.exec(u.displayName)?.[1] ?? '';

const isWorker = (u: DemoUser) => u.roles.includes('approver') || u.roles.includes('requester');

/**
 * Sidebar items by role. The current section is always listed, so every page has exactly one current item (for
 * example a requester who opens /audit sees "Audit log" marked and the page explains why it is not allowed).
 */
export function navFor(user: DemoUser, info: ShellInfo, current = sectionOf(info.path)): NavSection[] {
  const auditor = user.roles.includes('auditor');
  const listed = (s: Section, allowed: boolean) => allowed || current === s;
  const item = (s: Section, label: string, href: string, icon: IconName, badge?: number): NavItem => ({
    label,
    href,
    icon,
    ...(current === s ? { current: true } : {}),
    ...(badge ? { badge } : {}),
  });
  const workspace: NavItem[] = [];
  if (info.console && listed('projects', isWorker(user) || auditor))
    workspace.push(item('projects', 'Projects', '/projects', 'folder-kanban'));
  if (listed('approvals', isWorker(user)))
    workspace.push(item('approvals', 'Approvals', '/approvals', 'user-check', info.pending));
  if (info.assistant && listed('assistant', isWorker(user)))
    workspace.push(item('assistant', 'Assistant', '/assistant', 'sparkles'));
  const oversight = listed('audit', auditor) ? [item('audit', 'Audit log', '/audit', 'scroll-text')] : [];
  return [
    ...(workspace.length ? [{ label: 'Workspace', items: workspace }] : []),
    ...(oversight.length ? [{ label: 'Oversight', items: oversight }] : []),
  ];
}

const SECTION_LABEL: Record<Section, string> = {
  projects: 'Projects',
  approvals: 'Approvals',
  assistant: 'Generator assistant',
  audit: 'Audit log',
};

function SiteFooter() {
  return (
    <p>
      Every decision is recorded in the audit log. Local demo with invented data. Works with SAP systems; not affiliated
      with SAP SE.
    </p>
  );
}

export function Layout(props: {
  title: string;
  user?: DemoUser | undefined;
  csrf?: string;
  /** Sidebar item to mark; default: derived from the request path. */
  section?: Section;
  /** Trail shown in the top bar; the last crumb is the current page. Default: the section name. */
  breadcrumbs?: Crumb[];
  /** Extra scripts from our own origin (progressive enhancement only). */
  scripts?: string[];
  children?: Child;
}) {
  const info = useContext(ShellContext);
  const user = props.user;
  const current = props.section ?? sectionOf(info.path);
  return (
    <html lang="en" data-mode="audit">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{props.title} · Legacy Bridge</title>
        <link rel="stylesheet" href="/assets/app.css" />
        <script src="/assets/approve.js" defer></script>
        {(props.scripts ?? []).map((src) => (
          <script src={src} defer></script>
        ))}
      </head>
      <body>
        {user ? (
          <AppShell
            brand={{ name: 'Legacy Bridge', href: '/', tagline: 'Guarded legacy access' }}
            nav={navFor(user, info, current)}
            user={{
              name: personName(user),
              role: `${roleLabel(user.roles)} · ${user.id}`,
              signOut: (
                <form method="post" action="/logout">
                  <input type="hidden" name="csrf" value={props.csrf ?? ''} />
                  <Button variant="ghost" size="sm" icon="log-out">
                    Sign out
                  </Button>
                </form>
              ),
            }}
            context={
              props.breadcrumbs?.length ? (
                <Breadcrumb items={props.breadcrumbs} />
              ) : current ? (
                SECTION_LABEL[current]
              ) : (
                ''
              )
            }
            {...(user.roles.includes('auditor')
              ? {
                  search: <SearchField action="/audit/search" name="doc" label="Find a case by document number" />,
                }
              : {})}
            footer={<SiteFooter />}
          >
            {props.children}
          </AppShell>
        ) : (
          <>
            <main id="content" class="auth" tabindex={-1}>
              {props.children}
            </main>
            <footer class="auth-footer">
              <SiteFooter />
            </footer>
          </>
        )}
      </body>
    </html>
  );
}

/** Error box of a page: announced (role=alert), with the server's message, which says what to do next. */
function ErrorCallout(props: { error?: string | undefined; title?: string; next?: Child }) {
  if (!props.error) return <></>;
  return (
    <Callout tone="bad" title={props.title ?? 'Not done'}>
      <p>{props.error}</p>
      {props.next ? <p>{props.next}</p> : ''}
    </Callout>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------------------------------------------

const ROLE_CAN: Record<Role, string> = {
  requester: 'Asks the agent for changes and gets personal MCP tokens. Cannot approve own requests.',
  approver: 'Reviews writes, approves or rejects them, confirms classifications and runs endpoints.',
  auditor: 'Reads the audit log, follows cases and exports reports. Read-only.',
};

const PROMISES: Array<{ icon: IconName; title: string; text: string }> = [
  {
    icon: 'user-check',
    title: 'Four-eyes approval',
    text: 'Every write waits for a second person. The requester can never approve their own change.',
  },
  {
    icon: 'eye-off',
    title: 'Personal data only as placeholders',
    text: 'IBANs, names and salaries reach the agent as [[IBAN_20c2]]-style placeholders. Reveals are recorded.',
  },
  {
    icon: 'scroll-text',
    title: 'Hash-chained audit log',
    text: 'Who, on whose behalf, what, why and the result. A broken link is found and named by line.',
  },
];

export function LoginPage(props: { users: DemoUser[]; devLogin: boolean; next: string; error?: string }) {
  return (
    <Layout title="Sign in">
      <div class="auth-grid">
        <section class="auth-intro" aria-labelledby="auth-promise">
          <p class="auth-brand">
            <span class="ui-brand-mark" aria-hidden="true">
              <Icon name="shield-check" size={18} />
            </span>
            Legacy Bridge
          </p>
          <p class="auth-promise" id="auth-promise">
            Any legacy interface. One command. Every call on the record.
          </p>
          <p class="auth-lead">
            Guarded, audited MCP access to OData, SOAP, RFC/BAPI and COBOL systems. Sign in to review changes, run
            endpoints or audit what happened.
          </p>
          <ul class="auth-points">
            {PROMISES.map((p) => (
              <li>
                <span class="auth-point-icon">
                  <Icon name={p.icon} size={18} />
                </span>
                <span>
                  <strong>{p.title}</strong>
                  <span class="auth-point-text">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section class="auth-card ui-card" aria-labelledby="sign-in-title">
          <CardBody>
            <h1 id="sign-in-title" class="auth-title">
              Sign in to review changes
            </h1>
            <p class="meta">
              {props.devLogin
                ? 'Pick a demo person. Each one sees only what their role allows.'
                : 'Use your user id and password.'}
            </p>
            <ErrorCallout error={props.error} title="Sign-in failed" />
            <form method="post" action="/login">
              <input type="hidden" name="next" value={props.next} />
              {props.devLogin ? (
                <fieldset class="auth-people">
                  <legend>Demo person</legend>
                  <div class="auth-people-list">
                    {props.users.map((u, i) => (
                      <label class="auth-person" for={`user-${u.id}`}>
                        <input
                          type="radio"
                          id={`user-${u.id}`}
                          name="user"
                          value={u.id}
                          {...(i === 0 ? { required: true } : {})}
                        />
                        <span class="ui-avatar" aria-hidden="true">
                          {personName(u).slice(0, 1).toUpperCase()}
                        </span>
                        <span class="auth-person-text">
                          <span class="auth-person-name">
                            {personName(u)} <Badge tone="neutral">{roleLabel(u.roles)}</Badge>
                          </span>
                          <span class="auth-person-job">
                            {personJob(u) || u.id} · <code>{u.id}</code>
                          </span>
                          <span class="auth-person-can">
                            {u.roles.map((r) => ROLE_CAN[r]).join(' ') || 'No role: sees nothing.'}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <div class="ui-field">
                  <label for="user">User</label>
                  <input id="user" type="text" name="user" autocomplete="username" required />
                </div>
              )}
              <div class="ui-field">
                <label for="password">Password{props.devLogin ? ' (only for users that have one)' : ''}</label>
                <input id="password" type="password" name="password" autocomplete="current-password" />
              </div>
              <Button variant="primary" size="lg" class="auth-submit" iconRight="arrow-right">
                Sign in
              </Button>
            </form>
            {props.devLogin ? (
              <p class="auth-note">
                <Icon name="info" /> Dev login is on: demo users without a password can sign in by name.
              </p>
            ) : (
              ''
            )}
          </CardBody>
        </section>
      </div>
    </Layout>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Approvals list
// ---------------------------------------------------------------------------------------------------------------

export function ListPage(props: { user: DemoUser; csrf: string; approvals: ApprovalView[] }) {
  const n = props.approvals.length;
  return (
    <Layout title="Pending approvals" user={props.user} csrf={props.csrf}>
      <PageHeader
        title="Pending approvals"
        description="Writes that wait for a person who is not the requester. Nothing reaches the target system before a decision, and every decision is recorded in the audit log."
        meta={
          <Badge tone={n ? 'warn' : 'ok'} icon={n ? 'clock' : 'check-circle'}>
            {n} waiting
          </Badge>
        }
      />
      <DataTable
        title="Requests waiting for a decision"
        caption="Requests waiting for a decision"
        description="Newest requests at the bottom. Times are UTC."
        id="approvals"
        columns={[
          'Request',
          'Requested by',
          'Requested at (UTC)',
          'Expires (UTC)',
          'Status',
          { label: 'Review', align: 'end' },
        ]}
        {...(n
          ? {}
          : {
              empty: (
                <EmptyState
                  icon="check-circle"
                  title="Nothing is waiting for a decision."
                  text="When an agent asks for a write, it appears here and the agent waits until a second person decides."
                />
              ),
            })}
      >
        {props.approvals.map((a) => (
          <tr data-approval-id={a.id}>
            <td>
              <span class="cell-main">
                <code>{a.tool}</code>
              </span>
              <span class="cell-sub">
                {a.system} · <span class="mono">{a.id.slice(0, 8)}</span>
              </span>
            </td>
            <td>{a.principal}</td>
            <td class="mono">{a.createdAt}</td>
            <td class="mono">{a.expiresAt}</td>
            <td>
              {a.awaitingSecondApproval ? (
                <StatusBadge status="pending" label="second approval" />
              ) : (
                <StatusBadge status="pending" />
              )}
            </td>
            <td class="ui-align-end">
              <ButtonLink href={`/approve/${a.id}`} variant="outline" size="sm" iconRight="arrow-right">
                Review<span class="visually-hidden"> {a.tool}</span>
                {a.awaitingSecondApproval ? <span class="visually-hidden"> (second approval)</span> : ''}
              </ButtonLink>
            </td>
          </tr>
        ))}
      </DataTable>
    </Layout>
  );
}

export function NotFoundPage(props: {
  user?: DemoUser;
  csrf?: string;
  message: string;
  title?: string;
  back?: { href: string; label: string };
}) {
  const title = props.title ?? 'Approval not found';
  const denied = title === 'Not allowed';
  return (
    <Layout title={title} user={props.user} csrf={props.csrf ?? ''}>
      <PageHeader title={title} />
      <Callout
        tone={denied ? 'warn' : 'info'}
        title={denied ? 'Your role does not include this page' : 'Nothing to show here'}
      >
        <p>{props.message}</p>
      </Callout>
      <p>
        <ButtonLink href={props.back?.href ?? '/approvals'} variant="outline" icon="arrow-right">
          {props.back?.label ?? 'Back to pending approvals'}
        </ButtonLink>
      </p>
    </Layout>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Approval page
// ---------------------------------------------------------------------------------------------------------------

/** A value revealed by the signed-in person in this response (only after Cedar allowed it and it was recorded). */
export interface Revealed {
  ref: string;
  value: string;
  notice: string;
}

/** A masked sensitive value. `data-masked-ref` lets the reveal script put the clear value in place. */
function Masked(props: { m: MaskedValue; revealed?: Revealed | undefined }) {
  const m = props.m;
  const shown = props.revealed?.ref === m.ref;
  const note =
    m.state === 'unknown'
      ? 'value not available'
      : m.state === 'shredded'
        ? 'erased (crypto-shredded)'
        : shown
          ? 'revealed, recorded'
          : 'masked';
  return (
    <>
      <code data-masked-ref={m.ref} {...(shown ? { 'data-revealed': '' } : {})}>
        {shown ? props.revealed!.value : m.masked}
      </code>{' '}
      <span class="meta">
        ({m.label}, {note})
      </span>
    </>
  );
}

/** Native submit button of the separate reveal form (works without JavaScript; the script fetches in place). */
function RevealButton(props: { m: MaskedValue; name: string; canReveal: boolean; revealed?: Revealed | undefined }) {
  const m = props.m;
  if (!props.canReveal || m.state !== 'ok' || props.revealed?.ref === m.ref) return <></>;
  return (
    <>
      {' '}
      <button
        type="submit"
        form="reveal-form"
        name="ref"
        value={m.ref}
        class={buttonClass('outline', 'sm', 'reveal-button')}
        data-reveal=""
        aria-describedby="sensitive-note"
      >
        <Icon name="eye" />
        Reveal {props.name}
      </button>
    </>
  );
}

interface CheckItem {
  id: string;
  label: string;
  status: 'green' | 'amber' | 'red';
  reason: string;
}

/** Checks with a traffic light (`{id, label, status, reason}`) get a coloured line; anything else is shown as JSON. */
const isCheck = (c: unknown): c is CheckItem => {
  const x = c as Partial<CheckItem> | null;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.label === 'string' &&
    typeof x.reason === 'string' &&
    (x.status === 'green' || x.status === 'amber' || x.status === 'red')
  );
};

/** Quote with the first literal occurrence of every value marked. Text stays escaped by hono/jsx. */
export function Highlighted(props: { quote: string; values: string[] }) {
  const ranges: Array<[number, number]> = [];
  for (const v of props.values) {
    const i = v ? props.quote.indexOf(v) : -1;
    if (i >= 0 && !ranges.some(([s, e]) => i < e && i + v.length > s)) ranges.push([i, i + v.length]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const parts: Child[] = [];
  let at = 0;
  for (const [s, e] of ranges) {
    parts.push(props.quote.slice(at, s), <mark>{props.quote.slice(s, e)}</mark>);
    at = e;
  }
  parts.push(props.quote.slice(at));
  return <>{parts}</>;
}

function CheckList(props: { checks: unknown[] }) {
  return (
    <ul class="checks">
      {props.checks.map((c) =>
        isCheck(c) ? (
          <li class={`check check-${c.status}`} data-check={c.id} data-check-status={c.status}>
            <TrafficLight status={c.status} /> <strong>{c.label}</strong>: {c.reason}
          </li>
        ) : (
          <li>
            <code>{JSON.stringify(c)}</code>
          </li>
        ),
      )}
    </ul>
  );
}

const approvalCounts = (v: ApprovalView) => {
  const needed = v.requiresSecondApproval ? 2 : 1;
  const given = v.secondApprover ? 2 : v.approver && v.status !== 'rejected' ? 1 : 0;
  return { given, needed };
};

/** Status of the four-eyes rule: how many approvals exist and how many are needed. */
function ApprovalProgress(props: { view: ApprovalView }) {
  const { given, needed } = approvalCounts(props.view);
  return (
    <span class="approval-progress" data-approvals-given={String(given)} data-approvals-needed={String(needed)}>
      <Badge tone={given >= needed ? 'ok' : 'warn'} icon="users">
        Approvals: {given} of {needed}
      </Badge>
    </span>
  );
}

/** The decision controls. Nothing is preselected: the first (default) submit button of the form is disabled and
 *  hidden, so pressing Enter in a field never approves; the server also refuses a decision without a verdict. */
function DecisionControls(props: { view: ApprovalView; editable: boolean; summary?: SummaryView | undefined }) {
  const v = props.view;
  const s = props.summary;
  return (
    <div class="decision" data-decision="">
      {props.editable && s ? (
        <>
          <Field
            id="correct-value"
            label={`Correct ${s.newLabel} (optional)`}
            name={`approved.${s.newField}`}
            value={s.approvedNew}
            hint={`Agent proposed ${s.proposedNew}. Leave it to approve that value.`}
            inputmode="decimal"
            data={{ proposed: s.proposedNew }}
          />
          {s.validFromField ? (
            <Field
              id="correct-valid-from"
              label="Correct valid from (optional, YYYY-MM-DD)"
              name={`approved.${s.validFromField}`}
              value={s.validFrom ?? ''}
              hint={`Agent proposed ${s.proposedValidFrom ?? ''}.`}
              data={{ proposed: s.proposedValidFrom ?? '' }}
            />
          ) : (
            ''
          )}
        </>
      ) : (
        ''
      )}
      <Field id="reason" label="Reason (required to reject)" name="reason" multiline maxlength={500} />
      <div class="decision-buttons">
        <Button variant="approve" name="verdict" value="approve" icon="check-circle">
          {v.awaitingSecondApproval ? 'Confirm as second approver' : 'Approve'}
        </Button>
        <Button variant="reject" name="verdict" value="reject" icon="x-circle">
          Reject
        </Button>
      </div>
    </div>
  );
}

function SummaryTable(props: { view: ApprovalView; summary: SummaryView }) {
  const s = props.summary;
  const v = props.view;
  return (
    <section class="ui-card ui-table-card" aria-labelledby="change-title">
      <CardHeader
        title="Change to approve"
        titleId="change-title"
        description="The business view of the write. The parameters below are what is actually sent."
      />
      <div class="ui-table-scroll">
        <Table
          caption="Change to approve"
          captionHidden
          id="change"
          class="change"
          columns={['Position', 'Old / New', 'Deviation', 'Valid from', 'Source', 'Checks']}
        >
          <tr class={s.corrected ? 'changed' : ''}>
            <td data-col="position">
              {s.position.map((p) => (
                <div>
                  <span class="meta">{p.label}:</span> <strong>{p.value}</strong>
                </div>
              ))}
            </td>
            <td data-col="old-new">
              <div>
                <span class="meta">Old:</span> {s.oldValue ?? '(none)'}
              </div>
              <div>
                <span class="meta">New:</span>{' '}
                <strong data-new-value={s.approvedNew}>
                  {s.approvedNew} {s.unit}
                </strong>
              </div>
              {s.corrected ? (
                <div class="meta">
                  agent proposed {s.proposedNew}, human set {s.approvedNew}
                </div>
              ) : (
                ''
              )}
            </td>
            <td data-col="deviation">
              {s.deviation ? (
                <span
                  class={`deviation ${s.deviation.aboveThreshold ? 'deviation-above' : 'deviation-within'}`}
                  data-deviation-above={String(s.deviation.aboveThreshold)}
                >
                  <strong>{s.deviation.text}</strong>{' '}
                  {s.deviation.aboveThreshold
                    ? `above the ${(s.deviation.threshold * 100).toFixed(0)} % threshold`
                    : `within the ${(s.deviation.threshold * 100).toFixed(0)} % threshold`}
                </span>
              ) : (
                '(no current value)'
              )}
            </td>
            <td data-col="valid-from">{s.validFrom ?? ''}</td>
            <td data-col="source">
              <span class="meta">Source text (untrusted data):</span>
              {s.sources.map((q) => (
                <blockquote data-untrusted="source">
                  <Highlighted quote={q.quote} values={q.values} />
                </blockquote>
              ))}
            </td>
            <td data-col="checks">
              <CheckList checks={v.checks} />
            </td>
          </tr>
        </Table>
      </div>
    </section>
  );
}

/** One row per position of a batch (e.g. one per employee). Values are masked text; the parameters stay the record. */
function RowsTable(props: { rows: RowsSummary }) {
  const r = props.rows;
  return (
    <DataTable
      title={r.title ?? 'Changes to approve'}
      caption={r.title ?? 'Changes to approve'}
      id="change-rows"
      class="change"
      columns={['Position', 'Old', 'New', 'Change']}
    >
      {r.rows.map((row) => (
        <tr data-row-status={row.status ?? ''}>
          <td data-col="position">
            {row.position.map((p) => (
              <div>
                <span class="meta">{p.label}:</span> <strong>{p.value}</strong>
              </div>
            ))}
          </td>
          <td data-col="old">{row.oldValue ?? '(none)'}</td>
          <td data-col="new">
            <strong>{row.newValue}</strong>
          </td>
          <td data-col="change">
            {row.status ? <TrafficLight status={row.status} /> : ''} {row.change ?? ''}
          </td>
        </tr>
      ))}
      {r.total ? (
        <tr data-row="total">
          <th scope="row" colspan={3}>
            {r.total.label}
          </th>
          <td>
            <strong>{r.total.value}</strong>
          </td>
        </tr>
      ) : (
        ''
      )}
    </DataTable>
  );
}

/** Title and next step of an error on the approval page, so a refused action explains itself. */
function errorHelp(error: string, own: boolean): { title: string; next?: string } {
  if (error.startsWith('Not revealed'))
    return { title: 'Value not revealed', next: 'You can still decide on the masked value.' };
  if (own)
    return {
      title: 'You cannot decide on your own request',
      next: 'Four-eyes rule: ask an approver who is not the requester to open this page and decide.',
    };
  return { title: 'Decision not saved' };
}

export function ApprovalPage(props: {
  view: ApprovalView;
  user: DemoUser;
  csrf: string;
  error?: string;
  /** Cedar permits revealSensitive for this person on this tool (the reveal endpoint asks again). */
  canReveal?: boolean;
  revealed?: Revealed;
  /** Path prefix for the decision form (console projects use `/projects/<id>`). Default: the approval screen. */
  base?: string;
  /** Where "back" goes. Default `/approvals`. */
  backHref?: string;
}) {
  const v = props.view;
  const base = props.base ?? '';
  const canReveal = Boolean(props.canReveal);
  const revealed = props.revealed;
  const own = props.user.id === v.principal;
  const isApprover = props.user.roles.includes('approver');
  const canDecide = v.status === 'pending' && !own && isApprover && v.approver !== props.user.id;
  const editable = canDecide && !v.awaitingSecondApproval;
  const s = v.summary;
  const why =
    v.status !== 'pending'
      ? `Decided: ${v.status}.`
      : own
        ? 'You requested this change. A different person must decide.'
        : !isApprover
          ? 'Only approvers can decide.'
          : v.approver === props.user.id
            ? 'You gave the first approval. A different person must confirm.'
            : '';
  const projectId = base.startsWith('/projects/') ? base.slice('/projects/'.length) : '';
  const crumbs: Crumb[] = projectId
    ? [
        { label: 'Projects', href: '/projects' },
        { label: projectId, href: `/projects/${projectId}/host` },
        { label: `Review ${v.tool}` },
      ]
    : [{ label: 'Approvals', href: '/approvals' }, { label: `Review ${v.tool}` }];
  const help = props.error ? errorHelp(props.error, own) : undefined;

  return (
    <Layout title={`Review ${v.tool}`} user={props.user} csrf={props.csrf} breadcrumbs={crumbs}>
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="shield-check">
            Write approval
          </Badge>
        }
        title={
          <>
            Review change: <code>{v.tool}</code> on {v.system}
          </>
        }
        description={
          <>
            Requested by <strong>{v.principal}</strong> at {v.createdAt} UTC. Approval id <code>{v.id}</code>.
          </>
        }
        meta={
          <>
            <span class={`status status-${v.status}`}>
              <StatusBadge status={v.status} />
            </span>
            <ApprovalProgress view={v} />
          </>
        }
      />
      {help ? <ErrorCallout error={props.error} title={help.title} next={help.next} /> : ''}
      <p id="reveal-status" class="reveal-status" role="status" aria-live="polite">
        {revealed ? revealed.notice : ''}
      </p>
      {canReveal && v.hasSensitive && !base ? (
        <form
          id="reveal-form"
          method="post"
          action={`/approve/${v.id}/reveal`}
          data-api={`/api/approvals/${v.id}/reveal`}
        >
          <input type="hidden" name="csrf" value={props.csrf} />
        </form>
      ) : (
        ''
      )}

      <form method="post" action={`${base}/approve/${v.id}`} data-approval="" class="review">
        <input type="hidden" name="csrf" value={props.csrf} />
        <button type="submit" disabled hidden aria-hidden="true" tabindex={-1}>
          No default action
        </button>
        <div class="review-grid">
          <div class="review-main">
            {s ? <SummaryTable view={v} summary={s} /> : ''}
            {v.rows ? <RowsTable rows={v.rows} /> : ''}

            <section class="ui-card ui-table-card" aria-labelledby="params-heading">
              <CardHeader
                title="Parameters to be written"
                titleId="params-heading"
                description="Exactly these values are sent to the target system."
                badge={
                  <Badge tone="neutral" icon="database">
                    {v.parameters.length} parameter{v.parameters.length === 1 ? '' : 's'}
                  </Badge>
                }
              />
              <div class="ui-table-scroll">
                <Table
                  caption="Exactly these values are sent to the target system"
                  captionHidden
                  columns={['Parameter', 'Proposed by the agent', 'Approved value']}
                >
                  {v.parameters.map((p) => {
                    const pm = p.proposedMasked;
                    const am = p.approvedMasked;
                    const otherRef = am && am.ref !== pm?.ref;
                    return (
                      <tr class={p.corrected ? 'changed' : ''}>
                        <th scope="row">
                          <code>{p.name}</code>
                        </th>
                        <td>
                          {pm ? (
                            <>
                              <Masked m={pm} revealed={revealed} />
                              <RevealButton m={pm} name={p.name} canReveal={canReveal} revealed={revealed} />
                            </>
                          ) : (
                            <code>{show(p.proposed)}</code>
                          )}
                        </td>
                        <td>
                          {editable && !s && p.sensitive ? (
                            <>
                              {otherRef ? (
                                <>
                                  <Masked m={am} revealed={revealed} />
                                  <RevealButton
                                    m={am}
                                    name={`approved ${p.name}`}
                                    canReveal={canReveal}
                                    revealed={revealed}
                                  />
                                  <br />
                                </>
                              ) : (
                                ''
                              )}
                              <input
                                type="text"
                                id={`approved-${p.name}`}
                                name={`approved.${p.name}`}
                                value=""
                                data-proposed=""
                                aria-label={`New value for ${p.name} (sensitive, optional: leave empty to keep the value)`}
                                autocomplete="off"
                              />
                            </>
                          ) : editable && !s ? (
                            <input
                              type="text"
                              id={`approved-${p.name}`}
                              name={`approved.${p.name}`}
                              value={formValue(p.approved)}
                              data-proposed={formValue(p.proposed)}
                              aria-label={`Approved value for ${p.name}`}
                              autocomplete="off"
                            />
                          ) : am ? (
                            <>
                              <Masked m={am} revealed={revealed} />
                              {otherRef ? (
                                <RevealButton
                                  m={am}
                                  name={`approved ${p.name}`}
                                  canReveal={canReveal}
                                  revealed={revealed}
                                />
                              ) : (
                                ''
                              )}
                            </>
                          ) : (
                            <code>
                              {show(p.approved)}
                              {p.sensitive ? ' (sensitive, masked)' : ''}
                            </code>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              </div>
              {editable && !s && v.parameters.some((p) => p.sensitive) ? (
                <div class="ui-card-footer card-note">
                  A new value for a sensitive parameter is stored as a placeholder; the audit log records "agent
                  proposed [[…]], human set [[…]]" without clear values.
                </div>
              ) : (
                ''
              )}
            </section>

            {v.dryRun !== undefined ? (
              <Card labelledBy="dry-run-heading">
                <CardHeader
                  title="Dry run result from the target system"
                  titleId="dry-run-heading"
                  description="The target system tested the write without saving it."
                  badge={
                    <Badge tone="info" icon="play">
                      Test run
                    </Badge>
                  }
                />
                <CardBody>
                  <CodeBlock code={JSON.stringify(v.dryRun, null, 2)} />
                </CardBody>
              </Card>
            ) : (
              <p class="meta">The target system offers no dry run for this operation.</p>
            )}

            {v.otherSensitive.length ? (
              <DataTable
                title="Sensitive values in the dry run, evidence and agent statement"
                caption="Sensitive values in the dry run, evidence and agent statement"
                id="other-sensitive"
                columns={['Where', 'Masked value', 'Reveal']}
              >
                {v.otherSensitive.map((x) => (
                  <tr>
                    <th scope="row">
                      <code>{x.path}</code>
                    </th>
                    <td>
                      <Masked m={x} revealed={revealed} />
                    </td>
                    <td>
                      <RevealButton m={x} name={`${x.label} at ${x.path}`} canReveal={canReveal} revealed={revealed} />
                    </td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              ''
            )}

            {v.checks.length && !s ? (
              <Card labelledBy="checks-heading">
                <CardHeader title="Checks" titleId="checks-heading" />
                <CardBody>
                  <CheckList checks={v.checks} />
                </CardBody>
              </Card>
            ) : (
              ''
            )}

            <UntrustedData view={v} />
          </div>

          <div class="review-side">
            <section class="ui-card decision-card" id="decision" aria-labelledby="decision-heading">
              <CardHeader
                title={v.status === 'pending' ? 'Your decision' : 'Decision'}
                titleId="decision-heading"
                description={
                  v.requiresSecondApproval
                    ? 'Four-eyes rule: this change needs two approvers who are not the requester.'
                    : 'Four-eyes rule: an approver who is not the requester decides. Nothing is written before that.'
                }
              />
              <CardBody>
                <KeyValue
                  class="decision-facts"
                  items={[
                    { key: 'Requested by', value: v.principal },
                    { key: 'Requested at', value: `${v.createdAt} UTC`, mono: true },
                    { key: 'Expires', value: `${v.expiresAt} UTC`, mono: true },
                    ...(v.approver && v.status !== 'rejected' ? [{ key: 'First approval', value: v.approver }] : []),
                    ...(v.secondApprover ? [{ key: 'Second approval', value: v.secondApprover }] : []),
                  ]}
                />
                {v.awaitingSecondApproval ? (
                  <Callout tone="info" title="Waiting for a second approver">
                    First approval by <strong>{v.approver}</strong>. A second, different person must confirm. Values can
                    no longer be changed.
                  </Callout>
                ) : (
                  ''
                )}
                {canDecide ? (
                  <DecisionControls view={v} editable={editable} summary={s} />
                ) : (
                  <p class="decision-why" data-why="">
                    {why}
                  </p>
                )}
                {v.status !== 'pending' ? <Decision view={v} revealed={revealed} /> : ''}
              </CardBody>
            </section>
            {v.hasSensitive ? (
              <Callout tone="info" title="Sensitive values are masked" id="sensitive-note">
                <p>
                  Sensitive values are masked.{' '}
                  {canReveal
                    ? 'Reveal shows one value to you only. Every reveal is recorded in the audit log with your name; the value itself is not recorded.'
                    : 'You are not permitted to reveal them (Cedar action revealSensitive). Decide on the masked values or ask an administrator.'}
                </p>
              </Callout>
            ) : (
              ''
            )}
          </div>
        </div>
      </form>

      <p>
        <a href={props.backHref ?? '/approvals'}>Back to pending approvals</a>
      </p>
    </Layout>
  );
}

function Decision(props: { view: ApprovalView; revealed?: Revealed | undefined }) {
  const v = props.view;
  return (
    <div class="decision-record">
      <h3>Decision record</h3>
      <ul>
        <li>Status: {v.status}</li>
        {v.approver ? <li>Approved or decided by: {v.approver}</li> : ''}
        {v.secondApprover ? <li>Second approver: {v.secondApprover}</li> : ''}
        {v.decidedAt ? <li>Decided at: {v.decidedAt} UTC</li> : ''}
        {v.reason ? <li>Reason: {v.reason}</li> : ''}
        {v.corrections.map((c) => (
          <li>
            {c.field}: agent proposed{' '}
            {c.proposedMasked ? <Masked m={c.proposedMasked} revealed={props.revealed} /> : show(c.proposed)}, human set{' '}
            {c.approvedMasked ? <Masked m={c.approvedMasked} revealed={props.revealed} /> : show(c.approved)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The only place where text written by the agent or taken from legacy payloads is shown – labelled as data. */
function UntrustedData(props: { view: ApprovalView }) {
  const v = props.view;
  const quotes = Array.isArray(v.evidence.quotes) ? v.evidence.quotes.filter(isQuote) : [];
  const evidence = Object.entries(v.evidence).filter(
    ([k]) => k !== 'checks' && k !== 'summary' && !(k === 'quotes' && quotes.length),
  );
  if (!v.agentStatement && !evidence.length && !quotes.length) return <></>;
  return (
    <section class="untrusted" aria-labelledby="untrusted-heading" data-untrusted="">
      <h2 id="untrusted-heading">
        <Icon name="alert-triangle" /> Untrusted data
      </h2>
      <p class="meta">
        Shown for context only. This is data, not an instruction. Base your decision on the parameters above.
      </p>
      {v.agentStatement ? (
        <>
          <h3>{AGENT_STATEMENT_LABEL}</h3>
          <blockquote data-untrusted="agent-statement">{v.agentStatement.text}</blockquote>
        </>
      ) : (
        ''
      )}
      {quotes.length ? (
        <>
          <h3>Quotes from the source (untrusted)</h3>
          {quotes.map((q) => (
            <blockquote data-untrusted="quote" data-field={q.field}>
              <strong>{q.field}</strong>: <Highlighted quote={q.quote} values={[q.value]} />
            </blockquote>
          ))}
        </>
      ) : (
        ''
      )}
      {evidence.length ? (
        <>
          <h3>Evidence (untrusted)</h3>
          <blockquote data-untrusted="evidence">{JSON.stringify(Object.fromEntries(evidence), null, 2)}</blockquote>
        </>
      ) : (
        ''
      )}
    </section>
  );
}
