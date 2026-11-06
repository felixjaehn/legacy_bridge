/**
 * The skeleton's core path end to end: `necro summon legacy/inforecord.edmx` writes a generated server, the same
 * wiring as `necro haunt` serves it against the in-process Ghost SAP mock, and an MCP client (SDK v2) calls it.
 * Asserts the PII guard (no clear personal value reaches the client), default deny, the write gate and the Book of
 * the Dead (intent + outcome per call with one correlationId, chain verifies, no clear personal value in it).
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createGhostSap } from '@necro/ghost-sap';
import type { Identity } from '@necro/runtime';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareHaunt } from '../src/haunt.ts';
import { main, type Io } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const legacy = join(here, '../../../legacy/inforecord.edmx');
const PLACEHOLDER = /\[\[[A-Z]+_[0-9a-f]{4,8}\]\]/;
/** Ghost SAP seeds every price condition with this creator (a user id, i.e. personal data). */
const SEED_USER = 'SEED';

const closers: Array<() => Promise<void>> = [];
let prevHome: string | undefined;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'necro-e2e-'));
  prevHome = process.env.NECRO_HOME;
  process.env.NECRO_HOME = join(root, '.necro');
});
afterEach(async () => {
  while (closers.length) await closers.pop()!();
  if (prevHome === undefined) delete process.env.NECRO_HOME;
  else process.env.NECRO_HOME = prevHome;
});

function capture(): Io & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

async function haunted(identity: Identity) {
  const io = capture();
  const code = await main(
    ['summon', legacy, '--system', 'inforecord', '--out', join(root, 'generated'), '--mock', '@necro/ghost-sap'],
    io,
  );
  expect(code, io.lines.join('\n')).toBe(0);
  const dir = join(root, 'generated', 'inforecord');
  for (const f of ['ir.json', 'necro.config.json', 'policies/inforecord.cedar', 'tests/contract.test.ts'])
    expect(existsSync(join(dir, f)), f).toBe(true);

  const ghost = createGhostSap({ dbFile: ':memory:' });
  const h = await prepareHaunt(dir, {
    adapter: { fetch: (u: RequestInfo | URL, i?: RequestInit) => ghost.app.fetch(new Request(u, i)) },
  });
  const handler = createMcpHandler(() => h.factory(identity));
  closers.push(() => handler.close());
  const client = new Client({ name: 'e2e-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return { ...h, client, ghost };
}

const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

describe('summon -> haunt end to end (Ghost SAP, PII guard on)', () => {
  it('serves the generated tools, pseudonymises personal fields and records every call in a verifiable chain', async () => {
    const { client, env, adapter, target } = await haunted({
      principal: { id: 'alice', groups: ['inforecord-readers'] },
    });
    // Sanity: without the runtime around it the adapter returns the clear creator, so the assertions below bite.
    const op = target.ir.operations.find((o) => o.toolName === 'inforecord_list_pur_info_recd_prcg_cndn_validity')!;
    expect(JSON.stringify((await adapter.invoke(op, { pageSize: 5 }, { principal: 'sanity' })).data)).toContain(
      `"${SEED_USER}"`,
    );

    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain('inforecord_list_pur_info_recd_prcg_cndn_validity');

    const r = await client.callTool({
      name: 'inforecord_list_pur_info_recd_prcg_cndn_validity',
      arguments: { pageSize: 5, necro_intent: 'Check current price conditions.' },
    });
    expect(r.isError ?? false, text(r)).toBe(false);
    const rows = (r.structuredContent as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? [];
    const body = JSON.stringify(rows.length ? rows : text(r));
    expect(body).toContain('ConditionRateValue');
    // The creator is a person identifier: the agent sees a session-bound placeholder, never the clear value.
    expect(body).toMatch(PLACEHOLDER);
    expect(body).not.toContain(`"${SEED_USER}"`);

    const entries = env.book.entries().filter((e) => e.tool === 'inforecord_list_pur_info_recd_prcg_cndn_validity');
    const intent = entries.find((e) => e.kind === 'intent')!;
    const outcome = entries.find((e) => e.kind === 'outcome')!;
    expect(intent).toBeDefined();
    expect(outcome).toBeDefined();
    expect(outcome.correlationId).toBe(intent.correlationId);
    expect(intent.principal).toBe('alice');
    expect(intent.intent).toBe('Check current price conditions.');
    expect(intent.decision?.effect).toBe('allow');
    expect(outcome.result?.status).toBe('ok');

    const v = env.book.verify();
    expect(v.ok, JSON.stringify(v.firstBreak)).toBe(true);
    expect(v.openCorrelations).toEqual([]);
    expect(readFileSync(env.book.file, 'utf8')).not.toContain(`"${SEED_USER}"`);
  });

  it('denies by default and holds a write for a second person, both on the record', async () => {
    const { client, env } = await haunted({ principal: { id: 'mallory', groups: ['strangers'] } });
    const denied = await client.callTool({
      name: 'inforecord_list_pur_info_recd_prcg_cndn_validity',
      arguments: { pageSize: 1 },
    });
    expect(denied.isError, text(denied)).toBe(true);
    const deniedEntries = env.book.entries().filter((e) => e.principal === 'mallory');
    expect(deniedEntries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(deniedEntries[0]!.decision?.effect).toBe('deny');

    const writer = await haunted({ principal: { id: 'alice', groups: ['inforecord-writers'] } });
    const before = writer.ghost.db.countValidities();
    const w = await writer.client.callTool({
      name: 'inforecord_create_pur_info_recd_prcg_cndn_validity',
      arguments: {
        PurchasingInfoRecord: '5300000123',
        PurchasingOrganization: '1010',
        PurchasingInfoRecordCategory: '0',
        Plant: '1000',
        ConditionType: 'PB00',
        ConditionValidityStartDate: '2026-12-01',
        ConditionValidityEndDate: '9999-12-31',
        ConditionRateValue: '13.1',
        ConditionRateValueUnit: 'EUR',
        ConditionQuantity: '100',
        ConditionQuantityUnit: 'PC',
        necro_intent: 'Supplier price update.',
      },
    });
    expect(text(w)).toMatch(/approv/i);
    expect(writer.ghost.db.countValidities()).toBe(before);
    const pending = writer.env.book
      .entries()
      .find((e) => e.tool === 'inforecord_create_pur_info_recd_prcg_cndn_validity');
    expect(pending?.kind).toBe('intent');
    expect(writer.env.book.verify().ok).toBe(true);
  });
});
