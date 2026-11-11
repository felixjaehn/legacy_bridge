/**
 * MCP conformance suite (MCP-04, TEST-06). Runs the same protocol checks against every kind of server the template
 * produces: a generated target server (generated/inforecord against the SAP mock) and both example apps
 * (apps/procurement, apps/payroll) built from their app.json. The documented protocol version and the list of
 * checks are in docs/mcp-conformance.md. Run alone with `pnpm test:conformance`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Client,
  InMemoryTransport,
  LATEST_PROTOCOL_VERSION,
  StreamableHTTPClientTransport,
  SUPPORTED_PROTOCOL_VERSIONS,
  type Tool,
} from '@modelcontextprotocol/client';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import '@legacy-bridge/adapters';
import { buildPayrollMaster, EMPLOYEES } from '@legacy-bridge/cobol-batch';
import { createPayeeCheck } from '@legacy-bridge/payee-check';
import { createApp as createPayrollApp } from '@legacy-bridge/payroll';
import { createApp as createProcurementApp } from '@legacy-bridge/procurement';
import { createSapMock, createSapMockRfc } from '@legacy-bridge/sap-mock';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BridgeEnvironment,
  TokenRegistry,
  createAdapter,
  createAppHttp,
  createBridgeServerFactory,
  createHttpFetch,
  loadTarget,
  type Identity,
} from '../src/index.ts';

/** The protocol revision the template documents and serves (docs/mcp-conformance.md). */
const DOCUMENTED_VERSION = '2026-07-28';
/** The 2025-era revision a client without version negotiation gets (fallback for older clients). */
const LEGACY_VERSION = '2025-11-25';
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;
const TODAY = '2026-11-06';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `conformance-${p}-`));
const closers: Array<() => Promise<void>> = [];
afterAll(async () => {
  while (closers.length) await closers.pop()!();
});

interface Subject {
  name: string;
  identity: Identity;
  factory: (identity: Identity) => McpServer;
  /** Tools the subject must declare (on top of the conformance checks for every declared tool). */
  expectTools: string[];
  /** The authenticated HTTP endpoint (host/origin checks, bearer token for the subject's own audience). */
  http: { fetch: (r: Request) => Promise<Response>; token: string; foreignToken: string };
}

const foreignToken = (file: string) =>
  new TokenRegistry(file).issue({ audience: 'bridge:another-server', principal: 'mallory', groups: [], label: 'x' });

async function generatedTarget(): Promise<Subject> {
  const target = loadTarget(join(root, 'generated/inforecord'));
  const sap = createSapMock({ dbFile: ':memory:', today: TODAY });
  const adapter = await createAdapter({
    ...target,
    config: {
      ...target.config,
      adapter: {
        ...target.config.adapter,
        fetch: ((u: RequestInfo | URL, i?: RequestInit) => sap.app.fetch(new Request(u, i))) as typeof fetch,
      },
    },
  });
  const home = tmp('inforecord');
  const env = BridgeEnvironment.open({ home, policies: target.policies, approvalBaseUrl: 'http://localhost:4747' });
  const factory = createBridgeServerFactory({ ir: target.ir, adapter, env });
  const identity: Identity = { principal: { id: 'alice', groups: ['inforecord-readers'] } };
  const tokens = new TokenRegistry(env.paths.tokens);
  const audience = 'bridge:inforecord';
  const token = tokens.issue({ audience, principal: 'alice', groups: ['inforecord-readers'], label: 'conformance' });
  const fetch = createHttpFetch({ factory, tokens, audience });
  closers.push(() => fetch.close());
  return {
    name: 'generated target generated/inforecord',
    identity,
    factory,
    expectTools: ['inforecord_list_purchasing_info_record', 'bridge_whoami', 'bridge_approval_status'],
    http: { fetch, token, foreignToken: foreignToken(env.paths.tokens) },
  };
}

function appHttp(app: Parameters<typeof createAppHttp>[0]['app'], identity: Identity) {
  const http = createAppHttp({ app, principals: [{ id: identity.principal.id, groups: identity.principal.groups }] });
  closers.push(() => http.fetch.close());
  return {
    fetch: http.fetch,
    token: http.tokens[identity.principal.id]!,
    foreignToken: foreignToken(app.env.paths.tokens),
  };
}

