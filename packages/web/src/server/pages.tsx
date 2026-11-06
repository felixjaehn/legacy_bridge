/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import type { DemoUser } from './users.ts';
import { AGENT_STATEMENT_LABEL, formValue, type ApprovalView } from './view.ts';

const show = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : formValue(v) || '(empty)');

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

interface QuoteItem {
  field: string;
  value: string;
  quote: string;
}

const isQuote = (q: unknown): q is QuoteItem => {
  const x = q as Partial<QuoteItem> | null;
  return !!x && typeof x.field === 'string' && typeof x.value === 'string' && typeof x.quote === 'string';
};

/** Quote with the first literal occurrence of the value marked. Text stays escaped by hono/jsx. */
function Highlighted(props: { quote: string; value: string }) {
  const i = props.value ? props.quote.indexOf(props.value) : -1;
  if (i < 0) return <>{props.quote}</>;
  return (
    <>
      {props.quote.slice(0, i)}
      <mark>{props.value}</mark>
      {props.quote.slice(i + props.value.length)}
    </>
  );
}

function Layout(props: { title: string; user?: DemoUser | undefined; csrf?: string; children?: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{props.title} · Necro-Bridge approvals</title>
        <link rel="stylesheet" href="/assets/app.css" />
        <script src="/assets/approve.js" defer></script>
      </head>
      <body>
        <header>
          <span class="brand">Necro-Bridge · Approvals</span>
          {props.user ? (
            <span>
              Signed in as <strong>{props.user.id}</strong> ·{' '}
              <form method="post" action="/logout">
                <input type="hidden" name="csrf" value={props.csrf ?? ''} />
                <button class="link" type="submit">
                  Sign out
                </button>
              </form>
            </span>
          ) : (
            ''
          )}
        </header>
        <main>{props.children}</main>
        <footer>
          Every decision is recorded in the Book of the Dead. Local demo with invented data. Works with SAP systems; not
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
        <label for="password">Password{props.devLogin ? ' (only for users that have one)' : ''}</label>
        <input id="password" type="password" name="password" autocomplete="current-password" />
        <div class="actions">
          <button type="submit">Sign in</button>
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
        <table>
          <thead>
            <tr>
              <th scope="col">Tool</th>
              <th scope="col">System</th>
              <th scope="col">Requested by</th>
              <th scope="col">Requested at (UTC)</th>
              <th scope="col">Expires (UTC)</th>
              <th scope="col">Review</th>
            </tr>
          </thead>
          <tbody>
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
                  <a href={`/approve/${a.id}`}>Review {a.awaitingSecondApproval ? '(second approval)' : ''}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Layout>
  );
}

export function NotFoundPage(props: { user?: DemoUser; csrf?: string; message: string }) {
  return (
    <Layout title="Not found" user={props.user} csrf={props.csrf ?? ''}>
      <h1>Approval not found</h1>
      <p>{props.message}</p>
      <p>
        <a href="/approvals">Back to pending approvals</a>
      </p>
    </Layout>
  );
}

export function ApprovalPage(props: { view: ApprovalView; user: DemoUser; csrf: string; error?: string }) {
  const v = props.view;
  const own = props.user.id === v.principal;
  const isApprover = props.user.roles.includes('approver');
  const canDecide = v.status === 'pending' && !own && isApprover && v.approver !== props.user.id;
  const editable = canDecide && !v.awaitingSecondApproval;

  return (
    <Layout title={`Review ${v.tool}`} user={props.user} csrf={props.csrf}>
      <h1>
        Review change: <code>{v.tool}</code> on {v.system}
      </h1>
      <p class="meta">
        <span class={`status status-${v.status}`}>{v.status}</span> · requested by <strong>{v.principal}</strong> at{' '}
        {v.createdAt} UTC · expires {v.expiresAt} UTC · approval id <code>{v.id}</code>
      </p>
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

      <form method="post" action={`/approve/${v.id}`} data-approval="">
        <input type="hidden" name="csrf" value={props.csrf} />
        <h2>Parameters to be written</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Parameter</th>
              <th scope="col">Proposed by the agent</th>
              <th scope="col">Approved value</th>
            </tr>
          </thead>
          <tbody>
            {v.parameters.map((p) => (
              <tr class={p.corrected ? 'changed' : ''}>
                <th scope="row">
                  <code>{p.name}</code>
                </th>
                <td>
                  <code>{show(p.proposed)}</code>
                </td>
                <td>
                  {editable && !p.sensitive ? (
                    <input
                      type="text"
                      name={`approved.${p.name}`}
                      value={formValue(p.approved)}
                      data-proposed={formValue(p.proposed)}
                      aria-label={`Approved value for ${p.name}`}
                    />
                  ) : (
                    <code>
                      {show(p.approved)}
                      {p.sensitive ? ' (sensitive, masked)' : ''}
                    </code>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {v.dryRun !== undefined ? (
          <>
            <h2>Dry run result from the target system</h2>
            <pre>{JSON.stringify(v.dryRun, null, 2)}</pre>
          </>
        ) : (
          <p class="meta">The target system offers no dry run for this operation.</p>
        )}

        {v.checks.length ? (
          <>
            <h2>Checks</h2>
            <ul class="checks">
              {v.checks.map((c) =>
                isCheck(c) ? (
                  <li class={`check check-${c.status}`} data-check={c.id} data-check-status={c.status}>
                    <span class="light" aria-hidden="true"></span>
                    <strong>{c.label}</strong> <span class="check-status">({c.status})</span>: {c.reason}
                  </li>
                ) : (
                  <li>
                    <code>{JSON.stringify(c)}</code>
                  </li>
                ),
              )}
            </ul>
          </>
        ) : (
          ''
        )}

        {v.status !== 'pending' ? <Decision view={v} /> : ''}

        {canDecide ? (
          <>
            <label for="reason">Reason (required to reject)</label>
            <textarea id="reason" name="reason" rows={3} maxlength={500}></textarea>
            <div class="actions">
              <button class="approve" type="submit" name="verdict" value="approve">
                {v.awaitingSecondApproval ? 'Confirm as second approver' : 'Approve'}
              </button>
              <button class="reject" type="submit" name="verdict" value="reject">
                Reject
              </button>
            </div>
          </>
        ) : (
          ''
        )}
      </form>

      <UntrustedData view={v} />
      <p>
        <a href="/approvals">Back to pending approvals</a>
      </p>
    </Layout>
  );
}

function Decision(props: { view: ApprovalView }) {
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
            {c.field}: agent proposed {show(c.proposed)}, human set {show(c.approved)}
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
  const evidence = Object.entries(v.evidence).filter(([k]) => k !== 'checks' && !(k === 'quotes' && quotes.length));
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
              <strong>{q.field}</strong>: <Highlighted quote={q.quote} value={q.value} />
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
