# Requirements: Legacy Bridge application template (version 1.0)

Enterprise-ready legacy-to-MCP application template. Project: Kiroween hackathon, category Skeleton Crew. The
status of every requirement in this repository is tracked in [status.md](status.md).

## Introduction

Legacy Bridge is a universal, reusable framework that connects existing legacy systems to the Model Context Protocol
(MCP) through standardised adapters.

The framework takes care of interface analysis, tool generation, safe execution, authorisation, approval processes,
pseudonymisation, logging, UI components, tests and operating infrastructure.

The applications are thin configuration layers on top of this framework.

**Binding architecture principle:** No application may implement its own versions of the core functions the
template provides.

**Closing architecture rule:** Every general function that a third application could also need belongs in the
template, not in the individual app.

The requirements below keep the IDs of the original specification unchanged. Each requirement is written as one or
more "THE ... SHALL ..." sentences.

## Naming in this repository

The original specification was supplied in German under the name "Necro Bridge" with `necro` commands and is
stored here as an English translation, because `.kiro/steering/product.md` requires English and plain descriptive
names without themed names.

The German original is not committed, for the same reason. It was supplied in the chat and kept as a local working
copy outside version control (`.agents/tasks/task-spec-and-dashboard-design-system/source-spec-de.md`, a gitignored
folder). This English translation is the record in the repository; every source ID and the strength of every
obligation were kept (mandatory became SHALL, a capability became SHALL be able to, an option became MAY).

| Source name        | Name in this repository                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Necro Bridge       | Legacy Bridge                                                                                                               |
| `necro summon`     | `bridge generate`                                                                                                           |
| `necro haunt`      | `bridge serve`                                                                                                              |
| `necro verify`     | `bridge verify` (today the audit chain and anchors only; this specification also asks for contracts, policies and adapters) |
| `necro exorcise`   | `bridge block` / `bridge release`                                                                                           |
| `necro app create` | `bridge new app`                                                                                                            |
| `necro certify`    | no command yet (proposed name `bridge certify`)                                                                             |
| `necro doctor`     | no command yet (proposed name `bridge doctor`)                                                                              |

## Requirement 1 – Architecture and reuse

- **ARCH-01 Strict separation:** THE template core SHALL NOT contain application-specific domain terms, data models
  or business rules.
- **ARCH-02 Configuration first:** New applications SHALL be created through declarative configurations and specs.
- **ARCH-03 Extensibility:** THE template SHALL let new legacy protocols, policy rules, audit stores and user
  interfaces be integrated through documented interfaces.
- **ARCH-04 No core forking:** Apps SHALL NOT copy, overwrite or change template files.
- **ARCH-05 Dependency inversion:** Applications SHALL use only the public APIs, adapter contracts and UI
  components of the template.
- **ARCH-06 Versioning:** Template, adapters, tool definitions, policies and app configurations SHALL carry
  traceable versions.
- **ARCH-07 Reproducibility:** WHEN the input descriptions and configurations are identical THE generator SHALL
  produce deterministically identical generated artefacts.
- **ARCH-08 App isolation:** Configurations, credentials, permissions and execution data of different apps SHALL
  stay logically separated.
- **ARCH-09 Portability:** THE template SHALL run without productive company systems.
- **ARCH-10 Extension without regression:** New apps and adapters SHALL NOT change the existing behaviour of other
  apps.

## Requirement 2 – Legacy system integration

- **LEG-01 Adapter contract:** EVERY adapter SHALL implement `describe()`, `invoke()` and `dryRun()`.
- **LEG-02 OData:** THE template SHALL support importing OData metadata and the defined read and write operations.
- **LEG-03 SOAP:** THE template SHALL support WSDL-based services, including SOAP messages and error handling.
- **LEG-04 RFC:** THE template SHALL provide a defined integration point for SAP RFC functions, including function
  metadata and parameter mapping.
- **LEG-05 COBOL:** THE template SHALL support copybook data structures together with explicitly described batch,
  file or service calls.
- **LEG-06 Extensible sources:** THE template SHALL allow further protocols to be added through registered
  adapters.
- **LEG-07 Canonical model:** ALL interfaces SHALL be translated into one shared intermediate representation model
  (IR).
- **LEG-08 Type safety:** THE template SHALL validate input parameters, output data, required fields, data types and
  errors.
- **LEG-09 Capability discovery:** THE template SHALL detect available operations automatically as far as the
  source metadata allows.
- **LEG-10 Incomplete metadata:** WHEN business information is missing from the metadata THE template SHALL let it
  be supplied and validated through configuration.
- **LEG-11 Connection profiles:** Hosts, endpoints, authentication and environments SHALL be configurable
  separately.
