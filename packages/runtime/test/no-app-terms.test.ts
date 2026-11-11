/**
 * ARCH-01: the template core (packages/*\/src) holds no app terms. Apps (apps/*), mocks, generated servers and tests
 * may use them; the packages may not, so a new app never inherits another app's vocabulary.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Words of the two example apps (procurement, payroll) and the example mocks. */
const APP_TERMS: Record<string, RegExp> = {
  procurement: /procurement/i,
  payroll: /payroll/i,
  'purchase order': /\bpurchase[ _-]?orders?\b/i,
  'info record': /info[ _-]?records?/i,
  supplier: /supplier/i,
  vendor: /\bvendors?(_|\b)/i,
  salary: /\bsalar(y|ies)\b/i,
  employee: /employee/i,
  payee: /payee/i,
  shipment: /shipment/i,
};

/**
 * Generic template features that contain an app term, with the reason. Everything else is a finding.
 * - PII detectors and data categories recognise personal data in any interface, so their keywords stay.
 * - SAP technical identifiers (service and BAPI names) in adapter examples are system names, not app vocabulary.
 */
const ALLOWED: Array<{ file: string; term: string; why: string }> = [
  { file: 'packages/ir/src/index.ts', term: 'salary', why: 'sensitivity and compensation detector keywords' },
  { file: 'packages/ir/src/index.ts', term: 'payroll', why: 'compensation detector keyword' },
  { file: 'packages/ir/src/index.ts', term: 'employee', why: 'identifier and name detector keywords' },
  { file: 'packages/pii-guard/src/display.ts', term: 'salary', why: 'SALARY placeholder label and its display rule' },
  { file: 'packages/pii-guard/src/placeholder.ts', term: 'salary', why: 'SALARY label of the compensation category' },
  {
    file: 'packages/adapter-odata/src/parse.ts',
    term: 'info record',
    why: 'SAP service name API_INFORECORD_PROCESS_SRV',
  },
  { file: 'packages/adapter-rfc/src/signature.ts', term: 'info record', why: 'SAP BAPI name BAPI_INFORECORD_GETLIST' },
];

interface Hit {
  file: string;
  line: number;
  term: string;
  text: string;
}

/** Every app term in the given files that the allow-list does not cover. */
function findAppTerms(files: Array<{ file: string; text: string }>, allowed = ALLOWED): Hit[] {
  const hits: Hit[] = [];
  for (const { file, text } of files)
    text.split('\n').forEach((line, i) => {
      for (const [term, re] of Object.entries(APP_TERMS))
        if (re.test(line) && !allowed.some((a) => a.file === file && a.term === term))
          hits.push({ file, line: i + 1, term, text: line.trim() });
    });
  return hits;
}

/** Source files of every package (packages/<name>/src, .ts and .tsx). */
function coreSources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  for (const pkg of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    const src = join(root, 'packages', pkg.name, 'src');
    let names: string[];
    try {
      names = readdirSync(src, { recursive: true, encoding: 'utf8' });
    } catch {
      continue;
    }
    for (const n of names.filter((x) => /\.tsx?$/.test(x) && !x.includes('node_modules'))) {
      const p = join(src, n);
      out.push({ file: relative(root, p).split('\\').join('/'), text: readFileSync(p, 'utf8') });
    }
  }
  return out;
}

describe('no app terms in the template core (ARCH-01)', () => {
  it('packages/*/src contain no app term outside the documented allow-list', () => {
    const files = coreSources();
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.file === 'packages/web/src/server/view.ts')).toBe(true);
    expect(findAppTerms(files)).toEqual([]);
  });

  it('every allow-list entry is still needed (no stale exceptions)', () => {
    const files = coreSources();
    for (const a of ALLOWED) {
      const f = files.find((x) => x.file === a.file);
      expect(f, a.file).toBeDefined();
      expect(
        findAppTerms([f!], []).some((h) => h.term === a.term),
        `${a.file} ${a.term}`,
      ).toBe(true);
    }
  });

  it('fails when an app term is added to a core file', () => {
    const files = coreSources().map((f) =>
      f.file === 'packages/web/src/server/view.ts' ? { ...f, text: `${f.text}\n// Supplier and material\n` } : f,
    );
    expect(findAppTerms(files)).toEqual([
      expect.objectContaining({ file: 'packages/web/src/server/view.ts', term: 'supplier' }),
    ]);
    for (const [term, sample] of [
      ['procurement', 'procurement clerk'],
      ['payroll', 'payroll_change'],
      ['purchase order', 'a purchase order'],
      ['info record', 'Info record'],
      ['vendor', 'vendor_find'],
      ['salary', 'salaries'],
      ['employee', 'Employee id'],
      ['payee', 'Payee check'],
      ['shipment', 'shipment_get_status'],
    ] as const)
      expect(
        findAppTerms([{ file: 'packages/x/src/a.ts', text: sample }]).map((h) => h.term),
        sample,
      ).toEqual([term]);
  });
});
