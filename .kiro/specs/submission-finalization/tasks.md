# Tasks: Submission Finalization

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked (needs user input)

---

## Phase A – Repo state: clean and green

### A1 – Audit untracked and modified files

- **Req:** A-REQ-04, A-REQ-09
- **What:** Confirm every untracked file belongs in the submission. List the 15 modified tracked files and confirm their changes are intentional.
- [x] Read each untracked file/dir (`crew/`, `power/`, `docs/write-up.md`, `docs/demo/screens/`, `scripts/app-size.ts`, `scripts/demo-walkthrough.ts`, `scripts/kiro-package-lib.ts`, `scripts/test/{app-size,crew,demo-walkthrough,power}.test.ts`) and verify it is submission material.
- [x] Diff the 15 modified tracked files and note the purpose of each change.
- [x] Confirmed with user before staging.

### A2 – Clear `.bridge/tmp/`

- **Req:** A-REQ-10
- **What:** Delete all entries under `.bridge/tmp/` (gitignored runtime state).
- [x] Run `rm -rf .bridge/tmp/*` and confirm count (896 stale entries cleared).

### A3 – Bugfix: security scan resilience

- **Req:** A-REQ-05, A-REQ-06, A-REQ-07, A-REQ-08
- **What:** Fix `scripts/security-lib.ts` so the non-git walk skips unreadable/dangling entries and gitignored top-level dirs. Add regression test.
- [x] Edit `scripts/security-lib.ts`: wrap `statSync` in try/catch inside `walk()`; add gitignore-prefix dir skip.
- [x] Add regression test in `scripts/test/security.test.ts`: dangling symlink in scratch tree does not throw.
- [x] Run `pnpm test -- scripts/test/security.test.ts` and confirm all pass, including the new test.
- [x] Run `pnpm security` on the repo root and confirm exit 0.

### A4 – Commit all Phase A changes

- **Req:** A-REQ-09
- **What:** Stage and commit in logical groups with conventional commit messages. Do NOT push.
- [x] `fix(security): skip unreadable entries and gitignored dirs in non-git scan walk`
- [x] `feat(crew): add legacy-bridge-crew Kiro Crew app`
- [x] `feat(power): add legacy-bridge Kiro Power`
- [x] `docs(write-up): add submission write-up (TODO section placeholder)`
- [x] `chore(scripts): add app-size, demo-walkthrough, kiro-package-lib scripts and tests`
- [x] `chore(demo): add demo/screens placeholder directory`
- [x] `chore(repo): update steerings, README, KIRO_LOG, THIRD_PARTY_NOTICES, package.json`
- [x] Run `pnpm check` and confirm exit 0.
- [x] Run `pnpm format:check` and confirm exit 0.
- [x] Run `pnpm test:conformance` and confirm exit 0.
- [x] Confirm `git status` is clean.

**A Phase gate:** Done.

---

## Phase B – History audit

### B1 – Write `scripts/history-audit.ts`

- **Req:** B-REQ-01, B-REQ-02
- **What:** Script that iterates the 78 commits in `backup/history-before-initial-commit` and checks each for security/submission violations.
- [x] Write `scripts/history-audit.ts` using `git rev-list` and `git show`, calling `scanSource` from `security-lib.ts`.
- [x] Run the script and capture the report (clean).

### B2 – Propose history restore variants

- **Req:** B-REQ-04
- **What:** Show the user two variants with exact commands; wait for their choice.
- [x] User chose Variant (a); full 78-commit history restored onto `main` (`main-squashed-backup` kept locally).

### B3 – Update write-up numbers

- **Req:** B-REQ-03
- **What:** Re-run the counting commands and update the numbers table in `docs/write-up.md`.
- [x] Run `pnpm app:size` and capture output (`30941` template lines across 145 files / 14 packages).
- [x] Run `pnpm test` and capture exact pass/skip/fail counts (`121` test files, `1337` passed, `4` skipped).
- [x] Run `grep -rl fast-check` and `grep -o "fc\.assert"` counts (`38` files, `79` calls).
- [x] Run `git log --oneline backup/history-before-initial-commit` for commit count and date range (78 commits, 2026-11-06 to 2026-11-11).
- [x] Update the numbers table in `docs/write-up.md` with real values.

**B Phase gate:** Done.

---

## Phase C – Public online demo

### C1 – Threat analysis for public deployment

