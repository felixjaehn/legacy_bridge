      *================================================================
      * PAYCHG - change records for the payroll master (payroll.cpy),
      * appended to the batch-input file PAYCHG.DAT and applied by the
      * nightly batch PAYUPD (mocks/cobol-batch/cobol/PAYUPD.cbl).
      * Invented test layout for Legacy Bridge, not from any system.
      * Fixed length 200 bytes, RECORD SEQUENTIAL.
      * APPROVAL-REF and CORRELATION-ID are filled by Legacy Bridge
      * after a second person approved the change.
      *================================================================
       01  PAY-CHANGE-RECORD.
           05  CHANGE-TYPE                 PIC X.
               88  CHANGE-BANK-DETAILS     VALUE 'B'.
               88  CHANGE-SALARY           VALUE 'S'.
           05  EMPLOYEE-ID                 PIC 9(8).
           05  EFFECTIVE-DATE              PIC 9(8).
           05  BANK-CHANGE.
               10  NEW-ACCOUNT-HOLDER      PIC X(35).
               10  NEW-IBAN                PIC X(34).
               10  NEW-BIC                 PIC X(11).
           05  SALARY-CHANGE REDEFINES BANK-CHANGE.
               10  NEW-MONTHLY-SALARY      PIC S9(7)V99 COMP-3.
               10  NEW-SALARY-CURRENCY     PIC X(3).
               10  FILLER                  PIC X(72).
           05  REASON-CODE                 PIC X(4).
               88  REASON-NEW-ACCOUNT      VALUE 'ACCT'.
               88  REASON-PROMOTION        VALUE 'PROM'.
               88  REASON-ANNUAL-REVIEW    VALUE 'ANRV'.
               88  REASON-CORRECTION       VALUE 'CORR'.
           05  APPROVAL-REF                PIC X(36).
           05  CORRELATION-ID              PIC X(36).
           05  FILLER                      PIC X(27).
