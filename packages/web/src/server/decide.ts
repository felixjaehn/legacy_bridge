import type { Approval, ApprovalStore } from '@legacy-bridge/gatekeeper';
import type { DemoUser } from './users.ts';
import { isSensitiveParam } from './sensitive.ts';
import { changeSummary, checkCorrections, comparisonOf, parseFormValue } from './view.ts';

export interface DecisionInput {
  verdict: unknown;
  corrections?: unknown;
  reason?: unknown;
}

export type DecisionResult =
  { ok: true; approval: Approval } | { ok: false; status: 400 | 403 | 404 | 409 | 500; message: string };

const fail = (status: 400 | 403 | 404 | 409 | 500, message: string): DecisionResult => ({ ok: false, status, message });

/** Turns corrections of sensitive fields into placeholders before they are checked and stored. */
export type ProtectCorrections = (
  a: Approval,
  corrections: Record<string, unknown>,
) => { ok: true; corrections: Record<string, unknown> } | { ok: false; message: string };

/**
 * Reads `approved.<field>` inputs of the decision form. A sensitive field is shown masked with an empty input:
 * empty means "keep the agent's value".
 */
export function correctionsFromForm(
  a: Approval,
  form: Record<string, unknown>,
): { ok: true; corrections: Record<string, unknown> } | { ok: false; message: string } {
  const corrections: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(form)) {
    if (!key.startsWith('approved.') || typeof raw !== 'string') continue;
    const field = key.slice('approved.'.length);
    if (Object.hasOwn(a.params, field) && isSensitiveParam(a, field) && raw === '') continue;
    const proposed = Object.hasOwn(a.params, field) ? a.params[field] : raw;
    const parsed = parseFormValue(field, proposed, raw);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    corrections[field] = parsed.value;
  }
  return { ok: true, corrections };
}

/**
 * Validates a human decision and hands it to the ApprovalStore, which writes it to the audit log.
 * The approver is always the logged-in user, never a value from the request body. Without `protect`, corrections of
 * sensitive fields are refused.
 */
export function decideApproval(
  store: ApprovalStore,
  user: DemoUser,
  id: string,
  input: DecisionInput,
  protect?: ProtectCorrections,
): DecisionResult {
  const a = store.get(id);
  if (!a) return fail(404, `No approval ${id}. Check the link the agent gave you.`);
  if (user.id === a.principal) return fail(403, 'You cannot approve your own request. A second person must decide.');
  if (a.tokenIssuedBy === user.id)
    return fail(
      403,
      `You issued the token this request was made with on behalf of ${a.principal}, so you cannot decide it. A different person must decide.`,
    );
  if (!user.roles.includes('approver'))
    return fail(403, `${user.id} is not an approver. Ask an approver to review this change.`);
  if (a.status !== 'pending') return fail(409, `This approval is already ${a.status}. Nothing was changed.`);
  if (store.isExpired(a))
    return fail(409, `This approval expired at ${a.expiresAt}. Ask the requester to start the change again.`);
  if (a.approver === user.id)
    return fail(403, 'You already gave the first approval. The second approval must come from a different person.');

  const verdict = input.verdict;
  if (verdict !== 'approve' && verdict !== 'reject') return fail(400, 'Choose approve or reject.');
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (verdict === 'reject' && !reason)
    return fail(400, 'A reason is required to reject. Tell the requester what to change.');

  let corrections: Record<string, unknown> = {};
  if (verdict === 'approve' && input.corrections !== undefined) {
    if (!input.corrections || typeof input.corrections !== 'object' || Array.isArray(input.corrections))
      return fail(400, 'Corrections must be an object of parameter name to approved value.');
    const protectedInput = protect
      ? protect(a, input.corrections as Record<string, unknown>)
      : { ok: true as const, corrections: input.corrections as Record<string, unknown> };
    if (!protectedInput.ok) return fail(400, protectedInput.message);
    const checked = checkCorrections(a, protectedInput.corrections);
    if (!checked.ok) return fail(400, checked.message);
    corrections = checked.corrections;
    if (a.approver && Object.keys(corrections).length)
      return fail(400, 'The second approver can approve or reject, but not change values.');
    const summary = changeSummary(a);
    const threshold = summary?.comparison?.threshold;
    if (summary && threshold !== undefined && !a.requiresSecondApproval && Object.keys(corrections).length) {
      // A correction must not sneak a change past the four-eyes threshold that the app computed.
      const c = summary.comparison!;
      const d = comparisonOf(summary, { ...(a.approvedParams ?? a.params), ...corrections });
      // Without a reference value the deviation cannot be computed, so a single approver cannot change the compared
      // values at all (fail-closed); other fields stay correctable.
      if (!d && (Object.hasOwn(corrections, c.field) || (c.per !== undefined && Object.hasOwn(corrections, c.per))))
        return fail(
          400,
          `This request has no reference value, so a correction of ${c.field} cannot be checked against the ${(threshold * 100).toFixed(0)} % threshold that needs two approvers. Reject the request and ask for a new one with the right value.`,
        );
      if (d?.aboveThreshold)
        return fail(
          400,
          `This correction moves the value ${Number.isFinite(d.ratio) ? `${(d.ratio * 100).toFixed(1)} %` : 'by an unknown amount'} away from the reference value, above the ${(threshold * 100).toFixed(0)} % threshold that needs two approvers. Reject the request and ask for a new one with the right value.`,
        );
    }
  }

  try {
    const approval = store.decide(id, {
      approver: user.id,
      verdict,
      ...(Object.keys(corrections).length ? { corrections } : {}),
      ...(reason ? { reason } : {}),
    });
    return { ok: true, approval };
  } catch (e) {
    // Store rules (self-approval, four eyes, state) are re-checked there; an audit log failure blocks the decision.
    const message = (e as Error).message;
    const status = /own request|different person/.test(message) ? 403 : /already|expired/.test(message) ? 409 : 500;
    return fail(status, `Decision not recorded: ${message}`);
  }
}
