      *================================================================
      * CUSTOMER - customer master record of the Cobol Batch mock.
      * Invented test layout for Legacy Bridge, not from any real system.
      * Fixed length 340 bytes, RECORD SEQUENTIAL, no record separator.
      * Written nightly by CUSTMAST (mocks/cobol-batch/cobol).
      *================================================================
       01  CUSTOMER-RECORD.
           05  CUSTOMER-ID                 PIC 9(10).
           05  CUSTOMER-NAME               PIC X(35).
           05  CUSTOMER-TYPE               PIC X.
               88  CUSTOMER-IS-COMPANY     VALUE 'C'.
               88  CUSTOMER-IS-PERSON      VALUE 'P'.
           05  CUSTOMER-STATUS             PIC X.
               88  STATUS-ACTIVE           VALUE 'A'.
               88  STATUS-BLOCKED          VALUE 'B'.
               88  STATUS-ARCHIVED         VALUE 'X'.
           05  CUSTOMER-SINCE              PIC 9(8).
           05  CUSTOMER-SINCE-PARTS REDEFINES CUSTOMER-SINCE.
               10  SINCE-YEAR              PIC 9(4).
               10  SINCE-MONTH             PIC 99.
               10  SINCE-DAY               PIC 99.
           05  POSTAL-ADDRESS.
               10  STREET                  PIC X(30).
               10  POSTAL-CODE             PIC X(10).
               10  CITY                    PIC X(25).
               10  COUNTRY-CODE            PIC X(2).
           05  CONTACT-EMAIL               PIC X(40).
           05  CONTACT-PHONE               PIC X(20).
      *    Bank details are personal data: masked unless a policy
      *    permits readSensitive.
           05  BANK-DETAILS.
               10  BANK-ACCOUNT-HOLDER     PIC X(35).
               10  BANK-IBAN               PIC X(34).
               10  BANK-BIC                PIC X(11).
           05  CREDIT-LIMIT                PIC S9(9)V99 COMP-3.
           05  OPEN-BALANCE                PIC S9(9)V99 COMP-3.
           05  PAYMENT-TERMS-DAYS          PIC 9(3) COMP.
           05  QUARTER-SALES OCCURS 4 TIMES.
               10  QUARTER-REVENUE         PIC S9(9)V99 COMP-3.
               10  QUARTER-ORDERS          PIC 9(5) COMP.
           05  FILLER                      PIC X(24).
