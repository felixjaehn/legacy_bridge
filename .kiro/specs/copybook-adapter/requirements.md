# Requirements: COBOL copybook adapter

## Introduction

Reads a COBOL copybook that describes a fixed-length record and produces Bridge IR with read-only tools over a
fixed-length data file (for example the nightly export of a mainframe or GnuCOBOL batch). The record codec handles
EBCDIC (code page 037) and ASCII, zoned decimals, COMP-3 and COMP. The Cobol Batch mock (`mocks/cobol-batch`) is the
self-authored test system: a GnuCOBOL program plus a committed customer master file with invented customers.

## Requirement 1 – describe() for copybooks

1. WHEN the file is a copybook in fixed format (sequence area, indicator column 7, code in columns 8-72) or free
   format (`*>` comments) THE adapter SHALL read levels 01-49 (77 as 01), 88 condition names, PIC/PICTURE with X, A,
   9, S, V and edited symbols, USAGE DISPLAY, COMP-3 / PACKED-DECIMAL, COMP / COMP-4 / BINARY, OCCURS n, REDEFINES
   and FILLER; a copybook without an 01 level SHALL be wrapped in one record.
2. THE adapter SHALL compute the byte offset and size of every item: DISPLAY = characters, zoned numeric = digits,
   COMP-3 = digits / 2 + 1 bytes, COMP = 2 / 4 / 8 bytes for up to 4 / 9 / 18 digits; OCCURS multiplies, REDEFINES
   shares the bytes of the redefined item.
3. THE adapter SHALL map alphanumeric and edited items to strings with `maxLength`, numeric items without decimals
   and up to 15 digits to integers with their range, all other numeric items to decimal strings, groups to objects,
   OCCURS to arrays with `maxItems`; REDEFINES alternatives SHALL be optional, FILLER SHALL not appear, COBOL names
   SHALL be kept as titles and 88 values in the description.
4. THE adapter SHALL offer exactly two operations, both `read`: `<system>_list_<objects>` (file order, offset paging)
   and `<system>_get_<object>` by a key field (first top-level item named `*-ID`, `-NO`, `-NUMBER`, `-KEY`, `-CODE`,
   else the first top-level item).
5. THE adapter SHALL mark fields `personal`/`secret` with the shared heuristic (`guessSensitivity` in `@legacy-bridge/ir`);
   items inside a sensitive group (for example `BANK-DETAILS`) SHALL inherit the group's sensitivity.
6. IF the copybook uses OCCURS DEPENDING ON, COMP-1/COMP-2, COMP-5, SIGN SEPARATE, RENAMES, PIC P, more than one 01
   record, a REDEFINES that is larger than its target or that names no earlier sibling, or an entry without period
   THEN THE adapter SHALL refuse it with a plain-English message that names the line.

## Requirement 2 – record codec

1. FOR every numeric picture (1-31 digits, any scale, signed or not, DISPLAY / COMP-3 / COMP up to 18 digits) and
   both encodings, encoding a value and decoding it again SHALL return the same value, including zero, the largest
   and smallest value and negative COMP-3.
2. THE codec SHALL write COMP-3 with sign nibble C / D (F when unsigned), COMP big-endian two's complement, zoned
   decimals with a trailing overpunch sign (EBCDIC zone C / D; ASCII `{A-I` / `}J-R`, reading GnuCOBOL's `p-y` too),
   and alphanumeric items padded with spaces.
3. IF a value has more integer digits or decimals than the picture allows, is negative for an unsigned picture, is
   no number, is too long, contains a character the code page cannot hold, or names an unknown field THEN THE codec
   SHALL refuse it with a plain-English message naming the COBOL item and JSON path; it SHALL never round or truncate.
4. IF stored bytes are not valid for the item (bad packed nibble, missing sign, non-digit in a zoned field, binary
   value larger than the picture, non-ASCII byte in an ASCII file) THEN THE codec SHALL say so; for REDEFINES
   alternatives a view that does not fit SHALL be left out instead.
5. Writing two REDEFINES alternatives of the same bytes at once SHALL be refused.

## Requirement 3 – invoke() over a fixed-length file

1. THE adapter SHALL read `adapter.dataFile` (relative to the generated server directory) with `adapter.encoding`
   (`ebcdic` default, `ascii`) and `adapter.recordSeparator` (`none` default, `lf`, `crlf`).
2. IF the file size is not a whole number of records, a separator is missing, or a record cannot be decoded THEN THE
   adapter SHALL fail with a message that names the file, the record and the setting to check.
3. `list` SHALL return records in file order with an opaque `nextCursor`; walking all pages SHALL return the same
   records as one large page for every page size.
4. `get` SHALL return the first record whose key matches (number or string) and explain an unknown key.
5. THE adapter SHALL never write the master file; the Gatekeeper masks sensitive fields and the audit log records
   every call like for every other adapter. Changes go through batch input only (Requirement 5).

## Requirement 4 – Cobol Batch mock and generate

1. `mocks/cobol-batch` SHALL contain the GnuCOBOL program `CUSTMAST.cbl`, its copybook `CUSTOMER.cpy` (identical to
   `legacy/customer.cpy`), a Dockerfile and a regenerate script that compares the GnuCOBOL output with the committed
   file.
2. THE committed files `data/CUSTMAST.DAT` (ASCII) and `data/CUSTMAST.EBCDIC.DAT` (cp037) SHALL be produced by the
   TypeScript codec from invented customers including customer `1000`, and a test SHALL fail when they drift.
3. `bridge generate legacy/customer.cpy --system customer-master --mock @legacy-bridge/cobol-batch` SHALL write
   `generated/customer-master`, whose contract tests list, read back by key, page and call the samples against the
   in-memory mock.

## Requirement 5 – batch input (change records as approved writes)

1. WHEN `adapter.batchInput.copybook` in `bridge.config.json` names a change-record copybook THEN `describe()` SHALL
   add one write operation per 01-level change layout (`<system>_append_<records>`), with classification `write`
   and classification source `unknown`, so it stays `critical` until a person confirms it (security rule 10).
2. One call SHALL take 1 to `maxRecords` records (default 100) as one array: one change, one approval.
3. `dryRun` SHALL encode and check every record (lengths, PIC ranges, 88-level values, the referenced master key
   exists, stamp fields left out), write nothing and return the records as the batch job will read them. Problems
   SHALL name record and field, never the value.
4. `invoke` SHALL refuse without a consumed approval (`ctx.approval`), check again, write the approval id and the
   correlation id into the stamp fields and append all records atomically under an exclusive lock: a crash leaves
   the old or the new file, two appends at once never lose a batch, a damaged file is refused.
5. `invoke` SHALL return the document number `<FILE>-<yyyymmddhhmmss>/<first>-<last>` (record sequence range).
6. `bridge generate` SHALL read the batch-input settings from an existing `bridge.config.json`, accept them on the
   first run (`--batch-input <change.cpy> --batch-file <file>`), and explain a missing change copybook or settings
   it cannot apply to a human-owned config in plain English.
