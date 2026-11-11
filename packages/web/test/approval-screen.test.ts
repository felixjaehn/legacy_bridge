import { all, checkHtml, focusOrder, parseHtml, textContent } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import {
  BASE,
  PRICE_PARAMS,
  PRICE_SENTENCE,
  getPage,
  login,
  postForm,
  priceEvidence,
  recordingTarget,
  requestApproval,
  setup,
} from './helpers.ts';

const COLUMNS = ['Position', 'Old / New', 'Deviation', 'Valid from', 'Source', 'Checks'];

async function priceCase(o: { newPrice?: string; second?: boolean } = {}) {
  const s = setup();
  const rec = recordingTarget();
  const params = { ...PRICE_PARAMS, ...(o.newPrice ? { ConditionRateValue: o.newPrice } : {}) };
  const id = await requestApproval(s.env, rec.target, params, {
    intent: 'Supplier announced a new price.',
    evidence: priceEvidence({ ...(o.newPrice ? { newPrice: o.newPrice } : {}), status: o.second ? 'amber' : 'green' }),
    requiresSecondApproval: o.second ?? false,
  });
  return { ...s, ...rec, id };
}

const cell = (html: string, col: string) => {
  const td = all(parseHtml(html), (e) => e.tag === 'td' && e.attrs['data-col'] === col)[0];
  if (!td) throw new Error(`no ${col} column`);
  return td;
};

/** The decision controls in the side card (fields, reason, verdict buttons). */
const decision = (html: string) => {
  const el = all(parseHtml(html), (e) => 'data-decision' in e.attrs)[0];
  if (!el) throw new Error('no decision controls');
  return el;
};

/** Why this person cannot decide (shown instead of the decision controls). */
const why = (html: string) => {
  const el = all(parseHtml(html), (e) => 'data-why' in e.attrs)[0];
  if (!el) throw new Error('no decision note');
  return textContent(el);
};

const lines = (n: ReturnType<typeof cell>) => all(n, (e) => e.tag === 'div').map(textContent);

/** Focusable controls in tab order as `tag:accessible name`. */
const order = (html: string) => focusOrder(html).map((f) => `${f.tag}:${f.name}`);

/** Removes every element marked as untrusted data, so the rest of the page can be checked for agent/mail text. */
const trustedPart = (html: string) =>
  html
    .replace(/<blockquote data-untrusted[\s\S]*?<\/blockquote>/g, '')
    .replace(/<section class="untrusted"[\s\S]*?<\/section>/g, '');

