/**
 * `pnpm demo:screens` – browser click-through of every visual demo surface with screenshots.
 *
 * Starts the whole demo stack in this process (scripts/demo-stack.ts, free ports, temporary state), launches the
 * installed Google Chrome headless and drives it over the Chrome DevTools Protocol (Node 22 global WebSocket, no
 * Playwright). MCP calls go through @modelcontextprotocol/client over Streamable HTTP, like any agent would make them.
 * Writes docs/demo/screens/NN-<scene>-<step>.png (1440x900, plus a dark mode and a narrow 390x844 pass) and
 * docs/demo/screens/report.md (page, HTTP status, console errors, uncaught exceptions, failed requests).
 *
 * Chrome: CHROME_PATH or /Applications/Google Chrome.app/Contents/MacOS/Google Chrome. Output folder: SCREENS_DIR.
 * The scenes follow docs/demo/storyboard (fear, DATENSCHUTZ, control, traceability, old systems + hosted service).
 * All data is invented. Tokens are blurred before a screenshot is taken.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { DEMO_IBANS } from '@legacy-bridge/payee-check';
import { BridgeEnvironment } from '@legacy-bridge/runtime';
import { SERVICE_PATH as SAP_SERVICE_PATH } from '@legacy-bridge/sap-mock';
import { createApprovalApp } from '@legacy-bridge/web';
import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import { repoRoot } from './guard-lib.ts';
import { startStack, type Stack } from './demo-stack.ts';

const ROOT = repoRoot();
const OUT = process.env.SCREENS_DIR ?? join(ROOT, 'docs', 'demo', 'screens');
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WIDE = { width: 1440, height: 900, mobile: false };
const NARROW = { width: 390, height: 844, mobile: true };
const LIST_TOOL = 'inforecord_list_pur_info_recd_prcg_cndn_validity';
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- Chrome DevTools Protocol (minimal client)

type CdpEvent = { method: string; params: Record<string, unknown>; sessionId?: string };

class Cdp {
  private next = 1;
  private readonly pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  private readonly listeners = new Set<(e: CdpEvent) => void>();

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
      } & Partial<CdpEvent>;
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.fail(new Error(msg.error.message));
        else p?.ok(msg.result);
      } else if (msg.method) for (const l of this.listeners) l(msg as CdpEvent);
    };
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((ok, fail) => {
      const ws = new WebSocket(url);
      ws.onopen = () => ok(new Cdp(ws));
      ws.onerror = () => fail(new Error(`Cannot open the DevTools WebSocket ${url}.`));
    });
  }

  send<T = Record<string, unknown>>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    const id = this.next++;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise<T>((ok, fail) => this.pending.set(id, { ok: ok as (v: unknown) => void, fail }));
  }

  on(l: (e: CdpEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  close() {
    this.ws.close();
  }
}

/** Launches Chrome headless; resolves with the DevTools URL or rejects with the exit code and stderr. */
function launchChrome(userDataDir: string): Promise<{ child: ChildProcess; wsUrl: string }> {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const child = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`Chrome did not open DevTools within 30 s. stderr: ${stderr.trim() || '(empty)'}`));
    }, 30_000);
    child.stderr!.on('data', (d: Buffer) => {
      stderr += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
      if (m) {
        clearTimeout(timer);
        ok({ child, wsUrl: m[1]! });
      }
    });
    child.once('error', (e) => {
      clearTimeout(timer);
      fail(new Error(`Cannot start Chrome at ${CHROME}: ${e.message}. Set CHROME_PATH to the Chrome binary.`));
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      fail(
        new Error(
          `Chrome exited before DevTools was ready (exit code ${code}, signal ${signal}). stderr: ${stderr.trim() || '(empty)'}`,
        ),
      );
    });
  });
}

// ---------------------------------------------------------------- browser tabs, one per person and origin

interface ReportRow {
  file: string;
  scene: string;
  page: string;
  status: number | string;
  expected: number;
  problems: string[];
}

const report: ReportRow[] = [];
let shotNo = 0;

class Tab {
  status: number | string = '-';
  problems: string[] = [];

