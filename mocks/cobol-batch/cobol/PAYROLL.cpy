      *================================================================
      * EMPLOYEE - payroll master record of the Cobol Batch mock.
      * Invented test layout for Legacy Bridge, not from a real system.
      * Fixed length 200 bytes, RECORD SEQUENTIAL, no record separator.
      * Written by the payroll batch, changed only through PAYCHG
      * change records (legacy/payroll-change.cpy, cobol/PAYUPD.cbl).
      *================================================================
       01  EMPLOYEE-RECORD.
           05  EMPLOYEE-ID                 PIC 9(8).
      *    Names, salary and bank details are personal data: masked
      *    unless a policy permits readSensitive.
           05  EMPLOYEE-NAME.
               10  FIRST-NAME              PIC X(25).
               10  LAST-NAME               PIC X(30).
           05  COST-CENTER                 PIC X(10).
           05  PAY-GRADE                   PIC X(4).
           05  MONTHLY-SALARY              PIC S9(7)V99 COMP-3.
           05  SALARY-CURRENCY             PIC X(3).
           05  BANK-DETAILS.
               10  ACCOUNT-HOLDER          PIC X(35).
               10  IBAN                    PIC X(34).
               10  BIC                     PIC X(11).
           05  EMPLOYMENT-STATUS           PIC X.
               88  EMPLOYEE-ACTIVE         VALUE 'A'.
               88  EMPLOYEE-ON-LEAVE       VALUE 'L'.
               88  EMPLOYEE-LEFT           VALUE 'X'.
           05  LAST-CHANGE-DATE            PIC 9(8).
           05  FILLER                      PIC X(26).
