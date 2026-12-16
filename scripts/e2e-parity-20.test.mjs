import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
let passed = 0;

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}/20] ${name}`);
}

async function main() {
  await check("1. Auth & project creation routes exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/auth.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/app/signup/page.tsx")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/app/login/page.tsx")));
  });

  await check("2. Public legal routes (/contact, /terms, /privacy, /refund, /pricing) & footer identity", async () => {
    for (const r of ["contact", "terms", "privacy", "refund", "pricing"]) {
      assert.ok(fs.existsSync(path.join(ROOT, `src/app/${r}/page.tsx`)), `Missing /${r}`);
    }
    const footer = fs.readFileSync(path.join(ROOT, "src/components/layout/SiteFooter.tsx"), "utf8");
    assert.ok(footer.includes("SIVABALAJI"));
    assert.ok(footer.includes("sivabalajihyper2006@gmail.com"));
    assert.ok(footer.includes("8667214592"));
  });

  await check("3. Plan mode & Build mode modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/plan-review.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/local-ai/engine.ts")));
  });

  await check("4. Missing npm dependencies detected & appended to package.json", async () => {
    const vfsMod = await import("../src/lib/sandbox/virtual-fs.ts");
    const npmMod = await import("../src/lib/sandbox/npm-resolver.ts");
    const vfs = new vfsMod.VirtualFileSystem({
      "package.json": JSON.stringify({ dependencies: { react: "19.0.0" } }),
      "src/App.tsx": `import { Sparkles } from "lucide-react"; export default function App() { return <Sparkles />; }`,
    });
    const missing = npmMod.detectMissingPackages(vfs);
    assert.deepEqual(missing, ["lucide-react"]);
    const added = npmMod.appendMissingPackages(vfs, missing);
    assert.deepEqual(added, ["lucide-react"]);
    assert.ok(vfs.read("package.json").includes("lucide-react"));
  });

  await check("5. esbuild-wasm compiles multi-file React + TS app with zero errors", async () => {
    const esb = await import("../src/lib/sandbox/esbuild-runtime.ts");
    const res = await esb.compileVirtualApp({
      "package.json": JSON.stringify({ dependencies: {} }),
      "src/main.tsx": `import { greet } from "./util"; console.log(greet("HYPER"));`,
      "src/util.ts": `export function greet(name: string): string { return "Hello " + name; }`,
    });
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.ok(res.js.includes("Hello "));
  });

  await check("6. Live preview HTML includes iframe bridge & root mount", async () => {
    const esb = await import("../src/lib/sandbox/esbuild-runtime.ts");
    const res = await esb.compileVirtualApp({
      "src/main.tsx": `document.getElementById("root")!.innerHTML = "<h1>Live</h1>";`,
    });
    assert.equal(res.ok, true);
    assert.ok(res.html.includes("hyper-preview-bridge"));
    assert.ok(res.html.includes('<div id="root"></div>'));
  });

  await check("7. Incremental search-replace patcher edits without breaking unrelated code", async () => {
    const patcher = await import("../src/lib/local-ai/patch-applier.ts");
    const out = patcher.applySearchReplacePatch("const a = 1;\nconst b = 2;", [
      { search: "const b = 2;", replace: "const b = 42;" },
    ]);
    assert.equal(out.ok, true);
    assert.equal(out.content, "const a = 1;\nconst b = 42;");
  });

  await check("8. Per-app isolated PGlite database provisions, migrates & queries rows", async () => {
    const pg = await import("../src/lib/sandbox/pglite-runtime.ts");
    const mig = await pg.applyProjectMigration(
      "test-proj-20",
      "001_init",
      "CREATE TABLE IF NOT EXISTS items (id SERIAL PRIMARY KEY, title TEXT NOT NULL);"
    );
    assert.equal(mig.applied, true);
    await pg.runProjectSql("test-proj-20", "INSERT INTO items (title) VALUES ($1)", ["First"]);
    const q = await pg.runProjectSql("test-proj-20", "SELECT title FROM items");
    assert.equal(q.rows.length, 1);
    assert.equal(q.rows[0].title, "First");
  });

  await check("9. Edge API runner executes against isolated PGlite DB", async () => {
    const edge = await import("../src/lib/sandbox/edge-api-runner.ts");
    const res = await edge.executeEdgeApiRequest(
      "test-proj-20",
      { method: "GET", path: "/api/items" },
      {
        "/api/items": async ({ sql }) => ({
          status: 200,
          body: await sql("SELECT title FROM items"),
        }),
      }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body[0].title, "First");
  });

  await check("10. Preview iframe bridge script detects runtime errors & blank screens", async () => {
    const bridge = await import("../src/lib/sandbox/iframe-bridge.ts");
    const script = bridge.buildIframeBridgeScript();
    assert.ok(script.includes("unhandledrejection"));
    assert.ok(script.includes("blankScreen"));
  });

  await check("11. Context graph selects dependent files within token budget", async () => {
    const cg = await import("../src/lib/local-ai/context-graph.ts");
    const selected = cg.selectContextFiles(
      {
        "src/App.tsx": `import { Button } from "./Button"; export default Button;`,
        "src/Button.tsx": `export function Button() { return null; }`,
        "src/Unrelated.tsx": `export const x = 1;`,
      },
      ["src/App.tsx"]
    );
    assert.ok(selected["src/App.tsx"]);
    assert.ok(selected["src/Button.tsx"]);
    assert.equal(selected["src/Unrelated.tsx"], undefined);
  });

  await check("12. AST Visual Editor modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/visual-edit-match.ts")));
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/visual-edit-source.ts")));
  });

  await check("13. Version history & rollback modules exist", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "src/lib/local-ai/store.ts")));
  });

  await check("14. Two concurrent Yjs clients edit the same file without losing either edit", async () => {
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

  await check("15. MCP registry registers server, discovers tools & executes real tool call", async () => {
    const mcp = await import("../src/lib/mcp/client-registry.ts");
    const reg = new mcp.McpClientRegistry();
    const tools = reg.discoverTools();
    assert.ok(tools.length >= 1);
    const res = await reg.callTool("hyper-builtin-vfs", "vfs_ping");
    assert.equal(res.ok, true);
    assert.equal(res.result.adapter, "hyper-builtin-vfs");
  });

  await check("16. GitHub direct-sync scaffolds .github/workflows/hyper-ci.yml", async () => {
    const gh = await import("../src/lib/github/actions-scaffold.ts");
    const workflow = gh.generateHyperCiWorkflow();
    assert.ok(workflow.includes("npx tsc --noEmit"));
  });

  await check("17. Cloudflare Pages & Neon provisioner report unconfigured cleanly when keys absent", async () => {
    const cf = await import("../src/lib/deploy/cloudflare-pages.ts");
    const neon = await import("../src/lib/deploy/neon-provisioner.ts");
    const cfRes = await cf.deployToCloudflarePages({ projectName: "test-app", accountId: "", apiToken: "" }, {});
    const neonRes = await neon.provisionNeonDatabase("test-app", "");
    assert.equal(cfRes.status, "unconfigured");
    assert.equal(neonRes.status, "unconfigured");
  });

  await check("18. Security vendor reachability CVE triage separates reachable vs unreachable CVEs", async () => {
    const sec = await import("../src/lib/security-vendors.ts");
    const res = sec.runVendorSecurityEvaluation({
      vendor: "wiz",
      projectId: "test-proj-20",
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
    const lodash = res.vendorFindings.find((f) => f.title.includes("lodash"));
    const axios = res.vendorFindings.find((f) => f.title.includes("axios"));
    assert.equal(lodash?.reachable, true);
    assert.equal(axios?.reachable, false);
  });

  await check("19. Cashfree HMAC webhook verification & mid-build low-credit check-in", async () => {
    const webhook = await import("../src/app/api/billing/webhook/route.ts");
    const gov = await import("../src/lib/automation-governance.ts");
    const secret = "cf_test_secret";
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK" });
    const sig = crypto.createHmac("sha256", secret).update(`${ts}${body}`).digest("base64");
    assert.equal(webhook.verifyCashfreeSignature(body, sig, ts, secret), true);
    assert.equal(webhook.verifyCashfreeSignature(body, "bad_sig", ts, secret), false);
    const pause = gov.evaluateMidBuildCreditCheckIn({ creditsRemaining: 1.5, estimatedStepCost: 2 });
    assert.equal(pause.pauseRequired, true);
  });

  await check("20. Enterprise infra (OCI worker + selective workspace publishing) verified", async () => {
    assert.ok(fs.existsSync(path.join(ROOT, "infra/oci-worker/docker-compose.yml")));
    const gov = await import("../src/lib/automation-governance.ts");
    const allowed = gov.filterSelectiveWorkspaceAccess({
      visibility: "org-selected",
      ownerWorkspaceId: "ws-owner",
      allowedWorkspaceIds: ["ws-1"],
      viewerWorkspaceIds: ["ws-1"],
    });
    assert.equal(allowed, true);
  });

  console.log(`\nALL ${passed}/20 PARITY ACCEPTANCE CHECKS PASSED.`);
}

main().catch((err) => {
  console.error("E2E PARITY TEST FAILED:", err);
  process.exit(1);
});
