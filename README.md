# Legacy Bridge

**Any legacy interface. One command. Every call on the record.**

Legacy Bridge turns a legacy interface description – SAP OData `$metadata`, SOAP WSDL, RFC/BAPI signatures or COBOL
copybooks – into a typed MCP server. Every call passes the **Gatekeeper** (Cedar policies, default-deny, every write
waits for a second human unless an explicit Cedar rule permits that low-risk write), personal data reaches the model only as placeholders (**PII Guard**), and every call lands
in the **Audit log** (hash-chained and tamper-evident).

Built with [Kiro](https://kiro.dev) for Kiroween 2026 – category _Skeleton Crew_.

> Legacy Bridge is an independent open-source project and is not affiliated with, endorsed by or sponsored by SAP SE.
> "SAP", "S/4HANA" and related names are used descriptively only.

## Quickstart

```bash
pnpm install
pnpm bootstrap
pnpm check
```

The core path is two commands (see [docs/skeleton.md](docs/skeleton.md) for every extension point):

```bash
pnpm bridge generate legacy/inforecord.edmx --system inforecord        # description -> generated/inforecord/
BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=inforecord-readers pnpm bridge serve generated/inforecord   # MCP over stdio
```

## Build an app on the template

An app is an `app.json` (targets, settings, policies, tools as steps, conditions and actions) plus a rules module.
The template registers the tools and runs every step through the Gatekeeper, the PII Guard and the audit log. Both
example apps are built this way and only this way.

```bash
pnpm bridge new app parcel-desk --spec .kiro/specs/app-template/app.json   # apps/parcel-desk/ from the example spec
pnpm install                                                               # link the workspace packages
pnpm vitest run apps/parcel-desk                                           # starter test + architecture test
pnpm bridge new app --check parcel-desk                                    # template-owned files unchanged? exit 0/1
```

Add `--profile read-only` for an app that can never write. Step-by-step guide: [docs/apps.md](docs/apps.md#build-your-own-app);
spec template: [.kiro/specs/app-template/requirements.md](.kiro/specs/app-template/requirements.md); format and
extension points: [docs/skeleton.md](docs/skeleton.md).

## Console: generate and host from the browser

```bash
pnpm web --console .bridge/console    # http://localhost:4747/projects (127.0.0.1 only)
```

Upload a description, confirm what needs a human, start a hosted MCP endpoint at `/mcp/<project>`, get your own token and
paste the client configuration into your MCP client. Every hosted call goes through the Gatekeeper, the PII guard
and the project's own Audit log. Nothing is deployed; a hosted offering is a roadmap item. See
[docs/hosted-console.md](docs/hosted-console.md).

## Demo

`pnpm demo:stack` starts both apps and the console on 127.0.0.1. The demo video follows
[docs/demo/storyboard.md](docs/demo/storyboard.md): about 3 minutes in English, scene by scene with the URL, the
user to sign in as, the exact prompt or command and the voice-over, from the fear of AI in German companies to the
build flow that turns an interface description into a hosted, audited MCP endpoint. Recording tips and a fallback
shot list: [docs/demo/recording-checklist.md](docs/demo/recording-checklist.md). Screenshots appear in
`docs/demo/screens/` after you run `pnpm demo:screens` locally.

The web UI (app shell, audit log views, landing page) and what it adds on top of the inspiring templates:
[docs/ui-redesign.md](docs/ui-redesign.md).
The dashboard design system (reference research, tokens with measured contrast, component catalogue) and its
public showcase page `/design-system`: [docs/design-system.md](docs/design-system.md).

## Testing instructions

Detailed judge instructions follow once the demo apps are complete (see [KIRO_LOG.md](KIRO_LOG.md)). What works end to
end today, with the exact commands that were run, is in [docs/mvp-status.md](docs/mvp-status.md).

Checks (all run in CI on every push to main and every pull request, see `.github/workflows/ci.yml`; the repository
has no git remote yet, so the workflow has not run on GitHub, and every check except the online registry audit was
run locally):

| Check             | Command                                                                      |
| ----------------- | ---------------------------------------------------------------------------- |
| Type check        | `pnpm typecheck`                                                             |
| Lint              | `pnpm lint`                                                                  |
| Format            | `pnpm format:check`                                                          |
| Tests             | `pnpm test` (includes the no-bypass architecture test)                       |
| MCP conformance   | `pnpm test:conformance` ([docs/mcp-conformance.md](docs/mcp-conformance.md)) |
| Submission guard  | `pnpm guard`                                                                 |
| Security scan     | `pnpm security` (offline); `pnpm audit --prod --audit-level high` in CI only |
| Reproducible apps | `pnpm bridge new app --check procurement` and `--check payroll`              |

## Repository layout

- `packages/` – the skeleton (IR, Audit log, Gatekeeper, PII Guard, runtime, generator, adapters, CLI, UI);
  how apps plug in: [docs/skeleton.md](docs/skeleton.md)
- `apps/procurement` – purchasing over MCP: price validities, quantity scales, purchase orders with test run,
  approval and commit (`pnpm demo:procurement`, see [apps/procurement/README.md](apps/procurement/README.md))
- `apps/payroll` – payroll: bank details and salary changes in a COBOL copybook payroll master as batch-input
  records, new IBANs checked by a SOAP verification of payee, names, IBANs and salaries only as placeholders,
  four-eyes approval (`pnpm demo:payroll`, see [apps/payroll/README.md](apps/payroll/README.md))
- [docs/apps.md](docs/apps.md) – plain-English guide to both apps: who decides what, the rules you can change, base
  vs custom work, how to try it
- `pnpm demo:stack` starts both app demos and the console (upload, build flow, hosted MCP) on 127.0.0.1 with one
  temporary state directory and prints every URL; `DEMO_PORTS=0` picks free ports. `pnpm demo:screens` starts the
  same stack in process and walks the demo scenes in headless Google Chrome over the DevTools protocol, writing
  screenshots and a report to `docs/demo/screens/` (`CHROME_PATH` overrides the Chrome binary)
- `.kiro/` – specs, steering, hooks, agents and workflows used to build it

## Naming

Earlier commits used themed working names; see [KIRO_LOG.md](KIRO_LOG.md) (2026-11-07 rename entry) for the
mapping.

## License

[Apache-2.0](LICENSE)