async function procurementApp(): Promise<Subject> {
  const sap = createSapMock({ dbFile: ':memory:', today: TODAY });
  const rfc = createSapMockRfc({ db: sap.db, today: () => TODAY.replace(/-/g, '') });
  const app = await createProcurementApp({
    home: tmp('procurement'),
    approvalBaseUrl: 'http://localhost:4747',
    adapters: {
      inforecord: {
        fetch: ((u: RequestInfo | URL, i?: RequestInit) => sap.app.fetch(new Request(u, i))) as typeof fetch,
      },
      purchasing: { transport: rfc.transport },
    },
    today: () => TODAY,
  });
  const identity: Identity = { principal: { id: 'alice', groups: ['procurement-buyers'] } };
  return {
    name: 'example app procurement',
    identity,
    factory: app.factory,
    expectTools: [
      'procurement_compare_prices',
      'procurement_propose_purchase_order',
      'procurement_commit_purchase_order',
    ],
    http: appHttp(app, identity),
  };
}

async function payrollApp(): Promise<Subject> {
  const home = tmp('payroll');
  const master = join(home, 'PAYMAST.DAT');
  writeFileSync(master, buildPayrollMaster('ascii', EMPLOYEES));
  const payee = createPayeeCheck();
  const app = await createPayrollApp({
    home,
    approvalBaseUrl: 'http://localhost:4748',
    adapters: {
      payroll: { dataFile: master, batchInput: { file: join(home, 'PAYCHG.DAT') } },
      'payee-check': {
        baseUrl: 'http://payee-check.test',
        fetch: ((u: RequestInfo | URL, i?: RequestInit) => payee.app.fetch(new Request(u, i))) as typeof fetch,
      },
    },
    today: () => TODAY,
  });
  const identity: Identity = { principal: { id: 'alice', groups: ['payroll-clerks'] } };
  return {
    name: 'example app payroll',
    identity,
    factory: app.factory,
    expectTools: ['payroll_find_employee', 'payroll_propose_bank_change', 'payroll_apply_change'],
    http: appHttp(app, identity),
  };
}

type Mode = 'legacy' | 'auto' | { pin: string };

function client(mode: Mode): Client {
  return new Client(
    { name: 'conformance-client', version: '1.0.0' },
    mode === 'legacy' ? {} : { versionNegotiation: { mode } },
  );
}

/** Streamable HTTP against the bare MCP handler (in-process fetch, no network). */
async function overHttp(s: Subject, mode: Mode): Promise<Client> {
  const handler = createMcpHandler(() => s.factory(s.identity));
  closers.push(() => handler.close());
  const c = client(mode);
  await c.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => c.close());
  return c;
}

/** The stdio-equivalent path: the same McpServer that `serveStdio` gets, over an in-memory message pipe. */
async function overMemory(s: Subject): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = s.factory(s.identity);
  await server.connect(serverSide);
  const c = client('legacy');
  await c.connect(clientSide);
  closers.push(async () => {
    await c.close();
    await server.close();
  });
  return c;
}

const rawPost = (fetchImpl: (r: Request) => Promise<Response>, body: unknown, headers: Record<string, string> = {}) =>
  fetchImpl(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify(body),
    }),
  );

/** The JSON-RPC message of a JSON or single-event SSE response. */
async function rpcMessage(res: Response): Promise<{ result?: Record<string, unknown>; error?: { code: number } }> {
  const text = await res.text();
  const data = text.startsWith('{') ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? '{}');
  return JSON.parse(data) as { result?: Record<string, unknown>; error?: { code: number } };
}

/** tools/list with cursor handling: follows nextCursor until the last page. */
async function allTools(c: Client): Promise<Tool[]> {
  const tools: Tool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const r = await c.listTools(cursor ? { cursor } : {});
    tools.push(...r.tools);
    if (!r.nextCursor) return tools;
    cursor = r.nextCursor;
  }
  throw new Error('tools/list did not end after 50 pages');
}

function toolProblems(tools: Tool[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const t of tools) {
    if (!TOOL_NAME.test(t.name)) problems.push(`${t.name}: name does not match ${TOOL_NAME}`);
    if (seen.has(t.name)) problems.push(`${t.name}: declared twice`);
    seen.add(t.name);
    if (!t.description?.trim()) problems.push(`${t.name}: no description`);
    const schema = t.inputSchema as { type?: unknown; properties?: unknown; required?: unknown };
    if (schema.type !== 'object') problems.push(`${t.name}: inputSchema.type is not "object"`);
    const props = schema.properties ?? {};
    if (typeof props !== 'object' || Array.isArray(props)) problems.push(`${t.name}: inputSchema.properties invalid`);
    for (const r of (schema.required as string[] | undefined) ?? [])
      if (!(r in (props as object))) problems.push(`${t.name}: required "${r}" is not a property`);
    if (t.outputSchema && (t.outputSchema as { type?: unknown }).type !== 'object')
      problems.push(`${t.name}: outputSchema.type is not "object"`);
    const a = t.annotations;
    if (!a) problems.push(`${t.name}: no annotations`);
    else {
      if (typeof a.readOnlyHint !== 'boolean') problems.push(`${t.name}: annotations.readOnlyHint missing`);
      if (!a.readOnlyHint && typeof a.destructiveHint !== 'boolean')
        problems.push(`${t.name}: annotations.destructiveHint missing on a non-read-only tool`);
    }
  }
  return problems;
}

