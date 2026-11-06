---
inclusion: always
---

# Product: Necro-Bridge

Necro-Bridge turns a legacy interface description into a guarded, audited MCP server with one command.

- **Inputs:** SAP OData V2/V4 `$metadata`, SOAP WSDL/XSD, SAP RFC/BAPI signatures, COBOL copybooks.
- **Pitch:** "Any legacy interface. One command. Every call on the record."
- **Three building blocks**
  1. **Generator** (`necro summon`) – parses a description into the Necro-IR and generates a typed MCP server.
  2. **Gatekeeper** – Cedar policies, default-deny, reads pass, every write waits for a second human.
  3. **Book of the Dead** – hash-chained, append-only audit log: who, on whose behalf, what, why, result.
- **Category:** Kiroween 2026 *Skeleton Crew*. The skeleton is the product; `apps/price-ghost` (procurement price
  changes) and `apps/customer-oracle` (read-only customer service across three legacy systems) prove versatility.
- **Target users:** integration / SAP basis teams, business departments (procurement, sales, accounting), internal audit.
- **North-star metric:** *time-to-MCP* – from dropping a description into `legacy/` to the first audited tool call.
- **Explicitly out of scope:** our own LLM or agent, IDoc, SAP GUI scripting. Any MCP client can use the bridge.

## Language and tone

- **Everything is in English**: code, identifiers, comments, docs, UI text, test data, commit messages, specs and
  the video. No German terms. Only SAP technical identifiers (table names like `EINA`, condition type `PB00`,
  BAPI names) stay as they are because they are system names.
- Spooky naming (summon, haunt, exorcise, Book of the Dead, Ghost SAP) but the audit UI stays serious – auditors
  must trust it.
- Never use SAP logos. Write "for SAP systems" descriptively and state "not affiliated with SAP SE".

## Glossary

| Term | Meaning |
|---|---|
| Gatekeeper | policy enforcement layer (`packages/gatekeeper`) |
| Book of the Dead | audit log (`packages/book-of-the-dead`) |
| Ghost SAP | writable SAP mock for purchasing info records (`mocks/ghost-sap`) |
| Haunted Post | SOAP shipment-tracking mock (`mocks/haunted-post`) |
| Archaeologist | custom agent that explains legacy descriptions and proposes tool names |
| Auditor | custom agent that reviews new tools and policies for security/audit gaps |
| Gravedigger | custom agent that writes contract tests (Crew app) |
| Price Ghost | app 1: supplier price mail → approved price condition |
| Customer Oracle | app 2: read-only customer answers across COBOL, OData, SOAP |
| Séance | Kiro Crew app that bundles the bridge, agents and audit dashboard |
