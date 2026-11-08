/**
 * RFC/BAPI adapter. Reads are plain calls. Writes run in one RFC session: the BAPI, then BAPI_TRANSACTION_COMMIT –
 * and the commit is only sent when the Gatekeeper handed over a consumed approval by a different person
 * (ctx.approval). Dry runs set TESTRUN and are always rolled back. RETURN messages of type E/A become plain-English
 * errors and nothing is committed.
 */
import { effectiveClassification, type BridgeIR, type Operation } from '@legacy-bridge/ir';
import { AbapValueError, fromAbap, toAbap } from './abap.ts';
import type { RfcBinding } from './signature.ts';
import { loadTransport, type RfcConnection, type RfcParams, type RfcTransport } from './transport.ts';

export interface RfcAdapterConfig {
  /** A ready transport (tests, contract mocks). */
  transport?: RfcTransport;
  /** Module exporting createRfcTransport(options, secret), resolved from baseDir, e.g. "@legacy-bridge/sap-mock/rfc". */
  transportModule?: string;
  /** Non-secret connection settings handed to the transport module (host, system number, client, ...). */
  transportOptions?: Record<string, unknown>;
  /** Directory transportModule is resolved from; the runtime passes the generated server directory. */
  baseDir?: string;
  /** Secret lookup (env or OS keychain) for transport credentials. */
  secret?: (name: string) => string | undefined;
  /** Accepted for symmetry with HTTP adapters; RFC does not use HTTP. */
  fetch?: unknown;
}

export interface RfcContext {
  principal: string;
  correlationId?: string;
  approval?: { id: string; approver: string; secondApprover?: string };
  /** A Gatekeeper auto approval: the Cedar autoApprove permits that let this write run without a human. */
  autoApproval?: { policies: string[] };
}

export interface ReturnMessage {
  type: string;
  id?: string;
  number?: string;
  message: string;
}

const ERROR_TYPES = new Set(['E', 'A', 'X']);

/** Collects BAPIRET2-like messages from a RETURN structure or table. */
export function returnMessages(out: RfcParams, param = 'RETURN'): ReturnMessage[] {
  const raw = out[param];
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  return rows
    .map((r) => r as Record<string, unknown>)
    .filter((r) => String(r.TYPE ?? '').trim() !== '')
    .map((r) => ({
      type: String(r.TYPE).trim(),
      ...(r.ID ? { id: String(r.ID).trim() } : {}),
      ...(r.NUMBER ? { number: String(r.NUMBER).trim() } : {}),
      message: String(r.MESSAGE ?? '').trim(),
    }));
}

const errorsOf = (m: ReturnMessage[]) => m.filter((x) => ERROR_TYPES.has(x.type));
const describeMessages = (m: ReturnMessage[]) =>
  m
    .map((x) => `${x.message || 'no message text'}${x.id ? ` (${x.id} ${x.number ?? ''})`.replace(' )', ')') : ''}`)
    .join('; ');

export class RfcAdapter {
  private transportPromise: Promise<RfcTransport> | undefined;

  constructor(
    private readonly ir: BridgeIR,
    private readonly cfg: RfcAdapterConfig = {},
  ) {}

  describe(): BridgeIR {
    return this.ir;
  }

  private binding(op: Operation): RfcBinding {
    const b = op.binding as unknown as RfcBinding;
    if (b.protocol !== 'rfc')
      throw new Error(`${op.toolName} is not an RFC operation. Check that ir.json belongs to this adapter.`);
    return b;
  }

  private transport(): Promise<RfcTransport> {
    if (this.cfg.transport) return Promise.resolve(this.cfg.transport);
    if (!this.cfg.transportModule)
      return Promise.reject(
        new Error(
          `No RFC transport configured for ${this.ir.system.name}. Set adapter.transportModule in bridge.config.json (e.g. "@legacy-bridge/sap-mock/rfc" for the in-repo mock, or your local SAP NW RFC module).`,
        ),
      );
    this.transportPromise ??= loadTransport(
      this.cfg.transportModule,
      this.cfg.baseDir ?? process.cwd(),
      this.cfg.transportOptions ?? {},
      this.cfg.secret ?? (() => undefined),
    );
    return this.transportPromise;
  }

