/**
 * Auditability proof for the skeleton (FEAT-006, .kiro/specs/auditability). The single place that drives every call
 * path – MCP in memory and over HTTP, createOperationRunner, approval decisions on the screen, reveals, enrichment
 * confirmations, kill switch, rate limit, adapter errors, placeholder failures – and checks the rules of
 * .kiro/steering/audit.md for each: intent + outcome with one correlation id, required fields, no clear personal value
 * in the chain, fail-closed when the book cannot be written, a chain that verifies, tampering found at the first broken
 * entry. Test ids (A1…A9) refer to docs/auditability.md. Invented data only; no app code.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { AuditLog, canonicalJson, generateAnchorKey, hashEntry, type Entry } from '@legacy-bridge/audit-log';
import type { GateResult, Principal } from '@legacy-bridge/gatekeeper';
import { CONFIRMED_FILE, PROPOSAL_FILE, confirmField, confirmOperation, generate } from '@legacy-bridge/generator';
import {
  TokenRegistry,
  createHttpFetch,
  createBridgeServerFactory,
  createOperationRunner,
  type Identity,
} from '@legacy-bridge/runtime';
import { createApprovalApp } from '@legacy-bridge/web';
import fc from 'fast-check';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { decide, login } from '../../web/test/helpers.ts';
import {
  BASE,
  BROKEN,
  CLEAR_VALUES,
  HOLDERS,
  IR,
  LIST,
  LedgerAdapter,
  NEW_IBAN,
  POLICIES,
  UPDATE,
  alice,
  assertAudited,
  chainText,
  expectNoClearValues,
  harness,
  mallory,
  op,
  type Harness,
  type Trace,
} from './audit-harness.ts';

const here = dirname(fileURLToPath(import.meta.url));
const CLIENT = 'audit-agent 1.0.0';
const PLACEHOLDER = /^\[\[[A-Z]+_[0-9a-f]{4,8}\]\]$/;
const NO_REVEAL = POLICIES.split('\n')
  .filter((l) => !l.includes('revealSensitive'))
  .join('\n');

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const runner = (h: Harness) => {
  const run = createOperationRunner({ ir: IR, adapter: h.adapter, env: h.env });
  return (
    tool: string,
    params: Record<string, unknown>,
    o: { principal?: Principal; approvalId?: string; intent?: string } = {},
  ) =>
    run({
      op: op(tool),
      principal: o.principal ?? alice,
      client: CLIENT,
      params,
      ...(o.intent ? { intent: o.intent } : {}),
      ...(o.approvalId ? { approvalId: o.approvalId } : {}),
    });
};

type Ok = Extract<GateResult, { status: 'ok' }>;
const rowsOf = (r: GateResult) => (r as Ok).data as Array<Record<string, string>>;

const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');
const auditId = (r: unknown) => /\[audit ([0-9a-f-]{36})\]/.exec(text(r))?.[1];

async function inMemoryClient(h: Harness, identity: Identity) {
  const factory = createBridgeServerFactory({ ir: IR, adapter: h.adapter, env: h.env });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = factory(identity);
  await server.connect(serverSide);
  const client = new Client({ name: 'audit-agent', version: '1.0.0' });
  await client.connect(clientSide);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

async function httpClient(fetchImpl: (r: Request) => Promise<Response>) {
  const client = new Client({ name: 'audit-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => fetchImpl(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

/** The agent reads first (placeholders minted in its session), then asks to change the account of the first row. */
async function requestChange(h: Harness, intent = 'The holder asked to change the account.') {
  const run = runner(h);
  const list = await run(LIST, {});
  expect(list.status).toBe('ok');
  const row = rowsOf(list)[0]!;
  expect(row.iban).toMatch(PLACEHOLDER);
  const pending = await run(UPDATE, { id: row.id, iban: row.iban }, { intent: `${intent} Holder ${row.holder}.` });
  expect(pending.status, JSON.stringify(pending)).toBe('pending');
  return { run, row, pending: pending as Extract<GateResult, { status: 'pending' }> };
}

