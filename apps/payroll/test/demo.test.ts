import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { PAYROLL_MASTER_FILE } from '@legacy-bridge/cobol-batch';
import { DEMO_IBANS, SERVICE_PATH } from '@legacy-bridge/payee-check';
import { afterEach, describe, expect, it } from 'vitest';
import { startDemo, type Demo } from '../src/index.ts';
import { TODAY, structured, text } from './helpers.ts';

let demo: Demo | undefined;
let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  await demo?.close();
  client = undefined;
  demo = undefined;
});

describe('Payroll app demo (real HTTP on free ports)', () => {
  it('starts the Payee Check mock, the approval screen and the MCP server; a bank change proposal works over the wire', async () => {
    const committed = readFileSync(PAYROLL_MASTER_FILE);
    demo = await startDemo({
      home: mkdtempSync(join(tmpdir(), 'payroll-demo-')),
      ports: { payeeCheck: 0, web: 0, mcp: 0 },
      today: TODAY,
    });
    // the demo works on its own copy of the master; the batch-input file lives in the demo home
    expect(demo.files.master.startsWith(demo.home)).toBe(true);
    expect(demo.files.batch.startsWith(demo.home)).toBe(true);
    expect((await fetch(`${demo.payeeCheckUrl}${SERVICE_PATH}?wsdl`)).status).toBe(200);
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
      expect.arrayContaining(['payroll_find_employee', 'payroll_propose_bank_change', 'payroll_apply_change']),
    );
    const found = await client.callTool({ name: 'payroll_find_employee', arguments: { query: 'Jane' } });
    expect(found.isError, text(found)).toBeFalsy();
    const [jane] = structured<{ employees: Array<{ employee: string }> }>(found).employees;

    const p = await client.callTool({
      name: 'payroll_propose_bank_change',
      arguments: {
        employee: jane!.employee,
        newIban: DEMO_IBANS.match,
        newBic: 'TBNKXXP1XXX',
        effectiveDate: '2026-12-01',
      },
    });
    expect(p.isError, text(p)).toBeFalsy();
    const { approvalUrl, dryRun } = structured<{ approvalUrl: string; dryRun: string }>(p);
    expect(dryRun).toBe('ok');
    expect(approvalUrl.startsWith(`${demo.webUrl}/approve/`)).toBe(true);
    const page = await fetch(approvalUrl, { redirect: 'manual' });
    expect([200, 302, 303]).toContain(page.status);
    expect(existsSync(demo.files.batch)).toBe(false);
    expect(readFileSync(PAYROLL_MASTER_FILE).equals(committed)).toBe(true);
  });
});
