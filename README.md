# HYPER AI PLATFORM: Full-Stack AI App Builder

**HYPER AI PLATFORM by HYPER TECHNOLOGIES is an AI-powered web and app-building platform you can self-host, customize, and scale.** Describe an app in a chat box, watch an AI agent build a real **full-stack Next.js application with its own database** in a live preview, edit it visually or in code, and publish it to a public URL with hosting, auth, file storage, and a custom domain. Built on open-source foundations with automated API key rotation and tiered free-to-pro access for zero infrastructure overhead.

- **Prompt-to-production workflow.** Prompt, preview, iterate, publish—a clean, intuitive workspace engineered for speed and clarity.
- **Better output for search and performance.** Every app is a server-rendered Next.js project with an integrated database, not a client-side React bundle, so what you ship is crawlable by Google and AI search engines from day one.
- **Zero-cost, scalable operations.** Powered by automated API key rotation, tiered free/pro key management, and bootstrapped deployment workflows designed to run seamlessly on free-tier cloud services or local hardware.

> HYPER AI PLATFORM is developed by **HYPER TECHNOLOGIES** and builds upon open-source AI app-builder foundations. It is an independent platform and is not affiliated with, endorsed by, or connected to Lovable Labs Incorporated. "Lovable" is a trademark of its owner, referenced here strictly for comparison.

<div align="center">

