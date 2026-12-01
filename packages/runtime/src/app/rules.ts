/**
 * The rules module: the only code an app writes. A rule is a small domain computation that the spec names in a
 * `rule` step (or a `respond.rule`). Rules get a RuleContext and never the adapter, the environment, the
 * Gatekeeper or the PII vault: every read they make goes through the operation runner of the caller.
 */
import type { GateResult } from '@legacy-bridge/gatekeeper';
import {
  MIN_EXACT_LENGTH,
  PLACEHOLDER_RE,
  PlaceholderError,
  findPlaceholders,
  parsePlaceholder,
  wholeValueLabel,
  type PseudonymSession,
} from '@legacy-bridge/pii-guard';
import { ProposalRejected, gateProblem } from './results.ts';

/** The read outcome of RuleContext.tryRead. */
export type ReadOutcome = { ok: true; data: unknown } | { ok: false; problem: string };

/** Placeholder helpers bound to the caller's PII session. */
export interface RulePii {
  /** True for a string that is exactly one placeholder such as [[PERSON_7f3a]]. */
  isPlaceholder(v: unknown): boolean;
  /** The clear value behind a placeholder of this session; a foreign or unknown placeholder rejects the request. */
  clearOf(placeholder: string): unknown;
  /** Clear values behind every placeholder inside a value (same refusal as clearOf). */
  resolve<T>(masked: T): T;
  /** A placeholder for a value: the placeholder itself, the one already minted for it, or a new one. */
  protect(value: string, fallbackLabel: string, subject: string): string;
  /** Mints (or reuses) the placeholder for one whole value under a label and data subject. */
  pseudonymise(value: string | number | boolean, label: string, subject?: string): string;
}

export interface RuleContext {
  /** Reads an IR operation of a target through the runner (same principal, client and PII session). Throws on failure. */
  read(target: string, operation: string, params: Record<string, unknown>): Promise<unknown>;
  /** Same as read, but returns the Gatekeeper's problem text instead of throwing. */
  tryRead(target: string, operation: string, params: Record<string, unknown>): Promise<ReadOutcome>;
  /** "Today" as YYYY-MM-DD (UTC, injectable for tests). */
  today(): string;
  /** The `settings` of app.json. */
  settings: Readonly<Record<string, unknown>>;
  /** Rejects the request with a plain-English message for the agent (throws ProposalRejected). */
  reject(message: string): never;
  /** MCP client name and version of the caller. */
  client: string;
  /** IR system id of a target (for data subjects and texts). */
  system(target: string): string;
  /** Upper bound of an array input of a target operation (IR maxItems), if the IR states one. */
  maxItems(target: string, operation: string): number | undefined;
  pii: RulePii;
}

/** Everything the steps produced so far, by their `as` name. */
export type StepResults = Record<string, unknown>;

export type Rule = (ctx: RuleContext, input: Record<string, unknown>, steps: StepResults) => unknown;
export type Rules = Readonly<Record<string, Rule>>;

/** Declares the rules module of an app: `export default defineRules({ name: (ctx, input, steps) => ... })`. */
export function defineRules<T extends Record<string, Rule>>(rules: T): T {
  for (const [name, r] of Object.entries(rules))
    if (typeof r !== 'function') throw new Error(`Rule "${name}" is not a function. Export a function for it.`);
  return rules;
}

/** Wiring the engine hands to createRuleContext (never exposed to rules). */
export interface RuleWiring {
  run(target: string, operation: string, params: Record<string, unknown>): Promise<GateResult>;
  today(): string;
  settings: Readonly<Record<string, unknown>>;
  client: string;
  system(target: string): string;
  maxItems(target: string, operation: string): number | undefined;
  pii: PseudonymSession;
  /** Collects the clear values the rules resolve, so the engine can mask them in the answer. */
  resolved?: ResolvedValues;
}

/** True for a string that is exactly one placeholder. */
export const isPlaceholder = (v: unknown): boolean => typeof v === 'string' && !!parsePlaceholder(v);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Tokens the masking changes only as a whole: placeholders, UUIDs (correlation and approval ids) and the known texts
 * the engine itself writes (the approval screen's base URL). A resolved value inside one of them (a port in the
 * approval URL) is left alone, so the masking cannot break or rewrite text the agent already knows. Nothing else is
 * shielded: a resolved value inside any other URL host or port, date or timestamp is masked (fail-closed), because
 * the masking cannot tell whether a rule wrote it there. A token that is itself a resolved value is still masked.
 */
