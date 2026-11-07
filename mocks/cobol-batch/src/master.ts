/**
 * The customer master file as the COBOL batch CUSTMAST writes it, produced with the TypeScript codec so the repo
 * works without GnuCOBOL. `cobolProgram()` renders cobol/CUSTMAST.cbl from the same data, so both paths agree.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeRecord, parseCopybookLayout, type Encoding, type RecordLayout } from '@legacy-bridge/adapter-copybook';
import { CUSTOMERS, type Customer } from './customers.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const MOCK_DIR = join(here, '..');
export const COPYBOOK_FILE = join(MOCK_DIR, 'cobol/CUSTOMER.cpy');
export const PROGRAM_FILE = join(MOCK_DIR, 'cobol/CUSTMAST.cbl');
/** ASCII file as GnuCOBOL on Linux writes it (RECORD SEQUENTIAL, no separators). */
export const ASCII_FILE = join(MOCK_DIR, 'data/CUSTMAST.DAT');
/** The same records in EBCDIC code page 037, as a mainframe transfer in binary mode delivers them. */
export const EBCDIC_FILE = join(MOCK_DIR, 'data/CUSTMAST.EBCDIC.DAT');

export function customerLayout(): RecordLayout {
  return parseCopybookLayout(readFileSync(COPYBOOK_FILE, 'utf8'))[0]!;
}

/** All customers as one fixed-length file (340 bytes per record, no separators). */
export function buildCustomerMaster(encoding: Encoding, customers: readonly Customer[] = CUSTOMERS): Uint8Array {
  const layout = customerLayout();
  const out = new Uint8Array(layout.size * customers.length);
  customers.forEach((c, i) => out.set(encodeRecord(layout, { ...c }, encoding), i * layout.size));
  return out;
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

function moves(c: Customer): string[] {
  const m = (value: string, target: string) => [`           MOVE ${value}`, `               TO ${target}`];
  return [
    `           MOVE ${c.customerId} TO CUSTOMER-ID`,
    ...m(lit(c.customerName), 'CUSTOMER-NAME'),
    `           SET ${c.customerType === 'C' ? 'CUSTOMER-IS-COMPANY' : 'CUSTOMER-IS-PERSON'} TO TRUE`,
    `           SET ${{ A: 'STATUS-ACTIVE', B: 'STATUS-BLOCKED', X: 'STATUS-ARCHIVED' }[c.customerStatus]} TO TRUE`,
    `           MOVE ${c.customerSince} TO CUSTOMER-SINCE`,
    ...m(lit(c.postalAddress.street), 'STREET'),
    `           MOVE ${lit(c.postalAddress.postalCode)} TO POSTAL-CODE`,
    ...m(lit(c.postalAddress.city), 'CITY'),
    `           MOVE ${lit(c.postalAddress.countryCode)} TO COUNTRY-CODE`,
    ...m(lit(c.contactEmail), 'CONTACT-EMAIL'),
    ...m(lit(c.contactPhone), 'CONTACT-PHONE'),
    ...m(lit(c.bankDetails.bankAccountHolder), 'BANK-ACCOUNT-HOLDER'),
    ...m(lit(c.bankDetails.bankIban), 'BANK-IBAN'),
    `           MOVE ${lit(c.bankDetails.bankBic)} TO BANK-BIC`,
    `           MOVE ${c.creditLimit} TO CREDIT-LIMIT`,
    `           MOVE ${c.openBalance} TO OPEN-BALANCE`,
    `           MOVE ${c.paymentTermsDays} TO PAYMENT-TERMS-DAYS`,
    ...c.quarterSales.flatMap((s, i) => [
      `           MOVE ${s.quarterRevenue} TO QUARTER-REVENUE (${i + 1})`,
      `           MOVE ${s.quarterOrders} TO QUARTER-ORDERS (${i + 1})`,
    ]),
  ];
}

/** Renders the GnuCOBOL batch program (fixed format) that writes the same records as `buildCustomerMaster`. */
export function cobolProgram(customers: readonly Customer[] = CUSTOMERS): string {
  const layout = customerLayout();
  const lines = [
    '      *================================================================',
    '      * CUSTMAST - writes the customer master file CUSTMAST.DAT.',
    '      * Invented test data for Legacy Bridge (mocks/cobol-batch).',
    '      * Rendered by src/master.ts (cobolProgram) - do not edit by hand,',
    '      * run: node --import tsx src/write-sample.ts',
    '      * Build: cobc -x -I cobol -o custmast cobol/CUSTMAST.cbl',
    '      *================================================================',
    '       IDENTIFICATION DIVISION.',
    '       PROGRAM-ID. CUSTMAST.',
    '       ENVIRONMENT DIVISION.',
    '       INPUT-OUTPUT SECTION.',
    '       FILE-CONTROL.',
    "           SELECT CUSTMAST-FILE ASSIGN TO 'CUSTMAST.DAT'",
    '               ORGANIZATION IS SEQUENTIAL',
    '               FILE STATUS IS WS-STATUS.',
    '       DATA DIVISION.',
    '       FILE SECTION.',
    '       FD  CUSTMAST-FILE',
    `           RECORD CONTAINS ${layout.size} CHARACTERS.`,
    '       COPY CUSTOMER.',
    '       WORKING-STORAGE SECTION.',
    '       01  WS-STATUS                   PIC XX.',
    '       01  WS-COUNT                    PIC 9(4) VALUE ZERO.',
    '       PROCEDURE DIVISION.',
    '       MAIN-PARA.',
    '           OPEN OUTPUT CUSTMAST-FILE',
    "           IF WS-STATUS NOT = '00'",
    "               DISPLAY 'CUSTMAST: cannot open CUSTMAST.DAT, status '",
    '                   WS-STATUS UPON SYSERR',
    '               MOVE 8 TO RETURN-CODE',
    '               STOP RUN',
    '           END-IF',
    ...customers.map((c) => `           PERFORM CUSTOMER-${c.customerId}`),
    '           CLOSE CUSTMAST-FILE',
    "           DISPLAY 'CUSTMAST: wrote ' WS-COUNT ' customer records'",
    '           STOP RUN.',
    ...customers.flatMap((c) => [
      `       CUSTOMER-${c.customerId}.`,
      '           MOVE SPACES TO CUSTOMER-RECORD',
      '           INITIALIZE CUSTOMER-RECORD',
      ...moves(c),
      '           PERFORM WRITE-CUSTOMER.',
    ]),
    '       WRITE-CUSTOMER.',
    '           WRITE CUSTOMER-RECORD',
    "           IF WS-STATUS NOT = '00'",
    "               DISPLAY 'CUSTMAST: write failed, status ' WS-STATUS",
    '                   UPON SYSERR',
    '               MOVE 8 TO RETURN-CODE',
    '               STOP RUN',
    '           END-IF',
    '           ADD 1 TO WS-COUNT.',
  ];
  for (const l of lines)
    if (l.length > 72) throw new Error(`COBOL line longer than 72 columns, shorten the data: ${l.trim()}`);
  return `${lines.join('\n')}\n`;
}
