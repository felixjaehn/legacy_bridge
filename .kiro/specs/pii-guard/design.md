# Design: PII Guard

## Package

`packages/pii-guard` (`@necro/pii-guard`, depends on `@necro/book-of-the-dead` and `@necro/ir`):

| Module           | Content                                                                                                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detectors.ts`   | pure span detectors (`detectIbans`, `detectEmails`, `detectPhones`, `detectCards`, `detectIds`, `detectBirthDates`), checksums `ibanValid` / `luhnValid`, `detect` (no overlaps, placeholders untouched), `wholeValueLabel` |
| `placeholder.ts` | `CATEGORY_LABELS`, `labelFor`, `PLACEHOLDER_RE`, `formatPlaceholder`, `parsePlaceholder`, `findPlaceholders`, `placeholderDigest` (HMAC-SHA-256)                                                                            |
| `store.ts`       | `MappingStore` interface, `MemoryMappingStore`, `VaultMappingStore` (PiiVault + per-session index)                                                                                                                          |
| `session.ts`     | `PseudonymSession` (`pseudonymise`, `pseudonymiseText`, `scan`, `resolve`), `PlaceholderError`, `KnownValue(Set)`, `PiiFieldInfo`                                                                                           |
| `guard.ts`       | `PiiGuard` (`session(principal)`, `openSession(id?)`, `registerKnownValues`, `shred`, `lookup`, `bookFilter`, `scrubClear`)                                                                                                 |
| `fingerprint.ts` | `fingerprintPii` for processes without a session (approval store)                                                                                                                                                           |

## Data flow in `Gatekeeper.execute`

1. Intent entry: params through `recordableParams` (placeholders kept, other sensitive values fingerprinted) and then
   `pseudonymise` (detectors, known values); intent text pseudonymised.
2. Cedar decision, approval consumed for writes.
3. `resolve(effectiveParams)`; a `PlaceholderError` gives a `blocked` outcome with the policy marker `pii-guard`.
4. `target.invoke(resolved)`, `scrubSecrets`.
5. `readSensitive` permitted: clear data, outcome `data.unmaskedBy` if `scan` finds anything. Otherwise
   `pseudonymise(result, { resultSensitivity, resultCategories })`, outcome `data.pseudonymised: [{ path, label }]`
   (indices generalised to `[]`). `responseHash` is over the raw result.
6. Errors: secret scrub, then pseudonymise. If pseudonymisation itself fails, the result is withheld.

Approval creation resolves the params first (no approval for unresolvable placeholders), runs the dry run with real
values and stores the pseudonymised dry run; the approval keeps the agent's params and `piiSession`.

## Runtime

`NecroEnvironment.open` creates the guard (`VaultMappingStore` under `NECRO_HOME/pii`, master key
`NECRO_HOME/keys/pii-guard.key`, mode 0600) and installs `book.addFilter(guard.bookFilter)`. `createOperationRunner`
passes `env.piiGuard.session(principal)` plus input/output categories (`field.category` or `inferField`). The server
factory registers `ServerOptions.knownValues` and `Adapter.knownValues()` before the first call (fail-closed), adds
`PLACEHOLDER_NOTE` to every tool description and pseudonymises corrections in `necro_approval_status`.

Sessions are per principal and process rather than per `McpServer`, because the HTTP handler may build a server per
request; a read and the later write of the same principal must share the mapping.

## Decisions

- Labels: a detector label beats the category label (`bank-account` holding a valid IBAN → `IBAN`), so one value has
  one placeholder.
- Strings the session pseudonymised once are re-pseudonymised everywhere (whole values from 3 characters, substrings
  from 5), which catches echoes in free text and error messages.
- `mask.ts` was removed; `[masked: …]` no longer exists. `readSensitive` keeps its name.
