---
inclusion: always
---

# Product: Necro-Bridge

Necro-Bridge turns a legacy interface description into a guarded, audited MCP server with one command.

- **Inputs:** SAP OData V2/V4 `$metadata`, SOAP WSDL/XSD, SAP RFC/BAPI signatures, COBOL copybooks.
- **Pitch:** "Any legacy interface. One command. Every call on the record."
- **Building blocks**
  1. **Generator** (`necro summon`) – parses a description into the Necro-IR and generates a typed MCP server.
  2. **Gatekeeper** – Cedar policies, default-deny, reads pass, every write waits for a second human.
  3. **Book of the Dead** – hash-chained, append-only audit log: who, on whose behalf, what, why, result.
  4. **PII Guard** – personal data reaches the model only as session-bound placeholders (pseudonymisation); clear
     values only where a Cedar policy permits `readSensitive`, audited reveals behind `revealSensitive`.
  5. **Data map** (`necro data map`) – which tool touches which data category, who may see it in clear.
- **Category:** Kiroween 2026 _Skeleton Crew_. The skeleton is the product (privacy and data understanding first,
  see `docs/skeleton.md`); two apps built on it prove versatility: `apps/price-ghost` (complex purchasing over MCP:
  price validities, scales, purchase orders with test run, approval and commit) and `apps/payroll-phantom` (payroll
  master changes over a COBOL copybook and a SOAP verification of payee).
- **Target users:** integration / SAP basis teams, business departments (procurement, sales, accounting), internal audit.
- **North-star metric:** _time-to-MCP_ – from dropping a description into `legacy/` to the first audited tool call.
- **Explicitly out of scope:** our own LLM or agent, IDoc, SAP GUI scripting. Any MCP client can use the bridge.

## Language and tone

- **Everything is in English**: code, identifiers, comments, docs, UI text, test data, commit messages, specs and
  the video. No German terms. Only SAP technical identifiers (table names like `EINA`, condition type `PB00`,
  BAPI names) stay as they are because they are system names.
- Spooky naming (summon, haunt, exorcise, Book of the Dead, Ghost SAP) but the audit UI stays serious – auditors
  must trust it.
- Never use SAP logos. Write "for SAP systems" descriptively and state "not affiliated with SAP SE".

## Glossary

| Term             | Meaning                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gatekeeper       | policy enforcement layer (`packages/gatekeeper`)                                                                               |
| Book of the Dead | audit log (`packages/book-of-the-dead`)                                                                                        |
| Ghost SAP        | writable SAP mock for purchasing info records (`mocks/ghost-sap`)                                                              |
| Haunted Post     | SOAP shipment-tracking mock (`mocks/haunted-post`)                                                                             |
| Archaeologist    | custom agent that explains legacy descriptions and proposes tool names                                                         |
| Auditor          | custom agent that reviews new tools and policies for security/audit gaps                                                       |
| Gravedigger      | custom agent that writes contract tests (Crew app)                                                                             |
| PII Guard        | reversible pseudonymisation of personal data in tool results (`packages/pii-guard`)                                            |
| Data map         | per tool: data categories, sensitive and unconfirmed fields, policies that unmask (`necro data map`)                           |
| Price Ghost      | app 1: purchasing over MCP (price validities, scales, PO via BAPI test run -> approval -> commit)                              |
| Payroll Phantom  | app 2: payroll master changes (IBAN, salaries) across COBOL copybook and SOAP verification of payee, pseudonymised and audited |
| Séance           | Kiro Crew app that bundles the bridge, agents and audit dashboard                                                              |
