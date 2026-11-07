# Requirements: Procurement app

## Introduction

The Procurement app is purchasing over MCP for SAP systems. An agent in any MCP client compares price validities across
purchasing organizations and plants (with quantity scales), proposes a new price validity, and creates purchase
orders through BAPI_PO_CREATE1: TESTRUN first, approval by a different person, then BAPI_TRANSACTION_COMMIT. The
app runs against the SAP mock (OData info record service and RFC purchasing BAPIs on one database) and uses only the
public APIs of the Legacy Bridge packages. Every step is in the audit log.

## Changes from the mail-based version

The first version (task 10) turned a supplier price mail into a price change. It is replaced by direct MCP use, as
decided in KIRO_LOG.md (skeleton privacy core, step 1). Dropped: mail ingestion and the MIME parser, the mail store,
SPF/DKIM and sender-domain checks, verbatim quotes per value, the supplier master file, the sample `.eml` files, the
mail source resolver for the auditor view and the tools `ingest_price_mail`, `read_price_mail`,
`propose_price_change` and `apply_price_change`. Kept: the raw create tool stays hidden, writes run only through the
runtime operation runner with `approvedParams`, a new validity never overwrites the old one, the document number is
in the outcome, the deviation threshold asks for a second approver, and the demo.

## Requirement 1 – SAP mock data

1. THE SAP mock seed SHALL contain invented data only, with at least two purchasing organizations and three plants
   (1010 with plants 1010/1020, 1710 with plants 1710/1720), different prices and currencies per organization for
   some info records, and at least one info record maintained in a single org/plant only.
2. THE seed SHALL contain quantity scale lines for at least two validities; the OData service SHALL serve them as
   the self-authored entity set `A_PurInfoRecdPrcgCndnScale` with a navigation from the validity, described in
   `legacy/inforecord.edmx` (self-authored, marked as such) and `generated/inforecord`.
3. WHEN BAPI_PO_CREATE1 is called THE RFC mock SHALL check that each item's plant belongs to the header's purchasing
   organization and that a price validity exists for supplier + material + org + plant on the document date, SHALL
   take the net price from the scale line for the item quantity, and SHALL return BAPIRET2 messages (E for problems,
   S/W otherwise) in TESTRUN and real run. TESTRUN SHALL change nothing; orders SHALL become visible only after
   BAPI_TRANSACTION_COMMIT.

## Requirement 2 – Compare prices

1. WHEN the agent calls `procurement_compare_prices` with a material or an info record THE server SHALL return, per
   info record, purchasing organization and plant, the validity in force on the given date (default today) with its
   scale lines, the price normalised per one unit, and, if a quantity is given, the scale price for that quantity.
2. THE cheapest entry per currency SHALL be marked; currencies SHALL NOT be converted.
3. Without a material and an info record THE server SHALL refuse with a plain-English message.

## Requirement 3 – Price validity

1. `procurement_propose_validity` SHALL require info record, purchasing organization, plant, new price, currency,
   price unit and valid-from date.
2. IF the valid-from date is in the past, the currency differs from the existing condition, the info record is not
   maintained for the org/plant, the info record does not exist or the price has more than two decimals THEN the
   proposal SHALL be rejected with a plain-English error, recorded (intent + outcome with status error), and no
   approval SHALL be created.
3. THE server SHALL compute the deviation per unit (price / price unit) against the current condition; IF it is above
   `deviationThreshold` (config, 10 %) or there is no current condition THEN the approval SHALL require a second,
   different approver.
4. A valid proposal SHALL create a pending approval for `inforecord_create_pur_info_recd_prcg_cndn_validity` with the
   target's dry run, traffic-light checks in `evidence.checks` and a change row in `evidence.summary` (position incl.
   org/plant, old/new, deviation, valid from).
5. `procurement_apply_validity` SHALL execute only with the approved parameters, only after approval by a person
   other than the principal, and SHALL create a new validity; the old validity is delimited, never overwritten.
6. Scale lines are read-only in this version: the generated create operation has no navigation field, so a deep
   insert would need an adapter change. One business change SHALL NOT be split into several approvals. WHEN the
   current price has scale lines THE proposal SHALL show an amber check that the new validity has none.

## Requirement 4 – Purchase order

1. `procurement_propose_purchase_order` SHALL take supplier, purchasing organization and 1 to `maxOrderItems` items
   (material, plant, quantity, optional delivery date and short text) and build the BAPI_PO_CREATE1 parameters with
   the net price computed by the server from the validity in force today and its scale.
2. IF an item's plant belongs to another organization, the supplier has no info record for the material, there is no
   price valid today, the delivery date is invalid or in the past, or the items have different currencies THEN the
   proposal SHALL be rejected before any approval or RFC call, with a plain-English error, and recorded.
3. A valid proposal SHALL open a pending approval through the runtime runner; the Gatekeeper runs the TESTRUN as the
   dry run and stores its BAPIRET2 messages on the approval. The evidence SHALL carry the server-computed price per
   item as checks.
4. IF the TESTRUN returns a message of type E THEN the tool SHALL report "TESTRUN FAILED" with the messages as an
   error and tell the agent to have the request rejected; the approval screen SHALL show the messages. (The approval
   is already open at that point because the Gatekeeper runs the dry run while creating it.)
5. `procurement_commit_purchase_order` SHALL execute only with a consumed approval by a different person; the RFC
   adapter sends BAPI_TRANSACTION_COMMIT only then, and the PO number SHALL be in the outcome entry. An approval SHALL
   be usable once and only for its own tool.
6. Item short texts and the intent are untrusted free text: they SHALL never change other parameters, SHALL be cut to
   40 characters without control characters, and SHALL be shown to the approver as data only.

## Requirement 5 – Policies and audit

1. Members of `procurement-buyers` MAY read `inforecord`, `purchasing` and the local `procurement` tools and request
   the two writes; `procurement-readers` MAY only read; everything else is denied. No `readSensitive`.
2. Local tools SHALL run through the Gatekeeper as `read` on system `procurement`; all target calls SHALL use the
   runtime runner (no adapter call outside `makeTarget`).
3. Intent, approval and outcome entries of a write SHALL share one correlationId and `verify` SHALL be ok.

## Requirement 6 – Demo

1. `pnpm demo:procurement` SHALL start the SAP mock (OData + RFC on one database), the approval screen and the
   Procurement MCP server (HTTP, audience-bound bearer token) on 127.0.0.1 with one state directory, with configurable
   ports, and print example prompts.
2. `src/main.ts` SHALL keep serving the Procurement app over stdio for MCP clients.
