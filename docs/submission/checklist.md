# Submission checklist

Each item has a verification command. Check off items as they are completed.

- [x] Repo is public — `gh repo view felixjaehn/legacy_bridge --json visibility -q .visibility` (`PUBLIC`)
- [x] License visible in GitHub About — `gh repo view felixjaehn/legacy_bridge --json licenseInfo` (`Apache-2.0`)
- [x] Repo description set — `gh repo view felixjaehn/legacy_bridge --json description -q .description`
- [x] Topics set — `gh repo view felixjaehn/legacy_bridge --json repositoryTopics` (8 topics)
- [x] `.kiro/` present and not gitignored — `ls .kiro/ && grep -r '\.kiro' .gitignore`
- [x] Two app folders present — `ls apps/` (`payroll`, `procurement`)
- [x] Live demo URL reachable — `https://legacy-bridge.quietdayventures.com/demo` (DNS CNAME + HTTPS verified, `/healthz` 200, `/demo` 200, `/login` & `/approvals` 404)
- [x] CI passed at least once — GitHub Actions run `46725296165` on `main` (6/6 mandatory jobs green on 2026-12-01)
- [x] `docs/write-up.md` has no TODO — `grep -c TODO docs/write-up.md` (0)
- [x] Kiro Crew app present — `ls crew/legacy-bridge-crew/app.json`
- [x] Demo screenshots captured — `ls docs/demo/screens/*.png` (45 screens, 0 problems in `report.md`)
- [x] README links verified — `pnpm vitest run scripts/test/readme-links.test.ts`
- [ ] YouTube link — (pending — user to provide before submission)
- [ ] Devpost form filled — (pending — user action, text ready in `docs/submission/devpost.md`)
- [ ] Submission deadline: 2026-12-04 14:00 Pacific (23:00 CET)
