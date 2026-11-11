/** The Procurement app is app.json + src/rules.ts on the template: the spec, its settings and its policies. */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAppSpec, referencedRules, unusedRules } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { APP_DIR, APP_SPEC_FILE, createApp, rules, settingsSchema } from '../src/index.ts';

const { spec } = loadAppSpec(APP_SPEC_FILE);

describe('procurement app spec', () => {
  it('declares the two targets (OData info records, RFC purchasing) and all five app tools plus the PO read', () => {
    expect(spec.app).toMatchObject({ id: 'procurement', system: 'procurement', profile: 'read-write' });
    expect(spec.targets.inforecord).toMatchObject({ kind: 'odata', expose: 'reads' });
    expect(spec.targets.purchasing).toMatchObject({ kind: 'rfc', expose: 'none' });
    expect(spec.tools.map((t) => `${t.kind} ${t.name}`)).toEqual([
      'query procurement_compare_prices',
      'propose procurement_propose_validity',
      'apply procurement_apply_validity',
      'propose procurement_propose_purchase_order',
      'apply procurement_commit_purchase_order',
      'operation procurement_read_purchase_order',
    ]);
  });

  it('has valid settings, and every rule it names exists (none unused)', () => {
    expect(settingsSchema.parse(spec.settings)).toEqual({
      deviationThreshold: 0.1,
      validTo: '9999-12-31',
      maxOrderItems: 20,
    });
    expect(referencedRules(spec).sort()).toEqual(Object.keys(rules).sort());
    expect(unusedRules(spec, rules)).toEqual([]);
  });

  it('refuses invalid settings in plain English', () => {
    expect(() => settingsSchema.parse({ ...spec.settings, deviationThreshold: 0 })).toThrow(/positive number/);
    expect(() => settingsSchema.parse({ ...spec.settings, maxOrderItems: 2.5 })).toThrow(/whole number/);
  });

  it('loads the Procurement app policies, including the one auto-approve rule', async () => {
    const text = spec.policies.map((f) => readFileSync(join(APP_DIR, f), 'utf8')).join('\n');
    expect(text).toContain('procurement-buyers');
    expect(text).toContain('@id("procurement-auto-approve-small-orders")');
    const app = await createApp({ home: mkdtempSync(join(tmpdir(), 'procurement-app-')) });
    expect(app.env.engine.policyIds()).toEqual(
      expect.arrayContaining(['procurement-buyers-request-purchase-order', 'procurement-auto-approve-small-orders']),
    );
    expect(Object.keys(app.targets)).toEqual(['inforecord', 'purchasing']);
  });
});
