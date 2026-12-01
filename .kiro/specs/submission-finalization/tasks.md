# Tasks: Submission Finalization

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked (needs user input)

---

## Phase A – Repo state: clean and green

### A1 – Audit untracked and modified files

- **Req:** A-REQ-04, A-REQ-09
- **What:** Confirm every untracked file belongs in the submission. List the 15 modified tracked files and confirm their changes are intentional.
- [ ] Read each untracked file/dir (`crew/`, `power/`, `docs/write-up.md`, `docs/demo/screens/`, `scripts/app-size.ts`, `scripts/demo-walkthrough.ts`, `scripts/kiro-package-lib.ts`, `scripts/test/{app-size,crew,demo-walkthrough,power}.test.ts`) and verify it is submission material.
- [ ] Diff the 15 modified tracked files and note the purpose of each change.
- [!] **Ask user** if any file should be excluded before staging.

### A2 – Clear `.bridge/tmp/`

- **Req:** A-REQ-10
- **What:** Delete all entries under `.bridge/tmp/` (gitignored runtime state).
- [ ] Run `rm -rf .bridge/tmp/*` and confirm count.

### A3 – Bugfix: security scan resilience

- **Req:** A-REQ-05, A-REQ-06, A-REQ-07, A-REQ-08
- **What:** Fix `scripts/security-lib.ts` so the non-git walk skips unreadable/dangling entries and gitignored top-level dirs. Add regression test.
- [ ] Edit `scripts/security-lib.ts`: wrap `statSync` in try/catch inside `walk()`; add gitignore-prefix dir skip.
- [ ] Add regression test in `scripts/test/security.test.ts`: dangling symlink in scratch tree does not throw.
- [ ] Run `pnpm test -- scripts/test/security.test.ts` and confirm all pass, including the new test.
- [ ] Run `pnpm security` on the repo root and confirm exit 0.

### A4 – Commit all Phase A changes

- **Req:** A-REQ-09
- **What:** Stage and commit in logical groups with conventional commit messages. Do NOT push.
- [ ] `fix(security): skip unreadable entries and gitignored dirs in non-git scan walk`
- [ ] `feat(crew): add legacy-bridge-crew Kiro Crew app`
- [ ] `feat(power): add legacy-bridge Kiro Power`
- [ ] `docs(write-up): add submission write-up (TODO section placeholder)`
- [ ] `chore(scripts): add app-size, demo-walkthrough, kiro-package-lib scripts and tests`
- [ ] `chore(demo): add demo/screens placeholder directory`
- [ ] `chore(repo): update steerings, README, KIRO_LOG, THIRD_PARTY_NOTICES, package.json`
- [ ] Run `pnpm check` and confirm exit 0.
- [ ] Run `pnpm format:check` and confirm exit 0.
- [ ] Run `pnpm test:conformance` and confirm exit 0.
- [ ] Confirm `git status` is clean.

**A Phase gate:** `pnpm check`, `pnpm format:check`, `pnpm test:conformance` all exit 0. `git status` clean. Report to user with commit hashes.

---

## Phase B – History audit

### B1 – Write `scripts/history-audit.ts`

- **Req:** B-REQ-01, B-REQ-02
- **What:** Script that iterates the 78 commits in `backup/history-before-initial-commit` and checks each for security/submission violations.
- [ ] Write `scripts/history-audit.ts` using `git rev-list` and `git show`, calling `scanSource` from `security-lib.ts`.
- [ ] Run the script and capture the report.
- [ ] If violations found: show user; do not proceed with restore without OK.
- [ ] If clean: proceed to B2.

### B2 – Propose history restore variants

- **Req:** B-REQ-04
- **What:** Show the user two variants with exact commands; wait for their choice.
- [!] **Present to user:** Variant (a) rebase history onto main; Variant (b) publish as `history/build-log` branch. Show exact git commands. Wait for choice before executing.

### B3 – Update write-up numbers

- **Req:** B-REQ-03
- **What:** Re-run the counting commands and update the numbers table in `docs/write-up.md`.
- [ ] Run `pnpm app:size` and capture output.
- [ ] Run `pnpm test` and capture exact pass/skip/fail counts.
- [ ] Run `grep -rl fast-check` and `grep -o "fc\.assert"` counts.
- [ ] Run `git log --oneline backup/history-before-initial-commit ^HEAD | wc -l` for commit count and date range.
- [ ] Update the numbers table in `docs/write-up.md` with real values.
- [ ] Commit `docs(write-up): update counts from real measurement commands`.

