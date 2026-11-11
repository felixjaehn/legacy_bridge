/** Shared app helpers (tool results, list items, Gatekeeper problems, checks) and the app HTTP wiring. */
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import {
  ApprovalIdSchema,
  DateSchema,
  EchoAdapter,
  IntentSchema,
  ProposalRejected,
  appAudience,
  checkLine,
  createAppFromSpec,
  createAppHttp,
  gateProblem,
  listItems,
  listen,
  loadTarget,
  mergeAdapterConfig,
  registerAdapter,
  startAppHttp,
  toolFail,
  toolOk,
} from '../src/index.ts';
import rules from './fixtures/stock-desk/rules.ts';
import { FIXTURES, StockAdapter, text, tmpHome } from './app-fixture.ts';

describe('tool results and helpers', () => {
  it('toolOk and toolFail carry text and structured content', () => {
    expect(toolOk('done', { a: 1 })).toEqual({
      content: [{ type: 'text', text: 'done' }],
      structuredContent: { a: 1 },
    });
    expect(toolFail('no')).toEqual({ content: [{ type: 'text', text: 'no' }], isError: true });
  });

  it('listItems reads plain and paged lists', () => {
    expect(listItems([{ a: 1 }])).toEqual([{ a: 1 }]);
    expect(listItems({ items: [{ b: 2 }], nextCursor: 'x' })).toEqual([{ b: 2 }]);
    expect(listItems(undefined)).toEqual([]);
  });

  it('gateProblem explains every non-ok result', () => {
    expect(gateProblem({ status: 'blocked', correlationId: 'c', reason: 'default deny', policies: ['p1'] })).toBe(
      'Blocked by the Gatekeeper: default deny (policies: p1).',
    );
    expect(gateProblem({ status: 'error', correlationId: 'c', message: 'boom' })).toBe('boom');
    expect(gateProblem({ status: 'ok', correlationId: 'c', data: 1 })).toBe('');
  });

  it('checkLine and the shared schemas', () => {
    expect(checkLine({ id: 'x', label: 'Price', status: 'amber', reason: 'too high' })).toBe('[AMBER] Price: too high');
    expect(DateSchema.safeParse('2026-11-06').success).toBe(true);
    expect(DateSchema.safeParse('6.11.2026').success).toBe(false);
    expect(IntentSchema.safeParse(undefined).success).toBe(true);
    expect(IntentSchema.safeParse('x'.repeat(501)).success).toBe(false);
    expect(ApprovalIdSchema.safeParse('').success).toBe(false);
    expect(new ProposalRejected('fix it')).toMatchObject({ name: 'ProposalRejected', message: 'fix it' });
  });
});

async function app() {
  const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
  return createAppFromSpec({
    specFile: join(FIXTURES, 'stock-desk', 'app.json'),
    rules,
    home: tmpHome(),
    adapters: { stock },
  });
}

async function mcpClient(url: string, token: string, fetchImpl?: (r: Request) => Promise<Response>) {
  const client = new Client({ name: 'http-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      ...(fetchImpl ? { fetch: (u, i) => fetchImpl(new Request(u, i)) } : {}),
    }),
  );
  return client;
}

describe('app HTTP wiring', () => {
  it('issues audience-bound tokens per principal and refuses requests without one', async () => {
    const a = await app();
    expect(appAudience(a.spec)).toBe('bridge:stock-desk');
    const http = createAppHttp({ app: a, principals: [{ id: 'alice', groups: ['clerks'] }] });
    try {
      const anonymous = await http.fetch(new Request('http://localhost/mcp', { method: 'POST', body: '{}' }));
      expect(anonymous.status).toBe(401);
      const client = await mcpClient('http://localhost/mcp', http.tokens.alice!, http.fetch);
      const r = await client.callTool({ name: 'bridge_whoami', arguments: {} });
      expect(text(r)).toContain('"principal": "alice"');
      await client.close();
    } finally {
      await http.fetch.close();
    }
  });

  it('startAppHttp serves the app on a loopback port', async () => {
    const a = await app();
    const http = await startAppHttp({ app: a, principals: [{ id: 'alice', groups: ['clerks'] }], port: 0 });
    try {
      expect(http.url).toMatch(/^http:\/\/localhost:\d+\/mcp$/);
      const client = await mcpClient(http.url, http.tokens.alice!);
      const r = await client.callTool({ name: 'stock_desk_find_item', arguments: { query: 'red' } });
      expect(text(r)).toContain('1 item(s) found.');
      await client.close();
    } finally {
      await http.close();
    }
  });

  it('mergeAdapterConfig merges nested plain objects and replaces everything else', () => {
    const fetchA = (() => undefined) as unknown as typeof fetch;
    const base = { file: 'a.dat', nested: { copybook: 'x.cpy', file: 'b.dat', stamp: { id: 'ID' } }, list: [1, 2] };
    expect(mergeAdapterConfig(base, { nested: { file: '/abs/b.dat' } }, { list: [3], fetch: fetchA })).toEqual({
      file: 'a.dat',
      nested: { copybook: 'x.cpy', file: '/abs/b.dat', stamp: { id: 'ID' } },
      list: [3],
      fetch: fetchA,
    });
    // undefined layers and undefined values change nothing; the inputs are not modified
    expect(mergeAdapterConfig(base, undefined, { file: undefined })).toEqual(base);
    expect(base.nested.file).toBe('b.dat');
    // own keys only: a JSON "__proto__" key cannot reach the prototype
    const evil = JSON.parse('{"__proto__": {"polluted": true}}') as Record<string, unknown>;
    expect((mergeAdapterConfig({}, evil) as { polluted?: unknown }).polluted).toBeUndefined();
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
  });

  it('createAppFromSpec hands the adapter the generated config with spec and override settings merged deeply', async () => {
    let seen: Record<string, unknown> | undefined;
    registerAdapter('echo', (ir, config) => {
      seen = config;
      return new EchoAdapter(ir);
    });
    try {
      await createAppFromSpec({
        specFile: join(FIXTURES, 'stock-desk', 'app.json'),
        rules,
        home: tmpHome(),
        adapters: { stock: { batch: { file: '/tmp/override.dat' } } },
      });
      expect(seen).toMatchObject({ batch: { copybook: 'batch.cpy', file: '/tmp/override.dat' } });
    } finally {
      registerAdapter('echo', (ir) => new EchoAdapter(ir));
    }
  });

  it('listen serves any fetch handler and closes', async () => {
    const l = await listen(() => new Response('hello'), 0);
    try {
      expect(await (await fetch(`http://127.0.0.1:${l.port}/`)).text()).toBe('hello');
    } finally {
      await l.close();
    }
  });
});