describe('approval screen – change summary (task 11)', () => {
  it('shows position, old/new, deviation, valid from, source and checks columns, with the decision beside them', async () => {
    const { app, id } = await priceCase();
    const bob = await login(app, 'bob');
    const { status, html } = await getPage(app, bob, `/approve/${id}`);
    expect(status).toBe(200);
    const headers = all(parseHtml(html), (e) => e.tag === 'th' && e.attrs.scope === 'col').map(textContent);
    expect(headers.slice(0, COLUMNS.length)).toEqual(COLUMNS);

    expect(lines(cell(html, 'position'))).toEqual([
      'Supplier: 17300001 Bonewright Metals',
      'Material: RM-1000',
      'Plant: 1000',
      'Info record: 5300000123',
    ]);
    expect(lines(cell(html, 'old-new'))).toEqual(['Old: 12.50 EUR / 100 PC', 'New: 13.1 EUR / 100 PC']);
    expect(textContent(cell(html, 'deviation'))).toBe('+4.8 % within the 10 % threshold');
    expect(html).toContain('data-comparison-above="false"');
    expect(textContent(cell(html, 'valid-from'))).toBe('2026-12-01');
    // The source sentence is highlighted and labelled as untrusted data.
    expect(html).toContain(
      '<blockquote data-untrusted="source">The new price is <mark>13.10</mark> <mark>EUR</mark> per <mark>100</mark> pieces.</blockquote>',
    );
    expect(textContent(cell(html, 'source'))).toMatch(/^Source text \(untrusted data\):/);
    expect(trustedPart(html)).not.toContain(PRICE_SENTENCE);
    expect(trustedPart(html)).not.toContain('Supplier announced a new price.');
    // Checks: traffic light plus the status word and the reason.
    expect(textContent(cell(html, 'checks'))).toContain('green SPF: the sending server is allowed');
    expect(html).toContain('data-check="deviation" data-check-status="green"');
    // Decision card next to the summary
    const action = decision(html);
    expect(all(action, (e) => e.tag === 'button' && !('hidden' in e.attrs)).map(textContent)).toEqual([
      'Approve',
      'Reject',
    ]);
    expect(all(action, (e) => e.tag === 'input' && e.attrs.name === 'approved.ConditionRateValue')).toHaveLength(1);
  });

  it('colours and labels a deviation above the threshold and asks for two approvals', async () => {
    const { app, id } = await priceCase({ newPrice: '14.5', second: true });
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(textContent(cell(html, 'deviation'))).toBe('+16.0 % above the 10 % threshold');
    expect(html).toContain('class="comparison comparison-above" data-comparison-above="true"');
    expect(html).toContain('data-approvals-given="0" data-approvals-needed="2"');
    expect(html).toContain('Four-eyes rule');
  });

  it('nothing is preselected: no checked/selected/autofocus, the default button is disabled, no verdict is refused', async () => {
    const { app, id, env } = await priceCase();
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(html).not.toMatch(/\b(checked|selected|autofocus)\b/);
    const form = all(parseHtml(html), (e) => e.tag === 'form' && 'data-approval' in e.attrs)[0]!;
    const firstSubmit = all(form, (e) => e.tag === 'button' && e.attrs.type === 'submit')[0]!;
    expect(firstSubmit.attrs).toMatchObject({ disabled: '', hidden: '' });
    // Pressing Enter in a field submits without a verdict: refused, nothing decided.
    const r = await postForm(app, bob, id, { 'approved.ConditionRateValue': '13.1', reason: '' });
    expect(r.status).toBe(400);
    expect(await r.text()).toContain('Choose approve or reject.');
    expect(env.approvals.get(id)!.status).toBe('pending');
  });
});

