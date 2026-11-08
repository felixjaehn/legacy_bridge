# Recording checklist

For recording the demo video of [storyboard.md](storyboard.md) from the real app. Everything runs on 127.0.0.1 with
invented test data.

## Screen and browser

- Record at **1440x900** (the size of the `demo:screens` screenshots) or 1920x1080 with the browser window at
  1440x900. Browser zoom **100 %**; use 125 % only for the terminal and the Kiro chat if text is too small.
- **Normal (light) mode** for the whole video: the auditor and approval screens are meant to look sober. Dark mode
  works (screenshots 30 and 31) but switching modes mid-video distracts.
- Turn off notifications, bookmarks bar and browser extensions. Use a clean browser profile.
- Do not turn on "reduce motion" in the operating system: the build flow animation in scene 5 is skipped then.
- **Two browser profiles** (or one normal and one private window): one for bob and erin, one for alice. The
  approval screen keeps one session cookie per port, so two people on the same port need two profiles.

## Fresh state

```sh
pnpm install
pnpm demo:stack                          # fresh state folder under .bridge/tmp/ on every start
# or choose it: BRIDGE_HOME="$PWD/.bridge/tmp/recording-1" pnpm demo:stack
```

- Start a new stack for every take. The tokens change with every start, so update the environment variables
  below and restart Kiro's MCP servers.
- If a default port is taken, stop the other process or run `DEMO_PORTS=0 pnpm demo:stack` and use the printed URLs
  (then also change the URLs in the Kiro configuration).
- Write down the `State in ...` folder; scene 4 needs it as `STATE`.

## Windows to open

1. Terminal 1: `pnpm demo:stack` (keep it out of the frame; it prints the tokens).
2. Terminal 2 for scene 4 (`bridge verify`, tamper on the copy), font size large, light theme.
3. Kiro with the three MCP servers below, chat panel visible.
4. Browser profile A (bob, then erin): tabs for http://localhost:4710/ui, http://localhost:4747/approvals,
   http://localhost:4748/approvals, http://localhost:4748/audit and http://localhost:4749/projects/new.
5. Browser profile B (alice): http://localhost:4748/approvals and http://localhost:4749/projects.
6. An editor with `$STATE/payroll/PAYMAST.DAT` open for scene 1.
7. Your video editor with the title card (scene 0) and end card (scene 6).

Sign in on each tab before recording: dev login, pick the person card (`alice`, `bob`, `carol`, `erin`) and press
Sign in. For an optional opening shot of the landing page, keep one signed-out tab on http://localhost:4749/ (signed-in
people are redirected to their start page).

## Kiro MCP configuration

Put this into `.kiro/settings/mcp.json` (workspace) or `~/.kiro/settings/mcp.json` (user). It contains no secret;
the tokens come from environment variables. Never commit a token.

```json
{
  "mcpServers": {
    "bridge-procurement": {
      "url": "http://localhost:4760/mcp",
      "headers": { "Authorization": "Bearer ${BRIDGE_TOKEN_PROCUREMENT}" }
    },
    "bridge-payroll": {
      "url": "http://localhost:4761/mcp",
      "headers": { "Authorization": "Bearer ${BRIDGE_TOKEN_PAYROLL}" }
    },
    "bridge-inforecord": {
      "url": "http://localhost:4749/mcp/inforecord",
      "headers": { "Authorization": "Bearer ${BRIDGE_TOKEN_INFORECORD}" }
    }
  }
}
```

- `BRIDGE_TOKEN_PROCUREMENT` and `BRIDGE_TOKEN_PAYROLL`: the two tokens for alice printed by `pnpm demo:stack`.
- `BRIDGE_TOKEN_INFORECORD`: the token alice issues on http://localhost:4749/projects/inforecord/host in scene 5.
  The `bridge-inforecord` server only answers after bob started the endpoint.
- Export the variables in the shell that starts Kiro, then reconnect the MCP servers.

## Before each take

- [ ] New `pnpm demo:stack`, tokens exported, Kiro MCP servers connected (`bridge_whoami` answers with alice).
- [ ] No other approvals pending on http://localhost:4748/approvals.
- [ ] The console project list is empty (http://localhost:4749/projects), so scene 5 shows the fresh upload.
- [ ] Browser profiles signed in, zoom 100 %, window 1440x900.
- [ ] No real names, IBANs or mail addresses typed anywhere; use the prompts from the storyboard.

## Fallback shot list

If live recording fails, build the video from the screenshots. Run `pnpm demo:screens` locally first; it writes
these files to `docs/demo/screens/` and a `report.md` with the HTTP status and console errors per page. Screenshots
taken before the UI redesign ([docs/ui-redesign.md](../ui-redesign.md)) show the old pages; rerun the script so they
match what you record live. The script has
not run end to end yet (headless Chrome aborts in the build sandbox), so check `report.md` and every listed file
before the recording day. If bob gets no reveal button, the files after 07 are numbered one lower.

| Scene | Screenshots                                                                                                                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Title card, `01-fear-sap-mock-ui.png`                                                                                                                                                                                                                       |
| 1     | `01-fear-sap-mock-ui.png`, `02-fear-copybook-master.png`, `03-fear-agent-request.png`, `04-fear-procurement-approval.png`                                                                                                                                   |
| 2     | `05-datenschutz-mcp-result-placeholders.png`, `06-datenschutz-mcp-proposal.png`, `07-datenschutz-approval-masked-iban.png`, `08-datenschutz-reveal-allowed-bob.png`, `09-datenschutz-approval-as-alice.png`, `10-datenschutz-reveal-refused-alice.png`      |
| 3     | `11-control-self-approval-refused.png`, `12-control-approved-by-bob.png`, `13-control-document-number.png` (bank change instead of the salary change)                                                                                                       |
| 4     | `14-traceability-audit-home.png`, `15-traceability-audit-case.png`, `16-traceability-tampered-copy-audit.png`, `17-traceability-tampered-line.png`, `18-traceability-bridge-verify.png`                                                                     |
| 5     | `19-hosted-upload-form.png`, `20-flow-animating-1.png` to `23-flow-animating-4.png`, `24-hosted-endpoint-started.png`, `25-hosted-token-issued.png`, `26-flow-waiting-for-first-call.png`, `27-hosted-first-call-result.png`, `28-flow-first-call-done.png` |
| 6     | `29-hosted-projects.png`, end card                                                                                                                                                                                                                          |
| Extra | `30-dark-flow.png`, `31-dark-payroll-approval.png`, `32-narrow-flow.png`, `33-narrow-procurement-approval.png`, `34-narrow-audit-home.png` (dark mode and phone width, for a short montage)                                                                 |

In `demo:screens` the data card of the build flow stays at "needs a human" (it does not confirm fields), so
`28-flow-first-call-done.png` shows 7 of 8 stages done. Mention it or confirm the fields when recording live.
