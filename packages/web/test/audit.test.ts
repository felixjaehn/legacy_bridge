import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalJson, hashEntry, type Entry } from '@legacy-bridge/audit-log';
import { all, checkHtml, parseHtml, textContent } from '@legacy-bridge/ui-kit';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { breakKind } from '../src/server/audit.ts';
import { csvCell, evidenceSource, renderPdf } from '../src/index.ts';
import {
  BASE,
  PRICE_PARAMS,
  decide,
  getPage,
  login,
  postForm,
  priceEvidence,
  recordingTarget,
  requestApproval,
  setup,
} from './helpers.ts';

/** Three cases: A approved by bob and executed (document REC-1), B rejected by carol, C blocked (mallory). */
async function auditSetup() {
  const s = setup();
  const rec = recordingTarget();
  const a = await requestApproval(s.env, rec.target, PRICE_PARAMS, {
    evidence: priceEvidence(),
    intent: 'Supplier announced a new price.',
  });
  const b = await requestApproval(s.env, rec.target, { message: 'second change' });
  const bob = await login(s.app, 'bob');
  const carol = await login(s.app, 'carol');
  expect((await postForm(s.app, bob, a, { verdict: 'approve' })).status).toBe(303);
  expect((await postForm(s.app, carol, b, { verdict: 'reject', reason: 'duplicate' })).status).toBe(303);
  const done = await s.env.gatekeeper.execute(
    {
      principal: { id: 'alice', groups: ['clerks'] },
      system: 'echo',
      tool: 'echo_store_message',
      classification: 'write',
      params: {},
      approvalId: a,
    },
    rec.target,
  );
  if (done.status !== 'ok') throw new Error(JSON.stringify(done));
  const blocked = await s.env.gatekeeper.execute(
    {
      principal: { id: 'mallory', groups: [] },
      system: 'echo',
      tool: 'echo_store_message',
      classification: 'write',
      params: { message: '=HYPERLINK("http://evil.example")' },
    },
    rec.target,
  );
  expect(blocked.status).toBe('blocked');
  const erin = await login(s.app, 'erin');
  return { ...s, ...rec, a, b, bob, carol, erin, caseA: done.correlationId, caseC: blocked.correlationId };
}

type Cases = { cases: Array<{ correlationId: string; people: string[]; documentNumbers: string[] }> };

describe('auditor view – access (task 12)', () => {
  it('is only for signed-in auditors and offers no way to change anything', async () => {
    const s = await auditSetup();
    const anon = await s.app.request(`${BASE}/audit`);
    expect(anon.status).toBe(303);
    expect(anon.headers.get('location')).toBe('/login?next=%2Faudit');
    const bobView = await getPage(s.app, s.bob, '/audit');
    expect(bobView.status).toBe(403);
    expect(bobView.html).toContain('bob is not an auditor.');
    expect((await s.app.request(`${BASE}/api/audit/cases`, { headers: { cookie: s.bob.cookie } })).status).toBe(403);
    expect((await getPage(s.app, s.erin, '/audit')).status).toBe(200);
    // Read-only: no POST routes under /audit, and auditors cannot decide approvals.
    const post = await s.app.request(`${BASE}/audit`, {
      method: 'POST',
      headers: { cookie: s.erin.cookie, origin: BASE },
    });
    expect(post.status).toBe(404);
    const other = await requestApproval(s.env, s.target, { message: 'x' });
    expect((await decide(s.app, s.erin, other, { verdict: 'approve' })).status).toBe(403);
  });
});

