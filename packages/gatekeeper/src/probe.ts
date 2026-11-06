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

const HEAD = /^\s*permit\s*\(\s*principal\s*(?:(in|==)\s*(Group|User)::"([^"]+)")?/m;

/** Strips `@annotations` and `//` comments so the policy head is at the start. */
const body = (policy: string) =>
  policy
    .split('\n')
    .filter((l) => !/^\s*(\/\/|@)/.test(l))
    .join('\n');

/** The principals named in the heads of all permit policies (the only ones that can ever be allowed). */
export function permitCandidates(policyTexts: string[]): Candidate[] {
  const out = new Map<string, Candidate>();
  policyTexts.forEach((text, n) => {
    for (const p of Object.values(splitPolicies(text, `probe${n}-`))) {
      const m = HEAD.exec(body(p));
      if (!m) continue;
      const [, op, type, id] = m;
      if (!op) out.set('*', { label: 'any principal', principal: { id: 'necro-probe-anyone', groups: [] } });
      else if (type === 'Group')
        out.set(`G:${id}`, { label: `Group::"${id}"`, principal: { id: 'necro-probe-member', groups: [id!] } });
      else out.set(`U:${id}`, { label: `User::"${id}"`, principal: { id: id!, groups: [] } });
    }
  });
  return [...out.values()];
}

/** Context in which a write is as allowed as it can be: approved by two different people, no kill switch. */
function bestCaseContext(action: PolicyAction): GateContext {
  if (action === 'read' || action === 'readSensitive' || action === 'revealSensitive')
    return PolicyEngine.emptyContext();
  return {
    approval: { status: 'approved', approver: 'necro-probe-approver-1', secondApprover: 'necro-probe-approver-2' },
    requiresSecondApproval: false,
    toolKilled: false,
    writesKilled: false,
  };
}

/**
 * Which permit policies allow `action` on a tool, and for whom. Asks the real Cedar engine once per principal named
 * in a permit head, in the best case (approved by two other people, no kill switch), so forbids still apply.
 * Used for the data map; it does not grant anything.
 */
export function probePermits(
  engine: PolicyEngine,
  policyTexts: string[],
  req: { system: string; tool: string; action: PolicyAction },
): PermitInfo[] {
  const out: PermitInfo[] = [];
  const seen = new Set<string>();
  for (const c of permitCandidates(policyTexts)) {
    const d = engine.decide({
      principal: c.principal,
      action: req.action,
      system: req.system,
      tool: req.tool,
      context: bestCaseContext(req.action),
    });
    if (d.effect !== 'allow') continue;
    for (const policy of d.policies) {
      const key = `${policy}|${c.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ policy, principal: c.label });
    }
  }
  return out.sort((a, b) => a.policy.localeCompare(b.policy) || a.principal.localeCompare(b.principal));
}
