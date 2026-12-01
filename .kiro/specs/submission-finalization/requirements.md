# Requirements: Submission Finalization

Spec for the Kiroween 2026 submission of **Legacy Bridge** (Skeleton Crew category).
Deadline: 2026-12-04 14:00 Pacific. Internal target: 2026-12-03 evening, everything done.

Every requirement uses EARS notation: WHEN/IF … THE system SHALL …

---

## Phase A – Repo state: clean and green

**A-REQ-01** WHEN `pnpm check` is run on the repository, THE system SHALL exit 0 (typecheck, lint, test, submission guard, security scan all pass).

**A-REQ-02** WHEN `pnpm format:check` is run, THE system SHALL exit 0 (no formatter drift).

**A-REQ-03** WHEN `pnpm test:conformance` is run, THE system SHALL exit 0.

**A-REQ-04** WHEN `git status` is run after all Phase A work is committed, THE system SHALL report a clean working tree with no uncommitted or untracked submission files.

**A-REQ-05** WHEN the security scan (`pnpm security`) encounters a dangling symlink, a missing path, or any unreadable entry below a directory it walks, THE system SHALL skip that entry and continue scanning rather than throwing an ENOENT or permission error.

**A-REQ-06** WHEN the security scan runs in a git-tracked repository, THE system SHALL skip directories listed in `.gitignore` (`.bridge/`, `node_modules/`, `.pnpm-store/`, `.agents/`) entirely and not enter them during the filesystem walk.

**A-REQ-07** IF the security scan skips an entry due to an error or gitignore rule, THE system SHALL not reduce coverage of tracked source files; every file returned by `git ls-files` that matches a scannable extension SHALL still be scanned.

**A-REQ-08** WHEN a regression test for the dangling-symlink scenario runs (`scripts/test/security.test.ts`), THE system SHALL pass: a dangling symlink inside the scratch tree SHALL not cause `runSecurityScan` to throw.

**A-REQ-09** THE repository SHALL contain conventional commits for each logical unit of Phase A work (e.g. `fix(security): …`, `feat(crew): …`, `feat(power): …`, `docs(write-up): …`).

**A-REQ-10** THE `.bridge/tmp/` directory SHALL be empty (all stale runtime temp entries removed) so the scan never traverses it.

---

## Phase B – Build history as evidence

**B-REQ-01** THE repository SHALL contain a script `scripts/history-audit.ts` that iterates every commit reachable from `backup/history-before-initial-commit`, checks each diff against the same rules used by `scripts/submission-guard.ts` and `scripts/security-scan.ts` (secrets, SAP originals, RFC SDK, logo files), and prints a human-readable report.

**B-REQ-02** WHEN `scripts/history-audit.ts` runs to completion, THE system SHALL exit 0 if no violations are found, or exit 1 and list the offending commits if violations are found.

**B-REQ-03** THE write-up (`docs/write-up.md`) SHALL state the commit count, date range, test count, and line counts as values verified by running the actual commands at the time of this spec, not as placeholders.

**B-REQ-04** WHEN two history-restore variants are proposed (a: rebase history onto main; b: publish as `history/build-log`), THE system SHALL show the user exact git commands for each variant and SHALL NOT execute any rewriting or pushing without explicit user confirmation.

---

## Phase C – Public online demo

**C-REQ-01** THE web server SHALL support a `--public-demo` flag (or `BRIDGE_PUBLIC_DEMO=1` env var) that restricts available routes to: `/`, `/demo`, `/demo/*`, `/healthz`, and static assets only. All other paths SHALL return HTTP 404.

**C-REQ-02** WHEN running in public-demo mode, THE system SHALL NOT expose: dev login, approval endpoints, generator assistant, console, file uploads, or any route that writes or reads real data.

**C-REQ-03** WHEN running in public-demo mode, THE system SHALL bind to `0.0.0.0` and read the port from the `PORT` environment variable (default 4710).

**C-REQ-04** THE public-demo mode SHALL enforce a per-visitor rate limit (existing) AND a global cap on concurrent demo sessions; sessions older than a configurable TTL (default 30 min) SHALL be cleaned up automatically.

