/** The Payroll app is app.json + src/rules.ts on the template: the spec, its settings, its policies and its README. */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAppSpec, referencedRules, unusedRules } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { APP_DIR, APP_SPEC_FILE, EVIDENCE_KINDS, createApp, rules, settingsSchema } from '../src/index.ts';

const { spec } = loadAppSpec(APP_SPEC_FILE);

describe('payroll app spec', () => {
  it('declares the copybook payroll master, the SOAP payee check and the four app tools', () => {
    expect(spec.app).toMatchObject({ id: 'payroll', system: 'payroll-app', profile: 'read-write' });
    expect(spec.targets.payroll).toMatchObject({ kind: 'copybook', expose: 'reads' });
    expect(spec.targets['payee-check']).toMatchObject({ kind: 'soap', expose: 'none' });
    // names, holders and IBANs of the master are registered with the PII Guard before any tool runs
    expect(spec.knownValues).toEqual(['payroll']);
    expect(spec.tools.map((t) => `${t.kind} ${t.name}`)).toEqual([
      'query payroll_find_employee',
      'propose payroll_propose_bank_change',
      'propose payroll_propose_salary_changes',
      'apply payroll_apply_change',
    ]);
  });

  it('opens approvals only after a passed dry run, with its evidence kinds, and applies only those', () => {
    const proposals = spec.tools.flatMap((t) => (t.kind === 'propose' ? [t] : []));
    expect(proposals.map((t) => t.action.kind)).toEqual([EVIDENCE_KINDS.bank, EVIDENCE_KINDS.salary]);
    for (const t of proposals) {
      expect(t.action).toMatchObject({
        target: 'payroll',
        operation: 'payroll_append_pay_changes',
        requireValidDryRun: true,
        next: 'payroll_apply_change',
      });
    }
    const apply = spec.tools.find((t) => t.kind === 'apply');
    expect(apply).toMatchObject({ target: 'payroll', operation: 'payroll_append_pay_changes' });
    expect(apply?.kind === 'apply' && apply.accepts).toEqual(Object.values(EVIDENCE_KINDS));
  });

  it('has valid settings, and every rule it names exists (none unused)', () => {
    expect(settingsSchema.parse(spec.settings)).toEqual({
      salaryLimitPercent: 10,
      salaryTotalDeltaLimit: 2000,
      recentChangeDays: 30,
      maxChanges: 20,
    });
    expect(referencedRules(spec).sort()).toEqual(Object.keys(rules).sort());
    expect(unusedRules(spec, rules)).toEqual([]);
  });

  it('refuses invalid settings in plain English', () => {
    expect(() => settingsSchema.parse({ ...spec.settings, salaryLimitPercent: 0 })).toThrow(/percent such as 10/);
    expect(() => settingsSchema.parse({ ...spec.settings, salaryTotalDeltaLimit: -1 })).toThrow(/positive amount/);
    expect(() => settingsSchema.parse({ ...spec.settings, recentChangeDays: 1.5 })).toThrow(/whole number of days/);
    expect(() => settingsSchema.parse({ ...spec.settings, maxChanges: 0 })).toThrow(/positive whole number/);
  });

  it('loads the Payroll app policies, including the forbid that keeps every pay change on four eyes', async () => {
    const text = spec.policies.map((f) => readFileSync(join(APP_DIR, f), 'utf8')).join('\n');
    expect(text).toContain('@id("payroll-never-auto-approve")');
    const app = await createApp({ home: mkdtempSync(join(tmpdir(), 'payroll-app-')) });
    expect(app.env.engine.policyIds()).toEqual(
      expect.arrayContaining(['payroll-clerks-local-tools', 'payroll-never-auto-approve', 'payroll-approvers-reveal']),
    );
    expect(Object.keys(app.targets)).toEqual(['payroll', 'payee-check']);
  });

  it('documents what it is built on', () => {
    const readme = readFileSync(join(APP_DIR, 'README.md'), 'utf8');
    expect(readme).toMatch(/Payroll app/);
    expect(readme).toMatch(/pseudonymisation, not anonymisation/i);
  });
});
