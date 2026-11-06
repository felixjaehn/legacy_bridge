*> Free-format test copybook (invented): REDEFINES with views that do not always fit, OCCURS groups, FILLER.
*> No 01 level: copybooks like this are included under an 01 in the program.
05 POLICY-NO            PIC X(8).
05 HOLDER-KIND          PIC X.
   88 KIND-PERSON       VALUE 'P'.
   88 KIND-FIRM         VALUE 'F' 'G'.
05 HOLDER-DATA          PIC X(12).
05 HOLDER-PERSON REDEFINES HOLDER-DATA.
   10 BIRTH-DATE        PIC 9(8).
   10 FILLER            PIC X(4).
05 HOLDER-FIRM REDEFINES HOLDER-DATA.
   10 FIRM-REG-NO       PIC 9(7) COMP-3.
   10 FIRM-EMPLOYEES    PIC 9(4) COMP.
   10 FILLER            PIC X(6).
05 PREMIUM-SCHEDULE OCCURS 3 TIMES INDEXED BY PX.
   10 DUE-MONTH         PIC 99.
   10 AMOUNT            PIC S9(5)V99 COMP-3.
   10 PAID-FLAG         PIC X.
      88 IS-PAID        VALUE 'Y'.
05 RISK-SCORES          PIC S9(3) OCCURS 2.
05 FILLER               PIC X(5).