function screen(h: Harness) {
  return createApprovalApp({ env: h.env, devLogin: true });
}

function events(h: Harness, type: string): Entry[] {
  return h.env.book.entries().filter((e) => e.kind === 'event' && e.data?.type === type);
}

describe('A1 every call path writes intent + outcome with one correlation id and all required fields', () => {
  it('MCP over an in-memory transport: a read and a denied read', async () => {
    const h = harness();
    const client = await inMemoryClient(h, { principal: alice });
    const r = await client.callTool({
      name: LIST,
      arguments: { bridge_intent: `Find the account that pays to ${HOLDERS[0]!.iban}` },
    });
    expect(r.isError ?? false, text(r)).toBe(false);
    expectNoClearValues(text(r));
    const entries = assertAudited(h.env, auditId(r)!, {
      decisions: ['allow'],
      policies: ['ledger-readers'],
      outcomes: ['ok'],
      viaRuntime: true,
      principal: 'alice',
    });
    expect(entries[0]!.agent?.client).toBe('audit-agent 1.0.0');
    // The intent is the agent's words, pseudonymised: the IBAN in it is a placeholder in the chain.
    expect(entries[0]!.intent).toMatch(/^Find the account that pays to \[\[IBAN_[0-9a-f]{4,8}\]\]$/);
    expect(entries[1]!.data).toMatchObject({ pseudonymised: expect.any(Array) });

    const stranger = await inMemoryClient(h, { principal: mallory });
    const denied = await stranger.callTool({ name: LIST, arguments: {} });
    expect(denied.isError).toBe(true);
    // A blocked call names its audit record, so a human can look it up.
    assertAudited(h.env, auditId(denied)!, {
      decisions: ['deny'],
      outcomes: ['blocked'],
      message: /default deny/,
      viaRuntime: true,
      principal: 'mallory',
    });
    expect(h.adapter.invocations).toHaveLength(1);
  });

  it('MCP over HTTP: the token holder is the principal; a token for another audience is refused before any entry or adapter call', async () => {
    const h = harness();
    const tokens = new TokenRegistry(join(h.home, 'tokens.json'));
    const good = tokens.issue({ audience: 'bridge:ledger', principal: 'alice', groups: alice.groups, label: 'agent' });
    const foreign = tokens.issue({ audience: 'bridge:other', principal: 'alice', groups: alice.groups, label: 'x' });
    const factory = createBridgeServerFactory({ ir: IR, adapter: h.adapter, env: h.env });
    const fetchImpl = createHttpFetch({ factory, tokens, audience: 'bridge:ledger' });
    closers.push(() => fetchImpl.close());

    const refused = await fetchImpl(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${foreign}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: LIST, arguments: {} } }),
      }),
    );
    expect(refused.status).toBe(401);
    // Documented choice: no authenticated principal, so nothing is recorded and nothing runs.
    expect(h.env.book.entries()).toHaveLength(0);
    expect(h.adapter.invocations).toHaveLength(0);

    const client = await httpClient((r) => {
      r.headers.set('authorization', `Bearer ${good}`);
      return fetchImpl(r);
    });
    const r = await client.callTool({ name: LIST, arguments: {} });
    expect(r.isError ?? false, text(r)).toBe(false);
    const entries = assertAudited(h.env, auditId(r)!, { outcomes: ['ok'], viaRuntime: true, principal: 'alice' });
    expect(JSON.stringify(entries)).not.toContain(good);
  });

  it('createOperationRunner (the path apps use) records the same pair', async () => {
    const h = harness();
    const r = await runner(h)(LIST, {}, { intent: 'Weekly check.' });
    expect(r.status).toBe('ok');
    const [intent] = assertAudited(h.env, r.correlationId, { outcomes: ['ok'], viaRuntime: true, principal: 'alice' });
    expect(intent!.intent).toBe('Weekly check.');
  });

  it('a call refused because known personal values could not be registered runs nothing and writes nothing', async () => {
    const h = harness();
    class Broken extends LedgerAdapter {
      knownValues(): never {
        throw new Error('master data file missing');
      }
    }
    const adapter = new Broken();
    const factory = createBridgeServerFactory({ ir: IR, adapter, env: h.env });
    const handler = createMcpHandler(() => factory({ principal: alice }));
    closers.push(() => handler.close());
    const client = await httpClient((r) => handler.fetch(r));
    const r = await client.callTool({ name: LIST, arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/known personal values .* could not be registered/);
    expect(adapter.invocations).toHaveLength(0);
    expect(h.env.book.entries()).toHaveLength(0);
  });
});

