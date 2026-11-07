import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { createRequestStateCodec, type RequestStateCodec } from '@modelcontextprotocol/server';
import { AuditLog, PiiVault } from '@legacy-bridge/audit-log';
import {
  ApprovalStore,
  DEFAULT_RATE_LIMIT,
  Gatekeeper,
  KillSwitch,
  PolicyEngine,
  RateLimiter,
  type RateLimitOptions,
} from '@legacy-bridge/gatekeeper';
import { PiiGuard, VaultMappingStore } from '@legacy-bridge/pii-guard';

/** Local state root (`BRIDGE_HOME`, default `./.bridge`). Never committed. */
export function bridgeHome(): string {
  return resolve(process.env.BRIDGE_HOME ?? join(process.cwd(), '.bridge'));
}

export function statePaths(home = bridgeHome()) {
  return {
    home,
    book: join(home, 'audit-log'),
    approvals: join(home, 'approvals'),
    killSwitch: join(home, 'kill-switch.json'),
    anchorKey: join(home, 'keys', 'anchor.ed25519.pem'),
    requestStateKey: join(home, 'keys', 'request-state.key'),
    /** PII vault (per-subject AES-256-GCM keys) and placeholder index of the PII guard. */
    pii: join(home, 'pii'),
    piiGuardKey: join(home, 'keys', 'pii-guard.key'),
    tokens: join(home, 'tokens.json'),
    users: join(home, 'users.json'),
  };
}

function loadOrCreateSecret(file: string, bytes = 32): Uint8Array {
  if (existsSync(file)) return new Uint8Array(readFileSync(file));
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const key = randomBytes(bytes);
  writeFileSync(file, key, { mode: 0o600 });
  return new Uint8Array(key);
}

export interface EnvironmentOptions {
  home?: string;
  /** App policy texts (Cedar). Base policies are always added. */
  policies: string[];
  /** Base URL of the approval UI, e.g. http://localhost:4747 */
  approvalBaseUrl: string;
  approvalTtlMs?: number;
  /** Per principal and tool (default 60 burst, 120 per minute). `false` only for load tests. */
  rateLimit?: RateLimitOptions | false;
}

/** Everything a Bridge server needs at runtime, wired against one state directory. */
export class BridgeEnvironment {
  private constructor(
    readonly paths: ReturnType<typeof statePaths>,
    readonly book: AuditLog,
    readonly approvals: ApprovalStore,
    readonly killSwitch: KillSwitch,
    readonly engine: PolicyEngine,
    readonly gatekeeper: Gatekeeper,
    readonly stateCodec: RequestStateCodec<{ approvalId: string }>,
    readonly approvalBaseUrl: string,
    /** Pseudonymisation of everything that leaves the Gatekeeper; always on (no option turns it off). */
    readonly piiGuard: PiiGuard,
  ) {}

  static open(o: EnvironmentOptions): BridgeEnvironment {
    const paths = statePaths(o.home ?? bridgeHome());
    const book = AuditLog.open(paths.book);
    const piiGuard = new PiiGuard({
      store: new VaultMappingStore(paths.pii, new PiiVault(paths.pii)),
      key: loadOrCreateSecret(paths.piiGuardKey),
    });
    // Last line of defence: no clear value the guard has seen is ever written to the chain.
    book.addFilter(piiGuard.bookFilter);
    const approvals = new ApprovalStore(paths.approvals, book, o.approvalTtlMs, {
      fingerprint: piiGuard.fingerprint,
      // Rejection reasons are pseudonymised in the request's own session before they are stored or recorded.
      pseudonymiseText: (a, text) =>
        piiGuard.pseudonymiseHumanText(a.piiSession ?? piiGuard.session(a.principal).id, text, [
          a.params,
          a.approvedParams,
          a.corrections,
          a.dryRun,
          a.evidence,
          a.intent,
        ]),
    });
    const killSwitch = new KillSwitch(paths.killSwitch);
    const engine = PolicyEngine.load({ appPolicies: o.policies });
    const base = o.approvalBaseUrl.replace(/\/$/, '');
    const gatekeeper = new Gatekeeper({
      engine,
      book,
      approvals,
      killSwitch,
      piiGuard,
      approvalUrl: (id) => `${base}/approve/${id}`,
      ...(o.rateLimit === false ? {} : { rateLimiter: new RateLimiter(o.rateLimit ?? DEFAULT_RATE_LIMIT) }),
    });
    const stateCodec = createRequestStateCodec<{ approvalId: string }>({
      key: loadOrCreateSecret(paths.requestStateKey),
      ttlSeconds: 24 * 3600,
    });
    return new BridgeEnvironment(paths, book, approvals, killSwitch, engine, gatekeeper, stateCodec, base, piiGuard);
  }
}
