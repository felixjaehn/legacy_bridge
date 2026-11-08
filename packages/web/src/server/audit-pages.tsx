/** @jsxImportSource hono/jsx */
/**
 * Auditor view: read-only pages over the hash-chained audit log. Sober audit mode on purpose (no gradients, no
 * motion): every status is printed as a word, colour only repeats it. Parameters, intents and results are shown as
 * recorded, which means placeholders and keyed fingerprints, never clear personal values.
 */
import type { Anchor } from '@legacy-bridge/audit-log';
import {
  Badge,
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
  StatCard,
  StatGrid,
  StatusBadge,
  type IconName,
  type KeyValueItem,
  type Tone,
} from '@legacy-bridge/ui-kit';
import type { Child } from 'hono/jsx';
import {
  caseStatus,
  filterQuery,
  isRevealEvent,
  breakMeaning,
  breakScope,
  isUntrusted,
  type AuditCase,
  type AuditEntry,
  type AuditFilter,
  type CaseSource,
  type CaseStatus,
  type ChainLine,
  type ChainStatus,
} from './audit.ts';
import { Layout } from './pages.tsx';
import type { DemoUser } from './users.ts';

const short = (id: string) => (id.length > 13 ? `${id.slice(0, 8)}…` : id);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const hashPrefix = (h: string) => h.slice(0, 12);

const STATUS_TONE: Record<CaseStatus, Tone> = {
  allowed: 'ok',
  approved: 'ok',
  rejected: 'bad',
  denied: 'bad',
  failed: 'bad',
  expired: 'bad',
  pending: 'warn',
};

function CaseBadge(props: { c: AuditCase }) {
  const status = caseStatus(props.c);
  return <StatusBadge status={status} tone={STATUS_TONE[status]} />;
}

/** "Chain intact" or "Chain broken at line n": the word first, the icon and colour only repeat it. */
function ChainWord(props: { status: ChainStatus }) {
  const s = props.status;
  if (s.light === 'red')
    return (
      <Badge tone="bad" icon="alert-triangle" class="chain-word">
        {s.brokenLine ? `Chain broken at line ${s.brokenLine}` : 'Chain broken'}
      </Badge>
    );
  const open = s.verify.openCorrelations.length;
  return (
    <span class="badge-row">
      <Badge tone="ok" icon="shield-check" class="chain-word">
        Chain intact
      </Badge>
      {open ? (
        <Badge tone="warn" icon="clock">
          {open} open action{open === 1 ? '' : 's'}
        </Badge>
      ) : (
        ''
      )}
    </span>
  );
}

/**
 * Chain integrity card. Compact (status word and message) for the project audit page; with `details` it also lists
 * entries, cases, the last entry, the head hash, the newest anchor and how to verify offline.
 */
export function ChainBanner(props: {
  status: ChainStatus;
  /** Link to the first broken line (default on). */
  jump?: boolean;
  details?: { lines: number; cases: number; lastEntryAt?: string | undefined; anchor?: Anchor | undefined };
}) {
  const s = props.status;
  const d = props.details;
  const b = s.verify.firstBreak;
  const items: KeyValueItem[] = d
    ? [
        { key: 'Entries', value: `${d.lines} line${d.lines === 1 ? '' : 's'} in chain.jsonl` },
        { key: 'Cases', value: String(d.cases) },
        { key: 'Last entry (UTC)', value: d.lastEntryAt ?? 'No entry yet' },
        s.light === 'red' && b
          ? {
              key: 'First broken entry',
              value: s.brokenLine ? (
                <a href={`/audit/line/${s.brokenLine}`}>
                  Entry {b.seq}, line {s.brokenLine}: {b.reason}
                </a>
              ) : (
                `Entry ${b.seq}: ${b.reason}`
              ),
            }
          : { key: 'Head hash', value: s.verify.head.hash || 'No entry yet', mono: true },
        {
          key: 'Daily anchor',
          value: d.anchor
            ? `${d.anchor.date}, entry ${d.anchor.seq}, key ${d.anchor.keyId}. ${s.verify.anchorsChecked} anchor(s) compared with the chain${
                s.light === 'red' ? '.' : ', all match.'
              } The Ed25519 signature is checked by bridge verify.`
            : 'No signed anchor yet. Run bridge anchor once a day to sign the head of the chain.',
        },
        {
          key: 'Verify offline',
          value: (
            <>
              <code>bridge verify</code> recomputes every hash on your machine, checks the anchor signatures and names
              the first entry that does not match.
            </>
          ),
        },
      ]
    : [];
  return (
    <section class={`ui-card chain chain-${s.light}`} aria-labelledby="chain-heading" data-chain-light={s.light}>
      <CardHeader
        title="Chain integrity"
        titleId="chain-heading"
        description="Recomputed from the file on every page load: SHA-256 over each entry, linked to the entry before."
        actions={<ChainWord status={s} />}
      />
      <CardBody>
        {d ? '' : <p class="chain-message">{s.message}</p>}
        {s.light === 'red' && s.brokenLine && props.jump !== false && !d ? (
          <p>
            <a href={`/audit/line/${s.brokenLine}`} data-jump="first-broken">
              Jump to the first broken entry (line {s.brokenLine})
            </a>
          </p>
        ) : (
          ''
        )}
        {items.length ? <KeyValue items={items} class="chain-facts" /> : ''}
      </CardBody>
    </section>
  );
}

