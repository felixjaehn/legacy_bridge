# @legacy-bridge/pii-guard

Reversible pseudonymisation for every Bridge server. Personal data in tool results is replaced with placeholders
like `[[PERSON_7f3a]]` or `[[IBAN_20c2]]` before it reaches the MCP client. The agent passes placeholders back
unchanged; the Gatekeeper resolves them to the real values only right before the adapter call (for writes after
the approval by a second person was consumed).

This is **pseudonymisation, not anonymisation**: the mapping exists, encrypted in the PII vault, and a principal
with a Cedar `readSensitive` permit receives clear values. The guard is local and rules-based (no ML, no network).

## What gets replaced

| Source                                                                                     | Example                    | Placeholder label                                                                                                   |
| ------------------------------------------------------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| IR field with effective sensitivity `personal`/`secret`                                    | `name`, `iban`, `salary`   | from the data category (`PERSON`, `BANK`, `SALARY`, …) or the detector if the whole value matches (`IBAN`, `EMAIL`) |
| Known values (`registerKnownValues`, `ServerOptions.knownValues`, `Adapter.knownValues()`) | a customer name            | detector label or category label                                                                                    |
| Detectors on every string, including fields declared public, error messages and dry runs   | free text                  | `IBAN`, `EMAIL`, `PHONE`, `CARD`, `SSN`, `TAXID`, `DOB`                                                             |
| Strings the session pseudonymised before                                                   | an echoed name in an error | same placeholder                                                                                                    |

Detectors: IBAN with the ISO 13616 mod-97 checksum; e-mail; phone numbers in `+` international form or national
form with a leading 0 and a separator; payment cards with 13–19 digits and a valid Luhn checksum; identifier patterns
(`DEFAULT_ID_PATTERNS`: US social-security style, UK national-insurance style, German tax-number style; replace with
`detectors.idPatterns`); dates of birth only in `birth-date` fields or after a cue (born, DOB, date of birth,
birthday).

## API

```ts
import { PiiGuard, VaultMappingStore } from '@legacy-bridge/pii-guard';

const guard = new PiiGuard({ store: new VaultMappingStore(dir, vault), key }); // the runtime does this
guard.registerKnownValues('customer-1000', [{ value: 'Riverside Lamp Works', category: 'person-name' }]);
const session = guard.session('alice'); // one per principal and process
const { data, replaced } = session.pseudonymise(result, { sensitivity, categories });
session.resolve(params); // throws PlaceholderError for unknown/foreign/shredded ones
guard.lookup(sessionId, '[[IBAN_20c2]]'); // for an audited reveal from another process
guard.pseudonymiseFor(sessionId, 'DE12…', 'IBAN'); // a value a human typed for that session (correction)
maskForDisplay('DE89370400440532013000', 'IBAN'); // 'DE89 **** **** **** 3000' (approval screen only)
guard.shred('customer-1000'); // crypto-shredding: placeholders become unresolvable
```

Placeholders are `[[<LABEL>_<4–8 hex>]]`, derived with HMAC-SHA-256 under a per-session key (derived from
`BRIDGE_HOME/keys/pii-guard.key`), stable per value within a session; a collision lengthens the hex part. The
mapping is stored with `PiiVault` (AES-256-GCM, one key per data subject; subject = known value's subject, otherwise
`session-<id>`); a per-session index under `BRIDGE_HOME/pii/sessions/` holds placeholder, label, subject and vault
reference, never a clear value. `bookFilter` is installed on the audit log by `BridgeEnvironment` and removes
any clear value the guard has seen from intents, params, dry runs, corrections, messages and data before hashing.

## Limits

- Rules-based: a name in free text is only found when it is a known value or was pseudonymised before in the same
  session. Unusual identifier formats need custom `idPatterns`.
- Known strings shorter than 5 characters are only replaced as whole values, never inside text.
- Clear values live in process memory while the server runs; a new process starts a new session and cannot resolve
  older placeholders.

## Credits

Concept inspired by [watt-mind/pii-guard](https://github.com/watt-mind/pii-guard) (Apache-2.0, Python): placeholder
pseudonymisation in front of an LLM with reversible mapping. No code was copied; this is an independent TypeScript
implementation.