describe('A2 writes: approval by a different person, one correlation id from request to commit', () => {
  it('pending -> approved with a correction on the screen -> committed with the document number in the outcome', async () => {
    const h = harness();
    const app = screen(h);
    const { run, row, pending } = await requestChange(h);
    expect(h.adapter.invocations).toHaveLength(1); // only the read

    const bob = await login(app, 'bob');
    const res = await decide(app, bob, pending.approvalId, { verdict: 'approve', corrections: { iban: NEW_IBAN } });
    expect(res.status, await res.clone().text()).toBe(200);

    const done = await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    expect(done.status, JSON.stringify(done)).toBe('ok');
    expect(done.correlationId).toBe(pending.correlationId);
    // The legacy system got the clear value the human set, never a placeholder.
    expect(h.adapter.invocations.at(-1)!.input).toEqual({ id: 'acc-1', iban: NEW_IBAN });

    const entries = assertAudited(h.env, pending.correlationId, {
      decisions: ['deny', 'allow'],
      outcomes: ['pending', 'ok'],
      approvals: ['pending', 'approved', 'approved'],
      documentNumber: 'DOC-2',
      viaRuntime: true,
      principal: 'alice',
    });
    const approved = entries.find((e) => e.kind === 'approval' && e.approval?.approver === 'bob' && !e.data?.consumed)!;
    expect(approved.approval!.corrections).toHaveLength(1);
    expect(String(approved.data!.message)).toMatch(/iban: agent proposed "\[\[.*\]\]", human set "(\[\[|\[redacted)/);
    expect(entries.find((e) => e.data?.consumed)).toBeDefined();
    const commit = entries.filter((e) => e.kind === 'intent').at(-1)!;
    expect(commit.approval).toMatchObject({ id: pending.approvalId, approver: 'bob' });
    expect(commit.decision!.policies).toContain('ledger-writers');
  });

  it('rejected on the screen: the commit attempt is blocked and recorded with the reason', async () => {
    const h = harness();
    const app = screen(h);
    const { run, row, pending } = await requestChange(h);
    const bob = await login(app, 'bob');
    expect(
      (await decide(app, bob, pending.approvalId, { verdict: 'reject', reason: 'Not confirmed by phone.' })).status,
    ).toBe(200);
    const r = await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    expect(r.status).toBe('blocked');
    assertAudited(h.env, pending.correlationId, {
      decisions: ['deny', 'deny'],
      outcomes: ['pending', 'blocked'],
      approvals: ['pending', 'rejected'],
      message: /rejected: Not confirmed by phone/,
      viaRuntime: true,
    });
    expect(h.adapter.invocations.filter((i) => i.op === 'ledger.update')).toHaveLength(0);
  });

  it('self-approval is refused on the screen and in the store; nothing is written or changed', async () => {
    const h = harness();
    const app = screen(h);
    const { pending } = await requestChange(h);
    const before = h.env.book.entries().length;
    const self = await login(app, 'alice');
    const res = await decide(app, self, pending.approvalId, { verdict: 'approve' });
    expect(res.status).toBe(403);
    expect(() => h.env.approvals.decide(pending.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow(
      /own request/,
    );
    expect(h.env.book.entries()).toHaveLength(before);
    expect(h.env.approvals.get(pending.approvalId)!.status).toBe('pending');
  });

  it('an approval cannot be replayed: the second commit is blocked and recorded, the adapter ran once', async () => {
    const h = harness();
    const { run, row, pending } = await requestChange(h);
    h.env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    expect((await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId })).status).toBe('ok');
    const replay = await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    expect(replay.status).toBe('blocked');
    assertAudited(h.env, pending.correlationId, {
      decisions: ['deny', 'allow', 'deny'],
      outcomes: ['pending', 'ok', 'blocked'],
      message: /already used/,
    });
    expect(h.adapter.invocations.filter((i) => i.op === 'ledger.update')).toHaveLength(1);
  });
});

describe('A3 kill switch and rate limit are decisions on the record', () => {
  it('a blocked tool is blocked for reads; the global switch blocks writes while reads keep working', async () => {
    const h = harness();
    const run = runner(h);
    h.env.killSwitch.block(LIST);
    const killed = await run(LIST, {});
    assertAudited(h.env, killed.correlationId, {
      decisions: ['deny'],
      policies: ['base-kill-switch-tool'],
      outcomes: ['blocked'],
    });
    h.env.killSwitch.release(LIST);

    const { row, pending } = await requestChange(h);
    h.env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    h.env.killSwitch.setWritesKilled(true);
    const blocked = await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    assertAudited(h.env, blocked.correlationId, {
      decisions: ['deny', 'deny'],
      policies: ['base-kill-switch-writes'],
      outcomes: ['pending', 'blocked'],
    });
    const read = await run(LIST, {});
    expect(read.status).toBe('ok');
    expect(h.adapter.invocations.filter((i) => i.op === 'ledger.update')).toHaveLength(0);
  });

  it('a rate-limited call is recorded as a denied intent with policy rate-limit and a blocked outcome', async () => {
    const h = harness({ rateLimit: { burst: 2, perMinute: 1 } });
    const run = runner(h);
    await run(LIST, {});
    await run(LIST, {});
    const limited = await run(LIST, {});
    assertAudited(h.env, limited.correlationId, {
      decisions: ['deny'],
      policies: ['rate-limit'],
      outcomes: ['blocked'],
      message: /rate limit/,
    });
    expect(h.adapter.invocations).toHaveLength(2);
  });
});

describe('A4 failures of the legacy system and of placeholders are on the record without clear values', () => {
  it('an adapter error becomes an error outcome; its message is pseudonymised for the client and the chain', async () => {
    const h = harness();
    const r = await runner(h)(BROKEN, { iban: HOLDERS[0]!.iban });
    expect(r.status).toBe('error');
    expectNoClearValues(JSON.stringify(r));
    const [intent] = assertAudited(h.env, r.correlationId, { decisions: ['allow'], outcomes: ['error'] });
    expect(String(intent!.params!.iban)).toMatch(/^\[(\[IBAN_|redacted)/);
    expect(h.adapter.invocations).toHaveLength(1);
  });

  it('an unknown and a foreign placeholder block the call before the adapter, on the record (policy pii-guard)', async () => {
    const h = harness();
    const run = runner(h);
    const unknown = await run(BROKEN, { iban: '[[IBAN_dead]]' });
    expect(unknown).toMatchObject({ status: 'blocked', policies: expect.arrayContaining(['pii-guard']) });
    assertAudited(h.env, unknown.correlationId, {
      decisions: ['allow'],
      outcomes: ['blocked'],
      message: /Placeholder/,
    });
    // A placeholder minted for carol cannot be used by alice.
    const carol = { id: 'carol', groups: ['ledger-readers'] };
    const theirs = rowsOf(await run(LIST, {}, { principal: carol }))[0]!.iban;
    const foreign = await run(UPDATE, { id: 'acc-1', iban: theirs! });
    expect(foreign).toMatchObject({ status: 'blocked', policies: expect.arrayContaining(['pii-guard']) });
    assertAudited(h.env, foreign.correlationId, { decisions: ['deny'], outcomes: ['blocked'], message: /Placeholder/ });
    expect(h.env.approvals.list()).toHaveLength(0);
    expect(h.adapter.invocations.map((i) => i.op)).toEqual(['ledger.list']);
  });
});

describe('A5 reveals and confirmations are events written before anything happens', () => {
  const reveal = (app: ReturnType<typeof screen>, who: { cookie: string; csrf: string }, id: string, ref: string) =>
    app.request(`${BASE}/api/approvals/${id}/reveal`, {
      method: 'POST',
      headers: {
        cookie: who.cookie,
        origin: BASE,
        'x-csrf-token': who.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ref }),
    });

  it('an allowed reveal records who, field and placeholder under the approval correlation id; never the value', async () => {
    const h = harness();
    const app = screen(h);
    const { row, pending } = await requestChange(h);
    const bob = await login(app, 'bob');
    const r = await reveal(app, bob, pending.approvalId, row.iban!);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { value: string }).value).toBe(HOLDERS[0]!.iban);
    const [ev] = events(h, 'pii-revealed');
    expect(ev).toMatchObject({
      correlationId: pending.correlationId,
      principal: 'bob',
      decision: { effect: 'allow', policies: ['ledger-approvers-reveal'] },
      data: { approvalId: pending.approvalId, placeholder: row.iban, by: 'bob' },
    });
    assertAudited(h.env, pending.correlationId, { outcomes: ['pending'] });
  });

  it('a refused reveal is recorded as pii-reveal-denied; a reveal whose event cannot be written returns no value', async () => {
    const h = harness({ policies: [NO_REVEAL] });
    const app = screen(h);
    const { row, pending } = await requestChange(h);
    const bob = await login(app, 'bob');
    const denied = await reveal(app, bob, pending.approvalId, row.iban!);
    expect(denied.status).toBe(403);
    expect(events(h, 'pii-reveal-denied')).toHaveLength(1);
    expect(events(h, 'pii-reveal-denied')[0]!.decision!.effect).toBe('deny');

    const allowed = harness();
    const app2 = screen(allowed);
    const c = await requestChange(allowed);
    const bob2 = await login(app2, 'bob');
    allowed.failAppend = (_n, input) => input.kind === 'event';
    const r = await reveal(app2, bob2, c.pending.approvalId, c.row.iban!);
    expect(r.status).toBe(503);
    expectNoClearValues(await r.text());
    expect(events(allowed, 'pii-revealed')).toHaveLength(0);
  });

  it('classification and field-semantics confirmations record "agent proposed X, human set Y"; no entry, no change', () => {
    const h = harness();
    const root = mkdtempSync(join(tmpdir(), 'audit-enrich-'));
    const file = join(root, 'contacts.edmx');
    cpSync(join(here, '../../adapter-odata/test/fixtures/contacts-v2.edmx'), file);
    const { dir, ir } = generate(file, { cwd: root, outDir: join(root, 'generated'), systemId: 'contacts' });
    const GET = 'Contacts.get';
    writeFileSync(
      join(dir, PROPOSAL_FILE),
      JSON.stringify({
        system: ir.system.id,
        sourceHash: ir.system.sourceHash,
        proposedBy: 'interface-analyst',
        operations: [{ id: GET, classification: 'read', fields: [{ path: 'output.Remark', sensitivity: 'personal' }] }],
      }),
    );
    const irBefore = readFileSync(join(dir, 'ir.json'), 'utf8');

    // Book cannot be written: neither confirmation changes anything.
    h.failAppend = () => true;
    expect(() =>
      confirmOperation(dir, { id: GET, classification: 'read', confirmedBy: 'bob' }, { book: h.env.book }),
    ).toThrow(/Audit log/);
    expect(() =>
      confirmField(
        dir,
        { operation: GET, path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'bob' },
        { book: h.env.book },
      ),
    ).toThrow(/Audit log/);
    expect(readFileSync(join(dir, 'ir.json'), 'utf8')).toBe(irBefore);
    expect(existsSync(join(dir, CONFIRMED_FILE))).toBe(false);

    h.failAppend = () => false;
    confirmOperation(dir, { id: GET, classification: 'read', confirmedBy: 'bob' }, { book: h.env.book });
    confirmField(
      dir,
      { operation: GET, path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'carol' },
      { book: h.env.book },
    );
    const [cls] = events(h, 'classification-confirmed');
    const [fld] = events(h, 'field-semantics-confirmed');
    expect(cls).toMatchObject({ principal: 'bob', system: 'contacts', data: { proposed: 'read', set: 'read' } });
    expect(String(cls!.data!.message)).toMatch(/^agent proposed read, bob set read/);
    expect(fld).toMatchObject({
      principal: 'carol',
      data: { path: 'output.Remark', set: { sensitivity: 'internal' } },
    });
    expect(String(fld!.data!.message)).toMatch(/^agent proposed .*\/personal, carol set .*\/internal/);
    for (const e of [cls!, fld!]) expect(e.descriptionHash).toBe(ir.system.sourceHash);
    expect(h.env.book.verify().ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A6 fail-closed: random call sequences while the book fails at random points.

type Step = 'read' | 'denied-read' | 'broken' | 'request' | 'approve' | 'commit';
const stepArb = fc.constantFrom<Step>('read', 'denied-read', 'broken', 'request', 'approve', 'commit');

interface RunLog {
  /** What the client got, with the trace length at that moment (the matching outcome must be written before). */
  results: Array<{ r: GateResult; at: number }>;
  /** Fail-closed problems seen during the run (a decision that changed state without an entry). */
  problems: string[];
}

async function playSequence(h: Harness, steps: Step[]): Promise<RunLog> {
  const run = runner(h);
  const log: RunLog = { results: [], problems: [] };
  const got = (r: GateResult) => {
    log.results.push({ r, at: h.trace.length });
    return r;
  };
  const pending: Array<{ approvalId: string; iban: string }> = [];
  let lastIban: string | undefined;
  for (const step of steps) {
    if (step === 'read') {
      const r = got(await run(LIST, {}));
      if (r.status === 'ok') lastIban = rowsOf(r)[0]!.iban;
    } else if (step === 'denied-read') got(await run(LIST, {}, { principal: mallory }));
    else if (step === 'broken') got(await run(BROKEN, {}));
    else if (step === 'request' && lastIban) {
      const r = got(await run(UPDATE, { id: 'acc-1', iban: lastIban }));
      if (r.status === 'pending') pending.push({ approvalId: r.approvalId, iban: lastIban });
    } else if (step === 'approve' && pending.length) {
      const { approvalId } = pending.at(-1)!;
      const before = h.env.approvals.get(approvalId)?.status;
      try {
        h.env.approvals.decide(approvalId, { approver: 'bob', verdict: 'approve' });
      } catch {
        const after = h.env.approvals.get(approvalId)?.status;
        if (after !== before) log.problems.push(`approval ${approvalId} changed to ${after} without an entry`);
      }
    } else if (step === 'commit' && pending.length) {
      const { approvalId, iban } = pending.at(-1)!;
      got(await run(UPDATE, { id: 'acc-1', iban }, { approvalId }));
    }
  }
  return log;
}

/** Violations of the fail-closed rules in one run; empty means the run was fine. */
function failClosedViolations(h: Harness, log: RunLog): string[] {
  const problems: string[] = [...log.problems];
  const t = h.trace;
  const appends = (pred: (a: Extract<Trace, { type: 'append' }>) => boolean, upTo = t.length) =>
    t.slice(0, upTo).filter((x): x is Extract<Trace, { type: 'append' }> => x.type === 'append' && pred(x));

  t.forEach((x, i) => {
    if (x.type !== 'invoke') return;
    const intent = appends((a) => a.kind === 'intent' && a.correlationId === x.correlationId, i).at(-1);
    if (!intent?.ok) problems.push(`adapter ran for ${x.correlationId} without a written intent entry`);
    if (x.op === 'ledger.update') {
      const consumed = appends((a) => a.kind === 'approval' && a.correlationId === x.correlationId, i).at(-1);
      if (!consumed?.ok) problems.push(`write ran for ${x.correlationId} without a recorded approval consumption`);
    }
  });
  for (const { r, at } of log.results) {
    if (r.status === 'error') continue;
    const out = appends((a) => a.kind === 'outcome' && a.correlationId === r.correlationId, at).at(-1);
    if (!out?.ok || out.status !== r.status)
      problems.push(`client got ${r.status} for ${r.correlationId} without a matching outcome entry`);
  }
  // Every intent that was written is followed by an outcome attempt (no silent drop of the second entry).
  t.forEach((x, i) => {
    if (x.type !== 'append' || x.kind !== 'intent' || !x.ok) return;
    const later = t
      .slice(i + 1)
      .some((y) => y.type === 'append' && y.kind === 'outcome' && y.correlationId === x.correlationId);
    if (!later) problems.push(`intent ${x.correlationId} has no outcome attempt`);
  });
  const v = h.env.book.verify();
  if (!v.ok) problems.push(`chain broken: ${JSON.stringify(v.firstBreak)}`);
  return problems;
}

const failuresArb = fc.uniqueArray(fc.nat({ max: 40 }), { maxLength: 4 });

describe('A6 fail-closed (no log entry, no action)', () => {
  it('a failed intent append blocks the call before the adapter; a failed outcome append withholds the data', async () => {
    const h = harness();
    h.failAppend = (_n, input) => input.kind === 'intent';
    const r = await runner(h)(LIST, {});
    expect(r).toMatchObject({ status: 'error', message: expect.stringMatching(/^Call refused: Audit log/) });
    expect(h.adapter.invocations).toHaveLength(0);

    h.failAppend = (_n, input) => input.kind === 'outcome';
    const r2 = await runner(h)(LIST, {});
    expect(r2).toMatchObject({ status: 'error', message: expect.stringMatching(/^Outcome not recorded/) });
    expect('data' in r2).toBe(false);
    // The crash signature stays visible: an intent without outcome.
    expect(h.env.book.verify().openCorrelations).toEqual([r2.correlationId]);
  });

  it('an approval request that cannot be recorded opens no approval and still closes its intent with an outcome', async () => {
    const h = harness();
    const run = runner(h);
    const row = rowsOf(await run(LIST, {}))[0]!;
    h.failAppend = (_n, input) => input.kind === 'approval';
    const r = await run(UPDATE, { id: row.id, iban: row.iban });
    expect(r.status).toBe('error');
    expect(h.env.approvals.list()).toHaveLength(0);
    h.failAppend = () => false;
    assertAudited(h.env, r.correlationId, {
      decisions: ['deny'],
      outcomes: ['error'],
      message: /not recorded|refused/,
    });
  });

  it('PBT: for random call sequences with random book failures the rules hold', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 3, maxLength: 9 }), failuresArb, async (steps, failures) => {
        const h = harness();
        const failing = new Set(failures);
        h.failAppend = (n) => failing.has(n);
        const log = await playSequence(h, ['read', ...steps]);
        expect(failClosedViolations(h, log)).toEqual([]);
        expectNoClearValues(chainText(h.env));
      }),
      { numRuns: 40 },
    );
  }, 120_000);

  it('mutation check: a Gatekeeper that ignores a failed append is caught at once', async () => {
    const run = await fc.check(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 5 }), async (steps) => {
        const h = harness();
        h.swallow = true; // the append "fails" but the caller carries on, as with a catch-and-ignore
        h.failAppend = (_n, input) => input.kind === 'intent';
        const log = await playSequence(h, ['read', ...steps]);
        expect(failClosedViolations(h, log)).toEqual([]);
      }),
      { numRuns: 5 },
    );
    expect(run.failed).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A7 tamper evidence on a chain produced by real calls.

describe('A7 tampering is found at the first broken entry; anchors catch replacement and truncation', () => {
  let base: { dir: string; lines: string[] };
  const key = generateAnchorKey();

  beforeAll(async () => {
    const h = harness();
    const { run, row, pending } = await requestChange(h);
    h.env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    await run(LIST, {}, { principal: mallory });
    await run(BROKEN, {});
    h.env.book.anchor(key.privateKey, '2026-11-07');
    base = { dir: h.env.book.dir, lines: chainText(h.env).trimEnd().split('\n') };
    expect(base.lines.length).toBeGreaterThan(10);
  });

  function tampered(lines: string[]) {
    const dir = mkdtempSync(join(tmpdir(), 'audit-tamper-'));
    cpSync(join(base.dir, 'anchors.jsonl'), join(dir, 'anchors.jsonl'));
    writeFileSync(join(dir, 'chain.jsonl'), lines.join('\n') + '\n');
    return AuditLog.open(dir, { readOnly: true }).verify({ publicKey: key.publicKey });
  }

  const kindArb = fc.constantFrom('modify', 'modify-and-rehash', 'delete', 'swap');

  it('PBT: modify, modify and rehash, delete or swap a random entry -> verify names exactly the first broken line', () => {
    expect(tampered(base.lines).ok).toBe(true);
    fc.assert(
      fc.property(kindArb, fc.nat(), (kind, seed) => {
        const lines = [...base.lines];
        const last = lines.length - 1;
        const i = seed % (kind === 'swap' ? last : lines.length);
        let expectedLine: number | 'anchor';
        if (kind === 'modify' || kind === 'modify-and-rehash') {
          const e = JSON.parse(lines[i]!) as Entry;
          const { hash: _h, ...rest } = { ...e, principal: 'forger' };
          const forged = { ...rest, hash: kind === 'modify' ? e.hash : hashEntry(rest) };
          lines[i] = canonicalJson(forged);
          expectedLine = kind === 'modify' ? i + 1 : i === last ? 'anchor' : i + 2;
        } else if (kind === 'delete') {
          lines.splice(i, 1);
          expectedLine = i === last ? 'anchor' : i + 1;
        } else {
          [lines[i], lines[i + 1]] = [lines[i + 1]!, lines[i]!];
          expectedLine = i + 1;
        }
        const r = tampered(lines);
        expect(r.ok).toBe(false);
        if (expectedLine === 'anchor') expect(r.firstBreak!.reason).toMatch(/anchor/);
        else expect(r.firstBreak!.line, `${kind} at line ${i + 1}: ${r.firstBreak!.reason}`).toBe(expectedLine);
      }),
      { numRuns: 120 },
    );
  });

  it('the signed anchor detects a wholesale replacement by another valid chain', async () => {
    const other = harness();
    const run = runner(other);
    for (let n = 0; n < 8; n++) await run(LIST, {});
    const forged = readFileSync(other.env.book.file, 'utf8').trimEnd().split('\n');
    expect(other.env.book.verify().ok).toBe(true);
    const r = tampered(forged);
    expect(r.ok).toBe(false);
    expect(r.firstBreak!.reason).toMatch(/anchor .* does not match/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A8 field completeness over a whole session of mixed calls.

describe('A8 every entry of a mixed session is complete and free of clear values', () => {
  it('intents carry timestamp, principal, agent, tool, system, description hash, params and decision; ok outcomes a response hash', async () => {
    const h = harness();
    const app = screen(h);
    const { run, row, pending } = await requestChange(h);
    const bob = await login(app, 'bob');
    await decide(app, bob, pending.approvalId, { verdict: 'approve' });
    await run(UPDATE, { id: row.id, iban: row.iban }, { approvalId: pending.approvalId });
    await run(LIST, {}, { principal: mallory });
    await run(BROKEN, { iban: HOLDERS[1]!.iban });
    await run(BROKEN, { iban: '[[IBAN_beef]]' });

    const all = h.env.book.entries();
    const ids = new Set(all.filter((e) => e.kind === 'intent').map((e) => e.correlationId));
    expect(ids.size).toBeGreaterThanOrEqual(5);
    for (const id of ids) {
      const statuses = all.filter((e) => e.correlationId === id && e.kind === 'outcome').map((e) => e.result!.status);
      assertAudited(h.env, id, { outcomes: statuses, viaRuntime: true });
    }
    expectNoClearValues(chainText(h.env), CLEAR_VALUES);
    expect(h.env.book.verify().openCorrelations).toEqual([]);
  });
});
