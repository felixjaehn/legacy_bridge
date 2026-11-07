# Cobol Batch – customer master and payroll master mock

A nightly COBOL batch (`cobol/CUSTMAST.cbl`) writes the customer master file described by `cobol/CUSTOMER.cpy`
(identical to `legacy/customer.cpy`): fixed-length 340-byte records, RECORD SEQUENTIAL, no separators. All
customers are invented: IBANs use the non-existent country code `XX`, mail domains end in `.example`, phone numbers
start with `+99`.

| File                       | Content                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `data/CUSTMAST.DAT`        | ASCII, as GnuCOBOL on Linux writes it                                                                  |
| `data/CUSTMAST.EBCDIC.DAT` | EBCDIC code page 037, as a binary mainframe transfer delivers it (used by `generated/customer-master`) |
| `cobol/CUSTMAST.cbl`       | GnuCOBOL program, rendered from `src/customers.ts` by `src/master.ts`                                  |

## Payroll master and batch input

The payroll master `data/PAYMAST.DAT` (copybook `cobol/PAYROLL.cpy`, identical to `legacy/payroll.cpy`) holds eight
invented employees from `src/employees.ts`: 200-byte records, ASCII, RECORD SEQUENTIAL. IBANs use the non-existent
country code `XX` with valid mod-97 check digits (bank code `TBNK`), so they are never real accounts but the PII
Guard's IBAN detector finds them.

Changes never touch the master. Legacy Bridge appends change records (`cobol/PAYCHG.cpy`, identical to
`legacy/payroll-change.cpy`: `B` bank change or `S` salary change, 200 bytes) to the batch-input file
`data/PAYCHG.DAT`, only after a second person approved them, and stamps the approval id and correlation id into each
record. `data/PAYCHG.DAT` is created on the first approved change and is gitignored.

The nightly batch `cobol/PAYUPD.cbl` would apply the change records in file order and write `PAYMAST.NEW` plus a reject
list `PAYCHG.REJ` (records without approval reference, unknown change type, unknown employee). It was written by hand
and **not compiled or run** (no GnuCOBOL in the build environment). `readPayChanges()` in `src/payroll.ts` decodes the
batch-input file for tests and the demo; `@legacy-bridge/cobol-batch/payroll` is the contract mock of
`generated/payroll`.

| File                | Content                                                           |
| ------------------- | ----------------------------------------------------------------- |
| `data/PAYMAST.DAT`  | payroll master, ASCII, built by the codec from `src/employees.ts` |
| `data/PAYCHG.DAT`   | batch-input file, appended by approved changes (not committed)    |
| `cobol/PAYROLL.cpy` | copy of `legacy/payroll.cpy`                                      |
| `cobol/PAYCHG.cpy`  | copy of `legacy/payroll-change.cpy`                               |
| `cobol/PAYUPD.cbl`  | nightly batch that applies the change records (written, not run)  |

## Regenerating the sample files

The data files are produced by the TypeScript codec (`@legacy-bridge/adapter-copybook`), so the repo works without GnuCOBOL:

```bash
node --import tsx mocks/cobol-batch/src/write-sample.ts          # rewrite data files, CUSTMAST.cbl, copybook copies
node --import tsx mocks/cobol-batch/src/write-sample.ts --check  # exit 1 on drift (also covered by the tests)
```

## Running the real COBOL batch (optional)

Needs a running Docker daemon. The script builds CUSTMAST with GnuCOBOL (Debian package `gnucobol`), runs it and
compares its output byte for byte with `data/CUSTMAST.DAT`:

```bash
sh mocks/cobol-batch/scripts/regenerate.sh
```

Status: this path was written but **not run** while building Legacy Bridge (no Docker daemon and no `cobc` in the
build environment). If the bytes differ, `cmp -l .out/CUSTMAST.DAT data/CUSTMAST.DAT` shows where; the most likely
cause is a GnuCOBOL dialect setting (binary size or sign nibbles), see `.kiro/specs/copybook-adapter/design.md`.
