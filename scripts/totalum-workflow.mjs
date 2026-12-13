#!/usr/bin/env node
/**
 * Standalone Totalum VCaaS API workflow script.
 * Implements the full lifecycle from https://www.totalum.app/totalum-api.md:
 *   POST /projects/launch
 *   -> poll GET /projects/:projectId/agent/status (+ /agent/progress)
 *   -> GET /projects/:projectId (read temporalDevelopmentProjectUrl)
 *   -> optional follow-up POST /projects/:projectId/agent/start
 *   -> optional POST /projects/:projectId/deployments/deploy -> poll /deployments/status
 *
 * Usage:
 *   node scripts/totalum-workflow.mjs --project my-app --prompt "Build a SaaS waitlist"
 *   node scripts/totalum-workflow.mjs --project my-app --prompt "..." --follow-up "Add pricing" --deploy
 *   node scripts/totalum-workflow.mjs --dry-run --project demo-app --prompt "Build a landing page"
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const POLL_INTERVAL_MS = 12_000;

function loadEnvLocalKey() {
  if (process.env.TOTALUM_VCAAS_API_KEY) return process.env.TOTALUM_VCAAS_API_KEY.trim();
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return "";
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === "TOTALUM_VCAAS_API_KEY") {
      return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

export function parseCliArgs(argv) {
  const opts = {
    projectId: "",
    prompt: "",
    followUp: "",
    label: "",
    tier: "auto",
    deploy: false,
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--deploy") opts.deploy = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--project" && argv[i + 1]) opts.projectId = argv[++i];
    else if (arg === "--prompt" && argv[i + 1]) opts.prompt = argv[++i];
    else if (arg === "--follow-up" && argv[i + 1]) opts.followUp = argv[++i];
    else if (arg === "--label" && argv[i + 1]) opts.label = argv[++i];
    else if (arg === "--tier" && argv[i + 1]) opts.tier = argv[++i];
  }
  return opts;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function apiCall(baseUrl, apiKey, apiPath, init = {}, retries = 2) {
  const url = `${baseUrl}/api/v1/vcaas${apiPath}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      "api-key": apiKey,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });

  if ((res.status === 429 || res.status === 503) && retries > 0) {
    const retryAfterSec = Math.max(2, Number(res.headers.get("retry-after") || 5));
    console.log(`Received ${res.status}; retrying after ${retryAfterSec}s...`);
    await sleep(retryAfterSec * 1000);
    return apiCall(baseUrl, apiKey, apiPath, init, retries - 1);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.errors) {
    const code = json?.errors?.errorCode || `HTTP_${res.status}`;
    const msg = json?.errors?.errorMessage || json?.error || json?.message || `Request failed (${res.status})`;
    const err = new Error(`[${code}] ${msg}`);
    err.code = code;
    err.details = json?.errors?.errorDetails;
    throw err;
  }
  return json.data;
}

async function waitForAgentDone(baseUrl, apiKey, projectId) {
  const seenMsgIds = new Set();
  while (true) {
    const [statusData, progressData] = await Promise.all([
      apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(projectId)}/agent/status`),
      apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(projectId)}/agent/progress`).catch(() => null),
    ]);

    for (const msg of statusData.realtimeConversation || []) {
      const msgKey = msg.id || `${msg.createdAt}:${msg.message?.slice(0, 40)}`;
      if (seenMsgIds.has(msgKey)) continue;
      seenMsgIds.add(msgKey);
      console.log(`[${msg.author}:${msg.messageType}] ${msg.message}`);
    }

    if (progressData?.stage) {
      console.log(`  stage=${progressData.stage} turns=${progressData.turns ?? 0} edits=${progressData.counts?.edits ?? 0}`);
    }

    if (statusData.status === "done") {
      return statusData;
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

async function waitForDeploy(baseUrl, apiKey, projectId) {
  while (true) {
    const dep = await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(projectId)}/deployments/status`);
    console.log(`Deploy status=${dep.status} step=${dep.step ?? "-"}`);
    if (dep.status === "success") return dep;
    if (dep.status === "error") {
      throw new Error(`Deployment failed: ${dep.errorDetails?.title || dep.errorDetails?.message || "unknown error"}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.projectId || !opts.prompt) {
    console.log(
      [
        "Usage: node scripts/totalum-workflow.mjs --project <slug> --prompt <text> [options]",
        "",
        "Options:",
        "  --project <slug>     Preferred project id (4-35 lowercase chars/digits/hyphens)",
        "  --prompt <text>      First prompt to launch the app",
        "  --follow-up <text>   Optional second prompt after initial build completes",
        "  --label <name>       Optional display label",
        "  --tier <tier>        auto | cheap | normal | expensive (default: auto)",
        "  --deploy             Publish to production after prompts finish",
        "  --dry-run            Print the planned Totalum API payloads without calling the API",
      ].join("\n")
    );
    process.exitCode = opts.help ? 0 : 1;
    return;
  }

  const baseUrl = (process.env.TOTALUM_API_URL || "https://builder-api.totalum.app").replace(/\/+$/, "");
  const launchBody = {
    projectId: opts.projectId,
    prompt: opts.prompt,
    tier: opts.tier,
    engineVersion: "v2",
    ...(opts.label ? { label: opts.label } : {}),
  };

  if (opts.dryRun) {
    console.log("Dry-run Totalum API sequence:");
    console.log("1. POST", `${baseUrl}/api/v1/vcaas/projects/launch`, JSON.stringify(launchBody));
    console.log("2. Poll GET /api/v1/vcaas/projects/:projectId/agent/status & /agent/progress every 12s");
    console.log("3. GET /api/v1/vcaas/projects/:projectId -> read temporalDevelopmentProjectUrl");
    if (opts.followUp) {
      console.log("4. POST /api/v1/vcaas/projects/:projectId/agent/start", JSON.stringify({ prompt: opts.followUp, tier: opts.tier }));
    }
    if (opts.deploy) {
      console.log("5. POST /api/v1/vcaas/projects/:projectId/deployments/deploy -> poll /deployments/status");
    }
    return;
  }

  const apiKey = loadEnvLocalKey();
  if (!apiKey) {
    throw new Error("TOTALUM_VCAAS_API_KEY is not set in environment or .env.local");
  }

  console.log(`Launching project "${opts.projectId}"...`);
  const launched = await apiCall(baseUrl, apiKey, "/projects/launch", {
    method: "POST",
    body: JSON.stringify(launchBody),
  });

  // Always use the projectId returned by Totalum (a taken slug receives a suffix).
  const actualProjectId = launched.projectId;
  console.log(`Created project: ${actualProjectId}`);
  if (!launched.agent?.started) {
    console.log("Launch created project without starting agent; calling /agent/start...");
    await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}/agent/start`, {
      method: "POST",
      body: JSON.stringify({ prompt: opts.prompt, tier: opts.tier }),
    });
  }

  await waitForAgentDone(baseUrl, apiKey, actualProjectId);
  let detail = await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}`);
  console.log(`Preview URL: ${detail.temporalDevelopmentProjectUrl}`);

  if (opts.followUp) {
    console.log(`Sending follow-up prompt...`);
    await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}/agent/start`, {
      method: "POST",
      body: JSON.stringify({ prompt: opts.followUp, tier: opts.tier }),
    });
    await waitForAgentDone(baseUrl, apiKey, actualProjectId);
    detail = await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}`);
    console.log(`Updated Preview URL: ${detail.temporalDevelopmentProjectUrl}`);
  }

  if (opts.deploy) {
    console.log("Deploying to production...");
    await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}/deployments/deploy`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    await waitForDeploy(baseUrl, apiKey, actualProjectId);
    detail = await apiCall(baseUrl, apiKey, `/projects/${encodeURIComponent(actualProjectId)}`);
    console.log(`Live URL: https://${detail.productionProjectUrl}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Error:", err.message);
    process.exitCode = 1;
  });
}
