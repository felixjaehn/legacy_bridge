# Tasks: Approval UI

- [x] 1. Failing tests: gatekeeper correction message + redaction of corrections and dry-run in the chain
  - _Requirements: 2.5, 1.4_
- [x] 2. Tests for the web app: rendering, untrusted block, masking, self-approval 403, reject reason, corrections,
      four eyes, CSRF/origin/host, login redirects, dev login off
  - _Requirements: 1.1–1.6, 2.1–2.8, 3.1–3.4_
- [x] 3. PBT: executed value equals approved value through the JSON API and the Gatekeeper
  - _Requirements: 4.1_
- [x] 4. `packages/web`: users, sessions, view, decide, pages (hono/jsx), app
  - _Requirements: 1–3_
- [x] 5. `bridge web` command + `pnpm web`, port from `BRIDGE_APPROVAL_URL`
  - _Requirements: 5.1_
- [x] 6. Document the React deviation in `structure.md` and this design; threat model entry
- [x] 7. Task 11: `packages/ui-kit` (tokens in audit and dark mode, contrast checks, Button, TrafficLight, Table,
      Badge, Field, static a11y checker `checkHtml`/`focusOrder`)
  - _Requirements: 6.8, 6.9_
- [x] 8. Task 11: change summary row (Position, Old / New, Deviation, Valid from, Source, Checks, Action), approval
      progress, disabled default button, threshold check for corrections; the Procurement app fills `evidence.summary`
  - _Requirements: 6.1–6.7_
- [x] 9. Task 11: Vitest flow tests through `app.request()` (approve, reject, correct, second approval, keyboard,
      a11y on every screen) and Playwright + axe specs in `packages/web/e2e` for the user to run
  - _Requirements: 6.1–6.9_
