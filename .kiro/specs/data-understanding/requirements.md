# Requirements: Data understanding

The skeleton knows what each field means, not only its type. This is the base for masking, pseudonymisation and
the record of processing (GDPR Art. 30). Everything here is generic: no app-specific rules in `packages/`.

## Requirement 1 – Data categories in the IR

1. THE Bridge IR SHALL allow each field to carry an optional `category` from a fixed list (`DATA_CATEGORIES`:
   person-identifier, person-name, contact, address, bank-account, payment-card, compensation, tax-id,
   social-security-id, birth-date, health, credential, amount, currency, unit, quantity, date, identifier, text,
   other).
2. THE Bridge IR SHALL allow each field to carry `semantics` (`unitField`, `currencyField`, `sapSemantics`),
   `sensitivitySource` (`inferred` | `declared` | `confirmed`) and `confidence` (0..1).
3. WHEN an `ir.json` written before this feature (without these properties) is validated THE IR SHALL accept it
   unchanged, and an absent `sensitivitySource` SHALL mean `inferred`.

## Requirement 2 – Inference with confidence

1. THE IR package SHALL export a pure `inferField(name, label, type, annotations?)` that returns category,
   sensitivity, confidence and source from an ordered rule table (name/label words, type hints, annotations).
2. THE inferred sensitivity SHALL never be weaker than the earlier `guessSensitivity` heuristic for the same name and
   label; `guessSensitivity` SHALL stay as a thin wrapper.
3. WHEN an annotation of the description decides the category (e.g. OData `sap:semantics`) THE result SHALL have
   source `declared` and confidence 1.

## Requirement 3 – Conservative default

1. THE IR package SHALL export `effectiveSensitivity(field)`: WHILE a field is neither `declared` nor `confirmed`
   and its confidence is below `CONFIDENCE_THRESHOLD` (0.6) THE field SHALL be treated as at least `personal`.
2. THE effective sensitivity SHALL never be weaker than the field's stored sensitivity unless a human confirmed it.
3. THE runtime SHALL use the effective sensitivity for parameter redaction and result masking.

## Requirement 4 – Parsers fill the semantics

1. WHEN an OData property has `sap:semantics` THE parser SHALL map it to a category (e.g. `email` → contact,
   personal), store it in `semantics.sapSemantics` and set `sensitivitySource: "declared"`.
2. WHEN an OData property has `sap:unit` (V2) or a `Measures.ISOCurrency` / `Measures.Unit` path annotation (V4)
   THE parser SHALL link the target in `semantics.currencyField` or `semantics.unitField`.
3. THE SOAP, RFC and copybook parsers SHALL give every field a category through `inferField`; declared
   sensitivities (`xs:appinfo`, RFC `sensitivity`) SHALL keep their value with source `declared`.

## Requirement 5 – Human confirmation of field semantics

1. THE Interface Analyst proposal SHALL accept optional `fields: [{ path, category?, sensitivity?, rationale? }]` per
   operation; unknown keys SHALL be rejected. A proposal SHALL never change the IR.
2. WHEN a person confirms a field (`bridge enrich field`) THE generator SHALL record it in
   `enrichment.confirmed.json`, set `sensitivitySource: "confirmed"` in `ir.json` and append an audit event
   `field-semantics-confirmed` with "agent proposed X, human set Y" before writing (fail-closed).
3. IF the confirmation would make a field less sensitive than its effective sensitivity THEN the person SHALL state
   the sensitivity explicitly; accepting the agent's proposal alone SHALL be refused.
4. Agents SHALL not confirm fields (same rule as for operations).
5. IF the field's name or type changes later THEN its old confirmation SHALL be ignored.

## Requirement 6 – Data map (record of processing)

1. THE generator SHALL export a pure `buildDataMap(irs, { probe? })` that returns one row per tool: system, tool,
   classification, direction (read | write), categories, sensitive fields, unconfirmed fields and the Cedar
   policies that permit the call (and the `readSensitive` permits).
2. `bridge data map [generated/<a> ...] [--json] [--out <file>]` SHALL print a markdown table (default) or JSON; with
   no directories it SHALL scan `generated/*/ir.json` and use each folder's `policies/*.cedar` plus base policies.
3. THE policy column SHALL come from real Cedar evaluation (probe per principal named in permit heads).

## Requirement 7 – Generated README

1. THE generated README SHALL list personal/secret fields per category and the fields still waiting for a human
   confirmation.