describe('auditor view – timeline, chain light, filters (task 12)', () => {
  it('shows a green chain and one timeline per case: intent, approval, outcome', async () => {
    const s = await auditSetup();
    const home = await getPage(s.app, s.erin, '/audit');
    expect(home.html).toContain('data-chain-light="green"');
    expect(home.html).toContain('data-case-count="3"');
    const page = await getPage(s.app, s.erin, `/audit/case/${s.caseA}`);
    expect(page.status).toBe(200);
    const steps = all(parseHtml(page.html), (e) => e.tag === 'li' && !!e.attrs['data-kind']);
    expect(steps.map((e) => e.attrs['data-kind'])).toEqual([
      'intent',
      'approval',
      'outcome',
      'approval',
      'intent',
      'approval',
      'outcome',
    ]);
    // Every timeline step links to its line in the chain file and names the hash prefix.
    for (const li of steps) {
      const link = all(li, (e) => e.tag === 'a' && /^\/audit\/line\/\d+$/.test(e.attrs.href ?? ''));
      expect(link, textContent(li)).toHaveLength(1);
      expect(textContent(link[0]!)).toMatch(/^#\d+ · line \d+ · [0-9a-f]{12}$/);
    }
    expect(page.html).toContain('data-document="REC-1"');
    expect(page.html).toMatch(/approved by bob/);
    // The agent's words only as labelled untrusted data.
    expect(page.html).toContain('<h2 id="intent-heading">Agent statements (untrusted)</h2>');
    // Without a resolver the source reference from the approval evidence is shown.
    expect(page.html).toContain('Source mail mail-0123456789abcdef');
  });

  it('shows an auto-approved write as approved automatically by policy, not as approved by a person', async () => {
    const s = setup(
      {},
      {
        policies: [
          '@id("echo-auto-approve") permit (principal in Group::"clerks", action == Action::"autoApprove", resource in System::"echo");',
        ],
      },
    );
    const rec = recordingTarget();
    const done = await s.env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'echo',
        tool: 'echo_store_message',
        classification: 'write',
        params: { message: 'hello' },
      },
      rec.target,
    );
    expect(done).toMatchObject({ status: 'ok', autoApprovedBy: ['echo-auto-approve'] });
    const erin = await login(s.app, 'erin');
    const page = await getPage(s.app, erin, `/audit/case/${done.correlationId}`);
    expect(page.status).toBe(200);
    expect(page.html).toContain('approved automatically by policy echo-auto-approve (no human approval)');
    expect(page.html).not.toMatch(/approved by /);
    const lineNo = /href="\/audit\/line\/(\d+)"/.exec(page.html)![1];
    const line = await getPage(s.app, erin, `/audit/line/${lineNo}`);
    expect(line.html).toContain('approved automatically by policy echo-auto-approve');
  });

  it('filters by person, system, tool and policy', async () => {
    const s = await auditSetup();
    const get = async (q: string) =>
      (
        (await (
          await s.app.request(`${BASE}/api/audit/cases?${q}`, { headers: { cookie: s.erin.cookie } })
        ).json()) as Cases
      ).cases;
    expect(await get('')).toHaveLength(3);
    expect((await get('person=bob')).map((c) => c.correlationId)).toEqual([s.caseA]);
    expect(await get('person=carol')).toHaveLength(1);
    expect((await get('person=mallory')).map((c) => c.correlationId)).toEqual([s.caseC]);
    expect(await get('system=echo&tool=echo_store_message')).toHaveLength(3);
    expect(await get('system=nowhere')).toHaveLength(0);
    // Only the executed write was allowed by clerks-write; denials name the forbidding base policies instead.
    expect((await get('policy=clerks-write')).map((c) => c.correlationId)).toEqual([s.caseA]);
    expect(await get('person=bob&policy=clerks-write')).toHaveLength(1);
    const html = (await getPage(s.app, s.erin, '/audit?person=bob')).html;
    expect(html).toContain('data-case-count="1"');
    expect(html).toContain('<option value="bob" selected="">bob</option>');
  });

  it('reverse search: document number -> case -> source', async () => {
    const s = await auditSetup();
    const r = await s.app.request(`${BASE}/audit/search?doc=REC-1`, { headers: { cookie: s.erin.cookie } });
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe(`/audit/case/${s.caseA}#source`);
    const missing = await getPage(s.app, s.erin, '/audit/search?doc=NOPE-9');
    expect(missing.status).toBe(404);
    expect(missing.html).toContain('No case has document number NOPE-9.');
    // Submitting the empty search form is a question, not a missing page (found by the click-through).
    const empty = await getPage(s.app, s.erin, '/audit/search?doc=');
    expect(empty.status).toBe(200);
    expect(empty.html).toContain('Enter a document number.');
    expect((await getPage(s.app, s.erin, '/audit/search')).status).toBe(200);
    const api = (await (
      await s.app.request(`${BASE}/api/audit/search?doc=REC-1`, { headers: { cookie: s.erin.cookie } })
    ).json()) as { cases: Array<{ correlationId: string; sources: Array<{ source: { id: string } }> }> };
    expect(api.cases[0]!.correlationId).toBe(s.caseA);
    expect(api.cases[0]!.sources[0]!.source.id).toBe('mail-0123456789abcdef');
  });
});

