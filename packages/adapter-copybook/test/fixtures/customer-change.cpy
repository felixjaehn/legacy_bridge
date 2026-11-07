      *================================================================
      * CUSTOMER-CHANGE - change records for the customer master,
      * appended to a batch-input file and applied by a nightly batch.
      * Invented test layout for the adapter tests, not from any system.
      * Fixed length 175 bytes, RECORD SEQUENTIAL.
      *================================================================
       01  CUSTOMER-CHANGE-RECORD.
           05  CHANGE-TYPE                 PIC X.
               88  CHANGE-BANK             VALUE 'B'.
               88  CHANGE-LIMIT            VALUE 'L'.
           05  CUSTOMER-ID                 PIC 9(10).
           05  EFFECTIVE-DATE              PIC 9(8).
           05  BANK-CHANGE.
               10  NEW-ACCOUNT-HOLDER      PIC X(35).
               10  NEW-IBAN                PIC X(34).
               10  NEW-BIC                 PIC X(11).
           05  LIMIT-CHANGE REDEFINES BANK-CHANGE.
               10  NEW-CREDIT-LIMIT        PIC S9(9)V99 COMP-3.
               10  FILLER                  PIC X(74).
           05  CHANGE-REASON               PIC X(4).
           05  APPROVAL-REF                PIC X(36).
           05  CORRELATION-ID              PIC X(36).
