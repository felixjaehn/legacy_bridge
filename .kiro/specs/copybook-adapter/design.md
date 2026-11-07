# Design: COBOL copybook adapter

## Overview

```
legacy/customer.cpy ──parseCopybook()──▶ Bridge IR (kind "copybook", binding: record, recordLength, keys, layout)
                                              │
agent ──tool call──▶ runtime ──Gatekeeper──▶ CopybookFileAdapter.invoke()
                                              │ read adapter.dataFile → split into records (length, separators)
                                              ▼
                                   decodeRecord(layout, bytes, encoding) → JSON record(s)
```

## Components (`packages/adapter-copybook/src/`)

| File         | Purpose                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `charset.ts` | cp037 table (256 entries, checked against iconv in the tests), strict ASCII, `CodecError`           |
| `picture.ts` | PICTURE strings → category, length, digits, scale, sign                                             |
| `parse.ts`   | Source format, period-terminated entries, entry tree, byte layout, IR fields and the two operations |
| `codec.ts`   | `encodeRecord` / `decodeRecord` / `decodeTopField` over the layout                                  |
| `adapter.ts` | `CopybookFileAdapter` (describe/invoke): file reading, record splitting, list paging, get by key    |

Registered in `packages/adapters` (`registerAdapter('copybook', …)`, the runtime passes the generated directory as
`baseDir`) and in the generator parser table (`packages/generator/src/describe.ts`).

## Decisions

- **Layout in the binding.** Each operation's binding carries the full byte layout, so the adapter needs only
  `ir.json` and the data file. The layout is plain JSON and part of the reviewed, committed IR.
- **Exact numbers.** Integers up to 15 digits are JSON numbers; everything with decimals or more digits is an exact
  decimal string with exactly `scale` decimals. The codec works on `bigint` and never rounds or truncates; overflow
  is an error (COBOL would truncate silently).
- **EBCDIC without a library.** Node has no EBCDIC codec and no dependency may be added offline, so cp037 is a
  256-entry table. It is a bijection onto Latin-1, which the tests prove, and it is compared with the system
  `iconv` when available.
- **Zoned sign via the code page.** The overpunch characters are `{A-I` / `}J-R`; through cp037 they become exactly
  the IBM zones C / D. ASCII files use the same characters (Micro Focus / IBM convention); GnuCOBOL's `p-y` for
  negative digits is accepted when reading.
- **REDEFINES = views.** All alternatives are optional in the IR. Reading keeps every view whose bytes decode and
  drops the others (for example a packed view over text); writing accepts only one alternative per byte range.
- **Read-only by construction.** Batch files are snapshots; a write would bypass the batch's own checks. There is no
  write path, so no approval flow is needed; both tools are `read` (classification source `inferred`).
- **COMP is big-endian, 2/4/8 bytes** (IBM). COMP-5 (native byte order) is refused. GnuCOBOL's default 1-byte
  binary for 1-2 digits differs; the sample copybook has no such field.
- **Contract mock without HTTP.** A file system has no endpoint. The generated contract test template accepts mocks
  that return `{ adapter: {...} }` settings in addition to `{ fetch }`; `@legacy-bridge/cobol-batch` returns an in-memory
  `readFile` with the codec-built file. The committed files are covered by the drift test in the mock.

## Cobol Batch mock (`mocks/cobol-batch`)

- `src/customers.ts` – five invented customers (1000-1004); IBANs use the non-existent country code `XX`, mail
  domains `.example`, phone numbers `+99`.
- `src/master.ts` – `buildCustomerMaster(encoding)` with the TypeScript codec and `cobolProgram()`, which renders
  `cobol/CUSTMAST.cbl` from the same data, so the COBOL program and the committed file cannot disagree.
- `src/write-sample.ts` – writes `data/CUSTMAST.DAT`, `data/CUSTMAST.EBCDIC.DAT` and `cobol/CUSTMAST.cbl`
  (`--check` reports drift).
- `Dockerfile` + `scripts/regenerate.sh` – build CUSTMAST with GnuCOBOL (Debian `gnucobol`), run it and compare its
  ASCII output byte for byte with `data/CUSTMAST.DAT`. Not run in the build sandbox (no Docker daemon, no `cobc`).

## Generated system

`generated/customer-master/bridge.config.json` points at `../../mocks/cobol-batch/data/CUSTMAST.EBCDIC.DAT`
(`encoding: ebcdic`), so `bridge serve generated/customer-master` serves the mainframe-style file. Customer Oracle
(task 20) reads customer 1000 from here and its shipments from the Parcel Tracking mock.
