// Test policies of the read-only stock viewer. The write permit below is deliberate: the read-only profile must
// block every write even when a permit and a second person's approval exist.
@id("stock-viewer-clerks-read")
permit (
  principal in Group::"clerks",
  action == Action::"read",
  resource in System::"stock"
);

@id("stock-viewer-clerks-write-anyway")
permit (
  principal in Group::"clerks",
  action == Action::"write",
  resource == Tool::"stock/stock_set_price"
);

@id("stock-viewer-auto-approve-anyway")
permit (
  principal in Group::"clerks",
  action == Action::"autoApprove",
  resource == Tool::"stock/stock_set_price"
);
