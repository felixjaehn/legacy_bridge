# Design: Data understanding

## IR (`packages/ir`)

`Field` gains four optional properties. They are optional (no Zod defaults) so old `ir.json` files parse and
roundtrip byte-identical; readers treat an absent `sensitivitySource` as `inferred`.

| Property            | Type                                            | Meaning                                                       |
| ------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| `category`          | `DataCategory`                                  | what the value is (`bank-account`, `person-name`, `amount` …) |
| `semantics`         | `{ unitField?, currencyField?, sapSemantics? }` | links to the field holding the unit/currency, raw annotation  |
| `sensitivitySource` | `inferred \| declared \| confirmed`             | who decided the sensitivity                                   |
| `confidence`        | `0..1`                                          | how sure the inference is                                     |

`inferField(name, label, type, { sapSemantics?, key? })` tokenises name and label (camelCase, `_`, `-` → words) and
walks an ordered rule table; the first matching rule wins. Annotations win over words (`declared`, confidence 1).
The legacy `PERSONAL` / `SECRET` regexes stay as a final safety net so the result is never weaker than
`guessSensitivity` was (PBT). Fields with no hint get `other` / `internal` / 0.7.

Ambiguous words get low confidence on purpose: a bare `name` is `person-name`, personal, 0.5; free text (`note`,
`comment`, `remark`, `memo`) is `text`, internal, 0.5. `effectiveSensitivity` lifts every inferred field below
`CONFIDENCE_THRESHOLD = 0.6` to at least `personal` (mirror of `effectiveClassification`: unknown means strict).
Fields from old IRs without `confidence` are re-inferred on the fly.

`operationFields(ir, op)` lists `{ path, direction, field }` for `input.<name>` and `output.<a>.<b>` (refs and
arrays followed, cycle-safe). The PII guard uses it to pick a placeholder prefix per category.

`operationFingerprint` ignores the field semantics (`sensitivity`, `category`, `semantics`, `sensitivitySource`,
`confidence`), so confirming a field never makes an operation confirmation stale.

## Parsers

- OData: `sap:semantics` (value before `;`) → category via `SAP_SEMANTICS`; `sap:unit="Currency"` → link, target
  category decides `currencyField` vs `unitField`; the linked value becomes `amount` / `quantity` unless a stronger
  category (e.g. `compensation`) was inferred. V4: `Org.OData.Measures.V1.ISOCurrency|Unit` with `Path`.
- SOAP / RFC: declared sensitivity keeps its value, source `declared`, category from `inferField`.
- Copybook: inherited group sensitivity stays (strictest wins), category from `inferField`.

## Confirmation (`packages/generator/src/enrichment.ts`)

`ConfirmationsFile.fields?: FieldConfirmation[]` with `{ operation, path, fieldFingerprint, category, sensitivity,
proposedCategory?, proposedSensitivity?, confirmedBy, confirmedAt }`. `applyConfirmations` applies operation
confirmations first, then field confirmations whose `fieldFingerprint` (SHA-256 of name + type) still matches.
An `output.*` path resolves through `ir.types`, so a confirmation of a shared type applies to every operation using it.

CLI: `bridge enrich field generated/<system> --by <person> --op <id> --path output.Iban [--category bank-account]
[--sensitivity personal]`. Without `--category`/`--sensitivity` the agent's proposal is accepted, unless it lowers
the sensitivity (then refused).

## Data map

`buildDataMap(irs, { probe })` in `packages/generator/src/data-map.ts` is pure. The probe is injected by the CLI:
`probePermits(texts, { system, tool, action })` in `packages/gatekeeper/src/probe.ts` reads the principal heads of
all `permit` policies (`principal in Group::"g"`, `principal == User::"u"`, unconstrained) and asks the real
`PolicyEngine` for each candidate with an approved four-eyes context, returning the permit policy ids that made the
decision. Forbids are respected because the real engine evaluates them.

Renderers: `renderDataMapMarkdown` (table for DPO and auditors) and `renderDataMapJson`.
