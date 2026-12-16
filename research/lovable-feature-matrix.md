# HYPER AI PLATFORM — Clean-Room Lovable Feature Matrix & Gap Analysis

> **Scope & Clean-Room Notice:** This document separates **Observed Facts** (user-visible UI/UX behavior), **Technical Inferences**, and **Unknowns** (inaccessible backend internals). No proprietary source code, assets, credentials, or tokens are included.

---

## 1. Project Creation from a Natural-Language Prompt
- **Observed Facts:** User enters a natural-language prompt on the dashboard/home composer, optionally selects a mode or attachment, and submits. UI transitions to `/project/[projectId]` with a split chat + preview layout.
- **Technical Inferences:** Client generates or receives a `projectId`, persists initial prompt state, and triggers an async build/generation job.
- **Unknowns:** Internal queue scheduling and sandbox warm-pool allocation.
- **Acceptance Criteria:** Submitting a prompt creates a project record, navigates to `/project/[projectId]`, and streams initial build progress within <2s.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/app/page.tsx`, `src/app/project/[projectId]/page.tsx`, `src/lib/local-ai/engine.ts`.
  - **Gap / Files:** Ensure standalone `local-ai` project creation works with zero Totalum dependency.

## 2. Plan, Chat, and Build Workflows
- **Observed Facts:** Mode selector switches between **Chat** (read-only Q&A), **Plan** (structured architectural plan with approval card), and **Build** (executes file edits).
- **Technical Inferences:** Mode flag alters system prompt constraints and whether file-mutation tools are enabled.
- **Unknowns:** Internal prompt-routing thresholds.
- **Acceptance Criteria:** Chat mode never mutates files; Plan mode renders an approvable plan card; Build mode executes approved steps.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/ChatPanel.tsx`, `src/components/workspace/PlanReviewCard.tsx`, `src/lib/plan-review.ts`.
  - **Gap / Files:** `src/lib/local-ai/engine.ts` (`runAutoRepairLoop` + mode enforcement).

## 3. AI-Generated Code and File Modifications
- **Observed Facts:** Agent streams file-by-file progress (`create`, `edit`, `delete`) and updates the workspace file tree and preview.
- **Technical Inferences:** Structured JSON or search-replace diff hunks are applied to a virtual/project filesystem.
- **Unknowns:** Exact AST/diff retry heuristics on the server.
- **Acceptance Criteria:** Multi-file edits apply cleanly without corrupting unrelated code; missing npm imports are added to `package.json`.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/lib/local-ai/context-graph.ts`, `src/lib/local-ai/patch-applier.ts`, `src/lib/sandbox/virtual-fs.ts`, `src/lib/sandbox/npm-resolver.ts`.

## 4. Live Application Preview and Refresh
- **Observed Facts:** Right-hand pane renders the running app inside an isolated `<iframe>` with Desktop/Tablet/Mobile toggles, route bar, and refresh button.
- **Technical Inferences:** Client-side or remote bundler compiles TSX/CSS and reloads the iframe.
- **Unknowns:** Remote preview container lifecycle.
- **Acceptance Criteria:** Standalone mode compiles React/TS/Tailwind via `esbuild-wasm` in-browser (`srcDoc`) with <500ms incremental rebuilds.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/PreviewPanel.tsx`, `src/lib/sandbox/esbuild-runtime.ts`, `src/lib/sandbox/esbuild-worker.ts`.

