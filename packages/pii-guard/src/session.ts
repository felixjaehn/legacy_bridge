import { canonicalJson, type FieldSensitivity } from '@legacy-bridge/audit-log';
import type { DataCategory } from '@legacy-bridge/ir';
import { detect, isDate, wholeValueLabel, type DetectorOptions } from './detectors.ts';
import {
  MAX_HEX,
  MIN_HEX,
  findPlaceholders,
  formatPlaceholder,
  labelFor,
  parsePlaceholder,
  placeholderDigest,
} from './placeholder.ts';
import type { MappingStore } from './store.ts';

/** Strings shorter than this are only replaced when they are a whole value, never inside text. */
export const MIN_SUBSTRING_LENGTH = 5;
/**
 * Values pseudonymised elsewhere (not registered as known) are re-pseudonymised as whole values in other fields only
 * from this length on, so a one-letter code in a personal field does not swallow every "M" in a result.
 */
export const MIN_EXACT_LENGTH = 3;

/** A value an adapter or app knows to be personal data of one data subject. */
export interface KnownValue {
  value: string | number;
  category?: DataCategory;
}

export interface KnownValueSet {
  subject: string;
  values: KnownValue[];
}

/** What the IR says about the fields of a value, keyed by field name (nested objects and arrays included). */
export interface PiiFieldInfo {
  sensitivity?: Record<string, FieldSensitivity | undefined>;
  categories?: Record<string, string | undefined>;
}

export interface Replacement {
  /** e.g. `[2].iban` or `note` */
  path: string;
  label: string;
  placeholder: string;
}

export interface PlaceholderProblem {
  placeholder: string;
  path: string;
  reason: 'unknown' | 'shredded';
}

/** Thrown by `resolve` when a placeholder cannot be turned back into its value. The call must not proceed. */
export class PlaceholderError extends Error {
  constructor(readonly problems: PlaceholderProblem[]) {
    super(PlaceholderError.explain(problems));
    this.name = 'PlaceholderError';
  }

  static explain(problems: PlaceholderProblem[]): string {
    const list = (r: PlaceholderProblem['reason']) => [
      ...new Set(problems.filter((p) => p.reason === r).map((p) => p.placeholder)),
    ];
    const unknown = list('unknown');
    const shredded = list('shredded');
    const parts: string[] = [];
    if (unknown.length)
      parts.push(
        `${unknown.length === 1 ? 'Placeholder' : 'Placeholders'} ${unknown.join(', ')} ${unknown.length === 1 ? 'was' : 'were'} not issued in this session, so the Gatekeeper cannot tell which value ${unknown.length === 1 ? 'it stands' : 'they stand'} for. ` +
          'Read the record again in this session and pass the placeholder it returns unchanged, or ask a human to enter the value on the approval screen.',
      );
    if (shredded.length)
      parts.push(
        `${shredded.length === 1 ? 'Placeholder' : 'Placeholders'} ${shredded.join(', ')} ${shredded.length === 1 ? 'belongs' : 'belong'} to a data subject whose personal data was erased (crypto-shredded) and can no longer be used. ` +
          'If the change is still needed, a human must enter the value.',
      );
    return parts.join(' ');
  }
}

/** One registered known value, as the guard indexes it. */
export interface KnownEntry {
  value: string | number;
  label: string;
  subject: string;
}

/** What a session needs from its guard. */
export interface SessionContext {
  store: MappingStore;
  detectors: DetectorOptions;
  /** Known value whose whole value equals `v` (type-strict). */
  knownExact(v: string | number): KnownEntry | undefined;
  /** Known string values long enough for substring search, longest first. */
  knownSubstrings(): readonly KnownEntry[];
  /** Tells the guard which clear value it just pseudonymised (for the audit log filter). */
  noteClear(value: unknown, label: string, subject: string): void;
  sessionKey(sessionId: string): Uint8Array;
}

const SENSITIVE = new Set<FieldSensitivity>(['personal', 'secret']);
type Mint = (label: string, value: unknown, subject: string) => string;
const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * Reversible pseudonymisation for one MCP session (one principal in one process). Placeholders are HMAC-derived
 * under a per-session key, stable per value, and only this session can resolve them.
 */
export class PseudonymSession {
  readonly subject: string;
  private readonly key: Uint8Array;
  private readonly byValue = new Map<string, string>();
  private readonly byPlaceholder = new Map<string, { valueKey: string; subject: string }>();
  /** Clear strings this session pseudonymised (value → entry). */
  private readonly minted = new Map<string, KnownEntry>();
  private mintedSorted: KnownEntry[] | undefined;

