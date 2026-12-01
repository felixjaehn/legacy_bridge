# Design: Submission Finalization

This document explains the technical decisions behind each phase. It is written before implementation and updated as decisions change.

---

## Phase A – Repo state

### A3: Security-scan bugfix

**Root cause.** `listFiles()` in `scripts/security-lib.ts` has two code paths:

1. _Git repo_ (`existsSync('.git')`) – runs `git ls-files --cached -z`, then filters with `existsSync`. The filter already handles dangling entries silently.
2. _Non-git directory_ (scratch trees in tests) – walks the filesystem with `readdirSync` + `statSync`. Both calls can throw `ENOENT` if the entry disappears between `readdirSync` and `statSync` (race), or if it is a dangling symlink. `statSync` follows symlinks; a dangling symlink throws.

The failing test (`is clean on this repository`) uses path 1 and fails because `.bridge/tmp/` holds ~896 stale Chrome-style temp directories. `git ls-files` does not list them (they are gitignored), but the existing `existsSync` filter still stat-calls each path, which is slow but not fatal. The actual crash in the masterprompt description comes from non-git walk path 2 encountering those same dangling temp-dirs (or symlinks inside them) during a test that creates a scratch tree and calls `runSecurityScan` with the real repo path.

**Fix strategy:**

- In the non-git walk (`walk()`): wrap each `statSync` call in a try/catch; on any error, `continue` to the next entry.
- Also skip dirs whose relative path starts with a known gitignore prefix: `.bridge`, `node_modules`, `.pnpm-store`, `.agents`, `dist`, `coverage`.
- Do NOT change the git-path; `git ls-files` already excludes gitignored files. The existing `existsSync` filter there is fine.

**Regression test addition.** In `scripts/test/security.test.ts`, add a test case inside "security scan – repository run and report" that:

1. Creates a scratch dir with `mkdtempSync`.
2. Creates a valid source file (`packages/a/src/x.ts`).
3. Creates a dangling symlink (`ln -s /nonexistent link.ts`) inside the same scratch dir.
4. Calls `runSecurityScan(dir)` and asserts it does not throw and returns `findings: []`.

This test does not need a git repo because the symlink is untracked; the non-git walk path is exercised.

**Scan completeness invariant.** The fix only skips entries that `statSync` cannot read. All entries that `git ls-files` returns and `existsSync` confirms are still scanned. The gitignore-prefix skip in the non-git path only applies to directories whose _name_ (not relative path prefix) is in the skip list — keeping parity with the `SKIP` regex already applied to file paths during rule scanning.

### A4: Commit strategy

Staged changes group naturally into:

- `fix(security): skip unreadable entries and gitignored dirs in non-git walk` — the bug + test
- `feat(crew): add crew/legacy-bridge-crew` — the untracked crew directory
- `feat(power): add power/legacy-bridge` — the untracked power directory
- `docs(write-up): add docs/write-up.md` — the untracked write-up
- `chore(scripts): add app-size, demo-walkthrough, kiro-package-lib scripts and tests` — the untracked scripts
- `chore(demo): add demo screens directory` — `docs/demo/screens/`
- `chore(repo): update changed tracked files` — the 15 modified tracked files, split by concern

---

## Phase B – History audit

### B1: `scripts/history-audit.ts`

The script uses `git rev-list backup/history-before-initial-commit --ancestry-path ^HEAD` to get the 78 commits in topological order. For each commit it runs `git show --name-only --format='' <sha>` to get the changed files, then `git show <sha>:<file>` to get the blob content, and runs:

- `scanSource(relPath, content)` from `security-lib.ts` (same function used by `pnpm security`)
- a small inline check for SAP original filenames (`/legacy\/sap-original\//`)
- a check for the RFC SDK indicator (`nwrfcsdk`)
- a logo check (`/sap.*logo|logo.*sap/i` on filenames and binary detection)

Output: a Markdown table of `commit | files checked | violations`. Exit 0 if clean, exit 1 otherwise.

### B2: Variants

Both variants are shown as exact shell commands; none are executed until the user confirms.

**Variant (a):** Rewrite `main` to include the full history followed by Phase A commits.

```
git checkout -b restore/full-history backup/history-before-initial-commit
git cherry-pick <phase-a-commit-shas...>
# Review, then:
git branch -m main main-squashed-backup
git branch -m restore/full-history main
git push --force-with-lease origin main
```

