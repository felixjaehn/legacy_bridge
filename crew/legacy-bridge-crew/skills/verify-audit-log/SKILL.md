---
name: verify-audit-log
description: Verify the hash-chained audit log of Legacy Bridge - recompute the chain with bridge verify, read the first broken entry, check anchors and open the case in the auditor view.
triggers:
  - verify the audit log
  - check the hash chain
  - was the audit log tampered with
always: false
---

# Verify the audit log

1. In the checkout at `$LEGACY_BRIDGE_HOME`, with the same `BRIDGE_HOME` as the servers:

   ```bash
   pnpm bridge verify
   ```

2. Read the result:
   - `✔ Audit log intact: n entries, head <hash>…, k anchor(s) valid`: every SHA-256 hash recomputes over the
     canonical JSON of its entry and links to the previous one. Calls without an outcome are listed (crashed or still
     pending); follow them up.
   - `✖ Audit log BROKEN at entry n (line m): <reason>`: the first broken entry. Entries before it are intact; entries
     after it are unverified. Do not repair the file. Keep it as evidence and report the line and the reason.
3. Anchors: `pnpm bridge anchor` signs the current head (daily, Ed25519). A whole-file replacement fails against the
   last anchor even if the new file is internally consistent.
4. In the browser: sign in as an auditor (demo user `erin`) at `http://localhost:4747/audit`. The page prints "Chain
   intact" or "Chain broken at line n" and links to that line; a case page shows intent, approval, outcome and reveal
   events of one correlation id.
5. Never look for clear personal values in the chain: it holds placeholders and keyed fingerprints only. Clear values
   live encrypted in the PII vault, one key per data subject.
