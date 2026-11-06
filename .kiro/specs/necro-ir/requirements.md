# Requirements: Necro-IR

## Introduction

Necro-IR is the single intermediate model every legacy format is translated into. Parsers (OData, WSDL, RFC,
copybook) produce it; the runtime and generator consume it. If two formats describe the same business operation they
must produce the same IR shape.

## Requirement 1 – One shape for every format

**User story:** As an integration engineer, I want every legacy format to land in one model, so that the runtime,
Gatekeeper and Book of the Dead never need format-specific code.

1. THE IR SHALL describe a system (id, kind, name, source hash), named types and operations.
2. THE IR SHALL describe each operation with id, tool name, title, description, classification, input fields,
   output type, paging capability, dry-run capability and an adapter-specific binding.
3. THE IR SHALL describe each field with name, type, required flag, key flag and sensitivity
   (`public | internal | personal | secret`).
4. WHEN an IR document is serialised to JSON and parsed again THE system SHALL return an equal document.

## Requirement 2 – Unknown means critical

**User story:** As an auditor, I want operations nobody classified to be treated as dangerous, so that a parser gap
never silently opens a write path.

1. IF an operation's classification is missing or not one of `read | write | critical` THEN THE parser SHALL set it
   to `critical`.
2. IF an operation's classification source is `unknown` THEN THE effective classification SHALL be `critical`
   regardless of the stated classification.
3. WHEN a human confirms a classification THE IR SHALL record `classificationSource: "confirmed"`.

## Requirement 3 – Tool schemas

**User story:** As an MCP client, I want each tool to advertise an accurate JSON Schema, so that the model sends
valid arguments.

1. THE IR SHALL convert an operation's input fields to a Zod object schema and to JSON Schema.
2. WHEN a field is required THE JSON Schema SHALL list it in `required`.
3. WHERE an operation supports paging THE input schema SHALL accept an optional `cursor` and `pageSize`.

## Requirement 4 – Validation with readable errors

**User story:** As a developer, I want `necro ir validate <file>` to explain what is wrong in plain English.

1. WHEN the file is valid THE CLI SHALL print a summary (system, operation count per classification) and exit 0.
2. IF the file is invalid THEN THE CLI SHALL print each problem with its JSON path and exit 1.
3. THE tool names SHALL be unique snake_case identifiers of at most 64 characters.
