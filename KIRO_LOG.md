# KIRO_LOG

Running log of decisions and Kiro features used while building Necro-Bridge. Source for `docs/write-up.md`.

| Date (CET) | Decision / work | Kiro feature | Result | Credits |
|---|---|---|---|---|
| 2026-11-06 | Researched rules, 2025 winner (InteractionKit), Kiro Crew Apps, Powers, MCP elicitation support | Kiro CLI web tools | Plan v2: Skeleton Crew + Power + Crew app "Séance"; elicitation native in Kiro CLI ≥ 2.34 | – |
| 2026-11-06 | Task 1: monorepo, steering (product, tech, structure, security, audit, sap with `fileMatch`), pre-commit hook, submission guard + CI | Steering, Hooks (PreToolUse, exit 2 blocks), CLI | Guard unit-tested (11 cases). `.kiro/settings/mcp.json` is write-protected for the agent by a permission rule → template in `docs/kiro/mcp.json`, copied by a human | – |
| 2026-11-06 | Language policy: everything in English, no German terms (Gatekeeper, Book of the Dead, Price Ghost, Customer Oracle, Ghost SAP, Haunted Post) | Steering (`product.md` glossary) | Renamed packages/apps before any code depended on them | – |
| 2026-11-06 | Task 2: Necro-IR spec in EARS → tests → code; `necro ir validate` | Specs (requirements/design/tasks), PBT | Roundtrip PBT (200 runs) + "unknown ⇒ critical" PBT green | – |
| 2026-11-06 | Node 20 too old for Vitest 5 (`Map.groupBy`) → pinned Node 22 via `.nvmrc` | – | Caught by first test run | – |
| 2026-11-06 | Task 3: Book of the Dead – SHA-256 chain over canonical JSON, fsync + lock file, Ed25519 anchors, AES-GCM PII vault with crypto-shredding; `necro verify`, `necro anchor` | Specs, PBT, Hook (PostFileSave on `packages/book-of-the-dead/`) | PBT: any 1-char change / delete / swap is detected; whole-file replacement caught by anchor | – |
| 2026-11-06 | Task 4: Gatekeeper – Cedar base policies (forbid wins over any app permit), `@id`-keyed policies, Cedar error ⇒ deny, file approval store, kill switch, `execute()` as single choke point; `necro gate simulate`, `necro exorcise` | Specs, PBT, Hook (PostFileSave on `*.cedar`) | PBT with permit-all app policy (1000 runs). Mutation check: dropping `approver != principal.id` from base policy → PBT counterexample `bob approves bob` in 101 ms | – |
