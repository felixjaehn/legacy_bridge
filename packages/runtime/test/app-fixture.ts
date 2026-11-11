/** Shared wiring of the app kit tests: an in-memory stock system and an MCP client over an in-process handler. */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import type { BridgeIR, Operation } from '@legacy-bridge/ir';
import type { Adapter, Identity, InvokeResult } from '../src/index.ts';

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const TODAY = '2026-11-06';
export const alice: Identity = { principal: { id: 'alice', groups: ['clerks'] } };

export interface StockItem {
  sku: string;
  name: string;
  price: number;
  discontinued: boolean;
  contact: string;
}

/** Invented test data. */
export const ITEMS: StockItem[] = [
  { sku: 'AB-100', name: 'Blue widget', price: 10, discontinued: false, contact: 'Jane Example' },
  { sku: 'AB-200', name: 'Red widget', price: 20, discontinued: false, contact: 'John Sample' },
  { sku: 'CD-300', name: 'Old gadget', price: 30, discontinued: true, contact: 'Jane Example' },
];

/** In-memory stock system. Counts every invoke, so tests can prove a write never reached it. */
export class StockAdapter implements Adapter {
  readonly items = new Map(ITEMS.map((i) => [i.sku, { ...i }]));
  readonly invoked: Array<{ op: string; input: Record<string, unknown> }> = [];
  knownValuesFail = false;

  constructor(private readonly ir: BridgeIR) {}

  describe(): BridgeIR {
    return this.ir;
  }

  async invoke(op: Operation, input: Record<string, unknown>): Promise<InvokeResult> {
    this.invoked.push({ op: op.toolName, input });
    if (op.toolName === 'stock_list_items') return { data: [...this.items.values()] };
    const item = this.items.get(String(input.sku));
    if (!item) throw new Error(`No stock item ${String(input.sku)}.`);
    if (op.toolName === 'stock_get_item') return { data: item };
    item.price = Number(input.price);
    return { data: { sku: item.sku }, documentNumber: `PRICE-${this.invoked.length}` };
  }

  async dryRun(_op: Operation, input: Record<string, unknown>): Promise<unknown> {
    return { valid: Number(input.price) < 50_000, preview: { sku: input.sku, price: input.price } };
  }

  knownValues() {
    if (this.knownValuesFail) throw new Error('the contact list is unreadable');
    return [...this.items.values()].map((i) => ({
      subject: `stock-${i.sku}`,
      values: [{ value: i.contact, category: 'person-name' as const }],
    }));
  }
}

export const tmpHome = () => mkdtempSync(join(tmpdir(), 'app-kit-'));

export async function connect(
  factory: (identity: Identity) => McpServer,
  closers: Array<() => Promise<void>>,
  identity: Identity = alice,
) {
  const handler = createMcpHandler(() => factory(identity));
  closers.push(() => handler.close());
  const client = new Client({ name: 'test-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

export const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

export const structured = <T = Record<string, unknown>>(r: unknown) =>
  (r as { structuredContent?: T }).structuredContent as T;
