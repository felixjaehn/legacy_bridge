/**
 * Demo mode at /demo: four steps, the real generator into a per-session temporary folder, a scripted guarded run
 * through the real Gatekeeper, PII Guard and Audit log, isolated and limited demo sessions.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import { DEMO_IBANS } from '@legacy-bridge/payee-check';
import {
  AA_NORMAL,
  TOKENS,
  all,
  decodeEntities,
  checkHtml,
  contrastRatio,
  parseHtml,
  textContent,
} from '@legacy-bridge/ui-kit';
import fc from 'fast-check';
import { html } from 'hono/html';
import { describe, expect, it } from 'vitest';
import { examples } from '../../../scripts/demo-examples.ts';
import { DemoSessions, placeholdersIn, type DemoExample, type DemoOptions } from '../src/server/demo.ts';
import { DemoInputPage, demoCookieName } from '../src/server/demo-pages.tsx';
import { BASE, login, setup } from './helpers.ts';

const REPO = resolve(import.meta.dirname, '../../..');

function demoApp(o: Partial<DemoOptions> = {}) {
  const sessions = new DemoSessions({ examples, root: mkdtempSync(join(tmpdir(), 'demo-test-')), ...o });
  const { app } = setup({ demo: sessions });
  return { app, sessions };
}
type Demo = ReturnType<typeof demoApp>;

/** Opens a demo session like a browser does on the first visit. */
async function visit(d: Demo) {
  const res = await d.app.request(`${BASE}/demo`);
  expect(res.status).toBe(200);
  const raw = res.headers.get('set-cookie')!;
  expect(raw).toMatch(/HttpOnly/i);
  expect(raw).toMatch(/SameSite=Strict/i);
  const cookie = raw.split(';')[0]!;
  const token = cookie.split('=')[1]!;
  const session = d.sessions.get(token)!;
  return { cookie, token, session, csrf: session.csrf };
}
type Visitor = Awaited<ReturnType<typeof visit>>;

const get = async (d: Demo, v: Visitor, path: string) => {
  const res = await d.app.request(`${BASE}${path}`, { headers: { cookie: v.cookie } });
  return { status: res.status, html: await res.text() };
};
const post = (d: Demo, v: Visitor, path: string, csrf = v.csrf, origin: string | null = BASE) =>
  d.app.request(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      cookie: v.cookie,
      'content-type': 'application/x-www-form-urlencoded',
      ...(origin ? { origin } : {}),
    },
    body: new URLSearchParams({ csrf }),
  });

const ex = (id: string) => examples.find((e) => e.id === id)!;

/** Invented clear personal values of the pay data example (payroll master and the new IBAN). */
const CLEAR = ['Jane', 'Jane Example', 'XX56TBNK000010000001', DEMO_IBANS.match, '4850.00', '10000001'];

const cls = (e: { attrs: Record<string, string> }) => (e.attrs.class ?? '').split(/\s+/);

function expectCleanPage(page: string) {
  expect(checkHtml(page)).toEqual([]);
  expect(page).not.toMatch(/<[a-z][^>]*\sstyle=/i);
  expect(page).not.toMatch(/<style[\s>]/i);
  // Only the one external script from our own origin, no inline code.
  for (const s of page.match(/<script[^>]*>[\s\S]*?<\/script>/gi) ?? [])
    expect(s).toMatch(/^<script src="\/assets\/demo\.js" defer=""><\/script>$/);
  expect(page).not.toMatch(/gradient|glow|blur/i);
}

function stepper(page: string) {
  const root = parseHtml(page);
  const nav = all(root, (e) => e.tag === 'nav' && e.attrs['aria-label'] === 'Demo steps')[0]!;
  return all(nav, (e) => e.tag === 'li').map((li) => {
    const a = all(li, (e) => e.tag === 'a')[0];
    const label = all(li, (e) => e.tag === 'span' && /demo-stepper-(num|label)/.test(e.attrs.class ?? ''))
      .map(textContent)
      .join(' ');
    return { label, href: a?.attrs.href, current: a?.attrs['aria-current'] };
  });
}