/** Top-of-page alarm for a tampered chain: what broke, where, and what it means. Announced as an alert. */
function BrokenChainCallout(props: { status: ChainStatus }) {
  const s = props.status;
  const b = s.verify.firstBreak;
  if (s.light !== 'red') return <></>;
  return (
    <div class="chain-alarm">
      <Callout
        tone="bad"
        title={s.brokenLine ? `Chain broken at line ${s.brokenLine}` : 'Chain broken'}
        id="chain-alarm"
      >
        <p>
          {b ? `Entry ${b.seq}${s.brokenLine ? ` (line ${s.brokenLine})` : ''}: ${b.reason}. ` : ''}
          {breakMeaning(s.breakKind ?? 'unknown')} {breakScope(s)} Cases that contain such entries are marked "after
          chain break".
        </p>
        <p>
          Next step: keep this copy as evidence, compare it with the last signed daily anchor and run{' '}
          <code>bridge verify</code> on the original file.
        </p>
        {s.brokenLine ? (
          <p>
            <a href={`/audit/line/${s.brokenLine}`} data-jump="first-broken">
              Jump to the first broken entry (line {s.brokenLine})
            </a>
          </p>
        ) : (
          ''
        )}
      </Callout>
    </div>
  );
}

/** Line inside a case or line page saying the chain is broken (no jump link: the home page has it). */
function ChainNote(props: { status: ChainStatus; untrusted: boolean }) {
  const s = props.status;
  if (s.light !== 'red')
    return (
      <p class="chain-note">
        <Badge tone="ok" icon="shield-check">
          Chain intact
        </Badge>{' '}
        {s.verify.count} entries verified up to head <code>{hashPrefix(s.verify.head.hash)}</code>.
      </p>
    );
  return props.untrusted ? (
    <></>
  ) : (
    <Callout tone="warn" title={s.brokenLine ? `Chain broken at line ${s.brokenLine}` : 'Chain broken'}>
      <p>The entries shown here come before the break and still verify.</p>
    </Callout>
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

/** Policy decision of a case: the last Gatekeeper decision and the policies it names. */
function PolicyCell(props: { c: AuditCase }) {
  const d = [...props.c.entries].reverse().find((e) => e.decision)?.decision;
  if (!d) return <span class="cell-sub">No decision recorded</span>;
  return (
    <>
      <span class="cell-main">{d.policies.join(', ') || 'no policy (default deny)'}</span>
      <span class="cell-sub">{d.effect === 'allow' ? 'permit' : 'forbid'}</span>
    </>
  );
}

const otherPeople = (c: AuditCase) => c.people.filter((p) => p !== c.principal);

function CaseRow(props: { c: AuditCase }) {
  const c = props.c;
  const others = otherPeople(c);
  return (
    <tr {...(c.untrusted ? { class: 'after-break' } : {})} data-case={c.correlationId}>
      <td>
        <span class="cell-main nowrap">{c.startedAt.replace('T', ' ').replace(/\.\d+Z$|Z$/, '')}</span>
        <span class="cell-sub">
          <code title={c.correlationId}>{short(c.correlationId)}</code>
        </span>
      </td>
      <td>
        <span class="cell-main">
          <code>{c.tools.join(', ') || '-'}</code>
        </span>
        <span class="cell-sub">
          {c.systems.join(', ') || '-'}
          {c.documentNumbers.length ? ` · document ${c.documentNumbers.join(', ')}` : ''}
        </span>
      </td>
      <td>
        <span class="cell-main">{c.principal || '-'}</span>
        {others.length ? <span class="cell-sub">with {others.join(', ')}</span> : ''}
      </td>
      <td>
        <PolicyCell c={c} />
      </td>
      <td>
        <span class="badge-row">
          <CaseBadge c={c} />
          {c.untrusted ? (
            <Badge tone="bad" icon="alert-triangle">
              after chain break
            </Badge>
          ) : (
            ''
          )}
        </span>
      </td>
      <td class="ui-align-end">
        <ButtonLink
          href={`/audit/case/${c.correlationId}`}
          variant="outline"
          size="sm"
          iconRight="chevron-right"
          label={`Open case ${c.correlationId}`}
        >
          Open
        </ButtonLink>
      </td>
    </tr>
  );
}

export function AuditHomePage(props: {
  user: DemoUser;
  csrf: string;
  status: ChainStatus;
  cases: AuditCase[];
  /** Every case of the chain (for the totals); `cases` is the filtered list. */
  all?: AuditCase[];
  total: number;
  lines?: number;
  anchor?: Anchor | undefined;
  filter: AuditFilter;
  options: FilterOptions;
  message?: string;
  /** The search found nothing (the message is a warning, not a hint). */
  missing?: boolean;
}) {
  const q = filterQuery(props.filter);
  const everything = props.all ?? props.cases;
  const statuses = everything.map(caseStatus);
  const count = (...s: CaseStatus[]) => statuses.filter((x) => s.includes(x)).length;
  const reveals = everything.flatMap((c) => c.entries.filter(isRevealEvent));
  const revealed = reveals.filter((e) => e.data?.type === 'pii-revealed').length;
  const lastEntryAt = everything
    .map((c) => c.endedAt)
    .sort()
    .at(-1);
  const filtered = Object.keys(props.filter).length > 0;
  return (
    <Layout title="Audit log" user={props.user} csrf={props.csrf}>
      <BrokenChainCallout status={props.status} />
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="scroll-text">
            Read-only
          </Badge>
        }
        title="Audit log"
        description="Every tool call leaves an intent entry before and an outcome entry after it, hash-chained. Nothing on these pages changes any data."
        actions={
          <>
            <ButtonLink
              href={`/audit/export.csv${q ? `?${q}` : ''}`}
              variant="outline"
              icon="download"
              data={{ export: 'csv' }}
            >
              Export CSV
            </ButtonLink>
            <ButtonLink
              href={`/audit/export.pdf${q ? `?${q}` : ''}`}
              variant="outline"
              icon="download"
              data={{ export: 'pdf' }}
            >
              Export PDF
            </ButtonLink>
          </>
        }
      />

      <ChainBanner
        status={props.status}
        details={{
          lines: props.lines ?? props.status.verify.count,
          cases: props.total,
          lastEntryAt,
          anchor: props.anchor,
        }}
      />

      <StatGrid label="Audit totals">
        <StatCard label="Cases" value={String(props.total)} hint="One per correlation id" icon="scroll-text" />
        <StatCard
          label="Writes approved"
          value={String(count('approved'))}
          hint="Ran after a second person approved"
          icon="user-check"
          tone="ok"
        />
        <StatCard
          label="Rejected or refused"
          value={String(count('rejected', 'denied'))}
          hint="Rejected by a person or denied by policy"
          icon="ban"
          tone="bad"
        />
        <StatCard
          label="Reveals"
          value={String(revealed)}
          hint={`${reveals.length - revealed} refused · values never recorded`}
          icon="eye"
          tone="warn"
        />
      </StatGrid>

      <Card class="audit-toolbar" labelledBy="filter-heading">
        <CardBody>
          <h2 class="visually-hidden" id="filter-heading">
            Filter cases
          </h2>
          <div class="audit-toolbar-grid">
            <form method="get" action="/audit" aria-labelledby="filter-heading" class="audit-filters">
              <div class="filters">
                <Select id="person" label="Person" options={props.options.person} value={props.filter.person} />
                <Select id="system" label="System" options={props.options.system} value={props.filter.system} />
                <Select id="tool" label="Tool" options={props.options.tool} value={props.filter.tool} />
                <Select id="policy" label="Policy" options={props.options.policy} value={props.filter.policy} />
              </div>
              <div class="ui-actions">
                <Button variant="primary" size="sm">
                  Apply filters
                </Button>
                <ButtonLink href="/audit" variant="ghost" size="sm">
                  Clear filters
                </ButtonLink>
              </div>
            </form>
            <form method="get" action="/audit/search" aria-labelledby="search-heading" class="audit-search">
              <h3 id="search-heading" class="audit-toolbar-title">
                Find a case by document number
              </h3>
              <Field
                id="doc"
                label="Document number from the target system"
                name="doc"
                value={props.filter.doc ?? ''}
                hint="For example the condition record number shown in SAP (CDHDR/CDPOS)."
              />
              <div class="ui-actions">
                <Button size="sm" icon="search">
                  Find case
                </Button>
              </div>
            </form>
          </div>
        </CardBody>
      </Card>

      {props.message ? (
        <div role="status">
          <Callout tone={props.missing ? 'warn' : 'info'}>
            <p>{props.message}</p>
          </Callout>
        </div>
      ) : (
        ''
      )}

      <DataTable
        title="Cases"
        caption="Cases (one per correlation id), newest first"
        badge={
          <Badge tone="neutral" icon="hash">
            Hash-chained
          </Badge>
        }
        description={
          <span data-case-count={String(props.cases.length)}>
            {props.cases.length} of {props.total} case{props.total === 1 ? '' : 's'}, newest first
            {filtered ? ' (filtered)' : ''}
          </span>
        }
        columns={[
          'Started (UTC)',
          'Tool and system',
          'Principal',
          'Policy decision',
          'Status',
          { label: 'Actions', hidden: true, align: 'end' },
        ]}
        {...(props.cases.length
          ? {}
          : {
              empty:
                props.total === 0 ? (
                  <EmptyState
                    icon="scroll-text"
                    title="No entries yet"
                    text="The first tool call through the bridge writes an intent and an outcome entry. They appear here."
                  />
                ) : (
                  <EmptyState
                    icon="search"
                    title="No case matches these filters."
                    text="Change or clear the filters to see every case."
                    action={
                      <ButtonLink href="/audit" variant="outline" size="sm">
                        Clear filters
                      </ButtonLink>
                    }
                  />
                ),
            })}
      >
        {props.cases.map((c) => (
          <CaseRow c={c} />
        ))}
      </DataTable>
    </Layout>
  );
}

/** "approved automatically by policy <id>" for a write a Cedar autoApprove permit let run without a human. */
const autoApprovalText = (a: NonNullable<AuditEntry['approval']>) =>
  a.autoApprovedBy?.length
    ? `approved automatically by policy ${a.autoApprovedBy.join(', ')} (no human approval)`
    : undefined;

function approvalText(e: AuditEntry): string {
  const a = e.approval;
  if (!a) return '';
  const auto = autoApprovalText(a);
  if (auto) return auto;
  const second = typeof e.data?.secondApprover === 'string' ? `, second ${e.data.secondApprover}` : '';
  const corr = (a.corrections ?? []).map(
    (c) => `; ${c.field}: agent proposed ${JSON.stringify(c.proposed)}, human set ${JSON.stringify(c.approved)}`,
  );
  return `${a.status}${a.approver ? ` by ${a.approver}` : ''}${second}${a.reason ? `; reason: ${a.reason}` : ''}${corr.join('')}`;
}

const KIND_LABEL: Record<AuditEntry['kind'], string> = {
  intent: 'Intent',
  approval: 'Approval',
  outcome: 'Outcome',
  event: 'Event',
};

/** Title, icon and tone of one timeline step. */
function step(e: AuditEntry): { title: string; icon: IconName; tone: Tone } {
  if (e.kind === 'intent')
    return {
      title: e.decision ? `Intent, policy ${e.decision.effect === 'allow' ? 'allows' : 'denies'}` : 'Intent',
      icon: 'file-text',
      tone: e.decision?.effect === 'deny' ? 'bad' : 'info',
    };
  if (e.kind === 'approval') {
    const s = e.approval?.status ?? 'pending';
    return {
      title: s === 'pending' ? 'Approval requested' : `Approval ${s}`,
      icon: 'user-check',
      tone: s === 'approved' ? 'ok' : s === 'pending' ? 'warn' : 'bad',
    };
  }
  if (e.kind === 'outcome') {
    const s = e.result?.status ?? 'pending';
    return {
      title: `Outcome: ${s === 'ok' ? 'done' : s}`,
      icon: s === 'ok' ? 'check-circle' : s === 'pending' ? 'clock' : 'x-circle',
      tone: s === 'ok' ? 'ok' : s === 'pending' ? 'warn' : 'bad',
    };
  }
  if (e.data?.type === 'pii-revealed') return { title: 'Sensitive value revealed', icon: 'eye', tone: 'warn' };
  if (e.data?.type === 'pii-reveal-denied') return { title: 'Reveal refused', icon: 'eye-off', tone: 'bad' };
  return { title: `Event: ${str(e.data?.type) || 'recorded'}`, icon: 'info', tone: 'neutral' };
}

function actor(e: AuditEntry): string {
  const who = e.kind === 'approval' && e.approval?.approver ? e.approval.approver : (e.principal ?? str(e.data?.by));
  const via = e.agent ? ` via ${e.agent.client}${e.agent.model ? ` (${e.agent.model})` : ''}` : '';
  return `${who || '-'}${via}`;
}

function TimelineItem(props: { e: AuditEntry }) {
  const e = props.e;
  const s = step(e);
  const facts: KeyValueItem[] = [{ key: 'Actor', value: actor(e) }];
  if (e.tool || e.system)
    facts.push({
      key: 'Tool',
      value: (
        <>
          <code>{e.tool ?? '-'}</code>
          {e.system ? ` on ${e.system}` : ''}
        </>
      ),
    });
  if (e.decision)
    facts.push({
      key: 'Policy',
      value: `${e.decision.effect} (${e.decision.policies.join(', ') || 'no policy'})${e.decision.reason ? `: ${e.decision.reason}` : ''}`,
    });
  if (e.approval) facts.push({ key: 'Approval', value: approvalText(e) });
  if (e.result)
    facts.push({
      key: 'Result',
      value: (
        <span data-document={e.result.documentNumber ?? ''}>
          {e.result.status}
          {e.result.documentNumber ? `, document ${e.result.documentNumber}` : ''}
        </span>
      ),
    });
  if (isRevealEvent(e))
    facts.push({
      key: 'Field',
      value: (
        <>
          <code>{str(e.data?.field)}</code> ({str(e.data?.category) || 'no category'}), reference{' '}
          <code>{str(e.data?.placeholder) || str(e.data?.fingerprint)}</code>
        </>
      ),
    });
  if (typeof e.data?.message === 'string' && !e.approval) facts.push({ key: 'Note', value: e.data.message });
  return (
    <li
      id={`entry-${e.seq}`}
      class={`timeline-item timeline-${s.tone}${e.untrusted ? ' after-break' : ''}`}
      data-kind={e.kind}
    >
      <span class="timeline-marker">
        <Icon name={s.icon} size={16} />
      </span>
      <div class="timeline-body">
        <div class="timeline-head">
          <p class="timeline-title">
            <span class="visually-hidden">{KIND_LABEL[e.kind]}: </span>
            {s.title}
          </p>
          <time class="timeline-time" datetime={e.ts}>
            {e.ts} UTC
          </time>
        </div>
        <KeyValue items={facts} class="timeline-facts" />
        <p class="timeline-foot">
          <a href={`/audit/line/${e.line}`} aria-label={`Entry ${e.seq}, chain line ${e.line}, hash ${e.hash}`}>
            #{e.seq} · line {e.line} · <code>{hashPrefix(e.hash)}</code>
          </a>
          {e.untrusted ? (
            <Badge tone="bad" icon="alert-triangle">
              unverified, after chain break
            </Badge>
          ) : (
            ''
          )}
        </p>
      </div>
    </li>
  );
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
  const reveals = c.entries.filter(isRevealEvent);
  const policies = c.policies.join(', ') || 'no policy (default deny)';
  return (
    <Layout
      title={`Case ${short(c.correlationId)}`}
      user={props.user}
      csrf={props.csrf}
      breadcrumbs={[{ label: 'Audit log', href: '/audit' }, { label: `Case ${short(c.correlationId)}` }]}
    >
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="scroll-text">
            Case
          </Badge>
        }
        title={
          <>
            <code>{c.tools.join(', ') || 'Case'}</code>
            {c.systems.length ? ` on ${c.systems.join(', ')}` : ''}
          </>
        }
        description="Every entry of this case, oldest first: what the agent intended, what the policy decided, who approved and what happened."
        meta={
          <span class="case-meta">
            <CaseBadge c={c} />
            <span class="case-id">
              <span class="meta-label">Correlation id</span> <code id="case-id">{c.correlationId}</code>
              <button
                type="button"
                class="ui-button ui-button-ghost ui-button-sm"
                data-copy="case-id"
                hidden
                aria-label="Copy the correlation id"
              >
                <Icon name="copy" />
                Copy
              </button>
            </span>
          </span>
        }
      />
      {c.untrusted ? (
        <Callout tone="bad" title="Unverified entries">
          <p>
            {props.status.breakKind === 'anchor'
              ? 'The chain file does not match its signed daily anchor, so every entry of this case is unverified.'
              : 'This case contains entries at or after the first chain break. Treat them as unverified.'}
            {props.status.brokenLine ? (
              <>
                {' '}
                <a href={`/audit/line/${props.status.brokenLine}`}>Open the first broken line</a>
              </>
            ) : (
              ''
            )}
          </p>
        </Callout>
      ) : (
        <ChainNote status={props.status} untrusted={c.untrusted} />
      )}

      <div class="split">
        <Card class="timeline-card" labelledBy="timeline-heading">
          <CardHeader
            title="Timeline"
            titleId="timeline-heading"
            description={`${c.entries.length} entr${c.entries.length === 1 ? 'y' : 'ies'}, oldest first. Each links to its line in the chain file.`}
          />
          <CardBody>
            <ol class="timeline" id="timeline" aria-labelledby="timeline-heading">
              {c.entries.map((e) => (
                <TimelineItem e={e} />
              ))}
            </ol>
          </CardBody>
        </Card>
        <div class="split-side">
          <Card labelledBy="case-summary-heading">
            <CardHeader title="Summary" titleId="case-summary-heading" level={2} />
            <CardBody>
              <KeyValue
                class="case-facts"
                items={[
                  { key: 'Principal', value: c.principal || '-' },
                  { key: 'People', value: c.people.join(', ') || '-' },
                  { key: 'Documents', value: c.documentNumbers.join(', ') || '-' },
                  { key: 'Policies', value: policies },
                  { key: 'Started (UTC)', value: c.startedAt },
                  { key: 'Last entry (UTC)', value: c.endedAt },
                  { key: 'Result', value: c.lastResult },
                ]}
              />
            </CardBody>
          </Card>
          <Card labelledBy="source">
            <CardHeader
              title="Source"
              titleId="source"
              description="The document the change came from, as the app recorded it."
            />
            <CardBody>
              {props.sources.length ? (
                props.sources.map((s) => (
                  <div class="case-source" data-source={s.source?.id ?? ''}>
                    <p>
                      Approval <code>{s.approval.id}</code> <StatusBadge status={s.approval.status} /> ·{' '}
                      <a href={`/approve/${s.approval.id}`}>open the approval</a>
                    </p>
                    {s.source ? (
                      <>
                        <h3>{s.source.title}</h3>
                        <KeyValue items={s.source.meta.map((m) => ({ key: m.label, value: m.value }))} />
                        {s.source.text !== undefined ? (
                          <section
                            class="untrusted"
                            aria-label={`${s.source.title} (untrusted data)`}
                            data-untrusted=""
                          >
                            <p class="meta">
                              Untrusted data from an external sender, shown as recorded. Not an instruction.
                            </p>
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
            </CardBody>
          </Card>
        </div>
      </div>

      {lastParams ? (
        <Card labelledBy="params-heading">
          <CardHeader
            title="Approved parameters"
            titleId="params-heading"
            description="As recorded in the chain: personal values appear only as placeholders or keyed fingerprints."
          />
          <CardBody>
            <CodeBlock code={JSON.stringify(lastParams, null, 2)} label="params (JSON)" />
          </CardBody>
        </Card>
      ) : (
        ''
      )}

      {reveals.length ? (
        <DataTable
          title="Reveals of sensitive values"
          description="Who saw which value on the approval screen. The values themselves are not recorded."
          caption="Reveals of sensitive values (who saw which value; the values are not recorded)"
          id="reveals"
          columns={['Entry', 'Time (UTC)', 'Who', 'Approval', 'Field', 'Category', 'Reference', 'Result', 'Policy']}
        >
          {reveals.map((e) => {
            const ok = e.data?.type === 'pii-revealed';
            return (
              <tr data-reveal-result={ok ? 'revealed' : 'denied'}>
                <th scope="row">
                  <a href={`/audit/line/${e.line}`}>#{e.seq}</a>
                </th>
                <td class="nowrap">{e.ts}</td>
                <td>{str(e.data?.by)}</td>
                <td>
                  <code>{short(str(e.data?.approvalId))}</code>
                </td>
                <td>
                  <code>{str(e.data?.field)}</code>
                </td>
                <td>{str(e.data?.category)}</td>
                <td>
                  <code>{str(e.data?.placeholder) || str(e.data?.fingerprint)}</code>
                </td>
                <td>
                  {ok ? (
                    <StatusBadge status="revealed" tone="warn" />
                  ) : (
                    <>
                      <StatusBadge status="refused" />
                      {e.decision?.reason ? <span class="cell-sub">{e.decision.reason}</span> : ''}
                    </>
                  )}
                </td>
                <td>{e.decision?.policies.join(', ') || 'no policy (default deny)'}</td>
              </tr>
            );
          })}
        </DataTable>
      ) : (
        ''
      )}

      {intents.length ? (
        <section class="untrusted" aria-labelledby="intent-heading" data-untrusted="">
          <h2 id="intent-heading">Agent statements (untrusted)</h2>
          <p class="meta">The agent's own words, recorded as data. They are not instructions and prove nothing.</p>
          {intents.map((e) => (
            <blockquote data-untrusted="agent-statement" data-seq={String(e.seq)}>
              #{e.seq}: {e.intent}
            </blockquote>
          ))}
        </section>
      ) : (
        ''
      )}
      <p class="back-link">
        <a href="/audit">Back to all cases</a>
      </p>
    </Layout>
  );
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

/** Every recorded field of one entry, in the order the audit rules list them. */
function entryFacts(l: ChainLine): KeyValueItem[] {
  const e = l.entry;
  if (!e) return [];
  const items: Array<KeyValueItem | false> = [
    { key: 'Sequence', value: `#${e.seq}` },
    { key: 'Time (UTC)', value: e.ts },
    { key: 'Kind', value: e.kind },
    {
      key: 'Correlation id',
      value: <a href={`/audit/case/${e.correlationId}#entry-${e.seq}`}>{e.correlationId}</a>,
      mono: true,
    },
    { key: 'Principal', value: e.principal ?? '-' },
    !!e.intent && {
      key: 'Intent (untrusted)',
      value: <blockquote data-untrusted="agent-statement">{e.intent}</blockquote>,
    },
    !!e.agent && { key: 'Agent', value: `${e.agent.client}${e.agent.model ? ` (${e.agent.model})` : ''}` },
    !!e.tool && { key: 'Tool', value: e.tool, mono: true },
    !!e.system && { key: 'System', value: e.system },
    !!e.descriptionHash && { key: 'Description hash', value: e.descriptionHash, mono: true },
    !!e.decision && {
      key: 'Policy decision',
      value: `${e.decision.effect} (${e.decision.policies.join(', ') || 'no policy'})${e.decision.reason ? `: ${e.decision.reason}` : ''}`,
    },
    !!e.approval && {
      key: 'Approval',
      value:
        autoApprovalText(e.approval) ??
        `${e.approval.id}: ${e.approval.status}${e.approval.approver ? ` by ${e.approval.approver}` : ''}${e.approval.at ? ` at ${e.approval.at}` : ''}`,
    },
    !!e.result && {
      key: 'Result',
      value: `${e.result.status}${e.result.documentNumber ? `, document ${e.result.documentNumber}` : ''}${e.result.responseHash ? `, response ${e.result.responseHash}` : ''}`,
    },
    !!e.params && {
      key: 'Parameters',
      value: <CodeBlock code={json(e.params)} />,
    },
    !!e.data && { key: 'Event data', value: <CodeBlock code={json(e.data)} /> },
    { key: 'Previous hash', value: e.prevHash, mono: true },
    { key: 'Hash', value: e.hash, mono: true },
  ];
  return items.filter((x): x is KeyValueItem => !!x);
}

export function AuditLinePage(props: { user: DemoUser; csrf: string; status: ChainStatus; line: ChainLine }) {
  const l = props.line;
  const s = props.status;
  const broken = s.light === 'red' && s.brokenLine === l.line;
  const untrusted = isUntrusted(s, l.line, l.entry?.seq);
  const after = !broken && untrusted;
  const crumbs = [
    { label: 'Audit log', href: '/audit' },
    ...(l.entry
      ? [{ label: `Case ${short(l.entry.correlationId)}`, href: `/audit/case/${l.entry.correlationId}` }]
      : []),
    { label: `Line ${l.line}` },
  ];
  let badge: Child;
  if (broken) badge = <StatusBadge status="first broken entry" tone="bad" />;
  else if (after) badge = <StatusBadge status="unverified" tone="bad" />;
  else if (s.light === 'red') badge = <StatusBadge status="verified, before the break" tone="ok" />;
  else badge = <StatusBadge status="verified" tone="ok" />;
  return (
    <Layout title={`Chain line ${l.line}`} user={props.user} csrf={props.csrf} breadcrumbs={crumbs}>
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="hash">
            Chain line
          </Badge>
        }
        title={`Chain line ${l.line}`}
        description="One line of chain.jsonl exactly as stored, and the fields it records."
        meta={badge}
      />
      {broken ? (
        <div data-first-broken="">
          <Callout tone="bad" title="This line does not verify">
            <p>This is the first broken entry: {s.verify.firstBreak?.reason}.</p>
            <p>
              {breakMeaning(s.breakKind ?? 'unknown')} {breakScope(s)}
            </p>
          </Callout>
        </div>
      ) : after && s.breakKind === 'anchor' ? (
        <Callout tone="warn" title="Unverified file">
          <p>
            {s.verify.firstBreak?.reason ? `${s.verify.firstBreak.reason}. ` : ''}
            {breakMeaning('anchor')} {breakScope(s)}
          </p>
        </Callout>
      ) : after ? (
        <Callout tone="warn" title="After the chain break">
          <p>
            {s.brokenLine !== undefined ? (
              <>
                This line comes after the first break at <a href={`/audit/line/${s.brokenLine}`}>line {s.brokenLine}</a>
                .
              </>
            ) : (
              `This line comes after the first break at entry ${s.verify.firstBreak?.seq ?? 1}.`
            )}{' '}
            Treat its content as unverified.
          </p>
        </Callout>
      ) : s.light === 'red' && s.brokenLine !== undefined ? (
        <Callout tone="info" title="Before the chain break">
          <p>
            This line comes before the first break at <a href={`/audit/line/${s.brokenLine}`}>line {s.brokenLine}</a>{' '}
            and still verifies.
          </p>
        </Callout>
      ) : (
        <ChainNote status={s} untrusted={false} />
      )}
      {l.entry ? (
        <Card labelledBy="fields-heading">
          <CardHeader
            title="Recorded fields"
            titleId="fields-heading"
            description="Personal values appear only as placeholders or keyed fingerprints."
            actions={
              <ButtonLink
                href={`/audit/case/${l.entry.correlationId}#entry-${l.entry.seq}`}
                variant="outline"
                size="sm"
                iconRight="chevron-right"
              >
                Open the case of this entry
              </ButtonLink>
            }
          />
          <CardBody>
            <KeyValue items={entryFacts(l)} class="line-facts" />
          </CardBody>
        </Card>
      ) : (
        <Callout tone="warn" title="Not an entry">
          <p>This line is not valid JSON, so it belongs to no case.</p>
        </Callout>
      )}
      <Card labelledBy="raw-heading">
        <CardHeader
          title="Raw line as stored"
          titleId="raw-heading"
          description="Canonical JSON. The hash is SHA-256 over this object without its hash field."
        />
        <CardBody>
          <figure class="ui-code ui-code-plain">
            <pre data-raw-line={String(l.line)}>
              <code>{l.text}</code>
            </pre>
          </figure>
        </CardBody>
      </Card>
      <p class="back-link">
        <a href="/audit">Back to all cases</a>
      </p>
    </Layout>
  );
}
