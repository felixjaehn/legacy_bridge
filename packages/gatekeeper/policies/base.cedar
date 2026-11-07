// Legacy Bridge base policies.
// Always loaded for every system. App policies can add permits but cannot remove these forbids,
// because in Cedar a matching forbid always wins over any permit.

// A write or critical call needs an approval by someone other than the principal.
@id("base-write-needs-other-approver")
forbid (
  principal,
  action in [Action::"write", Action::"critical"],
  resource
)
unless {
  context.approval.status == "approved" &&
  context.approval.approver != "" &&
  context.approval.approver != principal.id
};

// Above an app-defined threshold a second, different approver is required (four-eyes principle).
@id("base-second-approver-above-threshold")
forbid (
  principal,
  action in [Action::"write", Action::"critical"],
  resource
)
when { context.requiresSecondApproval }
unless {
  context.approval.secondApprover != "" &&
  context.approval.secondApprover != principal.id &&
  context.approval.secondApprover != context.approval.approver
};

// Kill switch for a single tool: blocks reads and writes.
@id("base-kill-switch-tool")
forbid (principal, action, resource)
when { context.toolKilled };

// Global kill switch: blocks every write, reads keep working.
@id("base-kill-switch-writes")
forbid (
  principal,
  action in [Action::"write", Action::"critical"],
  resource
)
when { context.writesKilled };