  constructor(
    readonly id: string,
    private readonly ctx: SessionContext,
  ) {
    this.subject = `session-${id}`;
    this.key = ctx.sessionKey(id);
  }

  /**
   * Replaces personal data with placeholders: every value under a personal/secret field (by IR field info), every
   * registered known value and every detector hit in any string. Returns a copy; the input is not changed.
   */
  pseudonymise<T>(data: T, info: PiiFieldInfo = {}): { data: T; replaced: Replacement[] } {
    return this.walk(data, info, (label, value, subject) => this.mint(label, value, subject));
  }

  /** Same as pseudonymise for a single text. */
  pseudonymiseText(text: string): { text: string; replaced: Replacement[] } {
    const r = this.pseudonymise(text);
    return { text: r.data, replaced: r.replaced };
  }

  /**
   * Mints (or reuses) the placeholder for one whole value under a given label and data subject, e.g. a value a
   * human typed on the approval screen. The value is stored encrypted like every other mapping.
   */
  pseudonymiseValue(value: string | number | boolean, label: string, subject: string = this.subject): string {
    if (typeof value === 'string' && parsePlaceholder(value)) return value;
    return this.mint(label, value, subject);
  }

  /** What pseudonymise would replace, without minting anything (no vault writes). */
  scan(data: unknown, info: PiiFieldInfo = {}): Replacement[] {
    return this.walk(data, info, (label) => `[[${label}_0000]]`).replaced;
  }

