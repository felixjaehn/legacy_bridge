import { readFileSync } from 'node:fs';
import type { Entry } from '@necro/book-of-the-dead';
import { all, checkHtml, parseHtml, textContent } from '@necro/ui-kit';
import { describe, expect, it } from 'vitest';
import { makeIban } from '../../pii-guard/test/fixtures.ts';
import {
  BASE,
  REVEAL_POLICY,
  alice,
  decide,
  getPage,
  login,
  postForm,
  recordingTarget,
  requestApproval,
  setup,
  type App,
} from './helpers.ts';

/** Invented account data (valid checksums, no real person or bank). */
const IBAN = makeIban('DE', '370400440532013000');
const NEW_IBAN = makeIban('DE', '120300001234567890');
const EMAIL = 'grave.digger@crypt.example';
const compact = (s: string) => s.replace(/\s+/g, '');

type Env = ReturnType<typeof setup>['env'];

/** What the agent holds after reading a supplier record: placeholders, never the clear values. */
function agentPlaceholders(env: Env) {
  const s = env.piiGuard.session(alice.id);
  const r = s.pseudonymise(
    { Iban: IBAN, Contact: EMAIL },
    {
      sensitivity: { Iban: 'personal', Contact: 'personal' },
      categories: { Iban: 'bank-account', Contact: 'contact' },
    },
  );
  return r.data;
}

async function ibanCase(o: { reveal?: boolean; revealRateLimit?: { burst: number; perMinute: number } } = {}) {
  const s = setup(
    o.revealRateLimit ? { revealRateLimit: o.revealRateLimit } : {},
    o.reveal ? { policies: [REVEAL_POLICY] } : {},
  );
  const rec = recordingTarget();
  const ph = agentPlaceholders(s.env);
  const id = await requestApproval(
    s.env,
    rec.target,
    { message: 'change bank account', Iban: ph.Iban },
    {
      intent: `Supplier asked to change the account; contact ${ph.Contact}.`,
      sensitivity: { Iban: 'personal' },
    },
  );
  return { ...s, ...rec, id, ph };
}

const chain = (env: Env) => readFileSync(env.book.file, 'utf8');
const events = (env: Env, type: string) =>
  chain(env)
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Entry)
    .filter((e) => e.kind === 'event' && e.data?.type === type);

function reveal(app: App, who: { cookie: string; csrf: string }, id: string, ref: unknown, headers = {}) {
  return app.request(`${BASE}/api/approvals/${id}/reveal`, {
    method: 'POST',
    headers: {
      cookie: who.cookie,
      origin: BASE,
      'x-csrf-token': who.csrf,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ ref }),
  });
}

/** Neither the chain nor the approval files may ever contain a clear value. */
function expectNoClearValues(env: Env, values: string[]) {
  const book = chain(env);
  const approvals = env.approvals
    .list()
    .map((a) => JSON.stringify(a))
    .join('\n');
  for (const v of values) {
    expect(book).not.toContain(v);
    expect(compact(book)).not.toContain(compact(v));
    expect(approvals).not.toContain(v);
  }
}

