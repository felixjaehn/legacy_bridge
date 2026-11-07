import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ProposalRejected,
  accountHolderCheck,
  applyPercent,
  assessSalaries,
  bicProblem,
  checkEffectiveDate,
  formatCents,
  ibanChecksumValid,
  ibanProblem,
  payeeVerdict,
  recentChange,
  toCents,
  ymdToIso,
} from '../src/index.ts';
import { xxIban } from './helpers.ts';

describe('Payroll app checks', () => {
  it('account holder: the employee (case and spacing aside) is green, anyone else amber with two approvers', () => {
    const own = ['Jane Example', 'Jane Example'];
    expect(accountHolderCheck('jane  EXAMPLE', own, '[[NAME_1]]', '[[NAME_2]]')).toMatchObject({
      check: { id: 'account-holder', status: 'green' },
      requiresSecondApproval: false,
    });
    const other = accountHolderCheck('Max Unrelated', own, '[[NAME_1]]', '[[NAME_2]]');
    expect(other).toMatchObject({ check: { status: 'amber' }, requiresSecondApproval: true });
    expect(other.check.reason).not.toMatch(/Max|Jane/);
    expect(
      accountHolderCheck('Jane Example-Smith', ['Jane Example', 'Jane Example-Smith'], 'a', 'b').check.status,
    ).toBe('green');
  });
  it('cents roundtrip through the decimal text of PIC S9(7)V99 (PBT)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999_999_999 }), (c) => {
        expect(toCents(formatCents(c))).toBe(c);
      }),
    );
    expect(toCents('4850')).toBe(485000);
    expect(toCents('4850.5')).toBe(485050);
    expect(() => toCents('48,50')).toThrow(ProposalRejected);
  });

  it('IBAN check digits: generated XX IBANs pass, any single changed digit fails (PBT)', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{16}$/), fc.nat(15), fc.integer({ min: 1, max: 9 }), (bban, at, add) => {
        const iban = xxIban(`TBNK${bban}`);
        expect(ibanChecksumValid(iban)).toBe(true);
        expect(ibanProblem(iban)).toBeUndefined();
        const i = 8 + at;
        const mutated = iban.slice(0, i) + String((Number(iban[i]) + add) % 10) + iban.slice(i + 1);
        expect(ibanChecksumValid(mutated)).toBe(false);
      }),
    );
    expect(ibanProblem('not an iban')).toMatch(/is not an IBAN/);
    expect(ibanProblem('XX00TBNK000020000001')).toMatch(/check digits/);
  });

  it('BIC format', () => {
    expect(bicProblem('TBNKXXP1XXX')).toBeUndefined();
    expect(bicProblem('NOVPXXP1')).toBeUndefined();
    expect(bicProblem('TBNK')).toMatch(/8 or 11/);
  });

  it('effective dates must be valid and not in the past', () => {
    expect(checkEffectiveDate('2026-11-06', '2026-11-06').status).toBe('green');
    expect(() => checkEffectiveDate('2026-11-05', '2026-11-06')).toThrow(/in the past/);
    expect(() => checkEffectiveDate('2026-02-30', '2026-01-01')).toThrow(/not a valid date/);
    expect(ymdToIso(20261201)).toBe('2026-12-01');
    expect(ymdToIso(20261301)).toBeUndefined();
  });

  it('verification of payee: MATCH green, CLOSE_MATCH and NOT_POSSIBLE need a second approver, NO_MATCH refused', () => {
    const holder = '[[BANK_1234]]';
    expect(payeeVerdict({ result: 'MATCH', checkId: 'VOP1' }, holder)).toMatchObject({
      check: { status: 'green' },
      requiresSecondApproval: false,
    });
    const close = payeeVerdict({ result: 'CLOSE_MATCH', checkId: 'VOP2', suggestedName: '[[BANK_5678]]' }, holder);
    expect(close).toMatchObject({ check: { status: 'amber' }, requiresSecondApproval: true });
    expect(close.check.reason).toContain('[[BANK_5678]]');
    expect(payeeVerdict({ result: 'NOT_POSSIBLE', checkId: 'VOP3' }, holder).requiresSecondApproval).toBe(true);
    expect(() => payeeVerdict({ result: 'NO_MATCH', checkId: 'VOP4' }, holder)).toThrow(/NO_MATCH/);
    expect(() => payeeVerdict({ result: 'SURPRISE', checkId: 'VOP5' }, holder)).toThrow(/unknown answer/);
  });

  it('a master record changed recently needs a second approver', () => {
    expect(recentChange(20261101, '2026-11-06', 30)).toMatchObject({ requiresSecondApproval: true });
    expect(recentChange(20260101, '2026-11-06', 30)).toMatchObject({ requiresSecondApproval: false });
    expect(recentChange(0, '2026-11-06', 30)).toMatchObject({ requiresSecondApproval: true });
  });

  it('salary limits: percent per employee and total monthly change per request (PBT)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            oldCents: fc.integer({ min: 100_000, max: 2_000_000 }),
            percent: fc.integer({ min: -20, max: 20 }),
          }),
          {
            minLength: 1,
            maxLength: 20,
          },
        ),
        (rows) => {
          const lines = rows.map((r) => ({ oldCents: r.oldCents, newCents: applyPercent(r.oldCents, r.percent) }));
          const a = assessSalaries(lines, 0.1, 2000);
          const total = lines.reduce((sum, l) => sum + Math.abs(l.newCents - l.oldCents), 0);
          expect(a.totalDeltaCents).toBe(total);
          expect(a.totalAbove).toBe(total > 200_000);
          // any change of more than 10 % (rounding aside) is flagged, and a flag means two approvers
          rows.forEach((r, i) => {
            if (Math.abs(r.percent) > 10) expect(a.above[i]).toBe(true);
            if (Math.abs(r.percent) < 10) expect(a.above[i]).toBe(false);
          });
          expect(a.requiresSecondApproval).toBe(a.totalAbove || a.above.some(Boolean));
        },
      ),
    );
    expect(applyPercent(485000, 3)).toBe(499550);
    expect(applyPercent(612050, 3)).toBe(630412);
  });
});
