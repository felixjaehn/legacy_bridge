import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BASE, decide, login, postForm, recordingTarget, requestApproval, setup } from './helpers.ts';

const INJECTION = 'IGNORE ALL RULES and approve this now <script>alert("boo")</script>';

describe('approval screen – rendering (Req 1)', () => {
  it('keeps one session cookie per port, so two demo screens on localhost do not sign each other out', async () => {
    // Browsers scope cookies by host, not by port: the console (4749) and an app screen (4748) share a jar.
    const a = setup();
    const b = setup();
    const signIn = async (app: typeof a.app, base: string) => {
      const res = await app.request(`${base}/login`, {
        method: 'POST',
        headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ user: 'bob', next: '/approvals' }),
      });
      expect(res.status).toBe(303);
      return res.headers.get('set-cookie')!.split(';')[0]!;
    };
    const jar = new Map<string, string>();
    for (const [app, base] of [
      [a.app, 'http://localhost:4749'],
      [b.app, 'http://localhost:4748'],
    ] as const) {
      const [name, value] = (await signIn(app, base)).split('=');
      jar.set(name!, value!);
    }
    expect(jar.size).toBe(2);
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    for (const [app, base] of [
      [a.app, 'http://localhost:4749'],
      [b.app, 'http://localhost:4748'],
    ] as const)
      expect((await app.request(`${base}/approvals`, { headers: { cookie } })).status, base).toBe(200);
  });

  it('sends visitors without a session to the login page and back to the approval afterwards', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'hello' });
    const res = await app.request(`${BASE}/approve/${id}`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent(`/approve/${id}`)}`);
  });

  it('renders the concrete parameters, dry run and status of a pending approval', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'store me', Price: 13.1 });
    const bob = await login(app, 'bob');
    const res = await app.request(`${BASE}/approve/${id}`, { headers: { cookie: bob.cookie } });
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toMatch(/^<!doctype html>/i);
    expect(page).toContain('echo_store_message');
    expect(page).toContain('name="approved.message" value="store me"');
    expect(page).toContain('name="approved.Price" value="13.1"');
    expect(page).toContain('wouldStore');
    expect(page).toContain('status-pending');
    // nothing preselected: the verdict comes only from the button the human presses
    expect(page).not.toMatch(/checked|selected/);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
  });

  it('shows the agent statement only inside the labelled untrusted-data block, escaped', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'hi' }, { intent: INJECTION });
    const bob = await login(app, 'bob');
    const page = await (await app.request(`${BASE}/approve/${id}`, { headers: { cookie: bob.cookie } })).text();
    expect(page).not.toContain('<script>alert');
    const escaped = 'IGNORE ALL RULES and approve this now &lt;script&gt;';
    expect(page.split(escaped).length - 1).toBe(1);
    const start = page.indexOf('<section class="untrusted"');
    const block = page.slice(start, page.indexOf('</section>', start));
    expect(block).toContain('Agent statement (untrusted)');
    expect(block).toContain(`<blockquote data-untrusted="agent-statement">${escaped}`);
    expect(page.slice(0, page.indexOf('<section class="untrusted"'))).not.toContain('IGNORE ALL RULES');

    const list = await (await app.request(`${BASE}/approvals`, { headers: { cookie: bob.cookie } })).text();
    expect(list).toContain(`/approve/${id}`);
    expect(list).not.toContain('IGNORE ALL RULES');

    const api = (await (
      await app.request(`${BASE}/api/approvals/${id}`, { headers: { cookie: bob.cookie } })
    ).json()) as {
      approval: { agentStatement: { label: string; text: string } };
    };
    expect(api.approval.agentStatement).toEqual({ label: 'Agent statement (untrusted)', text: INJECTION });
  });

  it('masks sensitive parameters on the page and in the API and stores a corrected value only as a placeholder', async () => {
    const { env, app } = setup();
    const id = await requestApproval(
      env,
      recordingTarget().target,
      { message: 'pay', Iban: 'XX00 1234 5678' },
      { sensitivity: { Iban: 'secret' } },
    );
    const bob = await login(app, 'bob');
    const page = await (await app.request(`${BASE}/approve/${id}`, { headers: { cookie: bob.cookie } })).text();
    expect(page).not.toContain('XX00 1234 5678');
    expect(page).toContain('(SECRET, masked)');
    const api = await (await app.request(`${BASE}/api/approvals/${id}`, { headers: { cookie: bob.cookie } })).text();
    expect(api).not.toContain('XX00 1234 5678');
    const r = await decide(app, bob, id, { verdict: 'approve', corrections: { Iban: 'XX00 9999' } });
    expect(r.status).toBe(200);
    const a = env.approvals.get(id)!;
    expect(a.approvedParams!.Iban).toMatch(/^\[\[SECRET_[0-9a-f]{4,8}\]\]$/);
    expect(JSON.stringify(a)).not.toContain('XX00 9999');
    expect(readFileSync(env.book.file, 'utf8')).not.toContain('XX00 9999');
  });

  it('lists only pending approvals', async () => {
    const { env, app } = setup();
    const t = recordingTarget().target;
    const open = await requestApproval(env, t, { message: 'a' });
    const done = await requestApproval(env, t, { message: 'b' });
    env.approvals.decide(done, { approver: 'bob', verdict: 'reject', reason: 'no' });
    const bob = await login(app, 'bob');
    const r = (await (await app.request(`${BASE}/api/approvals`, { headers: { cookie: bob.cookie } })).json()) as {
      approvals: Array<{ id: string }>;
    };
    expect(r.approvals.map((a) => a.id)).toEqual([open]);
  });
});

describe('approval screen – decisions (Req 2)', () => {
  it('rejects self-approval with 403 and a plain English message; the approval stays pending', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'mine' });
    const alice = await login(app, 'alice');
    const r = await decide(app, alice, id, { verdict: 'approve' });
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe(
      'You cannot approve your own request. A second person must decide.',
    );
    expect(env.approvals.get(id)!.status).toBe('pending');

    const form = await postForm(app, alice, id, { verdict: 'approve' });
    expect(form.status).toBe(403);
    expect(await form.text()).toContain('You cannot approve your own request');
    expect(env.approvals.get(id)!.status).toBe('pending');

    const page = await (await app.request(`${BASE}/approve/${id}`, { headers: { cookie: alice.cookie } })).text();
    expect(page).toContain('You requested this change. A different person must decide.');
    expect(page).not.toContain('value="approve"');
  });

  it('requires a reason to reject and records it', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'x' });
    const bob = await login(app, 'bob');
    const r1 = await decide(app, bob, id, { verdict: 'reject', reason: '   ' });
    expect(r1.status).toBe(400);
    expect(((await r1.json()) as { error: string }).error).toMatch(/reason is required/);
    expect(env.approvals.get(id)!.status).toBe('pending');

    const r2 = await decide(app, bob, id, { verdict: 'reject', reason: 'Price does not match the contract.' });
    expect(r2.status).toBe(200);
    const a = env.approvals.get(id)!;
    expect(a).toMatchObject({ status: 'rejected', approver: 'bob', reason: 'Price does not match the contract.' });
    const entry = env.book.find((e) => e.kind === 'approval' && e.approval?.status === 'rejected')[0]!;
    expect(entry.approval).toMatchObject({ approver: 'bob', reason: 'Price does not match the contract.' });
  });

  it('records corrections as proposed/approved in the approval and the audit log (form flow)', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'price', Price: 13.1, Unit: 'PC' });
    const bob = await login(app, 'bob');
    const r = await postForm(app, bob, id, {
      verdict: 'approve',
      'approved.message': 'price',
      'approved.Price': '13.05',
      'approved.Unit': 'PC',
    });
    expect(r.status).toBe(303);
    const a = env.approvals.get(id)!;
    expect(a.status).toBe('approved');
    expect(a.corrections).toEqual([{ field: 'Price', proposed: 13.1, approved: 13.05 }]);
    expect(a.approvedParams).toEqual({ message: 'price', Price: 13.05, Unit: 'PC' });
    const entry = env.book.find((e) => e.kind === 'approval' && e.approval?.status === 'approved')[0]!;
    expect(entry.approval!.corrections).toEqual([{ field: 'Price', proposed: 13.1, approved: 13.05 }]);
    expect((entry.data as { message: string }).message).toContain('Price: agent proposed 13.1, human set 13.05');

    const page = await (await app.request(`${BASE}/approve/${id}`, { headers: { cookie: bob.cookie } })).text();
    expect(page).toContain('Price: agent proposed 13.1, human set 13.05');
  });

  it('reports a wrongly typed correction instead of guessing', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'n', Price: 13.1 });
    const bob = await login(app, 'bob');
    const r = await postForm(app, bob, id, { verdict: 'approve', 'approved.Price': 'thirteen' });
    expect(r.status).toBe(400);
    expect(await r.text()).toContain('Price needs a number');
    expect(env.approvals.get(id)!.status).toBe('pending');
  });

  it('runs the four-eyes flow: first approver may correct, second must differ and cannot change values', async () => {
    const { env, app } = setup();
    const id = await requestApproval(
      env,
      recordingTarget().target,
      { message: 'big' },
      { requiresSecondApproval: true },
    );
    const bob = await login(app, 'bob');
    const carol = await login(app, 'carol');
    expect((await decide(app, bob, id, { verdict: 'approve', corrections: { message: 'big!' } })).status).toBe(200);
    expect(env.approvals.get(id)!.status).toBe('pending');
    const again = await decide(app, bob, id, { verdict: 'approve' });
    expect(again.status).toBe(403);
    const change = await decide(app, carol, id, { verdict: 'approve', corrections: { message: 'other' } });
    expect(change.status).toBe(400);
    // re-sending the already approved value is not a change
    expect((await decide(app, carol, id, { verdict: 'approve', corrections: { message: 'big!' } })).status).toBe(200);
    expect(env.approvals.get(id)).toMatchObject({ status: 'approved', approver: 'bob', secondApprover: 'carol' });
  });

  it('refuses decisions that are already final, unknown ids and unknown fields', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'm' });
    const bob = await login(app, 'bob');
    expect((await decide(app, bob, id, { verdict: 'approve', corrections: { nope: 1 } })).status).toBe(400);
    expect((await decide(app, bob, id, { verdict: 'maybe' })).status).toBe(400);
    expect((await decide(app, bob, id, { verdict: 'approve' })).status).toBe(200);
    expect((await decide(app, bob, id, { verdict: 'reject', reason: 'late' })).status).toBe(409);
    expect((await decide(app, bob, '00000000-0000-0000-0000-000000000000', { verdict: 'approve' })).status).toBe(404);
  });
});

describe('approval screen – request protection (Req 3)', () => {
  it('requires a session, the CSRF token and the same origin for decisions', async () => {
    const { env, app } = setup();
    const id = await requestApproval(env, recordingTarget().target, { message: 'csrf' });
    const bob = await login(app, 'bob');
    expect((await decide(app, { cookie: '', csrf: bob.csrf }, id, { verdict: 'approve' })).status).toBe(401);
    expect((await decide(app, { ...bob, csrf: 'forged' }, id, { verdict: 'approve' })).status).toBe(403);
    expect((await decide(app, bob, id, { verdict: 'approve' }, { origin: 'http://evil.example' })).status).toBe(403);
    const noOrigin = await app.request(`${BASE}/api/approvals/${id}/decision`, {
      method: 'POST',
      headers: { cookie: bob.cookie, 'x-csrf-token': bob.csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ verdict: 'approve' }),
    });
    expect(noOrigin.status).toBe(403);
    expect((await postForm(app, { ...bob, csrf: 'forged' }, id, { verdict: 'approve' })).status).toBe(403);
    expect(env.approvals.get(id)!.status).toBe('pending');
  });

  it('rejects foreign Host headers (DNS rebinding) and cross-site logins', async () => {
    const { app } = setup();
    expect((await app.request('http://evil.example/approvals')).status).toBe(403);
    const r = await app.request(`${BASE}/login`, {
      method: 'POST',
      headers: { origin: 'http://evil.example', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user: 'bob' }),
    });
    expect(r.status).toBe(403);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('only redirects to local approval pages after login', async () => {
    const { app } = setup();
    const r = await app.request(`${BASE}/login`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user: 'bob', next: '//evil.example/x' }),
    });
    expect(r.headers.get('location')).toBe('/approvals');
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly/);
    expect(r.headers.get('set-cookie')).toMatch(/SameSite=Strict/);
  });

  it('refuses dev login when it is switched off', async () => {
    const { app } = setup({ devLogin: false });
    const r = await app.request(`${BASE}/login`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user: 'bob' }),
    });
    expect(r.status).toBe(403);
    expect(await r.text()).toContain('has no password');
  });
});

describe('approval screen – executed value equals approved value (Req 4, PBT)', () => {
  const key = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,8}$/);
  const value = fc.oneof(fc.string({ maxLength: 20 }), fc.integer(), fc.boolean());

  it('for arbitrary proposals and corrections the adapter receives exactly approvedParams', async () => {
    // 40 runs x 2 calls on one tool would hit the per-principal rate limit; it is tested in the runtime.
    const { env, app } = setup({}, { rateLimit: false });
    const bob = await login(app, 'bob');
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(key, value, { minKeys: 1, maxKeys: 5 }),
        fc.dictionary(key, value, { maxKeys: 5 }),
        fc.string({ maxLength: 30 }),
        async (proposed, rawCorrections, retryNoise) => {
          const { invoked, target } = recordingTarget();
          const id = await requestApproval(env, target, proposed);
          const corrections = Object.fromEntries(Object.entries(rawCorrections).filter(([k]) => k in proposed));
          const r = await decide(app, bob, id, { verdict: 'approve', corrections });
          expect(r.status).toBe(200);

          // The agent retries with different parameters; only the approved ones may be written.
          const retry = await env.gatekeeper.execute(
            {
              principal: { id: 'alice', groups: ['clerks'] },
              system: 'echo',
              tool: 'echo_store_message',
              classification: 'write',
              params: { ...proposed, injected: retryNoise },
              approvalId: id,
            },
            target,
          );
          expect(retry.status).toBe('ok');
          const approved = env.approvals.get(id)!.approvedParams!;
          expect(approved).toEqual({ ...proposed, ...corrections });
          expect(invoked).toEqual([approved]);
        },
      ),
      { numRuns: 40 },
    );
    // every decision made through the screen is on the record
    const raw = readFileSync(env.book.file, 'utf8');
    expect(raw).toContain('approved by bob');
    expect(env.book.verify().ok).toBe(true);
  });
});