  /** IR input → RFC importing/changing/tables values. Unknown inputs (cursor, audit fields) are not sent. */
  private encode(op: Operation, b: RfcBinding, input: Record<string, unknown>): RfcParams {
    const params: RfcParams = {};
    try {
      for (const p of b.params) {
        if (p.name === b.testRun) continue;
        const sent =
          p.direction === 'importing' ||
          p.direction === 'changing' ||
          (p.direction === 'tables' && p.tableDirection !== 'out');
        if (!sent || input[p.name] === undefined) continue;
        params[p.name] = toAbap(p.type, input[p.name], p.name);
      }
    } catch (e) {
      if (e instanceof AbapValueError)
        throw new Error(`${op.toolName} was not called: ${e.message} Nothing was sent to ${this.ir.system.name}.`, {
          cause: e,
        });
      throw e;
    }
    return params;
  }

  private decode(b: RfcBinding, out: RfcParams): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    for (const p of b.params) {
      const returned =
        p.direction === 'exporting' ||
        p.direction === 'changing' ||
        (p.direction === 'tables' && p.tableDirection !== 'in');
      if (returned) data[p.name] = fromAbap(p.type, out[p.name]);
    }
    return data;
  }

  private async session<T>(fn: (c: RfcConnection) => Promise<T>): Promise<T> {
    const conn = await (await this.transport()).open();
    try {
      return await fn(conn);
    } finally {
      await conn.close();
    }
  }

  /**
   * The commit gate: no approval by a different person (or Gatekeeper auto approval under a named Cedar policy), no
   * commit – and not even the BAPI call.
   */
  private requireApproval(op: Operation, b: RfcBinding, ctx: RfcContext | undefined): void {
    const a = ctx?.approval;
    const auto = ctx?.autoApproval?.policies;
    if (Array.isArray(auto) && auto.length && auto.every((p) => typeof p === 'string' && p.trim())) return;
    if (!a || !a.id || !a.approver || a.approver === ctx.principal)
      throw new Error(
        `${b.functionModule} changes data in ${this.ir.system.name} and needs an approval by a second person before ${b.commit ? b.commitFunction : 'it'} may run. Nothing was sent. Call ${op.toolName} through the Legacy Bridge server so the Gatekeeper can ask for approval.`,
      );
  }

  async invoke(
    op: Operation,
    input: Record<string, unknown>,
    ctx?: RfcContext,
  ): Promise<{ data: unknown; documentNumber?: string }> {
    const b = this.binding(op);
    const isWrite = effectiveClassification(op) !== 'read';
    if (isWrite) this.requireApproval(op, b, ctx);
    const params = this.encode(op, b, input);
    if (b.testRun) params[b.testRun] = '';
    return this.session(async (conn) => {
      const out = await conn.call(b.functionModule, params);
      const messages = returnMessages(out);
      const errors = errorsOf(messages);
      if (errors.length) {
        if (isWrite) await conn.call(b.rollbackFunction, {});
        throw new Error(
          `${this.ir.system.name} rejected ${b.functionModule}: ${describeMessages(errors)}. ${isWrite ? 'Nothing was committed. ' : ''}Check the input values and try again.`,
        );
      }
      if (isWrite && b.commit) {
        const done = await conn.call(b.commitFunction, { WAIT: 'X' });
        const commitErrors = errorsOf(returnMessages(done));
        if (commitErrors.length)
          throw new Error(
            `${this.ir.system.name} could not commit ${b.functionModule}: ${describeMessages(commitErrors)}. The change was not saved; ask the SAP basis team to check the update task.`,
          );
      }
      const data = this.decode(b, out);
      const doc = b.documentNumber ? String(data[b.documentNumber] ?? '').trim() : '';
      return { data, ...(isWrite && doc ? { documentNumber: doc } : {}) };
    });
  }

  /** TESTRUN = 'X', then rollback. Never commits, needs no approval, and reports errors instead of throwing. */
  async dryRun(op: Operation, input: Record<string, unknown>, _ctx?: RfcContext): Promise<unknown> {
    const b = this.binding(op);
    if (!b.testRun)
      throw new Error(`${b.functionModule} has no test run parameter, so a side-effect-free check is not possible.`);
    const params = { ...this.encode(op, b, input), [b.testRun]: 'X' };
    return this.session(async (conn) => {
      const out = await conn.call(b.functionModule, params);
      await conn.call(b.rollbackFunction, {});
      const messages = returnMessages(out);
      return { testRun: true, wouldSucceed: errorsOf(messages).length === 0, messages };
    });
  }
}
