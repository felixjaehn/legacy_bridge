/**
 * HTTP click-through of every visual demo surface (FEAT-005). For each dev-login user it starts at the landing pages
 * (/projects, /approvals, /audit, /assistant) and follows every same-origin link and GET form in the HTML, with
 * seeded state: a console project with a hosted endpoint, a first call and a pending project write, a pending
 * purchasing approval, a pending payroll-shaped approval with masked IBAN and salary, an allowed and a refused
 * reveal, an approved and executed change, and a tampered copy of the chain. This keeps the browser click-through
 * in `pnpm check` where Chrome cannot run (scripts/demo-screens.ts is the screenshot version).
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import '@legacy-bridge/adapters';
import { createSapMock } from '@legacy-bridge/sap-mock';
import { HostRegistry } from '@legacy-bridge/runtime';
import { all, checkHtml, parseHtml, textContent } from '@legacy-bridge/ui-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeIban } from '../../pii-guard/test/fixtures.ts';
import {
  BASE,
  PRICE_PARAMS,
  REVEAL_POLICY,
  alice,
  login,
  postForm,
  priceEvidence,
  recordingTarget,
  requestApproval,
  setup,
  type App,
} from './helpers.ts';

const here = dirname(fileURLToPath(import.meta.url));
const INFORECORD = new Uint8Array(readFileSync(join(here, '../../../legacy/inforecord.edmx')));
const COMPLAINTS = join(here, '../../adapter-odata/test/fixtures/complaints-v4.edmx');
const SERVICE_PATH = '/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV';
const LIST_TOOL = 'inforecord_list_pur_info_recd_prcg_cndn_validity';
const CREATE_TOOL = 'inforecord_create_pur_info_recd_prcg_cndn_validity';

/** Invented payroll master data (valid IBAN checksums, no real person or bank). */
const CLEAR = {
  oldIban: makeIban('XX', 'TBNK000010000001'),
  newIban: makeIban('XX', 'TBNK000020000001'),
  holder: 'Jane Example',
  oldSalary: '4850.00',
  newSalary: '4995.50',
};
const USERS = ['alice', 'bob', 'carol', 'erin'] as const;
const LANDING = ['/projects', '/approvals', '/audit', '/assistant'];
const MAX_PAGES = 400;

type Who = { cookie: string; csrf: string };
interface Visit {
  path: string;
  from: string;
  status: number;
  type: string;
  html: string;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Same-origin path (with query, without fragment) or undefined for external links, assets and sign-out. */
export function samePath(href: string): string | undefined {
  const raw = decode(href);
  if (raw.startsWith(BASE)) return samePath(raw.slice(BASE.length) || '/');
  if (!raw.startsWith('/') || raw.startsWith('//')) return undefined;
  const path = raw.split('#')[0]!;
  if (!path || path.startsWith('/assets/') || path === '/logout' || path.startsWith('/mcp/')) return undefined;
  return path;
}

/** Links and GET form submissions a person can reach from this page. */
export function reachable(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\s[^>]*>/g)) {
    const href = attr(m[0], 'href');
    const p = href ? samePath(href) : undefined;
    if (p) out.push(p);
  }
  for (const m of html.matchAll(/<form\s[^>]*>([\s\S]*?)<\/form>/g)) {
    const open = /<form\s[^>]*>/.exec(m[0])![0];
    if ((attr(open, 'method') ?? 'get').toLowerCase() !== 'get') continue;
    const action = samePath(attr(open, 'action') ?? '');
    if (!action) continue;
    const q = new URLSearchParams();
    for (const i of m[1]!.matchAll(/<input\s[^>]*>/g)) {
      const name = attr(i[0], 'name');
      const value = attr(i[0], 'value');
      if (name && value) q.set(name, decode(value));
    }
    out.push(q.size ? `${action}${action.includes('?') ? '&' : '?'}${q}` : action);
  }
  return out;
}

const postForms = (html: string) =>
  [...html.matchAll(/<form\s[^>]*>([\s\S]*?)<\/form>/g)].filter((m) =>
    /\smethod="post"/i.test(/<form\s[^>]*>/.exec(m[0])![0]),
  );

