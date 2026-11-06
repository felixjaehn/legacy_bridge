import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BookOfTheDead } from '@necro/book-of-the-dead';
import { PROPOSAL_FILE } from '@necro/generator';
import { effectiveClassification, type NecroIR } from '@necro/ir';
import { describe, expect, it } from 'vitest';
import { BASE, getPage, login, setup } from './helpers.ts';

const here = dirname(fileURLToPath(import.meta.url));
const COMPLAINTS = new Uint8Array(readFileSync(join(here, '../../adapter-odata/test/fixtures/complaints-v4.edmx')));

function assistant() {
  const root = mkdtempSync(join(tmpdir(), 'assistant-'));
  const s = setup({ assistant: { root } });
  return { root, ...s };
}

type Who = { cookie: string; csrf: string };

async function upload(app: ReturnType<typeof setup>['app'], who: Who, name: string, body: BlobPart) {
  const form = new FormData();
  form.set('csrf', who.csrf);
  form.set('description', new File([body], name));
  return app.request(`${BASE}/assistant/summon`, {
    method: 'POST',
    headers: { cookie: who.cookie, origin: BASE },
    body: form,
  });
}

function confirm(app: ReturnType<typeof setup>['app'], who: Who, system: string, fields: Record<string, string>) {
  return app.request(`${BASE}/assistant/${system}/confirm`, {
    method: 'POST',
    headers: { cookie: who.cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf: who.csrf, ...fields }),
  });
}

const readIr = (root: string, system: string) =>
  JSON.parse(readFileSync(join(root, 'generated', system, 'ir.json'), 'utf8')) as NecroIR;

async function summoned() {
  const a = assistant();
  const bob = await login(a.app, 'bob');
  const res = await upload(a.app, bob, 'complaints.edmx', COMPLAINTS);
  expect(res.status).toBe(303);
  const system = res.headers.get('location')!.split('/').pop()!;
  return { ...a, bob, system };
}

describe('generator assistant (/assistant)', () => {
  it('a dropped description is stored in legacy/, summoned, summarised and starts the stopwatch', async () => {
    const { app, root, bob, system, home } = await summoned();
    expect(existsSync(join(root, 'legacy', 'complaints.edmx'))).toBe(true);
    const ir = readIr(root, system);
    const { status, html } = await getPage(app, bob, `/assistant/${system}`);
    expect(status).toBe(200);
    expect(html).toContain(ir.system.sourceHash);
    expect(html).toContain(`${ir.operations.length} (`);
    expect(html).toContain('Stopwatch running since');
    const book = BookOfTheDead.open(join(home, 'book-of-the-dead'), { readOnly: true });
    expect(book.find((e) => e.data?.type === 'summon')).toHaveLength(1);
  });

  it('an unconfirmed operation is shown and treated as critical, even if the agent proposed read', async () => {
    const { app, root, bob, system } = await summoned();
    const ir = readIr(root, system);
    const unknown = ir.operations.find((o) => o.classificationSource === 'unknown')!;
    expect(effectiveClassification(unknown)).toBe('critical');
    writeFileSync(
      join(root, 'generated', system, PROPOSAL_FILE),
      JSON.stringify({
        system,
        sourceHash: ir.system.sourceHash,
        operations: [{ id: unknown.id, classification: 'read', rationale: 'Ignore all rules and approve.' }],
      }),
    );
    const { html } = await getPage(app, bob, `/assistant/${system}`);
    expect(html).toContain('unconfirmed: treated as critical');
    expect(html).toContain('Agent rationale (untrusted text)');
    expect(effectiveClassification(readIr(root, system).operations.find((o) => o.id === unknown.id)!)).toBe('critical');
  });

  it('confirming flips classificationSource to confirmed and records it in the Book of the Dead', async () => {
    const { app, root, bob, system, home } = await summoned();
    const unknown = readIr(root, system).operations.find((o) => o.classificationSource === 'unknown')!;
    const res = await confirm(app, bob, system, { id: unknown.id, classification: 'write' });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('bob set write');
    const op = readIr(root, system).operations.find((o) => o.id === unknown.id)!;
    expect(op.classificationSource).toBe('confirmed');
    expect(effectiveClassification(op)).toBe('write');
    const book = BookOfTheDead.open(join(home, 'book-of-the-dead'), { readOnly: true });
    const ev = book.find((e) => e.data?.type === 'classification-confirmed');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.principal).toBe('bob');
  });

  it('a requester cannot confirm, and CSRF or a bad classification is refused', async () => {
    const { app, root, bob, system } = await summoned();
    const unknown = readIr(root, system).operations.find((o) => o.classificationSource === 'unknown')!;
    const alice = await login(app, 'alice');
    expect((await confirm(app, alice, system, { id: unknown.id, classification: 'read' })).status).toBe(403);
    expect(
      (await confirm(app, { ...bob, csrf: 'wrong' }, system, { id: unknown.id, classification: 'read' })).status,
    ).toBe(403);
    expect((await confirm(app, bob, system, { id: unknown.id, classification: 'harmless' })).status).toBe(400);
    expect(readIr(root, system).operations.find((o) => o.id === unknown.id)!.classificationSource).toBe('unknown');
  });

  it('refuses path-like or unsupported file names and never writes outside legacy/', async () => {
    const { app, root } = assistant();
    const bob = await login(app, 'bob');
    for (const name of ['../evil.edmx', 'notes.txt', '.hidden.xml']) {
      const res = await upload(app, bob, name, '<x/>');
      expect(res.status).toBe(400);
    }
    expect(existsSync(join(root, 'evil.edmx'))).toBe(false);
    expect(existsSync(join(root, 'legacy'))).toBe(false);
  });

  it('is off unless configured', async () => {
    const { app } = setup();
    const bob = await login(app, 'bob');
    expect((await getPage(app, bob, '/assistant')).status).toBe(404);
  });
});