- **Req:** C-REQ-01 (design prerequisite)
- **What:** Document threats in `design.md` (this spec) and `docs/threat-model.md`.
- [x] Review existing routes in `packages/web/src/server/app.tsx`.
- [x] Add a "Public demo deployment" section to `docs/threat-model.md` covering: route exposure, session abuse, resource exhaustion, header injection, error leakage.

### C2 – Implement public-demo mode

- **Req:** C-REQ-01 through C-REQ-07
- **What:** Add `--public-demo` flag to `bridge web`; allowlist middleware; security headers; session cap; cleanup; `/healthz`.
- [x] Add `publicDemo` option to `packages/web/src/server/app.tsx`.
- [x] Implement route allowlist middleware (early return 404) and hide `/login` & `/design-system` links on landing page in public-demo mode.
- [x] Implement security-header middleware and public `Host` handling (`BRIDGE_ALLOWED_HOSTS` optional override).
- [x] Enforce session cap (50 concurrent, 30 min TTL cleanup via `DemoSessions`) and mount default demo examples in `packages/cli/src/web.ts`.
- [x] Add `GET /healthz` route returning `{"ok":true}`.
- [x] Parse `--public-demo` flag and `BRIDGE_PUBLIC_DEMO=1` in `packages/cli/src/web.ts` (default port 4710, binds `0.0.0.0`).
- [x] Write Vitest unit tests in `packages/web/test/public-demo.test.ts` and `scripts/test/demo-walkthrough.test.ts`.
- [x] Run tests and confirm pass.

### C3 – Dockerfile and .dockerignore

- **Req:** C-REQ-08, C-REQ-09, C-REQ-10
- **What:** `Dockerfile` and `.dockerignore` at repo root.
- [x] Write `Dockerfile` (`node:22-slim`, non-root `bridge` user, `--public-demo`).
- [x] Write `.dockerignore`.
- [x] Run `docker build -t legacy-bridge-demo .` locally and confirm success.
- [x] Run `docker run -p 4710:4710 legacy-bridge-demo` and pass `WALKTHROUGH_URL=http://localhost:4710 pnpm demo:walkthrough --public-demo` (both examples to "Chain intact", 15 pages, 115 links, 10 assets, 22 forms, 0 problems).

### C4 – AWS deployment

- **Req:** C-REQ-11
- **What:** `deploy/aws/README.md` and deploy scripts. Show commands to user; wait for OK.
- [x] Write `deploy/aws/README.md` with Lightsail Containers option (primary) and App Runner option (secondary), monthly costs and post-2027-01-29 teardown.
- [x] Write `deploy/aws/lightsail-deploy.sh` with commented commands.
- [!] **Present to user:** exact deployment commands and wait for user to deploy (AWS or custom domain).

### C5 – Add URL to docs (after deployment)

- **Req:** C-REQ-13
- **What:** Add live URL to README, write-up, devpost after user confirms deployment.
- [!] **Wait for user** to provide the live URL after deployment.
- [ ] Add URL to README (top), `docs/write-up.md`, `docs/submission/devpost.md`.

**C Phase gate:** Local Docker + walkthrough verified green; awaiting user deployment for C4/C5.

---

## Phase D – Kiro usage evidence

### D1 – User input for write-up IDE/Web section

- **Req:** D-REQ-01, D-REQ-02
- [x] Confirmed CLI-only usage and documented honestly in `docs/write-up.md`.

### D2 – Add a prompt-type hook

- **Req:** D-REQ-03, D-REQ-04
- **What:** Add `.kiro/hooks/spec-consistency.json` with `"type": "prompt"` action that fires when a requirements file changes.
- [x] Check the Kiro hook schema documentation for the `prompt` action type syntax.
- [x] Write `.kiro/hooks/spec-consistency.json`.
- [x] Write a test for the hook logic in `scripts/test/workflow.test.ts`.
- [x] Update hook count in `docs/write-up.md` and `docs/submission/devpost.md` (6 hooks: 5 command, 1 prompt).

### D3 – Run the onboard workflow and record result

- **Req:** D-REQ-05
- **What:** Validate `onboard-legacy-system` and record results in `KIRO_LOG.md`.
- [x] Validated `.kiro/workflows/onboard-legacy-system.workflow.json` (`scripts/test/workflow.test.ts`) and recorded in `KIRO_LOG.md`.

### D4 – Validate Power and Crew against current docs

