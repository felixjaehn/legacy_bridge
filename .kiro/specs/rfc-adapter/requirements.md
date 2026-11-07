# Requirements: RFC/BAPI adapter

## Introduction

Reads an SE37-like signature of SAP function modules (`*.rfc.json`: importing, exporting, changing and tables
parameters with ABAP types) and produces Bridge IR with one tool per function module. Calls go through an
`RfcTransport` interface. The repo ships only an in-memory transport: the SAP mock over RFC (`@legacy-bridge/sap-mock/rfc`)
with invented purchasing BAPIs and data. The SAP NW RFC SDK, node-rfc and pyrfc are never committed; a real
connection is an optional local transport module. Not affiliated with SAP SE.

## Requirement 1 – describe() for `*.rfc.json`

1. THE adapter SHALL validate the signature with a Zod schema (system, `commitFunction`, `rollbackFunction`,
   `structures`, `functionModules[]` with `importing` / `exporting` / `changing` / `tables`, `testRun`,
   `documentNumber`, `commit`) and report every problem with its JSON path.
2. THE adapter SHALL map ABAP types to IR types: CHAR/NUMC/CUKY/UNIT/LANG → string with `maxLength`, STRING →
   string, DATS → date, TIMS → time, DEC/CURR/QUAN → decimal string, INT1/2/4/8 → integer with range, FLTP → number,
   FLAG → boolean, structures → named IR types, tables → arrays of them. The `testRun` parameter SHALL NOT be an
   input of the tool.
3. THE adapter SHALL name tools `<system>_<verb>_<object>` (from `tool` or derived from the BAPI name) and classify
   them by the BAPI verb (version suffixes like `CREATE1` ignored): GETLIST/GETDETAIL/… → read, CREATE/CHANGE/… →
   write, DELETE/CANCEL/… → critical, anything else critical with source `unknown`.
4. IF a structure is missing or recursive, a CHAR/DEC field has no length, a parameter name repeats, `testRun` is no
   importing FLAG, `documentNumber` is no exporting parameter, a read is marked `commit`, or the commit/rollback
   function is listed as a tool THEN THE adapter SHALL refuse it with a plain-English message.

## Requirement 2 – reads

1. WHEN a read tool is called THE adapter SHALL open one RFC session, call the function module with the encoded
   importing/changing/tables values and decode exporting/changing/tables values back to IR values.
2. THE codec SHALL convert dates (YYYY-MM-DD ↔ YYYYMMDD), times, NUMC (zero padded), FLAG (`true` ↔ `X`) and packed
   numbers (exact decimal strings) and refuse values that do not fit before anything is sent.
3. IF the RETURN parameter contains a message of type E, A or X THEN THE adapter SHALL throw a plain-English error
   that quotes the message and tells the user what to do next.

## Requirement 3 – writes, TESTRUN and commit

1. WHEN the Gatekeeper asks for a dry run of a function module with a `testRun` parameter THE adapter SHALL call it
   with `TESTRUN = 'X'`, then the rollback function, and return the RETURN messages; it SHALL never commit.
2. THE adapter SHALL refuse a write (and send nothing) unless the invoke context carries an approval whose approver
   differs from the principal. The runtime SHALL set this approval only after the Gatekeeper consumed an approval by
   a different person, which writes the approval entry to the audit log first (fail-closed).
3. WHEN an approved write succeeds THE adapter SHALL call `BAPI_TRANSACTION_COMMIT` (WAIT = X) in the same session
   and return the `documentNumber` parameter, which the Gatekeeper writes to the outcome entry.
4. IF the BAPI or the commit returns an error message THEN THE adapter SHALL roll back, commit nothing and throw a
   plain-English error; the Gatekeeper records it as a failed outcome.

## Requirement 4 – transport and mock

1. THE adapter SHALL use `adapter.transport` (tests, contract mocks) or load `adapter.transportModule` (exporting
   `createRfcTransport(options, secret)`) resolved from the generated server directory; credentials come only from
   `secret` (environment or OS keychain).
2. THE SAP mock over RFC SHALL offer `BAPI_INFORECORD_GETLIST`, `BAPI_PO_GETDETAIL1`, `BAPI_PO_CREATE1` (with TESTRUN),
   `BAPI_TRANSACTION_COMMIT` and `BAPI_TRANSACTION_ROLLBACK` with invented data, a BAPIRET2 RETURN table and
   per-session buffering (uncommitted changes are discarded on rollback or close).
3. `bridge generate legacy/purchasing.rfc.json` SHALL produce `generated/purchasing` whose contract tests pass against
   the mock.
