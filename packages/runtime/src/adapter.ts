import type { BridgeIR, Operation } from '@legacy-bridge/ir';
import type { KnownValueSet } from '@legacy-bridge/pii-guard';

export interface InvokeContext {
  /** Pseudonymous principal on whose behalf the agent acts. Adapters must use their own credentials. */
  principal: string;
  correlationId?: string;
  /**
   * Set by the Gatekeeper only for writes whose approval by a different person exists and was consumed (the intent
   * entry is already in the audit log). Adapters that commit (RFC BAPI_TRANSACTION_COMMIT) refuse without it.
   */
  approval?: { id: string; approver: string; secondApprover?: string };
  /**
   * Set by the Gatekeeper instead of `approval` for a `write` that explicit Cedar autoApprove permits (listed here) let
   * run without a human; the intent entry naming them is already in the audit log. Never set for critical operations.
   */
  autoApproval?: { policies: string[] };
}

export interface InvokeResult {
  data: unknown;
  /** Document number in the target system (e.g. SAP condition record) – stored in the audit log. */
  documentNumber?: string;
  /** Opaque cursor for the next page, if any. */
  nextCursor?: string;
}

/**
 * The adapter contract – the whole skeleton in three functions.
 * Adapters never talk to the Gatekeeper or the audit log; the runtime wraps every call.
 */
export interface Adapter {
  describe(): BridgeIR | Promise<BridgeIR>;
  invoke(op: Operation, input: Record<string, unknown>, ctx: InvokeContext): Promise<InvokeResult>;
  dryRun?(op: Operation, input: Record<string, unknown>, ctx: InvokeContext): Promise<unknown>;
  /**
   * Optional: values the adapter knows to be personal data (e.g. names of a master data file), per data subject.
   * The PII guard pseudonymises them wherever they appear, also inside free text.
   */
  knownValues?(): KnownValueSet[] | Promise<KnownValueSet[]>;
}

/** In-memory adapter for tests and demos: reads echo, writes are stored with ECHO-<n> document numbers. */
export class EchoAdapter implements Adapter {
  readonly stored: unknown[] = [];

  constructor(private readonly ir: BridgeIR) {}

  describe(): BridgeIR {
    return this.ir;
  }

  async invoke(op: Operation, input: Record<string, unknown>): Promise<InvokeResult> {
    if (op.classification === 'read') return { data: { message: input.message } };
    this.stored.push(input.message);
    return { data: { stored: input.message }, documentNumber: `ECHO-${this.stored.length}` };
  }

  async dryRun(_op: Operation, input: Record<string, unknown>): Promise<unknown> {
    return { wouldStore: input.message, valid: typeof input.message === 'string' };
  }
}
