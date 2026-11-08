import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  scrubSecrets,
  scrubText,
  sha256Hex,
  type AuditLog,
  type Decision,
  type FieldSensitivity,
} from '@legacy-bridge/audit-log';
import { PiiGuard, PlaceholderError, type PseudonymSession, type Replacement } from '@legacy-bridge/pii-guard';
import { recordableParams, type Approval, type ApprovalStore } from './approvals.ts';
import type { KillSwitch } from './kill-switch.ts';
import type { RateLimiter } from './rate-limit.ts';
import { PolicyEngine, type Action, type GateContext, type GateFacts, type Principal } from './policy.ts';

export interface GateCall {
  principal: Principal;
  agent?: { client: string; model?: string };
  intent?: string;
  system: string;
  tool: string;
  /** Effective classification from the IR (unknown ⇒ critical). */
  classification: Action;
  descriptionHash?: string;
  /** Agent's parameters. Placeholders like [[IBAN_20c2]] are resolved only right before the adapter call. */
  params: Record<string, unknown>;
  sensitivity?: Record<string, FieldSensitivity>;
  /**
   * Sensitivity of result fields (from the IR output type). personal/secret values are pseudonymised unless Cedar
   * permits readSensitive; free-text detectors run on every string regardless.
   */
  resultSensitivity?: Record<string, FieldSensitivity>;
  /** Data categories of result fields (placeholder labels, e.g. person-name → PERSON). */
  resultCategories?: Record<string, string>;
  /** Data categories of input fields (labels for clear values recorded in the audit log). */
  categories?: Record<string, string>;
  /** Pseudonym session of the caller. Default: the Gatekeeper's PII guard session of the principal. */
  pii?: PseudonymSession;
  approvalId?: string;
  requiresSecondApproval?: boolean;
  correlationId?: string;
  /** Evidence shown on the approval screen (data only). */
  evidence?: Record<string, unknown>;
  /**
   * Opens no approval unless the dry run ran and did not fail (no `error`, no `valid: false`). For apps whose writes
   * cannot succeed after a failed dry run, so no human approves a change that cannot be written.
   */
  requireValidDryRun?: boolean;
  /**
   * Writes only: business facts for Cedar autoApprove rules (amount in minor units, currency, counterparty, labels).
   * Apps compute them from target-system data, never from the agent's free text.
   */
  facts?: GateFacts;
}

/**
 * What the Gatekeeper hands the target when it executes: the intent entry is written and, for writes, the approval
 * by a different person exists and was consumed. Adapters that must not commit without approval (RFC) check it.
 */
export interface GateExecution {
  correlationId: string;
  approval?: { id: string; approver: string; secondApprover?: string };
  /**
   * Set instead of `approval` when no human approved: a `write` that explicit Cedar autoApprove permits (listed here)
   * let run on its own. Never set for critical operations, above the four-eyes threshold or under a kill switch.
   */
  autoApproval?: { policies: string[] };
}

export interface GateTarget {
  invoke(
    params: Record<string, unknown>,
    execution?: GateExecution,
  ): Promise<{ data: unknown; documentNumber?: string }>;
  dryRun?(params: Record<string, unknown>): Promise<unknown>;
}

export type GateResult =
  | {
      status: 'ok';
      correlationId: string;
      data: unknown;
      documentNumber?: string;
      approvalId?: string;
      /** Cedar autoApprove permits that let this write run without a human approval. */
      autoApprovedBy?: string[];
    }
  | {
      status: 'pending';
      correlationId: string;
      approvalId: string;
      approvalUrl: string;
      dryRun?: unknown;
      message: string;
    }
  | { status: 'blocked'; correlationId: string; reason: string; policies: string[] }
  | { status: 'error'; correlationId: string; message: string };

export interface GatekeeperOptions {
  engine: PolicyEngine;
  book: AuditLog;
  approvals: ApprovalStore;
  killSwitch: KillSwitch;
  approvalUrl: (approvalId: string) => string;
  /** Per principal and tool. Rate-limited calls are recorded and blocked. */
  rateLimiter?: RateLimiter;
  /** Pseudonymisation of results and placeholder resolution. Default: an in-memory guard (always on). */
  piiGuard?: PiiGuard;
}

