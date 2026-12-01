# Submission checklist

Each item has a verification command. Check off items as they are completed.

- [ ] Repo is public — `gh repo view felixjaehn/legacy_bridge --json visibility -q .visibility`
- [ ] License visible in GitHub About — check https://github.com/felixjaehn/legacy_bridge
- [ ] Repo description set — `gh repo view felixjaehn/legacy_bridge --json description -q .description`
- [ ] Topics set — `gh repo view felixjaehn/legacy_bridge --json repositoryTopics`
- [ ] `.kiro/` present and not gitignored — `ls .kiro/ && grep -r '\.kiro' .gitignore`
- [ ] Two app folders present — `ls apps/`
- [ ] Live demo URL reachable — `curl -s -o /dev/null -w "%{http_code}" <LIVE_URL>/healthz`
- [ ] CI passed at least once — check https://github.com/felixjaehn/legacy_bridge/actions
- [ ] `docs/write-up.md` has no TODO — `grep -c TODO docs/write-up.md`
- [ ] Kiro Crew app present — `ls crew/legacy-bridge-crew/app.json`
- [ ] YouTube link — [ ] (pending — user to provide before submission)
- [ ] Devpost form filled — [ ] (pending — user action)
- [ ] Submission deadline: 2026-12-04 14:00 Pacific (23:00 CET)