/** A tools/call that must fail cleanly: a JSON-RPC error with a code, or a result with isError. */
async function failsCleanly(c: Client, name: string, args: Record<string, unknown>): Promise<string> {
  try {
    const r = await c.callTool({ name, arguments: args });
    expect(r.isError, JSON.stringify(r)).toBe(true);
    expect(Array.isArray(r.content)).toBe(true);
    return 'isError';
  } catch (e) {
    expect(typeof (e as { code?: unknown }).code, String(e)).toBe('number');
    return 'protocol error';
  }
}

/** A tool with a string property, called with a number there (invalid arguments). */
function invalidCall(tools: Tool[]): { name: string; args: Record<string, unknown> } {
  for (const t of tools) {
    const props = ((t.inputSchema as { properties?: Record<string, { type?: unknown }> }).properties ?? {}) as Record<
      string,
      { type?: unknown }
    >;
    const key = Object.keys(props).find((k) => props[k]!.type === 'string' && !k.startsWith('bridge_'));
    if (key) return { name: t.name, args: { [key]: 12345 } };
  }
  throw new Error('no tool with a string parameter');
}

const SUBJECTS: Array<[string, () => Promise<Subject>]> = [
  ['generated target', generatedTarget],
  ['procurement app', procurementApp],
  ['payroll app', payrollApp],
];

describe('MCP SDK version facts the suite relies on', () => {
  it('the installed SDK knows the documented and the fallback revision', () => {
    expect(LATEST_PROTOCOL_VERSION).toBe(LEGACY_VERSION);
    expect(SUPPORTED_PROTOCOL_VERSIONS).toContain(LEGACY_VERSION);
  });
});