- **LEG-12 Fault tolerance:** Timeouts, connection problems, legacy errors and invalid responses SHALL be handled in
  a structured way.
- **LEG-13 Dry run:** EVERY adapter SHALL provide an execution plan without productive side effects. IF the target
  system offers no safe simulation THEN THE template SHALL show this explicitly.
- **LEG-14 No silent enablement:** Detected write operations SHALL NOT be enabled for productive use automatically.

## Requirement 3 – MCP generation and runtime

- **MCP-01 Tool generation:** THE generator SHALL produce MCP-compatible tool definitions with input schemas from
  the IR.
- **MCP-02 Generic server:** A reusable MCP server SHALL serve the generated tools.
- **MCP-03 Tool discovery:** MCP clients SHALL be able to discover the available tools and their parameters through
  the standard protocol.
- **MCP-04 Standards conformance:** THE runtime SHALL support a documented MCP protocol version and SHALL pass
  conformance tests for it.
- **MCP-05 Transport:** THE runtime SHALL support local stdio and remote HTTP, each with suitable authentication.
- **MCP-06 Tool lifecycle:** Tools SHALL be able to be registered, enabled, disabled, versioned and retired.
- **MCP-07 Output validation:** THE runtime SHALL validate results of the legacy systems before returning them to
  the MCP client.
- **MCP-08 Error standardisation:** Protocol, policy, connection and execution errors SHALL be returned in one
  uniform way.
- **MCP-09 Client independence:** THE framework SHALL NOT require a specific AI vendor.
- **MCP-10 Safe tool descriptions:** External metadata SHALL NOT inject unchecked privileged instructions into tool
  definitions.

## Requirement 4 – Authentication and authorisation

- **SEC-01 OIDC/OAuth:** THE remote MCP runtime SHALL support standards-compliant authentication with external
  identity providers.
- **SEC-02 Token validation:** THE runtime SHALL check signature, issuer, audience, validity and required
  permissions of every token.
- **SEC-03 Credential isolation:** Credentials for target systems SHALL be managed separately from the MCP client.
- **SEC-04 Secret management:** Credentials SHALL NOT appear in the repository, in logs or in generated tool
  definitions.
- **SEC-05 Cedar policies:** ALL relevant tool authorisation decisions SHALL be enforced centrally through Cedar.
- **SEC-06 Least privilege:** Users, agents and legacy connections SHALL receive only the permissions they need.
- **SEC-07 Default deny:** WITHOUT a valid permission every protected operation SHALL be refused.
- **SEC-08 Tool classification:** Tools SHALL be classifiable by configuration as `READ`, `WRITE`, `DESTRUCTIVE` or
  `PRIVILEGED`.
- **SEC-09 Resource-level authorisation:** Permissions SHALL be bindable to concrete resources, roles, users and
  contexts.
- **SEC-10 Policy enforcement:** No tool SHALL bypass the central policy gateway.
- **SEC-11 Network security:** THE template SHALL support TLS, allowed target hosts, protection against SSRF and
  restricted network access.
- **SEC-12 Denial on failure:** IF a security-critical check fails THEN THE action SHALL be blocked.
- **SEC-13 Prompt injection protection:** Data from e-mails, documents and legacy systems SHALL be treated as
  untrusted content.
- **SEC-14 Deployment approval:** New or changed write tools SHALL need an explicit enablement for productive use.

## Requirement 5 – Human in the loop and workflow engine

- **WF-01 Reusable workflow engine:** Business processes SHALL be described declaratively as steps, conditions and
  actions.
- **WF-02 Approval engine:** Tool calls SHALL be able to require a mandatory human approval before execution.
- **WF-03 Universal approval UI:** THE template SHALL provide a configurable approval screen.
- **WF-04 Binding:** Approvals SHALL be bound, cryptographically or through secure server-side references, to
  concrete, immutable action parameters.
- **WF-05 Expiration:** Approvals SHALL have configurable validity periods.
- **WF-06 Single use:** An approval that was already used SHALL NOT be used again.
- **WF-07 Separation of duties:** THE template SHALL support rules that separate requesting and approving persons.
- **WF-08 Workflow persistence:** Pending operations SHALL survive a process restart.
- **WF-09 State machine:** Executions SHALL have explicit states such as `PROPOSED`, `PENDING_APPROVAL`,
  `APPROVED`, `EXECUTED`, `REJECTED` and `FAILED`.
- **WF-10 Concurrency:** Several simultaneous approvals SHALL NOT create duplicate executions.
- **WF-11 Idempotency:** Repeated write requests SHALL be protected against unwanted repeated execution as far as
  the target system technically allows.