  /**
   * Turns placeholders back into their values: a string that is exactly one placeholder becomes the original typed
   * value, placeholders inside free text are replaced by the value as text. Throws PlaceholderError if any
   * placeholder is unknown in this session or belongs to a shredded subject.
   */
  resolve<T>(data: T): { data: T; resolved: Array<{ path: string; placeholder: string }> } {
    const resolved: Array<{ path: string; placeholder: string }> = [];
    const problems: PlaceholderProblem[] = [];
    const lookup = (placeholder: string, path: string): { ok: true; value: unknown } | { ok: false } => {
      const r = this.ctx.store.load(this.id, placeholder);
      if (r.status === 'ok') {
        resolved.push({ path, placeholder });
        return { ok: true, value: r.record.value };
      }
      problems.push({ placeholder, path, reason: r.status });
      return { ok: false };
    };
    const walk = (v: unknown, path: string): unknown => {
      if (typeof v === 'string') {
        if (parsePlaceholder(v)) {
          const r = lookup(v, path);
          return r.ok ? r.value : v;
        }
        const found = findPlaceholders(v);
        if (!found.length) return v;
        let out = '';
        let at = 0;
        for (const f of found) {
          const r = lookup(f.placeholder, path);
          out += v.slice(at, f.start) + (r.ok ? asText(r.value) : f.placeholder);
          at = f.end;
        }
        return out + v.slice(at);
      }
      if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`));
      if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, join(path, k))]));
      return v;
    };
    const out = walk(data, '') as T;
    if (problems.length) throw new PlaceholderError(problems);
    return { data: out, resolved };
  }

  /** Forgets in-memory clear values of a shredded subject (its vault key is already gone). */
  forgetSubject(subject: string): void {
    for (const [ph, e] of this.byPlaceholder)
      if (e.subject === subject) {
        this.byValue.delete(e.valueKey);
        this.byPlaceholder.set(ph, { valueKey: `\u0000shredded:${ph}`, subject });
      }
    for (const [v, e] of this.minted) if (e.subject === subject) this.minted.delete(v);
    this.mintedSorted = undefined;
  }

  /** Minted string values long enough for substring search, longest first (sorted lazily). */
  private mintedLong(): readonly KnownEntry[] {
    this.mintedSorted ??= [...this.minted.values()]
      .filter((e) => String(e.value).length >= MIN_SUBSTRING_LENGTH)
      .sort((a, b) => String(b.value).length - String(a.value).length);
    return this.mintedSorted;
  }

  private mint(label: string, value: unknown, subject: string): string {
    const valueKey = `${label}\u0000${canonicalJson(value ?? null)}`;
    const existing = this.byValue.get(valueKey);
    if (existing) return existing;
    const digest = placeholderDigest(this.key, label, value);
    for (let len = MIN_HEX; len <= MAX_HEX; len++) {
      const placeholder = formatPlaceholder(label, digest.slice(0, len));
      if (this.byPlaceholder.has(placeholder)) continue; // collision with a different value: lengthen
      // Another process of the same session (the approval screen) may have minted this placeholder already.
      const stored = this.ctx.store.load(this.id, placeholder);
      if (stored.status === 'shredded') continue;
      if (stored.status === 'ok' && canonicalJson(stored.record.value ?? null) !== canonicalJson(value ?? null))
        continue;
      const owner = stored.status === 'ok' ? stored.record.subject : subject;
      if (stored.status !== 'ok') this.ctx.store.save(this.id, { placeholder, label, subject, value });
      this.byValue.set(valueKey, placeholder);
      this.byPlaceholder.set(placeholder, { valueKey, subject: owner });
      if (typeof value === 'string' && !this.minted.has(value)) {
        // Seen once, protected everywhere: an echo of this value in free text or an error message is caught too.
        this.minted.set(value, { value, label, subject: owner });
        this.mintedSorted = undefined;
      }
      this.ctx.noteClear(value, label, owner);
      return placeholder;
    }
    throw new Error(
      `Could not mint a unique ${label} placeholder in session ${this.id}. Start a new session (reconnect) and try again.`,
    );
  }

  private walk<T>(data: T, info: PiiFieldInfo, mint: Mint): { data: T; replaced: Replacement[] } {
    const replaced: Replacement[] = [];
    const sensitivity = info.sensitivity ?? {};
    const categories = info.categories ?? {};
    const subjectOf = (v: string | number) => this.ctx.knownExact(v)?.subject ?? this.subject;

    const whole = (v: string | number | boolean | bigint, path: string, label: string): unknown => {
      if (v === '') return v;
      if (typeof v === 'string' && parsePlaceholder(v)) return v; // already pseudonymous
      const value = typeof v === 'bigint' ? v.toString() : v;
      const known = typeof value === 'boolean' ? undefined : this.ctx.knownExact(value);
      const finalLabel =
        (typeof value === 'string' ? wholeValueLabel(value, this.ctx.detectors) : undefined) ?? known?.label ?? label;
      const placeholder = mint(finalLabel, value, typeof value === 'boolean' ? this.subject : subjectOf(value));
      replaced.push({ path, label: finalLabel, placeholder });
      return placeholder;
    };

    const text = (s: string, path: string, birthDate: boolean): unknown => {
      const minted = s.length >= MIN_EXACT_LENGTH ? this.minted.get(s) : undefined;
      const known = this.ctx.knownExact(s) ?? minted;
      if (known) return whole(s, path, known.label);
      if (birthDate && isDate(s)) return whole(s, path, 'DOB');
      const spans: Array<{ start: number; end: number; label: string; subject?: string }> = [];
      for (const k of [...this.ctx.knownSubstrings(), ...this.mintedLong()]) {
        const needle = String(k.value);
        let from = 0;
        for (let i = s.indexOf(needle, from); i >= 0; i = s.indexOf(needle, from)) {
          const end = i + needle.length;
          if (!spans.some((x) => i < x.end && x.start < end))
            spans.push({ start: i, end, label: k.label, subject: k.subject });
          from = end;
        }
      }
      for (const d of detect(s, this.ctx.detectors))
        if (!spans.some((x) => d.start < x.end && x.start < d.end)) spans.push(d);
      if (!spans.length) return s;
      spans.sort((a, b) => a.start - b.start);
      let out = '';
      let at = 0;
      for (const sp of spans) {
        const value = s.slice(sp.start, sp.end);
        const placeholder = mint(sp.label, value, sp.subject ?? this.subject);
        replaced.push({ path, label: sp.label, placeholder });
        out += s.slice(at, sp.start) + placeholder;
        at = sp.end;
      }
      return out + s.slice(at);
    };

    const walk = (v: unknown, path: string, forced: string | undefined, birthDate: boolean): unknown => {
      if (v === null || v === undefined) return v;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') {
        if (forced) return whole(v, path, forced);
        if (typeof v === 'string') return text(v, path, birthDate);
        if (typeof v === 'number') {
          const known = this.ctx.knownExact(v);
          return known ? whole(v, path, known.label) : v;
        }
        return v;
      }
      if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`, forced, birthDate));
      if (isPlain(v))
        return Object.fromEntries(
          Object.entries(v).map(([k, x]) => {
            const s = sensitivity[k];
            const category = categories[k];
            const childForced = forced ?? (s && SENSITIVE.has(s) ? labelFor(category, s) : undefined);
            return [k, walk(x, join(path, k), childForced, category === 'birth-date')];
          }),
        );
      // Class instances (Date, Buffer, …) are walked in their JSON form, so nothing passes unchecked.
      if (typeof v === 'object') return walk(JSON.parse(JSON.stringify(v) ?? 'null'), path, forced, birthDate);
      return v;
    };
    return { data: walk(data, '', undefined, false) as T, replaced };
  }
}

const join = (path: string, key: string) => (path ? `${path}.${key}` : key);
const asText = (v: unknown) => (typeof v === 'string' ? v : canonicalJson(v ?? null));