/** Audit log summary of what was pseudonymised: generic paths (`[].iban`) and labels, no values. */
export function pseudonymisedSummary(replaced: readonly Replacement[]): Array<{ path: string; label: string }> {
  const seen = new Map<string, { path: string; label: string }>();
  for (const r of replaced) {
    const path = r.path.replace(/\[\d+\]/g, '[]');
    seen.set(`${path}\u0000${r.label}`, { path, label: r.label });
  }
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path) || a.label.localeCompare(b.label));
}

/** Pseudonymised text, or a fixed sentence if that fails: a raw legacy message never leaves unchecked. */
function safeText(pii: PseudonymSession, text: string): string {
  try {
    return pii.pseudonymiseText(text).text;
  } catch {
    return 'The legacy system returned an error; its message was withheld because it could not be pseudonymised.';
  }
}

/**
 * Why a (pseudonymised) dry-run result counts as failed, or undefined if it passed.
 * A dry run passes only with a recognised success shape: `wouldSucceed: true` (RFC TESTRUN), `valid: true`
 * (copybook batch input) or `ok: true` (OData `Check…` function, SOAP local check), and no failure marker
 * (`error`, or `false` in any of those three fields). Anything else (no result, `null`, a string, `{}`) counts as
 * failed, because nothing confirms the change would succeed.
 */
function dryRunProblem(dryRun: unknown): string | undefined {
  if (dryRun === undefined) return 'the dry run returned no result, so nothing confirms the change would succeed.';
  if (!dryRun || typeof dryRun !== 'object' || Array.isArray(dryRun))
    return 'the dry run returned a result the bridge does not recognise as a success, so nothing confirms the change would succeed.';
  const d = dryRun as { valid?: unknown; ok?: unknown; wouldSucceed?: unknown; error?: unknown; message?: unknown };
  const text = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
  if (d.error !== undefined) return text(d.error, 'the dry run reported an error.');
  if (d.valid === false) return text(d.message, 'the dry run reported the change as invalid.');
  if (d.ok === false) return text(d.message, 'the check of the target system reported that the change would fail.');
  if (d.wouldSucceed === false) {
    const messages = (d as { messages?: unknown }).messages;
    const errors = Array.isArray(messages)
      ? messages
          .filter((m) => m && typeof m === 'object' && ['E', 'A'].includes(String((m as { type?: unknown }).type)))
          .map((m) => String((m as { message?: unknown }).message ?? '').trim())
          .filter(Boolean)
      : [];
    return errors.length ? `${errors.join('; ')}.` : 'the dry run reported that the change would not succeed.';
  }
  if (d.wouldSucceed === true || d.valid === true || d.ok === true) return undefined;
  return 'the dry run returned a result the bridge does not recognise as a success, so nothing confirms the change would succeed.';
}

/** The single path from an MCP tool call to a legacy system. */
export class Gatekeeper {
  readonly piiGuard: PiiGuard;

  constructor(private readonly o: GatekeeperOptions) {
    this.piiGuard = o.piiGuard ?? new PiiGuard();
  }

  get book(): AuditLog {
    return this.o.book;
  }

  get approvals(): ApprovalStore {
    return this.o.approvals;
  }

