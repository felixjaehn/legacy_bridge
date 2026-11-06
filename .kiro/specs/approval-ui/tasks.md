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
- [x] 5. `necro web` command + `pnpm web`, port from `NECRO_APPROVAL_URL`
  - _Requirements: 5.1_
- [x] 6. Document the React deviation in `structure.md` and this design; threat model entry
