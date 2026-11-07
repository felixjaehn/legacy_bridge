      *================================================================
      * PAYUPD - nightly batch: applies the change records in
      * PAYCHG.DAT (copybook PAYCHG) to the payroll master PAYMAST.DAT
      * (copybook PAYROLL) and writes the new master PAYMAST.NEW plus a
      * reject list PAYCHG.REJ. Changes are applied in file order, so
      * the order of approval in Legacy Bridge is kept.
      * Records without an approval reference are rejected: only
      * Legacy Bridge stamps it, after a second person approved.
      * Invented test program for Legacy Bridge (mocks/cobol-batch).
      * Written by hand and NOT compiled or run (no GnuCOBOL in the
      * build environment). Build: cobc -x -I cobol cobol/PAYUPD.cbl
      *================================================================
       IDENTIFICATION DIVISION.
       PROGRAM-ID. PAYUPD.
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT PAYMAST-IN ASSIGN TO 'PAYMAST.DAT'
               ORGANIZATION IS SEQUENTIAL
               FILE STATUS IS WS-MAST-STATUS.
           SELECT PAYCHG-IN ASSIGN TO 'PAYCHG.DAT'
               ORGANIZATION IS SEQUENTIAL
               FILE STATUS IS WS-CHG-STATUS.
           SELECT PAYMAST-OUT ASSIGN TO 'PAYMAST.NEW'
               ORGANIZATION IS SEQUENTIAL
               FILE STATUS IS WS-OUT-STATUS.
           SELECT REJECT-LIST ASSIGN TO 'PAYCHG.REJ'
               ORGANIZATION IS LINE SEQUENTIAL
               FILE STATUS IS WS-REJ-STATUS.
       DATA DIVISION.
       FILE SECTION.
       FD  PAYMAST-IN
           RECORD CONTAINS 200 CHARACTERS.
       COPY PAYROLL.
       FD  PAYCHG-IN
           RECORD CONTAINS 200 CHARACTERS.
       01  PAYCHG-RAW                  PIC X(200).
       FD  PAYMAST-OUT
           RECORD CONTAINS 200 CHARACTERS.
       01  PAYMAST-OUT-RECORD          PIC X(200).
       FD  REJECT-LIST.
       01  REJECT-LINE                 PIC X(80).
       WORKING-STORAGE SECTION.
       COPY PAYCHG.
       01  WS-MAST-STATUS              PIC XX.
       01  WS-CHG-STATUS               PIC XX.
       01  WS-OUT-STATUS               PIC XX.
       01  WS-REJ-STATUS               PIC XX.
       01  WS-MAST-EOF                 PIC X VALUE 'N'.
           88  MAST-EOF                VALUE 'Y'.
       01  WS-CHG-EOF                  PIC X VALUE 'N'.
           88  CHG-EOF                 VALUE 'Y'.
       01  WS-CHG-COUNT                PIC 9(4) COMP VALUE ZERO.
       01  WS-I                        PIC 9(4) COMP.
       01  WS-I-SHOWN                  PIC 9(4).
       01  WS-APPLIED-COUNT            PIC 9(4) VALUE ZERO.
       01  WS-REJECT-COUNT             PIC 9(4) VALUE ZERO.
       01  WS-REASON                   PIC X(30).
       01  WS-CHANGES.
           05  WS-CHANGE OCCURS 1000 TIMES.
               10  WS-CHG-DATA         PIC X(200).
               10  WS-CHG-DONE         PIC X.
       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM LOAD-CHANGES
           OPEN INPUT PAYMAST-IN
           OPEN OUTPUT PAYMAST-OUT
           OPEN OUTPUT REJECT-LIST
           IF WS-MAST-STATUS NOT = '00' OR WS-OUT-STATUS NOT = '00'
               DISPLAY 'PAYUPD: cannot open PAYMAST.DAT/PAYMAST.NEW'
                   UPON SYSERR
               MOVE 8 TO RETURN-CODE
               STOP RUN
           END-IF
           PERFORM UNTIL MAST-EOF
               READ PAYMAST-IN
                   AT END SET MAST-EOF TO TRUE
                   NOT AT END PERFORM UPDATE-EMPLOYEE
               END-READ
           END-PERFORM
           PERFORM REJECT-UNMATCHED
           CLOSE PAYMAST-IN PAYMAST-OUT REJECT-LIST
           DISPLAY 'PAYUPD: applied ' WS-APPLIED-COUNT
               ' change records, rejected ' WS-REJECT-COUNT
           IF WS-REJECT-COUNT > ZERO
               MOVE 4 TO RETURN-CODE
           END-IF
           STOP RUN.
       LOAD-CHANGES.
           OPEN INPUT PAYCHG-IN
           IF WS-CHG-STATUS NOT = '00'
               DISPLAY 'PAYUPD: no PAYCHG.DAT, nothing to apply'
               SET CHG-EOF TO TRUE
           END-IF
           PERFORM UNTIL CHG-EOF
               READ PAYCHG-IN
                   AT END SET CHG-EOF TO TRUE
                   NOT AT END PERFORM KEEP-CHANGE
               END-READ
           END-PERFORM
           IF WS-CHG-STATUS NOT = '35'
               CLOSE PAYCHG-IN
           END-IF.
       KEEP-CHANGE.
           IF WS-CHG-COUNT >= 1000
               DISPLAY 'PAYUPD: more than 1000 change records,'
                   ' split the batch' UPON SYSERR
               MOVE 8 TO RETURN-CODE
               STOP RUN
           END-IF
           ADD 1 TO WS-CHG-COUNT
           MOVE PAYCHG-RAW TO WS-CHG-DATA (WS-CHG-COUNT)
           MOVE 'N' TO WS-CHG-DONE (WS-CHG-COUNT).
       UPDATE-EMPLOYEE.
           PERFORM VARYING WS-I FROM 1 BY 1
                   UNTIL WS-I > WS-CHG-COUNT
               MOVE WS-CHG-DATA (WS-I) TO PAY-CHANGE-RECORD
               IF WS-CHG-DONE (WS-I) = 'N'
                  AND EMPLOYEE-ID OF PAY-CHANGE-RECORD
                      = EMPLOYEE-ID OF EMPLOYEE-RECORD
                   PERFORM APPLY-CHANGE
               END-IF
           END-PERFORM
           MOVE EMPLOYEE-RECORD TO PAYMAST-OUT-RECORD
           WRITE PAYMAST-OUT-RECORD.
       APPLY-CHANGE.
           MOVE 'Y' TO WS-CHG-DONE (WS-I)
           EVALUATE TRUE
               WHEN APPROVAL-REF = SPACES
                   MOVE 'no approval reference' TO WS-REASON
                   PERFORM WRITE-REJECT
               WHEN CHANGE-BANK-DETAILS
                   MOVE NEW-ACCOUNT-HOLDER TO ACCOUNT-HOLDER
                   MOVE NEW-IBAN TO IBAN
                   MOVE NEW-BIC TO BIC
                   MOVE EFFECTIVE-DATE TO LAST-CHANGE-DATE
                   ADD 1 TO WS-APPLIED-COUNT
               WHEN CHANGE-SALARY
                   MOVE NEW-MONTHLY-SALARY TO MONTHLY-SALARY
                   MOVE NEW-SALARY-CURRENCY TO SALARY-CURRENCY
                   MOVE EFFECTIVE-DATE TO LAST-CHANGE-DATE
                   ADD 1 TO WS-APPLIED-COUNT
               WHEN OTHER
                   MOVE 'unknown change type' TO WS-REASON
                   PERFORM WRITE-REJECT
           END-EVALUATE.
       REJECT-UNMATCHED.
           PERFORM VARYING WS-I FROM 1 BY 1
                   UNTIL WS-I > WS-CHG-COUNT
               IF WS-CHG-DONE (WS-I) = 'N'
                   MOVE WS-CHG-DATA (WS-I) TO PAY-CHANGE-RECORD
                   MOVE 'no employee with this id' TO WS-REASON
                   PERFORM WRITE-REJECT
               END-IF
           END-PERFORM.
       WRITE-REJECT.
           MOVE WS-I TO WS-I-SHOWN
           MOVE SPACES TO REJECT-LINE
           STRING 'record ' WS-I-SHOWN ' employee '
               EMPLOYEE-ID OF PAY-CHANGE-RECORD ': ' WS-REASON
               DELIMITED BY SIZE INTO REJECT-LINE
           WRITE REJECT-LINE
           ADD 1 TO WS-REJECT-COUNT.