async function crawl(app: App, who: Who, start: string[]): Promise<Visit[]> {
  const seen = new Map<string, Visit>();
  const queue = start.map((path) => ({ path, from: '(landing)' }));
  while (queue.length && seen.size < MAX_PAGES) {
    const { path, from } = queue.shift()!;
    if (seen.has(path)) continue;
    let res = await app.request(`${BASE}${path}`, { headers: { cookie: who.cookie } });
    for (let hops = 0; hops < 5 && res.status >= 300 && res.status < 400; hops++) {
      const next = samePath(res.headers.get('location') ?? '');
      if (!next) break;
      res = await app.request(`${BASE}${next}`, { headers: { cookie: who.cookie } });
    }
    const type = res.headers.get('content-type') ?? '';
    const html = type.includes('text/html') ? await res.text() : '';
    seen.set(path, { path, from, status: res.status, type, html });
    for (const next of reachable(html)) if (!seen.has(next)) queue.push({ path: next, from: path });
  }
  return [...seen.values()];
}

async function mcpClient(app: App, token: string) {
  const client = new Client({ name: 'click-through', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/inforecord`), {
      fetch: async (u, i) => app.fetch(new Request(u, i)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

function post(app: App, who: Who, path: string, fields: Record<string, string | string[]> = {}) {
  const body = new URLSearchParams({ csrf: who.csrf });
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  return app.request(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: who.cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

/** The whole demo state on one approval app with console and assistant. */
async function seed() {
  const root = mkdtempSync(join(tmpdir(), 'click-'));
  const sapMock = createSapMock({ dbFile: ':memory:' });
  const hosts = new HostRegistry();
  const s = setup(
    {
      assistant: { root: join(root, 'assistant') },
      console: {
        root: join(root, 'console'),
        hosts,
        adapterOverrides: () => ({
          fetch: (u: RequestInfo | URL, i?: RequestInit) => sapMock.app.fetch(new Request(u, i)),
        }),
      },
    },
    { policies: [REVEAL_POLICY] },
  );
  const { app, env } = s;
  const bob = await login(app, 'bob');
  const carolW = await login(app, 'carol');
  const aliceW = await login(app, 'alice');

  // Console: upload, start, token, first audited call, one write waiting for a second person.
  const form = new FormData();
  form.set('csrf', bob.csrf);
  form.set('description', new File([INFORECORD], 'inforecord.edmx'));
  form.set('systemId', 'inforecord');
  form.set('baseUrl', 'http://localhost:4710');
  form.set('servicePath', SERVICE_PATH);
  const up = await app.request(`${BASE}/projects`, {
    method: 'POST',
    headers: { cookie: bob.cookie, origin: BASE },
    body: form,
  });
  if (up.status !== 303) throw new Error(`upload failed: ${up.status} ${await up.text()}`);
  if ((await post(app, bob, '/projects/inforecord/host/start')).status !== 200) throw new Error('start failed');
  const issued = await (
    await post(app, aliceW, '/projects/inforecord/tokens', { groups: ['inforecord-readers', 'inforecord-writers'] })
  ).text();
  const token = /value="(bridge_[A-Za-z0-9_-]+)"/.exec(issued)![1]!;
  const client = await mcpClient(app, token);
  await client.callTool({ name: LIST_TOOL, arguments: { pageSize: 3, bridge_intent: 'First call.' } });
  await client.callTool({
    name: CREATE_TOOL,
    arguments: { ...PRICE_PARAMS, PurchasingInfoRecordCategory: '0', bridge_intent: 'Supplier price update.' },
  });

  // Assistant: one generated description.
  const af = new FormData();
  af.set('csrf', bob.csrf);
  af.set('description', new File([new Uint8Array(readFileSync(COMPLAINTS))], 'complaints.edmx'));
  const ga = await app.request(`${BASE}/assistant/generate`, {
    method: 'POST',
    headers: { cookie: bob.cookie, origin: BASE },
    body: af,
  });
  if (ga.status !== 303) throw new Error(`assistant upload failed: ${ga.status}`);

  // Approval screen: a pending purchasing change, a pending payroll-shaped change, one approved and executed.
  const rec = recordingTarget();
  const purchasing = await requestApproval(env, rec.target, PRICE_PARAMS, {
    evidence: priceEvidence(),
    intent: 'Supplier announced a new price.',
  });
  const pii = env.piiGuard.session(alice.id);
  const ph = pii.pseudonymise(
    { newIban: CLEAR.newIban, holder: CLEAR.holder },
    {
      sensitivity: { newIban: 'personal', holder: 'personal' },
      categories: { newIban: 'bank-account', holder: 'person-name' },
    },
  ).data as { newIban: string; holder: string };
  const oldIban = pii.pseudonymiseValue(CLEAR.oldIban, 'IBAN');
  const oldSalary = pii.pseudonymiseValue(CLEAR.oldSalary, 'SALARY');
  const newSalary = pii.pseudonymiseValue(CLEAR.newSalary, 'SALARY');
  const payroll = await requestApproval(
    env,
    rec.target,
    { employeeId: '10000001', newIban: ph.newIban, newAccountHolder: ph.holder },
    {
      intent: `New account for ${ph.holder}.`,
      sensitivity: { newIban: 'personal', newAccountHolder: 'personal' },
      evidence: {
        summary: {
          title: 'Bank and salary changes for 1 employee(s)',
          rows: [
            {
              position: [{ label: 'Employee id', value: '10000001' }],
              oldValue: oldIban,
              newValue: ph.newIban,
              status: 'green',
            },
            {
              position: [{ label: 'Employee id', value: '10000001' }],
              oldValue: `${oldSalary} EUR per month`,
              newValue: `${newSalary} EUR per month`,
              change: '+3.0 %',
              status: 'green',
            },
          ],
        },
      },
    },
  );
  const executed = await requestApproval(env, rec.target, { message: 'approved change' });

  // Reveal allowed for bob (approver), refused for alice (requester); alice cannot approve her own request.
  const revealed = await post(app, bob, `/approve/${payroll}/reveal`, { ref: ph.newIban });
  const revealedHtml = await revealed.text();
  const refused = await post(app, aliceW, `/approve/${payroll}/reveal`, { ref: ph.newIban });
  const self = await postForm(app, aliceW, executed, { verdict: 'approve' });
  if ((await postForm(app, carolW, executed, { verdict: 'approve' })).status !== 303) throw new Error('approve failed');
  const done = await env.gatekeeper.execute(
    {
      principal: alice,
      system: 'echo',
      tool: 'echo_store_message',
      classification: 'write',
      params: {},
      approvalId: executed,
    },
    rec.target,
  );
  if (done.status !== 'ok') throw new Error(JSON.stringify(done));

  // A tampered copy of the whole state directory, served by a second app (the auditor's red light).
  const tamperedHome = join(root, 'tampered');
  cpSync(s.home, tamperedHome, { recursive: true });
  const chainFile = join(tamperedHome, env.book.file.slice(s.home.length));
  const lines = readFileSync(chainFile, 'utf8').split('\n');
  lines[1] = lines[1]!.replace('"principal":"alice"', '"principal":"mallory"');
  writeFileSync(chainFile, lines.join('\n'));
  const tampered = setup({}, { home: tamperedHome, policies: [REVEAL_POLICY] }).app;

  return {
    ...s,
    root,
    hosts,
    client,
    tampered,
    ids: { purchasing, payroll, executed },
    revealed: { status: revealed.status, html: revealedHtml },
    refused: { status: refused.status, html: await refused.text() },
    self: { status: self.status, html: await self.text() },
    ph,
  };
}

let world: Awaited<ReturnType<typeof seed>>;
const visits = new Map<string, Visit[]>();

beforeAll(async () => {
  world = await seed();
  for (const user of USERS) visits.set(user, await crawl(world.app, await login(world.app, user), LANDING));
  // CLICK_THROUGH_REPORT=1 prints every refused or missing page per person (useful when a new page is added).
  if (process.env.CLICK_THROUGH_REPORT)
    for (const [u, vs] of visits)
      console.error(
        u,
        vs.length,
        vs.filter((v) => v.status >= 400).map((v) => `${v.status} ${v.path} <- ${v.from}`),
      );
}, 60_000);

afterAll(async () => {
  await world?.client.close();
  await world?.hosts.closeAll();
});

describe('HTTP click-through of the demo surfaces (FEAT-005)', () => {
  it('the seeded scenes are in place: reveal allowed and refused, self-approval refused', () => {
    expect(world.revealed.status).toBe(200);
    expect(world.revealed.html).toContain(CLEAR.newIban);
    expect(world.refused.status).toBe(403);
    expect(world.refused.html).not.toContain(CLEAR.newIban);
    expect(world.self.status).toBe(403);
    expect(world.self.html).toMatch(/<h1/);
  });

  it.each(USERS)('%s reaches every landing page and the pages they link to', (user) => {
    const pages = visits.get(user)!;
    expect(pages.length).toBeGreaterThan(LANDING.length);
    expect(pages.length).toBeLessThan(MAX_PAGES);
    for (const v of pages) {
      expect(v.status, `${v.path} (linked from ${v.from})`).toBeLessThan(500);
      if (v.from !== '(landing)') expect(v.status, `${v.path} linked from ${v.from}`).not.toBe(404);
      // A page offers only links its reader may follow.
      if (v.from !== '(landing)') expect(v.status, `${v.path} linked from ${v.from}`).not.toBe(403);
    }
  });

  it.each(USERS)('every page %s sees has a title, a main landmark and a heading', (user) => {
    for (const v of visits.get(user)!.filter((x) => x.type.includes('text/html'))) {
      expect(v.html, v.path).toMatch(/<title>[^<]+<\/title>/);
      expect(v.html, v.path).toMatch(/<main[\s>]/);
      expect(v.html, v.path).toMatch(/<h1[\s>]/);
    }
  });

  it.each(USERS)('every POST form %s sees carries the CSRF field', (user) => {
    for (const v of visits.get(user)!)
      for (const f of postForms(v.html)) expect(f[0], `${v.path}: ${f[0].slice(0, 120)}`).toMatch(/name="csrf"/);
  });

  it.each(USERS)('no clear personal value of the seeded master data appears on any page %s sees', (user) => {
    const compact = (s: string) => s.replace(/\s+/g, '');
    for (const v of visits.get(user)!)
      for (const value of Object.values(CLEAR)) {
        expect(v.html, `${v.path} shows ${value}`).not.toContain(value);
        if (value.startsWith('XX')) expect(compact(v.html), `${v.path} shows ${value}`).not.toContain(value);
      }
  });

  it.each(USERS)('every page %s sees renders in the app shell with exactly one current sidebar item', (user) => {
    for (const v of visits.get(user)!.filter((x) => x.type.includes('text/html'))) {
      const root = parseHtml(v.html);
      const sidebar = all(root, (e) => e.tag === 'aside' && e.attrs.class === 'ui-sidebar');
      expect(sidebar, v.path).toHaveLength(1);
      const current = all(sidebar[0]!, (e) => e.attrs['aria-current'] === 'page');
      expect(current.map(textContent), v.path).toHaveLength(1);
      // The project tabs are a list of separate items, not run-together links.
      expect(textContent(root), v.path).not.toContain('All projectsOverview');
      for (const nav of all(root, (e) => e.tag === 'nav' && e.attrs['aria-label'] === 'Project')) {
        const tabs = all(nav, (e) => e.tag === 'li');
        expect(tabs.map(textContent), v.path).toEqual(
          user === 'erin'
            ? ['Overview', 'Build flow', 'Data map', 'Host', 'Audit']
            : ['Overview', 'Build flow', 'Data map', 'Host'],
        );
        expect(nav.attrs.class, v.path).toContain('ui-tabs');
      }
    }
  });

  it('the sidebar offers each role its own areas', () => {
    const items = (user: string, path: string) => {
      const v = visits.get(user)!.find((x) => x.path === path)!;
      const sidebar = all(parseHtml(v.html), (e) => e.tag === 'aside' && e.attrs.class === 'ui-sidebar')[0]!;
      return all(sidebar, (e) => e.tag === 'a' && e.attrs.class === 'ui-nav-link').map((a) => a.attrs.href);
    };
    expect(items('alice', '/projects')).toEqual(['/projects', '/approvals', '/assistant']);
    expect(items('bob', '/projects')).toEqual(['/projects', '/approvals', '/assistant']);
    expect(items('erin', '/projects')).toEqual(['/projects', '/audit']);
    // A page outside the role stays marked in the sidebar, and says why it is not allowed.
    expect(items('alice', '/audit')).toEqual(['/projects', '/approvals', '/assistant', '/audit']);
    expect(visits.get('alice')!.find((x) => x.path === '/audit')!.status).toBe(403);
  });

  it.each(USERS)('no page %s sees carries an inline style (the CSP forbids them)', (user) => {
    for (const v of visits.get(user)!) {
      expect(v.html, v.path).not.toMatch(/<[a-z][^>]*\sstyle=/i);
      expect(v.html, v.path).not.toMatch(/<style[\s>]/i);
      // Nothing is loaded or linked from another origin, and no image comes from anywhere but our own.
      expect(v.html, v.path).not.toMatch(/\s(href|src|action|srcset|poster)="(https?:)?\/\//i);
      expect(v.html, v.path).not.toMatch(/<img\s[^>]*src="(?!\/)/i);
    }
  });

  it('the sign-in page has no inline style and keeps the sign-in button first in the form', async () => {
    const html = await (await world.app.request(`${BASE}/login`)).text();
    expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    const form = all(parseHtml(html), (e) => e.tag === 'form' && e.attrs.action === '/login')[0]!;
    expect(textContent(all(form, (e) => e.tag === 'button')[0]!)).toBe('Sign in');
    expect(all(form, (e) => e.tag === 'input' && e.attrs.name === 'user').map((e) => e.attrs.value)).toEqual([
      ...USERS,
    ]);
    expect(checkHtml(html)).toEqual([]);
  });

  it('the crawl covers the demo scenes', () => {
    const paths = (user: string) => visits.get(user)!.map((v) => v.path.split('?')[0]);
    expect(paths('bob')).toEqual(
      expect.arrayContaining([
        `/approve/${world.ids.purchasing}`,
        `/approve/${world.ids.payroll}`,
        '/projects/new',
        '/projects/inforecord',
        '/projects/inforecord/flow',
        '/projects/inforecord/host',
        '/projects/inforecord/data-map',
      ]),
    );
    expect(paths('bob').some((p) => /^\/projects\/inforecord\/approve\/[0-9a-f-]{36}$/.test(p!))).toBe(true);
    expect(paths('bob').some((p) => p!.startsWith('/assistant/'))).toBe(true);
    expect(paths('erin')).toEqual(expect.arrayContaining(['/audit', '/projects/inforecord/audit']));
    expect(paths('erin').some((p) => p!.startsWith('/audit/case/'))).toBe(true);
    const flow = visits.get('bob')!.find((v) => v.path === '/projects/inforecord/flow')!;
    expect(flow.html).toMatch(/data-stage="first-call" data-status="done"/);
  });

  it('the auditor view of the tampered copy names the first broken entry, and every page still renders', async () => {
    const erin = await login(world.tampered, 'erin');
    const pages = await crawl(world.tampered, erin, ['/audit']);
    for (const v of pages) expect(v.status, v.path).toBeLessThan(500);
    const home = pages.find((v) => v.path === '/audit')!;
    expect(home.status).toBe(200);
    expect(home.html).toMatch(/line 2/i);
    const intact = visits.get('erin')!.find((v) => v.path === '/audit')!;
    expect(intact.html).not.toMatch(/broken/i);
  });
});
