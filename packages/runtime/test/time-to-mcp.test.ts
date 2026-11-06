import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { NecroIRSchema } from '@necro/ir';
import { describe, expect, it } from 'vitest';
import { EchoAdapter, NecroEnvironment, createNecroServerFactory, timeToMcp } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = NecroIRSchema.parse(JSON.parse(readFileSync(join(here, '../examples/echo/ir.json'), 'utf8')));
const policies = [readFileSync(join(here, '../examples/echo/policies/echo.cedar'), 'utf8')];

describe('time-to-MCP (generator Req 3.2)', () => {
  it('records seconds from drop to the first successful call exactly once', async () => {
    const env = NecroEnvironment.open({
      home: mkdtempSync(join(tmpdir(), 'ttm-')),
      policies,
      approvalBaseUrl: 'http://x',
    });
    const dropped = new Date(Date.now() - 42_000).toISOString();
    env.book.append({
      kind: 'event',
      correlationId: 's1',
      system: 'echo',
      descriptionHash: ir.system.sourceHash,
      data: { type: 'summon', droppedAt: dropped, summonedAt: dropped },
    });
    const factory = createNecroServerFactory({ ir, adapter: new EchoAdapter(ir), env });
    const handler = createMcpHandler(() => factory({ principal: { id: 'alice', groups: ['clerks'] } }));
    const client = new Client({ name: 't', version: '1' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (u, i) => handler.fetch(new Request(u, i)),
      }),
    );
    await client.callTool({ name: 'echo_read_message', arguments: { message: 'a' } });
    await client.callTool({ name: 'echo_read_message', arguments: { message: 'b' } });
    const ttm = env.book.find((e) => e.data?.type === 'time-to-mcp');
    expect(ttm).toHaveLength(1);
    expect(Number(ttm[0]!.data!.seconds)).toBeGreaterThanOrEqual(42);
    expect(Number(ttm[0]!.data!.seconds)).toBeLessThan(60);
    expect(timeToMcp(env.book)).toEqual([expect.objectContaining({ system: 'echo', seconds: expect.any(Number) })]);
    await client.close();
    await handler.close();
  });
});
