/**
 * Console (/projects) end to end: upload legacy/inforecord.edmx, review and confirm, start the hosted endpoint,
 * issue a token, call a read tool with the MCP SDK v2 client over HTTP against the in-process SAP mock, and
 * check the project's audit log. Plus upload validation, tokens, roles, CSRF/origin and accessibility.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import '@legacy-bridge/adapters';
import { AuditLog } from '@legacy-bridge/audit-log';
import { createSapMock } from '@legacy-bridge/sap-mock';
import type { BridgeIR } from '@legacy-bridge/ir';
import { HostRegistry } from '@legacy-bridge/runtime';
import { all, checkHtml, parseHtml, textContent } from '@legacy-bridge/ui-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { BASE, getPage, login, setup, type App } from './helpers.ts';

const here = dirname(fileURLToPath(import.meta.url));
const INFORECORD = new Uint8Array(readFileSync(join(here, '../../../legacy/inforecord.edmx')));
const SERVICE_PATH = '/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV';
const LIST_TOOL = 'inforecord_list_pur_info_recd_prcg_cndn_validity';
const CREATE_TOOL = 'inforecord_create_pur_info_recd_prcg_cndn_validity';
const PLACEHOLDER = /\[\[[A-Z]+_[0-9a-f]{4,8}\]\]/;
/** SAP mock seeds every price condition with this creator (a user id, i.e. personal data). */
const SEED_USER = 'SEED';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

type Who = { cookie: string; csrf: string };

function consoleApp(o: { maxUploadBytes?: number } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'console-'));
  const sapMock = createSapMock({ dbFile: ':memory:' });
  const hosts = new HostRegistry();
  closers.push(() => hosts.closeAll());
  const s = setup({
    console: {
      root,
      hosts,
      ...o,
      adapterOverrides: () => ({
        fetch: (u: RequestInfo | URL, i?: RequestInit) => sapMock.app.fetch(new Request(u, i)),
      }),
    },
  });
  return { ...s, root, sapMock, hosts };
}

async function upload(
  app: App,
  who: Who,
  name: string,
  body: BlobPart,
  extra: Record<string, string> = {
    systemId: 'inforecord',
    baseUrl: 'http://localhost:4710',
    servicePath: SERVICE_PATH,
  },
) {
  const form = new FormData();
  form.set('csrf', who.csrf);
  form.set('description', new File([body], name));
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return app.request(`${BASE}/projects`, { method: 'POST', headers: { cookie: who.cookie, origin: BASE }, body: form });
}

