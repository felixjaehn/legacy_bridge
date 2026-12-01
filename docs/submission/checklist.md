# Submission checklist

Each item has a verification command. Check off items as they are completed.

- [ ] Repo is public — `gh repo view felixjaehn/legacy_bridge --json visibility -q .visibility` (currently PRIVATE; run publish command after user OK)
- [ ] License visible in GitHub About — check https://github.com/felixjaehn/legacy_bridge (Apache-2.0 LICENSE present at root)
- [ ] Repo description set — `gh repo view felixjaehn/legacy_bridge --json description -q .description` (run publish command after user OK)
- [ ] Topics set — `gh repo view felixjaehn/legacy_bridge --json repositoryTopics` (run publish command after user OK)
- [x] `.kiro/` present and not gitignored — `ls .kiro/ && grep -r '\.kiro' .gitignore`
- [x] Two app folders present — `ls apps/` (`payroll`, `procurement`)
- [x] Live demo URL reachable — `curl -s -o /dev/null -w "%{http_code}" https://legacy-bridge.quietdayventures.com/healthz` (Render backend `https://legacy-bridge-demo.onrender.com` live & verified 200; Cloudflare CNAME + Render Custom Domain for `legacy-bridge.quietdayventures.com` to be attached manually)
- [x] CI passed at least once — GitHub Actions run `46722697024` on `main` (6/6 mandatory jobs green on 2026-12-01)
- [x] `docs/write-up.md` has no TODO — `grep -c TODO docs/write-up.md` (0)
- [x] Kiro Crew app present — `ls crew/legacy-bridge-crew/app.json`
- [x] Demo screenshots captured — `ls docs/demo/screens/*.png` (45 screens, 0 problems in `report.md`)
- [x] README links verified — `pnpm vitest run scripts/test/readme-links.test.ts`
- [ ] YouTube link — (pending — user to provide before submission)
- [ ] Devpost form filled — (pending — user action, text ready in `docs/submission/devpost.md`)
- [ ] Submission deadline: 2026-12-04 14:00 Pacific (23:00 CET)
