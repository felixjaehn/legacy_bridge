# Requirements: OData adapter

## Introduction

Reads an OData V2 or V4 `$metadata` document (SAP Gateway, S/4HANA APIs) and produces Bridge IR. At runtime it calls the
service with its own credentials, handles CSRF tokens and paging.

## Requirement 1 – describe() for V2 and V4

1. WHEN the document is OData V2 (`edmx:Edmx Version="1.0"`) or V4 (`Version="4.0"`) THE adapter SHALL produce
   operations per entity set: `list` and `get` (read), `create` and `update` (write) and `delete` (critical).
2. THE adapter SHALL omit create/update/delete operations that the service marks as unsupported (V2
   `sap:creatable|updatable|deletable="false"`, V4 `Capabilities.InsertRestrictions|UpdateRestrictions|DeleteRestrictions`).
3. THE adapter SHALL exclude properties marked `sap:creatable="false"` from create input and
   `sap:updatable="false"` from update input.
4. THE adapter SHALL map V2 function imports with `m:HttpMethod="GET"` and V4 functions to `read`; V2 `POST` function
   imports and V4 actions to `critical` with classification source `unknown` (a human must classify them).
5. THE adapter SHALL map EDM types to IR types (strings with max length, decimals as decimal strings, dates as
   `YYYY-MM-DD`, complex types as named object types).
6. THE adapter SHALL mark fields whose name or label suggests personal or secret data (IBAN, bank, email, phone, tax,
   birth, salary, password) as `personal` / `secret`.
7. WHEN a GET function import named `Check…` targets the same entity set THE create operation SHALL support dry run
   via that function.
8. FOR any generated `$metadata` document THE resulting IR SHALL be valid and tool names SHALL be unique.

## Requirement 2 – Original SAP metadata stays local

1. THE repository SHALL contain only self-authored fixtures.
2. `scripts/fetch-sap-metadata.ts` SHALL download original `$metadata` with the user's API key into
   `legacy/sap-original/` (gitignored).
