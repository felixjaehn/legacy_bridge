import { createHmac, randomBytes } from 'node:crypto';
import { canonicalJson, type EntryInput } from '@necro/book-of-the-dead';
import { wholeValueLabel, type DetectorOptions } from './detectors.ts';
import { findPlaceholders, labelFor } from './placeholder.ts';
import {
  MIN_EXACT_LENGTH,
  MIN_SUBSTRING_LENGTH,
  PseudonymSession,
  type KnownEntry,
  type KnownValue,
  type SessionContext,
} from './session.ts';
import { MemoryMappingStore, SESSION_ID_RE, SUBJECT_RE, type MappingLookup, type MappingStore } from './store.ts';

export interface PiiGuardOptions {
  /** Default: process memory only. The runtime uses a VaultMappingStore under NECRO_HOME. */
  store?: MappingStore;
  /** 32-byte master key; session keys are derived from it. Default: random per process. */
  key?: Uint8Array;
  detectors?: DetectorOptions;
}

const typed = (v: unknown) => `${typeof v}:${String(v)}`;

/**
 * The PII guard of one process: hands out one PseudonymSession per principal, keeps the registry of known values
 * and filters the Book of the Dead so no clear value it has seen is ever written to the chain.
 */
export class PiiGuard {
  readonly store: MappingStore;
  private readonly key: Uint8Array;
  private readonly detectors: DetectorOptions;
  private readonly sessions = new Map<string, PseudonymSession>();
  private readonly allSessions: PseudonymSession[] = [];
  private readonly known = new Map<string, KnownEntry>();
  private knownLong: KnownEntry[] = [];
  /** Clear values this process pseudonymised (typed key → entry), for the Book of the Dead filter. */
  private readonly clear = new Map<string, KnownEntry>();
  private clearLong: KnownEntry[] | undefined;
  private readonly ctx: SessionContext;
  private readonly fingerprintKey: Buffer;

  constructor(o: PiiGuardOptions = {}) {
    this.store = o.store ?? new MemoryMappingStore();
    this.key = o.key ?? new Uint8Array(randomBytes(32));
    if (this.key.length < 32) throw new Error('The PII guard key must have at least 32 bytes.');
    this.fingerprintKey = createHmac('sha256', this.key).update('necro-pii-fingerprint').digest();
    this.detectors = o.detectors ?? {};
    this.ctx = {
      store: this.store,
      detectors: this.detectors,
      knownExact: (v) => this.known.get(typed(v)),
      knownSubstrings: () => this.knownLong,
      noteClear: (value, label, subject) => this.noteClear(value, label, subject),
      sessionKey: (id) => new Uint8Array(createHmac('sha256', this.key).update(`necro-pii-session:${id}`).digest()),
    };
  }

  /**
   * The session of a principal. Its id is derived from the master key and the principal, so the same principal gets
   * the same session (and the same placeholders) after a restart of a server on the same state directory, while
   * another principal or another installation (other key) never does.
   */
  session(principal: string): PseudonymSession {
    let s = this.sessions.get(principal);
    if (!s) {
      const id = createHmac('sha256', this.key).update(`necro-pii-principal:${principal}`).digest('hex').slice(0, 16);
      s = this.allSessions.find((x) => x.id === id) ?? this.openSession(id);
      this.sessions.set(principal, s);
    }
    return s;
  }

  /** The session with this id (an existing one of this process, or opened to look its placeholders up). */
  sessionById(id: string): PseudonymSession {
    if (!SESSION_ID_RE.test(id)) throw new Error(`Invalid PII session id "${id}".`);
    return this.allSessions.find((x) => x.id === id) ?? this.openSession(id);
  }

  /**
   * Keyed fingerprint (`hmac-sha256:<12 hex>`) for values that must be referenced in the Book of the Dead without
   * being stored. Without the master key a reader of the chain cannot test guesses (phone numbers, dates, IBANs).
   */
  readonly fingerprint = (value: unknown): string =>
    `hmac-sha256:${createHmac('sha256', this.fingerprintKey)
      .update(canonicalJson(value ?? null))
      .digest('hex')
      .slice(0, 12)}`;

  /** A new session with a random id (or an existing id, to look placeholders up from another process). */
  openSession(id: string = randomBytes(8).toString('hex')): PseudonymSession {
    const s = new PseudonymSession(id, this.ctx);
    this.allSessions.push(s);
    return s;
  }

  /**
   * Registers values an adapter or app knows to be personal data of `subject` (e.g. a customer number). They are
   * pseudonymised wherever they appear, as whole values and inside free text.
   */
  registerKnownValues(subject: string, values: readonly KnownValue[]): void {
    if (!SUBJECT_RE.test(subject))
      throw new Error(
        `Invalid data subject id "${subject}". Use 1 to 80 letters, digits, dots, dashes or underscores (e.g. "customer-1000").`,
      );
    for (const v of values) {
      if (typeof v.value !== 'string' && typeof v.value !== 'number')
        throw new Error(`Known values must be strings or numbers (subject ${subject}).`);
      if (v.value === '') continue;
      // A detector label (IBAN, EMAIL, …) beats the category label, so a value gets one placeholder everywhere.
      const label =
        (typeof v.value === 'string' ? wholeValueLabel(v.value, this.detectors) : undefined) ??
        labelFor(v.category, 'personal');
      this.known.set(typed(v.value), { value: v.value, label, subject });
    }
    this.knownLong = longFirst(this.known);
  }