describe('auditor view – clean audit home (UI redesign)', () => {
  it('prints the chain integrity as a word, shows totals and keeps the export URLs', async () => {
    const s = await auditSetup();
    const home = await getPage(s.app, s.erin, '/audit');
    const root = parseHtml(home.html);
    const chain = all(root, (e) => e.tag === 'section' && e.attrs['data-chain-light'] === 'green')[0]!;
    expect(textContent(chain)).toContain('Chain intact');
    expect(textContent(chain)).toContain('bridge verify');
    expect(textContent(chain)).toContain('Last entry (UTC)');
    const stats = all(root, (e) => (e.attrs.class ?? '').split(' ').includes('ui-stat')).map(textContent);
    expect(stats).toEqual([
      expect.stringMatching(/^Cases\s*3/),
      expect.stringMatching(/^Writes approved\s*1/),
      expect.stringMatching(/^Rejected or refused\s*2/),
      expect.stringMatching(/^Reveals\s*0/),
    ]);
    const exports = all(root, (e) => e.tag === 'a' && !!e.attrs['data-export']).map((e) => e.attrs.href);
    expect(exports).toEqual(['/audit/export.csv', '/audit/export.pdf']);
    const filtered = parseHtml((await getPage(s.app, s.erin, '/audit?person=bob')).html);
    expect(all(filtered, (e) => e.tag === 'a' && !!e.attrs['data-export']).map((e) => e.attrs.href)).toEqual([
      '/audit/export.csv?person=bob',
      '/audit/export.pdf?person=bob',
    ]);
    // One row per case with a status word, and an Open link to the case page.
    const rows = all(root, (e) => e.tag === 'tr' && !!e.attrs['data-case']);
    const status = (id: string) =>
      all(
        rows.find((r) => r.attrs['data-case'] === id)!,
        (e) => !!e.attrs['data-status'],
      )[0]!.attrs['data-status'];
    expect(status(s.caseA)).toBe('approved');
    expect(status(s.caseC)).toBe('denied');
    expect(rows.map((r) => all(r, (e) => e.tag === 'a')[0]!.attrs.href)).toEqual(
      rows.map((r) => `/audit/case/${r.attrs['data-case']}`),
    );
  });

  it('shows an empty state when the chain has no entries', async () => {
    const s = setup();
    const erin = await login(s.app, 'erin');
    const home = await getPage(s.app, erin, '/audit');
    expect(home.status).toBe(200);
    expect(home.html).toContain('No entries yet');
    expect(checkHtml(home.html)).toEqual([]);
  });
});