describe('approval screen – flows through the form (task 11)', () => {
  it('approve: one approver, the agent value is executed', async () => {
    const { app, id, env, target, invoked } = await priceCase();
    const bob = await login(app, 'bob');
    const r = await postForm(app, bob, id, { verdict: 'approve', 'approved.ConditionRateValue': '13.1', reason: '' });
    expect(r.status).toBe(303);
    expect(env.approvals.get(id)!.status).toBe('approved');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(html).toContain('data-approvals-given="1" data-approvals-needed="1"');
    expect(why(html)).toBe('Decided: approved.');
    const done = await env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'echo',
        tool: 'echo_store_message',
        classification: 'write',
        params: {},
        approvalId: id,
      },
      target,
    );
    expect(done.status).toBe('ok');
    expect(invoked[0]).toEqual(PRICE_PARAMS);
  });

  it('reject with reason: refused without a reason, recorded with it', async () => {
    const { app, id, env } = await priceCase();
    const bob = await login(app, 'bob');
    const empty = await postForm(app, bob, id, { verdict: 'reject', reason: '  ' });
    expect(empty.status).toBe(400);
    expect(await empty.text()).toContain('A reason is required to reject.');
    const r = await postForm(app, bob, id, { verdict: 'reject', reason: 'Price not agreed with purchasing.' });
    expect(r.status).toBe(303);
    expect(env.approvals.get(id)).toMatchObject({ status: 'rejected', reason: 'Price not agreed with purchasing.' });
    const entry = env.book
      .entries()
      .filter((e) => e.kind === 'approval')
      .at(-1)!;
    expect(entry.approval).toMatchObject({
      status: 'rejected',
      approver: 'bob',
      reason: 'Price not agreed with purchasing.',
    });
  });

  it('correct value: the correction is logged as "agent proposed X, human set Y" and executed', async () => {
    const { app, id, env, target, invoked } = await priceCase();
    const bob = await login(app, 'bob');
    const r = await postForm(app, bob, id, {
      verdict: 'approve',
      'approved.ConditionRateValue': '13.05',
      'approved.ConditionValidityStartDate': '2026-12-01',
      reason: 'Typo in the agent value, mail says 13.05 in the attachment.',
    });
    expect(r.status).toBe(303);
    const a = env.approvals.get(id)!;
    expect(a.corrections).toEqual([{ field: 'ConditionRateValue', proposed: '13.1', approved: '13.05' }]);
    const entry = env.book
      .entries()
      .filter((e) => e.kind === 'approval')
      .at(-1)!;
    expect(entry.approval?.corrections).toEqual([{ field: 'ConditionRateValue', proposed: '13.1', approved: '13.05' }]);
    expect(String(entry.data?.message)).toContain('ConditionRateValue: agent proposed "13.1", human set "13.05"');

    const { html } = await getPage(app, bob, `/approve/${id}`);
    expect(textContent(cell(html, 'old-new'))).toContain('agent proposed 13.1, human set 13.05');
    expect(textContent(cell(html, 'deviation'))).toBe('+4.4 % within the 10 % threshold');

    await env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'echo',
        tool: 'echo_store_message',
        classification: 'write',
        params: { ConditionRateValue: '99' },
        approvalId: id,
      },
      target,
    );
    expect(invoked[0]!.ConditionRateValue).toBe('13.05');
  });

  it('refuses a correction that would cross the four-eyes threshold with a single approver', async () => {
    const { app, id, env } = await priceCase();
    const bob = await login(app, 'bob');
    const r = await postForm(app, bob, id, { verdict: 'approve', 'approved.ConditionRateValue': '20' });
    expect(r.status).toBe(400);
    expect(await r.text()).toMatch(/above the 10 % threshold that needs two approvers\. Reject the request/);
    expect(env.approvals.get(id)!.status).toBe('pending');
  });

  it('without a reference value a single approver cannot correct the compared value (fail-closed)', async () => {
    const s = setup();
    const rec = recordingTarget();
    const evidence = priceEvidence();
    const { reference: _reference, ...comparison } = evidence.summary.comparison;
    const id = await requestApproval(s.env, rec.target, PRICE_PARAMS, {
      intent: 'Supplier announced a new price.',
      evidence: { ...evidence, summary: { ...evidence.summary, comparison } },
      requiresSecondApproval: false,
    });
    const bob = await login(s.app, 'bob');
    const r = await postForm(s.app, bob, id, { verdict: 'approve', 'approved.ConditionRateValue': '13.2' });
    expect(r.status).toBe(400);
    expect(await r.text()).toMatch(/no reference value, so a correction of ConditionRateValue cannot be checked/);
    expect(s.env.approvals.get(id)!.status).toBe('pending');
    // A field outside the comparison stays correctable.
    const ok = await postForm(s.app, bob, id, {
      verdict: 'approve',
      'approved.ConditionValidityStartDate': '2026-12-02',
    });
    expect(ok.status).toBe(303);
    expect(s.env.approvals.get(id)!.corrections).toEqual([
      { field: 'ConditionValidityStartDate', proposed: '2026-12-01', approved: '2026-12-02' },
    ]);
  });

  it('second approval above the threshold: shown and enforced (differs from first approver and principal)', async () => {
    const { app, id, env } = await priceCase({ newPrice: '14.5', second: true });
    const bob = await login(app, 'bob');
    expect((await postForm(app, bob, id, { verdict: 'approve' })).status).toBe(303);
    expect(env.approvals.get(id)).toMatchObject({ status: 'pending', approver: 'bob' });

    const again = await getPage(app, bob, `/approve/${id}`);
    expect(again.html).toContain('data-approvals-given="1" data-approvals-needed="2"');
    expect(why(again.html)).toBe('You gave the first approval. A different person must confirm.');
    const twice = await postForm(app, bob, id, { verdict: 'approve' });
    expect(twice.status).toBe(403);

    const alice = await login(app, 'alice');
    expect((await postForm(app, alice, id, { verdict: 'approve' })).status).toBe(403);

    const carol = await login(app, 'carol');
    const view = await getPage(app, carol, `/approve/${id}`);
    expect(view.html).toContain('Confirm as second approver');
    expect(view.html).not.toContain('name="approved.ConditionRateValue"');
    const change = await postForm(app, carol, id, { verdict: 'approve', 'approved.ConditionRateValue': '14.4' });
    expect(change.status).toBe(400);
    expect((await postForm(app, carol, id, { verdict: 'approve' })).status).toBe(303);
    expect(env.approvals.get(id)).toMatchObject({ status: 'approved', approver: 'bob', secondApprover: 'carol' });
    const done = await getPage(app, carol, `/approve/${id}`);
    expect(done.html).toContain('data-approvals-given="2" data-approvals-needed="2"');
  });
});

