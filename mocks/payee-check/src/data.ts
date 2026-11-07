/**
 * Invented accounts of the Payee Check bank network. No real people or bank accounts: IBANs use the non-existent
 * country code XX with valid mod-97 check digits. Bank code TBNK takes part in verification of payee, NOVP does not.
 * The TBNK...1000000n accounts are the current accounts of the invented employees in mocks/cobol-batch.
 */
export interface Account {
  iban: string;
  holder: string;
}

/** Bank codes (characters 5-8 of the IBAN) that answer verification requests. */
export const PARTICIPATING_BANKS: readonly string[] = ['TBNK'];

export function seedAccounts(): Account[] {
  return [
    { iban: 'XX56TBNK000010000001', holder: 'Jane Example' },
    { iban: 'XX29TBNK000010000002', holder: 'John Sample' },
    { iban: 'XX02TBNK000010000003', holder: 'Mira Testwood' },
    { iban: 'XX72TBNK000010000004', holder: 'Oskar Placeholder' },
    { iban: 'XX45TBNK000010000005', holder: 'Lena Fictional' },
    { iban: 'XX18TBNK000010000006', holder: 'Tom Mockley' },
    { iban: 'XX88TBNK000010000007', holder: 'Clara Dummyfield' },
    { iban: 'XX61TBNK000010000008', holder: 'Paul Madeup' },
    // New accounts for the demo: a match, a close match and a different holder.
    { iban: 'XX41TBNK000020000001', holder: 'Jane Example' },
    { iban: 'XX14TBNK000020000002', holder: 'Jon Sample' },
    { iban: 'XX84TBNK000020000003', holder: 'Max Unrelated' },
  ];
}

/** Demo IBANs, one per result. */
export const DEMO_IBANS = {
  match: 'XX41TBNK000020000001',
  closeMatch: 'XX14TBNK000020000002',
  noMatch: 'XX84TBNK000020000003',
  notPossible: 'XX92NOVP000030000001',
} as const;
