/** @jsxImportSource hono/jsx */
/**
 * Generator assistant (/assistant): drop a legacy description, see the IR summary, let a human confirm the
 * classification of every operation, and watch the time-to-MCP stopwatch. There is no LLM in here: proposals come
 * from the Interface Analyst agent (enrichment.proposed.json); this screen only shows them and records human decisions.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import {
  confirmOperation,
  readConfirmations,
  readProposal,
  renderDerived,
  reviewRows,
  generate,
  type ReviewRow,
} from '@legacy-bridge/generator';
import { CLASSIFICATIONS, BridgeIRSchema, type Classification, type BridgeIR } from '@legacy-bridge/ir';
import { timeToMcp } from '@legacy-bridge/runtime';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  Icon,
  PageHeader,
  StatCard,
  StatGrid,
  StatusBadge,
} from '@legacy-bridge/ui-kit';
import type { Context, Hono } from 'hono';
import type { JSX } from 'hono/jsx/jsx-runtime';
import { Layout } from './pages.tsx';
import { ASSISTANT_EXTENSIONS, DEFAULT_MAX_UPLOAD_BYTES, validateUpload } from './upload.ts';
import type { DemoUser } from './users.ts';

export interface AssistantOptions {
  /** Repository root that holds `legacy/` (drop folder) and `generated/` (generate output). */
  root: string;
  /** Upload limit in bytes. Default 2 MiB. */
  maxUploadBytes?: number;
}

export interface AssistantDeps {
  signedIn: (c: Context) => { user: DemoUser; session: { csrf: string } } | undefined;
  csrfOk: (c: Context, s: { session: { csrf: string } }, token: unknown) => boolean;
  page: (c: Context, el: JSX.Element, status?: 200 | 400 | 403 | 404 | 409 | 500) => Response | Promise<Response>;
  toLogin: (c: Context) => Response;
  bookDir: string;
}

const SYSTEM_RE = /^[a-z][a-z0-9_-]{0,63}$/;
/** Plain file names only (no paths); the extensions `detectFormat` understands. */
export const UPLOAD_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(edmx|xml|wsdl|cpy|cbl|cob|json)$/;

export interface Stopwatch {
  droppedAt?: string;
  seconds?: number;
  firstTool?: string;
}

/** Time-to-MCP for the current description of a system, from the audit log. */
export function stopwatchFor(book: AuditLog, ir: BridgeIR): Stopwatch {
  const hash = ir.system.sourceHash;
  const generateEvent = book
    .find((e) => e.kind === 'event' && e.data?.type === 'generate' && e.descriptionHash === hash)
    .at(-1);
  const done = timeToMcp(book).find((t) => t.descriptionHash === hash);
  return {
    ...(typeof generateEvent?.data?.droppedAt === 'string' ? { droppedAt: generateEvent.data.droppedAt } : {}),
    ...(done ? { seconds: done.seconds, ...(done.tool ? { firstTool: done.tool } : {}) } : {}),
  };
}

export function listSystems(root: string): BridgeIR[] {
  const gen = join(root, 'generated');
  if (!existsSync(gen)) return [];
  return readdirSync(gen, { withFileTypes: true })
    .filter((d) => d.isDirectory() && SYSTEM_RE.test(d.name) && existsSync(join(gen, d.name, 'ir.json')))
    .flatMap((d) => {
      const r = BridgeIRSchema.safeParse(JSON.parse(readFileSync(join(gen, d.name, 'ir.json'), 'utf8')));
      return r.success ? [r.data] : [];
    });
}

const tone = (c: Classification) => (c === 'read' ? 'ok' : c === 'write' ? 'warn' : 'bad');

