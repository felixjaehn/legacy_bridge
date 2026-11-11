/** The condition language of app specs: unit cases and property-based tests (pure and total). */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ConditionSchema,
  evaluate,
  interpolate,
  resolveExpr,
  resolveReference,
  truthy,
  type Condition,
} from '../src/index.ts';

const scope = {
  input: { sku: 'AB-100', qty: 5, items: [{ id: 'x' }, { id: 'y' }] },
  steps: { item: { price: 10, tags: ['a', 'b'] } },
  settings: { limit: 0.2 },
  today: '2026-11-06',
  checks: [{ id: 'c', label: 'C', status: 'amber', reason: 'r' }],
};

describe('references and expressions', () => {
  it('resolves dotted paths and array indexes; missing paths are undefined', () => {
    expect(resolveReference('$input.items[1].id', scope)).toBe('y');
    expect(resolveReference('$steps.item.tags[0]', scope)).toBe('a');
    expect(resolveReference('$today', scope)).toBe('2026-11-06');
    expect(resolveReference('$input.items[5].id', scope)).toBeUndefined();
    expect(resolveReference('$input.nope.deeper', scope)).toBeUndefined();
    expect(resolveReference('$unknown', scope)).toBeUndefined();
    expect(resolveReference('$input.constructor', scope)).toBeUndefined();
    expect(resolveReference('$input.__proto__', scope)).toBeUndefined();
  });

  it('maps objects and arrays and knows a few functions', () => {
    expect(resolveExpr({ sku: '$input.sku', fixed: 'PB00', list: ['$input.qty', 1] }, scope)).toEqual({
      sku: 'AB-100',
      fixed: 'PB00',
      list: [5, 1],
    });
    expect(resolveExpr({ $literal: '$input.sku' }, scope)).toBe('$input.sku');
    expect(resolveExpr({ $number: '$input.missing' }, scope)).toBe(0);
    expect(resolveExpr({ $string: '$input.qty' }, scope)).toBe('5');
    expect(resolveExpr({ $join: ['$steps.item.tags', ' / '] }, scope)).toBe('a / b');
    expect(resolveExpr({ $if: [{ gt: ['$input.qty', 3] }, 'big', 'small'] }, scope)).toBe('big');
    expect(resolveExpr({ $count: '$input.items' }, scope)).toBe(2);
  });

  it('concatenates lists and merges objects, skipping what is missing', () => {
    expect(resolveExpr({ $concat: ['$steps.item.tags', '$input.missing', 'c', ['$input.qty']] }, scope)).toEqual([
      'a',
      'b',
      'c',
      5,
    ]);
    expect(resolveExpr({ $concat: '$steps.item.tags' }, scope)).toEqual(['a', 'b']);
    expect(
      resolveExpr({ $merge: [{ sku: '$input.sku', gone: '$input.missing' }, '$steps.item', 'not an object'] }, scope),
    ).toEqual({ sku: 'AB-100', price: 10, tags: ['a', 'b'] });
    expect(resolveExpr({ $merge: [{ a: 1 }, { a: '$input.qty' }] }, scope)).toEqual({ a: 5 });
    expect(Object.hasOwn(resolveExpr({ $merge: [{ gone: '$input.missing' }] }, scope) as object, 'gone')).toBe(false);
  });

  it('interpolates {$ref} in texts', () => {
    expect(interpolate('{$input.sku} costs {$steps.item.price}; tags {$steps.item.tags}; {$nope}.', scope)).toBe(
      'AB-100 costs 10; tags a, b; .',
    );
  });
});

