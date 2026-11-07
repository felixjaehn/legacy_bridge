# Cobol Batch – customer master mock

A nightly COBOL batch (`cobol/CUSTMAST.cbl`) writes the customer master file described by `cobol/CUSTOMER.cpy`
(identical to `legacy/customer.cpy`): fixed-length 340-byte records, RECORD SEQUENTIAL, no separators. All
customers are invented: IBANs use the non-existent country code `XX`, mail domains end in `.example`, phone numbers
start with `+99`.

| File                       | Content                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `data/CUSTMAST.DAT`        | ASCII, as GnuCOBOL on Linux writes it                                                                  |
| `data/CUSTMAST.EBCDIC.DAT` | EBCDIC code page 037, as a binary mainframe transfer delivers it (used by `generated/customer-master`) |
| `cobol/CUSTMAST.cbl`       | GnuCOBOL program, rendered from `src/customers.ts` by `src/master.ts`                                  |

Both data files are produced by the TypeScript codec (`@legacy-bridge/adapter-copybook`), so the repo works without GnuCOBOL:

```bash
node --import tsx mocks/cobol-batch/src/write-sample.ts          # rewrite data files and CUSTMAST.cbl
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