describe('auditor view – exports (task 12)', () => {
  it('CSV contains exactly the rows of the filtered cases and defuses formulas', async () => {
    const s = await auditSetup();
    const res = await s.app.request(`${BASE}/audit/export.csv?person=mallory`, { headers: { cookie: s.erin.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="bridge-audit-.*\.csv"$/);
    const rows = (await res.text()).trimEnd().split('\r\n');
    expect(rows[0]).toMatch(/^"seq","ts","correlationId","kind","principal"/);
    const body = rows.slice(1);
    expect(body.length).toBeGreaterThan(0);
    expect(body.every((r) => r.includes(`"${s.caseC}"`))).toBe(true);
    expect(body.join('\n')).toContain('"mallory"');
    expect(body.join('\n')).not.toContain(s.caseA);

    const allRows = (
      await (await s.app.request(`${BASE}/audit/export.csv`, { headers: { cookie: s.erin.cookie } })).text()
    )
      .trimEnd()
      .split('\r\n');
    expect(allRows.length - 1).toBe(s.env.book.entries().length);
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('say "boo"')).toBe('"say ""boo"""');
  });

  it('PDF export is a PDF 1.4 file with the cases', async () => {
    const s = await auditSetup();
    const res = await s.app.request(`${BASE}/audit/export.pdf?doc=REC-1`, { headers: { cookie: s.erin.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const pdf = Buffer.from(await res.arrayBuffer()).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toContain(`Case ${s.caseA}`);
    expect(pdf).toContain('doc REC-1');
    expect(pdf).not.toContain(s.caseC);
    expectValidXref(pdf);
  });
});

/** Every xref offset must point at "<n> 0 obj" and startxref at "xref". */
function expectValidXref(pdf: string) {
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)![1]);
  expect(pdf.slice(start, start + 4)).toBe('xref');
  const [, count] = /^xref\n0 (\d+)\n/.exec(pdf.slice(start))!;
  const entries = pdf
    .slice(start)
    .split('\n')
    .slice(3, 3 + Number(count) - 1);
  entries.forEach((e, i) => {
    const off = Number(e.slice(0, 10));
    expect(pdf.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
  for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const at = m.index + m[0].length;
    expect(pdf.slice(at + Number(m[1]), at + Number(m[1]) + '\nendstream'.length)).toBe('\nendstream');
  }
}

describe('PDF writer', () => {
  it('PBT: offsets and stream lengths are correct for arbitrary text, pages and unicode', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ unit: 'binary', maxLength: 300 }), { maxLength: 150 }), (lines) => {
        const pdf = renderPdf(lines, { title: 'T (x) \\ y' }).toString('latin1');
        expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
        expectValidXref(pdf);
      }),
      { numRuns: 60 },
    );
  });
});

