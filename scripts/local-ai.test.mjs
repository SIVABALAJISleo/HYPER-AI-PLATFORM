// Unit tests for local multi-provider AI helpers and URL handling — `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

function loadTsModule(relPath, stubs = {}) {
  const abs = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", relPath);
  const source = readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  let rewritten = outputText;
  for (const [spec, url] of Object.entries(stubs)) {
    rewritten = rewritten.replaceAll(`"${spec}"`, `"${url}"`).replaceAll(`'${spec}'`, `'${url}'`);
  }
  return import("data:text/javascript," + encodeURIComponent(rewritten));
}

function toDataUrl(relPath, stubs = {}) {
  const abs = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", relPath);
  const source = readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  let rewritten = outputText;
  for (const [spec, url] of Object.entries(stubs)) {
    rewritten = rewritten.replaceAll(`"${spec}"`, `"${url}"`).replaceAll(`'${spec}'`, `'${url}'`);
  }
  return "data:text/javascript," + encodeURIComponent(rewritten);
}

const aiTypesUrl = toDataUrl("src/lib/ai-provider-types.ts");
const demoGenUrl = toDataUrl("src/lib/local-ai/demo-generator.ts");
const providers = await loadTsModule("src/lib/local-ai/providers.ts", {
  "@/lib/ai-provider-types": aiTypesUrl,
  "@/lib/local-ai/demo-generator": demoGenUrl,
});
const demoGen = await import(demoGenUrl);

const workflow = await import("./totalum-workflow.mjs");

test("parseAiJsonResponse parses fenced JSON and rejects path traversal", () => {
  const raw = [
    "Here is the app:",
    "```json",
    JSON.stringify({
      summary: "Created landing page",
      files: [
        { path: "index.html", content: "<h1>Hi</h1>" },
        { path: "../../etc/passwd", content: "bad" },
        { path: "/styles.css", content: "body{}" },
      ],
      deletePaths: ["../secret", "old.js"],
    }),
    "```",
  ].join("\n");

  const parsed = providers.parseAiJsonResponse(raw);
  assert.equal(parsed.summary, "Created landing page");
  assert.deepEqual(parsed.files, [
    { path: "index.html", content: "<h1>Hi</h1>" },
    { path: "styles.css", content: "body{}" },
  ]);
  assert.deepEqual(parsed.deletePaths, ["old.js"]);
});

test("getAppConfigPayload switches cleanly between totalum, local AI, and unconfigured", () => {
  const backup = { ...process.env };
  try {
    delete process.env.TOTALUM_VCAAS_API_KEY;
    delete process.env.VCAAS_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.AI_PROVIDER = "auto";

    let cfg = providers.getAppConfigPayload();
    assert.equal(cfg.configured, false);
    assert.equal(cfg.engine, "unconfigured");

    process.env.GEMINI_API_KEY = "test-gem";
    cfg = providers.getAppConfigPayload();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.engine, "local");
    assert.equal(cfg.activeProvider, "gemini");
    assert.equal(providers.shouldUseLocalEngine(), true);

    process.env.OPENAI_API_KEY = "test-oai";
    process.env.AI_PROVIDER = "openai";
    cfg = providers.getAppConfigPayload();
    assert.equal(cfg.activeProvider, "openai");

    process.env.AI_PROVIDER = "auto";
    process.env.TOTALUM_VCAAS_API_KEY = "tlm_sk_test";
    cfg = providers.getAppConfigPayload();
    assert.equal(cfg.engine, "totalum");
    assert.equal(cfg.activeProvider, "totalum");
    assert.equal(providers.shouldUseLocalEngine(), false);
  } finally {
    process.env = backup;
  }
});

test("parseCliArgs parses Totalum workflow script flags", () => {
  const parsed = workflow.parseCliArgs([
    "--project",
    "demo-app",
    "--prompt",
    "Build a CRM",
    "--follow-up",
    "Add dark toggle",
    "--deploy",
    "--dry-run",
  ]);
  assert.equal(parsed.projectId, "demo-app");
  assert.equal(parsed.prompt, "Build a CRM");
  assert.equal(parsed.followUp, "Add dark toggle");
  assert.equal(parsed.deploy, true);
  assert.equal(parsed.dryRun, true);
});

test("generateDemoAppFiles creates interactive starter files and handles follow-up edits", () => {
  const initial = demoGen.generateDemoAppFiles("A CRM with kanban pipeline for deals", {});
  assert.ok(initial.files.some((f) => f.path === "index.html"));
  assert.ok(initial.files.some((f) => f.path === "styles.css"));
  assert.ok(initial.files.some((f) => f.path === "app.js"));
  const indexContent = initial.files.find((f) => f.path === "index.html").content;
  assert.match(indexContent, /HYPER STUDIO Preview/);

  const followup = demoGen.generateDemoAppFiles("Add export button", {
    "index.html": indexContent,
  });
  assert.equal(followup.files.length, 1);
  assert.match(followup.files[0].content, /Add export button/);
});