describe('demo mode: entry and the four steps', () => {
  it('the landing page hero offers "Try the demo" when demo mode is on, and only then', async () => {
    const d = demoApp();
    const page = await (await d.app.request(`${BASE}/`)).text();
    const hero = all(parseHtml(page), (e) => cls(e).includes('public-hero'))[0]!;
    expect(all(hero, (e) => e.tag === 'a').map((a) => [textContent(a), a.attrs.href])).toEqual([
      ['Try the demo', '/demo'],
      ['Sign in', '/login'],
      ['Build your own app', '#apps'],
    ]);
    expect(checkHtml(page)).toEqual([]);
    expect(await (await setup().app.request(`${BASE}/`)).text()).not.toContain('/demo');
    expect((await setup().app.request(`${BASE}/demo`)).status).toBe(404);
  });

  it('step 1 shows exactly two example cards with their input format, no sign-up', async () => {
    const d = demoApp();
    const v = await visit(d);
    const { html: page } = await get(d, v, '/demo');
    expectCleanPage(page);
    const root = parseHtml(page);
    expect(all(root, (e) => e.tag === 'h1').map(textContent)).toEqual(['Choose an example']);
    const cards = all(root, (e) => cls(e).includes('demo-card'));
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => textContent(all(c, (e) => e.tag === 'h2')[0]!))).toEqual(['Purchasing', 'Pay data']);
    expect(textContent(cards[0]!)).toContain('SAP OData $metadata');
    expect(textContent(cards[1]!)).toContain('COBOL copybook');
    expect(stepper(page)).toEqual([
      { label: '1 Example', href: '/demo', current: 'step' },
      { label: '2 Input', href: undefined, current: undefined },
      { label: '3 Result', href: undefined, current: undefined },
      { label: '4 Guarded call', href: undefined, current: undefined },
    ]);
    expect(page).not.toContain('/login');
  });

  it('step 2 shows the real description excerpt, escaped, with file name and line count', async () => {
    const d = demoApp();
    const v = await visit(d);
    for (const e of examples) {
      const { status, html: page } = await get(d, v, `/demo/${e.id}/input`);
      expect(status).toBe(200);
      expectCleanPage(page);
      expect(stepper(page).find((s) => s.current)?.label).toBe('2 Input');
      expect(stepper(page).map((s) => s.href)).toEqual([
        '/demo',
        `/demo/${e.id}/input`,
        `/demo/${e.id}/result`,
        `/demo/${e.id}/guarded`,
      ]);
      const root = parseHtml(page);
      expect(all(root, (x) => x.tag === 'h1').map(textContent)).toEqual(['What you start with']);
      for (const desc of e.descriptions) {
        expect(page).toContain(desc.shownAs);
        expect(page).toMatch(/lines \d+–\d+ of \d+/);
      }
    }
    const edmx = (await get(d, v, '/demo/purchasing/input')).html;
    expect(edmx).toContain('&lt;EntityType Name=&quot;A_PurchasingInfoRecordType&quot;');
    expect(edmx).not.toContain('<EntityType');
    expect((await get(d, v, '/demo/pay-data/input')).html).toContain('PIC S9(7)V99 COMP-3');
  });

  it('escapes any description content (property)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'demo-esc-'));
    const file = join(dir, 'x.txt');
    const base = ex('purchasing');
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: fc.constantFrom(...'<>&"\'/ \nascript=x'.split('')), maxLength: 200 }),
        async (text) => {
          const clean = text.replace(/\n$/, '');
          writeFileSync(file, text);
          const e: DemoExample = {
            ...base,
            descriptions: [{ ...base.descriptions[0]!, file, excerpt: { lines: 500 } }],
          };
          const page = String(await html`${DemoInputPage({ ex: e, csrf: 't' })}`);
          const raw = /<pre class="demo-code"[^>]*><code>([\s\S]*?)<\/code><\/pre>/.exec(page)![1]!;
          expect(raw).not.toMatch(/[<>]/);
          expect(decodeEntities(raw)).toBe(clean);
          expect(page).not.toMatch(/<script(?! src="\/assets\/demo\.js")/);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('unknown examples answer 404 with a way back', async () => {
    const d = demoApp();
    const v = await visit(d);
    for (const p of ['/demo/nope/input', '/demo/..%2F..%2Fetc/result', '/demo/__proto__/guarded']) {
      const r = await get(d, v, p);
      expect(r.status, p).toBe(404);
      expect(r.html).toContain('href="/demo"');
    }
  });
});

