# Design: PII Guard

## Package

`packages/pii-guard` (`@legacy-bridge/pii-guard`, depends on `@legacy-bridge/audit-log` and `@legacy-bridge/ir`):

| Module           | Content                                                                                                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detectors.ts`   | pure span detectors (`detectIbans`, `detectEmails`, `detectPhones`, `detectCards`, `detectIds`, `detectBirthDates`), checksums `ibanValid` / `luhnValid`, `detect` (no overlaps, placeholders untouched), `wholeValueLabel` |
| `placeholder.ts` | `CATEGORY_LABELS`, `labelFor`, `PLACEHOLDER_RE`, `formatPlaceholder`, `parsePlaceholder`, `findPlaceholders`, `placeholderDigest` (HMAC-SHA-256)                                                                            |
| `store.ts`       | `MappingStore` interface, `MemoryMappingStore`, `VaultMappingStore` (PiiVault + per-session index)                                                                                                                          |
| `session.ts`     | `PseudonymSession` (`pseudonymise`, `pseudonymiseText`, `scan`, `resolve`), `PlaceholderError`, `KnownValue(Set)`, `PiiFieldInfo`                                                                                           |
| `guard.ts`       | `PiiGuard` (`session(principal)`, `openSession(id?)`, `registerKnownValues`, `shred`, `lookup`, `bookFilter`, `scrubClear`)                                                                                                 |
| `fingerprint.ts` | `fingerprintPii` for processes without a session (approval store)                                                                                                                                                           |
| `display.ts`     | `maskForDisplay`, `displayKind`: masked forms for the approval screen (never for the chain)                                                                                                                                 |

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

`BridgeEnvironment.open` creates the guard (`VaultMappingStore` under `BRIDGE_HOME/pii`, master key
`BRIDGE_HOME/keys/pii-guard.key`, mode 0600) and installs `book.addFilter(guard.bookFilter)`. `createOperationRunner`
passes `env.piiGuard.session(principal)` plus input/output categories (`field.category` or `inferField`). The server
factory registers `ServerOptions.knownValues` and `Adapter.knownValues()` before the first call (fail-closed), adds
`PLACEHOLDER_NOTE` to every tool description and pseudonymises corrections in `bridge_approval_status`.

Sessions are per principal and process rather than per `McpServer`, because the HTTP handler may build a server per
request; a read and the later write of the same principal must share the mapping.

## Decisions

- Labels: a detector label beats the category label (`bank-account` holding a valid IBAN → `IBAN`), so one value has
  one placeholder.
- Strings the session pseudonymised once are re-pseudonymised everywhere (whole values from 3 characters, substrings
  from 5), which catches echoes in free text and error messages.
- `mask.ts` was removed; `[masked: …]` no longer exists. `readSensitive` keeps its name.

## Approval screen: masked display, reveal, sensitive corrections

`packages/pii-guard/src/display.ts`: `maskForDisplay(value, labelOrCategory)` and `displayKind` (IBAN: country and
check digits, three fixed star groups, last four; e-mail: first character and domain; phone: last three digits;
card: last four; salary: stars plus currency; secret: stars only; anything else: last two, short values only stars).
A final check returns stars if a rule would ever contain the whole value. Display only, never for the chain.

`packages/web/src/server/sensitive.ts`:

- `Masker` looks each placeholder of an approval up once (`PiiGuard.lookup(approval.piiSession, ph)`) and gives a
  `MaskedValue {ref, label, masked, state ok|unknown|shredded}`; `text()` masks placeholders inside strings (dry run,
  evidence, agent statement, reason). `approvalView(a, expired, lookup)` uses it; parameters keep placeholders or
  fingerprints, never clear values, so the JSON API is safe too.
- `approvalRefs(a)`: every revealable reference with its first path (`params.Iban`, `dryRun.wouldStore.Iban`, ...);
  `param:<name>` for a sensitive parameter the agent sent in clear (event records a fingerprint, not a placeholder).
- `revealValue(deps, user, a, ref)`: format check (400, not recorded) → rate limit (every attempt) → reference part of
  the approval → Cedar `revealSensitive` with the tool kill switch in the context → lookup (shredded 410, unknown 404)
  → `book.append` event → value. Every refusal after the format check is recorded as `pii-reveal-denied`.
  If an append throws the value is not returned (503).
- `protectCorrections(guard, a, corrections)`: sensitive fields (declared personal/secret or holding placeholders) get
  `PiiGuard.pseudonymiseFor(a.piiSession, value, label, subject)`; label = detector label of the new value, else the
  label of the agent's placeholder; subject = the agent value's subject. A placeholder correction must resolve in the
  request's session. `decideApproval(..., protect)`; `checkCorrections` refuses clear values for sensitive fields.

Endpoints: `POST /approve/:id/reveal` (form, renders the page with the one value shown) and
`POST /api/approvals/:id/reveal` (JSON `{ref}`, header `x-csrf-token`). Reveal buttons are native submit buttons of a
separate `#reveal-form` (attribute `form`), so they never become the default button of the decision form; the script
fetches the API, replaces every `[data-masked-ref]` of that reference, hides the button, moves focus to the value and
writes the notice into the `role="status"` region. The button is only rendered when Cedar permits the reveal.

Cross-process placeholders: the web process mints corrections in the MCP server's session id. `PseudonymSession.mint`
now checks the store before saving (reuse the same value, lengthen on a different one) and `VaultMappingStore` keeps
the first index line for a placeholder and reloads its index when the file size changed, so neither process can
redirect a placeholder of the other.
