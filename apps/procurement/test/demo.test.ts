import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { SERVICE_PATH } from '@legacy-bridge/sap-mock';
import { afterEach, describe, expect, it } from 'vitest';
import { startDemo, type Demo } from '../src/index.ts';
import { ORDER, TODAY, structured, text } from './helpers.ts';

let demo: Demo | undefined;
let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  await demo?.close();
  client = undefined;
  demo = undefined;
});

describe('Procurement app demo (real HTTP on free ports)', () => {
  it('starts the SAP mock, the approval screen and the MCP server; compare and PO proposal work over the wire', async () => {
    demo = await startDemo({
      home: mkdtempSync(join(tmpdir(), 'procurement-demo-')),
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
      expect.arrayContaining(['procurement_compare_prices', 'procurement_propose_purchase_order']),
    );
    const cmp = await client.callTool({ name: 'procurement_compare_prices', arguments: { material: 'RM-1000' } });
    expect(cmp.isError, text(cmp)).toBeFalsy();

    const p = await client.callTool({ name: 'procurement_propose_purchase_order', arguments: ORDER });
    expect(p.isError, text(p)).toBeFalsy();
    const { approvalUrl, testRun } = structured<{ approvalUrl: string; testRun: string }>(p);
    expect(testRun).toBe('ok');
    expect(approvalUrl.startsWith(`${demo.webUrl}/approve/`)).toBe(true);
    // the approval link points at the running approval screen
    const page = await fetch(approvalUrl, { redirect: 'manual' });
    expect([200, 302, 303]).toContain(page.status);
  });
});
