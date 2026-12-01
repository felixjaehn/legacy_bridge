---
name: operate
description: Operate a running Legacy Bridge - block a tool or all writes with the kill switch, release it, verify the hash-chained audit log, sign the daily anchor and show the data map of which tool touches which personal data.
---

# Operate Legacy Bridge

State lives in `.bridge/` of the repository or in `BRIDGE_HOME`. Run the commands from the repository root with the
same `BRIDGE_HOME` as the servers.

## Kill switch

```bash
pnpm bridge block <tool>       # this tool is refused at once, reads of other tools keep working
pnpm bridge block --writes     # every write is refused, reads keep working
pnpm bridge release <tool>     # lift the block of one tool
pnpm bridge release --writes   # lift the global write block
```

Blocks act in the Gatekeeper on the next call. A blocked call still gets an intent and an outcome entry.
Auto-approved writes never run while a kill switch is on.

## Audit log

```bash
pnpm bridge verify     # recompute the SHA-256 chain and check the signed anchors
pnpm bridge anchor     # sign the current chain head (daily Ed25519 anchor)
```

- `✔ Audit log intact: n entries …` means every hash recomputes. Calls without an outcome are listed (crashed or
  still pending).
- `✖ Audit log BROKEN at entry n (line m): …` names the first broken entry; everything before it is intact. Keep the
  file as evidence and compare it with the newest anchor.
- The auditor view at `http://localhost:4747/audit` (sign in as an auditor) shows the same check as a word
  ("Chain intact" or "Chain broken at line n") and links to the line.

## Data map

```bash
pnpm bridge data map generated/<id> [generated/<id2> ...]
pnpm bridge data map --json
pnpm bridge data map --out docs/data-map.md
```

Per tool: data categories, sensitive and unconfirmed fields and the Cedar policies that let someone see clear
values (`readSensitive`, `revealSensitive`).

## Other checks

```bash
pnpm bridge stopwatch                  # time-to-MCP per description
pnpm bridge gate simulate              # read, blocked, pending and approved in a scratch directory
pnpm bridge new app --check <name>     # template-owned app files unchanged
```

Erasing a person's data destroys their key in the PII vault (crypto-shredding); `bridge verify` still passes
afterwards. Retention periods are configuration.