describe('approval screen – keyboard and accessibility (task 11)', () => {
  it('every action is a native, labelled control in a logical tab order without positive tabindex', async () => {
    const { app, id } = await priceCase();
    const bob = await login(app, 'bob');
    const { html } = await getPage(app, bob, `/approve/${id}`);
    const order = focusOrder(html);
    expect(order.every((f) => f.tabindex === undefined || f.tabindex <= 0)).toBe(true);
    expect(order.every((f) => f.name.length > 0)).toBe(true);
    const names = order.map((f) => `${f.tag}:${f.name}`);
    const decision = [
      'input:Correct new price (optional)',
      'input:Correct valid from (optional, YYYY-MM-DD)',
      'textarea:Reason (required to reject)',
      'button:Approve',
      'button:Reject',
    ];
    const start = names.indexOf(decision[0]!);
    expect(names.slice(start, start + decision.length)).toEqual(decision);
    expect(names.indexOf('button:Sign out')).toBeLessThan(start);
    // No click handlers on non-interactive elements, no fake buttons.
    expect(html).not.toMatch(/onclick|role="button"/);
  });

  it('serves :focus-visible styles for every interactive element', async () => {
    const { app } = setup();
    const css = await (await app.request(`${BASE}/assets/app.css`)).text();
    expect(css).toMatch(/button:focus-visible/);
    expect(css).toMatch(/input:focus-visible/);
    expect(css).toMatch(/a:focus-visible/);
    expect(css).toMatch(/outline:3px solid var\(--color-focus\)/);
  });

  it('answers the browser favicon request without an error status', async () => {
    const { app } = setup();
    const r = await app.request(`${BASE}/favicon.ico`);
    expect(r.status).toBe(204);
  });

  it('the static a11y checker reports zero findings on every screen', async () => {
    const s = await priceCase({ newPrice: '14.5', second: true });
    const plain = await requestApproval(s.env, s.target, { message: 'hello', Price: 13.1 }, { intent: '<b>x</b>' });
    const login_ = await (await s.app.request(`${BASE}/login`)).text();
    const bob = await login(s.app, 'bob');
    const alice = await login(s.app, 'alice');
    const pages = {
      login: login_,
      list: (await getPage(s.app, bob, '/approvals')).html,
      price: (await getPage(s.app, bob, `/approve/${s.id}`)).html,
      plain: (await getPage(s.app, bob, `/approve/${plain}`)).html,
      own: (await getPage(s.app, alice, `/approve/${s.id}`)).html,
      missing: (await getPage(s.app, bob, '/approve/00000000-0000-0000-0000-000000000000')).html,
    };
    await postForm(s.app, bob, s.id, { verdict: 'approve' });
    const carol = await login(s.app, 'carol');
    Object.assign(pages, { second: (await getPage(s.app, carol, `/approve/${s.id}`)).html });
    await postForm(s.app, carol, s.id, { verdict: 'reject', reason: 'no' });
    Object.assign(pages, { decided: (await getPage(s.app, carol, `/approve/${s.id}`)).html });
    for (const [name, html] of Object.entries(pages)) expect(checkHtml(html), name).toEqual([]);
  });
});