**Variant (b):** Keep `main` as-is; push the history branch separately.

```
git push origin backup/history-before-initial-commit:refs/heads/history/build-log
```

Then add a link in README: `> Full build history: [history/build-log](…/tree/history/build-log)`.

Variant (b) is lower risk (no force-push to main, no rebase conflicts) and sufficient to show the jury the development timeline. Recommended unless the user wants a linear main history.

---

## Phase C – Public demo mode

### Architecture

`packages/web/src/server.ts` already has a Hono app. The public-demo flag is introduced as a module-level option passed to `createApp(options: { publicDemo?: boolean })`.

A middleware added early in the Hono chain (before all route handlers) checks `options.publicDemo` and enforces the allowlist: `/`, `/demo`, `/demo/*`, `/healthz`, `/assets/*`. Everything else gets an early `c.text('Not found', 404)` return.

Security headers are added by a separate middleware that runs on every response in public-demo mode.

The session cap and cleanup are a small in-memory store (`Map<sessionId, { createdAt }>`) with a periodic cleanup timer (every 5 min, TTL 30 min).

### Dockerfile

Multi-layer, non-root:

```dockerfile
FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/ packages/
COPY apps/ apps/
COPY scripts/ scripts/
COPY generated/ generated/
COPY legacy/ legacy/
RUN pnpm install --frozen-lockfile
RUN adduser --disabled-password --gecos '' bridge
USER bridge
ENV PORT=4710
EXPOSE 4710
CMD ["node", "--import", "tsx/esm", "packages/cli/src/bin.ts", "web", "--public-demo"]
```

`.dockerignore` excludes: `node_modules`, `.bridge`, `.git`, `.pnpm-store`, `.agents`, `coverage`, `playwright-report`, `test-results`, `docs/demo/screens`, `*.log`.

### AWS deployment (`deploy/aws/`)

Two options documented:

| Option | Service              | Setup                       | Monthly cost (est.)                | Teardown                             |
| ------ | -------------------- | --------------------------- | ---------------------------------- | ------------------------------------ |
| A      | App Runner           | `apprunner.yaml` + ECR push | ~$15–25 (1 vCPU, 2 GB, auto-pause) | Delete App Runner service + ECR repo |
| B      | Lightsail Containers | `lightsail-deploy.sh`       | ~$7–10 (nano, 1 container)         | Delete Lightsail container service   |

Option B is cheaper and simpler for a hackathon demo. The guide in `deploy/aws/README.md` documents both.

---

## Phase D – Kiro usage evidence

### D3: Prompt hook

Kiro hooks support `"type": "prompt"` in the `action` object (v1 schema). The hook fires `PostFileSave` when the matcher matches `\.kiro/specs/.*/requirements\.md$`. The agent prompt instructs the agent to:

1. Read the changed `requirements.md`.
2. Check whether `status.md` exists and covers every new `SHALL` statement.
3. Check whether `tasks.md` has a task for every new requirement.
4. Report any gaps as a bulleted list.

This is a lightweight consistency nudge, not enforcement.

---

## Phase E – Landing page

The landing page is rendered by `packages/web/src/pages/landing.tsx` (Hono JSX). Structure:

- Hero: product name, one-line pitch, "Try the live demo" button
- Three-column "how it works" (drop a description → generated MCP server → guarded calls)
- Two-column "what's protected" (audit log, PII guard, Cedar policies, kill switch)
- Kiroween accent: a small inline SVG skeleton icon and the tagline "We bring COBOL and SAP back from the dead – safely." in a muted style below the hero
- Footer: Apache-2.0, not affiliated with SAP SE

Accessibility: semantic HTML (`<main>`, `<section>`, `<nav>`), ARIA labels on icon buttons, contrast ratio ≥ 4.5:1 for all text, keyboard-navigable demo button.

---

## Phase F – Submission package

`docs/submission/devpost.md` mirrors the Devpost form exactly so the submitter can copy-paste. Field lengths follow Devpost's known limits (title ≤ 60 chars, tagline ≤ 200 chars).

`docs/submission/checklist.md` uses GitHub-flavored Markdown checkboxes (`- [ ]`). The CI check in F5 is verified by the GitHub Actions badge already in the README template.