- **WF-12 Unsafe retries:** WHEN the transaction status is unclear THE template SHALL NOT repeat non-idempotent write
  operations automatically.

## Requirement 6 – Data protection and pseudonymisation

- **DATA-01 Central privacy gateway:** ALL configured data processing for AI clients SHALL pass through one shared
  data protection layer.
- **DATA-02 PII detection:** Supported personal data fields SHALL be identifiable through metadata, rules and
  configurable detection.
- **DATA-03 Pseudonymisation:** Identifying values SHALL be replaceable by consistent pseudonyms before they are
  handed to AI clients.
- **DATA-04 Token vault:** THE mapping between pseudonym and original value SHALL be kept separately, encrypted and
  access-protected.
- **DATA-05 Controlled re-identification:** Translating a pseudonym back SHALL be possible only for authorised
  operations.
- **DATA-06 Field-level policies:** Visibility, masking and pseudonymisation SHALL be configurable per data field
  and role.
- **DATA-07 Data minimisation:** Only the data needed for the operation at hand SHALL be passed on.
- **DATA-08 Audit privacy:** Logs SHALL NOT contain original values or secrets in an uncontrolled way.
- **DATA-09 Configurable retention:** Deletion and retention rules SHALL also apply to pseudonym mappings.
- **DATA-10 Privacy tests:** EVERY application SHALL have tests that check that protected original values are not
  output without authorisation.

## Requirement 7 – Audit and traceability

- **AUD-01 Central audit trail:** EVERY security-relevant action SHALL be logged.
- **AUD-02 Uniform event schema:** Actor, agent, tool, time, policy decision, approval reference and result SHALL be
  traceable.
- **AUD-03 Tamper evidence:** Audit events SHALL be protected against undetected changes by hash chaining or an
  equivalent method.
- **AUD-04 Audit verification:** A CLI command SHALL check the integrity of stored events.
- **AUD-05 Exchangeable storage:** THE template SHALL offer at least file and S3-compatible audit backends behind
  the same contract.
- **AUD-06 External anchoring:** THE template SHALL optionally allow integrity proofs to be stored outside the
  storage that could be manipulated.
- **AUD-07 Audit UI:** THE template SHALL contain a reusable auditor view.
- **AUD-08 Correlation:** Calls across several legacy systems SHALL be traceable through shared IDs.
- **AUD-09 Policy versioning:** FOR every operation the applied policy version SHALL be determinable.
- **AUD-10 Failure policy:** IF a mandatory audit store is unavailable THEN critical write operations SHALL NOT be
  executed without being logged.

## Requirement 8 – Reliability and operations

- **OPS-01 Mock operation:** ALL example scenarios SHALL work without access to real legacy systems.
- **OPS-02 Configurable timeouts:** Time limits SHALL apply per adapter and per operation.
- **OPS-03 Rate limiting:** Call limits SHALL be configurable per user, app, tool and target system.
- **OPS-04 Circuit breaker:** Target systems that fail repeatedly SHALL be protected from further calls for a time.
- **OPS-05 Structured logging:** THE template SHALL write machine-readable logs with correlation IDs.
- **OPS-06 Metrics:** THE template SHALL provide metrics for call counts, errors, latency, approvals and blocks.
- **OPS-07 Health checks:** THE status of the MCP runtime and of its required dependencies SHALL be queryable.
- **OPS-08 Deployment profiles:** Local development, test and production SHALL use the same architecture with
  separate configurations.
- **OPS-09 Containerisation:** THE template SHALL support a reproducible container start.
- **OPS-10 Recovery:** Failed and interrupted workflows SHALL be safely inspectable and resumable.
- **OPS-11 Import/export:** Configurations and tool definitions SHALL be exportable with versions and importable
  again.

## Requirement 9 – Reusable user interface

- **UI-01 App shell:** THE template SHALL provide one shared basic structure for new applications.
- **UI-02 Approval components:** THE template SHALL provide reusable components for approvals, rejections and
  detail views.
- **UI-03 Audit viewer:** THE template SHALL provide a configurable view of audit events and of the integrity check.
- **UI-04 Tool inspector:** THE template SHALL show the registered tools, their parameters and permissions.
- **UI-05 Workflow status:** THE template SHALL show running, pending, completed and failed operations.
- **UI-06 Dynamic forms:** Input forms SHALL be generatable from tool schemas.
- **UI-07 Error handling:** THE template SHALL provide uniform error messages and recovery options.
- **UI-08 Branding:** Apps SHALL be able to configure name, colours, navigation and layout declaratively.
- **UI-09 Extensibility:** App-specific presentation components MAY be added, provided they do not duplicate
  security or integration logic.
