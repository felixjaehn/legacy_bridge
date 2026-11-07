/**
 * Invented employees of the payroll master (legacy/payroll.cpy). No real people, salaries or bank accounts.
 * IBANs use the non-existent country code XX with valid ISO 13616 mod-97 check digits, so they can never be real
 * accounts but the PII Guard's IBAN detector still recognises them. Bank code TBNK takes part in verification of
 * payee (mocks/payee-check), NOVP does not.
 */
export interface Employee {
  employeeId: number;
  employeeName: { firstName: string; lastName: string };
  costCenter: string;
  payGrade: string;
  /** Decimal string with 2 decimals (PIC S9(7)V99 COMP-3). */
  monthlySalary: string;
  salaryCurrency: string;
  bankDetails: { accountHolder: string; iban: string; bic: string };
  employmentStatus: 'A' | 'L' | 'X';
  /** YYYYMMDD */
  lastChangeDate: number;
}

const bank = (accountHolder: string, iban: string, bic = 'TBNKXXP1XXX') => ({ accountHolder, iban, bic });

export const EMPLOYEES: readonly Employee[] = [
  {
    employeeId: 10000001,
    employeeName: { firstName: 'Jane', lastName: 'Example' },
    costCenter: 'CC1000',
    payGrade: 'E07',
    monthlySalary: '4850.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Jane Example', 'XX56TBNK000010000001'),
    employmentStatus: 'A',
    lastChangeDate: 20260115,
  },
  {
    employeeId: 10000002,
    employeeName: { firstName: 'John', lastName: 'Sample' },
    costCenter: 'CC2000',
    payGrade: 'E09',
    monthlySalary: '6120.50',
    salaryCurrency: 'EUR',
    bankDetails: bank('John Sample', 'XX29TBNK000010000002'),
    employmentStatus: 'A',
    lastChangeDate: 20250701,
  },
  {
    employeeId: 10000003,
    employeeName: { firstName: 'Mira', lastName: 'Testwood' },
    costCenter: 'CC2000',
    payGrade: 'E05',
    monthlySalary: '3900.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Mira Testwood', 'XX02TBNK000010000003'),
    employmentStatus: 'A',
    lastChangeDate: 20260301,
  },
  {
    employeeId: 10000004,
    employeeName: { firstName: 'Oskar', lastName: 'Placeholder' },
    costCenter: 'CC3000',
    payGrade: 'E06',
    monthlySalary: '4300.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Oskar Placeholder', 'XX72TBNK000010000004'),
    employmentStatus: 'L',
    lastChangeDate: 20251001,
  },
  {
    employeeId: 10000005,
    employeeName: { firstName: 'Lena', lastName: 'Fictional' },
    costCenter: 'CC1000',
    payGrade: 'E11',
    monthlySalary: '7450.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Lena Fictional', 'XX45TBNK000010000005'),
    employmentStatus: 'A',
    lastChangeDate: 20260201,
  },
  {
    employeeId: 10000006,
    employeeName: { firstName: 'Tom', lastName: 'Mockley' },
    costCenter: 'CC3000',
    payGrade: 'E04',
    monthlySalary: '3420.75',
    salaryCurrency: 'EUR',
    bankDetails: bank('Tom Mockley', 'XX18TBNK000010000006'),
    employmentStatus: 'A',
    lastChangeDate: 20240915,
  },
  {
    employeeId: 10000007,
    employeeName: { firstName: 'Clara', lastName: 'Dummyfield' },
    costCenter: 'CC2000',
    payGrade: 'E08',
    monthlySalary: '5200.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Clara Dummyfield', 'XX88TBNK000010000007'),
    employmentStatus: 'X',
    lastChangeDate: 20250331,
  },
  {
    employeeId: 10000008,
    employeeName: { firstName: 'Paul', lastName: 'Madeup' },
    costCenter: 'CC1000',
    payGrade: 'E10',
    monthlySalary: '6800.00',
    salaryCurrency: 'EUR',
    bankDetails: bank('Paul Madeup', 'XX61TBNK000010000008'),
    employmentStatus: 'A',
    lastChangeDate: 20260110,
  },
];