  /**
   * GDPR erasure for one data subject: destroys the vault key (crypto-shredding), forgets the subject's known values
   * and every clear value of it held in memory. Its placeholders cannot be resolved any more.
   */
  shred(subject: string): void {
    this.store.shred(subject);
    for (const [k, e] of this.known) if (e.subject === subject) this.known.delete(k);
    this.knownLong = longFirst(this.known);
    for (const s of this.allSessions) s.forgetSubject(subject);
    for (const [k, e] of this.clear) if (e.subject === subject) this.clear.delete(k);
    this.clearLong = undefined;
  }

  /** Looks a placeholder up in a session's mapping (for an audited reveal on the approval screen). */
  lookup(sessionId: string, placeholder: string): MappingLookup {
    return this.store.load(sessionId, placeholder);
  }

  /**
   * Mints (or reuses) the placeholder for a value a human entered for a request of session `sessionId`, e.g. a
   * correction on the approval screen. The MCP session that owns the request can resolve it before the write.
   */
  pseudonymiseFor(sessionId: string, value: string | number | boolean, label: string, subject?: string): string {
    if (!SESSION_ID_RE.test(sessionId))
      throw new Error(`Invalid PII session id "${sessionId}". The request cannot take sensitive values.`);
    if (subject !== undefined && !SUBJECT_RE.test(subject)) throw new Error(`Invalid data subject id "${subject}".`);
    const s = this.allSessions.find((x) => x.id === sessionId) ?? this.openSession(sessionId);
    return s.pseudonymiseValue(value, label, subject);
  }

  /**
   * Pseudonymises free text a human typed for a request of session `sessionId` (e.g. a rejection reason) in that
   * session: registered known values, detector hits and also every clear value behind the placeholders found in
   * `related` (the request's parameters, dry run, evidence). The last part works in a process that never registered
   * any known values, such as a standalone approval UI, because the values are looked up in the vault. Values of
   * erased subjects and unknown placeholders are skipped. A name the request never contained is only caught if it
   * is registered or matched by a detector.
   */
  pseudonymiseHumanText(sessionId: string, text: string, related: unknown): string {
    const s = this.sessionById(sessionId);
    for (const placeholder of collectPlaceholders(related)) {
      const r = this.store.load(sessionId, placeholder);
      if (r.status !== 'ok') continue;
      const v = r.record.value;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
        s.pseudonymiseValue(v, r.record.label, r.record.subject);
    }
    return s.pseudonymiseText(text).text;
  }

  /**
   * Book of the Dead filter: replaces every known or pseudonymised clear value in the free-form parts of an entry
   * (intent, params, dry run, corrections, reason, decision reason, result message, data) with `[pii <LABEL> removed]`. Hashes, ids
   * and names of tools are left alone. Last line of defence; the Gatekeeper already records placeholders.
   */
  readonly bookFilter = (e: EntryInput): EntryInput => {
    const scrub = <T>(v: T): T => this.scrubClear(v);
    return {
      ...e,
      ...(e.intent !== undefined ? { intent: scrub(e.intent) } : {}),
      ...(e.params ? { params: scrub(e.params) } : {}),
      ...(e.approval
        ? {
            approval: {
              ...e.approval,
              ...(e.approval.dryRun !== undefined ? { dryRun: scrub(e.approval.dryRun) } : {}),
              ...(e.approval.corrections ? { corrections: scrub(e.approval.corrections) } : {}),
              ...(e.approval.reason !== undefined ? { reason: scrub(e.approval.reason) } : {}),
            },
          }
        : {}),
      ...(e.result?.message !== undefined ? { result: { ...e.result, message: scrub(e.result.message) } } : {}),
      ...(e.decision?.reason !== undefined ? { decision: { ...e.decision, reason: scrub(e.decision.reason) } } : {}),
      ...(e.data ? { data: scrub(e.data) } : {}),
    };
  };

  /** Replaces clear values (known or pseudonymised by this process) in a value. */
  scrubClear<T>(value: T): T {
    if (!this.clear.size && !this.known.size) return value;
    const exact = (v: string | number) => {
      const known = this.known.get(typed(v));
      if (known) return known;
      return typeof v === 'string' && v.length < MIN_EXACT_LENGTH ? undefined : this.clear.get(typed(v));
    };
    const long = [...(this.clearLong ??= longFirst(this.clear)), ...this.knownLong];
    const walk = (v: unknown): unknown => {
      if (typeof v === 'number') {
        const hit = exact(v);
        return hit ? removed(hit.label) : v;
      }
      if (typeof v === 'string') {
        const hit = exact(v);
        if (hit) return removed(hit.label);
        let out = v;
        for (const e of long) {
          const needle = String(e.value);
          if (out.includes(needle)) out = out.split(needle).join(removed(e.label));
        }
        return out;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v)))
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    return walk(value) as T;
  }

  private noteClear(value: unknown, label: string, subject: string): void {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    this.clear.set(typed(value), { value, label, subject });
    // Sorted lazily on the next Book of the Dead write, not on every mint.
    this.clearLong = undefined;
  }
}

const removed = (label: string) => `[pii ${label} removed]`;

/** Every distinct placeholder in the strings of a nested value. */
function collectPlaceholders(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') for (const f of findPlaceholders(value)) out.add(f.placeholder);
  else if (Array.isArray(value)) for (const v of value) collectPlaceholders(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) collectPlaceholders(v, out);
  return out;
}

function longFirst(m: Map<string, KnownEntry>): KnownEntry[] {
  return [...m.values()]
    .filter((e) => typeof e.value === 'string' && e.value.length >= MIN_SUBSTRING_LENGTH)
    .sort((a, b) => String(b.value).length - String(a.value).length);
}
