import { checkHtml } from '@necro/ui-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { BASE, LEGIT_PROPOSAL, connect, decide, login, sample, setup, structured, text } from './helpers.ts';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe('Price Ghost – auditor reverse search (task 12)', () => {
  it('finds the source mail for a document number: document -> case -> mail', async () => {
    const s = setup();
    const client = await connect(s, closers);
    const ing = await client.callTool({
      name: 'ingest_price_mail',
      arguments: { eml: sample('legit-price-increase.eml') },
    });
    const { mailId } = structured<{ mailId: string }>(ing);
    const p = await client.callTool({ name: 'propose_price_change', arguments: { mailId, ...LEGIT_PROPOSAL } });
    expect(p.isError, text(p)).toBeFalsy();
    const { approvalId } = structured<{ approvalId: string }>(p);
    const bob = await login(s.web, 'bob');
    expect((await decide(s.web, bob, approvalId, { verdict: 'approve' })).status).toBe(200);
    const applied = await client.callTool({ name: 'apply_price_change', arguments: { approvalId } });
    const { documentNumber, correlationId } = structured<{ documentNumber: string; correlationId: string }>(applied);
    expect(documentNumber).toBeTruthy();

    const erin = await login(s.web, 'erin');
    const api = await s.web.request(`${BASE}/api/audit/search?doc=${encodeURIComponent(documentNumber)}`, {
      headers: { cookie: erin.cookie },
    });
    expect(api.status).toBe(200);
    const body = (await api.json()) as {
      cases: Array<{
        correlationId: string;
        documentNumbers: string[];
        people: string[];
        sources: Array<{
          approvalId: string;
          source: { id: string; text: string; meta: Array<{ label: string; value: string }> };
        }>;
      }>;
    };
    expect(body.cases).toHaveLength(1);
    const c = body.cases[0]!;
    expect(c).toMatchObject({ correlationId, documentNumbers: [documentNumber] });
    expect(c.people).toEqual(expect.arrayContaining(['alice', 'bob']));
    expect(c.sources[0]!.approvalId).toBe(approvalId);
    expect(c.sources[0]!.source.id).toBe(mailId);
    expect(c.sources[0]!.source.text).toContain('The new price is 13.10 EUR per 100 pieces.');
    expect(c.sources[0]!.source.meta).toContainEqual({ label: 'Matches the hash in the approval', value: 'yes' });

    // The HTML path: search redirects to the case, whose source section shows the mail as untrusted data.
    const r = await s.web.request(`${BASE}/audit/search?doc=${encodeURIComponent(documentNumber)}`, {
      headers: { cookie: erin.cookie },
    });
    expect(r.status).toBe(303);
    const page = await (
      await s.web.request(`${BASE}${r.headers.get('location')!.split('#')[0]}`, {
        headers: { cookie: erin.cookie },
      })
    ).text();
    expect(page).toContain(`Supplier mail ${mailId}`);
    const source = page.slice(page.indexOf('data-untrusted="source-document"'));
    expect(source).toContain('The new price is 13.10 EUR per 100 pieces.');
    expect(page).toContain('data-chain-light="green"');
    expect(checkHtml(page)).toEqual([]);

    // Still no mail text in the chain itself.
    expect(JSON.stringify(s.pg.env.book.entries())).not.toContain('The new price is 13.10');
  });
});