describe('approval screen – masked sensitive values (FEAT-004)', () => {
  it('shows the IBAN placeholder as "DE89 **** **** **** 3000" with its category and no clear IBAN in the HTML', async () => {
    const { app, id } = await ibanCase();
    const bob = await login(app, 'bob');
    const { status, html } = await getPage(app, bob, `/approve/${id}`);
    expect(status).toBe(200);
    expect(html).toContain('DE89 **** **** **** 3000');
    expect(html).toContain('(IBAN, masked)');
    expect(html).not.toContain(IBAN);
    expect(compact(html)).not.toContain(IBAN);
    // The placeholder in the agent statement is masked too (e-mail: first character and domain).
    expect(html).toContain('g***@crypt.example');
    expect(html).not.toContain(EMAIL);
    // The JSON API shows the same masked view.
    const api = await (await app.request(`${BASE}/api/approvals/${id}`, { headers: { cookie: bob.cookie } })).text();
    expect(api).toContain('DE89 **** **** **** 3000');
    expect(api).not.toContain(IBAN);
  });

  it('offers no reveal without a Cedar permit; a reveal attempt is refused with 403 and recorded', async () => {
    const { env, app, id, ph } = await ibanCase();
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(html).not.toContain('data-reveal');
    expect(html).toContain('You are not permitted to reveal them');

    const r = await reveal(app, bob, id, ph.Iban);
    expect(r.status).toBe(403);
    const body = (await r.json()) as { error: string; value?: string };
    expect(body.value).toBeUndefined();
    expect(body.error).toMatch(/revealSensitive/);
    const denied = events(env, 'pii-reveal-denied');
    expect(denied).toHaveLength(1);
    expect(denied[0]).toMatchObject({
      principal: 'bob',
      tool: 'echo_store_message',
      decision: { effect: 'deny' },
      data: { approvalId: id, field: 'params.Iban', category: 'IBAN', placeholder: ph.Iban, by: 'bob' },
    });
    expect(denied[0]!.decision!.reason).toMatch(/default deny/);
    expect(events(env, 'pii-revealed')).toHaveLength(0);
    expectNoClearValues(env, [IBAN, EMAIL]);
  });

  it('with a permit it returns the clear value and records who, when and which field, never the value', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(all(parseHtml(html), (e) => e.tag === 'button' && 'data-reveal' in e.attrs).map(textContent)).toContain(
      'Reveal Iban',
    );
    expect(html).not.toContain(IBAN);

    const r = await reveal(app, bob, id, ph.Iban);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { value: string; label: string; field: string; notice: string };
    expect(body).toMatchObject({ value: IBAN, label: 'IBAN', field: 'params.Iban' });
    expect(body.notice).toMatch(/recorded in the Book of the Dead/);
    expect(r.headers.get('cache-control')).toBe('no-store');

    const revealed = events(env, 'pii-revealed');
    expect(revealed).toHaveLength(1);
    expect(revealed[0]).toMatchObject({
      principal: 'bob',
      decision: { effect: 'allow', policies: ['approvers-reveal'] },
      data: { approvalId: id, field: 'params.Iban', category: 'IBAN', placeholder: ph.Iban, by: 'bob' },
    });
    expect(Date.parse(revealed[0]!.ts)).toBeGreaterThan(0);
    expectNoClearValues(env, [IBAN, EMAIL]);
    expect(env.book.verify().ok).toBe(true);
  });

  it('reveals in place without JavaScript through the form and keeps the page accessible', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    const before = await getPage(app, bob, `/approve/${id}`);
    expect(checkHtml(before.html)).toEqual([]);
    const button = all(parseHtml(before.html), (e) => e.tag === 'button' && 'data-reveal' in e.attrs)[0]!;
    expect(button.attrs).toMatchObject({ type: 'submit', form: 'reveal-form', name: 'ref', value: ph.Iban });

    const res = await app.request(`${BASE}/approve/${id}/reveal`, {
      method: 'POST',
      headers: { cookie: bob.cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: bob.csrf, ref: ph.Iban }),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(IBAN);
    expect(html).toContain('(IBAN, revealed, recorded)');
    expect(checkHtml(html)).toEqual([]);
    expect(events(env, 'pii-revealed')).toHaveLength(1);
    // The next plain page view is masked again.
    expect((await getPage(app, bob, `/approve/${id}`)).html).not.toContain(IBAN);
  });

  it('refuses a reveal without session, CSRF token or same origin (nothing revealed)', async () => {
    const { app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    const anon = await app.request(`${BASE}/api/approvals/${id}/reveal`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ ref: ph.Iban }),
    });
    expect(anon.status).toBe(401);
    const noCsrf = await reveal(app, bob, id, ph.Iban, { 'x-csrf-token': 'wrong' });
    expect(noCsrf.status).toBe(403);
    expect(await noCsrf.text()).not.toContain(IBAN);
    const foreign = await reveal(app, bob, id, ph.Iban, { origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    const form = await app.request(`${BASE}/approve/${id}/reveal`, {
      method: 'POST',
      headers: { cookie: bob.cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ref: ph.Iban }),
    });
    expect(form.status).toBe(403);
    expect(await form.text()).not.toContain(IBAN);
  });

  it('fail-closed: when the Book of the Dead cannot record the reveal, the value is not returned', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    env.book.addFilter(() => {
      throw new Error('disk full');
    });
    const r = await reveal(app, bob, id, ph.Iban);
    expect(r.status).toBe(503);
    const text = await r.text();
    expect(text).not.toContain(IBAN);
    expect(text).toMatch(/No entry, no reveal/);
    expect(events(env, 'pii-revealed')).toHaveLength(0);
  });

  it('refuses references that are not part of the approval, rate-limits reveals and honours the kill switch', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true, revealRateLimit: { burst: 2, perMinute: 0.001 } });
    const bob = await login(app, 'bob');
    expect((await reveal(app, bob, id, 'not a reference')).status).toBe(400);
    const other = env.piiGuard.session(alice.id).pseudonymiseValue('somebody else', 'PERSON');
    const notHere = await reveal(app, bob, id, other);
    expect(notHere.status).toBe(404);
    expect(((await notHere.json()) as { error: string }).error).toMatch(/not part of approval/);
    expect((await reveal(app, bob, id, ph.Iban)).status).toBe(200);
    const limited = await reveal(app, bob, id, ph.Iban);
    expect(limited.status).toBe(429);
    const denied = events(env, 'pii-reveal-denied');
    expect(denied.map((e) => e.decision?.policies)).toEqual([[], ['rate-limit']]);

    const { env: env2, app: app2, id: id2, ph: ph2 } = await ibanCase({ reveal: true });
    env2.killSwitch.exorcise('echo_store_message');
    const carol = await login(app2, 'carol');
    expect((await reveal(app2, carol, id2, ph2.Iban)).status).toBe(403);
    expect(events(env2, 'pii-reveal-denied')[0]!.decision!.policies).toContain('base-kill-switch-tool');
  });

  it('a value of an erased data subject cannot be revealed (410) and the chain stays verifiable', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    const found = env.piiGuard.lookup(env.approvals.get(id)!.piiSession!, ph.Iban);
    if (found.status !== 'ok') throw new Error('the placeholder should be known');
    env.piiGuard.shred(found.record.subject);
    const r = await reveal(app, bob, id, ph.Iban);
    expect(r.status).toBe(410);
    expect(((await r.json()) as { error: string }).error).toMatch(/erased/);
    expect(env.book.verify().ok).toBe(true);
  });

  it('a sensitive correction is stored as a placeholder: "agent proposed X, human set Y" without clear values', async () => {
    const { env, app, id, ph, invoked, target } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    const input = all(parseHtml(html), (e) => e.tag === 'input' && e.attrs.name === 'approved.Iban')[0]!;
    expect(input.attrs.value).toBe('');
    expect(checkHtml(html)).toEqual([]);

    const res = await postForm(app, bob, id, {
      verdict: 'approve',
      'approved.Iban': NEW_IBAN,
      'approved.message': 'change bank account',
    });
    expect(res.status).toBe(303);
    const a = env.approvals.get(id)!;
    const corrected = a.approvedParams!.Iban as string;
    expect(corrected).toMatch(/^\[\[IBAN_[0-9a-f]{4,8}\]\]$/);
    expect(corrected).not.toBe(ph.Iban);
    expect(a.corrections).toEqual([{ field: 'Iban', proposed: ph.Iban, approved: corrected }]);
    expect(chain(env)).toContain(`Iban: agent proposed \\"${ph.Iban}\\", human set \\"${corrected}\\"`);
    expectNoClearValues(env, [IBAN, NEW_IBAN, EMAIL]);

    // The decided page shows both masked; revealing the correction is recorded with its own placeholder.
    const after = await getPage(app, bob, `/approve/${id}`);
    expect(after.html).toContain('DE89 **** **** **** 3000');
    expect(after.html).toMatch(
      /human set\s*<code data-masked-ref="\[\[IBAN_[0-9a-f]+\]\]">DE\d\d \*{4} \*{4} \*{4} 7890<\/code>/,
    );
    expect(after.html).not.toContain(NEW_IBAN);
    const r = await reveal(app, bob, id, corrected);
    expect(((await r.json()) as { value: string }).value).toBe(NEW_IBAN);

    // Only the write itself receives the clear corrected value, after the approval was consumed.
    const exec = await env.gatekeeper.execute(
      {
        principal: alice,
        system: 'echo',
        tool: 'echo_store_message',
        classification: 'write',
        params: { message: 'change bank account', Iban: ph.Iban },
        sensitivity: { Iban: 'personal' },
        approvalId: id,
      },
      target,
    );
    expect(exec.status).toBe('ok');
    expect(invoked).toEqual([{ message: 'change bank account', Iban: NEW_IBAN }]);
    expectNoClearValues(env, [IBAN, NEW_IBAN, EMAIL]);
    expect(env.book.verify().ok).toBe(true);
  });

  it('reveals only while the request is open: rejected, executed and expired approvals refuse (recorded)', async () => {
    const rejected = await ibanCase({ reveal: true });
    const bob = await login(rejected.app, 'bob');
    expect((await decide(rejected.app, bob, rejected.id, { verdict: 'reject', reason: 'wrong supplier' })).status).toBe(
      200,
    );
    const r1 = await reveal(rejected.app, bob, rejected.id, rejected.ph.Iban);
    expect(r1.status).toBe(410);
    const body = await r1.text();
    expect(body).toMatch(/already rejected/);
    expect(body).not.toContain(IBAN);
    const denied = events(rejected.env, 'pii-reveal-denied');
    expect(denied).toHaveLength(1);
    expect(denied[0]!.decision!.policies).toEqual(['approval-closed']);

    const executed = await ibanCase({ reveal: true });
    const bob2 = await login(executed.app, 'bob');
    await decide(executed.app, bob2, executed.id, { verdict: 'approve' });
    // Approved but not yet executed: still open, the approver may check the value once more.
    expect((await reveal(executed.app, bob2, executed.id, executed.ph.Iban)).status).toBe(200);
    executed.env.approvals.consume(executed.id);
    const r2 = await reveal(executed.app, bob2, executed.id, executed.ph.Iban);
    expect(r2.status).toBe(410);
    expect(await r2.text()).toMatch(/already consumed/);

    const expired = await ibanCase({ reveal: true });
    const bob3 = await login(expired.app, 'bob');
    expired.env.approvals.now = () => Date.now() + 48 * 3600_000;
    const r3 = await reveal(expired.app, bob3, expired.id, expired.ph.Iban);
    expect(r3.status).toBe(410);
    expect(await r3.text()).toMatch(/expired/);
    expectNoClearValues(expired.env, [IBAN, EMAIL]);
  });

  it('refuses a placeholder correction that was not issued for this request', async () => {
    const { env, app, id } = await ibanCase();
    const bob = await login(app, 'bob');
    const r = await decide(app, bob, id, { verdict: 'approve', corrections: { Iban: '[[IBAN_beef]]' } });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/not issued for this request/);
    expect(env.approvals.get(id)!.status).toBe('pending');
  });

  it('lists every reveal in the case timeline of the auditor view, without values', async () => {
    const { env, app, id, ph } = await ibanCase({ reveal: true });
    const bob = await login(app, 'bob');
    await reveal(app, bob, id, ph.Iban);
    const carol = await login(app, 'carol');
    await reveal(app, carol, id, 'param:message');
    const erin = await login(app, 'erin');
    const correlationId = env.approvals.get(id)!.correlationId;
    const { status, html } = await getPage(app, erin, `/audit/case/${correlationId}`);
    expect(status).toBe(200);
    const rows = all(parseHtml(html), (e) => e.tag === 'tr' && 'data-reveal-result' in e.attrs);
    expect(rows.map((r) => r.attrs['data-reveal-result'])).toEqual(['revealed', 'denied']);
    expect(textContent(rows[0]!)).toContain('bob');
    expect(textContent(rows[0]!)).toContain('params.Iban');
    expect(textContent(rows[0]!)).toContain('approvers-reveal');
    expect(html).not.toContain(IBAN);
    expect(checkHtml(html)).toEqual([]);
  });
});

