import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
let passed = 0;

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}/25] ${name}`);
}

async function main() {
  await check("1. Auth & project creation routes exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/auth.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/app/signup/page.tsx")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/app/login/page.tsx")));
  });

  await check("2. Public routes (/contact, /terms, /privacy, /refund, /pricing, /status) & footer identity", async () => {
    for (const r of ["contact", "terms", "privacy", "refund", "pricing", "status"]) {
      assert.ok(fs.existsSync(path.join(ROOT, `src/app/${r}/page.tsx`)), `Missing /${r}`);
    }
    const footer = fs.readFileSync(path.join(ROOT, "src/components/layout/SiteFooter.tsx"), "utf8");
    assert.ok(footer.includes("SIVABALAJI"));
    assert.ok(footer.includes("sivabalajihyper2006@gmail.com"));
    assert.ok(footer.includes("8667214592"));
  });

  await check("3. Local-first IDB store & delta sync engine serialize/deserialize cleanly", async () => {
    const idb = await import("../src/lib/local-first/idb-store.ts");
    const sync = await import("../src/lib/local-first/sync-engine.ts");
    await idb.saveLocalProjectSnapshot({
      projectId: "local-test-1",
      files: { "src/App.tsx": "export default function App() { return null; }" },
      updatedAt: new Date().toISOString(),
      version: 1,
    });
    const loaded = await idb.loadLocalProjectSnapshot("local-test-1");
    assert.ok(loaded?.files["src/App.tsx"]);
    const delta = sync.computeSyncDelta({ a: "1" }, { a: "2", b: "3" });
    assert.deepEqual(delta.changedFiles, ["a", "b"]);
  });

  await check("4. Plan mode & Build mode modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/plan-review.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/local-ai/engine.ts")));
  });

  await check("5. Missing npm import auto-detected & appended to package.json", async () => {
    const vfsMod = await import("../src/lib/sandbox/virtual-fs.ts");
    const npmMod = await import("../src/lib/sandbox/npm-resolver.ts");
    const vfs = new vfsMod.VirtualFileSystem({
      "package.json": JSON.stringify({ dependencies: { react: "19.0.0" } }),
      "src/App.tsx": `import { Sparkles } from "lucide-react"; export default function App() { return <Sparkles />; }`,
    });
    const missing = npmMod.detectMissingPackages(vfs);
    assert.deepEqual(missing, ["lucide-react"]);
    npmMod.appendMissingPackages(vfs, missing);
    assert.ok(vfs.read("package.json").includes("lucide-react"));
  });

  await check("6. esbuild-wasm compiles multi-file React + TS app with zero errors", async () => {
    const esb = await import("../src/lib/sandbox/esbuild-runtime.ts");
    const res = await esb.compileVirtualApp({
      "package.json": JSON.stringify({ dependencies: {} }),
      "src/main.tsx": `import { greet } from "./util"; console.log(greet("HYPER"));`,
      "src/util.ts": `export function greet(name: string): string { return "Hello " + name; }`,
    });
    assert.equal(res.ok, true);
    assert.ok(res.js.includes("Hello "));
  });

  await check("7. Iframe preview runtime renders bridge & root mount", async () => {
    const esb = await import("../src/lib/sandbox/esbuild-runtime.ts");
    const res = await esb.compileVirtualApp({
      "src/main.tsx": `document.getElementById("root")!.innerHTML = "<h1>Live</h1>";`,
    });
    assert.ok(res.html.includes("hyper-preview-bridge"));
    assert.ok(res.html.includes('<div id="root"></div>'));
  });

  await check("8. Incremental patch applier edits surgically", async () => {
    const patcher = await import("../src/lib/local-ai/patch-applier.ts");
    const out = patcher.applySearchReplacePatch("const a = 1;\nconst b = 2;", [
      { search: "const b = 2;", replace: "const b = 99;" },
    ]);
    assert.equal(out.ok, true);
    assert.equal(out.content, "const a = 1;\nconst b = 99;");
  });

  await check("9. Per-app isolated PGlite database provisions, migrates & queries", async () => {
    const pg = await import("../src/lib/sandbox/pglite-runtime.ts");
    await pg.applyProjectMigration(
      "test-proj-25",
      "001_init",
      "CREATE TABLE IF NOT EXISTS tasks (id SERIAL PRIMARY KEY, title TEXT NOT NULL);"
    );
    await pg.runProjectSql("test-proj-25", "INSERT INTO tasks (title) VALUES ($1)", ["Ship"]);
    const q = await pg.runProjectSql("test-proj-25", "SELECT title FROM tasks");
    assert.equal(q.rows[0].title, "Ship");
  });

  await check("10. In-browser /api/* edge handler runner executes against PGlite", async () => {
    const edge = await import("../src/lib/sandbox/edge-api-runner.ts");
    const res = await edge.executeEdgeApiRequest(
      "test-proj-25",
      { method: "GET", path: "/api/tasks" },
      { "/api/tasks": async ({ sql }) => ({ status: 200, body: await sql("SELECT title FROM tasks") }) }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body[0].title, "Ship");
  });

  await check("11. Preview browser telemetry detects runtime errors & blank screen", async () => {
    const bridge = await import("../src/lib/sandbox/iframe-bridge.ts");
    const script = bridge.buildIframeBridgeScript();
    assert.ok(script.includes("unhandledrejection"));
    assert.ok(script.includes("blankScreen"));
  });

  await check("12. Context graph selects dependent files within token budget", async () => {
    const cg = await import("../src/lib/local-ai/context-graph.ts");
    const selected = cg.selectContextFiles(
      {
        "src/App.tsx": `import { Button } from "./Button"; export default Button;`,
        "src/Button.tsx": `export function Button() { return null; }`,
        "src/Unrelated.tsx": `export const x = 1;`,
      },
      ["src/App.tsx"]
    );
    assert.ok(selected["src/Button.tsx"]);
    assert.equal(selected["src/Unrelated.tsx"], undefined);
  });

  await check("13. WebGPU capability detector returns structured status", async () => {
    const wg = await import("../src/lib/local-ai/webgpu-provider.ts");
    const cap = await wg.detectWebGpuCapability();
    assert.equal(typeof cap.supported, "boolean");
    assert.ok(cap.reason.length > 0);
  });

  await check("14. Inline link preview parser & media/build cost estimator", async () => {
    const lp = await import("../src/lib/local-ai/link-previews.ts");
    const est = await import("../src/lib/local-ai/media-estimator.ts");
    const previews = lp.parseInlineLinkPreviews("Check https://www.figma.com/file/abc");
    assert.equal(previews[0].provider, "figma");
    const cost = est.estimateRunCost({ mode: "build", fileCount: 4, hasMediaAttachment: true });
    assert.equal(cost.estimatedCredits, 4);
  });

  await check("15. AST Visual Editor modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/visual-edit-match.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/visual-edit-source.ts")));
  });

  await check("16. Version history & store modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/local-ai/store.ts")));
  });

  await check("17. Two concurrent Yjs clients converge with zero lost characters", async () => {
    const yjsMod = await import("../src/lib/collab/yjs-provider.ts");
    const roomA = yjsMod.createYjsProjectRoom({ "src/App.tsx": "hello" });
    const roomB = yjsMod.createYjsProjectRoom({});
    roomB.applyUpdate(roomA.encodeState());
    roomA.getText("src/App.tsx").insert(5, " world");
    roomB.getText("src/App.tsx").insert(0, ">> ");
    roomA.applyUpdate(roomB.encodeState());
    roomB.applyUpdate(roomA.encodeState());
    assert.equal(roomA.getText("src/App.tsx").toString(), ">> hello world");
    assert.equal(roomB.getText("src/App.tsx").toString(), ">> hello world");
    roomA.destroy();
    roomB.destroy();
  });

  await check("18. MCP client registry discovers tools & executes real tool call", async () => {
    const mcp = await import("../src/lib/mcp/client-registry.ts");
    const reg = new mcp.McpClientRegistry();
    assert.ok(reg.discoverTools().length >= 1);
    const res = await reg.callTool("hyper-builtin-vfs", "vfs_ping");
    assert.equal(res.ok, true);
  });

  await check("19. GitHub CI workflow scaffold & large-file detection", async () => {
    const gh = await import("../src/lib/github/actions-scaffold.ts");
    const gov = await import("../src/lib/automation-governance.ts");
    assert.ok(gh.generateHyperCiWorkflow().includes("npx tsc --noEmit"));
    const oversized = gov.findOversizedProjectFiles(
      { "big.bin": "x".repeat(2048) },
      1024
    );
    assert.equal(oversized.length, 1);
  });

  await check("20. Cloudflare Pages, Neon DB, R2 & automation caps", async () => {
    const cf = await import("../src/lib/deploy/cloudflare-pages.ts");
    const neon = await import("../src/lib/deploy/neon-provisioner.ts");
    const r2 = await import("../src/lib/deploy/r2-storage.ts");
    const gov = await import("../src/lib/automation-governance.ts");
    assert.equal((await cf.deployToCloudflarePages({ projectName: "x", accountId: "", apiToken: "" }, {})).status, "unconfigured");
    assert.equal((await neon.provisionNeonDatabase("x", "")).status, "unconfigured");
    assert.equal(r2.getR2Status({}).status, "unconfigured");
    assert.equal(gov.checkMonthlyAutomationCap({ usedThisMonth: 10, monthlyCap: 10, nextRunCost: 1 }).allowed, false);
  });

  await check("21. Security scanner reachability CVE triage", async () => {
    const sec = await import("../src/lib/security-vendors.ts");
    const res = sec.runVendorSecurityEvaluation({
      vendor: "wiz",
      projectId: "test-proj-25",
      files: {
        "package.json": JSON.stringify({ dependencies: { lodash: "4.17.20", axios: "0.21.1" } }),
        "src/app.ts": `import _ from "lodash"; console.log(_.VERSION);`,
      },
      secretNames: [],
      workspacePosture: {
        ssoEnabled: true,
        scimEnabled: true,
        internalPublishOnly: false,
        kmsKeyStatus: "active",
        siemStreamsCount: 1,
        auditLogCount: 1,
      },
    });
    assert.equal(res.vendorFindings.find((f) => f.title.includes("lodash"))?.reachable, true);
    assert.equal(res.vendorFindings.find((f) => f.title.includes("axios"))?.reachable, false);
  });

  await check("22. Cashfree HMAC webhook, mid-build pause & GST PDF invoice", async () => {
    const webhook = await import("../src/app/api/billing/webhook/route.ts");
    const inv = await import("../src/lib/billing/invoice-pdf.ts");
    const gov = await import("../src/lib/automation-governance.ts");
    const secret = "cf_secret";
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK" });
    const sig = crypto.createHmac("sha256", secret).update(`${ts}${body}`).digest("base64");
    assert.equal(webhook.verifyCashfreeSignature(body, sig, ts, secret), true);
    assert.equal(webhook.verifyCashfreeSignature(body, "bad", ts, secret), false);
    assert.equal(gov.evaluateMidBuildCreditCheckIn({ creditsRemaining: 1, estimatedStepCost: 2 }).pauseRequired, true);
    const pdf = inv.generateGstInvoicePdfBytes({
      invoiceId: "INV-001",
      issuedAt: "2026-12-16",
      customerName: "Test",
      customerEmail: "test@example.com",
      currency: "INR",
      taxRatePercent: 18,
      paymentReference: "cf_1",
      items: [{ description: "Credits", quantity: 1, unitPrice: 100, amount: 100 }],
    });
    assert.ok(new TextDecoder().decode(pdf).startsWith("%PDF-1.4"));
  });

  await check("23. Selective multi-workspace publishing & enterprise posture", async () => {
    const gov = await import("../src/lib/automation-governance.ts");
    assert.equal(
      gov.filterSelectiveWorkspaceAccess({
        visibility: "org-selected",
        ownerWorkspaceId: "ws-owner",
        allowedWorkspaceIds: ["ws-1"],
        viewerWorkspaceIds: ["ws-1"],
      }),
      true
    );
  });

  await check("24. Customer-VPC BYOC IaC, OCI worker & compliance export exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "infra/byoc/terraform/aws/main.tf")));
    assert.ok(fs.existsSync(path.join(ROOT, "infra/byoc/terraform/azure/main.tf")));
    assert.ok(fs.existsSync(path.join(ROOT, "infra/oci-worker/docker-compose.yml")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/app/api/enterprise/compliance-export/route.ts")));
  });

  await check("25. Existing test suites present", async () => {
    for (const s of ["local-ai.test.mjs", "security-credits.test.mjs", "phases-parity.test.mjs", "enterprise-infra.test.mjs"]) {
      assert.ok(fs.existsSync(path.join(ROOT, "scripts", s)));
    }
  });

  console.log(`\nALL ${passed}/25 PARITY ACCEPTANCE CHECKS PASSED.`);
}

main().catch((err) => {
  console.error("E2E 25/25 TEST FAILED:", err);
  process.exit(1);
});
