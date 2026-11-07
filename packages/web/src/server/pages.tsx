/** @jsxImportSource hono/jsx */
import { Badge, Button, Field, Table, TrafficLight } from '@legacy-bridge/ui-kit';
import type { Child } from 'hono/jsx';
import type { DemoUser } from './users.ts';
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
        class="ui-button ui-button-link"
        data-reveal=""
        aria-describedby="sensitive-note"
      >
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

export function Layout(props: {
  title: string;
  user?: DemoUser | undefined;
  csrf?: string;
  brand?: string;
  /** Extra scripts from our own origin (progressive enhancement only). */
  scripts?: string[];
  children?: Child;
}) {
  const roles = props.user?.roles ?? [];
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
        <header class="site">
          <span class="brand">{props.brand ?? 'Legacy Bridge · Approvals'}</span>
          {props.user ? (
            <nav aria-label="Main">
              {roles.includes('approver') || roles.includes('requester') ? <a href="/approvals">Approvals</a> : ''}
              {roles.includes('auditor') ? <a href="/audit">Audit</a> : ''}
              {roles.includes('approver') || roles.includes('requester') ? <a href="/assistant">Assistant</a> : ''}
              <span>
                Signed in as <strong>{props.user.id}</strong> ·{' '}
                <form method="post" action="/logout">
                  <input type="hidden" name="csrf" value={props.csrf ?? ''} />
                  <Button variant="link">Sign out</Button>
                </form>
              </span>
            </nav>
          ) : (
            ''
          )}
        </header>
        <main>{props.children}</main>
        <footer class="site">
          Every decision is recorded in the audit log. Local demo with invented data. Works with SAP systems; not
          affiliated with SAP SE.
        </footer>
      </body>
    </html>
  );
}

export function LoginPage(props: { users: DemoUser[]; devLogin: boolean; next: string; error?: string }) {
  return (
    <Layout title="Sign in">
      <h1>Sign in to review changes</h1>
      {props.error ? (
        <p class="error" role="alert">
          {props.error}
        </p>
      ) : (
        ''
      )}
      <form method="post" action="/login">
        <input type="hidden" name="next" value={props.next} />
        <div class="ui-field">
          <label for="user">User</label>
          {props.devLogin ? (
            <select id="user" name="user" required>
              <option value="">Choose a demo user</option>
              {props.users.map((u) => (
                <option value={u.id}>{u.displayName}</option>
              ))}
            </select>
          ) : (
            <input id="user" type="text" name="user" autocomplete="username" required />
          )}
        </div>
        <div class="ui-field">
          <label for="password">Password{props.devLogin ? ' (only for users that have one)' : ''}</label>
          <input id="password" type="password" name="password" autocomplete="current-password" />
        </div>
        <div class="ui-actions">
          <Button>Sign in</Button>
        </div>
      </form>
      {props.devLogin ? <p class="notice">Dev login is on: demo users without a password can sign in by name.</p> : ''}
    </Layout>
  );
}