## 5. Visual Element Selection and Editing
- **Observed Facts:** Toggling Visual Edit mode lets users hover/click elements in the preview to edit text, spacing, colors, and layout directly.
- **Technical Inferences:** Injected iframe script maps DOM nodes to source file/line (`data-hyper-loc`) and mutates JSX/Tailwind classes.
- **Unknowns:** Proprietary visual-to-AST mapping heuristics.
- **Acceptance Criteria:** Clicking an element updates real JSX/Tailwind source and triggers a clean recompile.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/visual-editor/VisualEditorPanel.tsx`, `use-visual-editor.ts`, `src/lib/visual-edit-match.ts`, `src/lib/visual-edit-source.ts`, `src/lib/sandbox/iframe-bridge.ts`.

## 6. Code Editor, File Tree, and Change History
- **Observed Facts:** Code tab provides a file explorer, Monaco editor, diff viewer, and version checkpoints with rollback.
- **Technical Inferences:** File tree reads from project snapshot store; Yjs CRDTs enable multi-tab/multi-user sync.
- **Unknowns:** Server-side snapshot retention limits.
- **Acceptance Criteria:** Editing a file updates preview; concurrent edits converge via `yjs`; checkpoints roll back cleanly.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/CodePanel.tsx`, `src/components/workspace/DiffViewer.tsx`, `src/lib/collab/yjs-provider.ts`, `src/lib/local-first/idb-store.ts`.

## 7. Error Detection and Automatic Repair
- **Observed Facts:** Compile/runtime errors surface in a banner and Logs panel with a one-click **Fix with AI** / **Try to Fix** button.
- **Technical Inferences:** `window.onerror`, `unhandledrejection`, and bundler errors are forwarded via `postMessage` and fed back into the AI prompt.
- **Unknowns:** Maximum internal retry budget.
- **Acceptance Criteria:** Error telemetry captures stack + file/line; clicking Fix with AI runs `runAutoRepairLoop` (capped at 3–5 attempts).
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/lib/sandbox/iframe-bridge.ts`, `src/components/workspace/LogsPanel.tsx` (`subscribePreviewTelemetry`), `src/lib/local-ai/engine.ts` (`runAutoRepairLoop`).

## 8. Browser-Based Application Testing
- **Observed Facts:** Automated post-build checks verify non-empty DOM (no blank screen), console errors, and network status.
- **Technical Inferences:** Lightweight smoke script runs inside the preview iframe after load.
- **Unknowns:** Headless Playwright fleet orchestration.
- **Acceptance Criteria:** Post-render smoke check reports `blankScreen`, `horizontalOverflow`, console errors, and `fetch` failures.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/lib/sandbox/iframe-bridge.ts`, `src/lib/sandbox/pglite-runtime.ts`, `src/lib/sandbox/edge-api-runner.ts`.

## 9. GitHub Connection, Export, and Synchronisation
- **Observed Facts:** Users connect GitHub, create/import repos, push commits, open PRs, and sync incoming changes.
- **Technical Inferences:** GitHub OAuth + Octokit APIs + HMAC-verified push webhooks.
- **Unknowns:** Internal conflict-resolution UI state machine.
- **Acceptance Criteria:** Direct `octokit` sync, `.github/workflows/hyper-ci.yml` scaffolding, and HMAC-verified `/api/github/webhook`.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/GithubModal.tsx`, `src/lib/github/direct-sync.ts`, `src/lib/github/actions-scaffold.ts`, `src/app/api/github/sync/route.ts`, `src/app/api/github/webhook/route.ts`.

## 10. Publishing and Deployment
- **Observed Facts:** One-click Publish deploys the app to a live URL, supports custom domains/SSL, and tracks deployment history/rollbacks.
- **Technical Inferences:** Static/worker bundle upload + managed or BYO-Cloud DNS/SSL provisioning.
- **Unknowns:** Internal edge-routing control plane.
- **Acceptance Criteria:** Mode A (User BYO Cloudflare Pages + Neon + R2) and Mode B (Workers for Platforms) both deploy cleanly and record history.
- **HYPER Codebase Comparison:**
  - **Reusable:** `src/components/workspace/DeployControl.tsx`, `src/app/api/deploy/[projectId]/route.ts`, `src/lib/deploy/cloudflare-pages.ts`, `src/lib/deploy/workers-for-platforms.ts`, `src/lib/deploy/neon-provisioner.ts`, `src/lib/runtime-mode.ts`.
