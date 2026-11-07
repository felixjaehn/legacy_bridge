# Design: WSDL / SOAP adapter

## Overview

```
legacy/parcel-tracking.wsdl ──parseWsdl()──▶ Bridge IR (kind "soap", binding: soapAction, endpoint, elements, constraints)
                                              │
agent ──tool call──▶ runtime ──Gatekeeper──▶ SoapAdapter.invoke()
                                              │ checkConstraints → buildEnvelope (codec) → fetch POST text/xml
                                              ▼
                                   Parcel Tracking mock / real SOAP 1.1 service
                                              │ parseEnvelope → fault? → SoapFaultError (plain English)
                                              ▼
                                   decodeValue(op.output) → data (+ documentNumber for writes)
```

## Components (`packages/adapter-soap/src/`)

| File          | Purpose                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `parse.ts`    | WSDL 1.1 + XSD → IR. Namespace-aware normalisation of the fast-xml-parser tree, XSD type mapping, verbs   |
| `codec.ts`    | Pure IR-typed value ↔ XML codec (`encodeFields`, `decodeFields`, `decodeValue`, `escapeXml`, `xmlParser`) |
| `envelope.ts` | SOAP 1.1 envelope build/parse, `faultMessage`, `SoapFaultError`                                           |
| `adapter.ts`  | `SoapAdapter` (describe/invoke/dryRun), endpoint override, basic auth through the injected `secret`       |

Registered in `packages/adapters` (`registerAdapter('soap', …)`) and in the generator parser table
(`packages/generator/src/describe.ts`).

## Decisions

- **No SOAP SDK.** `fast-xml-parser` (already a dependency of the OData adapter) parses; envelopes are written as
  strings by the codec. The parser keeps every value as a string and keeps whitespace (`parseTagValue: false`,
  `trimValues: false`), so the codec alone decides how text becomes a typed value.
- **Namespaces.** The WSDL is parsed with prefixes and normalised while walking down, carrying the in-scope prefix
  map on every node. QName attributes (`type`, `element`, `message`, `binding`) are resolved against that map, so
  `xs:`, `xsd:` or a default namespace all work. SOAP binding elements keep a canonical `soap:` / `soap12:` key.
- **Named complex types become IR refs**, which keeps recursive schemas finite. Simple types are inlined; their
  enumerations and patterns are kept in `binding.constraints` for top-level inputs (the IR type system has no enum)
  and in the field description for the agent.
- **Element order.** fast-xml-parser groups repeated tags; particles are read in first-appearance order. A sequence
  that interleaves the same tag name around a nested group is not supported (rare in document/literal WSDLs).
- **Attributes** (`xs:attribute`) are ignored; document/literal services carry data in elements.
- **Lists in answers.** Zero repeated elements decode as `[]` in responses (`emptyArrays`), so agents get a stable
  shape; for requests an empty optional list is simply not sent.
- **Faults are data.** Fault texts are shortened to one line of at most 300 characters; only a detail `code` that
  looks like an identifier is quoted. The action hint comes from our code, never from the fault.
- **Dry run.** SOAP has no standard check mode; `dryRun` validates and builds the envelope locally. Operations keep
  `supportsDryRun: false` so the approval screen does not claim a target-side check.
- **Contract samples.** Generated contract tests now also run `contract.samples` (tool → input) from
  `bridge.config.json` against the mock; that file is human-owned, so samples survive regenerate.

## Parcel Tracking mock (`mocks/parcel-tracking`)

Hono app, in-memory data (`src/data.ts`, invented carrier, customers 1000–1002). Serves the WSDL from `legacy/`,
dispatches on the body element, checks `SOAPAction` and `Content-Type`, optional basic auth
(`PARCEL_TRACKING_USER` / `PARCEL_TRACKING_PASSWORD`). `PT0000000666` answers with a `Server` fault. It has its own XML
handling so contract tests are not circular. Port 4720 (`pnpm --filter @legacy-bridge/parcel-tracking start`).
