---
inclusion: always
---

# Product: Legacy Bridge

Legacy Bridge turns a legacy interface description into a guarded, audited MCP server with one command.

- **Inputs:** SAP OData V2/V4 `$metadata`, SOAP WSDL/XSD, SAP RFC/BAPI signatures, COBOL copybooks.
- **Pitch:** "Any legacy interface. One command. Every call on the record."
- **Building blocks**
  1. **Generator** (`bridge generate`) – parses a description into the Bridge IR and generates a typed MCP server.
  2. **Gatekeeper** – Cedar policies, default-deny, reads pass, every write waits for a second human unless an
     explicit Cedar `autoApprove` rule permits that low-risk write (never `critical`, never above the four-eyes
     threshold).
  3. **Audit log** – hash-chained, append-only audit log: who, on whose behalf, what, why, result.
  4. **PII Guard** – personal data reaches the model only as session-bound placeholders (pseudonymisation); clear
     values only where a Cedar policy permits `readSensitive`, audited reveals behind `revealSensitive`.
  5. **Data map** (`bridge data map`) – which tool touches which data category, who may see it in clear.
- **Category:** Kiroween 2026 _Skeleton Crew_. The skeleton is the product (privacy and data understanding first,
  see `docs/skeleton.md`); two apps built on it prove versatility: `apps/procurement` (complex purchasing over MCP:
  price validities, scales, purchase orders with test run, approval and commit) and `apps/payroll` (payroll
  master changes over a COBOL copybook and a SOAP verification of payee).
- **Target users:** integration / SAP basis teams, business departments (procurement, sales, accounting), internal audit.
- **North-star metric:** _time-to-MCP_ – from dropping a description into `legacy/` to the first audited tool call.
- **Explicitly out of scope:** our own LLM or agent, IDoc, SAP GUI scripting. Any MCP client can use the bridge.

## Language and tone

- **Everything is in English**: code, identifiers, comments, docs, UI text, test data, commit messages, specs and
  the video. No German terms. Only SAP technical identifiers (table names like `EINA`, condition type `PB00`,
  BAPI names) stay as they are because they are system names.
- Plain, descriptive English names everywhere (packages, commands, mocks, apps, agents, UI). No themed or joke
  names. The audit UI stays sober so auditors trust it.
- Never use SAP logos. Write "for SAP systems" descriptively and state "not affiliated with SAP SE".

## Glossary

| Term                 | Meaning                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gatekeeper           | policy enforcement layer (`packages/gatekeeper`)                                                                                                         |
| Audit log            | hash-chained, append-only audit log (`packages/audit-log`)                                                                                               |
| SAP mock             | writable SAP mock for purchasing info records (`mocks/sap-mock`)                                                                                         |
| Parcel Tracking mock | SOAP shipment-tracking mock of an invented carrier (`mocks/parcel-tracking`)                                                                             |
| Interface Analyst    | custom agent that explains legacy descriptions and proposes tool names (`.kiro/agents/interface-analyst.json`)                                           |
| Auditor              | custom agent that reviews new tools and policies for security/audit gaps (`.kiro/agents/auditor.json`), read-only                                        |
| Contract Test Writer | planned custom agent for contract tests; not built: `bridge generate` writes the contract tests (`generated/<id>/tests/`)                                |
| PII Guard            | reversible pseudonymisation of personal data in tool results (`packages/pii-guard`)                                                                      |
| Data map             | per tool: data categories, sensitive and unconfirmed fields, policies that unmask (`bridge data map`)                                                    |
| Procurement app      | `apps/procurement`: purchasing over MCP (price validities, scales, PO via BAPI test run -> approval -> commit)                                           |
| Payroll app          | `apps/payroll`: payroll master changes (IBAN, salaries) across COBOL copybook and SOAP verification of payee, pseudonymised and audited                  |
| Crew app             | Kiro Crew app `crew/legacy-bridge-crew` (manifest `app.json`, agents interface-analyst, auditor, bridge-operator, three skills, no UI bundle)            |
| Kiro Power           | `power/legacy-bridge` in the Agent Plugins format: the generated info-record MCP server and skills (generate, connect, new app, operate, security rules) |
