/**
 * Writes the committed sample data (data/CUSTMAST.DAT in ASCII, data/CUSTMAST.EBCDIC.DAT in cp037), renders
 * cobol/CUSTMAST.cbl from src/customers.ts, writes the payroll master data/PAYMAST.DAT from src/employees.ts and
 * copies the payroll copybooks from legacy/ into cobol/.  `--check` only compares and exits 1 on drift.
 *   node --import tsx mocks/cobol-batch/src/write-sample.ts [--check]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { ASCII_FILE, buildCustomerMaster, cobolProgram, EBCDIC_FILE, MOCK_DIR, PROGRAM_FILE } from './master.ts';
import { buildPayrollMaster, PAY_CHANGE_COPYBOOK_FILE, PAYROLL_COPYBOOK_FILE, PAYROLL_MASTER_FILE } from './payroll.ts';

const legacy = (name: string) => readFileSync(join(MOCK_DIR, '../../legacy', name));

const check = process.argv.includes('--check');
const outputs: Array<[string, Uint8Array]> = [
  [ASCII_FILE, buildCustomerMaster('ascii')],
  [EBCDIC_FILE, buildCustomerMaster('ebcdic')],
  [PROGRAM_FILE, new TextEncoder().encode(cobolProgram())],
  [PAYROLL_COPYBOOK_FILE, legacy('payroll.cpy')],
  [PAY_CHANGE_COPYBOOK_FILE, legacy('payroll-change.cpy')],
  [PAYROLL_MASTER_FILE, buildPayrollMaster('ascii')],
];
let drift = 0;
for (const [file, bytes] of outputs) {
  const rel = relative(MOCK_DIR, file);
  if (check) {
    const same = existsSync(file) && Buffer.compare(readFileSync(file), Buffer.from(bytes)) === 0;
    if (!same) drift++;
    console.error(`${same ? 'ok     ' : 'DRIFT  '} ${rel}`);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    console.error(`wrote   ${rel} (${bytes.length} bytes)`);
  }
}
if (drift) {
  console.error('Run without --check to regenerate the files, then review and commit them.');
  process.exit(1);
}