describe('conformance checker', () => {
  it('reports bad tool declarations', () => {
    const bad = [
      { name: 'has space', description: 'x', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
      { name: 'dup', description: '', inputSchema: { type: 'object', required: ['a'] } },
      { name: 'dup', description: 'x', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
    ] as unknown as Tool[];
    expect(toolProblems(bad)).toEqual([
      `has space: name does not match ${TOOL_NAME}`,
      'dup: no description',
      'dup: required "a" is not a property',
      'dup: no annotations',
      'dup: declared twice',
      'dup: annotations.destructiveHint missing on a non-read-only tool',
    ]);
  });
});

describe.each(SUBJECTS)('MCP conformance: %s', (_label, make) => {
  let s: Subject;
  const subject = async () => (s ??= await make());

  it(`negotiates ${DOCUMENTED_VERSION} with a negotiating client (server/discover)`, async () => {
    const c = await overHttp(await subject(), 'auto');
    expect(c.getProtocolEra()).toBe('modern');
    expect(c.getNegotiatedProtocolVersion()).toBe(DOCUMENTED_VERSION);
    const pinned = await overHttp(await subject(), { pin: DOCUMENTED_VERSION });
    expect(pinned.getNegotiatedProtocolVersion()).toBe(DOCUMENTED_VERSION);
  });

  it(`falls back to ${LEGACY_VERSION} for a client without negotiation (initialize)`, async () => {
    const c = await overHttp(await subject(), 'legacy');
    expect(c.getProtocolEra()).toBe('legacy');
    expect(c.getNegotiatedProtocolVersion()).toBe(LEGACY_VERSION);
  });

  it('answers an unsupported initialize version with a version it supports, and refuses unknown versions', async () => {
    const x = await subject();
    const handler = createMcpHandler(() => x.factory(x.identity));
    closers.push(() => handler.close());
    const init = await rpcMessage(
      await rawPost((r) => handler.fetch(r), {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'raw', version: '1' } },
      }),
    );
    expect(SUPPORTED_PROTOCOL_VERSIONS).toContain(init.result?.protocolVersion);
    const bad = await rawPost(
      (r) => handler.fetch(r),
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { 'mcp-protocol-version': '1999-01-01' },
    );
    expect(bad.status).toBe(400);
    await expect(overHttp(x, { pin: '2099-01-01' })).rejects.toThrow(/Unsupported protocol version/);
  });

  it('reports server info and the tools capability', async () => {
    for (const c of [await overHttp(await subject(), 'auto'), await overHttp(await subject(), 'legacy')]) {
      const info = c.getServerVersion();
      expect(info?.name).toMatch(/\S/);
      expect(info?.version).toMatch(/\S/);
      expect(c.getServerCapabilities()?.tools).toBeDefined();
    }
  });

  it('lists every tool with a conforming name, JSON-Schema object input and annotations', async () => {
    const x = await subject();
    for (const c of [await overHttp(x, 'auto'), await overHttp(x, 'legacy'), await overMemory(x)]) {
      const tools = await allTools(c);
      expect(toolProblems(tools)).toEqual([]);
      expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(x.expectTools));
    }
  });

  it('serves the same tool list on every transport and era', async () => {
    const x = await subject();
    const names = async (c: Client) => (await allTools(c)).map((t) => t.name).sort();
    const modern = await names(await overHttp(x, 'auto'));
    expect(await names(await overHttp(x, 'legacy'))).toEqual(modern);
    expect(await names(await overMemory(x))).toEqual(modern);
  });

  it('handles tools/call: a valid call, an unknown tool and invalid arguments, without breaking the session', async () => {
    const x = await subject();
    for (const c of [await overHttp(x, 'auto'), await overHttp(x, 'legacy'), await overMemory(x)]) {
      const ok = await c.callTool({ name: 'bridge_whoami', arguments: {} });
      expect(ok.isError).toBeFalsy();
      expect((ok.content as Array<{ type: string }>)[0]?.type).toBe('text');
      expect(await failsCleanly(c, 'no_such_tool', {})).toBeTruthy();
      const bad = invalidCall(await allTools(c));
      expect(await failsCleanly(c, bad.name, bad.args)).toBeTruthy();
      expect((await c.callTool({ name: 'bridge_whoami', arguments: {} })).isError).toBeFalsy();
    }
  });

  it('answers ping on the 2025 revision (the 2026-07-28 revision has no ping)', async () => {
    const x = await subject();
    expect(await (await overHttp(x, 'legacy')).ping()).toEqual({});
    expect(await (await overMemory(x)).ping()).toEqual({});
  });

  it('tolerates an unknown pagination cursor (the SDK serves tools/list as one page)', async () => {
    const c = await overHttp(await subject(), 'legacy');
    const first = await c.listTools();
    expect(first.nextCursor).toBeUndefined();
    try {
      const r = await c.listTools({ cursor: 'not-a-cursor' });
      expect(Array.isArray(r.tools)).toBe(true);
    } catch (e) {
      expect((e as { code?: number }).code).toBe(-32602);
    }
  });

  it('HTTP: refuses a foreign Host or Origin and a missing or foreign-audience token', async () => {
    const { http } = await subject();
    const init = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: { name: 'raw', version: '1' } },
    };
    const send = (url: string, headers: Record<string, string>) =>
      http.fetch(
        new Request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
          body: JSON.stringify(init),
        }),
      );
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
    expect((await send('http://evil.example/mcp', bearer(http.token))).status).toBe(403);
    expect((await send('http://localhost/mcp', { ...bearer(http.token), origin: 'http://evil.example' })).status).toBe(
      403,
    );
    const missing = await send('http://localhost/mcp', {});
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toMatch(/^Bearer /);
    expect((await send('http://localhost/mcp', bearer(http.foreignToken))).status).toBe(401);
    expect((await send('http://localhost/mcp', bearer('bridge_forged'))).status).toBe(401);
    expect((await send('http://localhost/mcp', bearer(http.token))).status).toBe(200);
  });

  it('HTTP: an authenticated client negotiates the documented version and lists the same tools', async () => {
    const x = await subject();
    const c = client('auto');
    await c.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (u, i) => {
          const req = new Request(u, i);
          req.headers.set('authorization', `Bearer ${x.http.token}`);
          return x.http.fetch(req);
        },
      }),
    );
    closers.push(() => c.close());
    expect(c.getNegotiatedProtocolVersion()).toBe(DOCUMENTED_VERSION);
    const viaAuth = (await allTools(c)).map((t) => t.name).sort();
    const direct = (await allTools(await overHttp(x, 'auto'))).map((t) => t.name).sort();
    expect(viaAuth).toEqual(direct);
  });
});