describe('demo mode: step 3 runs the real generator', () => {
  it('generates the tools of both examples into the session folder, never into generated/', async () => {
    const d = demoApp();
    const v = await visit(d);
    const committed = statSync(join(REPO, 'generated', 'inforecord', 'ir.json')).mtimeMs;
    const before = (await get(d, v, '/demo/purchasing/result')).html;
    expectCleanPage(before);
    expect(before).toContain('>Generate<');
    expect(before).not.toContain('MCP tools in');

    const r = await post(d, v, '/demo/purchasing/generate');
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/demo/purchasing/result#tools-title');
    const page = (await get(d, v, '/demo/purchasing/result')).html;
    expectCleanPage(page);
    expect(stepper(page).find((s) => s.current)?.label).toBe('3 Result');
    expect(page).toContain('13 MCP tools in 2 generated servers');
    for (const tool of [
      'inforecord_list_purchasing_info_record',
      'inforecord_create_pur_info_recd_prcg_cndn_validity',
      'purchasing_create_purchase_order',
    ])
      expect(page).toContain(tool);
    expect(page).toContain('data-class="write"');
    expect(page).toContain('data-class="read"');
    expect(page).toContain('&quot;bridge-inforecord&quot;');
    expect(page).toContain('generated/purchasing');
    expect(readdirSync(join(v.session.dir, 'purchasing', 'generated')).sort()).toEqual(['inforecord', 'purchasing']);
    expect(statSync(join(REPO, 'generated', 'inforecord', 'ir.json')).mtimeMs).toBe(committed);
    expect(page).not.toContain(v.session.dir);

    expect((await post(d, v, '/demo/pay-data/generate')).status).toBe(303);
    const pay = (await get(d, v, '/demo/pay-data/result')).html;
    expect(pay).toContain('payroll_list_employees');
    expect(pay).toContain('payroll_append_pay_changes');
    expect(pay).toContain('payee_check_verify_payee');
    expect(pay).toContain('confirmed by a person');
    // Data map: the personal fields of the copybook.
    const map = all(parseHtml(pay), (e) => cls(e).includes('demo-datamap'))[0]!;
    expect(textContent(map)).toContain('bankDetails.iban');
    expect(textContent(map)).toContain('employeeName.lastName');
  });
});

describe('demo mode: step 4 runs a guarded call through the real Gatekeeper, PII Guard and Audit log', () => {
  it.each(examples.map((e) => e.id))(
    '%s: read, pending write, refused self-approval, approval by Bob, commit, intact chain',
    async (id) => {
      const d = demoApp();
      const v = await visit(d);
      const r = await post(d, v, `/demo/${id}/run`);
      expect(r.status).toBe(303);
      const page = (await get(d, v, `/demo/${id}/guarded`)).html;
      expectCleanPage(page);
      expect(stepper(page).find((s) => s.current)?.label).toBe('4 Guarded call');

      const run = d.sessions.state(v.session, id).run!;
      expect(run.steps.map((s) => [s.kind, s.ok])).toEqual([
        ['read', true],
        ['write', true],
        ['early', true],
        ['self', true],
        ['approve', true],
        ['commit', true],
        ['audit', true],
      ]);
      expect(run.steps.find((s) => s.kind === 'self')!.output).toMatch(/cannot approve your own request/);
      expect(run.steps.find((s) => s.kind === 'write')!.outcome).toBe('Waiting for approval');
      expect(run.documentNumber).toBeTruthy();
      expect(page).toContain('Approved by Bob (demo)');
      expect(page).toContain(`Committed · document ${run.documentNumber}`);
      expect(page).toContain('Chain intact');

      // The approved write is one audit case: intent and outcome (plus the approval decisions) share a correlation id.
      const kinds = run.audit.filter((a) => a.correlationId === run.caseId).map((a) => a.kind);
      expect(kinds).toEqual(expect.arrayContaining(['intent', 'approval', 'outcome']));
      expect(
        run.audit.some(
          (a) => a.correlationId === run.caseId && a.kind === 'outcome' && a.result.includes(run.documentNumber!),
        ),
      ).toBe(true);

      // Recompute the chain from the file, as `bridge verify` does.
      const book = AuditLog.open(join(v.session.dir, id, 'run', 'audit-log'), { readOnly: true });
      const verified = book.verify();
      expect(verified.ok).toBe(true);
      expect(verified.openCorrelations).toEqual([]);
      expect(verified.count).toBe(run.audit.length);
      // Steps are a vertical, numbered timeline with a printed outcome word.
      const events = all(parseHtml(page), (e) => cls(e).includes('demo-event'));
      expect(events).toHaveLength(7);
    },
  );

  it('pay data: the model and the chain see placeholders only, never a clear personal value', async () => {
    const d = demoApp();
    const v = await visit(d);
    await post(d, v, '/demo/pay-data/run');
    const page = (await get(d, v, '/demo/pay-data/guarded')).html;
    const run = d.sessions.state(v.session, 'pay-data').run!;
    const read = run.steps.find((s) => s.kind === 'read')!;
    expect(read.placeholders!.some((p) => /^\[\[IBAN_[0-9a-f]{4,8}\]\]$/.test(p))).toBe(true);
    expect(page).toMatch(/<mark class="demo-ph">\[\[IBAN_[0-9a-f]{4,8}\]\]<\/mark>/);
    const chain = readFileSync(join(v.session.dir, 'pay-data', 'run', 'audit-log', 'chain.jsonl'), 'utf8');
    for (const clear of CLEAR) {
      expect(page, clear).not.toContain(clear);
      expect(chain, clear).not.toContain(clear);
    }
    // Property: whatever placeholders the page shows were minted by the PII Guard for this run, none is a clear value.
    fc.assert(
      fc.property(fc.constantFrom(...placeholdersIn(page)), (p) => {
        expect(CLEAR.some((c) => p.includes(c))).toBe(false);
        expect(run.steps.some((s) => s.output?.includes(p))).toBe(true);
      }),
    );
  });

  it('the demo session is no sign-in: it cannot open the approval screen, the audit view or decide', async () => {
    const d = demoApp();
    const v = await visit(d);
    const approvals = await d.app.request(`${BASE}/approvals`, { headers: { cookie: v.cookie } });
    expect(approvals.status).toBe(303);
    expect(approvals.headers.get('location')).toMatch(/^\/login/);
    expect((await d.app.request(`${BASE}/api/audit/chain`, { headers: { cookie: v.cookie } })).status).toBe(401);
    // and a real sign-in does not open someone's demo session
    const bob = await login(d.app, 'bob');
    const page = await d.app.request(`${BASE}/demo`, { headers: { cookie: bob.cookie } });
    expect(page.headers.get('set-cookie')).toContain(demoCookieName(BASE));
  });
});

