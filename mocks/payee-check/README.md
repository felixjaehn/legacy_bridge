# Payee Check – verification-of-payee mock

SOAP 1.1 mock (document/literal) of an invented bank network that answers one question before a new bank account is
used for a payment: does the account holder name match the IBAN? It serves `legacy/payee-check.wsdl` and is used by
`generated/payee-check` and the Payroll app. Not affiliated with any real bank or payment scheme.

```bash
node --import tsx mocks/payee-check/src/main.ts   # http://localhost:4730/payee-check/VerificationService?wsdl
```

Env: `PAYEE_CHECK_PORT` (default 4730), `PAYEE_CHECK_USER` + `PAYEE_CHECK_PASSWORD` (optional basic auth).

## VerifyPayee

| Result         | When                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------- |
| `MATCH`        | the name matches the account holder (case, accents, punctuation and spaces ignored)       |
| `CLOSE_MATCH`  | swapped words or up to two typing differences; `suggestedName` holds the name on record   |
| `NO_MATCH`     | another name, or no such account at a participating bank                                  |
| `NOT_POSSIBLE` | the payee's bank (characters 5-8 of the IBAN) does not take part in verification of payee |

A malformed IBAN (format or mod-97 check digits) or an empty name is answered with a SOAP `Client` fault
(`INVALID_IBAN`, `INVALID_INPUT`) in plain English that does not quote the value. Every answer has a `checkId`
(`VOP000001`, ...) per mock instance.

## Invented accounts (`src/data.ts`)

IBANs use the non-existent country code `XX` with valid check digits, so they can never be real accounts but the
PII Guard still detects them. Bank code `TBNK` takes part, `NOVP` does not. The `TBNK...1000000n` accounts are the
current accounts of the employees in `mocks/cobol-batch`; for the demo:

| IBAN                   | Account holder | Try            | Result         |
| ---------------------- | -------------- | -------------- | -------------- |
| `XX41TBNK000020000001` | Jane Example   | `Jane Example` | `MATCH`        |
| `XX14TBNK000020000002` | Jon Sample     | `John Sample`  | `CLOSE_MATCH`  |
| `XX84TBNK000020000003` | Max Unrelated  | `Jane Example` | `NO_MATCH`     |
| `XX92NOVP000030000001` | –              | any name       | `NOT_POSSIBLE` |
