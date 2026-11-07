import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAuthorized, policySetTextToParts, validate } from '@cedar-policy/cedar-wasm/nodejs';

const POLICY_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'policies');
export const BASE_POLICIES = readFileSync(join(POLICY_DIR, 'base.cedar'), 'utf8');
export const CEDAR_SCHEMA = readFileSync(join(POLICY_DIR, 'schema.cedarschema'), 'utf8');

export type Action = 'read' | 'write' | 'critical';
/**
 * `readSensitive` is only asked for when a result holds personal/secret fields; `revealSensitive` when a person
 * reveals one masked value on the approval screen. Nothing permits either by default.
 */
export type PolicyAction = Action | 'readSensitive' | 'revealSensitive';

export interface Principal {
  id: string;
  groups: string[];
  /**
   * Who issued the credential (token) this principal authenticated with, if someone other than the principal did.
   * That person can never approve the principal's requests (four eyes). Not used by Cedar.
   */
  issuedBy?: string;
}

export interface GateContext {
  approval: { status: string; approver: string; secondApprover: string };
  requiresSecondApproval: boolean;
  toolKilled: boolean;
  writesKilled: boolean;
}

export interface DecisionRequest {
  principal: Principal;
  action: PolicyAction;
  system: string;
  tool: string;
  context: GateContext;
}

export interface Decision {
  effect: 'allow' | 'deny';
  policies: string[];
  reason?: string;
}

/** Splits a Cedar policy set into `{id: text}` using each policy's `@id` annotation. */
export function splitPolicies(text: string, fallbackPrefix: string): Record<string, string> {
  const parts = policySetTextToParts(text);
  if (parts.type !== 'success') {
    throw new Error(`Cedar policies do not parse: ${parts.errors.map((e) => e.message).join('; ')}`);
  }
  const out: Record<string, string> = {};
  parts.policies.forEach((p, i) => {
    const id = /@id\(\s*"([^"]+)"\s*\)/.exec(p)?.[1] ?? `${fallbackPrefix}${i}`;
    if (out[id]) throw new Error(`Duplicate Cedar policy id "${id}".`);
    out[id] = p;
  });
  if (parts.policy_templates.length) throw new Error('Cedar policy templates are not supported.');
  return out;
}

export class PolicyEngine {
  private constructor(private readonly policies: Record<string, string>) {}

  /** Loads base policies plus app policies. Base policy ids are reserved and cannot be overridden. */
  static load(opts: { appPolicies?: string[]; validate?: boolean } = {}): PolicyEngine {
    const base = splitPolicies(BASE_POLICIES, 'base');
    const merged: Record<string, string> = { ...base };
    (opts.appPolicies ?? []).forEach((text, n) => {
      for (const [id, p] of Object.entries(splitPolicies(text, `app${n}-`))) {
        if (id.startsWith('base-') || base[id]) throw new Error(`Policy id "${id}" is reserved for base policies.`);
        if (merged[id]) throw new Error(`Duplicate Cedar policy id "${id}".`);
        merged[id] = p;
      }
    });
    const engine = new PolicyEngine(merged);
    if (opts.validate !== false) {
      const errors = engine.validationErrors();
      if (errors.length) throw new Error(`Cedar policies do not match the schema:\n${errors.join('\n')}`);
    }
    return engine;
  }

  static emptyContext(): GateContext {
    return {
      approval: { status: 'none', approver: '', secondApprover: '' },
      requiresSecondApproval: false,
      toolKilled: false,
      writesKilled: false,
    };
  }

  policyIds(): string[] {
    return Object.keys(this.policies);
  }

  validationErrors(): string[] {
    const r = validate({ schema: CEDAR_SCHEMA, policies: { staticPolicies: this.policies } });
    if (r.type !== 'success') return r.errors.map((e) => e.message);
    return r.validationErrors.map((e) => `${e.policyId}: ${e.error.message}`);
  }

  /** Default deny; any evaluation error denies (fail-closed). */
  decide(req: DecisionRequest): Decision {
    const resourceId = `${req.system}/${req.tool}`;
    const groups = [...new Set(req.principal.groups)];
    const answer = isAuthorized({
      principal: { type: 'User', id: req.principal.id },
      action: { type: 'Action', id: req.action },
      resource: { type: 'Tool', id: resourceId },
      context: req.context as unknown as Record<string, never>,
      policies: { staticPolicies: this.policies },
      entities: [
        {
          uid: { type: 'User', id: req.principal.id },
          attrs: { id: req.principal.id },
          parents: groups.map((g) => ({ type: 'Group', id: g })),
        },
        ...groups.map((g) => ({ uid: { type: 'Group', id: g }, attrs: {}, parents: [] })),
        {
          uid: { type: 'Tool', id: resourceId },
          attrs: { classification: req.action, system: req.system },
          parents: [{ type: 'System', id: req.system }],
        },
        { uid: { type: 'System', id: req.system }, attrs: {}, parents: [] },
      ],
    });
    if (answer.type !== 'success') {
      return {
        effect: 'deny',
        policies: [],
        reason: `policy evaluation failed: ${answer.errors.map((e) => e.message).join('; ')}`,
      };
    }
    const { decision, diagnostics } = answer.response;
    if (diagnostics.errors.length) {
      return {
        effect: 'deny',
        policies: diagnostics.errors.map((e) => e.policyId),
        reason: `policy error (fail-closed): ${diagnostics.errors.map((e) => e.error.message).join('; ')}`,
      };
    }
    if (decision === 'allow') return { effect: 'allow', policies: diagnostics.reason };
    return {
      effect: 'deny',
      policies: diagnostics.reason,
      reason: diagnostics.reason.length
        ? `forbidden by ${diagnostics.reason.join(', ')}`
        : 'no policy permits this (default deny)',
    };
  }
}
