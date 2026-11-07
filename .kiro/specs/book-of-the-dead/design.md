# Design: Book of the Dead

## Files (under the state directory, default `.necro/`)

| File                                     | Content                                                    |
| ---------------------------------------- | ---------------------------------------------------------- |
| `book-of-the-dead/chain.jsonl`           | one canonical-JSON entry per line, append-only             |
| `book-of-the-dead/anchors.jsonl`         | signed daily anchors `{date, seq, hash, keyId, signature}` |
| `book-of-the-dead/vault/<subject>.jsonl` | AES-256-GCM encrypted PII records                          |
| `keys/vault/<subject>.key`               | 32-byte data key per subject (deleted on erasure)          |
| `keys/anchor.ed25519.pem`                | anchor signing key (local mode; KMS in production)         |

## Entry

```ts
Entry {
  seq, ts, kind: 'intent' | 'outcome' | 'approval' | 'event', correlationId,
  principal?, agent?: {client, model?}, intent?, tool?, system?, descriptionHash?,
  params?, decision?: {effect: 'allow'|'deny', policies: string[], reason?},
  approval?: {id, status, approver?, at?, dryRun?, corrections?},
  result?: {status: 'ok'|'error'|'blocked'|'pending', documentNumber?, responseHash?, message?},
  data?: Record<string, unknown>,
  prevHash, hash
}
```

`canonicalJson` sorts object keys recursively, drops `undefined`, rejects non-finite numbers. `hash =
sha256(canonicalJson(entry without hash))`.

## API

- `BookOfTheDead.open(dir)` – reads the head (`seq`, `hash`) from the last line; recovers if the file is empty.
- `append(partial)` → full entry; uses `fs.appendFileSync` + `fsyncSync`; throws on any I/O error.
- `entries()`, `byCorrelation(id)`, `find(predicate)`.
- `verify({anchors, publicKey})` → `{ok, count, firstBreak?: {seq, line, reason}, openCorrelations, anchors}`.
- `anchor(privateKey)` → writes signed anchor for the head.
- `PiiVault` – `put(subject, value) → ref`, `get(ref)`, `shred(subject)`.
- `redact(params, sensitivity)` → params with `"[redacted sha256:…]"` for personal/secret fields.

## Concurrency

Single writer per process. A lock file (`chain.lock`, `O_EXCL`) guards against two processes appending; stale locks
older than 30 s are taken over.

## Testing

- PBT: for any chain of 1–20 random entries and any (line, byte position, replacement char) mutation that changes the
  file, `verify` fails at a line ≤ the mutated line.
- PBT: deleting or swapping any line fails verify.
- Replacement of the whole file with a freshly built chain fails at the anchor.
- Shredding keeps verify green and makes `get` throw.
- Writing to a read-only directory throws (fail-closed).