  async execute(call: GateCall, target: GateTarget): Promise<GateResult> {
    const isWrite = call.classification !== 'read';
    const pii = call.pii ?? this.piiGuard.session(call.principal.id);
    let approval: Approval | undefined;
    let approvalProblem: string | undefined;
    // An approval of this principal and tool links every attempt to its story, also a refused one (rejected, used).
    let story: string | undefined;
    if (call.approvalId) {
      approval = this.o.approvals.get(call.approvalId);
      if (approval && !this.checkBinding(approval, call)) story = approval.correlationId;
      approvalProblem = this.checkApproval(approval, call, pii);
      if (approvalProblem) approval = undefined;
    }
    const correlationId = story ?? call.correlationId ?? randomUUID();
    const sensitivity = call.sensitivity ?? {};
    const kill = this.o.killSwitch.state();
    const context: GateContext = {
      approval: {
        status: approval?.status ?? 'none',
        approver: approval?.approver ?? '',
        secondApprover: approval?.secondApprover ?? '',
      },
      requiresSecondApproval: approval?.requiresSecondApproval ?? call.requiresSecondApproval ?? false,
      toolKilled: kill.tools.includes(call.tool),
      writesKilled: kill.writesKilled,
      autoApproved: false,
      facts: (isWrite && call.facts) || { labels: [] },
    };
    const request = {
      principal: call.principal,
      action: call.classification,
      system: call.system,
      tool: call.tool,
      context,
    };
    let decision: Decision = this.o.engine.decide(request);

    // Belt and braces: the kill switch is also enforced in code, independent of policies.
    if (decision.effect === 'allow' && (context.toolKilled || (isWrite && context.writesKilled))) {
      decision = { effect: 'deny', policies: ['kill-switch'], reason: 'tool is blocked (kill switch)' };
    }
    if (approvalProblem) decision = { effect: 'deny', policies: decision.policies, reason: approvalProblem };
    // Every attempt costs a token, also denied ones (no brute forcing of approvals or policies).
    const limit = this.o.rateLimiter?.take(call.principal.id, `${call.system}/${call.tool}`);
    const limited = limit && !limit.ok ? limit.message : undefined;
    if (limited) decision = { effect: 'deny', policies: ['rate-limit'], reason: limited };

    // The one exception to "every write waits for a human": a write (never critical) that an explicit Cedar
    // autoApprove permit matches, below the four-eyes threshold, with no kill switch on, on a target that offers a
    // dry run (no human checks it, so the dry run must). The write is then asked again with autoApproved = true, so
    // every base forbid still applies. Without a dry run the write takes the normal approval route.
    let autoApprovedBy: string[] | undefined;
    if (
      call.classification === 'write' &&
      target.dryRun !== undefined &&
      !call.approvalId &&
      decision.effect === 'deny' &&
      !approvalProblem &&
      !limited &&
      !context.requiresSecondApproval &&
      !context.toolKilled &&
      !context.writesKilled
    ) {
      const auto = this.o.engine.decide({ ...request, action: 'autoApprove', classification: call.classification });
      if (auto.effect === 'allow' && auto.policies.length) {
        const again = this.o.engine.decide({ ...request, context: { ...context, autoApproved: true } });
        if (again.effect === 'allow') {
          autoApprovedBy = auto.policies;
          decision = { effect: 'allow', policies: [...new Set([...again.policies, ...auto.policies])] };
        }
      }
    }

    const effectiveParams = approval?.approvedParams ?? call.params;
    const common = {
      correlationId,
      principal: call.principal.id,
      ...(call.agent ? { agent: call.agent } : {}),
      tool: call.tool,
      system: call.system,
      ...(call.descriptionHash ? { descriptionHash: call.descriptionHash } : {}),
    };

    try {
      // Recorded with placeholders (as the agent sent them) or fingerprints, never with clear personal values.
      const recorded = pii.pseudonymise(recordableParams(effectiveParams, sensitivity, this.piiGuard.fingerprint), {
        ...(call.categories ? { categories: call.categories } : {}),
      }).data;
      this.o.book.append({
        ...common,
        kind: 'intent',
        ...(call.intent ? { intent: pii.pseudonymiseText(call.intent).text } : {}),
        params: recorded,
        decision,
        ...(autoApprovedBy ? { approval: { id: 'automatic', status: 'approved' as const, autoApprovedBy } } : {}),
        ...(isWrite && call.facts
          ? { data: { facts: pii.pseudonymise({ ...call.facts }).data as unknown as Record<string, unknown> } }
          : {}),
        ...(approval
          ? {
              approval: {
                id: approval.id,
                status: approval.status === 'consumed' ? ('approved' as const) : approval.status,
                ...(approval.approver ? { approver: approval.approver } : {}),
              },
            }
          : {}),
      });
    } catch (e) {
      // Fail-closed: no entry, no action.
      return { status: 'error', correlationId, message: `Call refused: ${(e as Error).message}` };
    }

    if (decision.effect === 'allow') {
      if (isWrite && !autoApprovedBy) {
        if (!approval) return this.outcomeBlocked(common, 'write without approval', decision.policies);
        try {
          this.o.approvals.consume(approval.id);
        } catch (e) {
          return this.outcomeBlocked(common, (e as Error).message, decision.policies);
        }
      }
      // Placeholders become real values only here, after the approval was consumed and right before the call.
      // Approved parameters resolve in the session the approval was opened in (bound to the same principal above),
      // so a reconnect or restart between request and approval does not strand the approved write.
      const resolved = this.resolveParams(
        this.approvalSession(approval) ?? pii,
        effectiveParams,
        common,
        decision.policies,
      );
      if ('blocked' in resolved) return resolved.blocked;
      // An auto-approved write runs only if the target's dry run passes. Its pseudonymised result goes into the
      // outcome entry, so the chain shows what was checked. A result that cannot be pseudonymised counts as failed.
      let autoDryRun: unknown;
      if (autoApprovedBy) {
        try {
          // Checked above already; a missing dry run would count as failed here as well (fail-closed).
          autoDryRun = target.dryRun ? scrubSecrets(await target.dryRun(resolved.params)) : undefined;
        } catch (e) {
          autoDryRun = { error: scrubText((e as Error).message ?? String(e)) };
        }
        try {
          if (autoDryRun !== undefined)
            autoDryRun = pii.pseudonymise(autoDryRun, {
              sensitivity,
              ...(call.categories ? { categories: call.categories } : {}),
            }).data;
        } catch {
          autoDryRun = { error: 'The dry-run result was withheld because it could not be pseudonymised.' };
        }
        const problem = target.dryRun
          ? dryRunProblem(autoDryRun)
          : 'the target offers no dry run to check the change against.';
        if (problem) {
          const message = `The dry run of ${call.tool} failed, so it was not executed: ${safeText(pii, problem)} Fix the request and try again; it runs automatically only when the dry run passes.`;
          return this.safeOutcome(
            common,
            { status: 'error', message },
            { status: 'error', correlationId, message },
            { dryRun: autoDryRun },
          );
        }
      }
      let res: { data: unknown; documentNumber?: string };
      try {
        // Only a consumed write approval is passed on; reads never look approved to the adapter.
        const execution: GateExecution = {
          correlationId,
          ...(isWrite && approval?.approver
            ? {
                approval: {
                  id: approval.id,
                  approver: approval.approver,
                  ...(approval.secondApprover ? { secondApprover: approval.secondApprover } : {}),
                },
              }
            : {}),
          ...(isWrite && autoApprovedBy ? { autoApproval: { policies: autoApprovedBy } } : {}),
        };
        // Secrets this process loaded never leave it, not even when a legacy system echoes them.
        res = scrubSecrets(await target.invoke(resolved.params, execution));
      } catch (e) {
        const message = safeText(pii, scrubText((e as Error).message ?? String(e)));
        return this.safeOutcome(common, { status: 'error', message }, { status: 'error', correlationId, message });
      }
      const result = {
        ...(res.documentNumber ? { documentNumber: res.documentNumber } : {}),
        responseHash: sha256Hex(canonicalJson(res.data ?? null)),
      };
      let out: { data: unknown; info?: Record<string, unknown> };
      try {
        out = this.protectResult(request, pii, res.data, call);
      } catch (e) {
        const message = `The call was executed, but its result was withheld because it could not be pseudonymised: ${(e as Error).message}`;
        return this.safeOutcome(
          common,
          { status: 'error', ...result, message },
          { status: 'error', correlationId, message },
        );
      }
      try {
        this.o.book.append({
          ...common,
          kind: 'outcome',
          result: { status: 'ok', ...result },
          ...(out.info || autoApprovedBy
            ? { data: { ...(out.info ?? {}), ...(autoApprovedBy ? { dryRun: autoDryRun } : {}) } }
            : {}),
        });
      } catch (e) {
        return { status: 'error', correlationId, message: `Outcome not recorded: ${(e as Error).message}` };
      }
      return {
        status: 'ok',
        correlationId,
        data: out.data,
        ...(res.documentNumber ? { documentNumber: res.documentNumber } : {}),
        ...(approval ? { approvalId: approval.id } : {}),
        ...(autoApprovedBy ? { autoApprovedBy } : {}),
      };
    }

    // Denied. If an approval by someone else would make it pass, open (or report) an approval request.
    if (isWrite && !approvalProblem && !limited) {
      const existingPending = call.approvalId ? this.o.approvals.get(call.approvalId) : undefined;
      if (existingPending?.status === 'pending' && !this.checkBinding(existingPending, call)) {
        return this.pendingResult(existingPending, 'Still waiting for approval.', common);
      }
      if (!call.approvalId && this.requestable(request)) {
        // No human should approve something that cannot run: placeholders must resolve in this session now.
        const resolved = this.resolveParams(pii, call.params, common, decision.policies);
        if ('blocked' in resolved) return resolved.blocked;
        let dryRun: unknown;
        if (target.dryRun) {
          try {
            dryRun = scrubSecrets(await target.dryRun(resolved.params));
          } catch (e) {
            dryRun = { error: scrubText((e as Error).message) };
          }
          try {
            dryRun = pii.pseudonymise(dryRun, {
              sensitivity,
              ...(call.categories ? { categories: call.categories } : {}),
            }).data;
          } catch {
            dryRun = { error: 'The dry-run result was withheld because it could not be pseudonymised.' };
          }
        }
        if (call.requireValidDryRun) {
          const problem = target.dryRun
            ? dryRunProblem(dryRun)
            : 'the target offers no dry run to check the change against.';
          if (problem) {
            const message = `The dry run of ${call.tool} failed, so no approval was opened: ${problem} Fix the request and propose it again.`;
            return this.safeOutcome(common, { status: 'error', message }, { status: 'error', correlationId, message });
          }
        }
        let created: Approval;
        try {
          created = this.o.approvals.create({
            correlationId,
            system: call.system,
            tool: call.tool,
            principal: call.principal.id,
            ...(call.intent ? { intent: call.intent } : {}),
            params: call.params,
            sensitivity,
            requiresSecondApproval: call.requiresSecondApproval ?? false,
            piiSession: pii.id,
            ...(call.principal.issuedBy && call.principal.issuedBy !== call.principal.id
              ? { tokenIssuedBy: call.principal.issuedBy }
              : {}),
            ...(dryRun !== undefined ? { dryRun } : {}),
            ...(call.evidence ? { evidence: call.evidence } : {}),
          });
        } catch (e) {
          // Nothing to approve was opened, but the intent above is closed with an outcome (two entries per action).
          const message = `Call refused: ${(e as Error).message}`;
          return this.safeOutcome(common, { status: 'error', message }, { status: 'error', correlationId, message });
        }
        return this.pendingResult(created, 'A second person must approve this change.', common);
      }
    }
    return this.outcomeBlocked(common, decision.reason ?? 'denied', decision.policies);
  }

