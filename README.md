# HYPER AI PLATFORM: Full-Stack AI App Builder

**HYPER AI PLATFORM by HYPER TECHNOLOGIES is an AI-powered web and app-building platform you can self-host, customize, and scale.** Describe an app in a chat box, watch an AI agent build a complete **full-stack Next.js application with its own database** in a live preview, collaborate with teammates in real time, audit security across every project, and publish to a public or workspace-gated URL with hosting, auth, file storage, and custom domains.

- **Prompt-to-production workflow.** Prompt, plan, iterate, preview, and publish—engineered for speed and clarity.
- **Better output for search and performance.** Every app can ship as a full-stack Next.js project with database integration, SEO metadata, and clean routes.
- **Enterprise-grade governance & billing.** Built with Better Auth, Drizzle ORM, Upstash rate limiting, automated multi-provider AI key failover, SAML SSO, SCIM provisioning, and automated monthly credit rollovers.

> HYPER AI PLATFORM is developed by **HYPER TECHNOLOGIES** and is not affiliated with, endorsed by, or connected to Lovable Labs Incorporated. "Lovable" is a trademark of its owner, referenced here strictly for feature comparison.

<div align="center">

[![Proprietary License](https://img.shields.io/badge/license-Proprietary-16a34a.svg)](LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=next.js)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node 20+](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)](.nvmrc)
[![Self-hosted](https://img.shields.io/badge/self--hosted-yes-1e3a8a)](#deploy-it-anywhere)
[![Tiered API Rotation](https://img.shields.io/badge/API%20Rotation-automated-2563eb)](#environment-variables)
[![HYPER TECHNOLOGIES](https://img.shields.io/badge/Built%20by-HYPER%20TECHNOLOGIES-0f172a)](https://github.com/SIVABALAJISleo/HYPER-AI-PLATFORM)

[Quick start](#quick-start-five-minutes) · [Core Capabilities](#what-you-get) · [Enterprise Security & SSO](#enterprise-security-sso-scim--billing) · [Comparison](#hyper-ai-platform-vs-other-ai-app-builders) · [Environment variables](#environment-variables)

<br/>

<img src=".github/assets/hyper-ai-demo.gif" alt="Demo of HYPER AI PLATFORM: typing a prompt on the home page, naming the project, then entering the workspace with Plan mode, AI chat, live preview, Monaco code explorer with multi-cursors, security center, and one-click Publish" width="92%" />

<sub>Prompt on the home page, then the workspace: Build/Plan/Chat modes, live preview, multiplayer Monaco code editor, Security Center, and one-click publish.</sub>

</div>

---

## What You Get

| Area | What HYPER AI PLATFORM Does |
| --- | --- |
| **Build, Plan & Chat Modes** | Switch between **Build** (writes code), **Chat** (read-only codebase Q&A, 0 credits), and **Plan** (structured Markdown architectural review before coding). |
| **Interactive Plan Review Polish** | Highlight individual paragraphs inside any generated plan to leave targeted revision comments, edit paragraphs inline, flip between saved plan versions with **Undo / Redo**, and click **Revise Plan** or **Approve & Build**. |
| **One-Click "Try to Fix" Loop** | Captures iframe runtime errors (`window.onerror`, `unhandledrejection`, Next.js overlays) and server log failures cleanly with an instant **Try to Fix** repair button (capped auto-retries). |
| **Pre-Publish Security Scanner** | Runs static analysis inside Publish & **More → Security** for hardcoded secrets, `NEXT_PUBLIC_` secret leaks, unauthenticated API mutations, raw SQL interpolation, XSS sinks, missing secrets, and **Enterprise PII exposure**, with **Fix with AI** prompts. |
| **Enterprise Security Insights (`/security`)** | Org-wide Security Insights console with **cross-project review priority** (`critical` to `low`), **scheduled weekly/monthly deep scans**, **Security Memory** (org exceptions & remediation rules), PII audits, and **paid AI penetration testing (5 credits)**. |
| **Interactive Showcase Remixing (`/showcase`)** | Browse published projects and 100+ curated templates with one-click **Remix in HYPER** workspace cloning (`isPublic`, `remixCount`, category tagging). |
| **Team Workspaces & Roles** | Shared workspaces (`owner`, `admin`, `editor`, `viewer`) via `/api/workspaces` and `/api/workspaces/invites` with role-enforced project isolation. |
| **Simultaneous Multiplayer Cursors** | Real-time collaborator carets, text selections, inline name tags inside Monaco `CodePanel`, file-tree active indicators, and live draft syncing via `/api/projects/[projectId]/presence` and `BroadcastChannel`. |
| **Visual Click-to-Edit** | Click elements in the preview iframe to inspect and edit text, typography, spacing, colors, and images directly in the underlying JSX/TSX source files. |
| **Multi-Provider AI Key Rotation** | Automatically rotates across multiple keys and providers (`Gemini`, `Groq`, `OpenRouter`, `Mistral`, `OpenAI`, `Anthropic`, or upstream VCaaS) on rate limits or expired keys. |
| **SAML 2.0 SSO & SCIM 2.0** | Configure corporate domain SAML 2.0 SSO (`/login` → *Continue with Enterprise SAML SSO*), rotate SHA-256 SCIM bearer tokens, and provision/deprovision workspace users via `/api/scim/v2/Users`. |
| **Workspace-Only Internal Gates** | Restrict projects or entire workspaces to signed-in workspace members only (`internalPublishOnly` / `visibility: "workspace"`), automatically blocking public Showcase exposure. |
| **Automated Monthly Credit Rollovers** | Paid plans (`Pro`, `Business`, `Enterprise`) carry unused monthly balances forward (up to 2× monthly allowance) automatically on cycle renewal and via `/api/billing/rollover`. |

---

## Enterprise Security, SSO, SCIM & Billing

1. **Org-Wide Security Governance (`/security`):**
   - Prioritize remediation across all workspace projects, run scheduled weekly/monthly deep + Enterprise PII sweeps, record org-level accepted-risk/remediated rules in **Security Memory**, and dispatch paid 5-credit AI penetration tests.
2. **Identity & Provisioning (`/api/enterprise/sso`, `/api/scim/v2/Users`):**
   - Workspace owners/admins configure SAML 2.0 SSO per verified email domain and issue SCIM 2.0 Bearer tokens (stored as SHA-256 hashes) compatible with Okta and Microsoft Entra ID.
3. **Publishing Controls (`PublishedModal` & `/api/showcase`):**
   - Toggle projects between **Workspace-Only Internal Gate** and public access, or enforce `internalPublishOnly` workspace-wide so unpublished/internal tools never appear on `/showcase`.
4. **Stripe Checkout, Webhooks & Credit Rollovers:**
   - `/api/billing/checkout` and `/api/billing/webhook` verify Stripe HMAC signatures (`STRIPE_WEBHOOK_SECRET` mandatory), protect against replays, deduplicate Stripe events in `credit_ledger`, and activate paid plans with automated monthly credit rollovers (`applyMonthlyCreditRolloverIfDue` + `/api/billing/rollover`).

---

## HYPER AI PLATFORM vs Other AI App Builders

| Feature | **HYPER AI PLATFORM** | SaaS Builders | Bolt / Dyad CLI |
| --- | :---: | :---: | :---: |
| Self-hostable Next.js codebase | Yes | No | Partial |
| Build / Plan / Chat modes + paragraph review & undo/redo | Yes | Yes | Manual |
| One-click runtime "Try to Fix" loop | Yes | Yes | Manual |
| Multi-provider AI key auto-failover | Yes | No | Manual |
| Pre-publish Security Scanner + Org Insights console | Yes | Business+ | No |
| Interactive Showcase & 100+ remixable templates | Yes | Yes | No |
| Team workspaces + multiplayer Monaco cursors | Yes | Business+ | No |
| SAML 2.0 SSO, SCIM 2.0 & internal publish gates | Yes | Enterprise | No |

---

## Quick Start (Five Minutes)

Requirements: [Node.js](https://nodejs.org) 20+ and PostgreSQL (`DATABASE_URL`).

```bash
git clone https://github.com/SIVABALAJISleo/HYPER-AI-PLATFORM.git
cd HYPER-AI-PLATFORM
npm install
cp .env.example .env.local
```

Configure `DATABASE_URL`, `BETTER_AUTH_SECRET`, and at least one AI provider key (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`, or `TOTALUM_VCAAS_API_KEY`) inside `.env.local`.

Push the PostgreSQL schema and start development:

```bash
npm run db:push
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000). To inspect Org Security Insights or Enterprise SSO/SCIM, open [http://localhost:3000/security](http://localhost:3000/security).

---

## Validation & Maintenance Scripts

```bash
npm test            # Run all unit test suites (local AI, parity, security, credits, limits)
npm run typecheck   # Strict TypeScript verification
npm run lint        # ESLint across src/
npm run build       # Production Next.js build
npm run db:generate # Generate Drizzle SQL migrations after schema edits
npm run db:push     # Push schema to PostgreSQL
npm run db:seed     # Seed admin user via ADMIN_SEED_* env vars
```

---

## Environment Variables

| Variable | Required | Purpose |
| --- | :---: | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string for Better Auth, workspaces, credits, presence, and enterprise governance tables. |
| `BETTER_AUTH_SECRET` | Yes | High-entropy server secret (`openssl rand -base64 32`) used to sign auth sessions and tokens. |
| `BETTER_AUTH_URL` / `NEXT_PUBLIC_APP_URL` | Yes | Canonical URL of your deployment for auth callbacks, CSP, and CORS allow-listing. |
| `AI_PROVIDER` | No | Local AI provider selector (`auto`, `gemini`, `openai`, `anthropic`, `groq`, `openrouter`, `mistral`). |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `MISTRAL_API_KEY` | Yes* | Comma-separated API keys for the built-in multi-provider generator with automatic failover (*or use `TOTALUM_VCAAS_API_KEY`). |
| `TOTALUM_VCAAS_API_KEY` | Optional | Server-side Totalum VCaaS builder API key when delegating builds upstream. |
| `TOTALUM_API_URL` | Optional | Optional override for upstream builder API host. |
| `RESEND_API_KEY` / `EMAIL_FROM` | Optional | Email verification links and team workspace invite delivery. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Recommended | Distributed Upstash sliding-window rate limiting across serverless instances. |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Optional | Stripe Checkout sessions and signed webhook credit/plan fulfillment. |
| `CRON_SECRET` | Optional | Bearer secret authenticating scheduled calls to `POST /api/billing/rollover`. |
| `FREE_CREDITS_ALLOWANCE` | No | Starter credits granted to verified accounts (default `5`). |
| `ADMIN_EMAILS` | Optional | Comma-separated emails automatically assigned `admin` role. |
| `ENABLE_STRICT_BOTID` | No | Enables strict Vercel BotID blocking on mutating routes (`true`/`false`). |

---

## Deploy It Anywhere

1. Push your repository to GitHub (`SIVABALAJISleo/HYPER-AI-PLATFORM`).
2. Import the repository in **Vercel** (or any Node 20+ Docker/container host).
3. Configure the environment variables above in Project Settings (`Settings → Environment Variables`) and link your PostgreSQL + Upstash Redis databases.
4. Run `npm run db:push` (and optionally schedule a monthly/daily HTTP cron to `POST /api/billing/rollover` with `Authorization: Bearer <CRON_SECRET>`).