export function ListPage(props: { user: DemoUser; csrf: string; approvals: ApprovalView[] }) {
  return (
    <Layout title="Pending approvals" user={props.user} csrf={props.csrf}>
      <h1>Pending approvals</h1>
      {props.approvals.length === 0 ? (
        <p>Nothing is waiting for a decision.</p>
      ) : (
        <Table
          caption="Requests waiting for a decision"
          columns={['Tool', 'System', 'Requested by', 'Requested at (UTC)', 'Expires (UTC)', 'Review']}
        >
          {props.approvals.map((a) => (
            <tr>
              <td>
                <code>{a.tool}</code>
              </td>
              <td>{a.system}</td>
              <td>{a.principal}</td>
              <td>{a.createdAt}</td>
              <td>{a.expiresAt}</td>
              <td>
                <a href={`/approve/${a.id}`}>
                  Review {a.tool}
                  {a.awaitingSecondApproval ? ' (second approval)' : ''}
                </a>
              </td>
            </tr>
          ))}
        </Table>
      )}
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
  return (
    <Layout title={props.title ?? 'Not found'} user={props.user} csrf={props.csrf ?? ''}>
      <h1>{props.title ?? 'Approval not found'}</h1>
      <p>{props.message}</p>
      <p>
        <a href={props.back?.href ?? '/approvals'}>{props.back?.label ?? 'Back to pending approvals'}</a>
      </p>
    </Layout>
  );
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

/** Status of the four-eyes rule: how many approvals exist and how many are needed. */
function ApprovalProgress(props: { view: ApprovalView }) {
  const v = props.view;
  const needed = v.requiresSecondApproval ? 2 : 1;
  const given = v.secondApprover ? 2 : v.approver && v.status !== 'rejected' ? 1 : 0;
  return (
    <p class="meta" data-approvals-given={String(given)} data-approvals-needed={String(needed)}>
      <Badge tone={given >= needed ? 'ok' : 'warn'}>
        Approvals: {given} of {needed}
      </Badge>
      {v.approver && v.status !== 'rejected' ? <> · first approval by {v.approver}</> : ''}
      {v.secondApprover ? <> · second approval by {v.secondApprover}</> : ''}
    </p>
  );
}

/** The decision controls. Nothing is preselected: the first (default) submit button is disabled and hidden, so
 *  pressing Enter in a field never approves; the server also refuses a decision without an explicit verdict. */
function DecisionControls(props: { view: ApprovalView; editable: boolean; summary?: SummaryView }) {
  const v = props.view;
  const s = props.summary;
  return (
    <div class="decision" data-decision="">
      <button type="submit" disabled hidden aria-hidden="true" tabindex={-1}>
        No default action
      </button>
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
      <div class="ui-actions">
        <Button variant="approve" name="verdict" value="approve">
          {v.awaitingSecondApproval ? 'Confirm as second approver' : 'Approve'}
        </Button>
        <Button variant="reject" name="verdict" value="reject">
          Reject
        </Button>
      </div>
    </div>
  );
}

function SummaryTable(props: { view: ApprovalView; summary: SummaryView; actions: Child }) {
  const s = props.summary;
  const v = props.view;
  return (
    <Table
      caption="Change to approve"
      id="change"
      class="change"
      columns={['Position', 'Old / New', 'Deviation', 'Valid from', 'Source', 'Checks', 'Action']}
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
        <td data-col="action">{props.actions}</td>
      </tr>
    </Table>
  );
}

/** One row per position of a batch (e.g. one per employee). Values are masked text; the parameters stay the record. */
function RowsTable(props: { rows: RowsSummary }) {
  const r = props.rows;
  return (
    <Table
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
    </Table>
  );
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

  return (
    <Layout title={`Review ${v.tool}`} user={props.user} csrf={props.csrf}>
      <h1>
        Review change: <code>{v.tool}</code> on {v.system}
      </h1>
      <p class="meta">
        <span class={`status status-${v.status}`} data-status={v.status}>
          <Badge
            tone={v.status === 'pending' ? 'warn' : v.status === 'rejected' || v.status === 'expired' ? 'bad' : 'ok'}
          >
            {v.status}
          </Badge>
        </span>{' '}
        · requested by <strong>{v.principal}</strong> at {v.createdAt} UTC · expires {v.expiresAt} UTC · approval id{' '}
        <code>{v.id}</code>
      </p>
      <ApprovalProgress view={v} />
      {v.requiresSecondApproval ? (
        <p class="notice">Four-eyes rule: this change needs two approvers who are not the requester.</p>
      ) : (
        ''
      )}
      {v.awaitingSecondApproval ? (
        <p class="notice">
          First approval by <strong>{v.approver}</strong>. A second, different person must confirm. Values can no longer
          be changed.
        </p>
      ) : (
        ''
      )}
      {own && v.status === 'pending' ? (
        <p class="notice">You requested this change. A different person must decide.</p>
      ) : (
        ''
      )}
      {!own && !isApprover && v.status === 'pending' ? (
        <p class="notice">You can view this request, but only approvers can decide.</p>
      ) : (
        ''
      )}
      {props.error ? (
        <p class="error" role="alert">
          {props.error}
        </p>
      ) : (
        ''
      )}
      {v.hasSensitive ? (
        <p class="notice" id="sensitive-note">
          Sensitive values are masked.{' '}
          {canReveal
            ? 'Reveal shows one value to you only. Every reveal is recorded in the audit log with your name; the value itself is not recorded.'
            : 'You are not permitted to reveal them (Cedar action revealSensitive). Decide on the masked values or ask an administrator.'}
        </p>
      ) : (
        ''
      )}
      <p id="reveal-status" class="meta" role="status" aria-live="polite">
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

      <form method="post" action={`${base}/approve/${v.id}`} data-approval="">
        <input type="hidden" name="csrf" value={props.csrf} />
        {s ? (
          <SummaryTable
            view={v}
            summary={s}
            actions={canDecide ? <DecisionControls view={v} editable={editable} summary={s} /> : <p>{why}</p>}
          />
        ) : (
          ''
        )}
        {v.rows ? <RowsTable rows={v.rows} /> : ''}

        <h2 id="params-heading">Parameters to be written</h2>
        <Table
          caption="Exactly these values are sent to the target system"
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
                          <RevealButton m={am} name={`approved ${p.name}`} canReveal={canReveal} revealed={revealed} />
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
                        <RevealButton m={am} name={`approved ${p.name}`} canReveal={canReveal} revealed={revealed} />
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
        {editable && !s && v.parameters.some((p) => p.sensitive) ? (
          <p class="meta">
            A new value for a sensitive parameter is stored as a placeholder; the audit log records "agent proposed
            [[…]], human set [[…]]" without clear values.
          </p>
        ) : (
          ''
        )}

        {v.dryRun !== undefined ? (
          <>
            <h2>Dry run result from the target system</h2>
            <pre>{JSON.stringify(v.dryRun, null, 2)}</pre>
          </>
        ) : (
          <p class="meta">The target system offers no dry run for this operation.</p>
        )}

        {v.otherSensitive.length ? (
          <Table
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
          </Table>
        ) : (
          ''
        )}

        {v.checks.length && !s ? (
          <>
            <h2>Checks</h2>
            <CheckList checks={v.checks} />
          </>
        ) : (
          ''
        )}

        {v.status !== 'pending' ? <Decision view={v} revealed={revealed} /> : ''}

        {canDecide && !s ? <DecisionControls view={v} editable={editable} /> : ''}
      </form>

      <UntrustedData view={v} />
      <p>
        <a href={props.backHref ?? '/approvals'}>Back to pending approvals</a>
      </p>
    </Layout>
  );
}

function Decision(props: { view: ApprovalView; revealed?: Revealed | undefined }) {
  const v = props.view;
  return (
    <>
      <h2>Decision</h2>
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
    </>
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
      <h2 id="untrusted-heading">Untrusted data</h2>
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
