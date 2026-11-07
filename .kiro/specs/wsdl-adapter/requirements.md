# Requirements: WSDL / SOAP adapter

## Introduction

Reads a WSDL 1.1 description (SOAP 1.1, document/literal, XSD embedded in `wsdl:types`) and produces Bridge IR. At
runtime it sends SOAP 1.1 envelopes with its own credentials, decodes the answers by the IR types and translates SOAP
faults into plain English. The Parcel Tracking mock (`mocks/parcel-tracking`) is the self-authored test system.

## Requirement 1 – describe() for WSDL 1.1

1. WHEN the document is a WSDL 1.1 `definitions` with a SOAP 1.1 binding in document style with literal bodies THE
   adapter SHALL produce one operation per binding operation, named `<system>_<operation in snake_case>`.
2. THE adapter SHALL map XSD types to IR types: string types with `maxLength`, `int`/`short`/`byte`/unsigned types
   as integers with their value range, `long`/`integer` and `decimal` as decimal strings, `float`/`double` as numbers,
   `boolean`, `date` as `YYYY-MM-DD`, `dateTime`, `time`; named complex types as named object types (refs), anonymous
   complex types inline; `complexContent/extension` adds the base fields first; `choice` members are optional.
3. THE adapter SHALL map `minOccurs="0"` to optional fields, `maxOccurs` > 1 or `unbounded` to arrays (with
   `maxItems` when bounded), keep `enumeration` and `pattern` facets as input constraints and in the field
   description, and map `minInclusive`/`maxInclusive` of integer restrictions to `min`/`max`.
4. THE adapter SHALL classify by the operation verb: get/list/track/find/search/… as `read`, create/update/request/…
   as `write`, delete/cancel/… as `critical`; any other verb SHALL be `critical` with classification source `unknown`.
5. THE adapter SHALL mark fields as `personal`/`secret` from `xs:appinfo/bridge:sensitivity` or, if absent, from the
   shared name/documentation heuristic (`guessSensitivity` in `@legacy-bridge/ir`).
6. THE binding of each operation SHALL keep SOAP action, endpoint (`soap:address`), namespace, request and response
   element, element qualification and, for non-read operations, the response field used as document number.
7. IF the WSDL uses RPC style, SOAP encoding, only SOAP 1.2 bindings, undeclared prefixes, external schemas or
   messages without exactly one `element` part THEN THE adapter SHALL refuse it with a plain-English message that
   says what to ask for or fix.
8. FOR any set of operation names THE resulting IR SHALL be valid and tool names SHALL be unique.

## Requirement 2 – XSD value codec

1. FOR every IR-typed value (strings including XML special characters and whitespace, integers, decimals, doubles
   including `-0`/`INF`/`NaN`, booleans, dates, date-times, arrays, nested objects) encoding to XML and decoding
   again SHALL return the same value.
2. THE codec SHALL write child elements in schema order and arrays as repeated elements.
3. IF a value does not fit its type (control characters, too long, wrong date or decimal format, out of range,
   missing required field, unknown field) THEN THE codec SHALL refuse it with a message naming the field.
4. IF the system sends a value that does not match the declared type THEN THE adapter SHALL say so instead of
   returning a wrong value.

## Requirement 3 – invoke() and faults

1. THE adapter SHALL send a SOAP 1.1 envelope with `Content-Type: text/xml; charset=utf-8` and the quoted
   `SOAPAction` to the endpoint from the WSDL (overridable by `adapter.endpoint` or `adapter.baseUrl`).
2. THE adapter SHALL authenticate with its own technical user (`adapter.userEnv` / `adapter.passwordEnv` read via
   the injected `getSecret`) and SHALL never forward the agent's token.
3. WHEN the answer is a SOAP fault THE adapter SHALL throw an error that names the system, the operation, the
   detail code and the (shortened, untrusted) fault text, and tells the user what to do next: `Client` → check the
   input, `Server` → try again later / ask the operators, `VersionMismatch` → check the endpoint, `MustUnderstand` →
   ask which header is needed.
4. THE adapter SHALL check enumeration and pattern constraints before sending anything.
5. WHEN a write answers with a document-number field THE adapter SHALL return it as `documentNumber` so it reaches
   the audit log outcome.
6. SOAP has no standard dry run: `dryRun` SHALL validate the input and build the envelope without sending it.

## Requirement 4 – Parcel Tracking mock and generate

1. `mocks/parcel-tracking` SHALL serve `legacy/parcel-tracking.wsdl` at `?wsdl` and implement TrackShipment,
   ListShipmentsByCustomer and RequestRedelivery with invented data, including shipments of customer `1000`.
2. THE mock SHALL answer invalid input, unknown shipments and a broken tracking number with SOAP faults.
3. `bridge generate legacy/parcel-tracking.wsdl --system parcel-tracking --mock @legacy-bridge/parcel-tracking` SHALL write
   `generated/parcel-tracking`, whose contract tests call the sample read tools from `bridge.config.json` against the
   mock.
