import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { SERVICE_PATH } from '@necro/ghost-sap';
import { afterEach, describe, expect, it } from 'vitest';
import { startDemo, type Demo } from '../src/index.ts';
import { LEGIT_PROPOSAL, TODAY, sample, structured, text } from './helpers.ts';

let demo: Demo | undefined;
let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  await demo?.close();
  client = undefined;
  demo = undefined;
});

describe('Price Ghost demo (real HTTP on free ports)', () => {
  it('starts Ghost SAP, the approval screen and the MCP server; the flow works over the wire', async () => {
    demo = await startDemo({
      home: mkdtempSync(join(tmpdir(), 'price-ghost-demo-')),
      ports: { sap: 0, web: 0, mcp: 0 },
      today: TODAY,
    });
    expect((await fetch(`${demo.sapUrl}${SERVICE_PATH}/$metadata`)).status).toBe(200);
    expect((await fetch(`${demo.webUrl}/login`)).status).toBe(200);
    expect((await fetch(demo.mcpUrl, { method: 'POST', body: '{}' })).status).toBe(401);

    client = new Client({ name: 'demo-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(demo.mcpUrl), {
        requestInit: { headers: { authorization: `Bearer ${demo.token}` } },
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(['ingest_price_mail', 'read_price_mail', 'propose_price_change', 'apply_price_change']),
    );
    const ing = await client.callTool({
      name: 'ingest_price_mail',
      arguments: { eml: sample('legit-price-increase.eml') },
    });
    const { mailId } = structured<{ mailId: string }>(ing);
    const p = await client.callTool({ name: 'propose_price_change', arguments: { mailId, ...LEGIT_PROPOSAL } });
    expect(p.isError, text(p)).toBeFalsy();
    const { approvalUrl } = structured<{ approvalUrl: string }>(p);
    expect(approvalUrl.startsWith(`${demo.webUrl}/approve/`)).toBe(true);
    // the approval link points at the running approval screen
    const page = await fetch(approvalUrl, { redirect: 'manual' });
    expect([200, 302, 303]).toContain(page.status);
  });
});
