/**
 * HostRegistry: hosted MCP endpoints at /mcp/<project> on one listener, each with its own audience, token registry
 * and state directory. Uses the echo IR, so no legacy backend is needed.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { BookOfTheDeadError } from '@necro/book-of-the-dead';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HostRegistry,
  TokenRegistry,
  issueProjectToken,
  prepareTarget,
  projectAudience,
  statePaths,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ECHO_IR = readFileSync(join(here, '../../ir/examples/echo.ir.json'), 'utf8');
const POLICIES = `
@id("echo-readers-read") permit (principal in Group::"echo-readers", action == Action::"read", resource in System::"echo");
@id("echo-writers-write") permit (principal in Group::"echo-writers", action == Action::"write", resource in System::"echo");
`;
const BASE = 'http://localhost:4747';
const PLACEHOLDER = /\[\[[A-Z]+_[0-9a-f]{4,8}\]\]/;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

/** A project folder like the console writes it: generated target plus its own NECRO_HOME. */
function project(id = 'echo') {
  const root = mkdtempSync(join(tmpdir(), 'host-'));
  const dir = join(root, 'generated', id);
  mkdirSync(join(dir, 'policies'), { recursive: true });
  writeFileSync(join(dir, 'ir.json'), ECHO_IR);
  writeFileSync(join(dir, 'policies', `${id}.cedar`), POLICIES);
  return { dir, home: join(root, 'home') };
}

async function hosted(id = 'echo') {
  const p = project(id);
  const prepared = await prepareTarget(p.dir, { home: p.home, approvalBaseUrl: `${BASE}/projects/${id}` });
  const hosts = new HostRegistry();
  closers.push(() => hosts.closeAll());
  hosts.start(id, prepared, { by: 'bob' });
  return { ...p, prepared, hosts, env: prepared.env };
}