test("local-ai store, preview fallback, materializeSnapshotToDisk, and engine hotel build work end to end", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hyper-e2e-"));
  const prevDir = process.env.LOCAL_AI_DATA_DIR;
  process.env.LOCAL_AI_DATA_DIR = tmpRoot;

  try {
    const vcaasTypesUrl = toDataUrl("src/lib/vcaas-types.ts");
    const storeUrl = toDataUrl("src/lib/local-ai/store.ts", {
      fflate:
        "data:text/javascript," +
        encodeURIComponent("export const zipSync = () => new Uint8Array(0);"),
      "@/lib/local-ai/providers": toDataUrl("src/lib/local-ai/providers.ts", {
        "@/lib/ai-provider-types": aiTypesUrl,
        "@/lib/local-ai/demo-generator": demoGenUrl,
      }),
      "@/lib/ai-provider-types": aiTypesUrl,
      "@/lib/vcaas-types": vcaasTypesUrl,
    });
    const store = await import(storeUrl);

    const { meta } = store.createLocalProject({
      projectId: "hotel-e2e",
      label: "Hotel E2E",
      description: "build a full stack hotel website",
    });

    // Empty project hides missing preview URL so PreviewPanel shows Building/Empty instead of raw 404
    const emptyDetail = store.toProjectDetail(meta, "https://hyper-ai-platform.vercel.app");
    assert.equal(emptyDetail.temporalDevelopmentProjectUrl, null);
    assert.equal(emptyDetail.preview.deployState, "idle");

    const pgStubUrl =
      "data:text/javascript," +
      encodeURIComponent(`
        export const syncLocalProjectToDb = async () => {};
        export const hydrateLocalProjectFromDb = async () => null;
      `);
    const nextServerStub =
      "data:text/javascript," +
      encodeURIComponent(`
        export class NextResponse {
          constructor(body, init = {}) {
            this.body = body;
            this.status = init.status ?? 200;
            this.headers = new Headers(init.headers);
          }
          async text() { return typeof this.body === "string" ? this.body : Buffer.from(this.body).toString("utf8"); }
        }
      `);
    const previewProxyUrl = toDataUrl("src/lib/preview-proxy.ts", {
      "@/lib/preview-health": toDataUrl("src/lib/preview-health.ts"),
      "@/lib/visual-edit-agent": toDataUrl("src/lib/visual-edit-agent.ts"),
    });
    const previewResp = await loadTsModule("src/lib/local-ai/preview-response.ts", {
      "next/server": nextServerStub,
      "@/lib/local-ai/pg-sync": pgStubUrl,
      "@/lib/local-ai/store": storeUrl,
      "@/lib/preview-proxy": previewProxyUrl,
    });

    const pendingRes = await previewResp.serveLocalPreviewResponse({
      projectId: "hotel-e2e",
      scope: "dev",
      pathSegments: [],
      base: "/api/local-preview/hotel-e2e",
    });
    assert.equal(pendingRes.status, 200);
    const pendingHtml = await pendingRes.text();
    assert.ok(pendingHtml.includes("No preview built yet") || pendingHtml.includes("Building live preview"));

    const vercelFnStub = "data:text/javascript," + encodeURIComponent("export const waitUntil = (p) => { void p; };");
    const engine = await loadTsModule("src/lib/local-ai/engine.ts", {
      "@vercel/functions": vercelFnStub,
      "@/lib/ai-provider-types": aiTypesUrl,
      "@/lib/local-ai/providers": toDataUrl("src/lib/local-ai/providers.ts", {
        "@/lib/ai-provider-types": aiTypesUrl,
        "@/lib/local-ai/demo-generator": demoGenUrl,
      }),
      "@/lib/local-ai/pg-sync": pgStubUrl,
      "@/lib/local-ai/store": storeUrl,
      "@/lib/vcaas-types": vcaasTypesUrl,
    });

    const run = await engine.startLocalAgentRun({
      projectId: "hotel-e2e",
      prompt: "build a full stack hotel website",
      aiProvider: "demo",
      mode: "build",
    });
    assert.equal(run.ok, true);

    // Wait briefly for demo build completion
    for (let i = 0; i < 30; i++) {
      const cur = store.readProjectMeta("hotel-e2e");
      if (cur?.agentProcessStatus === "done") break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const doneMeta = store.readProjectMeta("hotel-e2e");
    assert.equal(doneMeta.agentProcessStatus, "done");
    assert.ok(doneMeta.conversation.some((m) => m.author === "agent" && m.messageType === "finished"));

    const filledDetail = store.toProjectDetail(doneMeta, "https://hyper-ai-platform.vercel.app");
    assert.equal(
      filledDetail.temporalDevelopmentProjectUrl,
      "https://hyper-ai-platform.vercel.app/api/local-preview/hotel-e2e"
    );

    const renderedRes = await previewResp.serveLocalPreviewResponse({
      projectId: "hotel-e2e",
      scope: "dev",
      pathSegments: [],
      base: "/api/local-preview/hotel-e2e",
    });
    assert.equal(renderedRes.status, 200);
    const renderedHtml = await renderedRes.text();
    assert.ok(renderedHtml.includes("HYPER STUDIO Preview"));
  } finally {
    if (prevDir !== undefined) process.env.LOCAL_AI_DATA_DIR = prevDir;
    else delete process.env.LOCAL_AI_DATA_DIR;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
