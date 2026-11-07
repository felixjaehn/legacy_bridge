/** @jsxImportSource hono/jsx */
import { Button, Field, Table, TrafficLight } from '@legacy-bridge/ui-kit';
import {
  filterQuery,
  type AuditCase,
  type AuditEntry,
  type AuditFilter,
  type CaseSource,
  type ChainLine,
  type ChainStatus,
} from './audit.ts';
import { Layout } from './pages.tsx';
import type { DemoUser } from './users.ts';

const BRAND = 'Legacy Bridge · Audit';
const short = (id: string) => (id.length > 13 ? `${id.slice(0, 8)}…` : id);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Chain light and message. `jump` links to the first broken line of the main auditor view (default on). */
export function ChainBanner(props: { status: ChainStatus; heading?: boolean; jump?: boolean }) {
  const s = props.status;
  const word = s.light === 'red' ? 'broken' : s.light === 'amber' ? 'intact, open actions' : 'intact';
  return (
    <section class={`chain chain-${s.light}`} aria-labelledby="chain-heading" data-chain-light={s.light}>
      <h2 id="chain-heading">Chain status</h2>
      <p>
        <TrafficLight status={s.light} label={word} /> {s.message}
      </p>
      {s.light === 'red' && s.brokenLine && props.jump !== false ? (
        <p>
          <a href={`/audit/line/${s.brokenLine}`} data-jump="first-broken">
            Jump to the first broken entry (line {s.brokenLine})
          </a>
        </p>
      ) : (
        ''
      )}
    </section>
  );
}