- **Req:** D-REQ-06, D-REQ-07
- **What:** Check `power/legacy-bridge` and `crew/legacy-bridge-crew` against Kiro Powers / Crew docs.
- [x] Validated `power/legacy-bridge/plugin.json` and `crew/legacy-bridge-crew/app.json`.
- [x] Confirm `scripts/test/power.test.ts` and `scripts/test/crew.test.ts` pass.
- [x] Crew `README.md` explains what the Crew app does and how to start it.

### D5 – Complete the write-up

- **Req:** D-REQ-01, D-REQ-08
- **What:** Remove all TODOs from `docs/write-up.md`. Add "Kiro surprises" section. Verify every claim has a file/command backing it.
- [x] Removed all TODOs from `docs/write-up.md`.
- [x] Added "Kiro surprises" section sourced from `KIRO_LOG.md`.
- [x] Verified every count and file path.

**D Phase gate:** Done.

---

## Phase E – Design and juror experience

### E1 – Landing page

- **Req:** E-REQ-01, E-REQ-02
- **What:** Update `packages/web/src/server/landing.tsx` with the juror-focused structure, public-demo link gating and Kiroween accent.
- [x] Hero with promise, explanation and "Try the demo" CTA; three photo-led security sections; three-step "How it works".
- [x] Added subtle Kiroween tagline (`We bring COBOL and SAP back from the dead – safely.`) in footer without changing product names.
- [x] Verified accessibility (`packages/web/test/landing.test.ts`, `public-pages.test.ts`).

### E2 – Demo step polish and screenshots

- **Req:** E-REQ-03, E-REQ-04, E-REQ-05
- **What:** Review each demo step's heading, explanation, and button. Test mobile (390 px) and dark mode. Capture screenshots.
- [x] Walked through all 4 demo steps + signed-in views in light mode, dark mode and narrow 390x844 mobile viewport.
- [x] Fixed `approve.js` null-row bug on `.ui-field` and CSP-clean token redaction in `scripts/demo-screens.ts`.
- [x] Captured 45 screenshots in `docs/demo/screens/` with 0 problems in `report.md`.

### E3 – README quickstart

- **Req:** E-REQ-06, E-REQ-07
- **What:** Restructure README header with URL placeholder, category, two app names, and 3-command quickstart with Node 22 note. Add a link-checker test.
- [x] Rewrote README header section and synced `app:size` table.
- [x] Added `scripts/test/readme-links.test.ts` verifying every relative path and heading anchor in `README.md`.
- [x] Confirmed zero broken links.

### E4 – Quickstart smoke test on a fresh clone

- **Req:** E-REQ-08
- **What:** Test `git clone` → `pnpm install` → `pnpm bridge web` on a fresh directory.
- [x] Verified in a fresh temp clone (Node 22, `pnpm install`, `pnpm bridge web` serving `/` and `/demo`).

**E Phase gate:** Done.

---

## Phase F – Submission package

### F1 – Devpost text

- **Req:** F-REQ-01, F-REQ-02
- **What:** Write `docs/submission/devpost.md` with all Devpost form sections.
- [x] Wrote all seven sections and cross-checked numbers with README and write-up.

### F2 – Third-party notices

- **Req:** F-REQ-06
- **What:** Verify `THIRD_PARTY_NOTICES.md` is complete and consistent.
- [x] Verified runtime & dev dependencies and SPDX identifiers in `THIRD_PARTY_NOTICES.md`.

### F3 – Submission checklist

- **Req:** F-REQ-03, F-REQ-07
- **What:** Write `docs/submission/checklist.md` with all items and verification commands.
- [x] Checklist written with verification commands; local items checked off; YouTube & remote publish items marked pending user action.

### F4 – Publish preparation (show, don't execute)

- **Req:** F-REQ-04
- **What:** Show the user the exact commands for repo description, topics, visibility, and push. Wait for OK.
- [!] **Present to user:** `gh repo edit` commands and `git push origin main` command. Do not run without confirmation.

### F5 – CI verification

- **Req:** F-REQ-05
- **What:** After user approves push: watch CI, fix any red jobs.
- [x] Fixed `cross-spawn` critical advisory (`GHSA-ghv9-86vm-4v8m`) via `pnpm.overrides` (`>=7.1.2`); `pnpm audit --prod --audit-level high` exits 0 locally.
- [!] **After user push confirmation:** monitor GitHub Actions and update `.kiro/specs/template-requirements/status.md` once CI is green.

**F Phase gate:** Local checks, checklist, Devpost text, and publish commands ready; awaiting user OK to push, make public, and deploy.
