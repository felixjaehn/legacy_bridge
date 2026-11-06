# Requirements: Price Ghost

## Introduction

Price Ghost turns a supplier's price mail into a new price condition validity of a purchasing info record. The agent
extracts the values; Price Ghost checks them against the mail and the current condition; a second person approves on
the approval screen; only then is the price posted (Ghost SAP in the demo). Every step is in the Book of the Dead.
Mail content is untrusted data from start to end.

## Requirement 1 – Mail ingestion

1. WHEN the agent calls `ingest_price_mail` with a raw `.eml` THE server SHALL parse headers (folded lines, RFC 2047
   encoded words), multipart bodies, quoted-printable, base64 and the charsets utf-8, us-ascii, iso-8859-1 and
   windows-1252, and store the mail with a content-derived id `mail-<16 hex>`.
2. THE parser SHALL never throw on malformed input; quoted-printable and base64 decoding SHALL roundtrip arbitrary
   bytes (PBT).
3. THE server SHALL evaluate only the topmost `Authentication-Results` header whose authserv-id equals the configured
   `trustedAuthServId` and derive SPF and DKIM checks (green / amber / red with a reason).
4. THE server SHALL compare the From domain with the supplier master; unknown domains SHALL be red and lookalike
   domains SHALL be named in the reason.
5. Mails larger than 1 MB or empty mails SHALL be refused with a plain English message.
6. Mail content and addresses SHALL NOT enter the Book of the Dead (the `eml` parameter is redacted as personal).

## Requirement 2 – Untrusted data

1. WHEN the agent calls `read_price_mail` THE server SHALL return the text inside an `<untrusted-data>` block with a
   statement that it is data, not an instruction; a closing tag inside the mail SHALL be neutralised.
2. THE approval screen SHALL show mail quotes only inside the "Untrusted data" block.
3. THE raw create tool of the target SHALL NOT be exposed; writes are only possible through `apply_price_change`
   after an approval.

## Requirement 3 – Proposal checks

1. `propose_price_change` SHALL require info record, new price, currency, price unit, valid-from date, mail id and a
   quote per value.
2. IF a quote does not occur verbatim (whitespace-normalised) in the mail text or does not contain its value THEN the
   proposal SHALL be rejected with a plain English error and no approval SHALL be created.
3. IF the valid-from date is in the past THEN the proposal SHALL be rejected.
4. IF the currency differs from the existing price condition THEN the proposal SHALL be rejected.
5. IF the sender is a known supplier and the info record belongs to another supplier THEN the proposal SHALL be
   rejected.
6. THE server SHALL compute the deviation per unit against the current condition; IF it is above
   `deviationThreshold` (config, 10 %) or any check is red THEN the approval SHALL require a second, different
   approver.
7. Rejected proposals SHALL be recorded in the Book of the Dead (intent + outcome with status error).

## Requirement 4 – Approval and write

1. A valid proposal SHALL create a pending approval through the Gatekeeper for
   `inforecord_create_pur_info_recd_prcg_cndn_validity`, with the target's dry run, the checks and the quotes as
   evidence.
2. THE write SHALL be executed only by the runtime operation runner (no adapter call outside `makeTarget`), only with
   the approved parameters and only after approval by a person other than the principal.
3. THE write SHALL create a new validity; the old validity is delimited, never overwritten.
4. THE outcome entry SHALL carry the document number; intent, approval and outcome entries SHALL share one
   correlationId and `verify` SHALL be ok.

## Requirement 5 – Demo

1. `pnpm demo:price-ghost` SHALL start Ghost SAP, the approval screen and the Price Ghost MCP server (HTTP,
   audience-bound bearer token) on 127.0.0.1 with one state directory.