  constructor(
    private readonly cdp: Cdp,
    private readonly session: string,
    readonly label: string,
  ) {
    cdp.on((e) => {
      if (e.sessionId !== session) return;
      const p = e.params;
      if (e.method === 'Network.responseReceived') {
        const r = p.response as { status: number; url: string };
        if (p.type === 'Document') this.status = r.status;
        else if (r.status >= 400) this.problems.push(`HTTP ${r.status} ${r.url}`);
      } else if (e.method === 'Runtime.exceptionThrown') {
        const d = p.exceptionDetails as { text: string; exception?: { description?: string } };
        this.problems.push(`uncaught: ${d.exception?.description ?? d.text}`);
      } else if (e.method === 'Runtime.consoleAPICalled' && p.type === 'error') {
        const a = (p.args as Array<{ value?: unknown; description?: string }>).map((x) => x.value ?? x.description);
        this.problems.push(`console.error: ${a.join(' ')}`);
      } else if (e.method === 'Log.entryAdded') {
        const entry = p.entry as { level: string; text: string; url?: string };
        if (entry.level === 'error') this.problems.push(`log: ${entry.text}${entry.url ? ` (${entry.url})` : ''}`);
      }
    });
  }

  static async open(cdp: Cdp, label: string): Promise<Tab> {
    const { browserContextId } = await cdp.send<{ browserContextId: string }>('Target.createBrowserContext');
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    for (const d of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await cdp.send(`${d}.enable`, {}, sessionId);
    const tab = new Tab(cdp, sessionId, label);
    await tab.setViewport(WIDE);
    return tab;
  }

  send<T = Record<string, unknown>>(method: string, params: object = {}) {
    return this.cdp.send<T>(method, params, this.session);
  }

  async setViewport(v: typeof WIDE) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: v.width,
      height: v.height,
      deviceScaleFactor: 1,
      mobile: v.mobile,
    });
  }

  async setDark(dark: boolean) {
    await this.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
    });
  }

  /** Runs `action` and waits for the next page load in this tab. */
  async navigation(action: () => Promise<unknown>) {
    const loaded = new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => {
        off();
        fail(new Error(`${this.label}: page did not finish loading within 15 s.`));
      }, 15_000);
      const off = this.cdp.on((e) => {
        if (e.sessionId === this.session && e.method === 'Page.loadEventFired') {
          clearTimeout(timer);
          off();
          ok();
        }
      });
    });
    this.status = '-';
    this.problems = [];
    await action();
    await loaded;
  }

  goto(url: string) {
    return this.navigation(() => this.send('Page.navigate', { url }));
  }

  /** Shows a plain page made by this script (MCP results, legacy files, terminal output). */
  async show(title: string, body: string) {
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font:16px/1.5 system-ui,sans-serif;margin:2rem 3rem;color:#1d2433;background:#f6f7f9}
      h1{font-size:1.4rem;margin:0 0 .25rem} p.sub{color:#5b6475;margin:0 0 1rem}
      pre{background:#fff;border:1px solid #d5d9e0;border-radius:6px;padding:1rem 1.25rem;white-space:pre-wrap;
      word-break:break-all;font:14px/1.45 ui-monospace,Menlo,monospace} .term{background:#11151c;color:#e6e9ef}
      mark{background:#fff1b8;padding:0 .15em}</style></head><body>${body}</body></html>`;
    await this.goto(`data:text/html;base64,${Buffer.from(doc).toString('base64')}`);
    this.status = 'local';
  }

  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send<{
      result: { value?: T };
      exceptionDetails?: { text: string; exception?: { description?: string } };
    }>('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      const why = r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text;
      throw new Error(`${this.label}: ${why} in ${expression.slice(0, 120)}`);
    }
    return r.result.value as T;
  }

  /** Clicks the element (or submits the form) and waits for the resulting page. */
  click(selector: string) {
    return this.navigation(() =>
      this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error('no element ${selector.replace(/'/g, '')}'); el.click(); })()`),
    );
  }

  fill(selector: string, value: string) {
    return this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('no element'); el.value = ${JSON.stringify(value)}; })()`);
  }

  /** Submits a hand-made POST form to `location.pathname + suffix` with the page's CSRF token, like a person who
   *  crafts the request without the button the screen hides from them. Waits for the server's answer page. */
  postForm(suffix: string, fields: Record<string, string>) {
    return this.navigation(() =>
      this.eval(`(() => { const csrf = document.querySelector('input[name=csrf]');
        if (!csrf) throw new Error('no CSRF field on ' + location.pathname + ': sign in first');
        const f = document.createElement('form'); f.method = 'post'; f.action = location.pathname + ${JSON.stringify(suffix)};
        for (const [k, v] of Object.entries({ csrf: csrf.value, ...${JSON.stringify(fields)} })) {
          const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); }
        document.body.append(f); f.submit(); })()`),
    );
  }

  async waitFor(expression: string, timeoutMs = 10_000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await this.eval<boolean>(`Boolean(${expression})`)) return;
      await sleep(200);
    }
    throw new Error(`${this.label}: timed out waiting for ${expression}`);
  }

  async shot(scene: string, step: string, expected = 200) {
    const file = `${String(++shotNo).padStart(2, '0')}-${scene}-${step}.png`;
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, file), Buffer.from(data, 'base64'));
    const page = await this.eval<string>('location.protocol === "data:" ? document.title : location.href');
    report.push({
      file,
      scene,
      page,
      status: this.status,
      expected,
      // The browser logs every non-2xx document; an expected refusal page is not a problem.
      problems: [...new Set(this.problems)].filter((p) => expected === 200 || !p.includes(`status of ${expected}`)),
    });
    console.error(
      `  ${file}  ${this.status}  ${page}${this.problems.length ? `  (${this.problems.length} problem(s))` : ''}`,
    );
    return file;
  }
}

// ---------------------------------------------------------------- helpers

async function mcpClient(url: string, token: string) {
  const client = new Client({ name: 'demo-screens', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

type ToolResult = { content?: Array<{ type: string; text?: string }>; structuredContent?: unknown; isError?: boolean };
const text = (r: ToolResult) => (r.content ?? []).map((c) => c.text ?? '').join('\n');
const call = async (client: Client, name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as ToolResult;
  if (r.isError) throw new Error(`${name} failed: ${text(r)}`);
  return r;
};
const highlight = (s: string) => esc(s).replace(/\[\[[A-Z_]+_[0-9a-f]{4,8}\]\]/g, (m) => `<mark>${m}</mark>`);

async function signIn(tab: Tab, base: string, user: string, next: string) {
  await tab.goto(`${base}/login?next=${encodeURIComponent(next)}`);
  // Dev login shows one radio card per demo person; without dev login there is a plain user id field.
  const card = `input[name="user"][value=${JSON.stringify(user)}]`;
  if (await tab.eval<boolean>(`Boolean(document.querySelector(${JSON.stringify(card)}))`))
    await tab.eval(`document.querySelector(${JSON.stringify(card)}).checked = true`);
  else await tab.fill('#user', user);
  await tab.click('form[action="/login"] button');
}

async function listen(fetchImpl: (r: Request) => Response | Promise<Response>) {
  const server = serve({ fetch: fetchImpl, port: 0, hostname: '127.0.0.1' });
  await new Promise<void>((ok) => (server.listening ? ok() : server.once('listening', () => ok())));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

// ---------------------------------------------------------------- the storyboard scenes

async function scenes(cdp: Cdp, stack: Stack, cleanups: Array<() => Promise<void>>) {
  const tabs = new Map<string, Tab>();
  /** One isolated browser context per person and surface, so cookies never mix. */
  const tab = async (who: string) => {
    if (!tabs.has(who)) tabs.set(who, await Tab.open(cdp, who));
    return tabs.get(who)!;
  };
  const { procurement: proc, payroll: pay } = stack;
  const viewer = await tab('viewer');

  // (1) Fear: the old systems, and an agent asking to change things in them.
  console.error('Scene 1: fear');
  await viewer.goto(`${proc.sapUrl}/ui`);
  await viewer.shot('fear', 'sap-mock-ui');
  const master = readFileSync(pay.files.master, 'latin1').split(/\r?\n/).filter(Boolean).slice(0, 8);
  await viewer.show(
    'Payroll master PAYMAST.DAT',
    `<h1>Payroll master PAYMAST.DAT</h1><p class="sub">COBOL copybook, fixed-length records, 1987 style. Invented test data.</p><pre>${esc(master.join('\n'))}</pre>`,
  );
  await viewer.shot('fear', 'copybook-master');

  const procClient = await mcpClient(proc.mcpUrl, proc.token);
  cleanups.push(() => procClient.close());
  const proposal = {
    infoRecord: '5300000123',
    purchasingOrganization: '1010',
    plant: '1010',
    newPrice: 12.9,
    currency: 'EUR',
    priceUnit: 100,
    validFrom: '2026-12-01',
    bridge_intent: 'Supplier mail: new price 12.90 EUR per 100 PC for RM-1000 from 1 December.',
  };
  await viewer.show(
    'Agent request',
    `<h1>The agent wants to change a price in SAP</h1><p class="sub">Tool call procurement_propose_validity as sent by the MCP client</p><pre>${esc(JSON.stringify(proposal, null, 2))}</pre>`,
  );
  await viewer.shot('fear', 'agent-request');
  const priceProposal = (await call(procClient, 'procurement_propose_validity', proposal)) as ToolResult & {
    structuredContent: { approvalId: string };
  };
  const bobProc = await tab('bob@procurement');
  await signIn(bobProc, proc.webUrl, 'bob', `/approve/${priceProposal.structuredContent.approvalId}`);
  await bobProc.shot('fear', 'procurement-approval');

  // (2) DATENSCHUTZ: the model sees placeholders, people see masks, reveals are recorded.
  console.error('Scene 2: DATENSCHUTZ');
  const payClient = await mcpClient(pay.mcpUrl, pay.token);
  cleanups.push(() => payClient.close());
  const found = (await call(payClient, 'payroll_find_employee', {
    query: 'Jane Example',
    bridge_intent: 'Jane Example sent new bank details.',
  })) as ToolResult & { structuredContent: { employees: Array<{ employee: string }> } };
  await viewer.show(
    'What the model sees',
    `<h1>What the model sees</h1><p class="sub">Result of payroll_find_employee: personal data only as session-bound placeholders</p><pre>${highlight(text(found))}</pre>`,
  );
  await viewer.shot('datenschutz', 'mcp-result-placeholders');
  const bank = (await call(payClient, 'payroll_propose_bank_change', {
    employee: found.structuredContent.employees[0]!.employee,
    newIban: DEMO_IBANS.match,
    newBic: 'TBNKXXP1XXX',
    effectiveDate: '2026-12-01',
    bridge_intent: 'Jane Example moved her salary account to a new bank.',
  })) as ToolResult & { structuredContent: { approvalId: string } };
  const payrollApproval = `/approve/${bank.structuredContent.approvalId}`;
  await viewer.show(
    'Agent proposal',
    `<h1>The agent proposes the bank change</h1><p class="sub">payroll_propose_bank_change: verification of payee, dry run, approval link</p><pre>${highlight(text(bank))}</pre>`,
  );
  await viewer.shot('datenschutz', 'mcp-proposal');

  const bob = await tab('bob@payroll');
  await signIn(bob, pay.webUrl, 'bob', payrollApproval);
  await bob.shot('datenschutz', 'approval-masked-iban');
  // Prefer the new IBAN; any masked value will do if the screen orders them differently.
  const pick = `(document.querySelector('button[data-reveal][value^="[[IBAN"]') || document.querySelector('button[data-reveal]'))`;
  if (await bob.eval<boolean>(`Boolean(${pick})`)) {
    await bob.eval(`${pick}.click()`);
    await bob.waitFor('document.querySelector("[data-revealed]")');
    await bob.shot('datenschutz', 'reveal-allowed-bob');
  } else bob.problems.push('no reveal button for bob although the payroll policy permits revealSensitive');

  const alice = await tab('alice@payroll');
  await signIn(alice, pay.webUrl, 'alice', payrollApproval);
  await alice.shot('datenschutz', 'approval-as-alice');
  // alice has no reveal button; she tries anyway with a hand-made form (same session, same CSRF token).
  const ref = await alice.eval<string>(
    `(document.querySelector('[data-masked-ref^="[[IBAN"]') || document.querySelector('[data-masked-ref^="[["]'))?.getAttribute('data-masked-ref') || ''`,
  );
  await alice.postForm('/reveal', { ref });
  await alice.shot('datenschutz', 'reveal-refused-alice', 403);

  // (3) Control: no self-approval, a second person approves, the agent applies, a document number comes back.
  console.error('Scene 3: control');
  // The screen gives alice, the requester, no approve button. She sends the approve verdict anyway; the server
  // refuses it with 403 (four-eyes rule in decideApproval), and the screenshot shows that refusal.
  await alice.goto(`${pay.webUrl}${payrollApproval}`);
  if (await alice.eval<boolean>(`Boolean(document.querySelector('button[name="verdict"][value="approve"]'))`))
    throw new Error('alice, the requester, sees an approve button on her own request. The four-eyes rule is broken.');
  await alice.postForm('', { verdict: 'approve', reason: '' });
  if (!(await alice.eval<boolean>(`document.body.innerText.includes('You cannot approve your own request')`)))
    alice.problems.push('the self-approval refusal message is missing');
  await alice.shot('control', 'self-approval-refused', 403);
  await bob.goto(`${pay.webUrl}${payrollApproval}`);
  await bob.click('button[name="verdict"][value="approve"]');
  await bob.shot('control', 'approved-by-bob');
  const applied = await call(payClient, 'payroll_apply_change', {
    approvalId: bank.structuredContent.approvalId,
    bridge_intent: 'Apply the approved bank change.',
  });
  await viewer.show(
    'Applied',
    `<h1>Applied after approval</h1><p class="sub">payroll_apply_change: one batch-input record, document number for the audit trail</p><pre>${highlight(text(applied))}</pre>`,
  );
  await viewer.shot('control', 'document-number');

  // (4) Traceability: the case in the auditor view, then a tampered copy of the chain.
  console.error('Scene 4: traceability');
  const erin = await tab('erin@payroll');
  await signIn(erin, pay.webUrl, 'erin', '/audit');
  await erin.shot('traceability', 'audit-home');
  const caseHref = await erin.eval<string>(
    `[...document.querySelectorAll('a[href^="/audit/case/"]')].map((a) => a.getAttribute('href'))[0] || ''`,
  );
  if (caseHref) {
    await erin.goto(`${pay.webUrl}${caseHref}`);
    await erin.shot('traceability', 'audit-case');
  }
  const tampered = join(stack.home, 'payroll-tampered-copy');
  cpSync(join(stack.home, 'payroll'), tampered, { recursive: true });
  for (const f of readdirSync(join(tampered, 'audit-log')))
    if (f.endsWith('.lock')) unlinkSync(join(tampered, 'audit-log', f));
  const chainFile = join(tampered, 'audit-log', 'chain.jsonl');
  const lines = readFileSync(chainFile, 'utf8').split('\n');
  const victim = lines.findIndex((l, i) => i > 0 && l.includes('"principal":"alice"'));
  lines[victim] = lines[victim]!.replace('"principal":"alice"', '"principal":"mallory"');
  writeFileSync(chainFile, lines.join('\n'));
  const tamperedEnv = BridgeEnvironment.open({ home: tampered, policies: [], approvalBaseUrl: 'http://localhost' });
  const copy = await listen(createApprovalApp({ env: tamperedEnv, devLogin: true }).fetch);
  cleanups.push(copy.close);
  const erinCopy = await tab('erin@tampered-copy');
  await signIn(erinCopy, copy.url, 'erin', '/audit');
  await erinCopy.shot('traceability', 'tampered-copy-audit');
  await erinCopy.goto(`${copy.url}/audit/line/${victim + 1}`);
  await erinCopy.shot('traceability', 'tampered-line');
  const verify = spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'packages/cli/src/bin.ts'), 'verify'], {
    cwd: ROOT,
    env: { ...process.env, BRIDGE_HOME: tampered },
    encoding: 'utf8',
  });
  const home = relative(ROOT, tampered);
  await viewer.show(
    'bridge verify',
    `<h1>bridge verify on the tampered copy</h1><p class="sub">exit code ${verify.status}</p><pre class="term">$ BRIDGE_HOME=${esc(home)} bridge verify\n${esc((verify.stdout + verify.stderr).replaceAll(ROOT + '/', ''))}</pre>`,
  );
  await viewer.shot('traceability', 'bridge-verify');

  // (5) Old systems, new life: upload a description, watch the build flow, host it, first audited call.
  console.error('Scene 5: build flow and hosted service');
  const c = stack.console.url;
  const bobC = await tab('bob@console');
  await signIn(bobC, c, 'bob', '/projects/new');
  const input = await bobC.send<{ result: { objectId: string } }>('Runtime.evaluate', {
    expression: 'document.querySelector("input[type=file]")',
  });
  await bobC.send('DOM.setFileInputFiles', {
    objectId: input.result.objectId,
    files: [join(ROOT, 'legacy', 'inforecord.edmx')],
  });
  await bobC.fill('#systemId', 'inforecord');
  await bobC.fill('#baseUrl', proc.sapUrl);
  await bobC.fill('#servicePath', SAP_SERVICE_PATH);
  await bobC.shot('hosted', 'upload-form');
  const submitAt = Date.now();
  await bobC.click('form[action="/projects"] button');
  for (const [i, at] of [150, 800, 1500, 2800].entries()) {
    await sleep(Math.max(0, at - (Date.now() - submitAt)));
    await bobC.shot('flow', `animating-${i + 1}`);
  }
  await bobC.goto(`${c}/projects/inforecord/host`);
  await bobC.click('form[action="/projects/inforecord/host/start"] button');
  await bobC.shot('hosted', 'endpoint-started');
  const aliceC = await tab('alice@console');
  await signIn(aliceC, c, 'alice', '/projects/inforecord/host');
  await aliceC.click('form[action="/projects/inforecord/tokens"] button');
  const token = await aliceC.eval<string>('document.querySelector("#issued-token").value');
  // Redact the token value in place without inline styles so the strict CSP (style-src 'self') stays clean.
  await aliceC.eval(`(() => {
    const el = document.querySelector('#issued-token');
    if (el) el.value = el.value.slice(0, 10) + '••••••••••••••••••••';
  })()`);
  await aliceC.shot('hosted', 'token-issued');
  await bobC.goto(`${c}/projects/inforecord/flow`);
  await bobC.shot('flow', 'waiting-for-first-call');
  const consoleClient = await mcpClient(`${c}/mcp/inforecord`, token);
  cleanups.push(() => consoleClient.close());
  const first = await call(consoleClient, LIST_TOOL, {
    pageSize: 3,
    bridge_intent: 'First call: current price conditions.',
  });
  await viewer.show(
    'First audited call',
    `<h1>First call through the hosted endpoint</h1><p class="sub">${LIST_TOOL}</p><pre>${highlight(text(first).slice(0, 2500))}</pre>`,
  );
  await viewer.shot('hosted', 'first-call-result');
  await bobC.waitFor('document.querySelector(\'[data-stage="first-call"][data-status="done"]\')', 10_000);
  await bobC.shot('flow', 'first-call-done');
  await bobC.goto(`${c}/projects`);
  await bobC.shot('hosted', 'projects');

  // Dark mode and a narrow pass of the key screens.
  console.error('Dark mode and narrow pass');
  await bobC.setDark(true);
  await bobC.goto(`${c}/projects/inforecord/flow`);
  await bobC.shot('dark', 'flow');
  await bob.setDark(true);
  await bob.goto(`${pay.webUrl}${payrollApproval}`);
  await bob.shot('dark', 'payroll-approval');
  await bob.setDark(false);
  await bobC.setDark(false);
  await bobC.setViewport(NARROW);
  await bobC.goto(`${c}/projects/inforecord/flow`);
  await bobC.shot('narrow', 'flow');
  await bobProc.setViewport(NARROW);
  await bobProc.goto(`${proc.webUrl}/approve/${priceProposal.structuredContent.approvalId}`);
  await bobProc.shot('narrow', 'procurement-approval');
  await erin.setViewport(NARROW);
  await erin.goto(`${pay.webUrl}/audit`);
  await erin.shot('narrow', 'audit-home');

  // Design system showcase: public and read-only, so a fresh visitor tab without sign-in.
  console.error('Design system');
  const visitor = await tab('visitor@console');
  await visitor.goto(`${c}/design-system`);
  await visitor.shot('design-system', 'dashboard-light');
  await visitor.goto(`${c}/design-system?mode=dark`);
  await visitor.shot('design-system', 'dashboard-dark');
  // A different document each time, so every navigation fires a load event (a hash-only change would not).
  await visitor.goto(`${c}/design-system#foundations`);
  await visitor.shot('design-system', 'foundations-light');
  await visitor.goto(`${c}/design-system?mode=dark#components`);
  await visitor.shot('design-system', 'components-dark');
  await visitor.setViewport(NARROW);
  await visitor.goto(`${c}/design-system?range=7d`);
  await visitor.shot('narrow', 'design-system');

  // Public landing page and guided 4-step /demo flow (desktop + narrow 390px).
  console.error('Landing and /demo flow');
  const demoVisitor = await tab('demo@console');
  await demoVisitor.goto(`${c}/`);
  await demoVisitor.shot('demo', 'landing');
  await demoVisitor.goto(`${c}/demo`);
  await demoVisitor.shot('demo', 'step1-choose');
  await demoVisitor.goto(`${c}/demo/pay-data/input`);
  await demoVisitor.shot('demo', 'step2-input');
  await demoVisitor.goto(`${c}/demo/pay-data/result`);
  await demoVisitor.click('form[action="/demo/pay-data/generate"] button');
  await demoVisitor.shot('demo', 'step3-result');
  await demoVisitor.goto(`${c}/demo/pay-data/guarded`);
  await demoVisitor.click('form[action="/demo/pay-data/run"] button');
  await demoVisitor.shot('demo', 'step4-guarded');
  await demoVisitor.setViewport(NARROW);
  await demoVisitor.goto(`${c}/demo/pay-data/guarded`);
  await demoVisitor.shot('narrow', 'demo-guarded');
}