  /**
   * Clear values unless Cedar permits readSensitive. Without the permit every personal/secret field, every known
   * value and every detector hit becomes a placeholder; with it, the outcome records which policies unmasked what.
   */
  private protectResult(
    request: Parameters<PolicyEngine['decide']>[0],
    pii: PseudonymSession,
    data: unknown,
    call: GateCall,
  ): { data: unknown; info?: Record<string, unknown> } {
    const fields = { sensitivity: call.resultSensitivity ?? {}, categories: call.resultCategories ?? {} };
    const unmask = this.o.engine.decide({ ...request, action: 'readSensitive' });
    if (unmask.effect === 'allow')
      return pii.scan(data, fields).length ? { data, info: { unmaskedBy: unmask.policies } } : { data };
    const p = pii.pseudonymise(data, fields);
    return p.replaced.length ? { data: p.data, info: { pseudonymised: pseudonymisedSummary(p.replaced) } } : { data };
  }

  private resolveParams(
    pii: PseudonymSession,
    params: Record<string, unknown>,
    common: { correlationId: string; principal: string; tool: string; system: string },
    policies: string[],
  ): { params: Record<string, unknown> } | { blocked: GateResult } {
    try {
      return { params: pii.resolve(params).data };
    } catch (e) {
      const reason =
        e instanceof PlaceholderError
          ? e.message
          : `The placeholders in the parameters could not be resolved (${(e as Error).message}). Try again later or ask a human to enter the values.`;
      return { blocked: this.outcomeBlocked(common, reason, [...policies, 'pii-guard']) };
    }
  }

