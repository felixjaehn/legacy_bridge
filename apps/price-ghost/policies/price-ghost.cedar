// Price Ghost policies. Base policies (packages/gatekeeper/policies/base.cedar) always apply on top:
// every write waits for an approval by a different person, above the threshold for two different people.
// Approvers decide on the approval screen; they need no permit here. Everything not permitted is denied
// (no readSensitive: personal fields such as CreatedByUser stay placeholders).

// Price Ghost's own tools (compare prices, propose, read purchase orders) only read; writes are requested through
// the two operations below and executed by the runtime after approval.
@id("price-ghost-buyers-local-tools")
permit (
  principal in Group::"price-ghost-buyers",
  action == Action::"read",
  resource in System::"price-ghost"
);

@id("price-ghost-readers-local-tools")
permit (
  principal in Group::"price-ghost-readers",
  action == Action::"read",
  resource in System::"price-ghost"
);

// Reading info records, org/plant data, price validities and scales (OData) and purchase orders (RFC).
@id("price-ghost-buyers-read-inforecord")
permit (
  principal in Group::"price-ghost-buyers",
  action == Action::"read",
  resource in System::"inforecord"
);

@id("price-ghost-buyers-read-purchasing")
permit (
  principal in Group::"price-ghost-buyers",
  action == Action::"read",
  resource in System::"purchasing"
);

@id("price-ghost-readers-read-inforecord")
permit (
  principal in Group::"price-ghost-readers",
  action == Action::"read",
  resource in System::"inforecord"
);

@id("price-ghost-readers-read-purchasing")
permit (
  principal in Group::"price-ghost-readers",
  action == Action::"read",
  resource in System::"purchasing"
);

// Write 1: a new price condition validity (with its scale lines). Buyers may request it; the base policies hold it
// until another person approved.
@id("price-ghost-buyers-request-price-validity")
permit (
  principal in Group::"price-ghost-buyers",
  action == Action::"write",
  resource == Tool::"inforecord/inforecord_create_pur_info_recd_prcg_cndn_validity"
);

// Write 2: a purchase order (BAPI_PO_CREATE1, TESTRUN first, BAPI_TRANSACTION_COMMIT only after approval).
@id("price-ghost-buyers-request-purchase-order")
permit (
  principal in Group::"price-ghost-buyers",
  action == Action::"write",
  resource == Tool::"purchasing/purchasing_create_purchase_order"
);
