# Kiro Crew app: Legacy Bridge Crew

A Kiro Crew app that bundles the Legacy Bridge agents and skills for a team: the people who onboard legacy systems,
the auditors and the clerks who use the generated tools. It lives in its own folder, `crew/legacy-bridge-crew/`,
because `apps/*` holds Legacy Bridge's own example apps (their `app.json` is the template's app format, not a Crew
manifest).

Works with SAP systems; not affiliated with SAP SE. All data in the repository is invented test data.

## What is in it

| Resource                        | File                              | Guarantee                                                       |
| ------------------------------- | --------------------------------- | --------------------------------------------------------------- |
| Agent `interface-analyst`       | `agents/interface-analyst.json`   | proposes names, classifications and field semantics only        |
| Agent `auditor`                 | `agents/auditor.json`             | read-only reviewer: never edits, confirms, approves or rejects  |
| Agent `bridge-operator`         | `agents/bridge-operator.json`     | uses the generated tools; never approves its own writes         |
| Skill `onboard-legacy-system`   | `skills/onboard-legacy-system/`   | generate, propose, human confirmation, contract tests, review   |
| Skill `review-pending-approval` | `skills/review-pending-approval/` | an auditor checks a pending write without deciding it           |
| Skill `verify-audit-log`        | `skills/verify-audit-log/`        | `bridge verify`, anchors, first broken entry                    |
| MCP server `bridge-inforecord`  | `app.json` `mcpServers`           | `packages/cli/src/bin.ts serve generated/inforecord` over stdio |

The agents are derived from the Kiro CLI custom agents in `.kiro/agents/*.json` and `.kiro/agents/prompts/*.md` of
the repository and keep their guarantees.

There is **no UI bundle**. A Crew UI would need a front-end build, and this repository is built offline without one;
the web screens of Legacy Bridge (approval screen, auditor view, console) run with `pnpm web` instead.

## Requirements

- A checkout of <https://github.com/felixjaehn/legacy_bridge> with `pnpm install` done (Node.js 22 or newer).
- `LEGACY_BRIDGE_HOME` (absolute path of that checkout), `BRIDGE_PRINCIPAL` and `BRIDGE_GROUPS` in the environment
  Kiro Crew starts MCP servers in. The MCP server entry builds every path from `LEGACY_BRIDGE_HOME`.
- For `bridge-operator`: the SAP mock, `pnpm --filter @legacy-bridge/sap-mock start` in the checkout.

## Install

From the repository root, with Kiro Crew running locally:

```bash
curl -X POST http://localhost:5476/api/apps/install \
  -H 'content-type: application/json' \
  -d '{"source": "./crew/legacy-bridge-crew"}'
```

Then enable the app.

<!-- TODO(user): add the exact enable step for your Kiro Crew version (UI path or API call), and confirm that Crew resolves "@bridge-inforecord" in the tools of agents/bridge-operator.json to the tools of the app's MCP server. -->

To publish the app in a registry, point the entry at this folder of the repository:

```json
{
  "name": "legacy-bridge-crew",
  "source": "https://github.com/felixjaehn/legacy_bridge",
  "subdirectory": "crew/legacy-bridge-crew"
}
```

<!-- TODO(user): check the registry entry fields other than "subdirectory" against the Kiro Crew registry documentation before publishing. -->

## Check it

`scripts/test/crew.test.ts` (part of `pnpm test`) validates this folder: the manifest's required fields, the
kebab-case name and the version, that every agent and skill path is relative and inside the app folder, the fields of
every agent, the read-only and never-confirm guarantees in the prompts, the front matter of every skill, that every
`bridge` command a skill names exists in the CLI and that every MCP server path exists in the checkout.

## License

Apache-2.0, like the repository.
