// Procurement app policies. Base policies (packages/gatekeeper/policies/base.cedar) always apply on top:
// every write waits for an approval by a different person, above the threshold for two different people. The one
// exception is the autoApprove rule for small purchase orders at the end of this file.
// Approvers decide on the approval screen; they need no permit here. Everything not permitted is denied
// (no readSensitive: personal fields such as CreatedByUser stay placeholders).

// The Procurement app's own tools (compare prices, propose, read purchase orders) only read; writes are requested through
// the two operations below and executed by the runtime after approval.
@id("procurement-buyers-local-tools")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"read",
  resource in System::"procurement"
);

@id("procurement-readers-local-tools")
permit (
  principal in Group::"procurement-readers",
  action == Action::"read",
  resource in System::"procurement"
);

// Reading info records, org/plant data, price validities and scales (OData) and purchase orders (RFC).
@id("procurement-buyers-read-inforecord")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"read",
  resource in System::"inforecord"
);

@id("procurement-buyers-read-purchasing")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"read",
  resource in System::"purchasing"
);

@id("procurement-readers-read-inforecord")
permit (
  principal in Group::"procurement-readers",
  action == Action::"read",
  resource in System::"inforecord"
);

@id("procurement-readers-read-purchasing")
permit (
  principal in Group::"procurement-readers",
  action == Action::"read",
  resource in System::"purchasing"
);

// Write 1: a new price condition validity (with its scale lines). Buyers may request it; the base policies hold it
// until another person approved.
@id("procurement-buyers-request-price-validity")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"write",
  resource == Tool::"inforecord/inforecord_create_pur_info_recd_prcg_cndn_validity"
);

// Write 2: a purchase order (BAPI_PO_CREATE1, TESTRUN first, BAPI_TRANSACTION_COMMIT only after approval).
@id("procurement-buyers-request-purchase-order")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"write",
  resource == Tool::"purchasing/purchasing_create_purchase_order"
);

// Automatic approval: a purchase order below 500.00 EUR from a known supplier runs without a second person.
// The Gatekeeper asks this only for writes below the four-eyes threshold and with no kill switch on, and still
// requires the TESTRUN to pass. The facts come from the Procurement app, priced from the info records in SAP:
// amount is the order value in cents, counterparty the supplier number. Price validities are never auto-approved.
// Remove this policy and every purchase order waits for a different person again.
@id("procurement-auto-approve-small-orders")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"autoApprove",
  resource == Tool::"purchasing/purchasing_create_purchase_order"
)
when {
  context.facts has amount &&
  context.facts.amount < 50000 &&
  context.facts has currency &&
  context.facts.currency == "EUR" &&
  context.facts has counterparty &&
  ["17300001", "17300002"].contains(context.facts.counterparty)
};
