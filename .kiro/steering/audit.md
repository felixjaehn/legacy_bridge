---
inclusion: always
---

# Audit rules (Book of the Dead)

- **No log entry, no action.** Every tool call goes through the Book of the Dead. If the entry cannot be written the call
  is blocked (fail-closed). Never catch-and-ignore a Book of the Dead error.
- **Two entries per action:** `intent` before the call (intent, policy decision) and `outcome` after it (status,
  document number, response hash). They share a `correlationId`.
- **Fields per entry:** timestamp (UTC, server clock), principal (pseudonym), agent (client + model), intent
  (agent's words, truncated), tool + system + description hash, parameters (sensitive fields redacted), policy
  decision (which Cedar policy), approval (who, when, dry-run result), result, `prevHash`, `hash`, `correlationId`.
- **Hash chain:** SHA-256 over canonical JSON of the entry without `hash`. `necro verify` recomputes the chain and
  reports the first broken entry. A daily Ed25519-signed anchor detects replacement of the whole file.
- **PII** never goes into the chain. It is encrypted next to it (AES-256-GCM, one key per data subject) and only
  referenced. GDPR erasure = destroy the key (crypto-shredding); the chain stays verifiable.
- **Pseudonyms and fingerprints only.** Parameters, results and intents in the chain hold PII Guard placeholders or
  keyed `[redacted hmac-sha256:…]` fingerprints (unkeyed `sha256:` only without a PII guard); a book filter refuses
  any clear value the guard has seen (nothing is written). Human free text (rejection reasons) is pseudonymised
  in the request's PII session before it is stored, reaches the agent or the chain: registered known values,
  detector hits and every clear value behind the request's own placeholders (fail-closed). A name the request never
  contained and no detector matches cannot be recognised. Screens never show unkeyed fingerprints.
- **Reveals** of sensitive values are events (`pii-revealed` / `pii-reveal-denied`: who, approval, field, category,
  placeholder or fingerprint, policy) written before the value is sent; no entry, no value.
- **Field-semantics confirmations** (`field-semantics-confirmed`) and classification confirmations record
  "agent proposed X, human set Y" with the person who confirmed.
- **Human corrections** are recorded as "agent proposed X, human set Y".
- Retention periods are configuration, not code.