**C-REQ-05** WHEN a request arrives in public-demo mode, THE system SHALL set HTTP security headers: `Content-Security-Policy` (restrictive), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`.

**C-REQ-06** WHEN an unhandled error occurs in public-demo mode, THE system SHALL return a generic 500 response body without stack traces or internal paths.

**C-REQ-07** THE system SHALL expose a `GET /healthz` endpoint that returns HTTP 200 with `{"ok":true}`.

**C-REQ-08** THE repository SHALL contain a `Dockerfile` that: uses `node:22-slim`, runs `pnpm install --frozen-lockfile`, starts the server as a non-root user, and passes `--public-demo` by default.

**C-REQ-09** THE repository SHALL contain a `.dockerignore` that excludes `node_modules`, `.bridge`, `.git`, `.pnpm-store`, and test/coverage artefacts.

**C-REQ-10** WHEN `docker build` and `docker run` complete locally, the demo walkthrough (`pnpm demo:walkthrough`) run against the container SHALL pass both the Payroll and Procurement paths end-to-end.

**C-REQ-11** THE repository SHALL contain `deploy/aws/` with a deployment guide (`README.md`), estimated monthly cost, and a teardown note for after 2027-01-29.

**C-REQ-12** WHEN a route outside the public allowlist is requested in public-demo mode, THE system SHALL return HTTP 404 (verified by a Vitest unit test in `packages/web/test/`).

**C-REQ-13** WHEN the deployment URL is known, THE README, `docs/write-up.md`, and `docs/submission/devpost.md` SHALL all reference it.

---

## Phase D – Kiro usage evidence

**D-REQ-01** `docs/write-up.md` SHALL NOT contain any `TODO` markers; every section SHALL have a concrete, file-backed answer.

**D-REQ-02** THE write-up SHALL include an honest account of Kiro IDE vs. CLI vs. Web usage, written by the user (not generated without user input) and attributed as such.

**D-REQ-03** THE repository SHALL contain at least one hook whose action type is NOT `command` (e.g. a prompt hook that asks the agent to validate spec consistency when a requirements file changes).

**D-REQ-04** WHEN the new non-command hook fires, THE system SHALL perform a meaningful agent action (e.g. checking that `status.md`, tasks, and test coverage are consistent with a changed `requirements.md`) and report gaps as a message.

**D-REQ-05** WHEN `validate_workflow` runs on `.kiro/workflows/onboard-legacy-system.workflow.json`, THE system SHALL report the result; this SHALL be recorded in `KIRO_LOG.md` with duration and step count.

**D-REQ-06** `power/legacy-bridge` SHALL conform to the current Kiro Powers (Agent Plugins) format; `scripts/test/power.test.ts` SHALL pass.

**D-REQ-07** `crew/legacy-bridge-crew` SHALL conform to the current Kiro Crew manifest format; `scripts/test/crew.test.ts` SHALL pass. The Crew README SHALL explain what the Crew app does and how to start it.

**D-REQ-08** THE write-up SHALL contain a section "Kiro surprises" listing real unexpected behaviors or capabilities discovered during development, each one sourced from KIRO_LOG.md.

---

## Phase E – Design and juror experience

**E-REQ-01** THE landing page SHALL answer, within the viewport on a 1280×800 desktop screen: what problem Legacy Bridge solves, for whom, what it does, and why it is safe — plus a prominent "Try the live demo" call to action.

**E-REQ-02** THE landing page SHALL include a brief Kiroween-flavored tagline or visual element (e.g. "We bring COBOL and SAP back from the dead – safely." and a subtle skeleton or pumpkin detail) without changing product names or making the page feel themed over functional.

**E-REQ-03** WHEN a demo step is displayed, THE system SHALL show: a step heading, one sentence of explanation, and a clearly labeled next-action button. Error messages SHALL use plain language without internal codes.

**E-REQ-04** THE demo UI SHALL function correctly at 390 px viewport width (mobile) and in dark mode.

**E-REQ-05** THE repository SHALL contain screenshots of all demo steps in both light and dark themes saved under `docs/demo/screens/`.

**E-REQ-06** THE README SHALL open with: live demo URL, hackathon category, the two app names with folder paths, and a 3-command quickstart with a Node 22 note — before any other content.

**E-REQ-07** WHEN every link and file path in the README is tested (by a script or test), THE system SHALL report no broken links or missing paths.

**E-REQ-08** WHEN `git clone` → `pnpm install` → `pnpm web` is run on a fresh clone, THE system SHALL start without errors; every prerequisite SHALL be documented in the README.

---

## Phase F – Submission package

**F-REQ-01** THE repository SHALL contain `docs/submission/devpost.md` with Devpost form text: name and tagline, the seven standard sections (Inspiration / What it does / How we built it / Challenges / Accomplishments / What we learned / What's next), category declaration, live URL, repo URL, and juror test instructions.

**F-REQ-02** `docs/submission/devpost.md` SHALL be consistent with the README and write-up (same numbers, same URLs, no contradictions).

**F-REQ-03** THE repository SHALL contain `docs/submission/checklist.md` covering: repo visibility public, license visible, description and topics set, `.kiro/` present and not gitignored, two app folders present, live URL reachable, CI green at least once, write-up without TODO, Crew repo link, YouTube link (placeholder until provided by user). Each item SHALL include a verification command.

**F-REQ-04** WHEN preparing to publish, THE system SHALL display (but NOT execute without user confirmation) the exact `gh` commands to set repo description, topics, and visibility to public, plus the push command appropriate to the history variant chosen in Phase B.

**F-REQ-05** WHEN CI runs on GitHub after the push, it SHALL pass; any red job SHALL be fixed before marking this phase complete.

**F-REQ-06** `THIRD_PARTY_NOTICES.md` SHALL list all third-party libraries used, consistent with `package.json` and sub-package dependencies, with SPDX license identifiers.

**F-REQ-07** `docs/submission/checklist.md` SHALL be fully checked off before the submission deadline (each item either marked done or marked with a note if blocked on user action such as the YouTube link).
