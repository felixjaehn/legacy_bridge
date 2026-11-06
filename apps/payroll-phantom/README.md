# Payroll Phantom

**Status: placeholder.** This folder reserves the second Skeleton Crew application. The app itself is built in
the next step, after the skeleton (privacy and data understanding) is finished.

Payroll Phantom will handle payroll master data changes (IBAN, salaries) through Necro-Bridge:

- a COBOL copybook payroll master as the legacy source of record
- a SOAP verification-of-payee mock that checks a new IBAN against the payee name
- pseudonymised personal data and a four-eyes approval for every write

It will use only the skeleton's public APIs (`packages/*`), with no app-specific code inside the skeleton.
All data will be invented test data.