[![License: MIT](https://img.shields.io/badge/license-MIT-16a34a.svg)](LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=next.js)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node 20+](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)](.nvmrc)
[![Self-hosted](https://img.shields.io/badge/self--hosted-yes-1e3a8a)](#deploy-it-anywhere)
[![Tiered API Rotation](https://img.shields.io/badge/API%20Rotation-automated-2563eb)](#how-it-works)
[![HYPER TECHNOLOGIES](https://img.shields.io/badge/Built%20by-HYPER%20TECHNOLOGIES-0f172a)](https://github.com/hyper-technologies/hyper-ai-platform)

[Quick start](#quick-start-five-minutes) · [Comparison](#hyper-ai-platform-vs-lovable-vs-other-ai-app-builders) · [White-label & SaaS](#resell-it-white-label-it-or-embed-it-inside-your-own-saas) · [Better SEO](#better-seo-server-rendered-nextjs-with-the-database-built-in) · [Migrating from Lovable](#migrating-from-lovable) · [FAQ](#faq-hyper-ai-platform)

<br/>

<img src=".github/assets/hyper-ai-demo.gif" alt="Demo of HYPER AI PLATFORM: typing a prompt on the home page, naming the project, then entering the workspace with the AI chat on the left, live preview of the generated Next.js app on the right, code explorer, phone preview, and one-click Publish dialog" width="92%" />

<sub>Prompt on the home page, then the workspace: AI chat, live preview, code explorer, mobile view, and one-click publish.</sub>

</div>

---

## Contents

- [What is HYPER AI PLATFORM?](#what-is-hyper-ai-platform)
- [Why choose HYPER AI PLATFORM?](#why-choose-hyper-ai-platform)
- [What you get](#what-you-get)
- [Better SEO: server-rendered Next.js with the database built in](#better-seo-server-rendered-nextjs-with-the-database-built-in)
- [Resell it, white-label it, or embed it inside your own SaaS](#resell-it-white-label-it-or-embed-it-inside-your-own-saas)
- [HYPER AI PLATFORM vs Lovable vs other AI app builders](#hyper-ai-platform-vs-lovable-vs-other-ai-app-builders)
- [Quick start (five minutes)](#quick-start-five-minutes)
- [Environment variables](#environment-variables)
- [Deploy it anywhere](#deploy-it-anywhere)
- [Migrating from Lovable](#migrating-from-lovable)
- [How it works](#how-it-works)
- [Project layout](#project-layout)
- [FAQ](#faq-hyper-ai-platform)
- [Contributing](#contributing)
- [License and trademarks](#license-and-trademarks)

---

## What is HYPER AI PLATFORM?

**HYPER AI PLATFORM** is the flagship full-stack AI app builder from **HYPER TECHNOLOGIES**: you describe what you want in natural language, an AI coding agent writes the complete application, you watch it run in a live preview, refine it with follow-up prompts or visual click-to-edit controls, and publish it with one click.

What makes it a production-ready platform rather than a prototype:

- **It ships complete full-stack apps.** Each project is a full-stack Next.js codebase with an integrated database, authentication, file storage, secrets, HTTPS hosting, custom domains, and live logs—not a front-end mockup.
- **Full ownership and transparency.** The home page, workspace, AI chat, visual editor, Monaco code editor, database browser, publish flow, and version history are completely customizable under your own stack.
- **Automated API key rotation & tiered access.** Built-in free-to-pro key management and automated key rotation keep foundation model access resilient and cost-efficient with zero infrastructure overhead.
- **Engineered to run lean.** Optimized for free-tier cloud deployments and lightweight local hardware without requiring expensive external compute clusters.

**Closed-source hosted builders**, by comparison, lock you into per-message subscriptions, prevent self-hosting, restrict UI customization, and block you from offering the platform under your own brand.

---

## Why choose HYPER AI PLATFORM?

Traditional AI app builders made "type a sentence, get an app" accessible, but introduced major trade-offs that HYPER AI PLATFORM eliminates:

| The closed-platform trade-off | What HYPER AI PLATFORM does instead |
| --- | --- |
| You rent the builder, priced per message, inside someone else's walled garden. | Full codebase ownership with tiered free-to-pro access and automated API key rotation. |
| No self-hosted or local-friendly option exists. | Runs anywhere Next.js runs: Vercel, Cloudflare, Docker, Railway, Render, Fly.io, or your own PC. |
| You cannot modify the chat, visual editor, theme, or publish flow. | Every screen is editable source code styled with the HYPER TECHNOLOGIES midnight navy & cobalt blue design system. |
| You cannot offer the builder to your own users or enterprise clients. | Multi-tenant and white-label ready by design—deploy as a standalone SaaS or embed inside existing products. |
| Generated apps are client-rendered React SPAs by default. | Generated apps are server-rendered Next.js with an integrated database for superior SEO and AI search visibility. |

---

## What you get

Everything below works out of the box with unified server-side key management—no juggling five separate vendor dashboards.

| Area | What HYPER AI PLATFORM does |
| --- | --- |
| **Prompt to app** | Describe the app in plain language. The AI agent writes a complete Next.js project and iterates continuously from follow-up messages. |
| **Live preview** | The running app updates in real time as the agent builds. Includes desktop/mobile viewports, route picker, refresh, and open-in-new-tab controls. |
| **Visual editing** | Click any element in the preview to edit text, typography, spacing, colors, or images. Changes are written directly back to the exact source file and line. |
| **Code editor** | Built-in Monaco (VS Code) editor over every generated file. Edit, save, rebuild, done. |
| **Integrated database** | Each app includes its own SQL database (dev and live environments) with zero manual setup. Browse and edit rows, run SQL or natural-language queries, inspect schemas/migrations, and manage backups from **More → Database**. |
| **Everything in More** | Centralized workspace controls: database explorer, site analytics, usage and quota limits, project API keys and `.env`, scheduled jobs, secrets, mobile app builds (Android/iOS), Stripe payments, custom domains, logs, and project settings (agent instructions, MCP servers, live address, pause). |
| **Auth and storage** | Generated apps support user accounts, roles, sessions, and file uploads without manual provisioning. |
| **One-click publish** | Deploy to a public HTTPS URL in minutes with live build progress and deployment logs. |
| **Custom domains** | Connect custom domains with guided DNS configuration, automatic SSL certificates, live status tracking, and automatic `301` HTTPS redirects. |
| **GitHub sync** | Connect any GitHub repository for seamless two-way push and pull synchronization. |
| **Figma import** | Paste a Figma frame link and let the AI agent translate the design directly into production code. |
| **Secrets manager** | Manage per-project environment variables securely from the workspace UI. |
| **Version history** | Every agent run creates a restorable checkpoint with a full diff viewer. Roll back in one click. |
| **Real-time logs** | Searchable development and production logs directly inside the workspace. |
| **Export, import, duplicate** | Package any project, restore from snapshots, or clone templates instantly. |
| **Rich attachments** | Attach screenshots, images, PDFs, and SVGs (up to 8 MB each), or paste directly with `⌘/Ctrl + V`. |
| **Smart model routing & key rotation** | Choose the model, reasoning effort, and fast mode per prompt—backed by automated API key rotation across free and pro tiers. |
| **Multi-tenant isolation** | Every project is isolated per user or workspace, ready for your own auth and billing layer. |

---

## Better SEO: server-rendered Next.js with the database built in

Most AI app builders generate a client-rendered single-page React app: an empty HTML shell plus a JavaScript bundle that renders in the browser. That works for internal dashboards, but hurts organic discovery.

**HYPER AI PLATFORM generates full-stack Next.js projects.** In practice, that means:

- **Server-rendered HTML.** Google, Bing, and AI crawlers receive complete HTML immediately, not an empty shell waiting for client-side JavaScript.
- **Per-page metadata.** Titles, descriptions, Open Graph cards, canonical URLs, sitemaps, and `robots.txt` rules are built into every generated app.
- **High Core Web Vitals by default.** Streaming, automatic code splitting, image optimization, and server caching come standard.
- **Database-backed dynamic routes.** Listings, user profiles, blogs, and product pages render on the server directly from the integrated database so every record is an indexable URL.
- **Unified full-stack codebase.** Frontend UI, API routes, server actions, auth, and file storage live in one clean repository ready to export to GitHub and deploy anywhere.

---

## Resell it, white-label it, or embed it inside your own SaaS

HYPER AI PLATFORM is built to scale from solo builders to agencies and SaaS teams:

1. **Run your own branded AI app builder.** Connect your auth provider (Supabase, Clerk, Better Auth, or custom auth) and billing (Stripe credit packs or tiered free-to-pro plans). Every workspace and project belongs strictly to the user who created it.
2. **Embed AI app creation inside an existing product.** Deploy on a subdomain behind your existing login or connect through the server-side proxy routes so customers can spin up apps directly inside your ecosystem.
3. **Accelerate agency and client delivery.** Build full-stack web apps under the HYPER TECHNOLOGIES workflow, sync to client GitHub repos, or host directly on their custom domains.

> **Security check before going public:** Review `src/app/api/vcaas/_shared.ts` before exposing a public deployment. Configure your authentication and project-ownership checks there so only authorized users can access projects or consume API quotas.

---

## HYPER AI PLATFORM vs Lovable vs other AI app builders

| Feature | **HYPER AI PLATFORM** | Lovable | dyad | bolt.diy |
| --- | :---: | :---: | :---: | :---: |
| Self-hostable builder UI | Yes | No | Local only | Yes |
| Tiered free/pro API key rotation | Yes | No | Manual | Manual |
| Hosting, database & auth included | Yes | Yes | Bring your own | Bring your own |
| Generated app output | Server-rendered full-stack Next.js | Client-rendered React + Supabase | Template-dependent | Template-dependent |
| Integrated database browser | Yes | Via Supabase | No | No |
| Visual click-to-edit | Yes | Yes | Partial | No |
| Custom domains from builder | Yes | Yes | No | No |
| GitHub two-way sync | Yes | Yes | Manual | Manual |
| Custom branding & multi-tenant SaaS | Yes | No | No | Possible |
| Zero-infrastructure bootstrapped setup | Yes | No | Local | Manual |

---

## Quick start (five minutes)

Requirements: [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone [https://github.com/hyper-technologies/hyper-ai-platform.git](https://github.com/hyper-technologies/hyper-ai-platform.git)
cd hyper-ai-platform
npm install
cp .env.example .env.local
```

Open `.env.local` and configure your API keys:

```bash
HYPER_API_KEYS=key_1,key_2,key_3
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Start the development server:

```bash
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000), describe the app you want to build, and press **Enter** (`Shift + Enter` adds a line break).

---

## Environment variables

| Variable | Required | Purpose |
| --- | :---: | --- |
| `HYPER_API_KEYS` | Yes | Comma-separated pool of server-side API keys used by the automated key rotation manager. Read on the server only—never exposed to the browser. |
| `HYPER_API_TIER` | No | Active tier mode (`free` or `pro`). Controls rate-limiting and fallback rotation behavior. Defaults to `free`. |
| `HYPER_BACKEND_API_URL` | No | Upstream builder engine endpoint. Defaults to the configured HYPER AI engine host. |
| `NEXT_PUBLIC_APP_URL` | No | Public URL of your deployment, used for CSP/CORS allow-listing and
