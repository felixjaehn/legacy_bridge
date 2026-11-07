# Necro-Bridge 🕯

**Any legacy interface. One command. Every call on the record.**

Necro-Bridge turns a legacy interface description – SAP OData `$metadata`, SOAP WSDL, RFC/BAPI signatures or COBOL
copybooks – into a typed MCP server. Every call passes the **Gatekeeper** (Cedar policies, default-deny, every write
waits for a second human), personal data reaches the model only as placeholders (**PII Guard**), and every call lands
in the **Book of the Dead** (hash-chained, tamper-evident audit log).

Built with [Kiro](https://kiro.dev) for Kiroween 2026 – category _Skeleton Crew_.

> Necro-Bridge is an independent open-source project and is not affiliated with, endorsed by or sponsored by SAP SE.
> "SAP", "S/4HANA" and related names are used descriptively only.

## Quickstart

```bash
pnpm install
pnpm summon:setup
pnpm check
```

The core path is two commands (see [docs/skeleton.md](docs/skeleton.md) for every extension point):

```bash
pnpm necro summon legacy/inforecord.edmx --system inforecord        # description -> generated/inforecord/
NECRO_PRINCIPAL=alice NECRO_GROUPS=inforecord-readers pnpm necro haunt generated/inforecord   # MCP over stdio
```

## Console: summon and host from the browser

```bash
pnpm web --console .necro/console    # http://localhost:4747/projects (127.0.0.1 only)
```

Upload a description, confirm what needs a human, start a hosted MCP endpoint at `/mcp/<project>`, get your own token and
paste the client configuration into your MCP client. Every hosted call goes through the Gatekeeper, the PII guard
and the project's own Book of the Dead. Nothing is deployed; a hosted offering is a roadmap item. See
[docs/hosted-console.md](docs/hosted-console.md).

## Testing instructions

Detailed judge instructions follow once the demo apps are complete (see [KIRO_LOG.md](KIRO_LOG.md)). What works end to
end today, with the exact commands that were run, is in [docs/mvp-status.md](docs/mvp-status.md).

## Repository layout

- `packages/` – the skeleton (IR, Book of the Dead, Gatekeeper, PII Guard, runtime, generator, adapters, CLI, UI);
  how apps plug in: [docs/skeleton.md](docs/skeleton.md)
- `apps/price-ghost` – purchasing over MCP: price validities, quantity scales, purchase orders with test run,
  approval and commit (`pnpm demo:price-ghost`, see [apps/price-ghost/README.md](apps/price-ghost/README.md))
- `apps/payroll-phantom` – payroll: master data changes (IBAN, salaries) with pseudonymised data and four-eyes
  approval (placeholder, built next)
- `.kiro/` – specs, steering, hooks, agents and workflows used to build it

## License

[Apache-2.0](LICENSE)