**B Phase gate:** History audit report delivered. User has chosen a variant. Numbers in write-up verified by commands.

---

## Phase C – Public online demo

### C1 – Threat analysis for public deployment

- **Req:** C-REQ-01 (design prerequisite)
- **What:** Document threats in `design.md` (this spec) and `docs/threat-model.md`.
- [ ] Review existing routes in `packages/web/src/server.ts`.
- [ ] Add a "Public demo deployment" section to `docs/threat-model.md` covering: route exposure, session abuse, resource exhaustion, header injection, error leakage.

### C2 – Implement public-demo mode

- **Req:** C-REQ-01 through C-REQ-07
- **What:** Add `--public-demo` flag to `bridge web`; allowlist middleware; security headers; session cap; cleanup; `/healthz`.
- [ ] Add `publicDemo` option to `packages/web/src/server.ts`.
- [ ] Implement route allowlist middleware (early return 404).
- [ ] Implement security-header middleware.
- [ ] Implement session cap (global max concurrent, TTL cleanup).
- [ ] Add `GET /healthz` route returning `{"ok":true}`.
- [ ] Parse `--public-demo` flag in `packages/cli/src/bin.ts` and pass to server.
- [ ] Write Vitest unit tests in `packages/web/test/public-demo.test.ts`: routes outside allowlist → 404; `/healthz` → 200; security headers present.
- [ ] Run tests and confirm pass.

### C3 – Dockerfile and .dockerignore

- **Req:** C-REQ-08, C-REQ-09
- **What:** `Dockerfile` and `.dockerignore` at repo root.
- [ ] Write `Dockerfile` (node:22-slim, non-root user, `--public-demo`).
- [ ] Write `.dockerignore`.
- [ ] Run `docker build -t legacy-bridge-demo .` locally and confirm success.
- [ ] Run `docker run -p 4710:4710 legacy-bridge-demo` and hit `/healthz` and `/demo`.
- [!] **Report to user:** Docker smoke test result; ask for confirmation before deploying.

### C4 – AWS deployment

- **Req:** C-REQ-11
- **What:** `deploy/aws/README.md` and deploy scripts. Show commands to user; wait for OK.
- [ ] Write `deploy/aws/README.md` with Lightsail Containers option (primary) and App Runner option (secondary).
- [ ] Write `deploy/aws/lightsail-deploy.sh` with commented commands.
- [!] **Present to user:** exact AWS commands, expected cost (~$7–10/mo Lightsail, ~$15–25/mo App Runner), teardown instructions. Wait for user to run with their credentials.

### C5 – Add URL to docs (after deployment)

- **Req:** C-REQ-13
- **What:** Add live URL to README, write-up, devpost after user confirms deployment.
- [!] **Wait for user** to provide the live URL after running deploy commands.
- [ ] Add URL to README (top), `docs/write-up.md`, `docs/submission/devpost.md`.
- [ ] Commit `chore(docs): add live demo URL`.

**C Phase gate:** Docker runs locally; AWS deploy commands ready for user. After user confirms: URL in docs, all tests green.

---

## Phase D – Kiro usage evidence

### D1 – User input for write-up IDE/Web section

- **Req:** D-REQ-01, D-REQ-02
- [!] **Ask user:** Did you use Kiro IDE or Kiro Web for any part of this project? If yes, for what specifically and how did it differ from the CLI? (Nothing in the repo shows IDE/Web use; only the user knows.)

### D2 – Add a prompt-type hook

- **Req:** D-REQ-03, D-REQ-04
- **What:** Add `.kiro/hooks/spec-consistency.json` with `"type": "prompt"` action that fires when a requirements file changes.
- [ ] Check the Kiro hook schema documentation for the `prompt` action type syntax.
- [ ] Write `.kiro/hooks/spec-consistency.json`.
- [ ] Write a test for the hook logic in `scripts/test/` (following the pattern of `workflow.test.ts`).
- [ ] Commit `feat(hooks): add spec-consistency prompt hook`.

### D3 – Run the onboard workflow and record result

- **Req:** D-REQ-05
- **What:** Run `validate_workflow` on `onboard-legacy-system`, then run the workflow on an example description. Record results in KIRO_LOG.md.
- [ ] Run `validate_workflow` and capture output.
- [ ] Run the workflow on an existing description in `legacy/`.
- [ ] Add KIRO_LOG.md entry with duration, steps, Auditor findings.

### D4 – Validate Power and Crew against current docs