describe('approval screen – generic summary fields (evidence.summary.fields)', () => {
  const genericEvidence = (comparison?: Record<string, unknown>) => ({
    summary: {
      position: [{ label: 'Record', value: 'R-1' }],
      oldValue: '40',
      fields: [
        { field: 'Amount', label: 'new amount', unit: '{Unit}', correctable: true, kind: 'number' },
        { field: 'Due', label: 'due date', correctable: true, kind: 'date' },
        { field: 'Note', label: 'note' },
      ],
      ...(comparison ? { comparison } : {}),
    },
  });
  const params = { Amount: 42, Unit: 'units', Due: '2026-12-01', Note: 'fixed text' };

  it('renders one column per further field and a correction input only for correctable fields', async () => {
    const s = setup();
    const rec = recordingTarget();
    const id = await requestApproval(s.env, rec.target, params, {
      evidence: genericEvidence({ label: 'Change', field: 'Amount', reference: 40 }),
    });
    const bob = await login(s.app, 'bob');
    const { html } = await getPage(s.app, bob, `/approve/${id}`);
    expect(checkHtml(html)).toEqual([]);
    const headers = all(parseHtml(html), (e) => e.tag === 'th' && e.attrs.scope === 'col').map(textContent);
    expect(headers.slice(0, 6)).toEqual(['Position', 'Old / New', 'Change', 'Due date', 'Note', 'Source']);
    expect(lines(cell(html, 'old-new'))).toEqual(['Old: 40', 'New: 42 units']);
    // No threshold: the change is shown without a threshold sentence.
    expect(textContent(cell(html, 'change'))).toBe('+5.0 %');
    expect(textContent(cell(html, 'due-date'))).toBe('2026-12-01');
    expect(textContent(cell(html, 'note'))).toBe('fixed text');
    const inputs = all(decision(html), (e) => e.tag === 'input').map((e) => e.attrs.name);
    expect(inputs).toEqual(['approved.Amount', 'approved.Due']);
    expect(order(html)).toContain('input:Correct due date (optional, YYYY-MM-DD)');
  });

  it('records a correction of every correctable field as "agent proposed X, human set Y"', async () => {
    const s = setup();
    const rec = recordingTarget();
    const id = await requestApproval(s.env, rec.target, params, {
      evidence: genericEvidence({ label: 'Change', field: 'Amount', reference: 40, threshold: 0.1 }),
    });
    const bob = await login(s.app, 'bob');
    const r = await postForm(s.app, bob, id, {
      verdict: 'approve',
      'approved.Amount': '43',
      'approved.Due': '2026-12-15',
    });
    expect(r.status).toBe(303);
    expect(s.env.approvals.get(id)!.corrections).toEqual([
      { field: 'Amount', proposed: 42, approved: 43 },
      { field: 'Due', proposed: '2026-12-01', approved: '2026-12-15' },
    ]);
    const { html } = await getPage(s.app, bob, `/approve/${id}`);
    expect(textContent(cell(html, 'old-new'))).toContain('agent proposed 42, human set 43');
    expect(textContent(cell(html, 'due-date'))).toContain('agent proposed 2026-12-01, human set 2026-12-15');
    expect(textContent(cell(html, 'change'))).toBe('+7.5 % within the 10 % threshold');
  });

  it('shows "(no current value)" without a reference and a summary without comparison has no such column', async () => {
    const s = setup();
    const rec = recordingTarget();
    const noRef = await requestApproval(s.env, rec.target, params, {
      evidence: genericEvidence({ label: 'Change', field: 'Amount', threshold: 0.1 }),
    });
    const none = await requestApproval(s.env, rec.target, params, { evidence: genericEvidence() });
    const bob = await login(s.app, 'bob');
    expect(textContent(cell((await getPage(s.app, bob, `/approve/${noRef}`)).html, 'change'))).toBe(
      '(no current value)',
    );
    const plain = (await getPage(s.app, bob, `/approve/${none}`)).html;
    const headers = all(parseHtml(plain), (e) => e.tag === 'th' && e.attrs.scope === 'col').map(textContent);
    expect(headers.slice(0, 4)).toEqual(['Position', 'Old / New', 'Due date', 'Note']);
  });

  it('ignores a summary without fields (nothing is rendered as a business view)', async () => {
    const s = setup();
    const rec = recordingTarget();
    const id = await requestApproval(s.env, rec.target, params, {
      evidence: { summary: { position: [{ label: 'Record', value: 'R-1' }], fields: [] } },
    });
    const bob = await login(s.app, 'bob');
    expect((await getPage(s.app, bob, `/approve/${id}`)).html).not.toContain('id="change"');
  });
});

