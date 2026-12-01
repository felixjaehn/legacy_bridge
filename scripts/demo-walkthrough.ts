/**
 * Demo walkthrough without a browser: starts `bridge web` with demo mode in this process (127.0.0.1, free port,
 * temporary BRIDGE_HOME) and walks the judge path like a browser does, cookies and CSRF tokens included:
 *
 *   GET /  ->  "Try the demo"  ->  /demo  ->  choose an example  ->  input  ->  result  ->  POST generate  ->
 *   guarded  ->  POST run  ->  the guarded timeline  ->  POST reset   (for both examples)
 *
 * On every page it checks the status code, the expected headings and text, that every same-origin link, image,
 * stylesheet, script and form action resolves (no 404, no 5xx; in-page anchors point at an existing id) and that
 * every asset answers 200 with the right content type. It also crawls the other public pages (/, /login,
 * /design-system). Prints a readable transcript; exits 1 when it finds a problem.
 *
 *   pnpm demo:walkthrough      (or: node --import tsx scripts/demo-walkthrough.ts)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startWeb } from '../packages/cli/src/web.ts';
import { all, parseHtml, textContent, type HtmlNode } from '../packages/ui-kit/src/a11y.ts';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EXAMPLES_MODULE = join(ROOT, 'scripts', 'demo-examples.ts');

export interface WalkthroughResult {
  /** One line per step, readable on its own. */
  transcript: string[];
  /** Everything that is wrong; empty when the walk passed. */
  problems: string[];
  /** Pages, links and assets checked. */
  checked: { pages: number; links: number; assets: number; forms: number };
}

interface Page {
  url: string;
  status: number;
  type: string;
  html: string;
  doc: HtmlNode;
  text: string;
}

/** Content types a browser needs for each asset kind. */
const ASSET_TYPES: Array<[RegExp, RegExp]> = [
  [/\.css(\?|$)/, /^text\/css\b/],
  [/\.m?js(\?|$)/, /^(text|application)\/javascript\b/],
  [/\.jpe?g(\?|$)/, /^image\/jpeg\b/],
  [/\.png(\?|$)/, /^image\/png\b/],
  [/\.svg(\?|$)/, /^image\/svg\+xml\b/],
  [/\.ico(\?|$)/, /^image\/(x-icon|vnd\.microsoft\.icon)\b/],
];

/** A minimal browser: one cookie jar (with cookie paths), manual redirects, Origin on POST. */
class Browser {
  private readonly jar = new Map<string, { value: string; path: string }>();
  constructor(readonly base: string) {}