describe('review v2: no clear value and no guessable fingerprint from the approval screen', () => {
  const PAYEE = 'Jane Example';

  it('pseudonymises a known value typed into a rejection reason in a standalone approval UI', async () => {
    // The MCP server process knows the payee name as personal data of a subject and hands the agent a placeholder.
    const server = setup();
    server.env.piiGuard.registerKnownValues('payee-1', [{ value: PAYEE, category: 'person-name' }]);
    const ph = server.env.piiGuard.session(alice.id).pseudonymise({ Payee: PAYEE }).data;
    expect(ph.Payee).not.toContain(PAYEE);
    const rec = recordingTarget();
    const id = await requestApproval(server.env, rec.target, { message: 'pay out', Payee: ph.Payee });

    // A separate approval UI process on the same state directory never registered any known values.
    const ui = setup({}, { home: server.home });
    const bob = await login(ui.app, 'bob');
    const r = await decide(ui.app, bob, id, { verdict: 'reject', reason: `Payee ${PAYEE} is not on file.` });
    expect(r.status).toBe(200);

    const entries = chain(ui.env)
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Entry);
    const decision = entries.find((e) => e.kind === 'approval' && e.approval?.status === 'rejected');
    expect(decision?.approval?.reason).toBe(`Payee ${ph.Payee} is not on file.`);
    expect(ui.env.approvals.get(id)!.reason).toBe(`Payee ${ph.Payee} is not on file.`);
    expectNoClearValues(ui.env, [PAYEE]);

    // The agent sees the same placeholder it already holds.
    const again = await server.env.gatekeeper.execute(
      {
        principal: alice,
        system: 'echo',
        tool: 'echo_store_message',
        classification: 'write',
        params: { message: 'pay out', Payee: ph.Payee },
        approvalId: id,
      },
      rec.target,
    );
    expect(JSON.stringify(again)).not.toContain(PAYEE);
    expect(JSON.stringify(again)).toContain(ph.Payee);
    expectNoClearValues(server.env, [PAYEE]);
  });

  it('shows clear sensitive values with keyed fingerprints only, never guessable sha256 ones', async () => {
    const s = setup();
    const rec = recordingTarget();
    const PHONE = '+49 170 1234567';
    const id = await requestApproval(
      s.env,
      rec.target,
      { message: 'call back', Phone: PHONE },
      { sensitivity: { Phone: 'personal' }, evidence: { Phone: PHONE } },
    );
    const bob = await login(s.app, 'bob');
    const api = await (await s.app.request(`${BASE}/api/approvals/${id}`, { headers: { cookie: bob.cookie } })).text();
    const page = await getPage(s.app, bob, `/approve/${id}`);
    for (const out of [api, page.html]) {
      expect(out).not.toContain(PHONE);
      expect(out).not.toMatch(/(?<!hmac-)sha256:[0-9a-f]{12}/);
    }
  });
});
