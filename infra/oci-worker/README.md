# Optional Self-Hosted OCI Always Free Worker

Companion stack for Oracle Cloud Always Free (Arm64, 12 GB RAM, 200 GB storage) when offloading heavy SSR builds, Playwright E2E, or enterprise IdP/KMS/SIEM sandboxes.

## Quick Start
```bash
docker compose up -d
```
Configure `HYPER_WORKER_URL` and `HYPER_WORKER_SECRET` in your Vercel/Next.js `.env`.
