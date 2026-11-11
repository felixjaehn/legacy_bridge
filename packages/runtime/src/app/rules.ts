/**
 * The rules module: the only code an app writes. A rule is a small domain computation that the spec names in a
 * `rule` step (or a `respond.rule`). Rules get a RuleContext and never the adapter, the environment, the
 * Gatekeeper or the PII vault: every read they make goes through the operation runner of the caller.
 */
import type { GateResult } from '@legacy-bridge/gatekeeper';
import { PlaceholderError, parsePlaceholder, wholeValueLabel, type PseudonymSession } from '@legacy-bridge/pii-guard';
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
}

/** True for a string that is exactly one placeholder. */
export const isPlaceholder = (v: unknown): boolean => typeof v === 'string' && !!parsePlaceholder(v);

export function createRuleContext(w: RuleWiring): RuleContext {
  const { pii } = w;
  const resolve = <T>(masked: T): T => {
    try {
      return pii.resolve(masked).data;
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