  private cookieHeader(url: URL): string {
    return [...this.jar]
      .filter(
        ([, c]) =>
          url.pathname === c.path ||
          url.pathname.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`) ||
          c.path === '/',
      )
      .map(([k, c]) => `${k}=${c.value}`)
      .join('; ');
  }

  private store(res: Response): void {
    for (const raw of res.headers.getSetCookie()) {
      const [pair, ...attrs] = raw.split(';');
      const eq = pair!.indexOf('=');
      const name = pair!.slice(0, eq).trim();
      const value = pair!.slice(eq + 1).trim();
      const path =
        attrs
          .map((a) => a.trim())
          .find((a) => /^path=/i.test(a))
          ?.slice(5) || '/';
      const expired = attrs.some((a) => /^max-age=0$/i.test(a.trim())) || value === '';
      if (expired) this.jar.delete(name);
      else this.jar.set(name, { value, path });
    }
  }

  cookieNames(): string[] {
    return [...this.jar.keys()];
  }

  /** One request without following redirects. */
  async raw(path: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(path, this.base);
    const headers = new Headers(init.headers);
    const cookie = this.cookieHeader(url);
    if (cookie) headers.set('cookie', cookie);
    const res = await fetch(url, { ...init, headers, redirect: 'manual' });
    this.store(res);
    return res;
  }

  /** GET or POST and follow redirects like a browser (303 and 302 become GET). Returns the final page. */
  async go(path: string, init: RequestInit = {}, hops: string[] = []): Promise<Page & { hops: string[] }> {
    const res = await this.raw(path, init);
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const next = new URL(res.headers.get('location')!, new URL(path, this.base)).toString();
      await res.arrayBuffer();
      if (hops.length > 5) throw new Error(`Too many redirects from ${path}.`);
      return this.go(next, {}, [...hops, `${res.status} -> ${new URL(next).pathname}${new URL(next).hash}`]);
    }
    const type = res.headers.get('content-type') ?? '';
    const html = await res.text();
    const doc = parseHtml(type.includes('html') ? html : '');
    return {
      url: new URL(path, this.base).toString(),
      status: res.status,
      type,
      html,
      doc,
      text: textContent(doc),
      hops,
    };
  }

  /** Submits a form of `page` as a browser would: its hidden inputs, its action, Origin of this site. */
  async submit(page: Page, form: HtmlNode) {
    const action = new URL(form.attrs.action || page.url, page.url);
    const body = new URLSearchParams();
    for (const input of all(form, (e) => e.tag === 'input' && !!e.attrs.name))
      body.append(input.attrs.name!, input.attrs.value ?? '');
    return this.go(action.toString(), {
      method: (form.attrs.method || 'get').toUpperCase(),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: new URL(this.base).origin,
        referer: page.url,
      },
      body,
    });
  }
}

export async function walkthrough(
  o: { log?: (line: string) => void; baseUrl?: string; publicDemo?: boolean } = {},
): Promise<WalkthroughResult> {
  const transcript: string[] = [];
  const problems: string[] = [];
  const checked = { pages: 0, links: 0, assets: 0, forms: 0 };
  const say = (line: string) => {
    transcript.push(line);
    o.log?.(line);
  };
  const fail = (line: string) => {
    problems.push(line);
    say(`  ✖ ${line}`);
  };
  const expect = (ok: boolean, what: string) => (ok ? undefined : fail(what));

  const external = o.baseUrl ?? process.env.WALKTHROUGH_URL;
  const publicDemo = o.publicDemo ?? false;
  let home: string | undefined;
  let before: string | undefined;
  let web: { port: number; close: () => Promise<void> } | undefined;
  let base: string;
  if (external) {
    base = external.replace(/\/+$/, '');
  } else {
    home = mkdtempSync(join(tmpdir(), 'bridge-walkthrough-'));
    before = process.env.BRIDGE_HOME;
    process.env.BRIDGE_HOME = home;
    const quiet = { out: () => {}, err: () => {} };
    web = await startWeb(
      publicDemo ? ['--port', '0', '--public-demo'] : ['--port', '0', '--demo', EXAMPLES_MODULE],
      quiet,
    );
    base = `http://localhost:${web.port}`;
  }
  const browser = new Browser(base);
  const resolved = new Map<string, number>();

  /** Status of a same-origin GET, cached; checks the content type of assets. */
  const probe = async (target: URL, from: string, kind: 'link' | 'asset') => {
    const key = `${target.pathname}${target.search}`;
    if (!resolved.has(key)) {
      const res = await browser.raw(key);
      const type = res.headers.get('content-type') ?? '';
      await res.arrayBuffer();
      resolved.set(key, res.status);
      if (kind === 'asset') {
        checked.assets++;
        const rule = ASSET_TYPES.find(([re]) => re.test(target.pathname));
        if (res.status !== 200) fail(`asset ${key} (on ${from}) answered ${res.status}`);
        else if (rule && !rule[1].test(type)) fail(`asset ${key} (on ${from}) has content type "${type}"`);
      }
    }
    const status = resolved.get(key)!;
    if (kind === 'link') {
      checked.links++;
      if (status === 404 || status >= 500) fail(`link ${key} (on ${from}) answered ${status}`);
    }
  };

  /** Checks a page: status, html, every link, asset, anchor and form action. */
  const check = async (page: Page, label: string, expectStatus = 200) => {
    checked.pages++;
    const path = new URL(page.url).pathname + new URL(page.url).search;
    expect(page.status === expectStatus, `${label}: ${path} answered ${page.status}, expected ${expectStatus}`);
    expect(page.type.startsWith('text/html'), `${label}: ${path} is "${page.type}", not HTML`);
    const ids = new Set(all(page.doc, (e) => !!e.attrs.id).map((e) => e.attrs.id!));
    const refs: Array<{ url: string; kind: 'link' | 'asset' }> = [];
    for (const a of all(page.doc, (e) => e.tag === 'a' && e.attrs.href !== undefined))
      refs.push({ url: a.attrs.href!, kind: 'link' });
    for (const l of all(page.doc, (e) => e.tag === 'link' && !!e.attrs.href))
      refs.push({ url: l.attrs.href!, kind: /stylesheet|icon|preload/.test(l.attrs.rel ?? '') ? 'asset' : 'link' });
    for (const s of all(page.doc, (e) => e.tag === 'script' && !!e.attrs.src))
      refs.push({ url: s.attrs.src!, kind: 'asset' });
    for (const img of all(
      page.doc,
      (e) => (e.tag === 'img' || e.tag === 'source') && !!(e.attrs.src || e.attrs.srcset),
    )) {
      if (img.attrs.src) refs.push({ url: img.attrs.src, kind: 'asset' });
      for (const part of (img.attrs.srcset ?? '')
        .split(',')
        .map((p) => p.trim().split(/\s+/)[0])
        .filter(Boolean))
        refs.push({ url: part!, kind: 'asset' });
    }
    for (const r of refs) {
      if (r.url.startsWith('#')) {
        if (r.url.length > 1)
          expect(ids.has(r.url.slice(1)), `${label}: in-page link ${r.url} has no element with that id`);
        checked.links++;
        continue;
      }
      const target = new URL(r.url, page.url);
      if (target.origin !== new URL(base).origin) {
        if (r.kind === 'asset') fail(`${label}: asset from another origin: ${r.url}`);
        continue; // external links are not fetched (offline)
      }
      await probe(target, path, r.kind);
    }
    for (const form of all(page.doc, (e) => e.tag === 'form')) {
      checked.forms++;
      const target = new URL(form.attrs.action || page.url, page.url);
      const method = (form.attrs.method || 'get').toLowerCase();
      if (method === 'get') await probe(target, path, 'link');
      else {
        expect(
          all(form, (e) => e.tag === 'input' && e.attrs.name === 'csrf' && !!e.attrs.value).length === 1 ||
            target.pathname === '/login',
          `${label}: POST form ${target.pathname} has no CSRF field`,
        );
        // A POST without its token must be refused, never 404 or 405 (the route exists) and never 5xx.
        const key = `POST ${target.pathname}`;
        if (!resolved.has(key)) {
          const res = await fetch(target, { method: 'POST', redirect: 'manual' });
          await res.arrayBuffer();
          resolved.set(key, res.status);
        }
        const st = resolved.get(key)!;
        expect(st !== 404 && st !== 405 && st < 500, `${label}: POST form action ${target.pathname} answered ${st}`);
      }
    }
  };
  const headingsOf = (page: Page, tag: string) => all(page.doc, (e) => e.tag === tag).map((e) => textContent(e));
  const has = (page: Page, label: string, ...texts: string[]) => {
    for (const t of texts) expect(page.text.includes(t), `${label}: the page does not say "${t}"`);
  };

  try {
    say(
      `Demo walkthrough against ${base} (${publicDemo ? 'public-demo mode' : 'bridge web with demo mode'}${external ? ', external server' : ', temporary BRIDGE_HOME'})`,
    );

    if (publicDemo) {
      const hz = await browser.raw('/healthz');
      const hzBody = await hz.text();
      say(`GET /healthz -> ${hz.status} ${hzBody}`);
      expect(hz.status === 200, `/healthz answered ${hz.status}, expected 200`);
      expect(hzBody.includes('"ok":true'), `/healthz body was ${hzBody}`);
    }

    // 1. Landing page and the "Try the demo" link.
    const landing = await browser.go('/');
    say(`GET / -> ${landing.status} "${headingsOf(landing, 'h1')[0] ?? ''}"`);
    await check(landing, 'landing page');
    const tryDemo = all(landing.doc, (e) => e.tag === 'a' && textContent(e) === 'Try the demo')[0];
    expect(tryDemo?.attrs.href === '/demo', 'landing page: no "Try the demo" link to /demo');
    say(`  found "Try the demo" -> ${tryDemo?.attrs.href ?? '(missing)'}`);

    // 2. Demo start: one card per example.
    const choose = await browser.go(tryDemo?.attrs.href ?? '/demo');
    say(
      `GET /demo -> ${choose.status} "${headingsOf(choose, 'h1')[0] ?? ''}"; demo cookie: ${browser.cookieNames().find((n) => n.startsWith('bridge_demo_session')) ?? '(none)'}`,
    );
    await check(choose, 'step 1');
    has(choose, 'step 1', 'Step 1 of 4', 'Choose an example', 'invented test data');
    const starts = all(choose.doc, (e) => e.tag === 'a' && /^\/demo\/[a-z0-9-]+\/input$/.test(e.attrs.href ?? ''));
    expect(starts.length === 2, `step 1: expected 2 example links, found ${starts.length}`);

    for (const start of starts) {
      const id = start.attrs.href!.split('/')[2]!;
      say(`\nExample "${id}": click "${textContent(start)}"`);

      const input = await browser.go(start.attrs.href!);
      say(
        `GET ${new URL(input.url).pathname} -> ${input.status} "${headingsOf(input, 'h1')[0] ?? ''}"; inputs: ${headingsOf(input, 'h2').join(' | ')}`,
      );
      await check(input, `${id} step 2`);
      has(input, `${id} step 2`, 'Step 2 of 4', 'What you start with');
      expect(all(input.doc, (e) => e.tag === 'pre').length >= 1, `${id} step 2: no description excerpt`);
      const next2 = all(input.doc, (e) => e.tag === 'a' && textContent(e) === 'Next: generate')[0];
      expect(
        next2?.attrs.href === `/demo/${id}/result`,
        `${id} step 2: "Next: generate" does not lead to the result page`,
      );

      const result = await browser.go(next2?.attrs.href ?? `/demo/${id}/result`);
      say(`GET ${new URL(result.url).pathname} -> ${result.status} "${headingsOf(result, 'h1')[0] ?? ''}"`);
      await check(result, `${id} step 3`);
      has(result, `${id} step 3`, 'Step 3 of 4', 'What you get');
      const genForm = all(result.doc, (e) => e.tag === 'form' && e.attrs.action === `/demo/${id}/generate`)[0];
      expect(!!genForm, `${id} step 3: no Generate form`);
      if (!genForm) continue;
      const t0 = Date.now();
      const generated = await browser.submit(result, genForm);
      say(
        `POST /demo/${id}/generate -> ${generated.hops.join(', ') || generated.status} -> ${generated.status} in ${Date.now() - t0} ms`,
      );
      await check(generated, `${id} step 3 after Generate`);
      const toolsTitle = headingsOf(generated, 'h2').find((h) => /MCP tools in/.test(h));
      expect(!!toolsTitle, `${id} step 3: no "MCP tools in … generated server" heading after Generate`);
      expect(
        generated.hops.some((h) => h.endsWith('#tools-title')),
        `${id} step 3: Generate did not redirect to #tools-title`,
      );
      has(generated, `${id} step 3 after Generate`, 'Personal fields (data map)', 'Client config', 'Generate again');
      const classes = all(generated.doc, (e) => e.tag === 'tr' && !!e.attrs['data-class']).map(
        (e) => e.attrs['data-class'],
      );
      say(
        `  ${toolsTitle ?? '(no tools heading)'}: ${['read', 'write', 'critical'].map((c) => `${classes.filter((x) => x === c).length} ${c}`).join(', ')}`,
      );

      const next3 = all(generated.doc, (e) => e.tag === 'a' && textContent(e) === 'Next: see it guarded')[0];
      expect(
        next3?.attrs.href === `/demo/${id}/guarded`,
        `${id} step 3: "Next: see it guarded" does not lead to step 4`,
      );
      const guarded = await browser.go(next3?.attrs.href ?? `/demo/${id}/guarded`);
      say(`GET ${new URL(guarded.url).pathname} -> ${guarded.status} "${headingsOf(guarded, 'h1')[0] ?? ''}"`);
      await check(guarded, `${id} step 4`);
      has(guarded, `${id} step 4`, 'Step 4 of 4', 'See it guarded', 'Run the guarded call');
      const runForm = all(guarded.doc, (e) => e.tag === 'form' && e.attrs.action === `/demo/${id}/run`)[0];
      expect(!!runForm, `${id} step 4: no Run form`);
      if (!runForm) continue;
      const t1 = Date.now();
      const ran = await browser.submit(guarded, runForm);
      say(`POST /demo/${id}/run -> ${ran.hops.join(', ') || ran.status} -> ${ran.status} in ${Date.now() - t1} ms`);
      await check(ran, `${id} step 4 after Run`);
      expect(
        ran.hops.some((h) => h.endsWith('#timeline-title')),
        `${id} step 4: Run did not redirect to #timeline-title`,
      );
      has(ran, `${id} step 4 after Run`, 'What happened', 'Audit log entries of the approved write', 'Run again');
      const events = all(ran.doc, (e) => e.tag === 'li' && (e.attrs.class ?? '').split(/\s+/).includes('demo-event'));
      const kinds = events.map((e) => e.attrs['data-kind']);
      expect(
        kinds.join(',') === 'read,write,early,self,approve,commit,audit',
        `${id} step 4: timeline steps are "${kinds.join(',')}", expected read,write,early,self,approve,commit,audit`,
      );
      for (const e of events) {
        const title = all(e, (x) => x.tag === 'h3').map(textContent)[0] ?? '';
        const outcome =
          all(e, (x) => x.tag === 'span' && /demo-outcome\b/.test(x.attrs.class ?? '')).map(textContent)[0] ?? '';
        expect(e.attrs['data-ok'] === 'true', `${id} step 4: timeline step "${title}" is not ok (${outcome})`);
        say(`  ${e.attrs['data-kind']!.padEnd(7)} ${title} -> ${outcome}`);
      }
      const placeholders = [...new Set(ran.text.match(/\[\[[A-Z][A-Z0-9]{1,15}_[0-9a-f]{4,8}\]\]/g) ?? [])];
      say(
        `  placeholders the model saw: ${placeholders.length ? placeholders.slice(0, 4).join(' ') + (placeholders.length > 4 ? ' …' : '') : 'none'}`,
      );
      const auditRows = all(ran.doc, (e) => e.tag === 'tbody')
        .slice(-1)
        .flatMap((b) => all(b, (e) => e.tag === 'tr'));
      say(
        `  audit log rows of the approved write: ${auditRows.length}; ${ran.text.includes('Chain intact') ? 'chain intact' : 'chain NOT intact'}`,
      );
      expect(ran.text.includes('Chain intact'), `${id} step 4: the chain check does not say "Chain intact"`);
      expect(auditRows.length >= 3, `${id} step 4: fewer than 3 audit rows for the approved write`);

      // Step links of the stepper on step 4 (Example, Input, Result) all resolve: covered by check().
      const resetForm = all(ran.doc, (e) => e.tag === 'form' && e.attrs.action === '/demo/reset')[0];
      expect(!!resetForm, `${id} step 4: no Reset demo form`);
      if (!resetForm) continue;
      const reset = await browser.submit(ran, resetForm);
      say(
        `POST /demo/reset -> ${reset.hops.join(', ') || reset.status} -> ${reset.status} "${headingsOf(reset, 'h1')[0] ?? ''}"`,
      );
      await check(reset, `${id} after Reset`);
      const after = await browser.go(`/demo/${id}/result`);
      expect(
        !after.text.includes('Generate again') && after.text.includes('Generate'),
        `${id}: after Reset the result page still shows generated tools`,
      );
      say(
        `  after reset: /demo/${id}/result shows ${after.text.includes('Generate again') ? 'old results' : 'a fresh Generate button'}`,
      );
    }

    // 3. The other public pages (or blocked routes in public-demo mode).
    if (publicDemo) {
      say('\nBlocked routes in public-demo mode');
      for (const path of ['/login', '/approvals', '/audit', '/design-system', '/projects', '/assistant']) {
        const res = await browser.raw(path);
        await res.arrayBuffer();
        say(`GET ${path} -> ${res.status}`);
        expect(res.status === 404, `public-demo: ${path} answered ${res.status}, expected 404`);
      }
    } else {
      say('\nOther public pages');
      for (const path of ['/login', '/design-system']) {
        const p = await browser.go(path);
        say(`GET ${path} -> ${p.status} "${headingsOf(p, 'h1')[0] ?? ''}"`);
        await check(p, path);
      }
    }
    const missing = await browser.go('/demo/no-such-example/input');
    say(`GET /demo/no-such-example/input -> ${missing.status} "${headingsOf(missing, 'h1')[0] ?? ''}"`);
    await check(missing, 'unknown example', 404);
  } finally {
    if (web) await web.close();
    if (home) {
      if (before === undefined) delete process.env.BRIDGE_HOME;
      else process.env.BRIDGE_HOME = before;
      rmSync(home, { recursive: true, force: true });
    }
  }
  say(
    `\n${problems.length ? `✖ ${problems.length} problem(s)` : '✔ walkthrough passed'}: ${checked.pages} pages, ${checked.links} links, ${checked.assets} assets, ${checked.forms} forms checked`,
  );
  return { transcript, problems, checked };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const publicDemo = process.argv.includes('--public-demo');
  walkthrough({ publicDemo, log: (l) => console.log(l) }).then(
    (r) => {
      process.exitCode = r.problems.length ? 1 : 0;
    },
    (e: unknown) => {
      console.error(`The walkthrough stopped: ${e instanceof Error ? e.message : String(e)}`);
      process.exitCode = 1;
    },
  );
}