  /** Would the request pass with a valid approval by other people? Evaluated by Cedar, not duplicated in code. */
  private requestable(req: Parameters<PolicyEngine['decide']>[0]): boolean {
    const others = ['\u0000approver-a', '\u0000approver-b'];
    const hypothetical: GateContext = {
      ...req.context,
      approval: { status: 'approved', approver: others[0]!, secondApprover: others[1]! },
    };
    return this.o.engine.decide({ ...req, context: hypothetical }).effect === 'allow';
  }

  private checkBinding(a: Approval, call: GateCall): string | undefined {
    if (a.tool !== call.tool || a.system !== call.system) return `Approval ${a.id} belongs to a different tool.`;
    if (a.principal !== call.principal.id) return `Approval ${a.id} belongs to a different principal.`;
    return undefined;
  }

  /** The PII session recorded on an approval, if it is well-formed (approval files are local state). */
  private approvalSession(a: Approval | undefined): PseudonymSession | undefined {
    if (!a?.piiSession) return undefined;
    try {
      return this.piiGuard.sessionById(a.piiSession);
    } catch {
      return undefined;
    }
  }

  private checkApproval(a: Approval | undefined, call: GateCall, pii: PseudonymSession): string | undefined {
    if (!a) return `Approval ${call.approvalId} not found.`;
    const binding = this.checkBinding(a, call);
    if (binding) return binding;
    if (a.status === 'pending') return undefined;
    if (a.status === 'rejected') {
      // Free text a human typed: it reaches the agent and the chain only pseudonymised (rule 11).
      let reason: string;
      try {
        reason = a.reason ? pii.pseudonymiseText(a.reason).text : 'no reason given';
      } catch {
        reason = 'the reason was withheld because it could not be pseudonymised; read it on the approval screen';
      }
      return `Approval ${a.id} was rejected: ${reason.replace(/[.\s]+$/, '')}.`;
    }
    if (a.status === 'consumed') return `Approval ${a.id} was already used.`;
    if (this.o.approvals.isExpired(a)) return `Approval ${a.id} expired at ${a.expiresAt}.`;
    return undefined;
  }