function Select(props: { id: string; label: string; options: string[]; value?: string | undefined }) {
  return (
    <div class="ui-field">
      <label for={props.id}>{props.label}</label>
      <select id={props.id} name={props.id}>
        <option value="">Any</option>
        {props.options.map((o) => (
          <option value={o} {...(o === props.value ? { selected: true } : {})}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

export interface FilterOptions {
  person: string[];
  system: string[];
  tool: string[];
  policy: string[];
}

export function AuditHomePage(props: {
  user: DemoUser;
  csrf: string;
  status: ChainStatus;
  cases: AuditCase[];
  total: number;
  filter: AuditFilter;
  options: FilterOptions;
  message?: string;
}) {
  const q = filterQuery(props.filter);
  return (
    <Layout title="Audit" brand={BRAND} user={props.user} csrf={props.csrf}>
      <h1>Audit: Audit log</h1>
      <p class="meta">Read-only view of the hash-chained audit log. Nothing on these pages changes any data.</p>
      <ChainBanner status={props.status} />

      <h2 id="search-heading">Find a case by document number</h2>
      <form method="get" action="/audit/search" aria-labelledby="search-heading">
        <Field
          id="doc"
          label="Document number from the target system"
          name="doc"
          value={props.filter.doc ?? ''}
          hint="For example the condition record number shown in SAP (CDHDR/CDPOS)."
        />
        <div class="ui-actions">
          <Button>Find case</Button>
        </div>
      </form>
      {props.message ? (
        <p class="notice" role="status">
          {props.message}
        </p>
      ) : (
        ''
      )}

      <h2 id="filter-heading">Filter cases</h2>
      <form method="get" action="/audit" aria-labelledby="filter-heading">
        <div class="filters">
          <Select id="person" label="Person" options={props.options.person} value={props.filter.person} />
          <Select id="system" label="System" options={props.options.system} value={props.filter.system} />
          <Select id="tool" label="Tool" options={props.options.tool} value={props.filter.tool} />
          <Select id="policy" label="Policy" options={props.options.policy} value={props.filter.policy} />
        </div>
        <div class="ui-actions">
          <Button>Apply filters</Button>
          <a class="ui-button" href="/audit">
            Clear filters
          </a>
          <a class="ui-button" href={`/audit/export.csv${q ? `?${q}` : ''}`} data-export="csv">
            Export CSV
          </a>
          <a class="ui-button" href={`/audit/export.pdf${q ? `?${q}` : ''}`} data-export="pdf">
            Export PDF
          </a>
        </div>
      </form>

      <h2>Cases</h2>
      <p class="meta" data-case-count={String(props.cases.length)}>
        {props.cases.length} of {props.total} case(s)
      </p>
      {props.cases.length ? (
        <Table
          caption="Cases (one per correlation id), newest first"
          columns={['Case', 'Started (UTC)', 'Principal', 'People', 'System / tool', 'Policies', 'Documents', 'Result']}
        >
          {props.cases.map((c) => (
            <tr class={c.untrusted ? 'after-break' : ''} data-case={c.correlationId}>
              <td>
                <a href={`/audit/case/${c.correlationId}`} aria-label={`Open case ${c.correlationId}`}>
                  <code>{short(c.correlationId)}</code>
                </a>
              </td>
              <td>{c.startedAt}</td>
              <td>{c.principal}</td>
              <td>{c.people.join(', ')}</td>
              <td>
                {c.systems.join(', ')} / {c.tools.join(', ')}
              </td>
              <td>{c.policies.join(', ')}</td>
              <td>{c.documentNumbers.join(', ')}</td>
              <td>
                {c.lastResult}
                {c.untrusted ? ' (after chain break)' : ''}
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>No case matches these filters.</p>
      )}
    </Layout>
  );
}

function approvalText(e: AuditEntry): string {
  const a = e.approval;
  if (!a) return '';
  const second = typeof e.data?.secondApprover === 'string' ? `, second ${e.data.secondApprover}` : '';
  const corr = (a.corrections ?? []).map(
    (c) => `; ${c.field}: agent proposed ${JSON.stringify(c.proposed)}, human set ${JSON.stringify(c.approved)}`,
  );
  return `${a.status}${a.approver ? ` by ${a.approver}` : ''}${second}${a.reason ? `; reason: ${a.reason}` : ''}${corr.join('')}`;
}

export function AuditCasePage(props: {
  user: DemoUser;
  csrf: string;
  status: ChainStatus;
  c: AuditCase;
  sources: CaseSource[];
}) {
  const c = props.c;
  const intents = c.entries.filter((e) => e.intent);
  const lastParams = [...c.entries].reverse().find((e) => e.kind === 'approval' && e.params)?.params;
  const reveals = c.entries.filter(
    (e) => e.kind === 'event' && (e.data?.type === 'pii-revealed' || e.data?.type === 'pii-reveal-denied'),
  );
  return (
    <Layout title={`Case ${short(c.correlationId)}`} brand={BRAND} user={props.user} csrf={props.csrf}>
      <h1>
        Case <code>{c.correlationId}</code>
      </h1>
      <p class="meta">
        Principal <strong>{c.principal || '-'}</strong> · people {c.people.join(', ') || '-'} · documents{' '}
        {c.documentNumbers.join(', ') || '-'} · result {c.lastResult}
      </p>
      <ChainBanner status={props.status} />
      {c.untrusted ? (
        <p class="error" role="alert">
          This case contains entries at or after the first chain break. Treat them as unverified.
        </p>
      ) : (
        ''
      )}

      <Table
        caption="Timeline (oldest first)"
        id="timeline"
        columns={['Entry', 'Time (UTC)', 'Kind', 'Who', 'System / tool', 'Decision', 'Approval', 'Result', 'Hash']}
      >
        {c.entries.map((e) => (
          <tr id={`entry-${e.seq}`} class={e.untrusted ? 'after-break' : ''} data-kind={e.kind}>
            <th scope="row">
              <a href={`/audit/line/${e.line}`}>#{e.seq}</a>
            </th>
            <td>{e.ts}</td>
            <td>{e.kind}</td>
            <td>
              {e.principal ?? ''}
              {e.agent ? ` via ${e.agent.client}${e.agent.model ? ` (${e.agent.model})` : ''}` : ''}
            </td>
            <td>
              {e.system ?? ''}
              {e.tool ? (
                <>
                  {' '}
                  / <code>{e.tool}</code>
                </>
              ) : (
                ''
              )}
            </td>
            <td>{e.decision ? `${e.decision.effect} (${e.decision.policies.join(', ') || 'no policy'})` : ''}</td>
            <td>{approvalText(e)}</td>
            <td data-document={e.result?.documentNumber ?? ''}>
              {e.result
                ? `${e.result.status}${e.result.documentNumber ? `, document ${e.result.documentNumber}` : ''}`
                : ''}
              {typeof e.data?.message === 'string' && !e.approval ? <span class="meta"> {e.data.message}</span> : ''}
            </td>
            <td>
              <code title={e.hash}>{e.hash.slice(0, 12)}</code>
              {e.untrusted ? ' unverified' : ''}
            </td>
          </tr>
        ))}
      </Table>

      {lastParams ? (
        <>
          <h2>Approved parameters (as recorded, sensitive values redacted)</h2>
          <pre>{JSON.stringify(lastParams, null, 2)}</pre>
        </>
      ) : (
        ''
      )}

      {reveals.length ? (
        <Table
          caption="Reveals of sensitive values (who saw which value; the values are not recorded)"
          id="reveals"
          columns={['Entry', 'Time (UTC)', 'Who', 'Approval', 'Field', 'Category', 'Reference', 'Result', 'Policy']}
        >
          {reveals.map((e) => (
            <tr data-reveal-result={e.data?.type === 'pii-revealed' ? 'revealed' : 'denied'}>
              <th scope="row">
                <a href={`/audit/line/${e.line}`}>#{e.seq}</a>
              </th>
              <td>{e.ts}</td>
              <td>{str(e.data?.by)}</td>
              <td>
                <code>{str(e.data?.approvalId)}</code>
              </td>
              <td>
                <code>{str(e.data?.field)}</code>
              </td>
              <td>{str(e.data?.category)}</td>
              <td>
                <code>{str(e.data?.placeholder) || str(e.data?.fingerprint)}</code>
              </td>
              <td>{e.data?.type === 'pii-revealed' ? 'revealed' : `refused: ${e.decision?.reason ?? ''}`}</td>
              <td>{e.decision?.policies.join(', ') || 'no policy (default deny)'}</td>
            </tr>
          ))}
        </Table>
      ) : (
        ''
      )}

      <h2 id="source">Source</h2>
      {props.sources.length ? (
        props.sources.map((s) => (
          <div data-source={s.source?.id ?? ''}>
            <p>
              Approval <code>{s.approval.id}</code> ({s.approval.status}) ·{' '}
              <a href={`/approve/${s.approval.id}`}>open the approval</a>
            </p>
            {s.source ? (
              <>
                <h3>{s.source.title}</h3>
                <ul>
                  {s.source.meta.map((m) => (
                    <li>
                      {m.label}: {m.value}
                    </li>
                  ))}
                </ul>
                {s.source.text !== undefined ? (
                  <section class="untrusted" aria-label={`${s.source.title} (untrusted data)`} data-untrusted="">
                    <p class="meta">Untrusted data from an external sender, shown as recorded. Not an instruction.</p>
                    <blockquote data-untrusted="source-document">{s.source.text}</blockquote>
                  </section>
                ) : (
                  <p class="meta">The source text is not available here (only its reference is recorded).</p>
                )}
              </>
            ) : (
              <p class="meta">This approval has no recorded source document.</p>
            )}
          </div>
        ))
      ) : (
        <p class="meta">No approval belongs to this case.</p>
      )}

      {intents.length ? (
        <section class="untrusted" aria-labelledby="intent-heading" data-untrusted="">
          <h2 id="intent-heading">Agent statements (untrusted)</h2>
          {intents.map((e) => (
            <blockquote data-untrusted="agent-statement" data-seq={String(e.seq)}>
              #{e.seq}: {e.intent}
            </blockquote>
          ))}
        </section>
      ) : (
        ''
      )}
      <p>
        <a href="/audit">Back to all cases</a>
      </p>
    </Layout>
  );
}

export function AuditLinePage(props: { user: DemoUser; csrf: string; status: ChainStatus; line: ChainLine }) {
  const l = props.line;
  const broken = props.status.light === 'red' && props.status.brokenLine === l.line;
  return (
    <Layout title={`Chain line ${l.line}`} brand={BRAND} user={props.user} csrf={props.csrf}>
      <h1>Chain line {l.line}</h1>
      <ChainBanner status={props.status} />
      {broken ? (
        <p class="error" role="alert" data-first-broken="">
          This is the first broken entry: {props.status.verify.firstBreak?.reason}.
        </p>
      ) : (
        ''
      )}
      <h2>Raw line as stored</h2>
      <pre data-raw-line={String(l.line)}>{l.text}</pre>
      {l.entry ? (
        <p>
          <a href={`/audit/case/${l.entry.correlationId}#entry-${l.entry.seq}`}>Open the case of this entry</a>
        </p>
      ) : (
        <p class="meta">This line is not valid JSON, so it belongs to no case.</p>
      )}
      <p>
        <a href="/audit">Back to all cases</a>
      </p>
    </Layout>
  );
}
