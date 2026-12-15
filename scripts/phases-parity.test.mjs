import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const req = createRequire(import.meta.url);

function loadTsModule(relPath) {
  const fullPath = path.resolve(process.cwd(), relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", outputText);
  fn(mod.exports, (id) => {
    if (id === "node:crypto") return req("node:crypto");
    if (id.startsWith("@/lib/")) {
      const target = id.replace("@/", "src/") + ".ts";
      if (fs.existsSync(path.resolve(process.cwd(), target))) {
        return loadTsModule(target);
      }
    }
    return {};
  }, mod);
  return mod.exports;
}

test("resolveVcaasCreditCost handles chat (0), plan (1), and build (3) agent modes", () => {
  const { resolveVcaasCreditCost } = loadTsModule("src/lib/credits.ts");
  assert.equal(resolveVcaasCreditCost("POST", ["projects", "demo", "agent", "start"], { mode: "chat" }), 0);
  assert.equal(resolveVcaasCreditCost("POST", ["projects", "demo", "agent", "start"], { mode: "plan" }), 1);
  assert.equal(resolveVcaasCreditCost("POST", ["projects", "demo", "agent", "start"], { mode: "build" }), 3);
  assert.equal(resolveVcaasCreditCost("POST", ["projects", "demo", "agent", "start"], {}), 3);
});

test("scanProjectSecurity detects hardcoded keys, NEXT_PUBLIC_ leaks, unauthenticated POST, raw SQL, XSS, and missing secrets", () => {
  const { scanProjectSecurity } = loadTsModule("src/lib/security-scanner.ts");
  const syntheticStripe = ["sk", "live", "000000000000000000000000"].join("_");
  const report = scanProjectSecurity(
    "test-proj",
    {
      "src/lib/bad.ts": [
        `const stripe = "${syntheticStripe}";`,
        "const pub = process.env.NEXT_PUBLIC_JWT_SECRET;",
        "const missing = process.env.STRIPE_SECRET_KEY;",
        "db.execute(`SELECT * FROM users WHERE id = ${id}`);",
      ].join("\n"),
      "src/app/api/orders/route.ts": "export async function POST(req: Request) { return Response.json({ ok: true }); }",
      "src/components/Html.tsx": "export function H() { return <div dangerouslySetInnerHTML={{ __html: x }} />; }",
    },
    []
  );

  const rules = new Set(report.findings.map((f) => f.rule));
  assert.ok(rules.has("hardcoded-secret"));
  assert.ok(rules.has("public-sensitive-env"));
  assert.ok(rules.has("missing-secret"));
  assert.ok(rules.has("raw-sql-interpolation"));
  assert.ok(rules.has("unauthenticated-api-mutation"));
  assert.ok(rules.has("xss-sink"));
  assert.ok(report.criticalCount >= 3);
  assert.ok(report.score < 100);
});

test("buildTryToFixPrompt includes error message, route, and stack", () => {
  const { buildTryToFixPrompt } = loadTsModule("src/lib/preview-health.ts");
  const text = buildTryToFixPrompt({
    id: "e1",
    message: "ReferenceError: chartData is not defined",
    route: "/analytics",
    source: "app.js",
    line: 42,
    stack: "ReferenceError: chartData is not defined\n  at renderChart (app.js:42)",
    kind: "runtime",
    timestamp: new Date().toISOString(),
  });
  assert.ok(text.includes("/analytics"));
  assert.ok(text.includes("ReferenceError: chartData is not defined"));
  assert.ok(text.includes("renderChart"));
});

test("generateAppFiles auto-rotates past expired/401 keys to the next working provider", async () => {
  const backupEnv = { ...process.env };
  const origFetch = globalThis.fetch;
  try {
    process.env.GEMINI_API_KEY = "expired-gem-key";
    process.env.OPENAI_API_KEY = "working-oai-key";
    let geminiCalls = 0;
    let openaiCalls = 0;

    globalThis.fetch = async (url) => {
      const target = String(url);
      if (target.includes("generativelanguage.googleapis.com")) {
        geminiCalls += 1;
        return new Response(JSON.stringify({ error: { message: "API key expired" } }), { status: 401 });
      }
      if (target.includes("api.openai.com")) {
        openaiCalls += 1;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "Built via automatic OpenAI failover",
                    files: [{ path: "index.html", content: "<!doctype html><html><body>OK</body></html>" }],
                    deletePaths: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 500 });
    };

    const { generateAppFiles } = loadTsModule("src/lib/local-ai/providers.ts");
    const result = await generateAppFiles({
      provider: "gemini",
      prompt: "Build a landing page",
      mode: "build",
      existingFiles: {},
      conversation: [],
    });

    assert.ok(geminiCalls >= 1);
    assert.equal(openaiCalls, 1);
    assert.equal(result.summary, "Built via automatic OpenAI failover");
    assert.equal(result.files[0].path, "index.html");
  } finally {
    globalThis.fetch = origFetch;
    process.env = backupEnv;
  }
});