  private pendingResult(
    a: Approval,
    message: string,
    common: { correlationId: string; principal: string; tool: string; system: string },
  ): GateResult {
    const url = this.o.approvalUrl(a.id);
    return this.safeOutcome(
      { ...common, correlationId: a.correlationId },
      { status: 'pending', message: `approval ${a.id}` },
      {
        status: 'pending',
        correlationId: a.correlationId,
        approvalId: a.id,
        approvalUrl: url,
        ...(a.dryRun !== undefined ? { dryRun: a.dryRun } : {}),
        message,
      },
    );
  }

  private outcomeBlocked(
    common: { correlationId: string; principal: string; tool: string; system: string },
    reason: string,
    policies: string[],
  ): GateResult {
    return this.safeOutcome(
      common,
      { status: 'blocked', message: reason },
      {
        status: 'blocked',
        correlationId: common.correlationId,
        reason,
        policies,
      },
    );
  }

  private safeOutcome(
    common: { correlationId: string; principal: string; tool: string; system: string },
    result: { status: 'ok' | 'error' | 'blocked' | 'pending'; message?: string },
    ret: GateResult,
    data?: Record<string, unknown>,
  ): GateResult {
    try {
      this.o.book.append({ ...common, kind: 'outcome', result, ...(data ? { data } : {}) });
      return ret;
    } catch (e) {
      return {
        status: 'error',
        correlationId: common.correlationId,
        message: `Outcome not recorded: ${(e as Error).message}`,
      };
    }
  }
}
