// Test policies of the stock desk fixture app.
@id("stock-desk-clerks-local-tools")
permit (
  principal in Group::"clerks",
  action == Action::"read",
  resource in System::"stock-desk"
);

@id("stock-desk-clerks-read-stock")
permit (
  principal in Group::"clerks",
  action == Action::"read",
  resource in System::"stock"
);

@id("stock-desk-clerks-request-price")
permit (
  principal in Group::"clerks",
  action == Action::"write",
  resource == Tool::"stock/stock_set_price"
);

// Prices under 5.00 run without a human once the dry run passed.
@id("stock-desk-auto-approve-small-prices")
permit (
  principal in Group::"clerks",
  action == Action::"autoApprove",
  resource == Tool::"stock/stock_set_price"
)
when { context.facts has amount && context.facts.amount < 500 };
