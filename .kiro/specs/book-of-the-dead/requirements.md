# Requirements: Book of the Dead (audit log)

## Introduction

The Book of the Dead records every tool call: who, on whose behalf, what, why, and with which result. Any later change
must be detectable. Principle: no log entry, no action.

## Requirement 1 – Append-only hash chain

**User story:** As an auditor, I want every entry chained to the previous one, so that I can prove nothing was
changed, removed or reordered.

1. WHEN an entry is appended THE system SHALL set `seq` to the previous `seq + 1`, `prevHash` to the previous entry's
   `hash` (or 64 zeros for the first entry) and `hash` to SHA-256 over the canonical JSON of the entry without `hash`.
2. THE system SHALL only append to the log file; it SHALL never rewrite existing lines.
3. WHEN `verify` runs THE system SHALL recompute every hash and report the first entry whose `seq`, `prevHash` or
   `hash` does not match, including its line number.
4. IF any byte of any entry is changed THEN `verify` SHALL report a break at or before that entry.

## Requirement 2 – Two entries per action

1. THE system SHALL write an `intent` entry before the call and an `outcome` entry after it, sharing a
   `correlationId`.
2. IF a call never produced an outcome THEN `verify` SHALL list the correlation id as open (crashed calls stay
   visible).

## Requirement 3 – Fail-closed

1. IF an entry cannot be written THEN `append` SHALL throw and the caller SHALL not execute the action.
2. THE system SHALL flush each entry to disk (`fsync`) before returning.

## Requirement 4 – Daily anchor

**User story:** As an auditor, I want a signed anchor of the chain head, so that replacing the whole file is detectable.

1. WHEN `anchor` runs THE system SHALL sign `{date, seq, hash}` of the current head with an Ed25519 key and store it
   in an anchors file.
2. WHEN `verify` runs with anchors THE system SHALL check every anchor's signature and that the chain contains the
   anchored `seq` with the anchored `hash`.
3. IF the log file was replaced by a different valid chain THEN `verify` SHALL fail at an anchor.

## Requirement 5 – Personal data outside the chain

1. THE system SHALL store personal data encrypted with AES-256-GCM, one key per data subject, outside the chain and
   only reference it (`pii:<subject>:<id>`).
2. WHEN a subject is erased THE system SHALL destroy the subject's key (crypto-shredding) and `verify` SHALL still
   pass.
3. AFTER erasure the referenced data SHALL be unreadable.

## Requirement 6 – Redaction

1. THE system SHALL redact parameters marked `personal` or `secret` before they enter the chain and keep a SHA-256
   fingerprint instead.
