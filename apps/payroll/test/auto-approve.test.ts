import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import { ApprovalStore, Gatekeeper, KillSwitch, PolicyEngine } from '@legacy-bridge/gatekeeper';
import { describe, expect, it, vi } from 'vitest';

const PAYROLL_POLICIES = readFileSync(join(import.meta.dirname, '..', 'policies', 'payroll.cedar'), 'utf8');
/** What a careless extra policy file could add: auto approval for everything. */
const AUTO_EVERYTHING =
  '@id("someone-auto-approves-everything")\npermit (principal, action == Action::"autoApprove", resource);';

describe('Payroll: bank and salary changes always keep four eyes', () => {
  it('a pay change waits for a different person even when another policy permits autoApprove', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'payroll-auto-'));
    const book = AuditLog.open(join(dir, 'book'));
    const gate = new Gatekeeper({
      engine: PolicyEngine.load({ appPolicies: [PAYROLL_POLICIES, AUTO_EVERYTHING] }),
      book,
      approvals: new ApprovalStore(join(dir, 'approvals'), book),
      killSwitch: new KillSwitch(join(dir, 'kill-switch.json')),
      approvalUrl: (id) => `http://localhost/approve/${id}`,
    });
    const target = {
      invoke: vi.fn(async () => ({ data: {}, documentNumber: 'PAYCHG-1' })),
      dryRun: vi.fn(async () => ({ valid: true })),
    };
    for (const facts of [{ labels: [] }, { amount: 100, currency: 'EUR', counterparty: '1001', labels: ['iban'] }]) {
      const r = await gate.execute(
        {
          principal: { id: 'alice', groups: ['payroll-clerks'] },
          system: 'payroll',
          tool: 'payroll_append_pay_changes',
          classification: 'write',
          params: { records: [{ changeType: 'B', employeeId: 1001 }] },
          facts,
        },
        target,
      );
      expect(r.status).toBe('pending');
    }
    expect(target.invoke).not.toHaveBeenCalled();
    const decision = PolicyEngine.load({ appPolicies: [PAYROLL_POLICIES, AUTO_EVERYTHING] }).decide({
      principal: { id: 'alice', groups: ['payroll-clerks'] },
      action: 'autoApprove',
      classification: 'write',
      system: 'payroll',
      tool: 'payroll_append_pay_changes',
      context: PolicyEngine.emptyContext(),
    });
    expect(decision).toMatchObject({ effect: 'deny', policies: ['payroll-never-auto-approve'] });
  });
});
