      *================================================================
      * CUSTMAST - writes the customer master file CUSTMAST.DAT.
      * Invented test data for Necro-Bridge (mocks/cobol-batch).
      * Rendered by src/master.ts (cobolProgram) - do not edit by hand,
      * run: node --import tsx src/write-sample.ts
      * Build: cobc -x -I cobol -o custmast cobol/CUSTMAST.cbl
      *================================================================
       IDENTIFICATION DIVISION.
       PROGRAM-ID. CUSTMAST.
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT CUSTMAST-FILE ASSIGN TO 'CUSTMAST.DAT'
               ORGANIZATION IS SEQUENTIAL
               FILE STATUS IS WS-STATUS.
       DATA DIVISION.
       FILE SECTION.
       FD  CUSTMAST-FILE
           RECORD CONTAINS 340 CHARACTERS.
       COPY CUSTOMER.
       WORKING-STORAGE SECTION.
       01  WS-STATUS                   PIC XX.
       01  WS-COUNT                    PIC 9(4) VALUE ZERO.
       PROCEDURE DIVISION.
       MAIN-PARA.
           OPEN OUTPUT CUSTMAST-FILE
           IF WS-STATUS NOT = '00'
               DISPLAY 'CUSTMAST: cannot open CUSTMAST.DAT, status '
                   WS-STATUS UPON SYSERR
               MOVE 8 TO RETURN-CODE
               STOP RUN
           END-IF
           PERFORM CUSTOMER-1000
           PERFORM CUSTOMER-1001
           PERFORM CUSTOMER-1002
           PERFORM CUSTOMER-1003
           PERFORM CUSTOMER-1004
           CLOSE CUSTMAST-FILE
           DISPLAY 'CUSTMAST: wrote ' WS-COUNT ' customer records'
           STOP RUN.
       CUSTOMER-1000.
           MOVE SPACES TO CUSTOMER-RECORD
           INITIALIZE CUSTOMER-RECORD
           MOVE 1000 TO CUSTOMER-ID
           MOVE 'Ravenmoor Lantern Works Ltd'
               TO CUSTOMER-NAME
           SET CUSTOMER-IS-COMPANY TO TRUE
           SET STATUS-ACTIVE TO TRUE
           MOVE 20190315 TO CUSTOMER-SINCE
           MOVE '13 Lantern Row'
               TO STREET
           MOVE '66613' TO POSTAL-CODE
           MOVE 'Ravenmoor'
               TO CITY
           MOVE 'GB' TO COUNTRY-CODE
           MOVE 'morticia.vale@lantern-works.example'
               TO CONTACT-EMAIL
           MOVE '+99 555 0100 13'
               TO CONTACT-PHONE
           MOVE 'Ravenmoor Lantern Works Ltd'
               TO BANK-ACCOUNT-HOLDER
           MOVE 'XX13GHOST00000001000'
               TO BANK-IBAN
           MOVE 'GHOSXXR1XXX' TO BANK-BIC
           MOVE 25000.00 TO CREDIT-LIMIT
           MOVE 1312.50 TO OPEN-BALANCE
           MOVE 30 TO PAYMENT-TERMS-DAYS
           MOVE 4210.00 TO QUARTER-REVENUE (1)
           MOVE 12 TO QUARTER-ORDERS (1)
           MOVE 3980.50 TO QUARTER-REVENUE (2)
           MOVE 11 TO QUARTER-ORDERS (2)
           MOVE 5120.75 TO QUARTER-REVENUE (3)
           MOVE 15 TO QUARTER-ORDERS (3)
           MOVE 2890.00 TO QUARTER-REVENUE (4)
           MOVE 9 TO QUARTER-ORDERS (4)
           PERFORM WRITE-CUSTOMER.
       CUSTOMER-1001.
           MOVE SPACES TO CUSTOMER-RECORD
           INITIALIZE CUSTOMER-RECORD
           MOVE 1001 TO CUSTOMER-ID
           MOVE 'Hollowgate Candle Guild'
               TO CUSTOMER-NAME
           SET CUSTOMER-IS-COMPANY TO TRUE
           SET STATUS-ACTIVE TO TRUE
           MOVE 20210701 TO CUSTOMER-SINCE
           MOVE '7 Wick Street'
               TO STREET
           MOVE '66620' TO POSTAL-CODE
           MOVE 'Hollowgate'
               TO CITY
           MOVE 'GB' TO COUNTRY-CODE
           MOVE 'orders@candle-guild.example'
               TO CONTACT-EMAIL
           MOVE '+99 555 0101 07'
               TO CONTACT-PHONE
           MOVE 'Hollowgate Candle Guild'
               TO BANK-ACCOUNT-HOLDER
           MOVE 'XX27GHOST00000001001'
               TO BANK-IBAN
           MOVE 'GHOSXXH2XXX' TO BANK-BIC
           MOVE 10000.00 TO CREDIT-LIMIT
           MOVE 0.00 TO OPEN-BALANCE
           MOVE 14 TO PAYMENT-TERMS-DAYS
           MOVE 812.40 TO QUARTER-REVENUE (1)
           MOVE 4 TO QUARTER-ORDERS (1)
           MOVE 1045.00 TO QUARTER-REVENUE (2)
           MOVE 6 TO QUARTER-ORDERS (2)
           MOVE 990.10 TO QUARTER-REVENUE (3)
           MOVE 5 TO QUARTER-ORDERS (3)
           MOVE 1302.95 TO QUARTER-REVENUE (4)
           MOVE 7 TO QUARTER-ORDERS (4)
           PERFORM WRITE-CUSTOMER.
       CUSTOMER-1002.
           MOVE SPACES TO CUSTOMER-RECORD
           INITIALIZE CUSTOMER-RECORD
           MOVE 1002 TO CUSTOMER-ID
           MOVE 'Crypt & Keys Locksmiths'
               TO CUSTOMER-NAME
           SET CUSTOMER-IS-COMPANY TO TRUE
           SET STATUS-BLOCKED TO TRUE
           MOVE 20150110 TO CUSTOMER-SINCE
           MOVE '1 Iron Gate'
               TO STREET
           MOVE '66601' TO POSTAL-CODE
           MOVE 'Ravenmoor'
               TO CITY
           MOVE 'GB' TO COUNTRY-CODE
           MOVE 'office@crypt-keys.example'
               TO CONTACT-EMAIL
           MOVE '+99 555 0102 01'
               TO CONTACT-PHONE
           MOVE 'Crypt and Keys Locksmiths'
               TO BANK-ACCOUNT-HOLDER
           MOVE 'XX41GHOST00000001002'
               TO BANK-IBAN
           MOVE 'GHOSXXR1XXX' TO BANK-BIC
           MOVE 5000.00 TO CREDIT-LIMIT
           MOVE -45.20 TO OPEN-BALANCE
           MOVE 30 TO PAYMENT-TERMS-DAYS
           MOVE 310.00 TO QUARTER-REVENUE (1)
           MOVE 2 TO QUARTER-ORDERS (1)
           MOVE 0.00 TO QUARTER-REVENUE (2)
           MOVE 0 TO QUARTER-ORDERS (2)
           MOVE -45.20 TO QUARTER-REVENUE (3)
           MOVE 1 TO QUARTER-ORDERS (3)
           MOVE 0.00 TO QUARTER-REVENUE (4)
           MOVE 0 TO QUARTER-ORDERS (4)
           PERFORM WRITE-CUSTOMER.
       CUSTOMER-1003.
           MOVE SPACES TO CUSTOMER-RECORD
           INITIALIZE CUSTOMER-RECORD
           MOVE 1003 TO CUSTOMER-ID
           MOVE 'Wraithwood Timber Co.'
               TO CUSTOMER-NAME
           SET CUSTOMER-IS-COMPANY TO TRUE
           SET STATUS-ACTIVE TO TRUE
           MOVE 20230228 TO CUSTOMER-SINCE
           MOVE '400 Fog Lane'
               TO STREET
           MOVE '66650' TO POSTAL-CODE
           MOVE 'Wraithwood'
               TO CITY
           MOVE 'IE' TO COUNTRY-CODE
           MOVE 'accounts@wraithwood-timber.example'
               TO CONTACT-EMAIL
           MOVE '+99 555 0103 40'
               TO CONTACT-PHONE
           MOVE 'Wraithwood Timber Co.'
               TO BANK-ACCOUNT-HOLDER
           MOVE 'XX55GHOST00000001003'
               TO BANK-IBAN
           MOVE 'GHOSXXW3XXX' TO BANK-BIC
           MOVE 75000.00 TO CREDIT-LIMIT
           MOVE 18250.00 TO OPEN-BALANCE
           MOVE 60 TO PAYMENT-TERMS-DAYS
           MOVE 20100.00 TO QUARTER-REVENUE (1)
           MOVE 31 TO QUARTER-ORDERS (1)
           MOVE 18744.25 TO QUARTER-REVENUE (2)
           MOVE 28 TO QUARTER-ORDERS (2)
           MOVE 22010.80 TO QUARTER-REVENUE (3)
           MOVE 35 TO QUARTER-ORDERS (3)
           MOVE 19876.00 TO QUARTER-REVENUE (4)
           MOVE 30 TO QUARTER-ORDERS (4)
           PERFORM WRITE-CUSTOMER.
       CUSTOMER-1004.
           MOVE SPACES TO CUSTOMER-RECORD
           INITIALIZE CUSTOMER-RECORD
           MOVE 1004 TO CUSTOMER-ID
           MOVE 'Banshee Acoustics Ltd'
               TO CUSTOMER-NAME
           SET CUSTOMER-IS-COMPANY TO TRUE
           SET STATUS-ARCHIVED TO TRUE
           MOVE 20120905 TO CUSTOMER-SINCE
           MOVE '9 Echo Hill'
               TO STREET
           MOVE '66677' TO POSTAL-CODE
           MOVE 'Hollowgate'
               TO CITY
           MOVE 'GB' TO COUNTRY-CODE
           MOVE 'hello@banshee-acoustics.example'
               TO CONTACT-EMAIL
           MOVE '+99 555 0104 09'
               TO CONTACT-PHONE
           MOVE 'Banshee Acoustics Ltd'
               TO BANK-ACCOUNT-HOLDER
           MOVE 'XX69GHOST00000001004'
               TO BANK-IBAN
           MOVE 'GHOSXXH2XXX' TO BANK-BIC
           MOVE 0.00 TO CREDIT-LIMIT
           MOVE 0.00 TO OPEN-BALANCE
           MOVE 0 TO PAYMENT-TERMS-DAYS
           MOVE 0.00 TO QUARTER-REVENUE (1)
           MOVE 0 TO QUARTER-ORDERS (1)
           MOVE 0.00 TO QUARTER-REVENUE (2)
           MOVE 0 TO QUARTER-ORDERS (2)
           MOVE 0.00 TO QUARTER-REVENUE (3)
           MOVE 0 TO QUARTER-ORDERS (3)
           MOVE 0.00 TO QUARTER-REVENUE (4)
           MOVE 0 TO QUARTER-ORDERS (4)
           PERFORM WRITE-CUSTOMER.
       WRITE-CUSTOMER.
           WRITE CUSTOMER-RECORD
           IF WS-STATUS NOT = '00'
               DISPLAY 'CUSTMAST: write failed, status ' WS-STATUS
                   UPON SYSERR
               MOVE 8 TO RETURN-CODE
               STOP RUN
           END-IF
           ADD 1 TO WS-COUNT.