const KEEP_SHAPES = [
  PLACEHOLDER_RE.source,
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}',
];
/** A known text counts only where it ends as a URL authority would, so `:4747` does not shield `:47470`. */
const keepRe = (known: readonly string[]): RegExp =>
  new RegExp(
    [
      ...known
        .filter((k) => k.length > 0)
        .sort((a, b) => b.length - a.length)
        .map((k) => `${escapeRe(k)}(?![^\\s/?#<>"'\`])`),
      ...KEEP_SHAPES,
    ].join('|'),
    'g',
  );
/** After a value: not part of a longer word or number; a following ISO time (`T10:20`) still ends it. */
const VALUE_END = '(?!(?!T\\d{2}:\\d{2})[\\p{L}\\p{N}_]|[.,]\\p{N})';

/**
 * The clear values a request's rules got back from placeholders (ctx.pii.resolve / clearOf). The engine masks them
 * again in everything the agent is told, so a rule that returns a resolved value (a number, too, which the PII
 * session does not track) cannot hand it to the agent in clear. Values shorter than MIN_EXACT_LENGTH characters
 * are too generic to recognise and are skipped, like in the PII Guard. A value a rule computes (a sum, a delta)
 * was never behind a placeholder and is not recognised: rules mint those with ctx.pii.pseudonymise.
 */
export class ResolvedValues {
  private readonly byText = new Map<string, string>();
  private readonly keep: RegExp;

  /** `known`: texts the engine writes itself (the approval base URL), kept as they are. */
  constructor(known: readonly string[] = []) {
    this.keep = keepRe(known);
  }

  /** Records that `placeholder` stood for `value`. */
  note(placeholder: string, value: unknown): void {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    const text = String(value);
    if (text.length >= MIN_EXACT_LENGTH && !this.byText.has(text)) this.byText.set(text, placeholder);
  }

  get size(): number {
    return this.byText.size;
  }

  /** A copy of `data` with every resolved value (a whole string or number, or inside a text) as its placeholder. */
  mask<T>(data: T): T {
    if (!this.byText.size) return data;
    const needles = [...this.byText.keys()].sort((a, b) => b.length - a.length);
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${needles.map(escapeRe).join('|')})${VALUE_END}`, 'gu');
    const text = (s: string): string => {
      let out = '';
      let at = 0;
      for (const m of s.matchAll(this.keep)) {
        out += s.slice(at, m.index).replace(re, (v) => this.byText.get(v) ?? v) + (this.byText.get(m[0]) ?? m[0]);
        at = m.index + m[0].length;
      }
      return out + s.slice(at).replace(re, (v) => this.byText.get(v) ?? v);
    };
    const walk = (v: unknown): unknown => {
      if (typeof v === 'number') return this.byText.get(String(v)) ?? v;
      if (typeof v === 'string') return this.byText.get(v) ?? text(v);
      if (Array.isArray(v)) return v.map(walk);
      if (typeof v === 'object' && v !== null)
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    return walk(data) as T;
  }
}

export function createRuleContext(w: RuleWiring): RuleContext {
  const { pii } = w;
  const note = (masked: unknown): void => {
    if (!w.resolved) return;
    if (typeof masked === 'string')
      for (const f of findPlaceholders(masked)) w.resolved.note(f.placeholder, pii.resolve(f.placeholder).data);
    else if (Array.isArray(masked)) masked.forEach(note);
    else if (typeof masked === 'object' && masked !== null) Object.values(masked).forEach(note);
  };
  const resolve = <T>(masked: T): T => {
    try {
      const clear = pii.resolve(masked).data;
      note(masked);
      return clear;
    } catch (e) {
      if (e instanceof PlaceholderError) throw new ProposalRejected(e.message);
      throw e;
    }
  };
  const tryRead = async (target: string, operation: string, params: Record<string, unknown>) => {
    const r = await w.run(target, operation, params);
    return r.status === 'ok'
      ? ({ ok: true, data: r.data } as const)
      : ({ ok: false, problem: gateProblem(r) || r.status } as const);
  };
  return {
    read: async (target, operation, params) => {
      const r = await tryRead(target, operation, params);
      if (!r.ok) throw new Error(`Could not read ${operation}: ${r.problem}`);
      return r.data;
    },
    tryRead,
    today: w.today,
    settings: w.settings,
    reject: (message) => {
      throw new ProposalRejected(message);
    },
    client: w.client,
    system: w.system,
    maxItems: w.maxItems,
    pii: {
      isPlaceholder,
      clearOf: (placeholder) => resolve(placeholder),
      resolve,
      protect: (value, fallbackLabel, subject) => {
        if (isPlaceholder(value)) return value;
        const known = pii.pseudonymise(value).data;
        if (isPlaceholder(known)) return known;
        return pii.pseudonymiseValue(value, wholeValueLabel(value) ?? fallbackLabel, subject);
      },
      pseudonymise: (value, label, subject) => pii.pseudonymiseValue(value, label, subject),
    },
  };
}