describe('conditions', () => {
  it.each<[Condition, boolean]>([
    [{ eq: ['$input.sku', 'AB-100'] }, true],
    [{ ne: ['$input.qty', 5] }, false],
    [{ lt: ['$input.qty', 6] }, true],
    [{ lte: ['$input.qty', 5] }, true],
    [{ gt: ['$steps.item.price', '$input.qty'] }, true],
    [{ gte: ['$today', '2026-11-07'] }, false],
    [{ gt: ['$input.sku', 3] }, false],
    [{ in: ['$input.sku', ['AB-100', 'CD-300']] }, true],
    [{ in: ['b', '$steps.item.tags'] }, true],
    [{ exists: '$input.missing' }, false],
    [{ exists: '$input.items' }, true],
    [{ all: [{ exists: '$input.sku' }, { eq: [1, 1] }] }, true],
    [{ any: [{ exists: '$input.missing' }, false] }, false],
    [{ not: { exists: '$input.missing' } }, true],
    [{ anyCheck: 'amber' }, true],
    [{ anyCheck: 'red' }, false],
    [{ eq: [{ a: [1, 2] }, { a: [1, 2] }] }, true],
  ])('%j is %s', (c, want) => {
    expect(evaluate(c, scope)).toBe(want);
  });

  it('reads a value expression as a boolean when it is not a condition', () => {
    expect(truthy('$steps.item.price', scope)).toBe(true);
    expect(truthy('$input.missing', scope)).toBe(false);
    expect(truthy({ anyCheck: 'amber' }, scope)).toBe(true);
  });
});

// Arbitrary JSON data and arbitrary well-formed conditions.
const refs = fc.constantFrom(
  '$input.a',
  '$input.b[0]',
  '$input.b[3].c',
  '$steps.x.y',
  '$settings.limit',
  '$today',
  '$checks',
  '$nothing.at.all',
);
const operand = fc.oneof(refs, fc.jsonValue({ maxDepth: 2 }));
const { condition } = fc.letrec<{ condition: Condition }>((tie) => ({
  condition: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.boolean(),
    ...(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in'] as const).map((k) =>
      fc.tuple(operand, operand).map((p) => ({ [k]: p }) as Condition),
    ),
    operand.map((x) => ({ exists: x })),
    fc.array(tie('condition'), { maxLength: 3 }).map((all) => ({ all })),
    fc.array(tie('condition'), { maxLength: 3 }).map((any) => ({ any })),
    tie('condition').map((not) => ({ not })),
    fc.constantFrom('green', 'amber', 'red').map((anyCheck) => ({ anyCheck }) as Condition),
  ),
}));
const scopes = fc.record({
  input: fc.jsonValue({ maxDepth: 3 }),
  steps: fc.jsonValue({ maxDepth: 3 }),
  settings: fc.jsonValue({ maxDepth: 2 }),
  today: fc.string(),
  checks: fc.jsonValue({ maxDepth: 2 }),
});

describe('conditions – properties', () => {
  it('evaluation never throws and returns a boolean for arbitrary data and conditions', () => {
    fc.assert(
      fc.property(condition, scopes, (c, s) => {
        expect(typeof evaluate(c, s)).toBe('boolean');
      }),
    );
  });

  it('generated conditions are accepted by the spec schema', () => {
    fc.assert(fc.property(condition, (c) => ConditionSchema.safeParse(c).success));
  });

  it('not(not(c)) equals c', () => {
    fc.assert(fc.property(condition, scopes, (c, s) => evaluate({ not: { not: c } }, s) === evaluate(c, s)));
  });

  it('all([]) is true and any([]) is false; all/any agree with every/some', () => {
    fc.assert(
      fc.property(fc.array(condition, { maxLength: 4 }), scopes, (cs, s) => {
        expect(evaluate({ all: [] }, s)).toBe(true);
        expect(evaluate({ any: [] }, s)).toBe(false);
        expect(evaluate({ all: cs }, s)).toBe(cs.every((c) => evaluate(c, s)));
        expect(evaluate({ any: cs }, s)).toBe(cs.some((c) => evaluate(c, s)));
      }),
    );
  });

  it('references to missing paths are undefined', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string({ minLength: 1 }), fc.jsonValue({ maxDepth: 2 })), (data) => {
        expect(resolveReference('$input.surely_missing_key_x', { input: data })).toBeUndefined();
        expect(resolveReference('$nowhere.a', { input: data })).toBeUndefined();
      }),
    );
  });

  it('interpolation and expression resolution never throw', () => {
    fc.assert(
      fc.property(fc.jsonValue({ maxDepth: 3 }), scopes, fc.string(), (e, s, t) => {
        resolveExpr(e, s);
        expect(typeof interpolate(`${t}{$input.a}{$steps.x}`, s)).toBe('string');
      }),
    );
  });
});
