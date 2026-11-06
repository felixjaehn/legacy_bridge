# KIRO_LOG

Running log of decisions and Kiro features used while building Necro-Bridge. Source for `docs/write-up.md`.

| Date (CET) | Decision / work | Kiro feature | Result | Credits |
|---|---|---|---|---|
| 2026-11-06 | Researched rules, 2025 winner (InteractionKit), Kiro Crew Apps, Powers, MCP elicitation support | Kiro CLI web tools | Plan v2: Skeleton Crew + Power + Crew app "Séance"; elicitation native in Kiro CLI ≥ 2.34 | – |
| 2026-11-06 | Task 1: monorepo, steering (product, tech, structure, security, audit, sap with `fileMatch`), pre-commit hook, submission guard + CI | Steering, Hooks (PreToolUse, exit 2 blocks), CLI | Guard unit-tested (11 cases). `.kiro/settings/mcp.json` is write-protected for the agent by a permission rule → template in `docs/kiro/mcp.json`, copied by a human | – |
