/**
 * Converts the input field list of an app tool into a zod/v4 object schema, plus the per-field sensitivity the
 * local Gatekeeper step records. `bridge_intent` is added by the template, never by the spec.
 */
import type { FieldSensitivity } from '@legacy-bridge/audit-log';
import * as z from 'zod/v4';
import { resolveReference } from './conditions.ts';
import { DateSchema, IntentSchema } from './results.ts';
import type { FieldSpec, TypeSpec } from './spec.ts';

type Settings = Readonly<Record<string, unknown>>;

/** A bound from the spec: a number, or a `$settings.<name>` reference that must resolve to a number. */
function bound(b: number | string | undefined, settings: Settings, what: string): number | undefined {
  if (b === undefined || typeof b === 'number') return b;
  const v = resolveReference(b, { settings });
  if (typeof v !== 'number' || !Number.isFinite(v))
    throw new Error(`The ${what} ${b} does not resolve to a number. Set it in "settings" of app.json.`);
  return v;
}

/** The zod schema of one value type. */
export function typeToZod(t: TypeSpec, settings: Settings = {}): z.ZodType {
  const min = bound(t.min, settings, 'minimum');
  const max = bound(t.max, settings, 'maximum');
  let s: z.ZodType;
  switch (t.type) {
    case 'string': {
      let x = z.string();
      if (t.pattern !== undefined) x = x.regex(new RegExp(t.pattern));
      if (min !== undefined) x = x.min(min);
      if (max !== undefined) x = x.max(max);
      s = x;
      break;
    }
    case 'number':
    case 'integer': {
      let x = t.type === 'integer' ? z.number().int() : z.number();
      if (min !== undefined) x = x.min(min);
      if (max !== undefined) x = x.max(max);
      s = x;
      break;
    }
    case 'boolean':
      s = z.boolean();
      break;
    case 'date':
      s = DateSchema;
      break;
    case 'enum':
      s = z.enum((t.enum ?? []) as [string, ...string[]]);
      break;
    case 'array': {
      if (!t.items) throw new Error('An array field needs an item type ("items").');
      let x = z.array(typeToZod(t.items, settings));
      if (min !== undefined) x = x.min(min);
      if (max !== undefined) x = x.max(max);
      s = x;
      break;
    }
    case 'object':
      s = fieldsToZod(t.fields ?? [], settings, { intent: false });
      break;
  }
  return t.description ? s.describe(t.description) : s;
}

/** The zod object schema of a tool's input. Adds `bridge_intent` unless `intent: false`. */
export function fieldsToZod(
  fields: readonly FieldSpec[],
  settings: Settings = {},
  o: { intent?: boolean } = {},
): z.ZodObject {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    let s = typeToZod(f, settings);
    if (f.default !== undefined) s = s.default(f.default as never);
    else if (f.optional) s = s.optional();
    shape[f.name] = s;
  }
  if (o.intent !== false) shape.bridge_intent = IntentSchema;
  return z.object(shape);
}

/** Sensitivity per top-level input field (strictest of the field and anything nested in it). */
export function fieldSensitivity(fields: readonly FieldSpec[]): Record<string, FieldSensitivity> {
  const order: FieldSensitivity[] = ['public', 'internal', 'personal', 'secret'];
  const strictest = (t: TypeSpec): FieldSensitivity | undefined => {
    const all = [t.sensitivity, t.items && strictest(t.items), ...(t.fields ?? []).map(strictest)].filter(
      (x): x is FieldSensitivity => x !== undefined,
    );
    return all.length ? all.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a)) : undefined;
  };
  const out: Record<string, FieldSensitivity> = {};
  for (const f of fields) {
    const s = strictest(f);
    if (s) out[f.name] = s;
  }
  return out;
}