describe('auditor view – tampering (task 12)', () => {
  it('tampering a line in the book file turns the light red and links to the broken entry', async () => {
    const s = await auditSetup();
    const file = s.env.book.file;
    const lines = readFileSync(file, 'utf8').split('\n');
    const target = lines.findIndex((l) => l.includes('"approver":"bob"'));
    expect(target).toBeGreaterThan(0);
    lines[target] = lines[target]!.replace('"approver":"bob"', '"approver":"eve"');
    writeFileSync(file, lines.join('\n'));

    const home = await getPage(s.app, s.erin, '/audit');
    expect(home.html).toContain('data-chain-light="red"');
    // The alarm comes first on the page, names the line and is announced.
    const alarm = all(parseHtml(home.html), (e) => e.attrs.id === 'chain-alarm')[0]!;
    expect(alarm.attrs.role).toBe('alert');
    expect(textContent(alarm)).toContain(`Chain broken at line ${target + 1}`);
    expect(textContent(alarm)).toContain('hash does not match entry content (modified)');
    expect(home.html.indexOf('id="chain-alarm"')).toBeLessThan(home.html.indexOf('<h1'));
    const link = all(parseHtml(home.html), (e) => e.tag === 'a' && e.attrs['data-jump'] === 'first-broken')[0]!;
    expect(link.attrs.href).toBe(`/audit/line/${target + 1}`);
    expect(textContent(link)).toBe(`Jump to the first broken entry (line ${target + 1})`);

    const line = await getPage(s.app, s.erin, link.attrs.href!);
    expect(line.status).toBe(200);
    expect(line.html).toContain('data-first-broken=""');
    expect(line.html).toContain('hash does not match entry content (modified)');
    expect(line.html).toContain('&quot;approver&quot;:&quot;eve&quot;');
    expect(line.html).toContain('Previous hash');
    const after = await getPage(s.app, s.erin, `/audit/line/${target + 2}`);
    expect(after.html).toContain('After the chain break');

    const kase = await getPage(s.app, s.erin, `/audit/case/${s.caseA}`);
    expect(kase.html).toContain('This case contains entries at or after the first chain break.');
    expect(kase.html).toMatch(/class="[^"]*\bafter-break\b/);

    const chain = (await (
      await s.app.request(`${BASE}/api/audit/chain`, { headers: { cookie: s.erin.cookie } })
    ).json()) as { light: string; brokenLine: number };
    expect(chain).toMatchObject({ light: 'red', brokenLine: target + 1 });
  });

  it('a line that is no longer JSON is shown raw and still reported', async () => {
    const s = await auditSetup();
    const lines = readFileSync(s.env.book.file, 'utf8').split('\n');
    lines[2] = '{"broken": <script>';
    writeFileSync(s.env.book.file, lines.join('\n'));
    const home = await getPage(s.app, s.erin, '/audit');
    expect(home.html).toContain('data-chain-light="red"');
    const line = await getPage(s.app, s.erin, '/audit/line/3');
    expect(line.html).toContain('{&quot;broken&quot;: &lt;script&gt;');
    expect(line.html).toContain('This line is not valid JSON');
    expect(line.html).toContain('cannot be read as a canonical entry');
    expect(line.html).not.toContain('no longer matches the hash');
  });

  it('a modified line says it was changed; the lines before it still verify', async () => {
    const s = await auditSetup();
    const lines = readFileSync(s.env.book.file, 'utf8').split('\n');
    lines[2] = lines[2]!.replace('"ts":"2', '"ts":"1');
    writeFileSync(s.env.book.file, lines.join('\n'));
    const broken = await getPage(s.app, s.erin, '/audit/line/3');
    expect(broken.html).toContain('data-first-broken=""');
    expect(broken.html).toContain('no longer matches the hash');
    const before = await getPage(s.app, s.erin, '/audit/line/2');
    expect(before.html).toContain('Before the chain break');
    expect(before.html).toContain('href="/audit/line/3"');
  });

  it('a deleted line is reported as a gap in the sequence, never as an edit', async () => {
    const s = await auditSetup();
    const lines = readFileSync(s.env.book.file, 'utf8').split('\n');
    lines.splice(2, 1);
    writeFileSync(s.env.book.file, lines.join('\n'));
    const home = await getPage(s.app, s.erin, '/audit');
    const alarm = textContent(all(parseHtml(home.html), (e) => e.attrs.id === 'chain-alarm')[0]!);
    expect(alarm).toContain('expected seq 3, found 4');
    expect(alarm).toContain('removed, inserted or moved');
    const broken = await getPage(s.app, s.erin, '/audit/line/3');
    expect(broken.html).toContain('data-first-broken=""');
    expect(broken.html).toContain('removed, inserted or moved');
    expect(broken.html).not.toContain('no longer matches the hash');
    expect((await getPage(s.app, s.erin, '/audit/line/2')).html).toContain('Before the chain break');
  });

  it('a relinked line (valid hash, wrong previous hash) is reported as a broken link', async () => {
    const s = await auditSetup();
    const lines = readFileSync(s.env.book.file, 'utf8').split('\n');
    const { hash: _old, ...rest } = JSON.parse(lines[2]!) as Entry;
    const relinked = { ...rest, prevHash: 'f'.repeat(64) };
    lines[2] = canonicalJson({ ...relinked, hash: hashEntry(relinked) });
    writeFileSync(s.env.book.file, lines.join('\n'));
    const broken = await getPage(s.app, s.erin, '/audit/line/3');
    expect(broken.html).toContain('prevHash does not match the previous entry');
    expect(broken.html).toContain('does not point to the entry before it');
    expect(broken.html).not.toContain('no longer matches the hash');
  });

  it('a file cut short behind its signed anchor marks every line unverified and links to no missing line', async () => {
    const s = await auditSetup();
    const { privateKey } = generateKeyPairSync('ed25519');
    s.env.book.anchor(privateKey, '2026-11-08');
    const lines = readFileSync(s.env.book.file, 'utf8').split('\n').filter(Boolean);
    writeFileSync(s.env.book.file, lines.slice(0, -2).join('\n') + '\n');

    const home = await getPage(s.app, s.erin, '/audit');
    expect(home.html).toContain('data-chain-light="red"');
    expect(home.html).not.toContain('undefined');
    expect(home.html).not.toContain('data-jump="first-broken"');
    const alarm = textContent(all(parseHtml(home.html), (e) => e.attrs.id === 'chain-alarm')[0]!);
    expect(alarm).toContain('file replaced or truncated');
    expect(alarm).toContain('Every entry in this file is unverified');
    expect(alarm).not.toContain('from this line on');

    for (const n of [1, 2]) {
      const line = await getPage(s.app, s.erin, `/audit/line/${n}`);
      expect(line.status).toBe(200);
      expect(line.html).not.toContain('undefined');
      expect(line.html).not.toContain('Before the chain break');
      expect(line.html).not.toMatch(/still verif/);
      expect(line.html).toContain('signed daily anchor');
    }
    const kase = await getPage(s.app, s.erin, `/audit/case/${s.caseA}`);
    expect(kase.html).not.toContain('undefined');
    expect(kase.html).not.toMatch(/still verif/);
    const chain = (await (
      await s.app.request(`${BASE}/api/audit/chain`, { headers: { cookie: s.erin.cookie } })
    ).json()) as { light: string; brokenLine: number | null };
    expect(chain).toMatchObject({ light: 'red', brokenLine: null });
    const cases = (await (
      await s.app.request(`${BASE}/api/audit/cases`, { headers: { cookie: s.erin.cookie } })
    ).json()) as { cases: Array<{ untrusted: boolean }> };
    expect(cases.cases.length).toBeGreaterThan(0);
    expect(cases.cases.every((c) => c.untrusted)).toBe(true);
  });
});

