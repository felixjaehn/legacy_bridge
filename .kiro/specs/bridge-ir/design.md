# Design: Bridge IR

## Overview

`packages/ir` exports a Zod schema (`BridgeIRSchema`), TypeScript types inferred from it, a JSON Schema export
(`irJsonSchema()`), helpers (`effectiveClassification`, `toZodInput`, `toToolInputSchema`, `sha256`) and a
validator that formats errors (`validateIR`).

## Data model

```ts
BridgeIR {
  irVersion: '1'
  system: { id, kind: 'odata'|'soap'|'rfc'|'copybook'|'echo', name, description?, sourceHash, sourceFile? }
  types: Record<string, TypeRef>
  operations: Operation[]
}
TypeRef = string{maxLength?,format?} | integer{min?,max?} | number{precision?,scale?} | boolean
        | ref{name} | array{items,maxItems?} | object{fields: Field[]}
Field   { name, title?, description?, type: TypeRef, required, key, sensitivity }
Operation {
  id, toolName, title, description, classification, classificationSource: 'inferred'|'confirmed'|'unknown',
  input: Field[], output: TypeRef, paging?: { style: 'skiptoken'|'offset'|'cursor', defaultPageSize },
  supportsDryRun, binding: Record<string, unknown>
}
```

- `classification` is pre-processed: anything outside the enum becomes `critical` (Req 2.1).
- `effectiveClassification(op)` returns `critical` when `classificationSource === 'unknown'` (Req 2.2).
- `ref` types are resolved against `types` when building schemas; cycles are cut at depth 4 (typed as `unknown`).

## Error handling

`validateIR(json)` returns `{ ok: true, ir } | { ok: false, problems: string[] }` with `path: message` strings,
plus semantic checks (unique tool names, resolvable refs, keys only on fields that exist).

## Testing strategy

- PBT (fast-check): arbitrary valid IR documents survive `JSON.stringify` → `parse` unchanged (Req 1.4).
- PBT: any non-enum classification string parses to `critical` (Req 2.1).
- Unit: required fields appear in JSON Schema `required`; paging adds `cursor`/`pageSize`; duplicate tool names are
  reported.
