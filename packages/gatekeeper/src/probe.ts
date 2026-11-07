import { PolicyEngine, splitPolicies, type GateContext, type PolicyAction, type Principal } from './policy.ts';

/** A permit policy that allows an action, and for whom (as written in the policy head). */
export interface PermitInfo {
  policy: string;
  /** `Group::"g"`, `User::"u"` or `any principal`. */
  principal: string;
}

interface Candidate {
  label: string;
  principal: Principal;
}

/** `permit (principal,` or `permit (principal is User,`: the head names nobody, a `when` clause may. */
const UNCONSTRAINED_HEAD = /^\s*permit\s*\(\s*principal\s*(?:is\s+User\s*)?,/m;
const PERMIT = /^\s*permit\s*\(/m;
const LITERAL = /\b(Group|User)::"([^"]+)"/g;

/** Strips `@annotations` and `//` comments so the policy head is at the start. */
const body = (policy: string) =>
  policy
    .split('\n')
    .filter((l) => !/^\s*(\/\/|@)/.test(l))
    .join('\n');

/**
 * The principals named anywhere in permit policies – in the head, in `when`/`unless` clauses and in list forms – plus
 * one member of all groups a policy names together (for `principal in A … when { principal in B }`). Conditions on
 * attributes or context are not probed; such permits only show up for the principals they name.
 */
export function permitCandidates(policyTexts: string[]): Candidate[] {
  const out = new Map<string, Candidate>();
  const group = (ids: string[]) => {
    const sorted = [...new Set(ids)].sort();
    out.set(`G:${sorted.join('\u0000')}`, {
      label: sorted.map((g) => `Group::"${g}"`).join(' + '),
      principal: { id: 'bridge-probe-member', groups: sorted },
    });
  };
  policyTexts.forEach((text, n) => {
    for (const p of Object.values(splitPolicies(text, `probe${n}-`))) {
      const b = body(p);
      if (!PERMIT.test(b)) continue;
      if (UNCONSTRAINED_HEAD.test(b))
        out.set('*', { label: 'any principal', principal: { id: 'bridge-probe-anyone', groups: [] } });
      const groups: string[] = [];
      for (const [, type, id] of b.matchAll(LITERAL)) {
        if (type === 'Group') {
          groups.push(id!);
          group([id!]);
        } else out.set(`U:${id}`, { label: `User::"${id}"`, principal: { id: id!, groups: [] } });
      }
      if (new Set(groups).size > 1) group(groups);
    }
  });
  return [...out.values()];
}

/** Context in which a write is as allowed as it can be: approved by two different people, no kill switch. */
function bestCaseContext(action: PolicyAction): GateContext {
  if (action === 'read' || action === 'readSensitive' || action === 'revealSensitive')
    return PolicyEngine.emptyContext();
  return {
    approval: { status: 'approved', approver: 'bridge-probe-approver-1', secondApprover: 'bridge-probe-approver-2' },
    requiresSecondApproval: false,
    toolKilled: false,
    writesKilled: false,
  };
}

/**
 * Which permit policies allow `action` on a tool, and for whom. Asks the real Cedar engine once per principal named
 * in a permit policy, in the best case (approved by two other people, no kill switch), so forbids still apply.
 * Used for the data map; it does not grant anything.
 */
export function probePermits(
  engine: PolicyEngine,
  policyTexts: string[],
  req: { system: string; tool: string; action: PolicyAction },
): PermitInfo[] {
  const out: PermitInfo[] = [];
  const seen = new Set<string>();
  /** Policies a single principal already gets: a member of several groups adds nothing for them. */
  const single = new Set<string>();
  const candidates = permitCandidates(policyTexts).sort(
    (a, b) => a.principal.groups.length - b.principal.groups.length,
  );
  for (const c of candidates) {
    const combined = c.principal.groups.length > 1;
    const d = engine.decide({
      principal: c.principal,
      action: req.action,
      system: req.system,
      tool: req.tool,
      context: bestCaseContext(req.action),
    });
    if (d.effect !== 'allow') continue;
    for (const policy of d.policies) {
      if (combined && single.has(policy)) continue;
      if (!combined) single.add(policy);
      const key = `${policy}|${c.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ policy, principal: c.label });
    }
  }
  return out.sort((a, b) => a.policy.localeCompare(b.policy) || a.principal.localeCompare(b.principal));
}
