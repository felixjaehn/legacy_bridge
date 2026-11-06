// Price Ghost policies. Base policies (packages/gatekeeper/policies/base.cedar) always apply on top:
// every write waits for an approval by a different person, above the threshold for two different people.

// Price Ghost's own tools (ingest_price_mail, read_price_mail, propose_price_change, apply_price_change) only
// read or store mails locally; they never change a legacy system themselves.
@id("price-ghost-local-tools")
permit (
  principal in Group::"price-ghost-writers",
  action == Action::"read",
  resource in System::"price-ghost"
);

@id("price-ghost-readers-local-tools")
permit (
  principal in Group::"price-ghost-readers",
  action == Action::"read",
  resource in System::"price-ghost"
);

// Reading info records and price conditions (current price, currency, org data).
@id("price-ghost-read-inforecord")
permit (
  principal in Group::"price-ghost-writers",
  action == Action::"read",
  resource in System::"inforecord"
);

@id("price-ghost-readers-read-inforecord")
permit (
  principal in Group::"price-ghost-readers",
  action == Action::"read",
  resource in System::"inforecord"
);

// The only write: a new price condition validity. Requesting it is allowed for writers; the base policies hold it
// until another person approved.
@id("price-ghost-write-price-validity")
permit (
  principal in Group::"price-ghost-writers",
  action == Action::"write",
  resource == Tool::"inforecord/inforecord_create_pur_info_recd_prcg_cndn_validity"
);
