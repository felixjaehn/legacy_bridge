# Necro-Bridge 🕯

**Any legacy interface. One command. Every call on the record.**

Necro-Bridge turns a legacy interface description – SAP OData `$metadata`, SOAP WSDL, RFC/BAPI signatures or COBOL
copybooks – into a typed MCP server. Every call passes the **Gatekeeper** (Cedar policies, default-deny, every write
waits for a second human) and lands in the **Book of the Dead** (hash-chained, tamper-evident audit log).

Built with [Kiro](https://kiro.dev) for Kiroween 2026 – category *Skeleton Crew*.

> Necro-Bridge is an independent open-source project and is not affiliated with, endorsed by or sponsored by SAP SE.
> "SAP", "S/4HANA" and related names are used descriptively only.

## Quickstart

```bash
pnpm install
pnpm summon:setup
pnpm check
```

## Testing instructions

Detailed judge instructions follow once the demo apps are complete (see [KIRO_LOG.md](KIRO_LOG.md)).

## Repository layout

- `packages/` – the skeleton (IR, Book of the Dead, Gatekeeper, runtime, generator, adapters, CLI, UI)
- `apps/price-ghost` – procurement: supplier price mail → approved SAP price condition
- `apps/payroll-phantom` – payroll: master data changes (IBAN, salaries) with pseudonymised data and four-eyes
  approval (placeholder, built next)
- `.kiro/` – specs, steering, hooks, agents and workflows used to build it

## License

[Apache-2.0](LICENSE)
