/**
 * Build flow statuses (hosted-console Req 8), pure: every status follows from the state, and the polling answer
 * carries statuses and counts only. The end-to-end path (upload, start, token, first call) is in console.test.ts.
 */
import type { Entry } from '@legacy-bridge/audit-log';
import { describe, expect, it } from 'vitest';
import { STAGE_IDS, firstCallOf, flowStages, flowStatusJson, type FlowState } from '../src/server/flow.ts';

function state(over: Partial<{ [K in keyof FlowState]: Partial<FlowState[K]> }> = {}): FlowState {
  const base: FlowState = {
    project: {
      id: 'contacts',
      name: 'Contacts',
      kind: 'odata',
      sourceFile: 'legacy/contacts.edmx',
      createdBy: 'bob',
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedBy: 'bob',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    description: { file: 'contacts.edmx', kind: 'OData $metadata', bytes: 10, by: 'bob', at: '', sha256: 'a' },
    ir: { entities: 1, operations: 2, fields: 5, irHash: 'b' },
    classified: { read: 1, write: 1, critical: 0, unconfirmed: 0, confirmed: 0 },
    data: { categories: ['contact'], sensitiveFields: 1, unconfirmedFields: 0, toolsWithSensitive: 1 },
    policy: { files: ['contacts.cedar'], mayRead: [], mayWrite: [], mayReadClear: [], mayReveal: [] },
    tools: [{ name: 'contacts_list', classification: 'read' }],
    endpoint: { path: '/mcp/contacts', running: false, tokens: 0, writesKilled: false },
    firstCall: { sw: {}, chain: { light: 'green', ok: true, entries: 3, open: 0 } },
  };
  return Object.fromEntries(
    Object.entries(base).map(([k, v]) => [
      k,
      Array.isArray(v) ? v : { ...(v as object), ...((over as Record<string, object>)[k] ?? {}) },
    ]),
  ) as unknown as FlowState;
}

const statusOf = (s: FlowState) => Object.fromEntries(flowStages(s).map((x) => [x.id, x.status]));

describe('build flow statuses', () => {
  it('lists the eight stages in order', () => {
    expect(flowStages(state()).map((x) => x.id)).toEqual([...STAGE_IDS]);
    expect(STAGE_IDS).toHaveLength(8);
  });

  it('needs a human while operations are unclassified, fields unconfirmed or no policy file exists', () => {
    const s = statusOf(
      state({ classified: { unconfirmed: 2 }, data: { unconfirmedFields: 3 }, policy: { files: [] } }),
    );
    expect(s.classified).toBe('needs-human');
    expect(s.data).toBe('needs-human');
    expect(s.policy).toBe('needs-human');
  });

  it('endpoint: not started, needs a token, done; first call: not started, waiting, done', () => {
    expect(statusOf(state())).toMatchObject({ endpoint: 'not-started', 'first-call': 'not-started' });
    expect(statusOf(state({ endpoint: { running: true } }))).toMatchObject({
      endpoint: 'needs-human',
      'first-call': 'waiting',
    });
    const done = state({ endpoint: { running: true, tokens: 1 }, firstCall: { sw: { seconds: 42.5 } } });
    expect(statusOf(done)).toMatchObject({ endpoint: 'done', 'first-call': 'done' });
    expect(flowStatusJson(done).stages.filter((x) => x.status !== 'done')).toEqual([]);
    expect(flowStatusJson(done)).toMatchObject({ done: 8, total: 8, timeToMcpSeconds: 42.5 });
  });

  it('the polling answer holds no names, files, tools or principals', () => {
    const raw = JSON.stringify(
      flowStatusJson(state({ policy: { mayRead: ['Group::"contacts-readers"'] }, endpoint: { running: true } })),
    );
    for (const leak of ['bob', 'contacts.edmx', 'contacts_list', 'contacts-readers', 'Contacts', 'contact"'])
      expect(raw, leak).not.toContain(leak);
  });
});

describe('first audited call', () => {
  const e = (x: Partial<Entry>, seq: number): Entry =>
    ({
      seq,
      ts: `2026-11-01T10:00:0${seq}.000Z`,
      prevHash: '',
      hash: '',
      correlationId: 'c0',
      kind: 'event',
      ...x,
    }) as Entry;

  it('pairs the outcome that stopped the stopwatch with its intent', () => {
    const entries = [
      e({ kind: 'event', data: { type: 'generate' }, descriptionHash: 'h' }, 1),
      e({ kind: 'intent', correlationId: 'c1', tool: 't', decision: { effect: 'allow', policies: ['p-read'] } }, 2),
      e({ kind: 'outcome', correlationId: 'c1', tool: 't', result: { status: 'ok' } }, 3),
      e({ kind: 'event', tool: 't', descriptionHash: 'h', data: { type: 'time-to-mcp', seconds: 3 } }, 4),
      e({ kind: 'outcome', correlationId: 'c2', tool: 't', result: { status: 'ok' } }, 5),
    ];
    expect(firstCallOf(entries, 'h')).toEqual({
      tool: 't',
      correlationId: 'c1',
      intentAt: '2026-11-01T10:00:02.000Z',
      outcomeAt: '2026-11-01T10:00:03.000Z',
      outcomeStatus: 'ok',
      policies: ['p-read'],
    });
    expect(firstCallOf(entries, 'other')).toBeUndefined();
  });
});
