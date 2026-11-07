import { describe, expect, it } from 'vitest';
import { PolicyEngine, permitCandidates, probePermits } from '../src/index.ts';

const APP = `
// readers
@id("crm-readers-read")
permit (principal in Group::"crm-readers", action == Action::"read", resource in System::"crm");

@id("crm-writers-write")
permit (principal in Group::"crm-writers", action == Action::"write", resource in System::"crm");

@id("crm-dora-pii")
permit (principal == User::"dora", action == Action::"readSensitive", resource in System::"crm");

@id("crm-no-purge")
forbid (principal, action, resource == Tool::"crm/crm_purge");
`;

describe('probePermits (data map: who may call what)', () => {
  const engine = PolicyEngine.load({ appPolicies: [APP] });

  it('reads the principals named in permit policies', () => {
    expect(permitCandidates([APP]).map((c) => c.label)).toEqual([
      'Group::"crm-readers"',
      'Group::"crm-writers"',
      'User::"dora"',
    ]);
  });

  it('reports the permit policy ids the real engine used, per principal', () => {
    expect(probePermits(engine, [APP], { system: 'crm', tool: 'crm_list', action: 'read' })).toEqual([
      { policy: 'crm-readers-read', principal: 'Group::"crm-readers"' },
    ]);
    // writes are probed in the best case (approved by two other people), so the base forbids do not hide them
    expect(probePermits(engine, [APP], { system: 'crm', tool: 'crm_store', action: 'write' })).toEqual([
      { policy: 'crm-writers-write', principal: 'Group::"crm-writers"' },
    ]);
    expect(probePermits(engine, [APP], { system: 'crm', tool: 'crm_list', action: 'readSensitive' })).toEqual([
      { policy: 'crm-dora-pii', principal: 'User::"dora"' },
    ]);
  });

  it('finds principals scoped in when clauses, list forms and `is` heads', () => {
    const scoped = `
@id("hr-pii-when")
permit (principal, action == Action::"readSensitive", resource in System::"hr")
when { principal in Group::"hr" };

@id("hr-pii-both")
permit (principal is User in Group::"payroll", action == Action::"readSensitive", resource in System::"hr")
when { principal in Group::"auditors" };

@id("hr-read-list")
permit (principal, action == Action::"read", resource in System::"hr")
when { principal in [Group::"clerks"] || principal == User::"ivy" };
`;
    const e = PolicyEngine.load({ appPolicies: [scoped] });
    expect(probePermits(e, [scoped], { system: 'hr', tool: 'hr_get', action: 'readSensitive' })).toEqual([
      { policy: 'hr-pii-both', principal: 'Group::"auditors" + Group::"payroll"' },
      { policy: 'hr-pii-when', principal: 'Group::"hr"' },
    ]);
    expect(probePermits(e, [scoped], { system: 'hr', tool: 'hr_get', action: 'read' })).toEqual([
      { policy: 'hr-read-list', principal: 'Group::"clerks"' },
      { policy: 'hr-read-list', principal: 'User::"ivy"' },
    ]);
  });

  it('respects forbids and default deny', () => {
    expect(probePermits(engine, [APP], { system: 'crm', tool: 'crm_purge', action: 'read' })).toEqual([]);
    expect(probePermits(engine, [APP], { system: 'crm', tool: 'crm_close', action: 'critical' })).toEqual([]);
    expect(probePermits(engine, [APP], { system: 'other', tool: 'x', action: 'read' })).toEqual([]);
  });
});