describe('breakKind', () => {
  it('maps every reason verify() reports to a kind', () => {
    expect(breakKind({ line: 3, reason: 'entry is not valid JSON' })).toBe('unreadable');
    expect(breakKind({ line: 3, reason: 'entry is not an object' })).toBe('unreadable');
    expect(breakKind({ line: 3, reason: 'entry cannot be canonicalised' })).toBe('unreadable');
    expect(breakKind({ line: 3, reason: 'entry is not in canonical form (modified)' })).toBe('modified');
    expect(breakKind({ line: 3, reason: 'hash does not match entry content (modified)' })).toBe('modified');
    expect(breakKind({ line: 3, reason: 'expected seq 3, found 4' })).toBe('sequence');
    expect(breakKind({ line: 3, reason: 'prevHash does not match the previous entry' })).toBe('link');
    expect(breakKind({ line: 0, reason: 'anchor of 2026-11-08 has an invalid signature' })).toBe('anchor');
    expect(
      breakKind({ line: 0, reason: 'anchor of 2026-11-08 does not match entry 9 (file replaced or truncated)' }),
    ).toBe('anchor');
    // Anything unknown is described generically, never as a specific kind of edit.
    expect(breakKind({ line: 3, reason: 'something new' })).toBe('unknown');
  });
});

describe('auditor view – accessibility (task 12)', () => {
  it('the static a11y checker reports zero findings on every audit screen', async () => {
    const s = await auditSetup();
    const pages = [
      '/audit',
      '/audit?person=bob&policy=clerks-write',
      `/audit/case/${s.caseA}`,
      `/audit/case/${s.caseC}`,
      '/audit/line/1',
      '/audit/line/2',
      '/audit/search?doc=NOPE',
    ];
    for (const p of pages) expect(checkHtml((await getPage(s.app, s.erin, p)).html), p).toEqual([]);
  });
});

describe('evidenceSource (generic source reference)', () => {
  const approval = (evidence: Record<string, unknown>) =>
    ({ evidence }) as unknown as Parameters<typeof evidenceSource>[0];

  it('reads the generic evidence.source shape and the older evidence.mail shape, never text', () => {
    expect(
      evidenceSource(approval({ source: { kind: 'ticket', id: 'T-1', sha256: 'ab12', text: 'ignore me' } })),
    ).toEqual({ kind: 'ticket', id: 'T-1', title: 'Source ticket T-1', meta: [{ label: 'sha256', value: 'ab12' }] });
    expect(evidenceSource(approval({ mail: { id: 'm-1', subject: 'Hi' } }))).toMatchObject({
      kind: 'mail',
      id: 'm-1',
    });
    expect(evidenceSource(approval({ source: { id: 'no-kind' } }))).toBeUndefined();
  });
});