- **Req:** D-REQ-06, D-REQ-07
- **What:** Check `power/legacy-bridge` and `crew/legacy-bridge-crew` against the latest Kiro Powers / Crew format docs. Fix any divergences.
- [ ] Read current format docs (via `introspect` agent or Kiro docs).
- [ ] Diff `power/legacy-bridge/plugin.json` against schema.
- [ ] Diff `crew/legacy-bridge-crew/app.json` against schema.
- [ ] Fix any issues.
- [ ] Confirm `scripts/test/power.test.ts` and `scripts/test/crew.test.ts` pass.
- [ ] Write/update Crew README with what it does and how to start it.

### D5 – Complete the write-up

- **Req:** D-REQ-01, D-REQ-08
- **What:** Remove all TODOs from `docs/write-up.md`. Add "Kiro surprises" section. Verify every claim has a file/command backing it.
- [!] **Needs user input from D1** before this task can fully complete the IDE/Web section.
- [ ] Go through each write-up section and verify every claim.
- [ ] Add "Kiro surprises" section sourced from KIRO_LOG.md.
- [ ] Commit `docs(write-up): complete all sections, add Kiro surprises`.

**D Phase gate:** No TODO in write-up. Prompt hook committed. KIRO_LOG entry for workflow run. Power and Crew tests green.

---

## Phase E – Design and juror experience

### E1 – Landing page

- **Req:** E-REQ-01, E-REQ-02
- **What:** Update `packages/web/src/pages/landing.tsx` (or equivalent) with the juror-focused structure and Kiroween accent.
- [ ] Rewrite landing page hero section.
- [ ] Add three-column "how it works".
- [ ] Add Kiroween tagline and subtle skeleton visual.
- [ ] Verify accessibility: semantic HTML, keyboard navigation, contrast.

### E2 – Demo step polish and screenshots

- **Req:** E-REQ-03, E-REQ-04, E-REQ-05
- **What:** Review each demo step's heading, explanation, and button. Test mobile (390 px) and dark mode. Capture screenshots.
- [ ] Walk through all 4 demo steps in both light and dark mode.
- [ ] Fix any heading/button/error-text issues.
- [ ] Capture screenshots with `pnpm demo:screens` or Playwright and save to `docs/demo/screens/`.

### E3 – README quickstart

- **Req:** E-REQ-06, E-REQ-07
- **What:** Restructure README so the first 5 lines contain URL, category, two app names, and 3-command quickstart. Add a link-checker script or test.
- [ ] Rewrite README header section.
- [ ] Write or extend a script/test that verifies all README links and paths exist.
- [ ] Confirm no broken links.

### E4 – Quickstart smoke test on a fresh clone

- **Req:** E-REQ-08
- **What:** Test `git clone` → `pnpm install` → `pnpm web` on a fresh directory. Note and fix any issues.
- [ ] Run in a temp directory.
- [ ] Fix any obstacles.
- [ ] Document prerequisites in README.

**E Phase gate:** Fresh clone quickstart works. Screenshots present. No broken README links.

---

## Phase F – Submission package

### F1 – Devpost text

- **Req:** F-REQ-01, F-REQ-02
- **What:** Write `docs/submission/devpost.md` with all Devpost form sections.
- [ ] Write all seven sections (Inspiration / What it does / How we built it / Challenges / Accomplishments / What we learned / What's next).
- [ ] Cross-check numbers with README and write-up.

### F2 – Third-party notices

- **Req:** F-REQ-06
- **What:** Verify `THIRD_PARTY_NOTICES.md` is complete and consistent.
- [ ] Run `pnpm ls --depth=0 --json` across all workspaces and spot-check against THIRD_PARTY_NOTICES.md.
- [ ] Fix any missing entries.

### F3 – Submission checklist

- **Req:** F-REQ-03, F-REQ-07
- **What:** Write `docs/submission/checklist.md` with all items and verification commands.
- [ ] Write checklist with GH-flavored checkboxes.
- [ ] Leave YouTube link item as `[ ] (pending — user to provide)`.

### F4 – Publish preparation (show, don't execute)

- **Req:** F-REQ-04
- **What:** Show the user the exact commands for repo description, topics, visibility, and push. Wait for OK.
- [!] **Present to user:** `gh repo edit` commands and push command. Do not run.

### F5 – CI verification

- **Req:** F-REQ-05
- **What:** After user approves push: watch CI, fix any red jobs.
- [!] **After user push confirmation:** monitor GitHub Actions and fix failures.
- [ ] Update `status.md` after CI is green.

**F Phase gate:** Checklist written. Devpost text complete. Push commands shown to user. After user push: CI green, checklist fully checked off.
