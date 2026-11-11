import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { BridgeIRSchema } from '@legacy-bridge/ir';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EchoAdapter,
  BridgeEnvironment,
  TokenRegistry,
  createHttpFetch,
  createBridgeServerFactory,
  createOperationRunner,
  type Identity,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = BridgeIRSchema.parse(JSON.parse(readFileSync(join(here, '../../ir/examples/echo.ir.json'), 'utf8')));
const POLICIES = `
@id("clerks-read") permit (principal in Group::"clerks", action == Action::"read", resource in System::"echo");
@id("clerks-write") permit (principal in Group::"clerks", action == Action::"write", resource in System::"echo");
`;

const alice: Identity = { principal: { id: 'alice', groups: ['clerks'] } };
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'runtime-'));
  const env = BridgeEnvironment.open({ home, policies: [POLICIES], approvalBaseUrl: 'http://localhost:4747' });
  const adapter = new EchoAdapter(ir);
  const factory = createBridgeServerFactory({ ir, adapter, env });
  return { home, env, adapter, factory };
}

async function connect(
  fetchImpl: (r: Request) => Promise<Response>,
  opts: { elicitation?: boolean; onElicit?: (url: string) => Promise<'accept' | 'decline'> } = {},
) {
  const client = new Client(
    { name: 'test-agent', version: '1.0.0' },
    {
      versionNegotiation: { mode: 'auto' },
      ...(opts.elicitation ? { capabilities: { elicitation: { url: {} } } } : {}),
    },
  );
  if (opts.elicitation) {
    client.setRequestHandler('elicitation/create', async (req) => {
      const url = (req.params as { url?: string }).url ?? '';
      return { action: opts.onElicit ? await opts.onElicit(url) : 'accept' };
    });
  }
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => fetchImpl(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

function inProcess(factory: ReturnType<typeof setup>['factory'], identity: Identity = alice) {
  const handler = createMcpHandler(() => factory(identity));
  closers.push(() => handler.close());
  return (r: Request) => handler.fetch(r);
}

const text = (r: unknown) =>
  ((r as { content: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

describe('runtime – tools from IR (Req 1)', () => {
  it('lists IR tools plus helper tools with hints and audit params', async () => {
    const { factory } = setup();
    const client = await connect(inProcess(factory));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(['bridge_approval_status', 'bridge_whoami', 'echo_read_message', 'echo_store_message']);
    const read = tools.find((t) => t.name === 'echo_read_message')!;
    const write = tools.find((t) => t.name === 'echo_store_message')!;
    expect(read.annotations).toMatchObject({ readOnlyHint: true });
    expect(write.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(Object.keys((read.inputSchema as { properties: object }).properties)).toEqual(['message', 'bridge_intent']);
    expect(Object.keys((write.inputSchema as { properties: object }).properties)).toContain('bridge_approval_id');
  });
});

describe('runtime – Gatekeeper wiring (Req 2)', () => {
  it('reads pass and are recorded with the agent identity', async () => {
    const { factory, env } = setup();
    const client = await connect(inProcess(factory));
    const r = await client.callTool({
      name: 'echo_read_message',
      arguments: { message: 'boo', bridge_intent: 'say hi' },
    });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toContain('boo');
    const [intent, outcome] = env.book.entries();
    expect(intent).toMatchObject({
      kind: 'intent',
      principal: 'alice',
      intent: 'say hi',
      agent: { client: 'test-agent 1.0.0' },
    });
    expect(outcome!.result!.status).toBe('ok');
  });

  it('blocks principals without a permit as a tool error', async () => {
    const { factory } = setup();
    const client = await connect(inProcess(factory, { principal: { id: 'eve', groups: [] } }));
    const r = await client.callTool({ name: 'echo_read_message', arguments: { message: 'x' } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Blocked by the Gatekeeper.*default deny/);
  });
});

describe('runtime – approval flow (Req 3)', () => {
  it('falls back to a link when the client has no URL elicitation', async () => {
    const { factory, env, adapter } = setup();
    const client = await connect(inProcess(factory));
    const r1 = await client.callTool({ name: 'echo_store_message', arguments: { message: 'new price' } });
    const t1 = text(r1);
    expect(t1).toMatch(/second person/);
    const id = /approval id: ([0-9a-f-]{36})/.exec(t1)![1]!;
    expect(t1).toContain(`http://localhost:4747/approve/${id}`);
    expect(adapter.stored).toEqual([]);

    env.approvals.decide(id, { approver: 'bob', verdict: 'approve' });
    const r2 = await client.callTool({
      name: 'echo_store_message',
      arguments: { message: 'ignored', bridge_approval_id: id },
    });
    expect(r2.isError).toBeFalsy();
    expect(text(r2)).toMatch(/ECHO-1/);
    expect(adapter.stored).toEqual(['new price']);
  });

  it('opens the approval screen via URL elicitation and executes after approval in one call', async () => {
    const { factory, env, adapter } = setup();
    const client = await connect(inProcess(factory), {
      elicitation: true,
      onElicit: async (url) => {
        const id = url.split('/').pop()!;
        env.approvals.decide(id, { approver: 'bob', verdict: 'approve', corrections: { message: 'corrected' } });
        return 'accept';
      },
    });
    const r = await client.callTool({ name: 'echo_store_message', arguments: { message: 'proposed' } });
    expect(r.isError).toBeFalsy();
    expect(adapter.stored).toEqual(['corrected']);
  });

  it('reports still-pending approvals after elicitation without executing', async () => {
    const { factory, adapter } = setup();
    const client = await connect(inProcess(factory), { elicitation: true, onElicit: async () => 'accept' });
    const r = await client.callTool({ name: 'echo_store_message', arguments: { message: 'p' } });
    expect(text(r)).toMatch(/still waiting/i);
    expect(adapter.stored).toEqual([]);
  });

  it('reports approval status only to the requesting principal', async () => {
    const { factory } = setup();
    const client = await connect(inProcess(factory));
    const r1 = await client.callTool({ name: 'echo_store_message', arguments: { message: 'p' } });
    const id = /approval id: ([0-9a-f-]{36})/.exec(text(r1))![1]!;
    const s = await client.callTool({ name: 'bridge_approval_status', arguments: { approval_id: id } });
    expect(text(s)).toMatch(/pending/);
    const other = await connect(inProcess(factory, { principal: { id: 'mallory', groups: ['clerks'] } }));
    const s2 = await other.callTool({ name: 'bridge_approval_status', arguments: { approval_id: id } });
    expect(s2.isError).toBe(true);
  });
});

describe('runtime – HTTP transport (Req 4)', () => {
  it('requires a bearer token for this audience and rejects foreign hosts', async () => {
    const { factory, home } = setup();
    const tokens = new TokenRegistry(join(home, 'tokens.json'));
    const good = tokens.issue({ audience: 'bridge:echo', principal: 'alice', groups: ['clerks'], label: 'test' });
    const foreign = tokens.issue({ audience: 'bridge:other', principal: 'alice', groups: ['clerks'], label: 'test' });
    const fetchImpl = createHttpFetch({ factory, tokens, audience: 'bridge:echo' });
    closers.push(() => fetchImpl.close());

    const post = (headers: Record<string, string>) =>
      fetchImpl(
        new Request('http://localhost/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: '{}',
        }),
      );
    expect((await post({})).status).toBe(401);
    expect((await post({ authorization: `Bearer ${foreign}` })).status).toBe(401);
    expect((await post({ authorization: `Bearer ${good}`, host: 'evil.example' })).status).toBe(403);

    const authed = (r: Request) => {
      r.headers.set('authorization', `Bearer ${good}`);
      return fetchImpl(r);
    };
    const client = await connect(authed);
    const who = await client.callTool({ name: 'bridge_whoami', arguments: {} });
    expect(text(who)).toMatch(/alice/);
  });
});

describe('runtime – operation runner for app tools', () => {
  it('runs IR operations through the Gatekeeper with the same audit entries', async () => {
    const { env, adapter } = setup();
    const run = createOperationRunner({ ir, adapter, env });
    const write = ir.operations.find((o) => o.toolName === 'echo_store_message')!;
    const pending = await run({ op: write, principal: alice.principal, client: 'app', params: { message: 'x' } });
    expect(pending.status).toBe('pending');
    expect(adapter.stored).toEqual([]);
    if (pending.status !== 'pending') return;
    env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await run({
      op: write,
      principal: alice.principal,
      client: 'app',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(done).toMatchObject({ status: 'ok', documentNumber: 'ECHO-1' });
    expect(adapter.stored).toEqual(['x']);
    const kinds = env.book
      .entries()
      .filter((e) => e.correlationId === pending.correlationId)
      .map((e) => e.kind);
    expect(kinds).toContain('intent');
    expect(kinds).toContain('approval');
    expect(kinds.at(-1)).toBe('outcome');
  });
});

describe('architecture', () => {
  it('only makeTarget() touches adapter.invoke / adapter.dryRun', () => {
    const src = join(here, '../src');
    // The app kit (src/app/) builds on the runner and never touches an adapter either.
    for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts'))) {
      const code = readFileSync(join(src, f), 'utf8');
      const hits = [...code.matchAll(/adapter\.(invoke|dryRun)\b/g)];
      if (f !== 'server.ts') expect(hits, f).toHaveLength(0);
      else {
        const body = code.slice(code.indexOf('function makeTarget'), code.indexOf('// end makeTarget'));
        expect(hits.length).toBeGreaterThan(0);
        for (const h of hits) expect(body).toContain(h[0]);
        expect(code.split('adapter.invoke').length - 1).toBe(body.split('adapter.invoke').length - 1);
        expect(code.split('adapter.dryRun').length - 1).toBe(body.split('adapter.dryRun').length - 1);
      }
    }
  });
});