describe('approval screen – multi-row summary (evidence.summary.rows)', () => {
  const rowsEvidence = (s: ReturnType<typeof setup>) => {
    const pii = s.env.piiGuard.session('alice');
    const oldPh = pii.pseudonymiseValue('4850.00', 'SALARY');
    const newPh = pii.pseudonymiseValue('4995.50', 'SALARY');
    return {
      oldPh,
      newPh,
      evidence: {
        summary: {
          title: 'Salary changes for 2 employee(s)',
          rows: [
            {
              position: [{ label: 'Employee id', value: 'E-1' }],
              oldValue: `${oldPh} EUR per month`,
              newValue: `${newPh} EUR per month`,
              change: '+3.0 %',
              status: 'green',
            },
            { position: [{ label: 'Employee id', value: 'E-2' }], newValue: 'new value', status: 'amber' },
          ],
          total: { label: 'Total monthly change', value: '145.50' },
        },
      },
    };
  };

  it('renders one row per position with masked values, a total, and no clear sensitive value', async () => {
    const s = setup();
    const rec = recordingTarget();
    const { evidence, oldPh } = rowsEvidence(s);
    const id = await requestApproval(s.env, rec.target, { message: 'batch' }, { evidence });
    const bob = await login(s.app, 'bob');
    const { status, html } = await getPage(s.app, bob, `/approve/${id}`);
    expect(status).toBe(200);
    expect(checkHtml(html)).toEqual([]);
    const table = all(parseHtml(html), (e) => e.tag === 'table' && e.attrs.id === 'change-rows')[0];
    expect(table).toBeDefined();
    expect(textContent(table!)).toContain('Salary changes for 2 employee(s)');
    const rows = all(table!, (e) => e.tag === 'tr' && e.attrs['data-row-status'] !== undefined);
    expect(rows.map((r) => r.attrs['data-row-status'])).toEqual(['green', 'amber']);
    expect(textContent(rows[0]!)).toContain('+3.0 %');
    expect(textContent(rows[1]!)).toContain('(none)');
    expect(textContent(all(table!, (e) => e.tag === 'tr' && e.attrs['data-row'] === 'total')[0]!)).toContain(
      'Total monthly change',
    );
    // placeholders are masked in the table and offered for an audited reveal, never shown in clear
    expect(html).not.toContain('4850.00');
    expect(html).not.toContain('4995.50');
    expect(html).toContain(oldPh);
    // the summary is not repeated as untrusted evidence JSON
    expect(html).not.toContain('"rows"');
  });

  it('ignores a malformed rows summary', async () => {
    const s = setup();
    const rec = recordingTarget();
    const id = await requestApproval(
      s.env,
      rec.target,
      { message: 'batch' },
      { evidence: { summary: { rows: [{ position: 'nope', newValue: 1 }] } } },
    );
    const bob = await login(s.app, 'bob');
    const { html } = await getPage(s.app, bob, `/approve/${id}`);
    expect(html).not.toContain('id="change-rows"');
  });
});