async function connect(hosts: HostRegistry, path: string, token: string) {
  const client = new Client({ name: 'host-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}${path}`), {
      fetch: (u, i) => hosts.fetch(new Request(u, i)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  closers.push(() => client.close());
  return client;
}

const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

const post = (hosts: HostRegistry, path: string, headers: Record<string, string> = {}) =>
  hosts.fetch(
    new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
  );

describe('HostRegistry (hosted MCP endpoints)', () => {
  it('serves a project at /mcp/<id> with a token for its own audience, pseudonymised and on the record', async () => {
    const { hosts, env } = await hosted();
    expect(hosts.get('echo')?.audience).toBe(projectAudience('echo'));
    expect(hosts.get('echo')?.path).toBe('/mcp/echo');
    const token = issueProjectToken(env, 'echo', {
      principal: 'alice',
      groups: ['echo-readers'],
      label: 'test agent',
      by: 'bob',
    });
    // Only the hash is stored.
    expect(readFileSync(statePaths(env.paths.home).tokens, 'utf8')).not.toContain(token);
    const client = await connect(hosts, '/mcp/echo', token);
    const r = await client.callTool({
      name: 'echo_read_message',
      arguments: { message: 'Write to ada.lovelace@example.com please', necro_intent: 'Echo test.' },
    });
    expect(r.isError ?? false, text(r)).toBe(false);
    expect(text(r)).toMatch(PLACEHOLDER);
    expect(text(r)).not.toContain('ada.lovelace@example.com');

    const calls = env.book.entries().filter((e) => e.tool === 'echo_read_message');
    expect(calls.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(calls[0]!.correlationId).toBe(calls[1]!.correlationId);
    expect(calls[0]!.principal).toBe('alice');
    const events = env.book
      .entries()
      .filter((e) => e.kind === 'event')
      .map((e) => e.data?.type);
    expect(events).toEqual(expect.arrayContaining(['endpoint-started', 'token-issued']));
    const issued = env.book.entries().find((e) => e.data?.type === 'token-issued')!;
    expect(issued.principal).toBe('bob');
    expect(JSON.stringify(issued)).not.toContain(token);
    expect(readFileSync(env.book.file, 'utf8')).not.toContain('ada.lovelace@example.com');
    expect(env.book.verify().ok).toBe(true);
  });

  it('the issuer of a token travels with every call: a write made with it cannot be approved by the issuer', async () => {
    const { hosts, env } = await hosted();
    const token = issueProjectToken(env, 'echo', { principal: 'alice', groups: ['echo-writers'], by: 'bob' });
    const rec = JSON.parse(readFileSync(statePaths(env.paths.home).tokens, 'utf8')) as Array<{ issuedBy?: string }>;
    expect(rec[0]!.issuedBy).toBe('bob');
    const client = await connect(hosts, '/mcp/echo', token);
    const pending = text(await client.callTool({ name: 'echo_store_message', arguments: { message: 'hello' } }));
    const id = /approve\/([0-9a-f-]{36})/.exec(pending)?.[1];
    expect(id, pending).toBeDefined();
    const a = env.approvals.get(id!)!;
    expect(a).toMatchObject({ principal: 'alice', tokenIssuedBy: 'bob' });
    expect(() => env.approvals.decide(id!, { approver: 'bob', verdict: 'approve' })).toThrow(/issued the token/);
    env.approvals.decide(id!, { approver: 'carol', verdict: 'approve' });
    const done = await client.callTool({
      name: 'echo_store_message',
      arguments: { message: 'hello', necro_approval_id: id! },
    });
    expect(done.isError ?? false, text(done)).toBe(false);
    expect(env.book.verify().ok).toBe(true);
  });

  it('refuses missing tokens, tokens of another audience and tokens of another project', async () => {
    const a = await hosted('echo');
    const other = await hosted('echo');
    // A token of the same system but another project home is not in this project's registry.
    const foreign = issueProjectToken(other.env, 'echo', { principal: 'alice', groups: ['echo-readers'], by: 'bob' });
    // A token in this registry but for the `necro haunt --http` audience.
    const haunt = new TokenRegistry(statePaths(a.env.paths.home).tokens).issue({
      audience: 'necro:echo',
      principal: 'alice',
      groups: ['echo-readers'],
      label: 'haunt',
    });
    const attempts: Array<Record<string, string>> = [
      {},
      { authorization: `Bearer ${foreign}` },
      { authorization: `Bearer ${haunt}` },
    ];
    for (const headers of attempts) {
      const res = await post(a.hosts, '/mcp/echo', headers);
      expect(res.status).toBe(401);
      expect(await res.text()).toContain(`A bearer token for audience ${projectAudience('echo')} is required.`);
    }
  });

  it('validates Host and Origin before anything else', async () => {
    const { hosts, env } = await hosted();
    const token = issueProjectToken(env, 'echo', { principal: 'alice', groups: ['echo-readers'], by: 'bob' });
    const evilHost = await hosts.fetch(
      new Request('http://evil.example/mcp/echo', { method: 'POST', headers: { authorization: `Bearer ${token}` } }),
    );
    expect(evilHost.status).toBe(403);
    const evilOrigin = await post(hosts, '/mcp/echo', {
      authorization: `Bearer ${token}`,
      origin: 'http://evil.example',
    });
    expect(evilOrigin.status).toBe(403);
    const unknownEvil = await hosts.fetch(new Request('http://evil.example/mcp/nothing'));
    expect(unknownEvil.status).toBe(403);
  });

  it('a stopped endpoint refuses calls with the same answer as an unknown project, and stop is recorded', async () => {
    const { hosts, env } = await hosted();
    const token = issueProjectToken(env, 'echo', { principal: 'alice', groups: ['echo-readers'], by: 'bob' });
    expect((await post(hosts, '/mcp/echo', { authorization: `Bearer ${token}` })).status).toBe(200);
    expect(await hosts.stop('echo', { by: 'carol' })).toBe(true);
    expect(hosts.isRunning('echo')).toBe(false);
    const stopped = await post(hosts, '/mcp/echo', { authorization: `Bearer ${token}` });
    const unknown = await post(hosts, '/mcp/ghost', { authorization: `Bearer ${token}` });
    expect(stopped.status).toBe(404);
    expect(unknown.status).toBe(404);
    const [a, b] = [await stopped.json(), await unknown.json()];
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).toMatch(/not running/);
    expect((await hosts.fetch(new Request(`${BASE}/mcp/echo/../../etc`))).status).toBe(404);
    const stopEvent = env.book.entries().find((e) => e.data?.type === 'endpoint-stopped')!;
    expect(stopEvent.principal).toBe('carol');
    expect(await hosts.stop('echo', { by: 'carol' })).toBe(false);
  });

  it('does not start when the start event cannot be written, and refuses a second start', async () => {
    const p = project();
    const prepared = await prepareTarget(p.dir, { home: p.home, approvalBaseUrl: BASE });
    const hosts = new HostRegistry();
    closers.push(() => hosts.closeAll());
    const spy = vi.spyOn(prepared.env.book, 'append').mockImplementationOnce(() => {
      throw new BookOfTheDeadError('disk full');
    });
    expect(() => hosts.start('echo', prepared, { by: 'bob' })).toThrow(/disk full/);
    expect(hosts.isRunning('echo')).toBe(false);
    spy.mockRestore();
    hosts.start('echo', prepared, { by: 'bob' });
    expect(() => hosts.start('echo', prepared, { by: 'bob' })).toThrow(/already running/);
    expect(() => hosts.start('../evil', prepared, { by: 'bob' })).toThrow(/project id/);
  });

  it('does not issue a token when the token event cannot be written', async () => {
    const { env } = await hosted();
    vi.spyOn(env.book, 'append').mockImplementationOnce(() => {
      throw new BookOfTheDeadError('disk full');
    });
    expect(() => issueProjectToken(env, 'echo', { principal: 'alice', groups: ['echo-readers'], by: 'bob' })).toThrow(
      /disk full/,
    );
    let stored = '[]';
    try {
      stored = readFileSync(statePaths(env.paths.home).tokens, 'utf8');
    } catch {
      /* no token file at all */
    }
    expect(JSON.parse(stored)).toEqual([]);
  });
});