/** Error (announced) and success notice of an assistant page. */
export function Message(props: { error?: string | undefined; notice?: string | undefined }) {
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

export function StopwatchView(props: { sw: Stopwatch; startHint?: string }) {
  const { sw } = props;
  const icon = <Icon name="clock" />;
  if (sw.seconds !== undefined)
    return (
      <p id="stopwatch">
        {icon} time-to-MCP: <strong>{sw.seconds.toFixed(1)} s</strong> (first audited call: {sw.firstTool ?? 'unknown'})
      </p>
    );
  if (sw.droppedAt)
    return (
      <p id="stopwatch">
        {icon} Stopwatch running since {sw.droppedAt} (UTC). It stops at the first audited tool call;{' '}
        {props.startHint ?? (
          <>
            start the server with <code>bridge serve</code>.
          </>
        )}
      </p>
    );
  return <p id="stopwatch">{icon} No generate event recorded for this description yet.</p>;
}

const stopwatchText = (sw: Stopwatch) =>
  sw.seconds !== undefined ? `${sw.seconds.toFixed(1)} s` : sw.droppedAt ? 'running' : '-';

const KIND_LABEL: Record<string, string> = { odata: 'OData', soap: 'SOAP', rfc: 'RFC', copybook: 'Copybook' };
const kindLabel = (k: string) => KIND_LABEL[k] ?? k;

export function AssistantHomePage(props: {
  user: DemoUser;
  csrf: string;
  systems: Array<{ ir: BridgeIR; sw: Stopwatch; unconfirmed: number }>;
  error?: string;
}) {
  return (
    <Layout title="Generator assistant" user={props.user} csrf={props.csrf}>
      <PageHeader
        eyebrow={
          <Badge tone="accent" icon="sparkles">
            Generator
          </Badge>
        }
        title="Generator assistant"
        description="Drop a legacy interface description, check what the generator understood and confirm how each operation is classified."
      />
      <Message error={props.error} />
      <div class="split">
        <Card labelledBy="assistant-upload-heading">
          <CardHeader
            title="Drop a description"
            titleId="assistant-upload-heading"
            description="The file is treated as data: it is parsed, never run."
          />
          <CardBody>
            <form method="post" action="/assistant/generate" enctype="multipart/form-data">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="ui-field dropzone">
                <label for="description">
                  Legacy description (OData $metadata, WSDL, RFC signature, COBOL copybook)
                </label>
                <span class="dropzone-icon" aria-hidden="true">
                  <Icon name="upload" size={20} />
                </span>
                <input
                  id="description"
                  type="file"
                  name="description"
                  required
                  accept={ASSISTANT_EXTENSIONS.join(',')}
                  aria-describedby="assistant-description-hint"
                />
                <p class="hint" id="assistant-description-hint">
                  Choose a file or drop it on the field: {ASSISTANT_EXTENSIONS.join(', ')}.
                </p>
              </div>
              <div class="ui-actions">
                <Button variant="primary" icon="sparkles">
                  Generate
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
        <div class="split-side">
          <Callout tone="info" title="What happens next">
            <p>
              The file is stored in <code>legacy/</code> and turned into <code>generated/&lt;system&gt;/</code>. Every
              operation stays <strong>critical</strong> until a person confirms its classification.
            </p>
          </Callout>
        </div>
      </div>
      <DataTable
        title="Generated systems"
        caption="Generated systems"
        description="Newest description per system. Open one to review and confirm its operations."
        columns={[
          'System',
          'Kind',
          { label: 'Operations', align: 'end' },
          'Unconfirmed',
          'time-to-MCP',
          { label: 'Actions', hidden: true, align: 'end' },
        ]}
        {...(props.systems.length
          ? {}
          : {
              empty: (
                <EmptyState
                  icon="upload"
                  title="No generated systems yet."
                  text="Drop a description above. The generator writes typed tools, contract tests and a README."
                />
              ),
            })}
      >
        {props.systems.map(({ ir, sw, unconfirmed }) => (
          <tr>
            <td>
              <span class="cell-main">{ir.system.name}</span>
              <span class="cell-sub">
                <code>{ir.system.id}</code>
              </span>
            </td>
            <td>
              <Badge tone="neutral">{kindLabel(ir.system.kind)}</Badge>
            </td>
            <td class="ui-align-end">{ir.operations.length}</td>
            <td>
              {unconfirmed ? (
                <Badge tone="warn" icon="alert-triangle">
                  {unconfirmed} unconfirmed
                </Badge>
              ) : (
                <StatusBadge status="confirmed" />
              )}
            </td>
            <td>{stopwatchText(sw)}</td>
            <td class="ui-align-end">
              <ButtonLink
                href={`/assistant/${ir.system.id}`}
                variant="outline"
                size="sm"
                iconRight="chevron-right"
                label={`Review ${ir.system.name}`}
              >
                Review
              </ButtonLink>
            </td>
          </tr>
        ))}
      </DataTable>
    </Layout>
  );
}

/** One operation with its effective class, the agent's proposal (untrusted text) and the human decision form. */
export function OperationRow(props: { r: ReviewRow; action: string; csrf: string; canConfirm?: boolean }) {
  const { r } = props;
  const p = r.proposal;
  const fid = `op-${r.op.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  return (
    <tr>
      <td>
        <span class="cell-main">
          <code>{r.op.toolName}</code>
        </span>
        <span class="cell-sub">{r.op.id}</span>
        {r.op.description ? <p class="cell-text">{r.op.description}</p> : ''}
      </td>
      <td>
        <Badge tone={tone(r.effective)}>{r.effective}</Badge>
        <span class="cell-sub">
          {r.op.classificationSource === 'unknown' ? 'unconfirmed: treated as critical' : r.op.classificationSource}
        </span>
      </td>
      <td>
        {p ? (
          <>
            <span class="cell-main">
              {p.classification ?? '-'}
              {p.toolName && p.toolName !== r.op.toolName ? ` as ${p.toolName}` : ''}
            </span>
            {p.rationale ? <span class="cell-sub">Agent rationale (untrusted text): {p.rationale}</span> : ''}
          </>
        ) : (
          <span class="cell-sub">no proposal</span>
        )}
      </td>
      <td>
        {r.confirmation ? (
          <p class="cell-sub">
            Confirmed by <strong>{r.confirmation.confirmedBy}</strong> at {r.confirmation.confirmedAt}
          </p>
        ) : (
          ''
        )}
        {props.canConfirm === false ? (
          <p class="cell-sub">Only approvers can confirm.</p>
        ) : (
          <form method="post" action={props.action} class="inline-form">
            <input type="hidden" name="csrf" value={props.csrf} />
            <input type="hidden" name="id" value={r.op.id} />
            <span class="inline-field">
              <label for={`${fid}-class`}>Classification</label>
              <select id={`${fid}-class`} name="classification" required>
                <option value="">Choose</option>
                {CLASSIFICATIONS.map((c) => (
                  <option value={c}>{c}</option>
                ))}
              </select>
            </span>
            {p?.toolName || p?.title || p?.description ? (
              <label class="inline-check">
                <input type="checkbox" name="naming" value="yes" /> accept proposed naming
              </label>
            ) : (
              ''
            )}
            <Button size="sm">Confirm</Button>
          </form>
        )}
      </td>
    </tr>
  );
}

/** System id, kind, source, description hash and operation counts. */
export function IrSummary(props: { ir: BridgeIR; rows: ReviewRow[] }) {
  const { ir } = props;
  const counts = Object.fromEntries(
    CLASSIFICATIONS.map((c) => [c, props.rows.filter((r) => r.effective === c).length]),
  );
  return (
    <dl id="ir-summary">
      <dt>System id</dt>
      <dd>{ir.system.id}</dd>
      <dt>Kind</dt>
      <dd>{ir.system.kind}</dd>
      <dt>Source</dt>
      <dd>{ir.system.sourceFile ?? '-'}</dd>
      <dt>Description hash</dt>
      <dd>
        <code>{ir.system.sourceHash}</code>
      </dd>
      <dt>Operations</dt>
      <dd>
        {ir.operations.length} ({counts.read} read, {counts.write} write, {counts.critical} critical)
      </dd>
    </dl>
  );
}

export function AssistantSystemPage(props: {
  user: DemoUser;
  csrf: string;
  ir: BridgeIR;
  rows: ReviewRow[];
  stale: boolean;
  unknownIds: string[];
  hasProposal: boolean;
  sw: Stopwatch;
  error?: string;
  notice?: string;
}) {
  const { ir } = props;
  const count = (c: Classification) => props.rows.filter((r) => r.effective === c).length;
  const unconfirmed = ir.operations.filter((o) => o.classificationSource === 'unknown').length;
  return (
    <Layout
      title={`Assistant · ${ir.system.name}`}
      user={props.user}
      csrf={props.csrf}
      breadcrumbs={[{ label: 'Generator assistant', href: '/assistant' }, { label: ir.system.name }]}
    >
      {props.sw.seconds === undefined && props.sw.droppedAt ? <meta http-equiv="refresh" content="10" /> : ''}
      <PageHeader
        eyebrow={<Badge tone="neutral">{kindLabel(ir.system.kind)}</Badge>}
        title={ir.system.name}
        description={
          <>
            Generated from <code>{ir.system.sourceFile ?? ir.system.id}</code>. Confirm each operation; until then it is
            treated as critical.
          </>
        }
        actions={
          <ButtonLink href="/assistant" variant="ghost" size="sm">
            All systems
          </ButtonLink>
        }
      />
      <Message error={props.error} notice={props.notice} />
      {!props.hasProposal ? (
        <Callout tone="info" title="No proposal yet">
          <p>No proposal from the Interface Analyst yet. You can still confirm each operation yourself.</p>
        </Callout>
      ) : (
        ''
      )}
      {props.stale ? (
        <Callout tone="bad" title="Proposal is out of date">
          <p>
            The proposal was made for an older description. Its suggestions are not offered; ask the Interface Analyst
            again.
          </p>
        </Callout>
      ) : (
        ''
      )}
      {props.unknownIds.length ? (
        <Callout tone="bad" title="Unknown operations in the proposal">
          <p>The proposal names operations that do not exist: {props.unknownIds.join(', ')}</p>
        </Callout>
      ) : (
        ''
      )}
      <StatGrid label="System figures">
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
          label="time-to-MCP"
          value={stopwatchText(props.sw)}
          hint="from the drop to the first audited call"
          icon="clock"
          tone={props.sw.seconds !== undefined ? 'ok' : 'neutral'}
        />
      </StatGrid>
      <div class="stopwatch-line">
        <StopwatchView sw={props.sw} />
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
      <DataTable
        title="Operations"
        caption="Operations and their classification"
        description="Read passes the Gatekeeper; write and critical wait for a second person. Confirm what the agent proposed or set it yourself."
        columns={['Tool', 'Effective', 'Agent proposal', 'Your decision']}
      >
        {props.rows.map((r) => (
          <OperationRow r={r} action={`/assistant/${ir.system.id}/confirm`} csrf={props.csrf} />
        ))}
      </DataTable>
    </Layout>
  );
}

/** Adds the assistant routes. Approvers may confirm; any signed-in person may view and drop descriptions. */
export function mountAssistant(app: Hono, o: AssistantOptions, d: AssistantDeps): void {
  const max = o.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const book = () => AuditLog.open(d.bookDir);
  const sysDir = (id: string) => join(o.root, 'generated', id);

  const home = (
    c: Context,
    s: NonNullable<ReturnType<AssistantDeps['signedIn']>>,
    error?: string,
    status: 200 | 400 = 200,
  ) => {
    const b = AuditLog.open(d.bookDir, { readOnly: true });
    const systems = listSystems(o.root).map((ir) => ({
      ir,
      sw: stopwatchFor(b, ir),
      unconfirmed: ir.operations.filter((x) => x.classificationSource === 'unknown').length,
    }));
    return d.page(
      c,
      <AssistantHomePage user={s.user} csrf={s.session.csrf} systems={systems} {...(error ? { error } : {})} />,
      status,
    );
  };

  const systemPage = (
    c: Context,
    s: NonNullable<ReturnType<AssistantDeps['signedIn']>>,
    id: string,
    extra: { error?: string; notice?: string } = {},
    status: 200 | 400 | 403 | 409 = 200,
  ) => {
    const dir = sysDir(id);
    if (!SYSTEM_RE.test(id) || !existsSync(join(dir, 'ir.json')))
      return home(c, s, `No generated system "${id}". Drop its description first.`, 400);
    const ir = BridgeIRSchema.parse(JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')));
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
      <AssistantSystemPage
        user={s.user}
        csrf={s.session.csrf}
        ir={ir}
        rows={rows}
        stale={review.stale}
        unknownIds={review.unknownIds}
        hasProposal={Boolean(proposal)}
        sw={stopwatchFor(AuditLog.open(d.bookDir, { readOnly: true }), ir)}
        {...(error ? { error } : {})}
        {...(extra.notice ? { notice: extra.notice } : {})}
      />,
      status,
    );
  };

  app.get('/assistant', (c) => {
    const s = d.signedIn(c);
    if (!s) return d.toLogin(c);
    return home(c, s);
  });

  app.post('/assistant/generate', async (c) => {
    const s = d.signedIn(c);
    if (!s) return c.text('Sign in first, then drop the file again.', 401);
    const form = await c.req.parseBody();
    if (!d.csrfOk(c, s, form.csrf)) return c.text('Upload refused: reload the assistant page and try again.', 403);
    const file = form.description;
    if (!(file instanceof File)) return home(c, s, 'Choose a description file to upload.', 400);
    const checked = validateUpload(file, { maxBytes: max, extensions: ASSISTANT_EXTENSIONS });
    if (!checked.ok) return home(c, s, checked.message, 400);
    const legacy = join(o.root, 'legacy');
    mkdirSync(legacy, { recursive: true });
    const target = join(legacy, checked.name);
    writeFileSync(target, Buffer.from(await file.arrayBuffer()));
    try {
      const r = generate(target, { cwd: o.root, book: book() });
      return c.redirect(`/assistant/${r.ir.system.id}`, 303);
    } catch (e) {
      return home(c, s, `Generate failed: ${(e as Error).message}`, 400);
    }
  });

  app.get('/assistant/:system', (c) => {
    const s = d.signedIn(c);
    if (!s) return d.toLogin(c);
    return systemPage(c, s, c.req.param('system'));
  });

  app.post('/assistant/:system/confirm', async (c) => {
    const s = d.signedIn(c);
    if (!s) return c.text('Sign in first, then confirm again.', 401);
    const form = await c.req.parseBody();
    if (!d.csrfOk(c, s, form.csrf))
      return c.text('Confirmation refused: reload the assistant page and try again.', 403);
    const id = c.req.param('system');
    if (!s.user.roles.includes('approver'))
      return systemPage(c, s, id, { error: `${s.user.id} cannot confirm classifications. Ask an approver.` }, 403);
    const op = typeof form.id === 'string' ? form.id : '';
    const cls = typeof form.classification === 'string' ? form.classification : '';
    if (!(CLASSIFICATIONS as readonly string[]).includes(cls))
      return systemPage(c, s, id, { error: 'Choose a classification: read, write or critical.' }, 400);
    const dir = sysDir(id);
    if (!SYSTEM_RE.test(id) || !existsSync(join(dir, 'ir.json'))) return systemPage(c, s, id);
    try {
      const r = confirmOperation(
        dir,
        { id: op, classification: cls as Classification, confirmedBy: s.user.id, acceptNaming: form.naming === 'yes' },
        { book: book(), render: (ir) => renderDerived(dir, ir) },
      );
      return systemPage(c, s, id, { notice: `${op}: ${r.message}` });
    } catch (e) {
      return systemPage(c, s, id, { error: (e as Error).message }, 409);
    }
  });
}
