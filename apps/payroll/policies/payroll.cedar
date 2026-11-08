// Payroll app policies. Base policies (packages/gatekeeper/policies/base.cedar) always apply on top: every write
// waits for an approval by a different person, above the salary limits, for a changed IBAN with a doubtful
// verification of payee or a recent master change for two different people. Approvers decide on the approval
// screen; deciding needs no permit here. Everything not permitted is denied. Nothing in payroll is auto-approved.
//
// Nobody is granted readSensitive: the agent only ever sees names, IBANs and salaries as placeholders.

// The Payroll app's own tools (find, propose, apply) run as reads on the system "payroll-app"; the write itself is
// requested below and executed by the runtime after approval.
@id("payroll-clerks-local-tools")
permit (
  principal in Group::"payroll-clerks",
  action == Action::"read",
  resource in System::"payroll-app"
);

// Reading the payroll master (COBOL copybook file) and asking the payee's bank (SOAP verification of payee).
@id("payroll-clerks-read-payroll")
permit (
  principal in Group::"payroll-clerks",
  action == Action::"read",
  resource in System::"payroll"
);

@id("payroll-clerks-read-payee-check")
permit (
  principal in Group::"payroll-clerks",
  action == Action::"read",
  resource in System::"payee-check"
);

// The only write: change records appended to the batch-input file. Clerks may request it; the base policies hold
// it until a different person approved. The app does not expose the raw tool to the agent; it is only reached
// through payroll_propose_bank_change / payroll_propose_salary_changes and payroll_apply_change.
@id("payroll-clerks-request-pay-changes")
permit (
  principal in Group::"payroll-clerks",
  action == Action::"write",
  resource == Tool::"payroll/payroll_append_pay_changes"
);

// Bank details and salaries always need four eyes: no change in the payroll system is ever auto-approved, whatever
// other policy permits autoApprove (a forbid always wins in Cedar).
@id("payroll-never-auto-approve")
forbid (
  principal,
  action == Action::"autoApprove",
  resource in System::"payroll"
);

// Reveal one masked value on the approval screen (rate limited, every attempt recorded as pii-revealed or
// pii-reveal-denied). On the approval screen a person's roles are their groups: "approver" for the dev-login users
// bob and carol, "payroll-approvers" for a directory group of the same name.
@id("payroll-approvers-reveal")
permit (
  principal in Group::"payroll-approvers",
  action == Action::"revealSensitive",
  resource in System::"payroll"
);

@id("payroll-approver-role-reveal")
permit (
  principal in Group::"approver",
  action == Action::"revealSensitive",
  resource in System::"payroll"
);