describe('demo mode: isolated, resettable, limited', () => {
  it("one visitor cannot see or change another visitor's state", async () => {
    const d = demoApp();
    const a = await visit(d);
    const b = await visit(d);
    expect(a.token).not.toBe(b.token);
    expect(a.session.dir).not.toBe(b.session.dir);
    expect((await post(d, a, '/demo/purchasing/generate')).status).toBe(303);
    expect((await get(d, a, '/demo/purchasing/result')).html).toContain('MCP tools in');
    expect((await get(d, b, '/demo/purchasing/result')).html).not.toContain('MCP tools in');
    // B with A's CSRF token, or without an Origin, is refused.
    expect((await post(d, b, '/demo/purchasing/run', a.csrf)).status).toBe(403);
    expect((await post(d, a, '/demo/purchasing/run', a.csrf, null)).status).toBe(403);
    expect(d.sessions.state(b.session, 'purchasing')).toEqual({});
    // No cookie, no action.
    const anon = await d.app.request(`${BASE}/demo/purchasing/generate`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: a.csrf }),
    });
    expect(anon.status).toBe(403);
  });

  it('Reset demo wipes the session folder and results', async () => {
    const d = demoApp();
    const v = await visit(d);
    await post(d, v, '/demo/purchasing/generate');
    await post(d, v, '/demo/pay-data/run');
    expect(readdirSync(v.session.dir).sort()).toEqual(['pay-data', 'purchasing']);
    const r = await post(d, v, '/demo/reset');
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/demo');
    expect(readdirSync(v.session.dir)).toEqual([]);
    expect((await get(d, v, '/demo/purchasing/result')).html).not.toContain('MCP tools in');
    expect(d.sessions.state(v.session, 'pay-data')).toEqual({});
  });

  it('rate-limits Generate and Run per session', async () => {
    const d = demoApp({ rateLimit: { burst: 1, perMinute: 1 } });
    const v = await visit(d);
    expect((await post(d, v, '/demo/purchasing/generate')).status).toBe(303);
    const r = await post(d, v, '/demo/purchasing/run');
    expect(r.status).toBe(429);
    expect(await r.text()).toMatch(/Too many demo runs in a short time\. Wait \d+ s/);
    expect(d.sessions.state(v.session, 'purchasing').run).toBeUndefined();
  });

  it('caps concurrent sessions and deletes idle ones with their folder', async () => {
    let now = 1_000_000;
    const d = demoApp({ maxSessions: 1, ttlMs: 60_000, now: () => now });
    const a = await visit(d);
    const full = await d.app.request(`${BASE}/demo`);
    expect(full.status).toBe(503);
    expect(await full.text()).toContain('The demo is full');
    expect(existsSync(a.session.dir)).toBe(true);
    now += 61_000;
    expect(d.sessions.get(a.token)).toBeUndefined();
    expect(existsSync(a.session.dir)).toBe(false);
    expect((await d.app.request(`${BASE}/demo`)).status).toBe(200);
  });

  it('refuses invalid example ids in the config', () => {
    expect(() => new DemoSessions({ examples: [{ ...ex('purchasing'), id: '../x' }] })).toThrow(/lowercase/);
    expect(() => new DemoSessions({ examples: [ex('purchasing'), ex('purchasing')] })).toThrow(/share an id/);
  });

  it('demo text colours pass WCAG AA on the dark canvas and surface', () => {
    const c = TOKENS.dark.color;
    for (const bg of [c.canvas, c.bg, c.neutralBg])
      for (const fg of [c.ink, c.muted, c.ok, c.warn, c.bad])
        expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(AA_NORMAL);
    expect(contrastRatio(c.ink, c.badBg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});
