// Legacy Bridge base policies.
// Always loaded for every system. App policies can add permits but cannot remove these forbids,
// because in Cedar a matching forbid always wins over any permit.
//
// Every write or critical call needs an approval by a person other than the principal. The one exception: a `write`
// (never `critical`) that an explicit app policy permits for the action autoApprove. The Gatekeeper then asks for the
// write again with context.autoApproved = true. Above the four-eyes threshold and while a kill switch is on, nothing
// is auto-approved. Nothing permits autoApprove by default.

// A critical call always needs an approval by someone other than the principal. No exception.
@id("base-critical-needs-other-approver")
forbid (
  principal,
  action == Action::"critical",
  resource
)
unless {
  context.approval.status == "approved" &&
  context.approval.approver != "" &&
  context.approval.approver != principal.id
};

// A write needs an approval by someone other than the principal, unless an autoApprove permit matched.
@id("base-write-needs-other-approver")
forbid (
  principal,
  action == Action::"write",
  resource
)
unless {
  (
    context.approval.status == "approved" &&
    context.approval.approver != "" &&
    context.approval.approver != principal.id
  ) ||
  context.autoApproved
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

// Only writes can be auto-approved: critical and read tools never.
@id("base-auto-approve-writes-only")
forbid (
  principal,
  action == Action::"autoApprove",
  resource
)
unless { resource.classification == "write" };

// Above the four-eyes threshold nothing is auto-approved.
@id("base-auto-approve-not-above-threshold")
forbid (
  principal,
  action == Action::"autoApprove",
  resource
)
when { context.requiresSecondApproval };

// Kill switch for a single tool: blocks reads and writes.
@id("base-kill-switch-tool")
forbid (principal, action, resource)
when { context.toolKilled };

// Global kill switch: blocks every write and every auto approval, reads keep working.
@id("base-kill-switch-writes")
forbid (
  principal,
  action in [Action::"write", Action::"critical", Action::"autoApprove"],
  resource
)
when { context.writesKilled };
