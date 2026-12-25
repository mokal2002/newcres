# Crescent Phase E3 — Staging Validation Report

**Repository:** `https://github.com/mokal2002/newcres`  
**Branch:** `main`  
**Date:** 2026-12-26

---

## 1. Validation Classification Matrix

| Check | Classification | Evidence |
|---|---|---|
| **Dockerfile & Standalone + Worker Build** | **VERIFIED** | `docker build -t crescent-e3-prod:test .` succeeded (`node:22-alpine`, `nextjs:nodejs` non-root user, `dist-worker` included) |
| **Docker Compose Environment Pass-Throughs** | **VERIFIED** | Updated `docker-compose.yml` to pass `RAZORPAY_*`, `SMTP_*`, `EMAIL_FROM`, `RESET_TOKEN_TTL_MINUTES`, and `LOG_LEVEL` |
| **Fresh DB Migration (`prisma migrate deploy`)** | **VERIFIED** | All 8 migrations (`0000_init`–`0007_customer_saved_addresses`) applied cleanly to disposable `crescent_e3_db` |
| **`/api/health` & Worker Heartbeat** | **VERIFIED** | `HEALTH={"status":"ok","database":"connected"}`, `WORKER_HEARTBEAT=HEALTHY` |
| **Persistent Uploads Across Container Recreation** | **VERIFIED** | After `docker rm -f crescent-e3-app` and recreate with `crescent_e3_uploads:/app/storage`: `pub=200`, `priv_unauth=401`, `priv_owner=200` |
| **Session Revocation in Production Container** | **VERIFIED** | `POST /api/auth/logout` -> `GET /api/auth/me` returned `401` |
| **Worker Outbox Recovery After Stop/Restart** | **VERIFIED** | `WEB_WHILE_WORKER_STOPPED=200`; after worker restart, `WORKER_RECOVERED_NOTIFS=1` |
| **Disposable Resource Cleanup** | **VERIFIED** | All disposable containers, volume, network, and test image removed; local `truelysell` DB untouched |
| **Live Hosting / Razorpay / SMTP / SMS** | **BLOCKED (Owner & Hosting Pending)** | No hosting provider selected; live Razorpay, SMTP, and SMS credentials intentionally unconfigured |
| **Business Rules Sign-Off** | **REQUIRES OWNER DECISION** | See `docs/CRESCENT_PILOT_DECISION_REGISTER.md` |

---

## 2. Static, Build & CI Checks

- `npx prisma migrate status`: 8 migrations applied, schema up to date.
- `npx prisma generate`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run worker:build`: all passed after final edits.
- GitHub Actions `Crescent CI` (`Batch 0`–`Batch 6` + `Playwright`) verified green on `origin/main`.
