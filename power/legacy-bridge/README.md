# Kiro Power: legacy-bridge

This power packages Legacy Bridge for Kiro in the Agent Plugins format. It bundles:

- **An MCP server** (`mcp.json`): the generated SAP mock info-record server `generated/inforecord`, started over
  stdio by the real CLI entry `packages/cli/src/bin.ts serve`, for the person in `BRIDGE_PRINCIPAL`.
- **Skills** (`skills/*/SKILL.md`), step by step:

  | Skill                | What it does                                                                                         |
  | -------------------- | ---------------------------------------------------------------------------------------------------- |
  | `generate`           | description into `legacy/`, `bridge generate`, review, human confirmation with `bridge enrich apply` |
  | `connect-mcp-client` | stdio or HTTP with an audience-bound token, first audited call                                       |
  | `new-app`            | `bridge new app` from a Kiro spec, `--profile read-only`, `--check` / `--update`                     |
  | `operate`            | `bridge block` / `release`, `bridge verify`, `bridge anchor`, `bridge data map`                      |
  | `security-rules`     | the non-negotiable security and audit rules of the repository as best practices                      |

The power does not contain the template itself. It works against a checkout of the repository.

Works with SAP systems; not affiliated with SAP SE. All data in the repository is invented test data.

## Requirements

- A checkout of <https://github.com/felixjaehn/legacy_bridge> with `pnpm install` done (Node.js 22 or newer).
- `LEGACY_BRIDGE_HOME`: the absolute path of that checkout, set in the environment Kiro starts MCP servers in.
  Every path in `mcp.json` is built from it, and the audit log of the server lives in `$LEGACY_BRIDGE_HOME/.bridge`.
- `BRIDGE_PRINCIPAL` and `BRIDGE_GROUPS`: the person the agent works for and their groups, e.g. `alice` and
  `inforecord-readers` (reads) or `inforecord-writers` (reads, and writes that wait for a second person).
- The SAP mock for the info-record server: `pnpm --filter @legacy-bridge/sap-mock start` in the checkout.

<!-- TODO(user): confirm that your Kiro version expands ${LEGACY_BRIDGE_HOME} inside "args" of a power's mcp.json, not only inside "env". If it does not, replace ${LEGACY_BRIDGE_HOME} in the args with the absolute path of your checkout. -->

The server runs `node --import <checkout>/node_modules/tsx/dist/loader.mjs` with `TSX_TSCONFIG_PATH` pointing at the
checkout's `tsconfig.json`, so it starts from any working directory.

## Install

**Kiro CLI (v3):**

```bash
kiro-cli powers install ./power/legacy-bridge      # from the repository root
```

or, inside a chat session, `/powers install ./power/legacy-bridge`.

**Kiro IDE:** open the Powers panel, choose **Add Custom Power**, then **Import power from a folder** and pick
`power/legacy-bridge`, or **Import power from GitHub** with the repository URL and the folder `power/legacy-bridge`.

## Check it

`scripts/test/power.test.ts` (part of `pnpm test`) validates this folder: the required fields of `plugin.json` and
`mcp.json`, the kebab-case name and the semantic version, the front matter of every `SKILL.md`, that every `bridge`
command a skill mentions exists in the CLI, that every path in `mcp.json` exists in the checkout, and that the
security skill names every rule of `.kiro/steering/security.md`.

## License

Apache-2.0, like the repository.