- **UI-10 Accessibility:** Reusable components SHALL support keyboard operation, clear status messages and semantic
  controls.

## Requirement 10 – Kiro integration and developer experience

- **KIRO-01 Steering:** THE repository SHALL contain binding architecture, security and coding guidelines for Kiro.
- **KIRO-02 Spec template:** A standardised spec template SHALL describe new apps.
- **KIRO-03 Adapter generator:** Kiro SHALL support creating new adapters based on the adapter contract.
- **KIRO-04 File hooks:** Changes to supported interface descriptions SHALL be able to trigger the regeneration of
  IR and tests.
- **KIRO-05 App scaffolding:** THE template SHALL create the required skeleton for new apps automatically.
- **KIRO-06 Test generation:** Contract and schema tests SHALL be created automatically for generated tools.
- **KIRO-07 Deterministic CLI:** ALL important generation steps SHALL be executable through CLI commands,
  independently of the Kiro agent.
- **KIRO-08 Developer feedback:** Generation errors SHALL explain missing metadata, invalid policies and unsupported
  operations.
- **KIRO-09 Extension guide:** THE repository SHALL document how to add new protocols and apps.
- **KIRO-10 No uncontrolled productive access:** Hooks SHALL NOT publish secrets or trigger unauthorised production
  changes.

## Requirement 11 – CLI

THE command line SHALL offer at least the following functions (names as in the naming table above):

1. `bridge generate`: import an interface description, analyse it and generate tools.
2. `bridge serve`: start the MCP runtime with the chosen configuration.
3. `bridge verify`: check generated contracts, policies, adapters and audit integrity.
4. `bridge block` / `bridge release`: disable registered tools or deployments in a controlled way.
5. `bridge new app`: create a new app from a spec.
6. `bridge certify` (proposed): run an automated technical security and quality test.
7. `bridge doctor` (proposed): diagnose configuration, connections and dependencies.
8. ALL commands SHALL support documented exit codes and SHALL run in CI without interactive input.

## Requirement 12 – Tests and quality assurance

- **TEST-01 Unit tests:** Critical components SHALL be testable in isolation.
- **TEST-02 Contract tests:** ALL adapters SHALL fulfil the same documented contract.
- **TEST-03 Property-based tests:** Invariants for authorisation, validation and generation SHALL be checked with
  automatically varied inputs.
- **TEST-04 Negative security tests:** Unauthorised calls, manipulated approvals and invalid tokens SHALL be
  refused.
- **TEST-05 Privacy tests:** Pseudonymisation and access boundaries SHALL be checked.
- **TEST-06 MCP conformance:** THE runtime SHALL be tested against the chosen MCP protocol version.
- **TEST-07 End-to-end tests:** BOTH demo apps SHALL be tested completely against mock systems.
- **TEST-08 Failure injection:** Timeouts, network errors and audit failures SHALL be simulated.
- **TEST-09 CI:** Automatic tests, linting, type checks and security scans SHALL run on pull requests.
- **TEST-10 App independence:** BOTH apps SHALL be buildable and startable without changes to the template core.
- **TEST-11 Clean rebuild:** Generated artefacts SHALL be deletable and reproducibly restorable from the sources.
- **TEST-12 No bypass:** Architecture tests SHALL prevent direct adapter calls outside the central execution gateway.

## Requirement 13 – Documentation and demo

- **DOC-01:** THE documentation SHALL provide a quick start in under five minutes with mock systems.
- **DOC-02:** THE documentation SHALL provide a guide for connecting a new legacy system.
- **DOC-03:** THE documentation SHALL provide a guide for creating a new app.
- **DOC-04:** THE documentation SHALL provide an architecture diagram with data and control flows.
- **DOC-05:** THE documentation SHALL describe the security boundaries and the functions that are deliberately not
  supported.
- **DOC-06:** THE repository SHALL contain public example configurations and test data.
- **DOC-07:** THE template SHALL automatically evaluate hand-written, configured and generated lines of code per
  app.
- **DOC-08:** THE repository SHALL provide a reproducible demonstration of both example applications.

## Mandatory acceptance criteria

The template counts as successfully implemented only when:

1. A new OData system can be provided as a working MCP integration from its metadata with one documented CLI call.
2. At least two technically different legacy adapters process real mock calls.
3. A read-only app cannot execute a productive write action.
4. A writing app needs a demonstrably valid approval before critical operations.
5. A manipulated audit entry is detected.
6. Pseudonymised data cannot be re-identified without a suitable permission.
7. Every new application uses only the public template contracts.
8. Both demo apps are created reproducibly from their specs and configurations.
9. The complete demo can be started locally without SAP access.
10. All mandatory automated checks pass in CI.