function writeReport(chromeVersion: string) {
  const bad = report.filter((r) => r.problems.length || (typeof r.status === 'number' && r.status !== r.expected));
  const rows = report.map(
    (r) =>
      `| ${r.file} | ${r.scene} | ${r.page.replace(/^http:\/\/localhost:\d+/, '')} | ${r.status}${r.expected !== 200 ? ` (expected ${r.expected})` : ''} | ${r.problems.length ? r.problems.map((p) => p.replace(/\|/g, '\\|').replace(/http:\/\/localhost:\d+/g, '')).join('<br>') : 'none'} |`,
  );
  const md = [
    '# Demo screens: browser click-through report',
    '',
    `Generated by \`pnpm demo:screens\` (scripts/demo-screens.ts) with ${chromeVersion}, viewport 1440x900 unless the`,
    'scene says narrow (390x844). Ports are free ports of a temporary demo stack, so the page column shows paths only.',
    'All data is invented test data.',
    '',
    `Screens: ${report.length}. Screens with problems or an unexpected status: ${bad.length}.`,
    '',
    '| Screenshot | Scene | Page | HTTP status | Console errors, exceptions, failed requests |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'report.md'), md);
  return bad.length;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) if (f.endsWith('.png')) unlinkSync(join(OUT, f));
  const tmp = join(ROOT, '.bridge', 'tmp');
  mkdirSync(tmp, { recursive: true });
  const userDataDir = mkdtempSync(join(tmp, 'chrome-'));
  const cleanups: Array<() => Promise<void>> = [];
  let stack: Stack | undefined;
  let chrome: ChildProcess | undefined;
  try {
    stack = await startStack({
      ports: { sap: 0, procurementWeb: 0, procurementMcp: 0, payeeCheck: 0, payrollWeb: 0, payrollMcp: 0, console: 0 },
    });
    console.error(`Demo stack up (state in ${relative(ROOT, stack.home)}). Launching Chrome ...`);
    const launched = await launchChrome(userDataDir);
    chrome = launched.child;
    const cdp = await Cdp.connect(launched.wsUrl);
    cleanups.push(async () => cdp.close());
    const { product } = await cdp.send<{ product: string }>('Browser.getVersion');
    await scenes(cdp, stack, cleanups);
    const bad = writeReport(product);
    console.error(`${report.length} screenshots and report.md in ${relative(ROOT, OUT)}; ${bad} with problems.`);
    return bad ? 1 : 0;
  } catch (e) {
    console.error(`demo:screens failed: ${(e as Error).message}`);
    if (report.length) writeReport('Chrome (run aborted)');
    return 2;
  } finally {
    while (cleanups.length) await cleanups.pop()!().catch(() => {});
    await stopChrome(chrome);
    await stack?.close().catch((e: Error) => console.error(`Could not stop the demo stack cleanly: ${e.message}`));
    removeProfile(userDataDir);
  }
}

/** Kills Chrome and waits (up to 5 s) until it has exited, so it no longer writes into its profile folder. */
async function stopChrome(chrome: ChildProcess | undefined) {
  if (!chrome || chrome.exitCode !== null || chrome.signalCode !== null) return;
  const exited = new Promise<void>((ok) => chrome.once('exit', () => ok()));
  chrome.kill();
  await Promise.race([exited, sleep(5_000)]);
}

/** Removes the temporary Chrome profile. A failure here only leaves a temp folder behind; it never hides the result. */
function removeProfile(dir: string) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (e) {
    console.error(
      `Could not remove the temporary Chrome profile ${relative(ROOT, dir)} (${(e as Error).message}). It holds no demo data; delete it by hand.`,
    );
  }
}

process.exitCode = await main();
