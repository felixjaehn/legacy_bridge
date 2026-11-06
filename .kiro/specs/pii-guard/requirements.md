# Requirements: PII Guard

Every generated Necro server pseudonymises personal data before it reaches the MCP client and resolves the
placeholders only inside the Gatekeeper, right before the adapter is called. The guard is local, rules-based (no
ML) and on by default. It is **pseudonymisation, not anonymisation**: the mapping exists, encrypted, and a human
with the right Cedar permit can see clear values. Concept inspired by
[watt-mind/pii-guard](https://github.com/watt-mind/pii-guard) (Apache-2.0); no code was copied.

## Requirement 1 – Result pseudonymisation

1. WHEN a tool result contains a value in a field whose effective sensitivity is `personal` or `secret` THE SYSTEM
   SHALL replace the value with a placeholder before the result leaves the Gatekeeper.
2. WHEN any string in a result (any field, nested objects and arrays included) contains a value found by a
   detector or a registered known value THE SYSTEM SHALL replace that part of the string with a placeholder.
3. WHEN a description declares a field `public` but its values are IBANs (or other detected values) THE SYSTEM SHALL
   still pseudonymise them (free-text detection does not trust declarations).

## Requirement 2 – Detectors

1. THE SYSTEM SHALL detect IBANs only when the ISO 13616 mod-97 checksum is valid.
2. THE SYSTEM SHALL detect e-mail addresses, phone numbers (`+` international form and national form with a
   leading 0 and separators) and payment card numbers (13–19 digits, Luhn-valid).
3. THE SYSTEM SHALL detect tax and social-security style identifiers through a configurable list of patterns.
4. THE SYSTEM SHALL detect a date of birth only in fields categorised `birth-date` or when a cue (born, DOB, date of
   birth, birthday) precedes the date, so ordinary dates stay readable.

## Requirement 3 – Known values

1. THE SYSTEM SHALL offer `PiiGuard.registerKnownValues(subject, [{ value, category }])`, a server option
   `knownValues` and an optional adapter hook `knownValues()`; registered values are pseudonymised wherever they
   appear (exact values and substrings of free text).

## Requirement 4 – Placeholders

1. THE placeholder format SHALL be `[[<LABEL>_<hex>]]` with 4–8 lower-case hex digits, e.g. `[[PERSON_7f3a]]`,
   `[[IBAN_20c2]]`.
2. THE hex part SHALL be derived with HMAC-SHA-256 under a per-session key; the same value SHALL get the same
   placeholder within one session, and a collision with a different value SHALL lengthen the placeholder.

## Requirement 5 – Resolution in the Gatekeeper

1. WHEN tool arguments contain placeholders THE Gatekeeper SHALL resolve them only right before `target.invoke`
   (for writes after the approval was consumed) and before a dry run.
2. WHEN a placeholder is unknown in the caller's session, was minted in another session or belongs to a shredded
   subject THE Gatekeeper SHALL block the call with a plain-English reason, record a `blocked` outcome and not call
   the adapter.
3. THE intent entry and the approval record SHALL keep the placeholders as the agent sent them.

## Requirement 6 – Encrypted mapping and erasure

1. THE mapping placeholder → value SHALL be stored encrypted in the PII vault (AES-256-GCM, one key per subject).
   The subject is the data subject id of a known value, otherwise the session.
2. WHEN a subject is shredded THE SYSTEM SHALL make its placeholders unresolvable (calls using them are blocked) and
   the Book of the Dead SHALL still verify.

## Requirement 7 – Nothing clear in the Book of the Dead

1. THE Book of the Dead SHALL never contain a clear value that was registered or pseudonymised: parameters, intents,
   results, dry runs, error messages and corrections are recorded with placeholders or fingerprints.
2. THE outcome entry SHALL record the hash of the raw result and which paths/categories were pseudonymised.

## Requirement 8 – Clear text only by Cedar

1. THE existing Cedar action `readSensitive` SHALL mean "receive clear values instead of pseudonyms". WHEN it is not
   permitted (the default) THE result SHALL carry placeholders; WHEN it is permitted the outcome SHALL record the
   permitting policies (`unmaskedBy`).
2. THERE SHALL be no flag, environment variable or option that turns the guard off.

## Requirement 9 – Errors and dry runs

1. THE SYSTEM SHALL pseudonymise error messages and dry-run results returned to the client.
