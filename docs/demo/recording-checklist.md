# Recording checklist

For recording the demo video of [storyboard.md](storyboard.md). Everything runs on 127.0.0.1 with invented test
data.

## Before you record

- [ ] **Restart the server** so it runs the current code and a fresh demo state: stop any running `bridge web` or
      `pnpm demo:stack`, then start `pnpm bridge web --port 4747`.
- [ ] **Run the walkthrough** and read its transcript: `pnpm demo:walkthrough`. It must end with
      `✔ walkthrough passed`. It walks the same clicks as the video for both examples and checks every link, asset
      and form. If it lists a problem, fix that first.
- [ ] **Click through `/demo` once by hand**, in the light of the transcript: landing page, **Try the demo**, both
      examples through Generate and Run. The pages, tool counts and document numbers should match the table in
      [storyboard.md](storyboard.md#setup). Then press **Reset demo**.
- [ ] **No SAP logos** or other third-party logos anywhere on screen (browser tabs, bookmarks, desktop, editor
      themes). Systems are named "for SAP systems"; the end card says "Not affiliated with SAP SE".
- [ ] **No copyrighted music.** Silence, or music you have the rights to.
- [ ] No real names, IBANs, prices or mail addresses on screen; everything in the demo is invented.
- [ ] Notifications off, a clean browser profile, no bookmarks bar, no extensions.

## Screen and browser

- Record at **1440x900**, or 1920x1080 with the browser window at 1440x900. Browser zoom **100 %**; use 125 % for
  the terminal and the editor if text is too small.
- The demo pages are dark; keep the editor and terminal in a dark theme too, so the cuts do not flash.
- Do not turn on "reduce motion" in the operating system for the takes; it does not change the demo pages, but the
  console build flow of the optional live scenes skips its animation then.
- Demo mode needs no sign-in. It keeps one demo session per visitor and port in a cookie; a private window starts a
  fresh one.

## Windows to open

1. Terminal 1: `pnpm bridge web --port 4747` (out of the frame).
2. Browser window at <http://localhost:4747/>, signed out.
3. Kiro or an editor with the repository: `apps/payroll/app.json`, `README.md` at "How much code an app needs",
   `.kiro/specs/`, `.kiro/steering/security.md`, `.kiro/hooks/legacy-generate.json`, `.kiro/agents/auditor.json`,
   `power/legacy-bridge/`, `crew/legacy-bridge-crew/`.
4. Terminal 2 for scenes 6 and 7, large font: the `bridge new app` commands with `--root "$SCRATCH"` from the
   storyboard, and the last lines of `pnpm demo:walkthrough`.
5. Your video editor with the end card (scene 8).

## Before each take

- [ ] **Reset demo** (top right of every demo page), then back to <http://localhost:4747/>.
- [ ] A new scratch folder for scene 6 (`SCRATCH="$(mktemp -d)"`), so `bridge new app` never writes into `apps/`.
- [ ] Window 1440x900, zoom 100 %.

## Fallback

If a click fails while recording, the transcript of `pnpm demo:walkthrough` names the page and the problem. Restart
the server and take the scene again; every demo action starts from a fresh temporary folder.

## Optional live scenes with an MCP client

Not part of the 3-minute cut. `pnpm demo:stack` starts the Procurement and Payroll demos (SAP mock, Payee Check mock,
approval screens, MCP over HTTP) and the console in one process and prints every URL, a bearer token for alice per
app and the state folder (`State in ...`). Sign in on the approval screens by name: **alice** requester, **bob** and
**carol** approvers, **erin** auditor. Use two browser profiles, one for alice and one for bob and erin, because the
approval screen keeps one session cookie per port.

### Kiro MCP configuration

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
    }
  }
}
```

`BRIDGE_TOKEN_PROCUREMENT` and `BRIDGE_TOKEN_PAYROLL` are the two tokens for alice printed by `pnpm demo:stack`.
Export them in the shell that starts Kiro, then reconnect the MCP servers.

Example prompts: "Find Jane Example in the payroll master." and "Jane Example has a new account: IBAN
XX41TBNK000020000001, BIC TBNKXXP1XXX, from 2026-12-01. Propose the change." (server `bridge-payroll`). Open the
approval link as bob on <http://localhost:4748>, approve, and look at the case as erin on
<http://localhost:4748/audit>.

### Tamper with a copy of the chain

`STATE` is the folder printed after `State in`. Only ever tamper with the copy.

```sh
STATE="<folder printed by pnpm demo:stack after 'State in'>"
BRIDGE_HOME="$STATE/payroll" node --import tsx packages/cli/src/bin.ts verify
# ✔ Audit log intact: ... entries

COPY="$STATE/payroll-tampered-copy"
cp -R "$STATE/payroll" "$COPY"
find "$COPY/audit-log" -name '*.lock' -delete
node -e 'const fs=require("fs"),f=process.argv[1],l=fs.readFileSync(f,"utf8").split("\n"),i=l.findIndex((x,n)=>n>0&&x.includes("\"principal\":\"alice\""));l[i]=l[i].replace("\"principal\":\"alice\"","\"principal\":\"mallory\"");fs.writeFileSync(f,l.join("\n"));console.log("changed line "+(i+1))' "$COPY/audit-log/chain.jsonl"
BRIDGE_HOME="$COPY" node --import tsx packages/cli/src/bin.ts verify
# ✖ Audit log BROKEN at entry 2 (line 2): hash does not match entry content (modified)
```

The entry number depends on the calls you made. The auditor view of the copy:
`BRIDGE_APPROVAL_URL=http://localhost:4750 BRIDGE_HOME="$COPY" node --import tsx packages/cli/src/bin.ts web`, then
<http://localhost:4750/audit> as erin.

### Build flow in the console

Two browser profiles, bob and alice, against the console of `pnpm demo:stack`:

1. <http://localhost:4749/projects/new> as **bob**. File `legacy/inforecord.edmx`, project id `inforecord`, target
   base URL `http://localhost:4710`, service path `/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV`. Click **Upload and
   generate**. The console redirects to <http://localhost:4749/projects/inforecord/flow?from=upload> and the eight
   stage cards appear one after another. The time-to-MCP stopwatch starts at the upload.
2. Card 4 "Data understood" needs a human: on the Overview, <http://localhost:4749/projects/inforecord>, click
   **Confirm** on the fields waiting for a person. Each confirmation is recorded ("agent proposed X, human set Y").
   Without it the flow ends at 7 of 8.
3. <http://localhost:4749/projects/inforecord/host> as **bob**: click **Start endpoint** (`/mcp/inforecord`).
4. The same page as **alice**: click **Issue token** and put it into `BRIDGE_TOKEN_INFORECORD`. Add this server to the
   Kiro MCP configuration above:
   `"bridge-inforecord": { "url": "http://localhost:4749/mcp/inforecord", "headers": { "Authorization": "Bearer ${BRIDGE_TOKEN_INFORECORD}" } }`.
   Blur the token in the edit.
5. Kiro prompt (server `bridge-inforecord`): "List three current price conditions."
6. Back in bob's tab on the build flow: the page polls every 3 seconds and card 8 turns done with
   `time-to-MCP: <n> s from upload to the first audited call.`

### Screenshots

`pnpm demo:screens` starts the same stack and takes screenshots with headless Google Chrome into
`docs/demo/screens/` plus a `report.md` with the HTTP status and console errors per page. It has not run end to end
in the build sandbox (headless Chrome aborts there), so check `report.md` before you use any image. Set
`CHROME_PATH` if Chrome is not at `/Applications/Google Chrome.app`.
