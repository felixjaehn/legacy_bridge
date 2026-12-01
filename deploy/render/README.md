# Render Free Tier deployment (with optional Cloudflare custom domain)

This repository includes a [`render.yaml`](../../render.yaml) Blueprint at the root that builds [`Dockerfile`](../../Dockerfile) and starts `bridge web --public-demo` on Render's Free plan ($0/month, no credit card required).

## 1. Prerequisites

- The repository on GitHub (`felixjaehn/legacy_bridge`) is pushed and public.
- A free [Render](https://render.com) account connected to GitHub.

## 2. Deploy in 2 minutes (Blueprint)

1. Open the Render Dashboard → **New** → **Blueprint**.
2. Select `felixjaehn/legacy_bridge` (`main` branch).
3. Render reads `render.yaml` automatically:
   - Service: `legacy-bridge-demo`
   - Runtime: `Docker` (`./Dockerfile`)
   - Plan: `Free` (512 MB RAM, 750 hours/month)
   - Health check: `/healthz`
   - Env: `BRIDGE_PUBLIC_DEMO=1`, `BRIDGE_HOME=/app/.bridge` (Render injects `PORT` automatically and `bridge web --public-demo` binds to `0.0.0.0:$PORT`).
4. Click **Apply** and wait ~2–3 minutes for the Docker build to finish.
5. Render gives you a live HTTPS URL, e.g. `https://legacy-bridge-demo.onrender.com`.

## 3. Connect your Cloudflare domain (optional, e.g. `quietdayventures`)

1. In Render → `legacy-bridge-demo` → **Settings** → **Custom Domains** → **Add Custom Domain**.
2. Enter your subdomain, e.g. `legacy-bridge.quietdayventures.com`.
3. In Cloudflare DNS for `quietdayventures`:
   - Add a `CNAME` record:
     - **Name:** `legacy-bridge`
     - **Target:** `<your-service>.onrender.com`
     - **Proxy status:** DNS only (grey cloud) during initial TLS verification; once Render issues the certificate you can keep it DNS only or switch to Proxied with SSL mode **Full (strict)**.
4. Back in Render, click **Verify**. TLS is provisioned automatically.
5. Optional: once the custom domain works, you can pin `BRIDGE_ALLOWED_HOSTS` in Render's Environment tab (e.g. `legacy-bridge.quietdayventures.com,legacy-bridge-demo.onrender.com`).

## 4. Verify the live deployment

Replace `<LIVE_URL>` with your Render or Cloudflare URL and run locally:

```bash
curl -fsS <LIVE_URL>/healthz
WALKTHROUGH_URL=<LIVE_URL> pnpm demo:walkthrough --public-demo
```

This checks `/healthz` (200), the landing page (`/`), both interactive examples (`purchasing` and `pay-data`) all the way through Generate → Guarded call → Audit chain intact → Reset, and verifies that `/login`, `/approvals`, `/audit`, `/projects`, `/assistant`, and `/design-system` all return `404`.

## 5. Free tier cold starts (optional keepalive)

Render Free instances spin down after 15 minutes of inactivity (~30–60 s cold start on the next visit). If you want the demo warm during judging (2026-12-16 to 2027-01-29), you can point a free Cloudflare Worker Cron Trigger (every 14 minutes) at `GET <LIVE_URL>/healthz`.

## 6. Teardown (after 2027-01-29)

In Render Dashboard → `legacy-bridge-demo` → **Settings** → **Delete Web Service**, and remove the Cloudflare `CNAME` record if added.