test("parsePlanBlocks & buildTargetedPlanRevisionPrompt support paragraph highlighting and targeted feedback", () => {
  const { parsePlanBlocks, buildTargetedPlanRevisionPrompt } = loadTsModule("src/lib/plan-review.ts");
  const samplePlan = [
    "## Overview",
    "Build a multi-tenant project portal with Postgres persistence.",
    "",
    "## Implementation Steps",
    "1. Add auth and workspace routes.",
  ].join("\n");

  const blocks = parsePlanBlocks(samplePlan);
  assert.ok(blocks.length >= 4);
  assert.equal(blocks[0].kind, "heading");
  assert.equal(blocks[1].kind, "paragraph");

  const revisedPrompt = buildTargetedPlanRevisionPrompt(samplePlan, {
    1: "Use Postgres RLS policies alongside API checks.",
  });
  assert.ok(revisedPrompt.includes("Build a multi-tenant project portal"));
  assert.ok(revisedPrompt.includes("Use Postgres RLS policies alongside API checks."));
});

test("scanProjectSecurity supports Enterprise PII audit, deep pentest vectors, and Security Memory suppression", () => {
  const { scanProjectSecurity } = loadTsModule("src/lib/security-scanner.ts");
  const files = {
    "src/app/api/profile/route.ts": [
      "import crypto from 'node:crypto';",
      "export async function POST(req) {",
      "  console.log({ ssn: req.body.ssn });",
      "  const h = crypto.createHash('md5').update('pw').digest('hex');",
      "  return Response.redirect(req.nextUrl.searchParams.get('next'));",
      "}",
    ].join("\n"),
  };

  const fullReport = scanProjectSecurity("ent-app", files, [], { includePii: true, deepPentest: true });
  assert.ok(fullReport.piiCount >= 1);
  assert.ok(fullReport.findings.some((f) => f.rule === "enterprise-pii-exposure"));
  assert.ok(fullReport.findings.some((f) => f.rule === "ai-pentest-vector"));

  const suppressedReport = scanProjectSecurity("ent-app", files, [], {
    includePii: true,
    deepPentest: true,
    memories: [{ rule: "enterprise-pii-exposure", filePattern: "src/app/api/profile/*", status: "accepted-risk" }],
  });
  assert.equal(suppressedReport.piiCount, 0);
  assert.ok(suppressedReport.suppressedCount >= 1);
});

test("computeMonthlyRolloverState carries unused credits up to 2x monthly cap on due renewal", () => {
  const { computeMonthlyRolloverState } = loadTsModule("src/lib/credits.ts");
  const oldStart = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  const res = computeMonthlyRolloverState({
    currentBalance: 250,
    monthlyGrant: 100,
    billingCycleStart: oldStart,
  });

  assert.equal(res.due, true);
  assert.equal(res.rolloverCarry, 200);
  assert.equal(res.nextBalance, 300);

  const notDue = computeMonthlyRolloverState({
    currentBalance: 50,
    monthlyGrant: 100,
    billingCycleStart: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
  });
  assert.equal(notDue.due, false);
});