function post(app: App, who: Who, path: string, fields: Record<string, string | string[]> = {}, origin = BASE) {
  const body = new URLSearchParams({ csrf: who.csrf });
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  return app.request(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: who.cookie, origin, 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

const projectBook = (root: string, id = 'inforecord') =>
  AuditLog.open(join(root, 'projects', id, 'home', 'audit-log'), { readOnly: true });

const readIr = (root: string, id = 'inforecord') =>
  JSON.parse(readFileSync(join(root, 'projects', id, 'generated', id, 'ir.json'), 'utf8')) as BridgeIR;

/** Tokens are personal: the console issues them for the signed-in person only. */
async function issueToken(app: App, who: Who, groups: string[]) {
  const res = await post(app, who, '/projects/inforecord/tokens', { groups });
  const html = await res.text();
  expect(res.status, html).toBe(200);
  const token =
    /id="issued-token"[^>]*value="(bridge_[A-Za-z0-9_-]+)"|value="(bridge_[A-Za-z0-9_-]+)"[^>]*id="issued-token"/.exec(
      html,
    );
  expect(token, 'token shown once on the page').not.toBeNull();
  return token![1] ?? token![2]!;
}

async function mcp(app: App, token: string, id = 'inforecord') {
  const client = new Client({ name: 'console-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${id}`), {
      fetch: async (u, i) => app.fetch(new Request(u, i)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  closers.push(() => client.close());
  return client;
}

const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

/** Upload by bob (approver), endpoint started by bob. */
async function hostedProject(o: { maxUploadBytes?: number } = {}) {
  const c = consoleApp(o);
  const bob = await login(c.app, 'bob');
  const res = await upload(c.app, bob, 'inforecord.edmx', INFORECORD);
  expect(res.status, await res.clone().text()).toBe(303);
  expect(res.headers.get('location')).toBe('/projects/inforecord/flow?from=upload');
  const started = await post(c.app, bob, '/projects/inforecord/host/start');
  expect(started.status, await started.clone().text()).toBe(200);
  return { ...c, bob };
}

describe('console: upload validation at the trust boundary', () => {
  it('refuses bad names, oversize, empty, binary and disallowed targets with plain-English errors', async () => {
    const { app, root } = consoleApp({ maxUploadBytes: 4096 });
    const bob = await login(app, 'bob');
    const cases: Array<[string, BlobPart, RegExp, Record<string, string>?]> = [
      ['../evil.edmx', '<x/>', /plain file name/],
      ['notes.txt', 'hello', /plain file name/],
      ['.hidden.xml', '<x/>', /plain file name/],
      ['data.json', '{}', /plain file name/],
      ['big.edmx', 'x'.repeat(5000), /larger than 4 KiB/],
      ['empty.edmx', '', /empty/],
      ['binary.cpy', new Uint8Array([0xff, 0xfe, 0x00, 0x41]), /not UTF-8/],
      ['inforecord.edmx', INFORECORD.slice(0, 10), /baseUrl|not allowed/i, { baseUrl: 'http://evil.example' }],
      ['inforecord.edmx', INFORECORD.slice(0, 10), /credentials/, { baseUrl: 'http://u:p@localhost:1' }],
      ['inforecord.edmx', INFORECORD.slice(0, 10), /project id/, { systemId: '../x' }],
    ];
    for (const [name, body, message, extra] of cases) {
      const res = await upload(app, bob, name, body, extra ?? {});
      const html = await res.text();
      expect(res.status, name).toBe(400);
      expect(html, name).toMatch(message);
    }
    // A body far above the cap is refused before it is parsed.
    const huge = await upload(app, bob, 'huge.edmx', 'x'.repeat(4096 + 70 * 1024));
    expect(huge.status).toBe(413);
    expect(await huge.text()).toMatch(/larger than 4 KiB/);
    // A description the parsers do not understand.
    const unknown = await upload(app, bob, 'schema.xsd', '<schema/>', {});
    expect(unknown.status).toBe(400);
    expect(await unknown.text()).toMatch(/could not be read/);
    expect(existsSync(join(root, 'projects'))).toBe(false);
    expect(existsSync(join(root, 'evil.edmx'))).toBe(false);
    expect(readdirSync(join(root, '.staging'))).toEqual([]);
  });

  it('auditors cannot upload, and an upload needs CSRF and the same origin', async () => {
    const { app, root } = consoleApp();
    const erin = await login(app, 'erin');
    expect((await upload(app, erin, 'inforecord.edmx', INFORECORD)).status).toBe(403);
    const bob = await login(app, 'bob');
    expect((await upload(app, { ...bob, csrf: 'wrong' }, 'inforecord.edmx', INFORECORD)).status).toBe(403);
    const form = new FormData();
    form.set('csrf', bob.csrf);
    form.set('description', new File([INFORECORD], 'inforecord.edmx'));
    const cross = await app.request(`${BASE}/projects`, {
      method: 'POST',
      headers: { cookie: bob.cookie, origin: 'http://evil.example' },
      body: form,
    });
    expect(cross.status).toBe(403);
    expect(existsSync(join(root, 'projects'))).toBe(false);
  });
});

describe('console: generate, review and confirm', () => {
  it('generates the upload into its own project, records the upload and shows the review', async () => {
    const { app, root, home } = consoleApp();
    const bob = await login(app, 'bob');
    const res = await upload(app, bob, 'inforecord.edmx', INFORECORD);
    expect(res.status).toBe(303);
    expect(existsSync(join(root, 'projects', 'inforecord', 'legacy', 'inforecord.edmx'))).toBe(true);
    const cfg = JSON.parse(
      readFileSync(join(root, 'projects', 'inforecord', 'generated', 'inforecord', 'bridge.config.json'), 'utf8'),
    );
    expect(cfg.adapter).toEqual({ baseUrl: 'http://localhost:4710', servicePath: SERVICE_PATH });
    const ir = readIr(root);
    expect(ir.system.id).toBe('inforecord');

    const events = projectBook(root)
      .entries()
      .map((e) => e.data?.type);
    expect(events.slice(0, 2)).toEqual(['description-uploaded', 'generate']);
    const uploaded = projectBook(root).entries()[0]!;
    expect(uploaded.principal).toBe('bob');
    expect(uploaded.data?.sha256).toMatch(/^[0-9a-f]{64}$/);
    // Project state never lands in the console's own state directory.
    expect(AuditLog.open(join(home, 'audit-log'), { readOnly: true }).entries()).toHaveLength(0);

    const { status, html } = await getPage(app, bob, '/projects/inforecord');
    expect(status).toBe(200);
    expect(html).toContain(ir.system.sourceHash);
    expect(html).toContain('Stopwatch running since');
    expect(html).toContain('Fields that need a human');
    expect(html).toContain('output.CreatedByUser');
    const list = await getPage(app, bob, '/projects');
    expect(list.html).toContain('data-project="inforecord"');
    expect(list.html).toContain('data-endpoint="stopped"');
  });

  it('approvers confirm operations and fields (audited), requesters are refused', async () => {
    const { app, root } = consoleApp();
    const bob = await login(app, 'bob');
    await upload(app, bob, 'inforecord.edmx', INFORECORD);
    const op = readIr(root).operations.find((o) => o.toolName === LIST_TOOL)!;
    const alice = await login(app, 'alice');
    expect((await post(app, alice, '/projects/inforecord/confirm', { id: op.id, classification: 'read' })).status).toBe(
      403,
    );
    expect(
      (
        await post(app, alice, '/projects/inforecord/fields/confirm', {
          operation: op.id,
          path: 'output.CreatedByUser',
          sensitivity: 'public',
        })
      ).status,
    ).toBe(403);

    const confirmed = await post(app, bob, '/projects/inforecord/confirm', { id: op.id, classification: 'read' });
    expect(confirmed.status).toBe(200);
    expect(await confirmed.text()).toContain('bob set read');
    const field = await post(app, bob, '/projects/inforecord/fields/confirm', {
      operation: op.id,
      path: 'output.CreatedByUser',
      category: 'person-identifier',
      sensitivity: 'personal',
    });
    expect(field.status, await field.clone().text()).toBe(200);
    expect(await field.text()).toContain('bob set person-identifier/personal');
    const types = projectBook(root)
      .entries()
      .map((e) => e.data?.type);
    expect(types).toEqual(expect.arrayContaining(['classification-confirmed', 'field-semantics-confirmed']));
    expect(readIr(root).operations.find((o) => o.id === op.id)!.classificationSource).toBe('confirmed');
    expect(
      (await post(app, bob, '/projects/inforecord/fields/confirm', { operation: op.id, path: 'output.X' })).status,
    ).toBe(400);
  });

  it('shows the data map with the permits of the project policies', async () => {
    const { app } = consoleApp();
    const bob = await login(app, 'bob');
    await upload(app, bob, 'inforecord.edmx', INFORECORD);
    const { status, html } = await getPage(app, bob, '/projects/inforecord/data-map');
    expect(status).toBe(200);
    expect(html).toContain(LIST_TOOL);
    expect(html).toContain('inforecord-readers-read');
    expect(html).toContain('person-identifier');
  });
});

describe('console: projects start page', () => {
  const cls = (e: { attrs: Record<string, string | undefined> }) => (e.attrs.class ?? '').split(/\s+/);

  it('an empty start page has one description, no zero stat cards and exactly one "New project" button', async () => {
    const { app } = consoleApp();
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, '/projects');
    const root = parseHtml(html);
    expect(all(root, (e) => e.tag === 'p' && cls(e).includes('lead'))).toEqual([]);
    const description = all(root, (e) => cls(e).includes('ui-page-description')).map(textContent);
    expect(description).toEqual(['Upload an interface description. Get a guarded, audited MCP endpoint.']);
    expect(all(root, (e) => cls(e).includes('ui-stat'))).toEqual([]);
    const newProject = all(root, (e) => e.tag === 'a' && textContent(e).trim() === 'New project');
    expect(newProject).toHaveLength(1);
    const empty = all(root, (e) => cls(e).includes('ui-empty'));
    expect(empty).toHaveLength(1);
    const actions = all(empty[0]!, (e) => e.tag === 'a' || e.tag === 'button');
    expect(actions).toHaveLength(1);
    expect(cls(actions[0]!)).toContain('ui-button-primary');
    expect(checkHtml(html)).toEqual([]);
  });

  it('with projects it shows two state-carrying stat cards without icons and the "New project" button in the header', async () => {
    const { app } = consoleApp();
    const bob = await login(app, 'bob');
    await upload(app, bob, 'inforecord.edmx', INFORECORD);
    const { html } = await getPage(app, bob, '/projects');
    const root = parseHtml(html);
    const stats = all(root, (e) => cls(e).includes('ui-stat'));
    // The table already shows the project count, so there is no "Projects" card with a static hint.
    expect(stats.map((s) => textContent(s))).toEqual([
      expect.stringMatching(/^Running endpoints/),
      expect.stringMatching(/^Open confirmations/),
    ]);
    expect(html).not.toContain('one per legacy system');
    for (const s of stats) {
      expect(all(s, (e) => cls(e).includes('ui-stat-icon') || e.attrs['data-icon'] !== undefined)).toEqual([]);
      expect(all(s, (e) => cls(e).includes('ui-stat-value'))).toHaveLength(1);
    }
    expect(all(root, (e) => e.tag === 'a' && textContent(e).trim() === 'New project')).toHaveLength(1);
    // A dropped description without a first call is "no call yet", never "running" next to a stopped endpoint.
    const row = all(root, (e) => e.tag === 'tr' && e.attrs['data-project'] === 'inforecord')[0]!;
    const last = all(row, (e) => e.tag === 'td').at(-1)!;
    expect(textContent(last)).toBe('no call yet');
  });

  it('a project row shows source and open confirmations as plain text, a warn dot only when something waits', async () => {
    const { app } = consoleApp();
    const bob = await login(app, 'bob');
    await upload(app, bob, 'inforecord.edmx', INFORECORD);
    const { html } = await getPage(app, bob, '/projects');
    const root = parseHtml(html);
    const row = all(root, (e) => e.tag === 'tr' && e.attrs['data-project'] === 'inforecord')[0]!;
    const cells = all(row, (e) => e.tag === 'td');
    const [, source, , needs] = cells;
    expect(all(source!, (e) => cls(e).includes('ui-badge'))).toEqual([]);
    expect(textContent(source!)).toBe('OData');
    expect(all(needs!, (e) => cls(e).includes('ui-badge'))).toEqual([]);
    expect(textContent(needs!)).toMatch(/^\d+ operations?, \d+ fields?$/);
    expect(all(needs!, (e) => cls(e).includes('needs-dot'))).toHaveLength(1);
    expect(html).toContain('data-flow-done=');
    expect(html).toContain('data-endpoint="stopped"');
    expect(checkHtml(html)).toEqual([]);
  });
});

describe('console: hosted MCP endpoint', () => {
  it('an MCP client with the issued token calls a read tool: pseudonymised, intent + outcome in the project book', async () => {
    const { app, root, bob, home } = await hostedProject();
    const alice = await login(app, 'alice');
    const token = await issueToken(app, alice, ['inforecord-readers']);
    // Only the hash is stored.
    expect(readFileSync(join(root, 'projects', 'inforecord', 'home', 'tokens.json'), 'utf8')).not.toContain(token);

    const client = await mcp(app, token);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain(LIST_TOOL);
    const r = await client.callTool({
      name: LIST_TOOL,
      arguments: { pageSize: 5, bridge_intent: 'Check current price conditions.' },
    });
    expect(r.isError ?? false, text(r)).toBe(false);
    const body = text(r);
    expect(body).toContain('ConditionRateValue');
    expect(body).toMatch(PLACEHOLDER);
    expect(body).not.toContain(`"${SEED_USER}"`);

    const book = projectBook(root);
    const calls = book.entries().filter((e) => e.tool === LIST_TOOL && e.kind !== 'event');
    expect(calls.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(calls[0]!.correlationId).toBe(calls[1]!.correlationId);
    expect(calls[0]!.principal).toBe('alice');
    expect(calls[0]!.intent).toBe('Check current price conditions.');
    expect(calls[1]!.result?.status).toBe('ok');
    const types = book.entries().map((e) => e.data?.type);
    expect(types).toEqual(expect.arrayContaining(['endpoint-started', 'token-issued', 'time-to-mcp']));
    const v = book.verify();
    expect(v.ok, JSON.stringify(v.firstBreak)).toBe(true);
    expect(v.openCorrelations).toEqual([]);
    expect(readFileSync(book.file, 'utf8')).not.toContain(`"${SEED_USER}"`);
    expect(readFileSync(book.file, 'utf8')).not.toContain(token);
    // Nothing of the project's calls goes to the console's own book.
    expect(AuditLog.open(join(home, 'audit-log'), { readOnly: true }).entries()).toHaveLength(0);

    const host = await getPage(app, bob, '/projects/inforecord/host');
    expect(host.html).toContain('time-to-MCP');
    expect(host.html).toContain(`${BASE}/mcp/inforecord`);
    expect(host.html).toContain('BRIDGE_TOKEN_INFORECORD');
    expect(host.html).not.toContain(token);
  });

  it('refuses wrong tokens, and a stopped endpoint refuses every call', async () => {
    const { app, bob } = await hostedProject();
    const token = await issueToken(app, bob, ['inforecord-readers']);
    const call = (t: string, path = '/mcp/inforecord') =>
      app.request(`${BASE}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${t}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
    const wrong = await call('bridge_not-a-real-token');
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('A bearer token for audience bridge:project:inforecord is required.');
    const evil = await app.request(`${BASE}/mcp/inforecord`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, origin: 'http://evil.example' },
    });
    expect(evil.status).toBe(403);

    const stopped = await post(app, bob, '/projects/inforecord/host/stop');
    expect(stopped.status).toBe(200);
    expect(await stopped.text()).toContain('data-endpoint="stopped"');
    const refused = await call(token);
    expect(refused.status).toBe(404);
    expect(await refused.text()).toMatch(/not running/);
  });

  it('holds a write for a different person on the project approval page, then commits it once', async () => {
    const { app, bob, sapMock, root } = await hostedProject();
    const alice = await login(app, 'alice');
    const token = await issueToken(app, alice, ['inforecord-writers']);
    const client = await mcp(app, token);
    const args = {
      PurchasingInfoRecord: '5300000123',
      PurchasingOrganization: '1010',
      PurchasingInfoRecordCategory: '0',
      Plant: '1010',
      ConditionType: 'PB00',
      ConditionValidityStartDate: '2026-12-01',
      ConditionValidityEndDate: '9999-12-31',
      ConditionRateValue: '13.1',
      ConditionRateValueUnit: 'EUR',
      ConditionQuantity: '100',
      ConditionQuantityUnit: 'PC',
      bridge_intent: 'Supplier price update.',
    };
    const before = sapMock.db.countValidities();
    const pending = text(await client.callTool({ name: CREATE_TOOL, arguments: args }));
    const link = /\/projects\/inforecord\/approve\/([0-9a-f-]{36})/.exec(pending);
    expect(link, pending).not.toBeNull();
    const aid = link![1]!;
    expect(sapMock.db.countValidities()).toBe(before);

    // alice cannot approve her own request, and the token she issued for herself changes nothing about that.
    expect((await post(app, alice, `/projects/inforecord/approve/${aid}`, { verdict: 'approve' })).status).toBe(403);
    const page = await getPage(app, bob, `/projects/inforecord/approve/${aid}`);
    expect(page.status).toBe(200);
    expect(page.html).toContain(`action="/projects/inforecord/approve/${aid}"`);
    expect(checkHtml(page.html)).toEqual([]);
    const decided = await post(app, bob, `/projects/inforecord/approve/${aid}`, { verdict: 'approve' });
    expect(decided.status).toBe(303);

    const done = await client.callTool({ name: CREATE_TOOL, arguments: { ...args, bridge_approval_id: aid } });
    expect(done.isError ?? false, text(done)).toBe(false);
    expect(sapMock.db.countValidities()).toBe(before + 1);
    const replay = await client.callTool({ name: CREATE_TOOL, arguments: { ...args, bridge_approval_id: aid } });
    expect(replay.isError, text(replay)).toBe(true);
    expect(sapMock.db.countValidities()).toBe(before + 1);
    const writes = projectBook(root)
      .entries()
      .filter((e) => e.tool === CREATE_TOOL);
    expect(writes.some((e) => e.kind === 'outcome' && e.result?.status === 'ok')).toBe(true);
    expect(writes.some((e) => e.approval?.approver === 'bob')).toBe(true);
    expect(projectBook(root).verify().ok).toBe(true);
  });

  it('the project kill switch blocks writes while reads keep working, and is recorded', async () => {
    const { app, bob, root } = await hostedProject();
    const token = await issueToken(app, bob, ['inforecord-writers']);
    const killed = await post(app, bob, '/projects/inforecord/kill-switch', { writes: 'block' });
    expect(await killed.text()).toContain('data-writes-killed="yes"');
    const client = await mcp(app, token);
    const w = await client.callTool({ name: CREATE_TOOL, arguments: { PurchasingInfoRecord: '5300000123' } });
    expect(w.isError, text(w)).toBe(true);
    expect(text(w)).not.toMatch(/approve\//);
    const r = await client.callTool({ name: LIST_TOOL, arguments: { pageSize: 1 } });
    expect(r.isError ?? false, text(r)).toBe(false);
    expect(
      projectBook(root)
        .entries()
        .some((e) => e.data?.type === 'kill-switch' && e.principal === 'bob'),
    ).toBe(true);
    const released = await post(app, bob, '/projects/inforecord/kill-switch', { writes: 'release' });
    expect(await released.text()).toContain('data-writes-killed="no"');
  });

  it('tokens are personal: nobody can issue one on behalf of another person (four eyes)', async () => {
    const { app, bob, root } = await hostedProject();
    // bob (approver) tries to mint a token for alice so he could approve "her" writes himself.
    for (const principal of ['alice', 'bob-bot']) {
      const res = await post(app, bob, '/projects/inforecord/tokens', { principal, groups: ['inforecord-writers'] });
      expect(res.status, principal).toBe(403);
      const html = await res.text();
      expect(html).toMatch(/only for yourself/);
      expect(html).not.toContain('id="issued-token"');
    }
    expect(existsSync(join(root, 'projects', 'inforecord', 'home', 'tokens.json'))).toBe(false);
    expect(
      projectBook(root)
        .entries()
        .some((e) => e.data?.type === 'token-issued'),
    ).toBe(false);
    // The own id is accepted (an older form may still send it), and the issuer is recorded.
    const own = await post(app, bob, '/projects/inforecord/tokens', {
      principal: 'bob',
      groups: ['inforecord-readers'],
    });
    expect(own.status).toBe(200);
    const issued = projectBook(root)
      .entries()
      .find((e) => e.data?.type === 'token-issued')!;
    expect(issued.data).toMatchObject({ for: 'bob', by: 'bob' });
    const host = await getPage(app, bob, '/projects/inforecord/host');
    expect(host.html).not.toContain('name="principal"');
  });

  it('token groups are limited to the project groups; requesters issue only their own, cannot start or stop', async () => {
    const { app, bob } = await hostedProject();
    for (const groups of [['admins'], [] as string[]]) {
      const res = await post(app, bob, '/projects/inforecord/tokens', { groups });
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain('id="issued-token"');
    }
    const alice = await login(app, 'alice');
    for (const path of ['/projects/inforecord/host/stop', '/projects/inforecord/kill-switch']) {
      expect((await post(app, alice, path, { writes: 'block' })).status).toBe(403);
    }
    const t = await post(app, alice, '/projects/inforecord/tokens', { groups: ['inforecord-readers'] });
    expect(t.status).toBe(200);
    expect(await t.text()).toContain('id="issued-token"');
    const erin = await login(app, 'erin');
    const e = await post(app, erin, '/projects/inforecord/tokens', { groups: ['inforecord-readers'] });
    expect(e.status).toBe(403);
    expect(await e.text()).not.toContain('id="issued-token"');
    // Re-uploading while the endpoint runs is refused.
    const again = await upload(app, bob, 'inforecord.edmx', INFORECORD);
    expect(again.status).toBe(409);
    expect(await again.text()).toMatch(/Stop it on the Host page/);
  });

  it('the page that shows a freshly issued token has no inline style and keeps style-src self (CSP)', async () => {
    const { app } = await hostedProject();
    const alice = await login(app, 'alice');
    const res = await post(app, alice, '/projects/inforecord/tokens', { groups: ['inforecord-readers'] });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('id="issued-token"');
    expect(res.headers.get('content-security-policy')).toContain("style-src 'self'");
    expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/i);
    // The scripts the page loads never write inline styles either.
    for (const src of all(parseHtml(html), (e) => e.tag === 'script').map((e) => e.attrs.src ?? '')) {
      const js = await (await app.request(`${BASE}${src}`)).text();
      expect(js, src).not.toMatch(/\.style\b|setAttribute\(\s*['"]style|cssText|insertRule/);
    }
  });

  it('the issued-tokens list shows requesters only their own tokens; approvers and auditors see all', async () => {
    const { app, bob } = await hostedProject();
    const alice = await login(app, 'alice');
    await issueToken(app, bob, ['inforecord-readers']);
    await issueToken(app, alice, ['inforecord-readers']);
    const rows = async (who: Who) => {
      const { html } = await getPage(app, who, '/projects/inforecord/host');
      const table = all(parseHtml(html), (e) => e.tag === 'table' && e.attrs.id === 'issued-tokens')[0];
      if (!table) return { rows: [] as string[][], html };
      const trs = all(table, (e) => e.tag === 'tr').filter((tr) => all(tr, (e) => e.tag === 'td').length > 0);
      return { rows: trs.map((tr) => all(tr, (e) => e.tag === 'td').map((td) => textContent(td).trim())), html };
    };
    // Columns: Created, Label, For, Groups, Issued by, Status.
    const forAlice = await rows(alice);
    expect(forAlice.rows.map((r) => r[2])).toEqual(['alice']);
    expect(forAlice.rows.every((r) => r[4] === 'alice')).toBe(true);
    expect(forAlice.html).toContain('Your tokens');
    for (const who of [bob, await login(app, 'erin')]) {
      const seen = await rows(who);
      expect(seen.rows.map((r) => r[2]).sort()).toEqual(['alice', 'bob']);
    }
  });
});

/** Status of one build flow stage as rendered on the page. */
const stageStatus = (html: string, id: string) =>
  new RegExp(`data-stage="${id}" data-status="([a-z-]+)"`).exec(html)?.[1];

const flowJson = async (app: App, who: Who | undefined, id = 'inforecord') => {
  const res = await app.request(`${BASE}/projects/${id}/flow.json`, {
    headers: who ? { cookie: who.cookie } : {},
  });
  return { status: res.status, raw: await res.text() };
};

describe('console: build flow (hosted-console Req 8)', () => {
  it('upload redirects to the flow, which shows eight stages from the real project state', async () => {
    const { app, root } = consoleApp();
    const bob = await login(app, 'bob');
    const res = await upload(app, bob, 'inforecord.edmx', INFORECORD);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/projects/inforecord/flow?from=upload');

    const { status, html } = await getPage(app, bob, '/projects/inforecord/flow?from=upload');
    expect(status).toBe(200);
    expect(html).toMatch(/<ol class="flow" id="flow"[^>]*data-animate="yes"/);
    expect(html).toContain('data-poll="yes"');
    expect(html).toContain('src="/assets/flow.js"');
    expect(html.match(/<li class="flow-stage"/g)).toHaveLength(8);
    expect(html).toContain('Step 8 of 8');
    // Before any confirmation: described, parsed and classified (inferred), but the data still needs a human.
    expect(stageStatus(html, 'description')).toBe('done');
    expect(stageStatus(html, 'ir')).toBe('done');
    expect(stageStatus(html, 'classified')).toBe('done');
    expect(stageStatus(html, 'data')).toBe('needs-human');
    expect(stageStatus(html, 'policy')).toBe('done');
    expect(stageStatus(html, 'tools')).toBe('done');
    expect(stageStatus(html, 'endpoint')).toBe('not-started');
    expect(stageStatus(html, 'first-call')).toBe('not-started');
    expect(html).toContain('needs a human');
    expect(html).toContain('not started');
    // Real artifacts.
    const ir = readIr(root);
    expect(html).toContain('inforecord.edmx');
    expect(html).toContain('OData $metadata');
    expect(html).toContain(`${INFORECORD.byteLength.toLocaleString('en-US')} bytes`);
    const irHash = createHash('sha256')
      .update(readFileSync(join(root, 'projects', 'inforecord', 'generated', 'inforecord', 'ir.json')))
      .digest('hex');
    expect(html).toContain(irHash);
    expect(html).toContain(`Confirmed by a person</dt><dd>0 of ${ir.operations.length}</dd>`);
    expect(html).toContain('inforecord.cedar');
    expect(html).toContain('Every write waits for a second person');
    expect(html).toContain(LIST_TOOL);
    expect(html).toContain('/mcp/inforecord');
    for (const href of [
      '/projects/inforecord/data-map',
      '/projects/inforecord/host',
      '/projects/inforecord#ops-heading',
    ])
      expect(html).toContain(`href="${href}"`);
    expect(html).toMatch(/<a class="ui-tab" href="\/projects\/inforecord\/flow" aria-current="page">/);
    // Without ?from=upload nothing animates.
    expect((await getPage(app, bob, '/projects/inforecord/flow')).html).toContain('data-animate="no"');

    const list = await getPage(app, bob, '/projects');
    expect(list.html).toContain('Upload an interface description. Get a guarded, audited MCP endpoint.');
    expect(list.html).toContain('data-flow-done="5"');
    expect(list.html).toContain('5 of 8 stages done');
  });

  it('stages follow confirmations, start, token and the first audited call; flow.json turns the last one done', async () => {
    const { app, root } = consoleApp();
    const bob = await login(app, 'bob');
    await upload(app, bob, 'inforecord.edmx', INFORECORD);
    for (const op of readIr(root).operations) {
      const cls = op.toolName.includes('_list_') || op.toolName.includes('_get_') ? 'read' : 'write';
      expect((await post(app, bob, '/projects/inforecord/confirm', { id: op.id, classification: cls })).status).toBe(
        200,
      );
    }
    let page = (await getPage(app, bob, '/projects/inforecord/flow')).html;
    expect(stageStatus(page, 'classified')).toBe('done');
    const n = readIr(root).operations.length;
    expect(page).toContain(`Confirmed by a person</dt><dd>${n} of ${n}</dd>`);

    expect((await post(app, bob, '/projects/inforecord/host/start')).status).toBe(200);
    page = (await getPage(app, bob, '/projects/inforecord/flow')).html;
    expect(stageStatus(page, 'endpoint')).toBe('needs-human');
    expect(stageStatus(page, 'first-call')).toBe('waiting');
    expect(page).toContain('Waiting for the first call');
    let j = JSON.parse((await flowJson(app, bob)).raw);
    expect(j.stages.find((x: { id: string }) => x.id === 'first-call').status).toBe('waiting');
    expect(j.timeToMcpSeconds).toBeNull();

    const alice = await login(app, 'alice');
    const token = await issueToken(app, alice, ['inforecord-readers']);
    j = JSON.parse((await flowJson(app, alice)).raw);
    expect(j.stages.find((x: { id: string }) => x.id === 'endpoint').status).toBe('done');
    expect(j.counts.tokens).toBe(1);

    const client = await mcp(app, token);
    const r = await client.callTool({ name: LIST_TOOL, arguments: { pageSize: 2, bridge_intent: 'First call.' } });
    expect(r.isError ?? false, text(r)).toBe(false);

    // The page keeps polling: the last stage is done without a reload.
    j = JSON.parse((await flowJson(app, alice)).raw);
    expect(j.stages.find((x: { id: string }) => x.id === 'first-call')).toEqual({
      id: 'first-call',
      status: 'done',
      text: 'done',
    });
    const event = projectBook(root)
      .entries()
      .find((e) => e.data?.type === 'time-to-mcp')!;
    expect(j.timeToMcpSeconds).toBe(event.data!.seconds);

    page = (await getPage(app, alice, '/projects/inforecord/flow')).html;
    expect(stageStatus(page, 'first-call')).toBe('done');
    expect(page).toContain(`time-to-MCP: ${Number(event.data!.seconds).toFixed(1)} s`);
    const outcome = projectBook(root)
      .entries()
      .find((e) => e.kind === 'outcome' && e.tool === LIST_TOOL)!;
    expect(page).toContain(outcome.correlationId);
    expect(page).toContain('inforecord-readers-read');
    expect(page).toMatch(/intact, \d+ entries/);
    expect(checkHtml(page)).toEqual([]);
  });

  it('flow.json needs a session, carries statuses and counts only, and unknown projects get the usual 404', async () => {
    const { app, bob } = await hostedProject();
    const token = await issueToken(app, bob, ['inforecord-readers']);
    const client = await mcp(app, token);
    await client.callTool({ name: LIST_TOOL, arguments: { pageSize: 5 } });

    expect((await flowJson(app, undefined)).status).toBe(401);
    const erin = await login(app, 'erin');
    const { status, raw } = await flowJson(app, erin);
    expect(status).toBe(200);
    const j = JSON.parse(raw);
    expect(Object.keys(j).sort()).toEqual(
      ['counts', 'done', 'project', 'running', 'stages', 'timeToMcpSeconds', 'total', 'writesKilled'].sort(),
    );
    expect(j.total).toBe(8);
    for (const s of j.stages) expect(Object.keys(s).sort()).toEqual(['id', 'status', 'text']);
    // No people, no field names, no legacy values, no token.
    for (const leak of [SEED_USER, 'bob', 'alice', 'CreatedByUser', token, LIST_TOOL, 'inforecord.edmx'])
      expect(raw, leak).not.toContain(leak);

    const missing = await getPage(app, bob, '/projects/nothing/flow');
    const other = await getPage(app, bob, '/projects/nothing');
    expect(missing.status).toBe(404);
    expect(missing.html).toBe(other.html);
    expect((await flowJson(app, bob, 'nothing')).status).toBe(404);
    expect((await flowJson(app, bob, '..%2Fx')).status).toBe(404);
    const redirect = await app.request(`${BASE}/projects/inforecord/flow`);
    expect(redirect.status).toBe(303);
  });

  it('serves the flow script and styles: works without JS, respects reduced motion', async () => {
    const { app } = setup({});
    const js = await app.request(`${BASE}/assets/flow.js`);
    expect(js.status).toBe(200);
    const body = await js.text();
    expect(body).toContain('prefers-reduced-motion: reduce');
    expect(body).toContain("getAttribute('data-api')");
    const css = await (await app.request(`${BASE}/assets/app.css`)).text();
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*ol\.flow\.flow-animate \.flow-stage \{ opacity:0/,
    );
    // Hidden only once the script runs: without it the stages are plain visible list items.
    expect(css).not.toMatch(/^\.flow-stage \{[^}]*opacity:0/m);
  });
});

describe('console: web security and accessibility', () => {
  it('every POST needs the session CSRF token and the same origin', async () => {
    const { app, bob, hosts } = await hostedProject();
    const paths = [
      '/projects/inforecord/confirm',
      '/projects/inforecord/fields/confirm',
      '/projects/inforecord/host/start',
      '/projects/inforecord/host/stop',
      '/projects/inforecord/tokens',
      '/projects/inforecord/kill-switch',
      '/projects/inforecord/approve/00000000-0000-0000-0000-000000000000',
    ];
    for (const path of paths) {
      expect((await post(app, { ...bob, csrf: 'wrong' }, path, { writes: 'block' })).status, path).toBe(403);
      expect((await post(app, bob, path, { writes: 'block' }, 'http://evil.example')).status, path).toBe(403);
      expect(
        (await app.request(`${BASE}${path}`, { method: 'POST', headers: { origin: BASE } })).status,
        `${path} without session`,
      ).toBe(401);
    }
    expect(hosts.isRunning('inforecord')).toBe(true);
  });

  it('the project audit page is for auditors and shows the project chain', async () => {
    const { app } = await hostedProject();
    const erin = await login(app, 'erin');
    const audit = await getPage(app, erin, '/projects/inforecord/audit');
    expect(audit.status).toBe(200);
    expect(audit.html).toContain('Chain intact');
    expect(audit.html).toContain('endpoint-started');
    const alice = await login(app, 'alice');
    expect((await getPage(app, alice, '/projects/inforecord/audit')).status).toBe(403);
    expect((await getPage(app, alice, '/projects/nothing')).status).toBe(404);
  });

  it('every console page passes the static accessibility checker', async () => {
    const { app, bob } = await hostedProject();
    await issueToken(app, bob, ['inforecord-readers']);
    const erin = await login(app, 'erin');
    const pages: Array<[Who, string]> = [
      [bob, '/projects'],
      [bob, '/projects/new'],
      [bob, '/projects/inforecord'],
      [bob, '/projects/inforecord/flow'],
      [bob, '/projects/inforecord/flow?from=upload'],
      [erin, '/projects/inforecord/flow'],
      [bob, '/projects/inforecord/data-map'],
      [bob, '/projects/inforecord/host'],
      [erin, '/projects/inforecord/audit'],
    ];
    for (const [who, path] of pages) {
      const { status, html } = await getPage(app, who, path);
      expect(status, path).toBe(200);
      expect(checkHtml(html), path).toEqual([]);
    }
    const issued = await post(app, bob, '/projects/inforecord/tokens', { groups: ['inforecord-readers'] });
    expect(checkHtml(await issued.text())).toEqual([]);
  });

  it('is off unless configured', async () => {
    const { app } = setup();
    const bob = await login(app, 'bob');
    expect((await getPage(app, bob, '/projects')).status).toBe(404);
    expect((await app.request(`${BASE}/mcp/inforecord`, { method: 'POST' })).status).toBe(404);
  });
});
